/**
 * CRM mobile write helpers — CryptoJS AES + SHA256 hash (same as CRM CryptoService).
 */
import CryptoJS from 'crypto-js';
import { getRandomBytes } from 'expo-crypto';

/** OpenSSL-salted AES ciphertext ("U2FsdGVkX1…"), matching CRM encrypt(). */
export function encryptMobile(plainMobile: string, key: string): string {
  const value = String(plainMobile ?? '').trim();
  if (!value || !key) return value;

  // React Native may not expose the Web Crypto API that CryptoJS uses for salts.
  const bytes = getRandomBytes(8);
  if (bytes.length !== 8) {
    throw new Error('Couldn’t generate a secure encryption salt.');
  }
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  const salt = CryptoJS.enc.Hex.parse(hex);

  return CryptoJS.AES.encrypt(value, key, { salt }).toString();
}

/** Search hash for bare mobile digits — CRM `hashMobile`. */
export function hashMobile(plainMobile: string): string {
  const value = String(plainMobile ?? '').trim();
  if (!value) return '';
  return CryptoJS.SHA256(value).toString(CryptoJS.enc.Hex);
}
