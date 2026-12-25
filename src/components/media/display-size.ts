/** Preserve a fixed media frame without magnifying low-resolution CMS images. */
export function mediaDisplayLimit(image: unknown): string | undefined {
  if (!image || typeof image !== "object") return undefined;
  const { width, height } = image as { width?: unknown; height?: unknown };
  if (typeof width !== "number" || typeof height !== "number" ||
      !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return undefined;
  // Headroom below the audit's 1.5x ceiling, including small hover transforms.
  return `--vq-image-max-width:${Math.floor(width * 1.25)}px;--vq-image-max-height:${Math.floor(height * 1.25)}px`;
}
