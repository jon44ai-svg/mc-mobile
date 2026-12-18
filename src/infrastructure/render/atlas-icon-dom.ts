/**
 * The one DOM seam in render: turning atlas pixels into a HUD icon
 * data URL needs canvas. Everything else in render is DOM-free.
 * Canvases are released (zeroed) before returning.
 */
export function tilePixelsToIconDataUrl(
  tile: Uint8ClampedArray<ArrayBuffer>,
  tilePx: number,
  sizePx: number,
): string | null {
  if (typeof document === 'undefined') return null;
  const sourceCanvas = document.createElement('canvas');
  const outputCanvas = document.createElement('canvas');
  try {
    sourceCanvas.width = tilePx;
    sourceCanvas.height = tilePx;
    outputCanvas.width = sizePx;
    outputCanvas.height = sizePx;
    const sourceContext = sourceCanvas.getContext('2d');
    const outputContext = outputCanvas.getContext('2d');
    if (!sourceContext || !outputContext) return null;
    sourceContext.putImageData(new ImageData(tile, tilePx, tilePx), 0, 0);
    outputContext.imageSmoothingEnabled = false;
    outputContext.drawImage(sourceCanvas, 0, 0, sizePx, sizePx);
    return outputCanvas.toDataURL('image/png');
  } finally {
    sourceCanvas.width = 0;
    sourceCanvas.height = 0;
    outputCanvas.width = 0;
    outputCanvas.height = 0;
  }
}
