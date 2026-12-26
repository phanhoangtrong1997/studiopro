import type { PackageRecord, ShowRecord, StudioSettings } from '../types';
import { getStudioInitials } from './imageUtils';
import {
  buildVietQRUrl,
  formatDateVN,
  formatPhoneVN,
  formatVN,
  getShowServiceBadge,
  normalizeServiceCategory,
  parseBabyAndParent,
} from './utils';

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split(/\r?\n/);
  const result: string[] = [];

  paragraphs.forEach((para) => {
    const trimmed = para.trim();
    if (!trimmed) {
      result.push('');
      return;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const w of words) {
      const test = current ? `${current} ${w}` : w;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        if (current) result.push(current);
        current = w;
      }
    }
    if (current) result.push(current);
  });

  return result;
}

function blobToDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () =>
      resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function loadImageFromSrc(src: string, useCors = false): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    if (useCors) {
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
    }
    const timer = window.setTimeout(() => resolve(null), 7000);
    img.onload = async () => {
      window.clearTimeout(timer);
      try {
        if (typeof img.decode === 'function') {
          await img.decode();
        }
      } catch {
        // Ignore decode warning if image is already loaded
      }
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

/**
 * Fetches external image URLs with CORS and converts them into base64 data URLs
 * via FileReader so Canvas exports never hit "tainted canvas" on iOS WebKit / Android Chrome.
 */
export async function preloadImagesAsDataUrl(urls: string[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(urls.map((u) => (u || '').trim()).filter(Boolean)));
  const result = new Map<string, string>();

  await Promise.all(
    unique.map(async (url) => {
      if (url.startsWith('data:')) {
        result.set(url, url);
        return;
      }
      try {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 7000);
        const res = await fetch(url, {
          mode: 'cors',
          referrerPolicy: 'no-referrer',
          signal: controller.signal,
        });
        window.clearTimeout(timer);
        if (!res.ok) return;
        const blob = await res.blob();
        const dataUrl = await blobToDataUrl(blob);
        if (dataUrl) {
          result.set(url, dataUrl);
        }
      } catch {
        // Leave missing so caller can apply proxy fallback or initials badge safely
      }
    })
  );

  return result;
}

/**
 * Rasterizes an image data URL on an isolated temporary canvas and verifies
 * that reading pixels back succeeds (zero taint guarantee before touching the main A5 canvas).
 */
async function rasterizeSafeToPngDataUrl(
  dataUrl: string,
  targetSize: number,
  whiteBg = false
): Promise<string | null> {
  if (!dataUrl) return null;
  const img = await loadImageFromSrc(dataUrl, false);
  if (!img) return null;

  try {
    const natW = img.naturalWidth || img.width || targetSize;
    const natH = img.naturalHeight || img.height || targetSize;
    const scale = Math.min(targetSize / natW, targetSize / natH);
    const outW = Math.max(1, Math.round(natW * scale));
    const outH = Math.max(1, Math.round(natH * scale));

    const tmp = document.createElement('canvas');
    tmp.width = outW;
    tmp.height = outH;
    const tCtx = tmp.getContext('2d');
    if (!tCtx) return null;
    if (whiteBg) {
      tCtx.fillStyle = '#FFFFFF';
      tCtx.fillRect(0, 0, outW, outH);
    }
    tCtx.drawImage(img, 0, 0, outW, outH);
    // Probe pixel read: throws SecurityError immediately if tainted
    return tmp.toDataURL('image/png');
  } catch {
    return null;
  }
}

