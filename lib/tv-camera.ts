export const TV_ZOOM_MAGNIFICATION = 2;

export function tvParallaxAmplitude(viewportWidth: number, zoomed: boolean) {
  const strength = zoomed ? 0.15 : 1;
  return [
    (viewportWidth < 640 ? 0.2 : 0.7) * strength,
    0.35 * strength,
  ] as const;
}

export function tvZoomDistance({
  tvWidth,
  tvHeight,
  viewportWidth,
  viewportHeight,
  fov,
  frontOffset = 0,
}: {
  tvWidth: number;
  tvHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  fov: number;
  frontOffset?: number;
}) {
  if (
    ![tvWidth, tvHeight, viewportWidth, viewportHeight, fov].every(
      (value) => Number.isFinite(value) && value > 0,
    ) ||
    fov >= 180 ||
    !Number.isFinite(frontOffset) ||
    frontOffset < 0
  )
    throw new RangeError(
      "TV framing requires positive dimensions and a valid FOV.",
    );

  // Start from the original responsive fit, then magnify it twofold. The
  // cabinet may crop; frontOffset keeps magnification exact at the screen plane.
  const framedHeight = Math.max(
    viewportHeight * 0.25,
    Math.min(viewportHeight * 0.7, viewportHeight - 176),
  );
  const heightFraction = framedHeight / viewportHeight;
  const aspect = viewportWidth / viewportHeight;
  const fitHeight = Math.max(
    tvHeight / heightFraction,
    tvWidth / (aspect * 0.86),
  );
  const fittedDistance = fitHeight / (2 * Math.tan((fov * Math.PI) / 360));
  return (fittedDistance + frontOffset) / TV_ZOOM_MAGNIFICATION;
}

export function tvZoomBlend(elapsedMs: number, reducedMotion: boolean) {
  if (reducedMotion) return 1;
  return 1 - Math.exp(-Math.max(0, Math.min(elapsedMs, 100)) / 180);
}
