"use server";
import { revalidatePath } from "next/cache";
import { hataMetni, rpc } from "@/lib/aksiyon";
import { rolSart } from "@/lib/oturum";

export type KasaUrun = { urun_id: string; kod: string; ad_tr: string; ad_sq: string; fiyat_eur: number | null; depo: number; aktif: boolean };
export type Sonuc<T> = { ok: true; veri: T } | { ok: false; hata: string };

/** Okutulan barkod / ürün kodu → ürün (maliyet gelmez). */
export async function urunBul(kod: string): Promise<Sonuc<KasaUrun>> {
  await rolSart("yonetici", "kasiyer");
  try {
    return { ok: true, veri: await rpc<KasaUrun>("magaza_urun_bul", { p_kod: kod }) };
  } catch (e) {
    return { ok: false, hata: hataMetni(e) };
  }
}

/** Peşin dükkan satışı: onay beklemeden kaydedilir (stok düşer, kasaya girer). Fiyatı sadece yönetici değiştirebilir (veritabanı da kontrol eder). */
export async function satisTamamla(kalemler: { urun_id: string; adet: number; birim_fiyat?: number }[], notlar: string): Promise<Sonuc<{ satis: string; toplam: number }>> {
  const p = await rolSart("yonetici", "kasiyer");
  try {
    const temiz = kalemler.map((k) => ({
      urun_id: String(k.urun_id), adet: Math.trunc(Number(k.adet)),
      ...(p.rol === "yonetici" && k.birim_fiyat !== undefined ? { birim_fiyat: Number(k.birim_fiyat) } : {}),
    }));
    const r = await rpc<{ satis: string; toplam: number }>("magaza_satis", { p_kalemler: temiz, p_notlar: String(notlar ?? "").slice(0, 200) });
    revalidatePath("/kasa");
    return { ok: true, veri: { satis: r.satis, toplam: Number(r.toplam) } };
  } catch (e) {
    return { ok: false, hata: hataMetni(e) };
  }
}
