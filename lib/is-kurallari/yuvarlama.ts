/**
 * Satış fiyatı yuvarlama (kullanıcının kuralı, 07.12.2026). Hep YUKARI yuvarlar: fiyat hiçbir üründe düşmez.
 *   Perakende (bireysel kurye):  50 €'nun altı → ,90 ile biter (9,90 · 24,90)
 *                                50 € ve üstü  → 5'in katı tam sayı (85 · 120)
 *   Bayi alış (toptan):          10 €'nun altı → 0,50'lik adım (3,50 · 7,00)
 *                                10–50 €       → tam euro (12 · 25)
 *                                50 € ve üstü  → 5'in katı tam sayı (65 · 120)
 * Zaten yuvarlak fiyatlar değişmez: 50 € altı 30,00 · 24,50 · 9,90; 50 € üstü 5'in katı (85 · 120).
 */
export const PAHALI_ESIK = 50;

const sent = (x: number) => Math.round(x * 100);
/** x'i adımın katına yukarı yuvarlar (kuruş hassasiyetiyle; 24,00 → 24,00 kalır). */
const yukari = (x: number, adim: number) => (Math.ceil(sent(x) / sent(adim)) * sent(adim)) / 100;

/** Zaten yuvarlak fiyat dokunulmaz: pahalıda 5'in katı, ucuzda tam euro / ,50 / ,90. */
export const yuvarlakMi = (x: number) => (x >= PAHALI_ESIK ? sent(x) % 500 === 0 : [0, 50, 90].includes(sent(x) % 100));

export function perakendeYuvarla(x: number): number {
  if (!(x > 0)) throw new Error(`Geçersiz fiyat: ${x}`);
  if (yuvarlakMi(x)) return x;
  if (x >= PAHALI_ESIK) return yukari(x, 5);
  const v = Math.floor(x) + 0.9;
  return v >= x - 1e-9 ? Math.round(v * 100) / 100 : Math.floor(x) + 1.9;
}

export function toptanYuvarla(x: number): number {
  if (!(x > 0)) throw new Error(`Geçersiz fiyat: ${x}`);
  if (yuvarlakMi(x)) return x;
  if (x >= PAHALI_ESIK) return yukari(x, 5);
  if (x >= 10) return yukari(x, 1);
  return yukari(x, 0.5);
}
