export interface CompressedLogoResult {
  dataUrl: string;
  sizeKB: number;
  width: number;
  height: number;
}

const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

const MAX_DIMENSION = 300;
const MAX_DATA_URL_LENGTH = 98_000; // < 100KB even as Base64 Data URL string

function loadFileAsImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Không thể đọc file ảnh. Vui lòng thử một ảnh khác.'));
    };
    img.src = objectUrl;
  });
}

function renderResizedCanvas(
  img: HTMLImageElement,
  maxDim: number,
  fillWhite: boolean
): HTMLCanvasElement {
  const natW = img.naturalWidth || img.width || 1;
  const natH = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, maxDim / Math.max(natW, natH));
  const targetW = Math.max(1, Math.round(natW * scale));
  const targetH = Math.max(1, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Trình duyệt không hỗ trợ xử lý ảnh Canvas.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (fillWhite) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
  } else {
    ctx.clearRect(0, 0, targetW, targetH);
  }

  ctx.drawImage(img, 0, 0, targetW, targetH);
  return canvas;
}

/**
 * Compresses a studio logo image strictly on the client using HTML5 Canvas:
 * - Accepts PNG, JPG, JPEG, WebP
 * - Resizes proportionally to max 300x300px
 * - Preserves transparency for PNG/WebP
 * - Compresses Base64 Data URL to < 100KB for direct Firestore storage
 */
export async function compressStudioLogo(file: File): Promise<CompressedLogoResult> {
  const mime = (file.type || '').toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const validByExt = ['png', 'jpg', 'jpeg', 'webp'].includes(ext);

  if (!ALLOWED_IMAGE_TYPES.has(mime) && !validByExt) {
    throw new Error('Vui lòng chỉ chọn file ảnh định dạng .png, .jpg, .jpeg hoặc .webp.');
  }

  if (file.size > 15 * 1024 * 1024) {
    throw new Error('File ảnh gốc quá lớn (tối đa 15MB). Vui lòng chọn ảnh nhẹ hơn.');
  }

  const preserveAlpha =
    mime === 'image/png' || mime === 'image/webp' || ext === 'png' || ext === 'webp';

  const img = await loadFileAsImage(file);
  const dimensionSteps = [MAX_DIMENSION, 256, 220, 180, 150];
  const qualitySteps = [0.88, 0.78, 0.68, 0.56, 0.44, 0.34];

  let bestDataUrl = '';
  let bestW = MAX_DIMENSION;
  let bestH = MAX_DIMENSION;

  for (const dim of dimensionSteps) {
    const canvas = renderResizedCanvas(img, dim, !preserveAlpha);
    bestW = canvas.width;
    bestH = canvas.height;

    if (preserveAlpha) {
      // Try WebP first (supports transparency + small size)
      for (const q of qualitySteps) {
        const candidate = canvas.toDataURL('image/webp', q);
        if (candidate.startsWith('data:image/webp;base64,')) {
          bestDataUrl = candidate;
          if (candidate.length <= MAX_DATA_URL_LENGTH) {
            return {
              dataUrl: candidate,
              sizeKB: Math.max(1, Math.round(candidate.length / 1024)),
              width: canvas.width,
              height: canvas.height,
            };
          }
        }
      }
      // Fallback to PNG (preserves transparency when WebP export unsupported or too large)
      const pngCandidate = canvas.toDataURL('image/png');
      bestDataUrl = pngCandidate;
      if (pngCandidate.length <= MAX_DATA_URL_LENGTH) {
        return {
          dataUrl: pngCandidate,
          sizeKB: Math.max(1, Math.round(pngCandidate.length / 1024)),
          width: canvas.width,
          height: canvas.height,
        };
      }
    } else {
      for (const q of qualitySteps) {
        const jpgCandidate = canvas.toDataURL('image/jpeg', q);
        bestDataUrl = jpgCandidate;
        if (jpgCandidate.length <= MAX_DATA_URL_LENGTH) {
          return {
            dataUrl: jpgCandidate,
            sizeKB: Math.max(1, Math.round(jpgCandidate.length / 1024)),
            width: canvas.width,
            height: canvas.height,
          };
        }
      }
    }
  }

  // Last-resort guarantee: JPEG at 160px q=0.5 so we never exceed 100KB
  const fallbackCanvas = renderResizedCanvas(img, 180, true);
  const fallbackJpg = fallbackCanvas.toDataURL('image/jpeg', 0.5);
  const finalDataUrl =
    bestDataUrl && bestDataUrl.length <= MAX_DATA_URL_LENGTH ? bestDataUrl : fallbackJpg;

  if (finalDataUrl.length > MAX_DATA_URL_LENGTH) {
    throw new Error('Không thể nén ảnh xuống dưới 100KB. Vui lòng chọn ảnh đơn giản hơn.');
  }

  return {
    dataUrl: finalDataUrl,
    sizeKB: Math.max(1, Math.round(finalDataUrl.length / 1024)),
    width: finalDataUrl === bestDataUrl ? bestW : fallbackCanvas.width,
    height: finalDataUrl === bestDataUrl ? bestH : fallbackCanvas.height,
  };
}

export function getStudioInitials(name?: string | null): string {
  const cleaned = (name || '')
    .trim()
    .replace(/\.[a-zA-Z0-9]+$/g, '')
    .replace(/[^a-zA-Z0-9\p{L}\s]/gu, ' ')
    .trim();

  if (!cleaned) return 'ST';

  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }

  const single = parts[0];
  return single.slice(0, 2).toUpperCase();
}
