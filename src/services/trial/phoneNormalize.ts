/**
 * Türkiye telefon normalizasyonu — duplicate demo karşılaştırması için.
 * UI formatı ile karıştırılmaz; DB'de E.164-benzeri +90XXXXXXXXXX tutulur.
 */

export class PhoneNormalizeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PhoneNormalizeError";
  }
}

/** Yalnızca rakamları bırak */
function digitsOnly(raw: string): string {
  return raw.replace(/\D/g, "");
}

/**
 * TR cep/sabit: +90 + 10 hane (5XXXXXXXXX veya sabit 2XXXXXXXXX).
 * Kabul: 0532..., 532..., +90 532..., 0090 532..., 90 532...
 */
export function normalizeTrPhone(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new PhoneNormalizeError("Telefon numarası zorunludur.");
  }
  let d = digitsOnly(trimmed);
  if (d.startsWith("0090")) d = d.slice(4);
  else if (d.startsWith("90") && d.length >= 12) d = d.slice(2);
  if (d.startsWith("0") && d.length === 11) d = d.slice(1);
  if (d.length !== 10) {
    throw new PhoneNormalizeError("Geçerli bir Türkiye telefon numarası girin.");
  }
  if (!/^[2-5]/.test(d)) {
    throw new PhoneNormalizeError("Geçerli bir Türkiye telefon numarası girin.");
  }
  return `+90${d}`;
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidEmail(raw: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(raw));
}
