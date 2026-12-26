import { formatVN } from './utils';
import type { PaymentRequest, StudioAccount, TelegramNotifyConfig } from '../types';

export function formatVietnamDateTime(dateInput?: Date | null): string {
  const d = dateInput || new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${hh}:${min} ${dd}/${mm}/${yyyy}`;
}

export async function sendTelegramMessage(
  botToken: string,
  chatId: string,
  text: string
): Promise<{ ok: boolean; error?: string }> {
  const cleanToken = botToken.trim();
  const cleanChatId = chatId.trim();
  if (!cleanToken || !cleanChatId) {
    return { ok: false, error: 'Thiếu Telegram Bot Token hoặc Chat ID.' };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${cleanToken}/sendMessage`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        chat_id: cleanChatId,
        text,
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
      error: 'Không thể kết nối tới api.telegram.org. Vui lòng kiểm tra mạng hoặc Bot Token.',
    };
  }
}

const QUICK_ADMIN_LINK = 'https://studio-wedding-pro.ai.studio';

export function buildNewStudioTelegramMessage(studio: StudioAccount): string {
  const createdDate =
    studio.createdAt && typeof studio.createdAt.toDate === 'function'
      ? studio.createdAt.toDate()
      : new Date();

  return [
    '🆕 KHÁCH MỚI ĐĂNG NHẬP STUDIO WEDDING PRO',
    `• Tên Studio: ${studio.studioName || 'Chưa đặt tên'}`,
    `• Email: ${studio.email || 'Chưa có'}`,
    studio.phone ? `• SĐT: ${studio.phone}` : null,
    `• Thời gian: ${formatVietnamDateTime(createdDate)}`,
    `👉 Mở nhanh: ${QUICK_ADMIN_LINK}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildPaymentRequestTelegramMessage(req: PaymentRequest): string {
  const createdDate =
    req.createdAt && typeof req.createdAt.toDate === 'function'
      ? req.createdAt.toDate()
      : new Date();

  return [
    '💰 YÊU CẦU NÂNG CẤP GÓI MỚI',
    `• Tên Studio: ${req.studioName || 'Studio'}`,
    `• Email: ${req.email || 'Chưa có'}`,
    req.phone ? `• SĐT: ${req.phone}` : null,
    `• Gói muốn nâng cấp: ${req.planName}`,
    `• Số tiền chuyển khoản: ${formatVN(req.amount)} đ`,
    `• Nội dung CK: ${req.transferMemo}`,
    `• Thời gian gửi: ${formatVietnamDateTime(createdDate)}`,
    `👉 Mở nhanh để duyệt: ${QUICK_ADMIN_LINK}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildTelegramTestMessage(): string {
  return [
    '✅ KẾT NỐI TELEGRAM ADMIN THÀNH CÔNG',
    '• Ứng dụng: Studio Wedding Pro',
    `• Thời gian: ${formatVietnamDateTime(new Date())}`,
    `• Mở nhanh trang Quản trị: ${QUICK_ADMIN_LINK}`,
  ].join('\n');
}

const SENT_TG_STORAGE_KEY = 'admin_telegram_sent_keys_v1';

function loadSentKeys(): Set<string> {
  try {
    const raw = window.localStorage.getItem(SENT_TG_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) return new Set(arr.map(String));
  } catch {
    // Ignore storage error
  }
  return new Set();
}

export function markTelegramKeySent(key: string): void {
  try {
    const set = loadSentKeys();
    set.add(key);
    const trimmed = Array.from(set).slice(-800);
    window.localStorage.setItem(SENT_TG_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage error
  }
}

export function hasSentTelegramKey(key: string): boolean {
  return loadSentKeys().has(key);
}

export async function dispatchAdminTelegramIfEnabled(
  config: TelegramNotifyConfig | null,
  eventKey: string,
  kind: 'new_studio' | 'payment_request',
  messageText: string
): Promise<boolean> {
  if (!config || !config.botToken?.trim() || !config.chatId?.trim()) return false;
  if (kind === 'new_studio' && !config.notifyNewStudio) return false;
  if (kind === 'payment_request' && !config.notifyPaymentRequest) return false;
  if (hasSentTelegramKey(eventKey)) return false;

  const result = await sendTelegramMessage(config.botToken, config.chatId, messageText);
  if (result.ok) {
    markTelegramKeySent(eventKey);
    return true;
  }
  return false;
}

type IdTokenUser = {
  getIdToken: () => Promise<string>;
};

export async function checkServerTelegramStatus(
  user: IdTokenUser | null
): Promise<boolean> {
  if (!user) return false;
  try {
    const idToken = await user.getIdToken();
    const res = await fetch('/api/telegram/status', {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!res.ok) return false;
    const json = (await res.json()) as { serverConfigured?: boolean };
    return Boolean(json.serverConfigured);
  } catch {
    return false;
  }
}

export async function sendAdminTelegramTestViaServer(
  user: IdTokenUser | null,
  botToken: string,
  chatId: string
): Promise<{ ok: boolean; mode?: 'server' | 'custom'; error?: string }> {
  if (!user) {
    const res = await sendTelegramMessage(botToken, chatId, buildTelegramTestMessage());
    return { ...res, mode: 'custom' };
  }
  try {
    const idToken = await user.getIdToken();
    const res = await fetch('/api/telegram/test', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        botToken: botToken.trim(),
        chatId: chatId.trim(),
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      mode?: 'server' | 'custom';
      error?: string;
    };
    if (res.ok && json.ok) {
      return { ok: true, mode: json.mode };
    }
    return {
      ok: false,
      error: json.error || `Không gửi được tin thử nghiệm (HTTP ${res.status}).`,
    };
  } catch {
    const res = await sendTelegramMessage(botToken, chatId, buildTelegramTestMessage());
    return { ...res, mode: 'custom' };
  }
}

export type ServerTelegramEventPayload =
  | {
      kind: 'new_studio';
      studioName: string;
      phone?: string;
    }
  | {
      kind: 'payment_request';
      requestId: string;
      studioName: string;
      phone?: string;
      planName: string;
      amount: number;
      transferMemo: string;
    };

export async function notifyServerTelegramEvent(
  user: IdTokenUser | null,
  payload: ServerTelegramEventPayload
): Promise<boolean> {
  if (!user) return false;
  try {
    const idToken = await user.getIdToken();
    const res = await fetch('/api/telegram/notify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return false;
    const json = (await res.json().catch(() => ({}))) as { delivered?: boolean };
    return Boolean(json.delivered);
  } catch {
    return false;
  }
}

