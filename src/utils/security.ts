import { SecurityConfig } from '../types';

export const MASTER_ADMIN_EMAIL = 'birredda@gmail.com';

/**
 * Computes SHA-256 hex digest using Web Crypto API so passwords and passepartout
 * are never persisted in plaintext locally or in Firestore.
 */
export async function sha256Hex(plainText: string): Promise<string> {
  const clean = plainText.trim();
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const encoded = new TextEncoder().encode(`OMNIADESK_SALT_V1::${clean}`);
    const digest = await window.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Simple fallback hash for restricted non-secure origins
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  const full = `OMNIADESK_SALT_V1::${clean}`;
  for (let i = 0; i < full.length; i++) {
    const ch = full.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function verifyAccessPassword(
  input: string,
  config: SecurityConfig
): Promise<boolean> {
  if (!config.accessPasswordEnabled || !config.accessPasswordHash) return true;
  const hash = await sha256Hex(input);
  return hash === config.accessPasswordHash;
}

export async function verifyAdminPassepartout(
  emailInput: string,
  passepartoutInput: string,
  config: SecurityConfig
): Promise<boolean> {
  const normEmail = emailInput.trim().toLowerCase();
  const rawAdmin = (config.adminEmail || MASTER_ADMIN_EMAIL).trim().toLowerCase();
  const expectedEmail = rawAdmin === 'pires82@libero.it' ? MASTER_ADMIN_EMAIL.toLowerCase() : rawAdmin;
  if (normEmail !== expectedEmail) return false;
  if (!config.passepartoutHash) return false;
  const hash = await sha256Hex(passepartoutInput);
  return hash === config.passepartoutHash;
}

export async function verifyPassepartoutCode(
  passepartoutInput: string,
  config: SecurityConfig
): Promise<boolean> {
  if (!config.passepartoutHash || !passepartoutInput.trim()) return false;
  const hash = await sha256Hex(passepartoutInput);
  return hash === config.passepartoutHash;
}

export function isVerifiedGoogleAdmin(email?: string | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === MASTER_ADMIN_EMAIL.toLowerCase();
}
