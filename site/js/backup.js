// 備份檔：用密碼加密後的純文字。只用瀏覽器內建的 Web Crypto，不連網路。
import { t } from './i18n.js';
import { normalize } from './store.js';

const FORMAT = 'survival-map-backup', VERSION = 1, ITERATIONS = 600000;
export const MIN_PASSWORD = 8, MAX_BYTES = 200000;
export class BackupError extends Error {}

const bytes = (s) => new TextEncoder().encode(s);
const to64 = (b) => btoa(Array.from(new Uint8Array(b), (x) => String.fromCharCode(x)).join(''));
const from64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const canEncrypt = () => !!globalThis.crypto?.subtle;

async function key(password, salt, use) {
  // 同一個字在不同輸入法可能是全形或半形，先統一
  const base = await crypto.subtle.importKey('raw', bytes(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, base, { name: 'AES-GCM', length: 256 }, false, [use]);
}
// 檔頭也一起驗證，被改過就打不開
const params = (iv) => ({ name: 'AES-GCM', iv, additionalData: bytes(`${FORMAT}/${VERSION}/${ITERATIONS}`) });

export async function pack(settings, password, now = new Date()) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const { places, phone, contacts, note, scenario } = settings;
  const plain = bytes(JSON.stringify({ made_at: now.toISOString(), settings: { places, phone, contacts, note, scenario } }));
  const data = await crypto.subtle.encrypt(params(iv), await key(password, salt, 'encrypt'), plain);
  return JSON.stringify({ format: FORMAT, version: VERSION, iterations: ITERATIONS, salt: to64(salt), iv: to64(iv), data: to64(data) }, null, 1);
}

export function check(content) {
  let file;
  try { file = JSON.parse(content.replace(/^\uFEFF/, '')); } catch { file = null; }
  if (file?.format !== FORMAT) throw new BackupError(t('這不是求生地圖的備份檔。'));
  if (file.version !== VERSION || file.iterations !== ITERATIONS) throw new BackupError(t('這份備份的版本不同。請先更新地圖再試。'));
  return file;
}
export async function unpack(content, password) {
  const file = check(content);
  try {
    const plain = await crypto.subtle.decrypt(params(from64(file.iv)), await key(password, from64(file.salt), 'decrypt'), from64(file.data));
    const { made_at, settings } = JSON.parse(new TextDecoder().decode(plain));
    return { made_at, settings: normalize(settings) };
  } catch { throw new BackupError(t('打不開。密碼不對，或檔案已經損壞。')); }
}
