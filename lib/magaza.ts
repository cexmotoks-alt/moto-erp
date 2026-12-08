import "server-only";
import { supabase } from "@/lib/supabase/sunucu";
import type { Dil } from "@/lib/sozluk";

/** Herkese açık mağaza ürünü: liste fiyatı ve stok durumu. Maliyet, tedarikçi, toptan fiyat YOK. */
export type MagazaUrun = { urun_id: string; kod: string; ad_tr: string; ad_sq: string; aciklama_tr: string; aciklama_sq: string;
  kategori_tr: string | null; kategori_sq: string | null; fiyat_eur: number; stok_durumu: "var" | "az" | "yok"; gorsel_yol: string | null; uyumlu_modeller: string | null;
  ana_kategori_tr: string | null; ana_kategori_sq: string | null };

export async function magazaKatalog() {
  const db = await supabase();
  const { data, error } = await db.rpc("magaza_katalog");
  return { urunler: (data ?? []) as MagazaUrun[], error };
}

export const mAd = (u: MagazaUrun, dil: Dil) => (dil === "sq" ? u.ad_sq || u.ad_tr : u.ad_tr || u.ad_sq);
/** Ana kategori (ör. Kask); ürün doğrudan ana kategorideyse kendisi. */
export const mAnaKategori = (u: MagazaUrun, dil: Dil) => (dil === "sq" ? u.ana_kategori_sq || u.ana_kategori_tr : u.ana_kategori_tr) ?? mKategori(u, dil);
export const mKategori = (u: MagazaUrun, dil: Dil) => (dil === "sq" ? u.kategori_sq || u.kategori_tr : u.kategori_tr) ?? "";
export const mAciklama = (u: MagazaUrun, dil: Dil) => ((dil === "sq" ? u.aciklama_sq || u.aciklama_tr : u.aciklama_tr || u.aciklama_sq) ?? "").trim();