async function fetchSvgTextAsDataUrl(url: string): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 7000);
    const res = await fetch(url, {
      mode: url.startsWith('/') ? 'same-origin' : 'cors',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (!res.ok) return null;

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('svg')) {
      const svgText = await res.text();
      if (!svgText.includes('<svg')) return null;
      // UTF-8 safe base64 encoding for SVG with explicit dimensions (prevents WebKit 0x0 SVG bug)
      const normalized = svgText
        .replace(/<svg([^>]*)>/i, (full, attrs: string) => {
          const hasW = /\bwidth\s*=/.test(attrs);
          const hasH = /\bheight\s*=/.test(attrs);
          return `<svg${attrs}${hasW ? '' : ' width="490"'}${hasH ? '' : ' height="490"'}>`;
        });
      const bytes = new TextEncoder().encode(normalized);
      let binary = '';
      for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      return `data:image/svg+xml;base64,${btoa(binary)}`;
    }

    const blob = await res.blob();
    return await blobToDataUrl(blob);
  } catch {
    return null;
  }
}

async function loadSafeVietQRImage(
  settings: StudioSettings,
  qrAmount: number,
  qrNote: string
): Promise<HTMLImageElement | null> {
  if (!settings.bankCode || !settings.accountNumber) return null;

  const cleanBank = settings.bankCode.trim();
  const cleanAcc = settings.accountNumber.trim().replace(/\s+/g, '');
  const cleanNote = qrNote.trim().slice(0, 50);
  const cleanHolder = (settings.accountHolder || '').trim();

  const directUrl = buildVietQRUrl(
    cleanBank,
    cleanAcc,
    qrAmount,
    cleanNote,
    cleanHolder,
    'qr_only'
  );

  const proxyParams = new URLSearchParams();
  proxyParams.set('bank', cleanBank);
  proxyParams.set('account', cleanAcc);
  proxyParams.set('template', 'qr_only');
  if (qrAmount > 0) proxyParams.set('amount', String(Math.round(qrAmount)));
  if (cleanNote) proxyParams.set('addInfo', cleanNote);
  if (cleanHolder) proxyParams.set('accountName', cleanHolder);
  const proxyUrl = `/api/vietqr?${proxyParams.toString()}`;

  // 1. Direct CORS fetch (fastest, CDN cached)
  let rawDataUrl = await fetchSvgTextAsDataUrl(directUrl);

  // 2. Fallback to same-origin /api/vietqr proxy (zero CORS issues on iOS WebKit PWA)
  if (!rawDataUrl) {
    rawDataUrl = await fetchSvgTextAsDataUrl(proxyUrl);
  }

  // 3. Fallback via preloadImagesAsDataUrl if above returned null
  if (!rawDataUrl) {
    const map = await preloadImagesAsDataUrl([directUrl, proxyUrl]);
    rawDataUrl = map.get(directUrl) || map.get(proxyUrl) || null;
  }

  if (!rawDataUrl) return null;

  // Rasterize SVG -> crisp 640px pure PNG on an isolated canvas so main A5 canvas is 100% untainted
  const safePngDataUrl = await rasterizeSafeToPngDataUrl(rawDataUrl, 640, true);
  if (!safePngDataUrl) return null;

  return await loadImageFromSrc(safePngDataUrl, false);
}

async function waitForFontsReady(timeoutMs = 1500): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    await Promise.race([
      document.fonts.ready,
      new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs)),
    ]);
  } catch {
    // Proceed even if fonts API fails offline
  }
}

export function isStandaloneOrMobile(): boolean {
  if (typeof window === 'undefined') return false;
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  const isMobileUA = /iPhone|iPad|iPod|Android/i.test(window.navigator.userAgent || '');
  return Boolean(isStandalone || isMobileUA);
}

