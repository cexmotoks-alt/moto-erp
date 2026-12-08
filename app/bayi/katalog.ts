import "server-only";
import { supabase } from "@/lib/supabase/sunucu";
import type { Dil } from "@/lib/sozluk";

export type KatalogUrun = { urun_id: string; kod: string; ad_tr: string; ad_sq: string; aciklama_tr: string; aciklama_sq: string; kategori_tr: string | null; kategori_sq: string | null;
  liste_fiyat_eur: number; bayi_fiyat_eur: number; stok_durumu: "var" | "az" | "yok"; gorsel_yol: string | null; uyumlu_modeller: string | null; koli_adet: number | null;
  ana_kategori_tr: string | null; ana_kategori_sq: string | null };

/** Bayinin görebildiği satıştaki ürünler (fiyat bayinin indirimiyle, maliyet/tedarikçi yok). */
export async function katalogAl() {
  const db = await supabase();
  const { data, error } = await db.rpc("bayi_katalog");
  return { urunler: (data ?? []) as KatalogUrun[], error };
}

export const urunAd = (u: KatalogUrun, dil: Dil) => (dil === "sq" ? u.ad_sq || u.ad_tr : u.ad_tr);
export const urunKategori = (u: KatalogUrun, dil: Dil) => (dil === "sq" ? u.kategori_sq || u.kategori_tr : u.kategori_tr) ?? "";
/** Ana kategori (ör. Kask); ürün doğrudan ana kategorideyse kendisi. */
export const urunAnaKategori = (u: KatalogUrun, dil: Dil) => (dil === "sq" ? u.ana_kategori_sq || u.ana_kategori_tr : u.ana_kategori_tr) ?? urunKategori(u, dil);
/** Seçili dilde açıklama; o dilde yoksa diğer dildeki gösterilir. */
export const urunAciklama = (u: KatalogUrun, dil: Dil) => ((dil === "sq" ? u.aciklama_sq || u.aciklama_tr : u.aciklama_tr || u.aciklama_sq) ?? "").trim();
export const stokTon = { var: "rozet-basari", az: "rozet-uyari", yok: "rozet-hata" } as const;
