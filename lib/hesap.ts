import "server-only";
import { tabloYaz } from "@/lib/aksiyon";
import { servisIstemcisi } from "@/lib/supabase/sunucu";

/** Panel girişi açar (Supabase hesabı + profil). Çağırmadan önce yönetici kontrolü yapılmış olmalı. */
export async function hesapAc(v: { email: string; sifre: string; ad: string; rol: "yonetici" | "ortak" | "bayi" | "kasiyer"; musteriId?: string | null; dil?: string }) {
  if (!v.email) throw new Error("E-posta zorunlu");
  if (v.sifre.length < 10) throw new Error("Geçici şifre en az 10 karakter olmalı");
  if (v.rol === "bayi" && !v.musteriId) throw new Error("Bayi seçilmedi");
  const { data, error } = await servisIstemcisi().auth.admin.createUser({ email: v.email, password: v.sifre, email_confirm: true, user_metadata: { ad: v.ad } });
  if (error) {
    const anahtar = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
    const tur = anahtar.startsWith("sb_secret_") ? "sb_secret" : anahtar.startsWith("sb_publishable_") ? "sb_publishable (YANLIŞ)" : anahtar.startsWith("eyJ") ? "eyJ (eski tip)" : "tanımsız/bilinmiyor";
    if (/already|registered|exists/i.test(error.message)) throw new Error("Bu e-posta ile zaten bir hesap var");
    throw new Error(`Giriş açılamadı. Supabase cevabı: "${error.message}" (kod ${error.status ?? "?"}) · Vercel'deki anahtar türü: ${tur}`);
  }
  await tabloYaz("profiller", "update", { rol: v.rol, ad: v.ad, musteri_id: v.rol === "bayi" ? v.musteriId : null, dil: v.dil || "tr" }, data.user.id);
  return `${v.email} için giriş açıldı. Geçici şifreyi kişiye güvenli yoldan iletin; ilk girişte değiştirmesini isteyin.`;
}
