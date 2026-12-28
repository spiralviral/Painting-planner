/**
 * Client-side image loading & compression helpers (zero server calls).
 */
export async function fileToCompressedDataUrl(
  file: File,
  maxEdge = 1280,
  quality = 0.88
): Promise<{
  dataUrl: string;
  thumbnailDataUrl: string;
  width: number;
  height: number;
}> {
  const bitmapUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the image file.'));
    reader.readAsDataURL(file);
  });

  const img = await loadHtmlImage(bitmapUrl);
  const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable in this browser.');
  ctx.drawImage(img, 0, 0, width, height);
  const dataUrl = canvas.toDataURL('image/jpeg', quality);

  // Thumbnail for Projects library
  const thumbScale = Math.min(1, 360 / Math.max(img.width, img.height));
  const tw = Math.max(1, Math.round(img.width * thumbScale));
  const th = Math.max(1, Math.round(img.height * thumbScale));
  const tCanvas = document.createElement('canvas');
  tCanvas.width = tw;
  tCanvas.height = th;
  const tCtx = tCanvas.getContext('2d');
  if (tCtx) {
    tCtx.drawImage(img, 0, 0, tw, th);
  }
  const thumbnailDataUrl = tCanvas.toDataURL('image/jpeg', 0.8);

  return { dataUrl, thumbnailDataUrl, width, height };
}

export function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode this image.'));
    img.src = src;
  });
}

/**
 * Downscale a dataUrl deterministically into a working RGB pixel buffer
 * capped at `maxDim` (default 520px) so clustering, smoothing, and tapping
 * stay crisp and responsive on both phones and desktops.
 */
export async function extractWorkingPixels(
  dataUrl: string,
  maxDim = 520
): Promise<{ width: number; height: number; rgb: Uint8Array }> {
  const img = await loadHtmlImage(dataUrl);
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas is unavailable in this browser.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);

  const imgData = ctx.getImageData(0, 0, width, height).data;
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0, p = 0; i < width * height; i++, p += 4) {
    rgb[i * 3] = imgData[p];
    rgb[i * 3 + 1] = imgData[p + 1];
    rgb[i * 3 + 2] = imgData[p + 2];
  }
  return { width, height, rgb };
}
