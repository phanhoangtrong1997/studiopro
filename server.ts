import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_EMAIL = 'phanhoangtrong1997@gmail.com';
const BOT_TOKEN_RE = /^[0-9]{5,15}:[A-Za-z0-9_-]{20,80}$/;
const CHAT_ID_RE = /^-?[0-9]{4,20}$|^@[A-Za-z0-9_]{5,32}$/;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function loadProjectId(): string {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  const parsed = JSON.parse(raw) as { projectId?: string };
  if (!parsed.projectId || parsed.projectId === 'remixed-project-id') {
    throw new Error('Missing valid projectId in firebase-applet-config.json');
  }
  return parsed.projectId;
}

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: loadProjectId() });

const adminAuth = getAuth(adminApp);

const sentEventKeys = new Set<string>();
const rateBuckets = new Map<string, number[]>();
const MAX_SENT_KEYS = 2000;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT_PER_WINDOW = 6;

function recordSentKey(key: string): void {
  if (sentEventKeys.size >= MAX_SENT_KEYS) {
    const oldest = sentEventKeys.values().next().value;
    if (oldest !== undefined) sentEventKeys.delete(oldest);
  }
  sentEventKeys.add(key);
}

function isRateLimited(uid: string): boolean {
  const now = Date.now();
  const recent = (rateBuckets.get(uid) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_PER_WINDOW) {
    rateBuckets.set(uid, recent);
    return true;
  }
  recent.push(now);
  rateBuckets.set(uid, recent);
  return false;
}

function formatVietnamTime(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour12: false,
  }).formatToParts(date);

  const pick = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  return `${pick('hour')}:${pick('minute')} ${pick('day')}/${pick('month')}/${pick('year')}`;
}

function formatAmountVN(amount: number): string {
  return Math.round(amount).toLocaleString('vi-VN');
}

const QUICK_ADMIN_LINK = 'https://studio-wedding-pro.ai.studio';

function getServerTelegramCreds(): { botToken: string; chatId: string } | null {
  const botToken = (
    process.env.TELEGRAM_BOT_TOKEN ||
    process.env.TELEGRAM_BOT ||
    ''
  ).trim();
  const chatId = (
    process.env.TELEGRAM_CHAT_ID ||
    process.env.TELEGRAM_CHAT ||
    ''
  ).trim();
  if (!botToken || !chatId) return null;
  if (!BOT_TOKEN_RE.test(botToken) || !CHAT_ID_RE.test(chatId)) return null;
  return { botToken, chatId };
}

async function sendTelegramDirect(
  botToken: string,
  chatId: string,
  text: string
): Promise<{ ok: boolean; error?: string }> {
  const cleanToken = botToken.trim();
  const cleanChatId = chatId.trim();
  if (!BOT_TOKEN_RE.test(cleanToken)) {
    return { ok: false, error: 'Định dạng Telegram Bot Token không hợp lệ.' };
  }
  if (!CHAT_ID_RE.test(cleanChatId)) {
    return { ok: false, error: 'Định dạng Telegram Chat ID không hợp lệ.' };
  }

  try {
    const endpoint = `https://api.telegram.org/bot${encodeURIComponent(cleanToken)}/sendMessage`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: cleanChatId,
        text: text.slice(0, 3500),
        disable_web_page_preview: true,
      }),
    });

    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
    };

    if (!res.ok || !json.ok) {
      return {
        ok: false,
        error: json.description || `Lỗi kết nối Telegram (HTTP ${res.status}).`,
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Không thể kết nối tới api.telegram.org. Vui lòng thử lại.',
    };
  }
}

async function verifyBearerToken(req: Request): Promise<DecodedIdToken | null> {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const idToken = header.slice(7).trim();
  if (!idToken || idToken.length > 4096) return null;
  try {
    return await adminAuth.verifyIdToken(idToken);
  } catch {
    return null;
  }
}

