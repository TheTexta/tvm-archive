"use client";

import Image from "next/image";
import dynamic from "next/dynamic";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { Video } from "@/lib/catalogue";
import { createVideoFullscreen } from "@/lib/video-fullscreen";
import {
  bindPlaybackPreferences,
  saveAudioPreference,
} from "@/lib/playback";
import { VideoPlayer } from "./video-player";
import { Icon } from "./icon";

const TVScene = dynamic(() => import("./tv-scene"), { ssr: false });

function timeLabel(seconds: number) {
  if (!Number.isFinite(seconds)) return "0:00";
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

export function TelevisionPlayer({
  video,
  autoPlay,
  onEnded,
}: {
  video: Video;
  autoPlay: boolean;
  onEnded: () => void;
}) {
  const media = useRef<HTMLVideoElement | null>(null);
  const fullscreenButton = useRef<HTMLButtonElement | null>(null);
  const fullscreen = useRef<ReturnType<typeof createVideoFullscreen> | null>(
    null,
  );
  const [element, setElement] = useState<HTMLVideoElement | null>(null);
  const [ready, setReady] = useState(false);
  const [nativePlayer, setNativePlayer] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [fullscreenFailed, setFullscreenFailed] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  const onError = useCallback(() => setNativePlayer(true), []);
  const attachMedia = useCallback((node: HTMLVideoElement | null) => {
    media.current = node;
    setElement(node);
  }, []);
  const subscribeToPlayback = useCallback(
    (onChange: () => void) => {
      const events = ["play", "pause", "ended"];
      events.forEach((event) => element?.addEventListener(event, onChange));
      return () => {
        events.forEach((event) =>
          element?.removeEventListener(event, onChange),
        );
      };
    },
    [element],
  );
  const subscribeToAudio = useCallback(
    (onChange: () => void) => {
      element?.addEventListener("volumechange", onChange);
      return () => element?.removeEventListener("volumechange", onChange);
    },
    [element],
  );
  // Read an initial snapshot as well as events: autoplay or restored preferences
  // can change the element before the subscriptions attach after a shuffle.
  const paused = useSyncExternalStore(
    subscribeToPlayback,
    () => element?.paused ?? true,
    () => true,
  );
  const muted = useSyncExternalStore(
    subscribeToAudio,
    () => Boolean(element && (element.muted || element.volume === 0)),
    () => false,
  );
  const enterFullscreen = useCallback(() => {
    if (!fullscreen.current) return;
    setFullscreenFailed(false);
    void fullscreen.current.enter().then((entered) => {
      if (!entered) setFullscreenFailed(true);
    });
  }, []);

  useEffect(() => {
    if (!element) return;
    const controller = createVideoFullscreen(element, () => {
      fullscreenButton.current?.focus({ preventScroll: true });
    });
    fullscreen.current = controller;
    return () => {
      fullscreen.current = null;
      controller.dispose();
    };
  }, [element]);

  useEffect(() => {
    const current = media.current;
    if (!current || video.source.type !== "mp4") return;
    const releasePreferences = bindPlaybackPreferences(current, {
      autoPlay,
      onAutoplayBlocked: () => setNativePlayer(true),
    });
    const onTime = () => setTime(current.currentTime);
    const onMetadata = () => setDuration(current.duration);
    current.addEventListener("timeupdate", onTime);
    current.addEventListener("loadedmetadata", onMetadata);

    return () => {
      releasePreferences();
      current.pause();
      current.removeEventListener("timeupdate", onTime);
      current.removeEventListener("loadedmetadata", onMetadata);
    };
  }, [element, autoPlay, video.source]);

  function togglePlayback() {
    const current = media.current;
    if (!current) return;
    if (current.paused) void current.play().catch(() => setNativePlayer(true));
    else current.pause();
  }

  function toggleMute() {
    const current = media.current;
    if (!current) return;
    const silent = current.muted || current.volume === 0;
    current.muted = !silent;
    if (silent && current.volume === 0) current.volume = 1;
    saveAudioPreference({ muted: current.muted, volume: current.volume });
  }

  if (video.source.type === "youtube" || nativePlayer)
    return (
      <div className="flex size-full items-center justify-center bg-[#f8f8f6] px-5 pt-30 pb-40">
        <div className="w-full max-w-4xl">
          <VideoPlayer
            video={video}
            autoPlay={autoPlay}
            onEnded={onEnded}
            showEnableSound={false}
          />
        </div>
      </div>
    );

  return (
    <div
      className="tv-stage bg-paper text-ink relative isolate size-full overflow-hidden"
      data-zoomed={zoomed}
    >
      <div className="tv-stage-glow absolute inset-0" aria-hidden="true" />
      {!ready && (
        <Image
          src={video.poster}
          alt=""
          fill
          className="tv-stage-poster object-cover opacity-10 blur-2xl"
          sizes="100vw"
          loading="eager"
        />
      )}
      <video
        ref={attachMedia}
        crossOrigin="anonymous"
        src={video.source.url}
        playsInline
        preload="metadata"
        aria-label={video.title}
        aria-hidden="true"
        tabIndex={-1}
        className="tv-video"
        onError={() => setNativePlayer(true)}
        onEnded={onEnded}
      >
        {video.source.captions && (
          <track
            src={video.source.captions}
            kind="captions"
            srcLang="en"
            label="English"
          />
        )}
      </video>
      {element && (
        <TVScene
          video={element}
          onReady={onReady}
          onError={onError}
          zoomed={zoomed}
          onZoomChange={setZoomed}
        />
      )}
      <button
        type="button"
        onClick={() => setZoomed((current) => !current)}
        disabled={!ready}
        className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:top-24 focus-visible:left-1/2 focus-visible:z-20 focus-visible:-translate-x-1/2 focus-visible:bg-white focus-visible:px-3 focus-visible:py-2"
        aria-label={zoomed ? "Zoom out from TV" : "Zoom into TV"}
        aria-pressed={zoomed}
      >
        {zoomed ? "Zoom out from TV" : "Zoom into TV"}
      </button>
      {fullscreenFailed && (
        <p
          role="status"
          className="absolute inset-x-4 top-36 z-20 text-center text-sm"
        >
          Fullscreen is unavailable. Use Video details for the native player.
        </p>
      )}
      <div className="tv-seek-bar max-tablet:inset-x-6 max-tablet:bottom-4 max-tablet:w-auto max-xs:inset-x-4.5 absolute right-10.5 bottom-20 z-20 w-[min(476px,calc(100%-2rem))] text-xs">
        {!ready && <span role="status">Loading video</span>}
        <div className="flex items-center gap-3">
          <div className="flex shrink-0 items-center gap-1 text-black">
            <button
              type="button"
              onClick={togglePlayback}
              aria-label={paused ? "Play video" : "Pause video"}
              title={paused ? "Play video" : "Pause video"}
              className="grid size-8 place-items-center focus-visible:outline-black"
            >
              <Icon name={paused ? "play" : "pause"} size={18} />
            </button>
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? "Unmute audio" : "Mute audio"}
              title={muted ? "Unmute audio" : "Mute audio"}
              className="grid size-8 place-items-center focus-visible:outline-black"
            >
              <Icon name={muted ? "muted" : "volume"} size={18} />
            </button>
            <button
              ref={fullscreenButton}
              type="button"
              onClick={enterFullscreen}
              aria-label={`Watch ${video.title} fullscreen`}
              title="Fullscreen"
              className="grid size-8 place-items-center focus-visible:outline-black"
            >
              <Icon name="fullscreen" size={18} />
            </button>
          </div>
          <label className="sr-only" htmlFor="tv-seek">
            Seek through {video.title}
          </label>
          <input
            id="tv-seek"
            type="range"
            min="0"
            max={duration || 1}
            step="0.1"
            value={Math.min(time, duration || 1)}
            onChange={(event) => {
              if (media.current)
                media.current.currentTime = Number(event.target.value);
            }}
            className="tv-seek min-w-0 flex-1"
          />
          <span className="shrink-0 text-[10px] tabular-nums">
            {timeLabel(time)} / {timeLabel(duration)}
          </span>
        </div>
      </div>
    </div>
  );
}
