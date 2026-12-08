/**
 * CRM mobile write helpers — CryptoJS AES + SHA256 hash (same as CRM CryptoService).
 */
import CryptoJS from 'crypto-js';

/** OpenSSL-salted AES ciphertext ("U2FsdGVkX1…"), matching CRM encrypt(). */
export function encryptMobile(plainMobile: string, key: string): string {
  const value = String(plainMobile ?? '').trim();
  if (!value || !key) return value;
  return CryptoJS.AES.encrypt(value, key).toString();
}

/** Search hash for bare mobile digits — CRM `hashMobile`. */
export function hashMobile(plainMobile: string): string {
  const value = String(plainMobile ?? '').trim();
  if (!value) return '';
  return CryptoJS.SHA256(value).toString(CryptoJS.enc.Hex);
}
