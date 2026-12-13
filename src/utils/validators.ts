import { findStateByCode } from '../constants/indianStates';

const GSTIN_REGEX =
  /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[6-9][0-9]{9}$/;
const HSN_SAC_REGEX = /^[0-9]{4,8}$/;

export function normalizeGSTIN(gstin: string): string {
  return gstin.trim().toUpperCase().replace(/\s+/g, '');
}

export function validateGSTIN(
  gstin: string,
  required = false
): { valid: boolean; error?: string; stateCode?: string } {
  const clean = normalizeGSTIN(gstin);
  if (!clean) {
    return required
      ? { valid: false, error: 'GSTIN is required.' }
      : { valid: true };
  }
  if (clean.length !== 15) {
    return { valid: false, error: 'GSTIN must be exactly 15 characters.' };
  }
  if (!GSTIN_REGEX.test(clean)) {
    return {
      valid: false,
      error: 'Invalid GSTIN format (e.g. 27ABCDE1234F1Z5).',
    };
  }
  const stateCode = clean.slice(0, 2);
  if (!findStateByCode(stateCode)) {
    return { valid: false, error: `Unknown GST state code "${stateCode}".` };
  }
  return { valid: true, stateCode };
}

export function validatePhone(
  phone: string,
  required = false
): { valid: boolean; error?: string; normalized?: string } {
  const digits = phone.replace(/[\s\-+()]/g, '').replace(/^91(?=[6-9]\d{9}$)/, '');
  if (!digits) {
    return required
      ? { valid: false, error: 'Phone number is required.' }
      : { valid: true, normalized: '' };
  }
  if (!PHONE_REGEX.test(digits)) {
    return {
      valid: false,
      error: 'Enter a valid 10-digit Indian mobile number.',
    };
  }
  return { valid: true, normalized: digits };
}

export function validateEmail(
  email: string,
  required = true
): { valid: boolean; error?: string } {
  const clean = email.trim();
  if (!clean) {
    return required
      ? { valid: false, error: 'Email address is required.' }
      : { valid: true };
  }
  if (!EMAIL_REGEX.test(clean)) {
    return { valid: false, error: 'Enter a valid email address.' };
  }
  return { valid: true };
}

export function validateHsnSac(
  code: string,
  required = false
): { valid: boolean; error?: string } {
  const clean = code.trim();
  if (!clean) {
    return required
      ? { valid: false, error: 'HSN/SAC code is required.' }
      : { valid: true };
  }
  if (!HSN_SAC_REGEX.test(clean)) {
    return {
      valid: false,
      error: 'HSN/SAC code must be 4 to 8 digits.',
    };
  }
  return { valid: true };
}
