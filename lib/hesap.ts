import "server-only";
import { tabloYaz } from "@/lib/aksiyon";
import { servisIstemcisi } from "@/lib/supabase/sunucu";

/** Panel girişi açar (Supabase hesabı + profil). Çağırmadan önce yönetici kontrolü yapılmış olmalı. */
export async function hesapAc(v: { email: string; sifre: string; ad: string; rol: "yonetici" | "ortak" | "bayi"; musteriId?: string | null; dil?: string }) {
  if (!v.email) throw new Error("E-posta zorunlu");
  if (v.sifre.length < 10) throw new Error("Geçici şifre en az 10 karakter olmalı");
  if (v.rol === "bayi" && !v.musteriId) throw new Error("Bayi seçilmedi");
  const { data, error } = await servisIstemcisi().auth.admin.createUser({ email: v.email, password: v.sifre, email_confirm: true, user_metadata: { ad: v.ad } });
  if (error) throw new Error(/not allowed|invalid api key|jwt/i.test(error.message)
    ? "Giriş açılamadı: Vercel'deki SUPABASE_SERVICE_ROLE_KEY yanlış (sb_secret_ ile başlayan anahtar olmalı)"
    : /already|registered|exists/i.test(error.message) ? "Bu e-posta ile zaten bir hesap var" : error.message);
  await tabloYaz("profiller", "update", { rol: v.rol, ad: v.ad, musteri_id: v.rol === "bayi" ? v.musteriId : null, dil: v.dil || "tr" }, data.user.id);
  return `${v.email} için giriş açıldı. Geçici şifreyi kişiye güvenli yoldan iletin; ilk girişte değiştirmesini isteyin.`;
}
