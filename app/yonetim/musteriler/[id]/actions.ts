"use server";
import { calistir, rpc, tabloYaz } from "@/lib/aksiyon";
import { formMetin } from "@/lib/bicim";
import { yoneticiSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";

const TURLER = ["pesin", "veresiye", "konsinye"];

/** Bayinin kategori kuralları: sadece DEĞİŞENLER gönderilir. */
export async function kategoriKurallariKaydet(f: FormData) {
  await yoneticiSart();
  const id = formMetin(f, "musteri_id");
  await calistir(`/yonetim/musteriler/${id}`, async () => {
    const db = await supabase();
    const { data: mevcut } = await db.from("bayi_kategori_kurallari").select("kategori_id, tur").eq("musteri_id", id);
    const eski = new Map((mevcut ?? []).map((k) => [k.kategori_id as string, k.tur as string]));
    const degisen: { kategori_id: string; tur: string }[] = [];
    for (const [ad, v] of f.entries()) {
      if (!ad.startsWith("k_")) continue;
      const kat = ad.slice(2);
      const tur = String(v);
      if (tur !== "" && !TURLER.includes(tur)) continue;
      if ((eski.get(kat) ?? "") !== tur) degisen.push({ kategori_id: kat, tur });
    }
    if (!degisen.length) return "Değişiklik yok";
    await rpc("bayi_kategori_kurallari_toplu", { p_musteri: id, p_kurallar: degisen });
    return `${degisen.length} kategori kuralı kaydedildi`;
  });
}

export async function urunIstisnasiKaydet(f: FormData) {
  await yoneticiSart();
  const id = formMetin(f, "musteri_id");
  await calistir(`/yonetim/musteriler/${id}`, async () => {
    const tur = formMetin(f, "tur");
    await rpc("bayi_kural_kaydet", { p_musteri: id, p_urun: formMetin(f, "urun_id"), p_tur: tur });
    return tur ? "Ürün istisnası kaydedildi" : "Ürün istisnası kaldırıldı";
  });
}

export async function rotaGunuKaydet(f: FormData) {
  await yoneticiSart();
  const id = formMetin(f, "musteri_id");
  await calistir(`/yonetim/musteriler/${id}`, async () => {
    const g = formMetin(f, "rota_gunu");
    const gun = g === "" ? null : Number(g);
    if (gun !== null && !(Number.isInteger(gun) && gun >= 1 && gun <= 7)) throw new Error("Geçersiz gün");
    await tabloYaz("musteriler", "update", { rota_gunu: gun }, id);
    return gun === null ? "Rota günü kaldırıldı" : "Rota günü kaydedildi";
  });
}