function isAdminClaims(claims: DecodedIdToken): boolean {
  return (
    claims.email_verified === true &&
    typeof claims.email === 'string' &&
    claims.email.toLowerCase() === ADMIN_EMAIL
  );
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  const handleTelegramStatus = async (req: Request, res: Response) => {
    const claims = await verifyBearerToken(req);
    if (!claims) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (!isAdminClaims(claims)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    res.json({ serverConfigured: Boolean(getServerTelegramCreds()) });
  };

  const handleTelegramTest = async (req: Request, res: Response) => {
    const claims = await verifyBearerToken(req);
    if (!claims) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (!isAdminClaims(claims)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const body = (req.body || {}) as {
      botToken?: unknown;
      chatId?: unknown;
      preferCustom?: unknown;
    };
    const providedToken = typeof body.botToken === 'string' ? body.botToken.trim() : '';
    const providedChatId = typeof body.chatId === 'string' ? body.chatId.trim() : '';
    const preferCustom = body.preferCustom === true;
    const serverCreds = getServerTelegramCreds();

    // Prioritize 24/7 Server Secrets so Admin verifies the real background channel directly
    const useServerCreds = Boolean(serverCreds) && !(preferCustom && providedToken && providedChatId);
    const targetToken = useServerCreds ? serverCreds!.botToken : providedToken;
    const targetChatId = useServerCreds ? serverCreds!.chatId : providedChatId;

    if (!targetToken || !targetChatId) {
      res.status(400).json({
        ok: false,
        error: 'Thiếu Telegram Bot Token hoặc Chat ID.',
      });
      return;
    }

    const text = [
      '✅ KẾT NỐI TELEGRAM ADMIN THÀNH CÔNG',
      '• Ứng dụng: Studio Wedding Pro',
      `• Thời gian: ${formatVietnamTime()}`,
      `• Chế độ gửi: ${
        useServerCreds
          ? 'Đang hoạt động 24/7 (Server Secrets)'
          : 'Kiểm tra từ cấu hình Admin trong app'
      }`,
      `• Mở nhanh trang Quản trị: ${QUICK_ADMIN_LINK}`,
    ].join('\n');

    const result = await sendTelegramDirect(targetToken, targetChatId, text);
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.json({ ok: true, mode: useServerCreds ? 'server' : 'custom' });
  };

  const handleTelegramNotify = async (req: Request, res: Response) => {
    const claims = await verifyBearerToken(req);
    if (!claims) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const serverCreds = getServerTelegramCreds();
    if (!serverCreds) {
      res.json({ ok: true, delivered: false, reason: 'server_not_configured' });
      return;
    }

    if (isRateLimited(claims.uid)) {
      res.status(429).json({ ok: false, error: 'Too many notifications' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const kind = body.kind;
    const verifiedEmail =
      typeof claims.email === 'string' && claims.email.trim()
        ? claims.email.trim().slice(0, 200)
        : `${claims.uid}@studio.local`;
    const studioName =
      typeof body.studioName === 'string' && body.studioName.trim()
        ? body.studioName.trim().slice(0, 120)
        : typeof claims.name === 'string' && claims.name.trim()
        ? claims.name.trim().slice(0, 120)
        : 'Studio';
    const phone =
      typeof body.phone === 'string' ? body.phone.trim().slice(0, 32) : '';

    if (kind === 'new_studio') {
      const eventKey = `studio:${claims.uid}`;
      if (sentEventKeys.has(eventKey)) {
        res.json({ ok: true, delivered: false, reason: 'duplicate' });
        return;
      }

      const message = [
        '🆕 KHÁCH MỚI ĐĂNG NHẬP STUDIO WEDDING PRO',
        `• Tên Studio: ${studioName}`,
        `• Email: ${verifiedEmail}`,
        phone ? `• SĐT: ${phone}` : null,
        `• Thời gian: ${formatVietnamTime()}`,
        `👉 Mở nhanh: ${QUICK_ADMIN_LINK}`,
      ]
        .filter(Boolean)
        .join('\n');

      const result = await sendTelegramDirect(
        serverCreds.botToken,
        serverCreds.chatId,
        message
      );
      if (result.ok) {
        recordSentKey(eventKey);
        res.json({ ok: true, delivered: true });
        return;
      }
      res.json({ ok: false, delivered: false, error: result.error });
      return;
    }

    if (kind === 'payment_request') {
      const requestId =
        typeof body.requestId === 'string' ? body.requestId.trim() : '';
      if (!SAFE_ID_RE.test(requestId)) {
        res.status(400).json({ ok: false, error: 'Invalid requestId' });
        return;
      }

      const eventKey = `req:${claims.uid}:${requestId}`;
      if (sentEventKeys.has(eventKey)) {
        res.json({ ok: true, delivered: false, reason: 'duplicate' });
        return;
      }

      const planName =
        typeof body.planName === 'string' && body.planName.trim()
          ? body.planName.trim().slice(0, 100)
          : 'Gói trả phí';
      const rawAmount = Number(body.amount);
      if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > 50_000_000) {
        res.status(400).json({ ok: false, error: 'Invalid amount' });
        return;
      }
      const transferMemo =
        typeof body.transferMemo === 'string' && body.transferMemo.trim()
          ? body.transferMemo.trim().slice(0, 100)
          : 'MUAAPP';

      const message = [
        '💰 YÊU CẦU NÂNG CẤP GÓI MỚI',
        `• Tên Studio: ${studioName}`,
        `• Email: ${verifiedEmail}`,
        phone ? `• SĐT: ${phone}` : null,
        `• Gói muốn nâng cấp: ${planName}`,
        `• Số tiền chuyển khoản: ${formatAmountVN(rawAmount)} đ`,
        `• Nội dung CK: ${transferMemo}`,
        `• Thời gian gửi: ${formatVietnamTime()}`,
        `👉 Mở nhanh để duyệt: ${QUICK_ADMIN_LINK}`,
      ]
        .filter(Boolean)
        .join('\n');

      const result = await sendTelegramDirect(
        serverCreds.botToken,
        serverCreds.chatId,
        message
      );
      if (result.ok) {
        recordSentKey(eventKey);
        res.json({ ok: true, delivered: true });
        return;
      }
      res.json({ ok: false, delivered: false, error: result.error });
      return;
    }

    res.status(400).json({ ok: false, error: 'Unsupported event kind' });
  };

  // Primary Telegram 24/7 endpoints
  app.get('/api/telegram/status', handleTelegramStatus);
  app.post('/api/telegram/test', handleTelegramTest);
  app.post('/api/telegram/notify', handleTelegramNotify);

  // Backwards-compatible aliases
  app.get('/api/notify/status', handleTelegramStatus);
  app.post('/api/notify/test', handleTelegramTest);
  app.post('/api/notify/event', handleTelegramNotify);

  // Strict allowlisted same-origin VietQR SVG proxy (prevents CORS tainting on iOS/Android PWA)
  const BANK_CODE_RE = /^[A-Za-z0-9]{2,16}$/;
  const ACCOUNT_NUM_RE = /^[A-Za-z0-9]{4,32}$/;
  const ALLOWED_TEMPLATES = new Set(['qr_only', 'compact2', 'compact', 'print']);

  app.get('/api/vietqr', async (req: Request, res: Response) => {
    const bank = String(req.query.bank || '').trim();
    const account = String(req.query.account || '').replace(/\s+/g, '').trim();
    const templateRaw = String(req.query.template || 'qr_only').trim();
    const template = ALLOWED_TEMPLATES.has(templateRaw) ? templateRaw : 'qr_only';

    if (!BANK_CODE_RE.test(bank) || !ACCOUNT_NUM_RE.test(account)) {
      res.status(400).send('Invalid VietQR parameters');
      return;
    }

    const params = new URLSearchParams();
    const amountRaw = Number(req.query.amount);
    if (Number.isFinite(amountRaw) && amountRaw > 0 && amountRaw <= 999_999_999_999) {
      params.set('amount', String(Math.round(amountRaw)));
    }
    const addInfo = String(req.query.addInfo || '').trim().slice(0, 50);
    if (addInfo) params.set('addInfo', addInfo);
    const accountName = String(req.query.accountName || '').trim().slice(0, 80);
    if (accountName) params.set('accountName', accountName);

    const upstreamUrl = `https://img.vietqr.io/image/${encodeURIComponent(bank)}-${encodeURIComponent(account)}-${template}.svg?${params.toString()}`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const upstream = await fetch(upstreamUrl, {
        headers: { Accept: 'image/svg+xml,image/png,*/*' },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!upstream.ok) {
        res.status(502).send('VietQR upstream error');
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'image/svg+xml; charset=utf-8';
      const bodyBuffer = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.status(200).send(bodyBuffer);
    } catch {
      res.status(504).send('VietQR fetch timeout');
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

void startServer();