export function dataUrlToBlob(dataUrl: string): Blob {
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

export async function canvasToSafeImage(
  canvas: HTMLCanvasElement,
  mime: 'image/png' | 'image/jpeg',
  quality = 0.94
): Promise<{ blob: Blob; dataUrl: string }> {
  const blob = await new Promise<Blob | null>((resolve) => {
    try {
      canvas.toBlob((b) => resolve(b), mime, mime === 'image/jpeg' ? quality : undefined);
    } catch {
      resolve(null);
    }
  });

  if (blob) {
    const dataUrl = await blobToDataUrl(blob);
    if (dataUrl) {
      return { blob, dataUrl };
    }
  }

  // Fallback to direct toDataURL
  const dataUrl =
    mime === 'image/jpeg' ? canvas.toDataURL('image/jpeg', quality) : canvas.toDataURL('image/png');
  return { blob: dataUrlToBlob(dataUrl), dataUrl };
}

export interface A5RenderOptions {
  show: ShowRecord;
  settings: StudioSettings;
  packages: PackageRecord[];
  qrAmount: number;
  qrNote: string;
  showWatermark?: boolean;
}

// Khổ A5 dọc (148 x 210mm) độ phân giải 1480 x 2100 px
export async function renderA5SlipToCanvas(
  canvas: HTMLCanvasElement,
  opts: A5RenderOptions
): Promise<void> {
  const { show, settings, packages, qrAmount, qrNote, showWatermark = true } = opts;
  const W = 1480;
  const H = 2100;
  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Ensure web fonts are loaded before measuring/drawing text
  await waitForFontsReady(1500);

  // Background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  // Outer refined Pearl-Teal frame
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 4;
  ctx.strokeRect(36, 36, W - 72, H - 72);

  // Top Header Band (Deep Teal)
  ctx.fillStyle = '#00445B';
  ctx.fillRect(36, 36, W - 72, 188);

  // Champagne Gold horizon strip under header
  ctx.fillStyle = '#D4A742';
  ctx.fillRect(36, 224, W - 72, 6);

  const left = 72;
  const right = W - 72;
  const contentW = right - left;

  const brand = settings.brandName || 'STUDIO WEDDING';
  const headerLogoSize = 110;
  const headerLogoCx = left + headerLogoSize / 2;
  const headerLogoCy = 36 + 94;
  const headerLogoR = headerLogoSize / 2;

  // Circular Studio Logo / Initials Badge
  ctx.save();
  ctx.beginPath();
  ctx.arc(headerLogoCx, headerLogoCy, headerLogoR, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#D4A742';
  ctx.stroke();
  ctx.restore();

  let drewCustomLogo = false;
  const cleanLogoUrl = (settings.logoUrl || '').trim();
  if (cleanLogoUrl) {
    // Preload external logo as data URL and verify pixel read on an isolated canvas so main A5 canvas never taints
    const logoMap = await preloadImagesAsDataUrl([cleanLogoUrl]);
    const logoDataUrl = logoMap.get(cleanLogoUrl);
    if (logoDataUrl) {
      const safeLogoPng = await rasterizeSafeToPngDataUrl(logoDataUrl, 240, false);
      const logoImg = safeLogoPng ? await loadImageFromSrc(safeLogoPng, false) : null;
      if (logoImg) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(headerLogoCx, headerLogoCy, headerLogoR - 3, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();

        const innerSize = (headerLogoR - 6) * 2;
        const natW = logoImg.naturalWidth || logoImg.width || 1;
        const natH = logoImg.naturalHeight || logoImg.height || 1;
        const scale = Math.min(innerSize / natW, innerSize / natH);
        const drawW = natW * scale;
        const drawH = natH * scale;
        ctx.drawImage(
          logoImg,
          headerLogoCx - drawW / 2,
          headerLogoCy - drawH / 2,
          drawW,
          drawH
        );
        ctx.restore();
        drewCustomLogo = true;
      }
    }
  }

  if (!drewCustomLogo) {
    const initials = getStudioInitials(brand);
    ctx.save();
    ctx.fillStyle = '#00445B';
    ctx.font = '700 42px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initials, headerLogoCx, headerLogoCy + 2);
    ctx.restore();
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // Right-hand Show Code & Date
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '600 24px "JetBrains Mono", monospace';
  const codeText = `MÃ SHOW: ${show.id}`;
  const codeWidth = ctx.measureText(codeText).width;
  ctx.fillText(codeText, right - codeWidth, 108);

  const dateCreated = `NGÀY TẠO: ${formatDateVN(show.ngayTao || show.ngayChup)}`;
  const dateWidth = ctx.measureText(dateCreated).width;
  ctx.fillText(dateCreated, right - dateWidth, 168);

  const headerTextX = left + headerLogoSize + 28;
  const rightMetaLeft = right - Math.max(codeWidth, dateWidth);
  const maxHeaderTextW = Math.max(320, rightMetaLeft - headerTextX - 24);

  ctx.fillStyle = '#E8C56E';
  ctx.font = '700 26px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(brand.toUpperCase(), headerTextX, 106, maxHeaderTextW);

  const isSubcontract = show.mode === 'subcontract';
  const cat = normalizeServiceCategory(show.serviceCategory);
  const serviceBadge = getShowServiceBadge(show);

  const slipTitle = isSubcontract
    ? 'PHIẾU XÁC NHẬN SHOW GIA CÔNG'
    : cat === 'Baby / Gia đình'
    ? 'PHIẾU XÁC NHẬN CHỤP BÉ'
    : cat === 'Makeup'
    ? 'PHIẾU XÁC NHẬN LỊCH MAKEUP'
    : cat === 'Couple / Chụp lẻ'
    ? 'PHIẾU XÁC NHẬN CHỤP ẢNH'
    : 'PHIẾU XÁC NHẬN CHỐT LỊCH';

  const customerSectionLabel = isSubcontract
    ? 'STUDIO / CHỦ SHOW'
    : cat === 'Baby / Gia đình'
    ? 'TÊN BÉ & BA MẸ'
    : cat === 'Cưới'
    ? 'DÂU & RỂ'
    : 'KHÁCH HÀNG';

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 46px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(slipTitle, headerTextX, 172, maxHeaderTextW);

  let y = 258;

  // Customer info box
  const babyParts = cat === 'Baby / Gia đình' && !isSubcontract ? parseBabyAndParent(show) : null;
  const boxHeight = babyParts?.parentName ? 210 : 178;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(left, y, contentW, boxHeight);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.strokeRect(left, y, contentW, boxHeight);

  // Colored left accent strip matching service brand color
  ctx.fillStyle = serviceBadge.color;
  ctx.fillRect(left, y, 10, boxHeight);

  ctx.fillStyle = '#111827';
  ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(customerSectionLabel, left + 34, y + 44);

  // Right-side service badge text inside customer box
  ctx.save();
  const badgeText = serviceBadge.label.toUpperCase();
  ctx.font = '700 20px "Plus Jakarta Sans", sans-serif';
  const badgeW = ctx.measureText(badgeText).width + 32;
  ctx.fillStyle = serviceBadge.color;
  ctx.fillRect(right - badgeW - 26, y + 18, badgeW, 38);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(badgeText, right - badgeW - 10, y + 44);
  ctx.restore();

  if (babyParts?.parentName) {
    ctx.fillStyle = '#111827';
    ctx.font = '700 38px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`Bé: ${babyParts.babyName}`, left + 34, y + 96, contentW - 68);
    ctx.fillStyle = '#111827';
    ctx.font = '600 29px "DM Sans", sans-serif';
    ctx.fillText(`Ba mẹ bé: ${babyParts.parentName}`, left + 34, y + 140, contentW - 68);
    ctx.fillStyle = '#1F2937';
    ctx.font = '600 26px "DM Sans", sans-serif';
    const subContact = [
      show.sdt ? `SĐT: ${formatPhoneVN(show.sdt)}` : 'SĐT: Đang cập nhật',
      `Trạng thái: ${show.trangThai}`,
    ].join('   ·   ');
    ctx.fillText(subContact, left + 34, y + 184, contentW - 68);
    y += boxHeight + 36;
  } else {
    ctx.fillStyle = '#111827';
    ctx.font = '700 40px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(show.tenKhach, left + 34, y + 100, contentW - 68);

    ctx.fillStyle = '#1F2937';
    ctx.font = '600 27px "DM Sans", sans-serif';
    const subContact = [
      show.sdt ? `SĐT: ${formatPhoneVN(show.sdt)}` : 'SĐT: Đang cập nhật',
      `Trạng thái: ${show.trangThai}`,
    ].join('   ·   ');
    ctx.fillText(subContact, left + 34, y + 148, contentW - 68);
    y += boxHeight + 36;
  }

  // Schedule section
  ctx.fillStyle = '#111827';
  ctx.font = '700 30px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`LỊCH TRÌNH THỰC HIỆN (${show.lichChiTiet.length} NGÀY)`, left, y);
  y += 16;
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(left, y);
  ctx.lineTo(right, y);
  ctx.stroke();
  y += 40;

  const footerBoxH = 508;
  const footerBoxY = 1468; // Spacious bottom band for oversized VietQR + clear payment details

  const maxScheduleRows = Math.min(show.lichChiTiet.length, 4);
  const compactSchedule = maxScheduleRows >= 3;
  const dayTitlePx = compactSchedule ? 26 : 29;
  const daySubPx = compactSchedule ? 24 : 27;
  const dayStep = compactSchedule ? 32 : 36;

  for (let i = 0; i < maxScheduleRows; i++) {
    const d = show.lichChiTiet[i];
    const dayPriceVal = Number(d.price) || 0;
    const priceText = dayPriceVal > 0 ? `${formatVN(dayPriceVal)} đ` : '';

    const dayHeader = `${show.lichChiTiet.length > 1 ? `Ngày ${i + 1}: ` : ''}${formatDateVN(
      d.ngay
    )}   (${d.tu} – ${d.den})${d.noiDung ? ` — ${d.noiDung}` : ''}`;

    let maxHeaderW = contentW;
    if (priceText) {
      ctx.font = `700 ${dayTitlePx}px "JetBrains Mono", monospace`;
      const priceW = ctx.measureText(priceText).width;
      ctx.fillStyle = '#00445B';
      ctx.fillText(priceText, right - priceW, y);
      maxHeaderW = Math.max(220, contentW - priceW - 24);
    }
    ctx.fillStyle = '#111827';
    ctx.font = `700 ${dayTitlePx}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(dayHeader, left, y, maxHeaderW);
    y += dayStep;

    ctx.fillStyle = '#111827';
    ctx.font = `600 ${daySubPx}px "DM Sans", sans-serif`;
    ctx.fillText(`Gói: ${d.goiChup || show.goiChup}`, left + 18, y, contentW - 18);
    y += dayStep - 2;

    if (d.diaDiem) {
      ctx.fillStyle = '#1F2937';
      ctx.font = `500 ${daySubPx - 1}px "DM Sans", sans-serif`;
      const addrLines = wrapLines(ctx, `Địa điểm: ${d.diaDiem}`, contentW - 18).slice(
        0,
        compactSchedule ? 1 : 2
      );
      addrLines.forEach((line) => {
        ctx.fillText(line, left + 18, y);
        y += dayStep - 3;
      });
    }

    if (i < maxScheduleRows - 1) {
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(left, y - 4);
      ctx.lineTo(right, y - 4);
      ctx.stroke();
      y += compactSchedule ? 18 : 24;
    } else {
      y += 12;
    }
  }

  if (show.lichChiTiet.length > maxScheduleRows) {
    ctx.fillStyle = '#374151';
    ctx.font = 'italic 22px "DM Sans", sans-serif';
    ctx.fillText(
      `... và ${show.lichChiTiet.length - maxScheduleRows} ngày tiếp theo (xem chi tiết trong tin nhắn xác nhận).`,
      left + 18,
      y
    );
    y += 28;
  }

  // Full-width spacious Deliverables & Notes Box
  const matchedPkg = packages.find((p) => p.tenGoi === show.goiChup);
  const rawDeliverables = (show.sanPham || matchedPkg?.sanPham || '').trim();
  const rawNote = (show.ghiChu || '').trim();
  const prodBoxY = Math.max(y + 10, 490);
  const prodBoxBottom = footerBoxY - 22;
  const prodBoxH = Math.max(180, prodBoxBottom - prodBoxY);

  if (rawDeliverables || rawNote) {
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(left, prodBoxY, contentW, prodBoxH);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2;
    ctx.strokeRect(left, prodBoxY, contentW, prodBoxH);

    // Subtle top accent bar matching service brand color
    ctx.fillStyle = serviceBadge.color;
    ctx.fillRect(left, prodBoxY, contentW, 5);

    const padX = 34;
    const innerW = contentW - padX * 2;
    let py = prodBoxY + 46;

    ctx.fillStyle = '#111827';
    ctx.font = '700 29px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('THÔNG TIN GÓI & SẢN PHẨM BÀN GIAO', left + padX, py);
    py += 16;

    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(left + padX, py);
    ctx.lineTo(right - padX, py);
    ctx.stroke();
    py += 38;

    const availBottom = prodBoxY + prodBoxH - 28;

    // Reserve space for note if present
    let noteLines: string[] = [];
    const noteFontPx = 25;
    const noteLineH = 38;
    if (rawNote) {
      ctx.font = `italic 500 ${noteFontPx}px "DM Sans", sans-serif`;
      noteLines = wrapLines(ctx, `Ghi chú: ${rawNote}`, innerW).slice(0, 4);
    }
    const reservedNoteH = noteLines.length > 0 ? noteLines.length * noteLineH + 26 : 0;
    const availProdH = Math.max(100, availBottom - py - reservedNoteH);

    if (rawDeliverables) {
      // Auto-pick the largest font size (up to 28px) that fits all bullets cleanly with line-height ~1.58
      const candidateSizes = [28, 26, 24, 22, 20];
      let chosenSize = 20;
      let chosenLineH = 32;
      let chosenLines: string[] = [];

      for (const sz of candidateSizes) {
        const lh = Math.round(sz * 1.56);
        ctx.font = `500 ${sz}px "DM Sans", sans-serif`;
        const wrapped = wrapLines(ctx, rawDeliverables, innerW);
        const totalH = wrapped.reduce((acc, line) => acc + (line === '' ? Math.round(lh * 0.5) : lh), 0);
        if (totalH <= availProdH) {
          chosenSize = sz;
          chosenLineH = lh;
          chosenLines = wrapped;
          break;
        }
        chosenSize = sz;
        chosenLineH = lh;
        chosenLines = wrapped;
      }

      ctx.fillStyle = '#111827';
      ctx.font = `500 ${chosenSize}px "DM Sans", sans-serif`;
      for (const line of chosenLines) {
        if (py + chosenLineH * 0.5 > availBottom - reservedNoteH) break;
        if (line === '') {
          py += Math.round(chosenLineH * 0.5);
          continue;
        }
        ctx.fillText(line, left + padX, py);
        py += chosenLineH;
      }
    } else {
      ctx.fillStyle = '#475569';
      ctx.font = 'italic 25px "DM Sans", sans-serif';
      ctx.fillText('Theo thỏa thuận chi tiết giữa Studio và Khách hàng.', left + padX, py);
      py += 40;
    }

    if (noteLines.length > 0) {
      const noteTopY = Math.max(py + 12, availBottom - noteLines.length * noteLineH);
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(left + padX, noteTopY - 14);
      ctx.lineTo(right - padX, noteTopY - 14);
      ctx.stroke();

      let ny = noteTopY + 12;
      ctx.fillStyle = '#1F2937';
      ctx.font = `italic 600 ${noteFontPx}px "DM Sans", sans-serif`;
      for (const line of noteLines) {
        if (ny > availBottom + 6) break;
        ctx.fillText(line, left + padX, ny);
        ny += noteLineH;
      }
    }
  }

  // Bottom Payment + Oversized VietQR Section (anchored cleanly at bottom of A5)
  ctx.save();
  drawRoundedRect(ctx, left, footerBoxY, contentW, footerBoxH, 16);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.clip();
  // Subtle top accent bar
  ctx.fillStyle = '#00445B';
  ctx.fillRect(left, footerBoxY, contentW, 6);
  ctx.restore();

  // Right: Large Square VietQR Code Card (pure qr_only matrix fills card for ultra-fast bank scanning)
  const qrCardW = 440;
  const qrCardH = 468;
  const qrX = right - qrCardW - 24;
  const qrY = footerBoxY + 20;
  const qrImgSize = 392; // Crisp square QR (~155–170px equivalent on A5 scale, >2x wider than compact2 matrix)

  // Left: Spacious Financial Breakdown & Bank Transfer Info
  const finX = left + 34;
  const leftColRight = qrX - 36;
  const maxBankW = leftColRight - finX;
  let finY = footerBoxY + 52;
  const conLai = Math.max(0, (show.tongTien || 0) - (show.daThanhToan || 0));

  ctx.fillStyle = '#111827';
  ctx.font = '700 29px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('THÔNG TIN THANH TOÁN', finX, finY);
  finY += 48;

  const drawFinRow = (label: string, value: string, highlight = false) => {
    ctx.fillStyle = highlight ? '#111827' : '#1F2937';
    ctx.font = highlight
      ? '700 31px "Plus Jakarta Sans", sans-serif'
      : '600 26px "DM Sans", sans-serif';
    ctx.fillText(label, finX, finY);

    ctx.fillStyle = highlight ? '#00445B' : '#111827';
    ctx.font = highlight
      ? '700 36px "JetBrains Mono", monospace'
      : '700 29px "JetBrains Mono", monospace';
    const valW = ctx.measureText(value).width;
    ctx.fillText(value, leftColRight - valW, finY);
    finY += highlight ? 48 : 44;
  };

  drawFinRow(isSubcontract ? 'Tổng công nhận:' : 'Tổng giá trị HĐ:', `${formatVN(show.tongTien)} đ`);
  drawFinRow(isSubcontract ? 'Đã nhận trước:' : 'Đã thanh toán:', `${formatVN(show.daThanhToan)} đ`);

  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(finX, finY - 22);
  ctx.lineTo(leftColRight, finY - 22);
  ctx.stroke();

  finY += 14;
  drawFinRow('Số tiền còn lại:', `${formatVN(conLai)} đ`, true);

  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(finX, finY - 22);
  ctx.lineTo(leftColRight, finY - 22);
  ctx.stroke();

  finY += 14;
  if (settings.accountNumber) {
    ctx.fillStyle = '#1F2937';
    ctx.font = '600 23px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      `Ngân hàng: ${settings.bankName || settings.bankCode}`,
      finX,
      finY,
      maxBankW
    );
    finY += 42;

    ctx.fillStyle = '#00445B';
    ctx.font = '700 32px "JetBrains Mono", monospace';
    ctx.fillText(`STK: ${settings.accountNumber}`, finX, finY, maxBankW);
    finY += 36;

    ctx.fillStyle = '#111827';
    ctx.font = '600 23px "DM Sans", sans-serif';
    ctx.fillText(`Chủ TK: ${settings.accountHolder || brand}`, finX, finY, maxBankW);
    finY += 36;

    if (qrAmount > 0) {
      ctx.fillStyle = '#111827';
      ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
      const amtLabel = 'Số tiền chuyển: ';
      ctx.fillText(amtLabel, finX, finY);
      const amtLabelW = ctx.measureText(amtLabel).width;
      ctx.fillStyle = '#B91C1C';
      ctx.font = '700 26px "JetBrains Mono", monospace';
      ctx.fillText(`${formatVN(qrAmount)} đ`, finX + amtLabelW, finY, Math.max(120, maxBankW - amtLabelW));
      finY += 34;
    }

    const cleanQrNote = qrNote.trim();
    if (cleanQrNote) {
      ctx.fillStyle = '#374151';
      ctx.font = '500 21px "DM Sans", sans-serif';
      const noteLines = wrapLines(ctx, `Nội dung CK: ${cleanQrNote}`, maxBankW).slice(0, 2);
      for (const line of noteLines) {
        if (finY > footerBoxY + footerBoxH - 22) break;
        ctx.fillText(line, finX, finY, maxBankW);
        finY += 28;
      }
    }
  } else {
    ctx.fillStyle = '#475569';
    ctx.font = '500 24px "DM Sans", sans-serif';
    ctx.fillText('Chưa cấu hình tài khoản ngân hàng trong Cài đặt Studio', finX, finY, maxBankW);
  }

  // Draw Rounded White VietQR Card
  ctx.save();
  drawRoundedRect(ctx, qrX, qrY, qrCardW, qrCardH, 18);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();

  if (settings.bankCode && settings.accountNumber) {
    const qrImg = await loadSafeVietQRImage(settings, qrAmount, qrNote);
    const qrPadX = (qrCardW - qrImgSize) / 2; // 24px crisp white quiet zone
    const qrPadTop = 16;

    if (qrImg) {
      const natW = qrImg.naturalWidth || qrImg.width || 490;
      const natH = qrImg.naturalHeight || qrImg.height || 490;
      const scale = Math.min(qrImgSize / natW, qrImgSize / natH);
      const drawW = natW * scale;
      const drawH = natH * scale;
      const drawX = qrX + (qrCardW - drawW) / 2;
      const drawY = qrY + qrPadTop + (qrImgSize - drawH) / 2;
      ctx.drawImage(qrImg, drawX, drawY, drawW, drawH);
    } else {
      ctx.save();
      drawRoundedRect(ctx, qrX + qrPadX, qrY + qrPadTop, qrImgSize, qrImgSize, 12);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#475569';
      ctx.font = '600 22px "DM Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Chưa tải được mã VietQR', qrX + qrCardW / 2, qrY + qrPadTop + qrImgSize / 2 - 12);
      ctx.font = '500 18px "DM Sans", sans-serif';
      ctx.fillText('Chuyển khoản theo STK bên trái', qrX + qrCardW / 2, qrY + qrPadTop + qrImgSize / 2 + 20);
      ctx.restore();
    }

    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#00445B';
    ctx.font = '700 21px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Quét mã thanh toán nhanh', qrX + qrCardW / 2, qrY + qrPadTop + qrImgSize + 28);

    if (qrAmount > 0) {
      ctx.fillStyle = '#111827';
      ctx.font = '700 21px "JetBrains Mono", monospace';
      ctx.fillText(`${formatVN(qrAmount)} đ`, qrX + qrCardW / 2, qrY + qrPadTop + qrImgSize + 54);
    }
    ctx.restore();
  } else {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#475569';
    ctx.font = '600 22px "DM Sans", sans-serif';
    ctx.fillText('Vào Cài đặt Studio', qrX + qrCardW / 2, qrY + qrCardH / 2 - 12);
    ctx.fillText('để bật mã VietQR', qrX + qrCardW / 2, qrY + qrCardH / 2 + 24);
    ctx.restore();
  }

  const closingThankYou = isSubcontract
    ? 'Cảm ơn Đối tác / Chủ show đã tin tưởng hợp tác!'
    : cat === 'Baby / Gia đình'
    ? 'Chúc bé luôn khỏe mạnh, đáng yêu — Cảm ơn gia đình đã tin tưởng!'
    : cat === 'Makeup'
    ? 'Chúc Quý khách thật rạng rỡ — Cảm ơn Quý khách đã tin tưởng!'
    : cat === 'Couple / Chụp lẻ'
    ? 'Chúc Quý khách có bộ ảnh thật ưng ý — Cảm ơn đã tin tưởng!'
    : 'Chúc hai bạn trăm năm hạnh phúc — Cảm ơn Dâu Rể đã tin tưởng!';

  // Footer Signature Line
  ctx.fillStyle = '#1F2937';
  ctx.font = '600 22px "DM Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    `${brand}${settings.phone ? ` · Hotline: ${formatPhoneVN(settings.phone)}` : ''} — ${closingThankYou}`,
    left,
    showWatermark ? H - 86 : H - 64,
    contentW
  );

  if (showWatermark) {
    ctx.save();
    ctx.fillStyle = '#64748B';
    ctx.font = '600 18px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Tạo bởi Studio Wedding Pro', W / 2, H - 52);
    ctx.restore();
  }
}
