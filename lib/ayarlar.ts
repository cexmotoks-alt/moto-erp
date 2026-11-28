import "server-only";
import type { Kurlar, MaliyetParametreleri, Mense } from "./is-kurallari/maliyet";
import { VARSAYILAN_PARAMETRELER } from "./is-kurallari/maliyet";
import { supabase } from "./supabase/sunucu";

/** Her para birimi için en son girilen gerçek kur (1 EUR = x). */
export async function guncelKurlar(): Promise<Kurlar & { tarihler: Record<string, string> }> {
  const db = await supabase();
  const { data } = await db.from("kurlar").select("para, eur_karsiligi, tarih").order("tarih", { ascending: false }).order("olusturma", { ascending: false });
  const k: Kurlar & { tarihler: Record<string, string> } = { tarihler: {} };
  for (const r of data ?? []) {
    if (!(r.para in k.tarihler)) {
      (k as unknown as Record<string, number>)[r.para] = Number(r.eur_karsiligi);
      k.tarihler[r.para] = r.tarih;
    }
  }
  return k;
}

export async function maliyetParametreleri(kategoriId?: string | null): Promise<MaliyetParametreleri> {
  const db = await supabase();
  const [{ data: ayar }, { data: kat }] = await Promise.all([
    db.from("ayarlar").select("anahtar, deger"),
    db.from("kategoriler").select("id, ust_id, gumruk_tr, gumruk_diger, kdv_orani, belge_gerekli"),
  ]);
  const a = new Map((ayar ?? []).map((r) => [r.anahtar, r.deger]));
  const p: MaliyetParametreleri = {
    ...VARSAYILAN_PARAMETRELER,
    navlunOrani: (a.get("navlun_orani") as Record<Mense, number>) ?? VARSAYILAN_PARAMETRELER.navlunOrani,
    bankaOrani: (a.get("banka_orani") as Record<Mense, number>) ?? VARSAYILAN_PARAMETRELER.bankaOrani,
    kdvUygula: a.get("kdv_uygula") === true,
    kdvOrani: Number(a.get("kdv_orani") ?? VARSAYILAN_PARAMETRELER.kdvOrani),
  };
  // Kategori oranları: boş alanlar üst kategoriden miras alınır
  const katMap = new Map((kat ?? []).map((k) => [k.id, k]));
  let k = kategoriId ? katMap.get(kategoriId) : undefined;
  const bulundu = { tr: false, diger: false, kdv: false };
  while (k) {
    if (!bulundu.tr && k.gumruk_tr !== null) { p.gumrukTr = Number(k.gumruk_tr); bulundu.tr = true; }
    if (!bulundu.diger && k.gumruk_diger !== null) { p.gumrukDiger = Number(k.gumruk_diger); bulundu.diger = true; }
    if (!bulundu.kdv && k.kdv_orani !== null) { p.kdvOrani = Number(k.kdv_orani); bulundu.kdv = true; }
    if (k.belge_gerekli) p.belgeGerekli = true;
    k = k.ust_id ? katMap.get(k.ust_id) : undefined;
  }
  return p;
}
