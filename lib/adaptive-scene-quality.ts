import {
  canTrialAfterBaseline,
  canTrialTextureDetail,
  defaultToEnhancedDetail,
  enhancedDetailIsSmooth,
  p90FrameTime,
  type SceneHardware,
} from "./scene-quality.ts";

export type DetailQuality =
  | "basic"
  | "loading"
  | "trial"
  | "enhanced"
  | "rejected";
export type SceneQualityRejections = {
  desktop: boolean;
  crt: boolean;
  light: boolean;
};
type QualityActions = {
  loadDetail?: boolean;
  discardDetail?: boolean;
  reduceLight?: boolean;
  stopLight?: boolean;
};

// Concrete playback policy. The scene owns all asynchronous loads and GPU actions;
// this module owns timing windows and tab-scoped rejection decisions only.
export class AdaptiveSceneQuality {
  quality: DetailQuality = "basic";
  desktopView = false;
  crt = false;
  private eligible = false;
  private baselineFrames: number[] = [];
  private enhancedFrames: number[] = [];
  private baselineP90 = 0;
  private warmupFrames = 0;
  private previousFrame = 0;
  private crtFrames: number[] = [];
  private crtWarmup = 20;
  private lightFrames: number[] = [];
  private lightWarmup = 20;

  readonly rejected: SceneQualityRejections;
  constructor(rejected: SceneQualityRejections) {
    this.rejected = rejected;
  }

  canLight(hardware: SceneHardware) {
    return !this.rejected.light && canTrialTextureDetail(hardware);
  }
  get wantsDesktopDetail() {
    return this.quality === "basic" && this.desktopView && !this.rejected.desktop;
  }

  reset(reason: "offscreen" | "hidden" | "lighting-started" | "lighting-stopped") {
    this.crtFrames.length = 0;
    if (reason !== "lighting-started") this.crtWarmup = 20;
    this.lightFrames.length = 0;
    if (reason !== "lighting-stopped") this.lightWarmup = 20;
    if (reason !== "lighting-stopped") this.previousFrame = 0;
    if (reason === "offscreen") {
      this.enhancedFrames.length = 0;
      this.warmupFrames = 20;
    }
  }

  resize(hardware: SceneHardware, finePointer: boolean) {
    const wasDesktop = this.desktopView;
    this.desktopView = defaultToEnhancedDetail(hardware, finePointer);
    this.eligible = canTrialTextureDetail(hardware);
    this.crt = !this.rejected.crt && this.eligible;
    this.reset("hidden");
    this.baselineFrames.length = 0;
    let action: "cancel" | "discard" | null = null;
    if (this.quality === "loading") {
      if (!this.desktopView || wasDesktop !== this.desktopView) {
        action = "cancel";
        this.quality = "basic";
      }
    } else if (this.quality === "trial" || this.quality === "enhanced") {
      if (this.desktopView && this.rejected.desktop) {
        action = "discard";
        this.quality = "rejected";
      } else if (wasDesktop && !this.desktopView) {
        action = "discard";
        this.quality = "basic";
        this.baselineP90 = 0;
      } else if (!this.desktopView && !this.eligible) {
        action = "discard";
        this.rejectDetail();
      } else {
        this.enhancedFrames.length = 0;
        this.warmupFrames = 20;
        if (this.desktopView) this.baselineP90 = 0;
        this.quality = this.desktopView ? "enhanced" : "trial";
      }
    } else if (this.quality === "rejected" && wasDesktop && !this.desktopView) {
      this.quality = "basic";
    }
    return action;
  }

  loadingDetail() {
    this.quality = "loading";
  }
  initialDetail() {
    const enhanced = this.desktopView && !this.rejected.desktop;
    if (enhanced) this.loadingDetail();
    else if (this.desktopView) this.quality = "rejected";
    return enhanced;
  }
  initialDetailUnavailable(colorLoaded: boolean) {
    if (this.quality !== "loading") return;
    if (!colorLoaded) this.rejected.desktop = true;
    this.quality = colorLoaded ? "basic" : "rejected";
  }
  deferDetail() {
    this.baselineFrames.length = 0;
    this.quality = "basic";
  }
  loadedDetail(desktopDefault: boolean) {
    this.enhancedFrames.length = 0;
    this.warmupFrames = 20;
    if (desktopDefault) this.baselineP90 = 0;
    this.quality = desktopDefault ? "enhanced" : "trial";
  }
  rejectDetail() {
    if (this.desktopView && this.baselineP90 === 0) this.rejected.desktop = true;
    this.quality = "rejected";
    this.enhancedFrames.length = 0;
  }

  frame(
    now: number,
    playback: {
      playing: boolean;
      lighting: boolean;
      raySamples?: number;
      modelReady: boolean;
      hardware: SceneHardware;
    },
  ): QualityActions {
    const actions: QualityActions = {};
    if (!playback.playing) {
      this.previousFrame = 0;
      return actions;
    }
    const elapsed = this.previousFrame ? now - this.previousFrame : 0;
    this.previousFrame = now;
    let lighting = playback.lighting;
    if (lighting && elapsed >= 5 && elapsed < 1000) {
      if (this.lightWarmup > 0) this.lightWarmup--;
      else {
        this.lightFrames.push(elapsed);
        if (this.lightFrames.length >= 90) {
          if ((p90FrameTime(this.lightFrames) ?? 0) > 24) {
            if ((playback.raySamples ?? 0) > 16) {
              actions.reduceLight = true;
              this.lightWarmup = 20;
            } else {
              this.rejected.light = true;
              actions.stopLight = true;
              this.reset("lighting-stopped");
              lighting = false;
            }
          }
          this.lightFrames.length = 0;
        }
      }
    }
    // Judge CRT only after emission is removed, including on the basic atlas.
    if (this.crt && !lighting && elapsed >= 5 && elapsed < 1000) {
      if (this.crtWarmup > 0) this.crtWarmup--;
      else {
        this.crtFrames.push(elapsed);
        if (this.crtFrames.length >= 90) {
          if ((p90FrameTime(this.crtFrames) ?? 0) > 24) {
            this.rejected.crt = true;
            this.crt = false;
            this.crtWarmup = 20;
          }
          this.crtFrames.length = 0;
        }
      }
    }
    if (elapsed < 5 || elapsed > 100) return actions;
    if (this.quality === "basic") {
      if (this.desktopView && this.rejected.desktop) {
        this.quality = "rejected";
        return actions;
      }
      this.baselineFrames.push(elapsed);
      if (this.baselineFrames.length < 90) return actions;
      if (
        !playback.modelReady ||
        !canTrialTextureDetail(playback.hardware) ||
        !canTrialAfterBaseline(this.baselineFrames)
      ) {
        this.quality = "rejected";
        return actions;
      }
      this.baselineP90 = p90FrameTime(this.baselineFrames) ?? 20;
      actions.loadDetail = true;
    } else if (this.quality === "trial" || this.quality === "enhanced") {
      if (this.warmupFrames > 0) {
        this.warmupFrames--;
        return actions;
      }
      this.enhancedFrames.push(elapsed);
      if (this.enhancedFrames.length < 90) return actions;
      const smooth = this.baselineP90
        ? enhancedDetailIsSmooth(this.baselineP90, this.enhancedFrames)
        : canTrialAfterBaseline(this.enhancedFrames);
      this.enhancedFrames.length = 0;
      if (!smooth) {
        this.rejectDetail();
        actions.discardDetail = true;
      } else if (this.quality === "trial") this.quality = "enhanced";
    }
    return actions;
  }
}
