type NativeFullscreenVideo = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void;
};

// Reuse the texture's video so fullscreen never restarts playback or loses audio
// and caption choices. The TV's hidden, control-free state returns on exit.
export function createVideoFullscreen(
  video: NativeFullscreenVideo,
  restoreFocus?: () => void,
) {
  const document = video.ownerDocument;
  const controls = video.controls;
  const attributes = ["aria-hidden", "tabindex"].map(
    (name) => [name, video.getAttribute(name)] as const,
  );
  let active = false;
  let pending = false;
  let disposed = false;

  const restore = () => {
    active = false;
    // Native controls can retain focus in the video's user-agent shadow tree.
    // Move it out before hiding the video from assistive technology again.
    if (document.activeElement === video) {
      video.blur();
      restoreFocus?.();
    }
    video.controls = controls;
    for (const [name, value] of attributes) {
      if (value === null) video.removeAttribute(name);
      else video.setAttribute(name, value);
    }
  };
  const onChange = () => {
    if (document.fullscreenElement === video) active = true;
    else if (active) restore();
  };
  const onNativeBegin = () => {
    active = true;
  };
  document.addEventListener("fullscreenchange", onChange);
  video.addEventListener("webkitbeginfullscreen", onNativeBegin);
  video.addEventListener("webkitendfullscreen", restore);

  return {
    async enter() {
      if (disposed) return false;
      if (active || pending) return true;
      pending = true;
      video.controls = true;
      video.removeAttribute("aria-hidden");
      video.setAttribute("tabindex", "0");
      try {
        // iPhone Safari exposes the native video method instead of the standard
        // element API. Both calls must start within the original user gesture.
        if (video.requestFullscreen && document.fullscreenEnabled !== false)
          await video.requestFullscreen();
        else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
        else {
          restore();
          return false;
        }
        return !disposed;
      } catch {
        restore();
        return false;
      } finally {
        pending = false;
      }
    },
    dispose() {
      disposed = true;
      document.removeEventListener("fullscreenchange", onChange);
      video.removeEventListener("webkitbeginfullscreen", onNativeBegin);
      video.removeEventListener("webkitendfullscreen", restore);
      restore();
    },
  };
}
