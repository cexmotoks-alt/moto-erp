/** "Beni hatırla": işaretliyse oturum çerezleri kalıcıdır (400 gün); değilse tarayıcı kapanınca silinir. */
export const HATIRLA_CEREZ = "hatirla";
export const EMAIL_CEREZ = "son_email";
export const BIR_YIL = 60 * 60 * 24 * 365;

type Secenek = { maxAge?: number; expires?: Date | number | string } & Record<string, unknown>;

/** Supabase oturum çerezinin seçeneklerini "beni hatırla" tercihine göre ayarlar. Çıkışta silme (maxAge 0) korunur. */
export function oturumSecenek<T extends Secenek | undefined>(secenek: T, hatirla: string | undefined): T {
  if (hatirla !== "0" || !secenek || secenek.maxAge === 0) return secenek;
  const { maxAge: _m, expires: _e, ...kalan } = secenek;
  return kalan as T;
}
