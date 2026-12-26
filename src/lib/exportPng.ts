import { toPng } from 'html-to-image';

function getTodayDDMMYYYY(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

function waitTwoFrames(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => resolve());
    });
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const mimeMatch = parts[0].match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(parts[1] || '');
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

function triggerDownload(dataUrl: string, fileName: string): void {
  const blob = dataUrlToBlob(dataUrl);
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = fileName;
  link.href = blobUrl;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Delay revocation so mobile Safari/Chrome finishes reading the blob
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
}

function computeSafePixelRatio(width: number, height: number, desired = 2): number {
  if (width <= 0 || height <= 0) return desired;
  // Stay safely within mobile Safari's ~16.7M px canvas area and 8192px edge limits
  const MAX_AREA = 15_000_000;
  const MAX_DIM = 8000;
  const areaRatio = Math.sqrt(MAX_AREA / (width * height));
  const widthRatio = MAX_DIM / width;
  const heightRatio = MAX_DIM / height;
  const safe = Math.min(desired, areaRatio, widthRatio, heightRatio);
  return Math.max(1, Math.round(safe * 100) / 100);
}

interface SavedStyle {
  el: HTMLElement;
  overflow: string;
  overflowY: string;
  overflowX: string;
  maxHeight: string;
  height: string;
  visibility?: string;
}

/**
 * Exports a DOM element to a high-DPI PNG image (pixelRatio: 2, clamped only
 * if exceeding mobile canvas limits), fixing mx-auto offset clipping, expanding
 * full scrollHeight, hiding data-export-ignore="true" elements, and keeping
 * Base64 logos/charts crisp on both desktop and mobile.
 */
export async function exportScreenToPng(
  targetEl: HTMLElement,
  screenSlug: string
): Promise<string> {
  const savedStyles: SavedStyle[] = [];
  const ignoredEls = Array.from(
    document.querySelectorAll<HTMLElement>('[data-export-ignore="true"]')
  );

  const expandEl = (el: HTMLElement) => {
    savedStyles.push({
      el,
      overflow: el.style.overflow,
      overflowY: el.style.overflowY,
      overflowX: el.style.overflowX,
      maxHeight: el.style.maxHeight,
      height: el.style.height,
    });
    el.style.overflow = 'visible';
    el.style.overflowY = 'visible';
    el.style.maxHeight = 'none';
    el.style.height = 'auto';
  };

  try {
    // Temporarily hide floating bars/nav/toasts marked as export-ignored
    ignoredEls.forEach((el) => {
      savedStyles.push({
        el,
        overflow: el.style.overflow,
        overflowY: el.style.overflowY,
        overflowX: el.style.overflowX,
        maxHeight: el.style.maxHeight,
        height: el.style.height,
        visibility: el.style.visibility,
      });
      el.style.visibility = 'hidden';
    });

    // Expand target and any inner vertically scrollable containers
    expandEl(targetEl);
    const innerScrollables = targetEl.querySelectorAll<HTMLElement>(
      '.overflow-y-auto, .overflow-auto'
    );
    innerScrollables.forEach((node) => {
      if (node.scrollHeight > node.clientHeight + 2) {
        expandEl(node);
      }
    });

    await waitTwoFrames();

    const rect = targetEl.getBoundingClientRect();
    const width = Math.ceil(Math.max(rect.width, targetEl.clientWidth));
    const height = Math.ceil(Math.max(targetEl.scrollHeight, rect.height));
    const pixelRatio = computeSafePixelRatio(width, height, 2);

    // Crucial: override mx-auto margins and positioning on the html-to-image clone
    // so centered containers (max-w-7xl mx-auto) start at x=0 and never clip on the right!
    const baseOptions = {
      pixelRatio,
      canvasWidth: Math.round(width * pixelRatio),
      canvasHeight: Math.round(height * pixelRatio),
      cacheBust: false, // Required so Base64 data:image logos render properly
      backgroundColor: '#F4F7F9',
      width,
      height,
      style: {
        margin: '0',
        marginLeft: '0',
        marginRight: '0',
        marginTop: '0',
        marginBottom: '0',
        position: 'static',
        left: '0',
        top: '0',
        right: 'auto',
        bottom: 'auto',
        transform: 'none',
        boxSizing: 'border-box',
        width: `${width}px`,
        minWidth: `${width}px`,
        maxWidth: `${width}px`,
        height: `${height}px`,
        maxHeight: 'none',
        overflow: 'visible',
      },
      filter: (node: Node) => {
        if (node instanceof HTMLElement && node.dataset.exportIgnore === 'true') {
          return false;
        }
        return true;
      },
    };

    const isIOS = /iP(hone|ad|od)/i.test(navigator.userAgent);
    let dataUrl: string;
    try {
      // Warm up WebKit SVG foreignObject rendering on iOS so images/SVGs don't blank out
      if (isIOS) {
        await toPng(targetEl, { ...baseOptions, pixelRatio: 1, canvasWidth: width, canvasHeight: height });
      }
      dataUrl = await toPng(targetEl, baseOptions);
    } catch {
      // Fallback for strict cross-origin font stylesheet rules
      dataUrl = await toPng(targetEl, {
        ...baseOptions,
        skipFonts: true,
      });
    }

    const safeSlug =
      screenSlug
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'man-hinh';
    const fileName = `${safeSlug}-${getTodayDDMMYYYY()}.png`;

    triggerDownload(dataUrl, fileName);
    return fileName;
  } finally {
    // Restore every modified inline style cleanly
    for (let i = savedStyles.length - 1; i >= 0; i--) {
      const s = savedStyles[i];
      s.el.style.overflow = s.overflow;
      s.el.style.overflowY = s.overflowY;
      s.el.style.overflowX = s.overflowX;
      s.el.style.maxHeight = s.maxHeight;
      s.el.style.height = s.height;
      if (s.visibility !== undefined) {
        s.el.style.visibility = s.visibility;
      }
    }
  }
}
