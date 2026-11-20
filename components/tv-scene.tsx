"use client";

import { useEffect, useRef } from "react";
import {
  AmbientLight,
  Box3,
  Color,
  DirectionalLight,
  Fog,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  VSMShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  Scene,
  ShaderMaterial,
  ShadowMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector2,
  Vector3,
  VideoTexture,
  WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { ScreenLighting } from "@/lib/screen-lighting";
import { screenFilmSize } from "@/lib/screen-light-sampling";
import {
  tvParallaxAmplitude,
  tvZoomBlend,
  tvZoomDistance,
} from "@/lib/tv-camera";
import { configureMaterialLightProcessing } from "@/lib/material-light-processing";
import { createModelResourceOwner } from "@/lib/model-resources";
import {
  crtFragmentShader,
  crtRaster,
  crtVertexShader,
} from "@/lib/crt-screen";
import { AdaptiveSceneQuality } from "@/lib/adaptive-scene-quality";

// Avoid retrying a failed desktop upgrade on every shuffle within this tab.
const qualityRejections = { desktop: false, crt: false, light: false };

export default function TVScene({
  video,
  onReady,
  onError,
  zoomed,
  onZoomChange,
}: {
  video: HTMLVideoElement;
  onReady: () => void;
  onError: () => void;
  zoomed: boolean;
  onZoomChange: (zoomed: boolean) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const zoomState = useRef(zoomed);
  const refreshZoom = useRef<(() => void) | null>(null);

  useEffect(() => {
    zoomState.current = zoomed;
    refreshZoom.current?.();
  }, [zoomed]);

  useEffect(() => {
    const mount = container.current;
    if (!mount) return;

    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ alpha: true, antialias: true });
    } catch {
      onError();
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = VSMShadowMap;
    renderer.shadowMap.autoUpdate = false;
    const contextLost = (event: Event) => {
      event.preventDefault();
      onError();
    };
    renderer.domElement.addEventListener("webglcontextlost", contextLost);
    mount.appendChild(renderer.domElement);

    const scene = new Scene();
    const referenceLightProcessing =
      new URLSearchParams(window.location.search).get("lightProcessing") !==
      "original";
    mount.dataset.lightProcessing = referenceLightProcessing
      ? "meta-crt"
      : "original";
    scene.background = new Color(0xfafaf9);
    scene.fog = new Fog(0xfafaf9, 12, 80);
    const camera = new PerspectiveCamera(35, 1, 0.1, 100);
    camera.name = "Television camera";
    camera.position.set(0, 0.3, 6.6);
    camera.lookAt(0, 0.05, 0);
    scene.add(new AmbientLight(0xffffff, 2.8));
    const key = new DirectionalLight(0xfff8ed, 4.4);
    key.name = "Studio key light";
    // Looking toward -Z, the camera's right is world +X.
    key.position.set(3, 7, 4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -5;
    key.shadow.camera.right = 5;
    key.shadow.camera.top = 5;
    key.shadow.camera.bottom = -5;
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 15;
    key.shadow.bias = -0.00015;
    key.shadow.radius = 8;
    key.shadow.blurSamples = 8;
    scene.add(key);
    const rim = new DirectionalLight(0xffffff, 1.5);
    rim.position.set(-3, 1, -2);
    scene.add(rim);

    // A continuous white studio floor fades into a matching background. There
    // is no wall seam or finite floor edge to interrupt the distant view.
    const room = new Group();
    room.name = "White room";
    const floor = new Mesh(
      new PlaneGeometry(200, 200),
      new MeshBasicMaterial({ color: 0xfafaf9 }),
    );
    floor.name = "Infinite-look floor";
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.1;
    room.add(floor);
    const shadow = new Mesh(
      new PlaneGeometry(8, 8),
      new ShadowMaterial({ color: 0x55514b, opacity: 0.08 }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = -1.09;
    shadow.receiveShadow = true;
    room.add(shadow);
    scene.add(room);

    const texture = new VideoTexture(video);
    texture.colorSpace = SRGBColorSpace;
    texture.flipY = false;

    // The source's 200 still-frame meshes are replaced by one dedicated plane.
    // Preserve proportions while filling the CRT vertically and cropping sides.
    const screenAspect = 0.52 / 0.442;
    const filmSize = {
      value: new Vector2(...screenFilmSize(4 / 3, screenAspect)),
    };
    const raster = { value: new Vector2(320, 240) };
    const crt = { value: 0 };
    const updateAspect = () => {
      const aspect =
        video.videoWidth && video.videoHeight
          ? video.videoWidth / video.videoHeight
          : 4 / 3;
      filmSize.value.set(...screenFilmSize(aspect, screenAspect));
      raster.value.set(...crtRaster(video.videoWidth, video.videoHeight));
    };
    video.addEventListener("loadedmetadata", updateAspect);
    updateAspect();
    const screenMaterial = new ShaderMaterial({
      uniforms: {
        tvVideo: { value: texture },
        tvFilmSize: filmSize,
        tvRaster: raster,
        tvCrt: crt,
      },
      vertexShader: crtVertexShader,
      fragmentShader: crtFragmentShader,
      toneMapped: false,
    });
    let active = true;
    let model: Group | undefined;
    const modelResources = createModelResourceOwner();
    let modelReady = false;
    let screenLighting: ScreenLighting | null = null;
    let lightingGeneration = 0;
    let lightingTask: Promise<void> | null = null;
    let playbackScreen: Mesh | null = null;
    let frame = 0;
    let visible = true;
    let fullscreen = document.fullscreenElement === video;
    let baseDistance = 6.6;
    const pointer = { x: 0, y: 0 };
    const parallax = new Vector2(
      ...tvParallaxAmplitude(mount.clientWidth, zoomState.current),
    );
    const target = new Vector3();
    const restFocus = new Vector3(0, 0.05, 0);
    const lookAt = restFocus.clone();
    const lookTarget = new Vector3();
    const zoomTarget = new Vector3();
    const zoomFocus = new Vector3();
    let cameraFrame = 0;
    let zoomTransition = false;
    mount.dataset.zoom = zoomState.current ? "in" : "out";
    const raycaster = new Raycaster();
    const pickPosition = new Vector2();
    let hoverPosition: { x: number; y: number } | null = null;
    const hitsTelevision = (x: number, y: number) => {
      if (!model || !modelReady || !visible || fullscreen) return false;
      const rect = renderer.domElement.getBoundingClientRect();
      if (
        !rect.width ||
        !rect.height ||
        x < rect.left ||
        x > rect.right ||
        y < rect.top ||
        y > rect.bottom
      )
        return false;
      pickPosition.set(
        ((x - rect.left) / rect.width) * 2 - 1,
        -((y - rect.top) / rect.height) * 2 + 1,
      );
      camera.updateMatrixWorld();
      raycaster.setFromCamera(pickPosition, camera);
      return raycaster.intersectObject(model, true).length > 0;
    };
    const updateCursor = () => {
      renderer.domElement.style.cursor =
        hoverPosition && hitsTelevision(hoverPosition.x, hoverPosition.y)
          ? "pointer"
          : "";
    };
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
    const navigatorHints = navigator as Navigator & {
      deviceMemory?: number;
      connection?: { saveData?: boolean };
    };
    const hardware = () => ({
      width: mount.clientWidth,
      height: mount.clientHeight,
      pixelRatio: window.devicePixelRatio,
      saveData: navigatorHints.connection?.saveData,
      deviceMemory: navigatorHints.deviceMemory,
      hardwareConcurrency: navigator.hardwareConcurrency,
    });
    const quality = new AdaptiveSceneQuality(qualityRejections);
    mount.dataset.graphics = quality.quality;
    let generation = 0;
    let highResolutionColor: Texture | null = null;
    const originalColorMaps = new Map<MeshStandardMaterial, Texture>();
    const textureFilters = new Map<Texture, number>();
    const updateCrt = () => {
      crt.value = quality.crt ? 1 : 0;
      mount.dataset.crt = crt.value ? "lottes" : "off";
    };
    mount.dataset.screenLight = "off";
    const requestedLighting = new URLSearchParams(window.location.search).get(
      "screenLight",
    );
    const stopScreenLighting = (resetTiming = true) => {
      lightingGeneration++;
      lightingTask = null;
      screenLighting?.dispose();
      screenLighting = null;
      if (resetTiming) quality.reset("lighting-stopped");
      mount.dataset.screenLight = "off";
      delete mount.dataset.screenRays;
    };
    const canLightScreen = () =>
      requestedLighting !== "off" && quality.canLight(hardware());
    const syncScreenLighting = (): Promise<void> => {
      if (!canLightScreen()) {
        stopScreenLighting();
        return Promise.resolve();
      }
      if (!modelReady || screenLighting) return Promise.resolve();
      if (lightingTask) return lightingTask;
      const currentGeneration = ++lightingGeneration;
      const factory =
        requestedLighting === "raytrace"
          ? import("@/lib/bezel-ray-lighting").then(
              (module) => module.createBezelRayLighting,
            )
          : import("@/lib/screen-lighting").then(
              (module) => module.createScreenLighting,
            );
      const task = factory
        .then((createScreenLighting) => {
          if (
            !active ||
            currentGeneration !== lightingGeneration ||
            !canLightScreen() ||
            !model ||
            !playbackScreen
          )
            return;
          screenLighting = createScreenLighting(
            model,
            playbackScreen,
            video,
            (original, clone) => {
              // A newly cloned bezel can already carry the optional 2K atlas.
              // Register its baseline too, so atlas downgrade never leaves it
              // referencing a disposed high-resolution texture.
              const baseline = originalColorMaps.get(original);
              if (baseline) originalColorMaps.set(clone, baseline);
              return () => {
                originalColorMaps.delete(clone);
              };
            },
          );
          if (!screenLighting) {
            qualityRejections.light = true;
            return;
          }
          quality.reset("lighting-started");
          mount.dataset.screenLight = screenLighting.mode;
          if (screenLighting.raySamples)
            mount.dataset.screenRays = String(screenLighting.raySamples);
          refresh();
        })
        .catch(() => {
          if (active && currentGeneration === lightingGeneration) {
            qualityRejections.light = true;
            stopScreenLighting();
          }
        })
        .finally(() => {
          if (lightingTask === task) lightingTask = null;
        });
      lightingTask = task;
      return task;
    };
    let previousWidth = 0;
    let previousHeight = 0;
    const syncQuality = () => {
      mount.dataset.graphics = quality.quality;
      updateCrt();
    };
    const restoreTextureFiltering = () => {
      textureFilters.forEach((anisotropy, map) => {
        map.anisotropy = anisotropy;
        map.needsUpdate = true;
      });
      textureFilters.clear();
    };
    const discardDetail = () => {
      generation++;
      originalColorMaps.forEach((map, material) => {
        material.map = map;
        material.needsUpdate = true;
      });
      originalColorMaps.clear();
      restoreTextureFiltering();
      highResolutionColor?.dispose();
      highResolutionColor = null;
    };
    const rejectDetail = () => {
      quality.rejectDetail();
      discardDetail();
      syncQuality();
    };
    const enhanceTextureFiltering = () => {
      const anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 4);
      if (anisotropy < 2) return;
      model?.traverse((node) => {
        if (!(node instanceof Mesh)) return;
        const materials = Array.isArray(node.material)
          ? node.material
          : [node.material];
        materials.forEach((material) => {
          if (!(material instanceof MeshStandardMaterial)) return;
          for (const map of [
            material.map,
            material.normalMap,
            material.roughnessMap,
            material.metalnessMap,
            material.aoMap,
          ]) {
            if (!map || textureFilters.has(map)) continue;
            textureFilters.set(map, map.anisotropy);
            map.anisotropy = anisotropy;
            map.needsUpdate = true;
          }
        });
      });
    };
    const applyHighResolutionColor = (color: Texture) => {
      const materials = new Set<MeshStandardMaterial>();
      model?.traverse((node) => {
        if (!(node instanceof Mesh)) return;
        const assigned = Array.isArray(node.material)
          ? node.material
          : [node.material];
        assigned.forEach((material) => {
          if (
            material instanceof MeshStandardMaterial &&
            (material.name === "Radiola" || material.name === "Radiola.001") &&
            material.map
          )
            materials.add(material);
        });
      });
      const source = materials.values().next().value?.map;
      if (!source) return false;
      color.flipY = source.flipY;
      color.colorSpace = source.colorSpace;
      color.wrapS = source.wrapS;
      color.wrapT = source.wrapT;
      color.minFilter = source.minFilter;
      color.magFilter = source.magFilter;
      color.repeat.copy(source.repeat);
      color.offset.copy(source.offset);
      color.center.copy(source.center);
      color.rotation = source.rotation;
      color.channel = source.channel;
      color.needsUpdate = true;
      materials.forEach((material) => {
        if (!material.map) return;
        originalColorMaps.set(material, material.map);
        material.map = color;
        material.needsUpdate = true;
      });
      highResolutionColor = color;
      return true;
    };
    const tryTextureDetail = async (desktopDefault = false) => {
      quality.loadingDetail();
      syncQuality();
      const currentGeneration = ++generation;
      let color: Texture | null = null;
      try {
        color = await new TextureLoader().loadAsync(
          "/models/construct-tv-color-2k.jpg",
        );
        if (!active || currentGeneration !== generation) {
          color.dispose();
          return;
        }
        if (!visible || document.hidden || (!desktopDefault && video.paused)) {
          color.dispose();
          quality.deferDetail();
          syncQuality();
          return;
        }
        if (!applyHighResolutionColor(color)) {
          color.dispose();
          rejectDetail();
          return;
        }
        color = null;
        enhanceTextureFiltering();
        quality.loadedDetail(desktopDefault);
        syncQuality();
      } catch {
        color?.dispose();
        if (active && currentGeneration === generation) rejectDetail();
      }
    };
    const measureFrame = (now: number) => {
      const actions = quality.frame(now, {
        playing: !video.paused && !video.ended,
        lighting: Boolean(screenLighting),
        raySamples: screenLighting?.raySamples,
        modelReady: Boolean(model),
        hardware: hardware(),
      });
      if (actions.reduceLight) {
        screenLighting?.reduceQuality?.();
        mount.dataset.screenRays = String(screenLighting?.raySamples);
      }
      if (actions.stopLight) stopScreenLighting(false);
      if (actions.discardDetail) discardDetail();
      if (actions.loadDetail) void tryTextureDetail();
      syncQuality();
    };
    const render = (now: number) => {
      frame = 0;
      if (!active || !visible || document.hidden || fullscreen) return;
      if (zoomState.current) {
        target.copy(zoomTarget);
        lookTarget.copy(zoomFocus);
      } else {
        target.set(0, 0.3, baseDistance);
        lookTarget.copy(restFocus);
      }
      target.x -= pointer.x * parallax.x;
      target.y += pointer.y * parallax.y;
      const elapsed = cameraFrame ? now - cameraFrame : 1000 / 60;
      cameraFrame = now;
      const blend =
        zoomState.current || zoomTransition || reducedMotion.matches
          ? tvZoomBlend(elapsed, reducedMotion.matches)
          : 0.06;
      const cameraMoving =
        camera.position.distanceToSquared(target) > 0.00001 ||
        lookAt.distanceToSquared(lookTarget) > 0.00001;
      camera.position.lerp(target, blend);
      lookAt.lerp(lookTarget, blend);
      camera.lookAt(lookAt);
      if (screenLighting && !screenLighting.update(now)) {
        qualityRejections.light = true;
        stopScreenLighting();
      }
      renderer.render(scene, camera);
      if (cameraMoving && hoverPosition) updateCursor();
      measureFrame(now);
      const moving =
        camera.position.distanceToSquared(target) > 0.00001 ||
        lookAt.distanceToSquared(lookTarget) > 0.00001;
      if (!moving) zoomTransition = false;
      if ((!video.paused && !video.ended) || screenLighting?.settling || moving)
        frame = requestAnimationFrame(render);
    };
    const refresh = () => {
      if (model && !frame) frame = requestAnimationFrame(render);
    };
    refreshZoom.current = () => {
      pointer.x = 0;
      pointer.y = 0;
      parallax.set(
        ...tvParallaxAmplitude(mount.clientWidth, zoomState.current),
      );
      cameraFrame = 0;
      zoomTransition = true;
      mount.dataset.zoom = zoomState.current ? "in" : "out";
      refresh();
    };
    const onPointerMove = (event: PointerEvent) => {
      if (
        !finePointer.matches ||
        reducedMotion.matches ||
        event.pointerType === "touch"
      )
        return;
      pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
      if (!frame) cameraFrame = 0;
      refresh();
    };
    const onHover = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      hoverPosition = { x: event.clientX, y: event.clientY };
      updateCursor();
    };
    const onPointerLeave = () => {
      hoverPosition = null;
      updateCursor();
    };
    const onClick = (event: MouseEvent) => {
      if (hitsTelevision(event.clientX, event.clientY))
        onZoomChange(!zoomState.current);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !fullscreen &&
        !document.fullscreenElement &&
        visible &&
        zoomState.current
      ) {
        event.preventDefault();
        onZoomChange(false);
      }
    };
    const updateZoomTarget = () => {
      if (!model || !mount.clientWidth || !mount.clientHeight) return;
      const bounds = new Box3().setFromObject(model);
      const dimensions = bounds.getSize(new Vector3());
      const focusBounds = playbackScreen
        ? new Box3().setFromObject(playbackScreen)
        : bounds;
      focusBounds.getCenter(zoomFocus);
      const distance = tvZoomDistance({
        tvWidth: dimensions.x,
        tvHeight: dimensions.y,
        viewportWidth: mount.clientWidth,
        viewportHeight: mount.clientHeight,
        fov: camera.fov,
        frontOffset: bounds.max.z - zoomFocus.z,
      });
      zoomTarget.set(zoomFocus.x, zoomFocus.y, zoomFocus.z + distance);
    };
    const onMotionChange = () => {
      pointer.x = 0;
      pointer.y = 0;
      previousWidth = 0;
      resize();
      refresh();
    };
    const resize = () => {
      const width = mount.clientWidth;
      const height = mount.clientHeight;
      if (
        !width ||
        !height ||
        (width === previousWidth && height === previousHeight)
      )
        return;
      previousWidth = width;
      previousHeight = height;
      parallax.set(...tvParallaxAmplitude(width, zoomState.current));
      const detailAction = quality.resize(hardware(), finePointer.matches);
      syncQuality();
      void syncScreenLighting();
      if (detailAction === "cancel") generation++;
      else if (detailAction === "discard") discardDetail();
      const aspect = width / height;
      baseDistance = Math.max(
        6.6,
        1 + 1.3 / (Math.tan((camera.fov * Math.PI) / 360) * aspect),
        height < 700 ? 11.3 : 0,
      );
      if (!model) camera.position.set(0, 0.3, baseDistance);
      camera.lookAt(lookAt);
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
      updateZoomTarget();
      updateCursor();
      if (quality.wantsDesktopDetail && modelReady && visible)
        void tryTextureDetail(true);
      refresh();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(mount);
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (!visible) {
        cameraFrame = 0;
        quality.reset("offscreen");
      } else if (modelReady && quality.wantsDesktopDetail) {
        void tryTextureDetail(true);
      }
      refresh();
    });
    intersection.observe(mount);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    renderer.domElement.addEventListener("pointermove", onHover, {
      passive: true,
    });
    renderer.domElement.addEventListener("pointerleave", onPointerLeave);
    renderer.domElement.addEventListener("click", onClick);
    window.addEventListener("keydown", onKeyDown);
    reducedMotion.addEventListener("change", onMotionChange);
    finePointer.addEventListener("change", onMotionChange);
    video.addEventListener("playing", refresh);
    video.addEventListener("pause", refresh);
    video.addEventListener("seeked", refresh);
    const onVisibilityChange = () => {
      if (document.hidden || fullscreen) {
        cameraFrame = 0;
        quality.reset("hidden");
      }
      refresh();
    };
    const onFullscreenChange = () => {
      fullscreen = document.fullscreenElement === video;
      onVisibilityChange();
    };
    const onNativeFullscreenBegin = () => {
      fullscreen = true;
      onVisibilityChange();
    };
    const onNativeFullscreenEnd = () => {
      fullscreen = false;
      onVisibilityChange();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    video.addEventListener("webkitbeginfullscreen", onNativeFullscreenBegin);
    video.addEventListener("webkitendfullscreen", onNativeFullscreenEnd);
    resize();

    const initiallyEnhanced = quality.initialDetail();
    const initialGeneration = initiallyEnhanced ? ++generation : generation;
    syncQuality();
    let loadFailed = false;
    let initialColor: Texture | null = null;
    const colorPromise: Promise<Texture | null> = initiallyEnhanced
      ? new TextureLoader()
          .loadAsync("/models/construct-tv-color-2k.jpg")
          .then((color) => {
            initialColor = color;
            if (!active || loadFailed) {
              color.dispose();
              initialColor = null;
              return null;
            }
            return color;
          })
          .catch(() => null)
      : Promise.resolve(null);
    void Promise.all([
      new GLTFLoader().loadAsync("/models/construct-tv.glb").then((gltf) => {
        const screen = gltf.scene.getObjectByName("PlaybackScreen");
        const accepted = modelResources.accept(
          gltf.scene,
          screen instanceof Mesh,
        );
        return accepted ? gltf : null;
      }),
      colorPromise,
    ])
      .then(async ([gltf, color]) => {
        if (!active) {
          color?.dispose();
          initialColor = null;
          return;
        }
        if (!gltf) {
          color?.dispose();
          initialColor = null;
          onError();
          return;
        }
        const loaded = gltf.scene;
        const screen = loaded.getObjectByName("PlaybackScreen");
        if (!(screen instanceof Mesh)) {
          color?.dispose();
          initialColor = null;
          modelResources.dispose();
          onError();
          return;
        }
        model = loaded;
        playbackScreen = screen;
        loaded.name = "Construct Radiola";
        const bounds = new Box3().setFromObject(loaded);
        const center = bounds.getCenter(new Vector3());
        const scale = 2.15 / bounds.getSize(new Vector3()).y;
        loaded.scale.setScalar(scale);
        loaded.position.copy(center).multiplyScalar(-scale);
        const pbrMaterials = new Set<MeshStandardMaterial>();
        loaded.traverse((node) => {
          if (!(node instanceof Mesh)) return;
          node.castShadow = node !== screen;
          const materials = Array.isArray(node.material)
            ? node.material
            : [node.material];
          materials.forEach((material) => {
            if (node !== screen && material instanceof MeshStandardMaterial)
              pbrMaterials.add(material);
          });
        });
        if (referenceLightProcessing)
          pbrMaterials.forEach(configureMaterialLightProcessing);
        screen.material = screenMaterial;
        // The model owner retains the replaced material and its maps too.

        if (
          color &&
          initiallyEnhanced &&
          initialGeneration === generation &&
          quality.desktopView &&
          applyHighResolutionColor(color)
        ) {
          initialColor = null;
          enhanceTextureFiltering();
          quality.loadedDetail(true);
          syncQuality();
        } else {
          color?.dispose();
          initialColor = null;
          if (initiallyEnhanced && quality.quality === "loading") {
            quality.initialDetailUnavailable(Boolean(color));
            syncQuality();
          }
        }

        scene.add(loaded);
        loaded.updateMatrixWorld(true);
        updateZoomTarget();
        modelReady = true;
        await syncScreenLighting();
        if (!active) return;
        renderer.shadowMap.needsUpdate = true;
        onReady();
        refresh();
      })
      .catch(() => {
        loadFailed = true;
        initialColor?.dispose();
        initialColor = null;
        if (active) onError();
      });

    return () => {
      active = false;
      refreshZoom.current = null;
      cancelAnimationFrame(frame);
      observer.disconnect();
      intersection.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointermove", onHover);
      renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
      renderer.domElement.removeEventListener("click", onClick);
      window.removeEventListener("keydown", onKeyDown);
      reducedMotion.removeEventListener("change", onMotionChange);
      finePointer.removeEventListener("change", onMotionChange);
      video.removeEventListener("playing", refresh);
      video.removeEventListener("pause", refresh);
      video.removeEventListener("seeked", refresh);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      video.removeEventListener(
        "webkitbeginfullscreen",
        onNativeFullscreenBegin,
      );
      video.removeEventListener("webkitendfullscreen", onNativeFullscreenEnd);
      video.removeEventListener("loadedmetadata", updateAspect);
      discardDetail();
      stopScreenLighting();
      texture.dispose();
      modelResources.dispose();
      screenMaterial.dispose();
      room.traverse((node) => {
        if (node instanceof Mesh) {
          node.geometry.dispose();
          if (Array.isArray(node.material))
            node.material.forEach((material) => material.dispose());
          else node.material.dispose();
        }
      });
      renderer.domElement.removeEventListener("webglcontextlost", contextLost);
      renderer.dispose();
      mount.removeChild(renderer.domElement);
    };
  }, [video, onReady, onError, onZoomChange]);

  return (
    <div
      ref={container}
      className="tv-canvas-renderer absolute top-0 left-0"
      aria-hidden="true"
    />
  );
}
