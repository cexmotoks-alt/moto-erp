"use server";
import { calistir, rpc, tabloYaz } from "@/lib/aksiyon";
import { formMetin, formSayi } from "@/lib/bicim";
import { yoneticiSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { mockupIsiniBaslat } from "@/lib/mockup-tetik";

function urunVerisi(f: FormData) {
  const fiyat = formMetin(f, "liste_fiyat_eur");
  const v: Record<string, unknown> = {
    ad_tr: formMetin(f, "ad_tr"), ad_sq: formMetin(f, "ad_sq"),
    aciklama_tr: formMetin(f, "aciklama_tr"), aciklama_sq: formMetin(f, "aciklama_sq"),
    kategori_id: formMetin(f, "kategori_id") || null,
    liste_fiyat_eur: fiyat === "" ? null : formSayi(f, "liste_fiyat_eur"),
    min_stok: formSayi(f, "min_stok", 5), birim: formMetin(f, "birim") || "adet",
  };
  const kod = formMetin(f, "kod");
  if (kod) v.kod = kod.toUpperCase();
  if (!v.ad_tr) throw new Error("Ürün adı (TR) zorunlu");
  return v;
}

export async function urunEkle(f: FormData) {
  await yoneticiSart();
  let id = "";
  await calistir("/yonetim/urunler", async () => {
    // Her şey eksiksiz değilse hiçbir şey kaydedilmez (yarım ürün kalmasın)
    const dosya = f.get("dosya");
    if (!(dosya instanceof File) || dosya.size === 0) throw new Error("Ürün fotoğrafı zorunlu");
    if (!UZANTI[dosya.type]) throw new Error("Sadece JPG, PNG veya WEBP yüklenebilir");
    if (formMetin(f, "liste_fiyat_eur") === "") throw new Error("Liste satış fiyatı zorunlu");
    const adet = formSayi(f, "adet");
    const maliyet = formSayi(f, "birim_maliyet_eur");
    if (!(adet > 0)) throw new Error("Stok adedi 0'dan büyük olmalı");
    if (!(maliyet >= 0) || formMetin(f, "birim_maliyet_eur") === "") throw new Error("Birim maliyet (€) zorunlu");

    id = await tabloYaz("urunler", "insert", urunVerisi(f));
    try {
      await fotoKaydet(id, dosya);
      await rpc<string>("acilis_stogu", { p_urun: id, p_adet: adet, p_birim_maliyet_eur: maliyet, p_aciklama: formMetin(f, "aciklama") || "Yeni ürün girişi" });
      await tabloYaz("urunler", "update", { aktif: true }, id);
    } catch (e) {
      return `Ürün kartı açıldı ama tamamlanamadı (${(e as Error).message}). Ürün sayfasından fotoğraf ve stoğu tamamlayın.`;
    }
    return `Ürün eklendi: ${adet} adet stokta, satışa açıldı (satış ve bayi sayfasında görünür).`;
  }, () => `/yonetim/urunler/${id}`);
}

export async function urunGuncelle(f: FormData) {
  await yoneticiSart();
  const id = formMetin(f, "id");
  await calistir(`/yonetim/urunler/${id}`, async () => {
    await tabloYaz("urunler", "update", urunVerisi(f), id);
    return "Ürün güncellendi";
  });
}

export async function aktiflikDegistir(f: FormData) {
  await yoneticiSart();
  const id = formMetin(f, "id");
  const aktif = formMetin(f, "aktif") === "true";
  await calistir(`/yonetim/urunler/${id}`, async () => {
    try {
      await tabloYaz("urunler", "update", { aktif }, id);
    } catch (e) {
      const m = String((e as Error).message);
      if (m.includes("aktif_urun_gorsel_ister")) throw new Error("Görseli olmayan ürün satışa açılamaz. Önce ürün fotoğrafı yükleyin.");
      if (m.includes("aktif_urun_fiyat_ister")) throw new Error("Liste fiyatı olmayan ürün satışa açılamaz.");
      throw e;
    }
    return aktif ? "Ürün satışa açıldı (bayi paneli ve ilanlarda görünür)" : "Ürün satıştan kaldırıldı";
  });
}

const UZANTI: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export async function gorselYukle(f: FormData) {
  await yoneticiSart();
  const id = formMetin(f, "id");
  await calistir(`/yonetim/urunler/${id}`, async () => {
    const dosya = f.get("dosya");
    if (!(dosya instanceof File) || dosya.size === 0) throw new Error("Fotoğraf seçin");
    return fotoKaydet(id, dosya);
  });
}

async function fotoKaydet(id: string, dosya: File): Promise<string> {
  {
    const uz = UZANTI[dosya.type];
    if (!uz) throw new Error("Sadece JPG, PNG veya WEBP yüklenebilir");
    if (dosya.size > 15 * 1024 * 1024) throw new Error("Fotoğraf 15 MB'tan büyük olamaz");
    const db = await supabase();
    const yol = `urunler/${id}/ham-${Date.now()}.${uz}`;
    const { error } = await db.storage.from("medya").upload(yol, dosya, { contentType: dosya.type, upsert: false });
    if (error) throw new Error(`Yükleme başarısız: ${error.message}`);
    const medyaId = await tabloYaz("medya", "insert", { urun_id: id, tur: "ham", yol, onayli: true });
    const { data: u } = await db.from("urunler").select("ana_gorsel_id").eq("id", id).single();
    if (!u?.ana_gorsel_id) await tabloYaz("urunler", "update", { ana_gorsel_id: medyaId }, id);
    if (await mockupIsiniBaslat()) return "Fotoğraf yüklendi. Mock-up'lar birkaç dakika içinde Onay ekranına düşecek.";
    return "Fotoğraf yüklendi. Mock-up'lar bir sonraki otomatik turda Onay ekranına düşecek.";
  }
}

export async function anaGorselYap(f: FormData) {
  await yoneticiSart();
  const id = formMetin(f, "id");
  await calistir(`/yonetim/urunler/${id}`, async () => {
    await tabloYaz("urunler", "update", { ana_gorsel_id: formMetin(f, "medya_id") }, id);
    return "Ana görsel değiştirildi";
  });
}

export async function uyumKaydet(f: FormData) {
  await yoneticiSart();
  const id = formMetin(f, "id");
  await calistir(`/yonetim/urunler/${id}`, async () => {
    const secili = f.getAll("model_id").map(String);
    const db = await supabase();
    const { error: e1 } = await db.from("urun_uyumlari").delete().eq("urun_id", id);
    if (e1) throw new Error(e1.message);
    if (secili.length) {
      const { error } = await db.from("urun_uyumlari").insert(secili.map((model_id) => ({ urun_id: id, model_id })));
      if (error) throw new Error(error.message);
    }
    return `${secili.length} uyumlu model kaydedildi`;
  });
}

export async function acilisStoguGir(f: FormData) {
  await yoneticiSart();
  const id = formMetin(f, "id");
  await calistir(`/yonetim/urunler/${id}`, async () => {
    const kod = await rpc<string>("acilis_stogu", {
      p_urun: id, p_adet: formSayi(f, "adet"), p_birim_maliyet_eur: formSayi(f, "birim_maliyet_eur"),
      p_aciklama: formMetin(f, "aciklama") || "Açılış stoğu",
    });
    return `Stok girişi yapıldı (${kod})`;
  });
}
