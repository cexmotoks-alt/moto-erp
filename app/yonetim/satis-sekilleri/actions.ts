"use server";
import { calistir, rpc } from "@/lib/aksiyon";
import { formMetin } from "@/lib/bicim";
import { yoneticiSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";

const TURLER = ["pesin", "veresiye", "konsinye"];

function donus(f: FormData) {
  const p = new URLSearchParams();
  for (const k of ["q", "kategori"]) if (formMetin(f, k)) p.set(k, formMetin(f, k));
  return `/yonetim/satis-sekilleri${p.size ? `?${p}` : ""}`;
}

/** Tablodaki hücreler: sadece DEĞİŞENLER veritabanına gönderilir. */
export async function tabloKaydet(f: FormData) {
  await yoneticiSart();
  await calistir(donus(f), async () => {
    const db = await supabase();
    const [{ data: urunler }, { data: kurallar }] = await Promise.all([
      db.from("urunler").select("id, bayi_odeme_turu"),
      db.from("bayi_urun_kurallari").select("musteri_id, urun_id, tur"),
    ]);
    const genelEski = new Map((urunler ?? []).map((u) => [u.id as string, u.bayi_odeme_turu as string]));
    const kuralEski = new Map((kurallar ?? []).map((k) => [`${k.musteri_id}_${k.urun_id}`, k.tur as string]));
    const genel: Record<string, string> = {};
    const kural: { musteri_id: string; urun_id: string; tur: string }[] = [];
    for (const [ad, v] of f.entries()) {
      const deger = String(v);
      if (ad.startsWith("g_")) {
        const id = ad.slice(2);
        if (genelEski.has(id) && TURLER.includes(deger) && genelEski.get(id) !== deger) genel[id] = deger;
      } else if (ad.startsWith("b_")) {
        const [, m, u] = ad.split("_");
        if (m && u && (deger === "" || TURLER.includes(deger)) && (kuralEski.get(`${m}_${u}`) ?? "") !== deger) kural.push({ musteri_id: m, urun_id: u, tur: deger });
      }
    }
    const adet = Object.keys(genel).length + kural.length;
    if (!adet) return "Değişiklik yok";
    await rpc("satis_sekli_toplu", { p_genel: genel, p_kurallar: kural });
    return `Kaydedildi: ${Object.keys(genel).length} genel ayar, ${kural.length} bayi kuralı`;
  });
}

/** Toplu atama: bir kategorideki (alt kategoriler dahil) tüm aktif ürünler için tek hamlede. */
export async function topluUygula(f: FormData) {
  await yoneticiSart();
  await calistir(donus(f), async () => {
    const hedef = formMetin(f, "hedef"); // "genel" ya da bayi id
    const kategori = formMetin(f, "toplu_kategori");
    const tur = formMetin(f, "tur");
    if (!hedef) throw new Error("Önce kime uygulanacağını seçin");
    if (hedef === "genel" ? !TURLER.includes(tur) : tur !== "" && !TURLER.includes(tur)) throw new Error("Satış şeklini seçin");
    const db = await supabase();
    const [{ data: urunler }, { data: kat }] = await Promise.all([
      db.from("urunler").select("id, kategori_id").eq("aktif", true),
      db.from("kategoriler").select("id, ust_id"),
    ]);
    const altlar = (id: string): string[] => [id, ...(kat ?? []).filter((k) => k.ust_id === id).flatMap((k) => altlar(k.id as string))];
    const izinli = kategori ? new Set(altlar(kategori)) : null;
    const idler = (urunler ?? []).filter((u) => !izinli || (u.kategori_id && izinli.has(u.kategori_id as string))).map((u) => u.id as string);
    if (!idler.length) throw new Error("Bu kategoride satıştaki ürün yok");
    if (hedef === "genel") await rpc("satis_sekli_toplu", { p_genel: Object.fromEntries(idler.map((i) => [i, tur])), p_kurallar: [] });
    else await rpc("satis_sekli_toplu", { p_genel: {}, p_kurallar: idler.map((i) => ({ musteri_id: hedef, urun_id: i, tur })) });
    return `${idler.length} ürüne uygulandı`;
  });
}
