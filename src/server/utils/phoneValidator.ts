/**
 * Phone number validation utility
 * Uses libphonenumber-js for robust E.164 validation
 */

import { parsePhoneNumber, isValidPhoneNumber, getCountryCallingCode } from 'libphonenumber-js';

export function validatePhoneNumber(phone: string, defaultCountry: string = 'IN'): { valid: boolean; e164?: string; error?: string } {
  if (!phone || typeof phone !== 'string') {
    return { valid: false, error: 'Phone number is required' };
  }

  try {
    // Try to parse with default country
    const parsed = parsePhoneNumber(phone.trim(), defaultCountry as any);
    
    if (!parsed || !parsed.isValid()) {
      return { valid: false, error: 'Invalid phone number format' };
    }

    return { valid: true, e164: parsed.format('E.164') };
  } catch (error: any) {
    return { valid: false, error: `Invalid phone number: ${error.message}` };
  }
}

export function sanitizePhoneNumber(phone: string): string {
  // Remove all non-digit characters
  return phone.replace(/[^\d]/g, '');
}

export function isE164Format(phone: string): boolean {
  // E.164 format: +[country code][number]
  return /^\+\d{1,15}$/.test(phone);
}
