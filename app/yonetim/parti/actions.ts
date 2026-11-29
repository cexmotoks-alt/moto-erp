"use server";
import { calistir, rpc, tabloYaz } from "@/lib/aksiyon";
import { formMetin, formSayi } from "@/lib/bicim";
import { yoneticiSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { fotoKaydet, UZANTI } from "@/lib/urun-foto";

/** Yeni parti: sevkiyat (SVK) + o partinin tek siparişi (tedarikçi bağlı). Stok HENÜZ girmez. */
export async function partiAc(f: FormData) {
  await yoneticiSart();
  let id = "";
  await calistir("/yonetim/parti", async () => {
    // Tedarikçi bilgisi uygulamaya girilmez; sistem her parti için adsız tek bir "Belirtilmedi" kaydı kullanır
    const db = await supabase();
    const { data: var0 } = await db.from("tedarikciler").select("id").eq("ad", "Belirtilmedi").limit(1).maybeSingle();
    const tedarikci = var0?.id ?? await tabloYaz("tedarikciler", "insert", { ad: "Belirtilmedi" });
    id = await tabloYaz("sevkiyatlar", "insert", { aciklama: formMetin(f, "aciklama"), cikis_tarihi: formMetin(f, "cikis_tarihi") || null, durum: "YOLDA" });
    await tabloYaz("satin_alma_siparisleri", "insert", { tedarikci_id: tedarikci, mense: formMetin(f, "mense") || "TR", sevkiyat_id: id, durum: "YOLDA", notlar: "Parti girişi" });
    return "Parti açıldı. Şimdi ürünleri tek tek ekleyin.";
  }, () => `/yonetim/parti/${id}`);
}

/** Partiye ürün ekler. Yeni ürünse kartı açar. Fotoğraf yoksa (üründe de yoksa) kaydetmez. */
export async function partiyeUrunEkle(f: FormData) {
  await yoneticiSart();
  const partiId = formMetin(f, "parti_id");
  await calistir(`/yonetim/parti/${partiId}`, async () => {
    const db = await supabase();
    const dosya = f.get("dosya");
    const fotoVar = dosya instanceof File && dosya.size > 0;
    if (fotoVar && !UZANTI[(dosya as File).type]) throw new Error("Sadece JPG, PNG veya WEBP yüklenebilir");
    const adet = formSayi(f, "adet");
    const fiyat = formSayi(f, "birim_fiyat");
    if (!(adet > 0) || !Number.isInteger(adet)) throw new Error("Adet 1 veya daha büyük tam sayı olmalı");
    if (!(fiyat >= 0)) throw new Error("Alış fiyatı eksik");
    const para = formMetin(f, "para") || "TRY";

    const { data: sip } = await db.from("satin_alma_siparisleri").select("id").eq("sevkiyat_id", partiId).eq("durum", "YOLDA").maybeSingle();
    if (!sip) throw new Error("Bu parti kapalı ya da bulunamadı");

    let urunId = formMetin(f, "urun_id");
    let yeni = false;
    if (!urunId) {
      const ad = formMetin(f, "ad_tr");
      if (!ad) throw new Error("Mevcut ürün seçin ya da yeni ürünün adını yazın");
      if (!fotoVar) throw new Error("Yeni ürün için fotoğraf zorunlu");
      if (formMetin(f, "liste_fiyat_eur") === "") throw new Error("Yeni ürün için liste satış fiyatı zorunlu");
      urunId = await tabloYaz("urunler", "insert", {
        ad_tr: ad, ad_sq: formMetin(f, "ad_sq"), kategori_id: formMetin(f, "kategori_id") || null,
        liste_fiyat_eur: formSayi(f, "liste_fiyat_eur"), min_stok: formSayi(f, "min_stok", 5),
      });
      yeni = true;
    } else {
      const { data: u } = await db.from("urunler").select("ana_gorsel_id").eq("id", urunId).single();
      if (!u?.ana_gorsel_id && !fotoVar) throw new Error("Bu ürünün fotoğrafı yok, fotoğraf ekleyin");
    }
    if (fotoVar) await fotoKaydet(urunId, dosya as File);

    let kur = 1;
    if (para !== "EUR") {
      try { kur = await rpc<number>("kur_al", { p_para: para }); }
      catch { throw new Error(`${para} kuru henüz yok. Finans sayfasında "Döviz bozdurdum" ile bir kez euro bozdurmanızı girin (ör. 2200 € → 123000 ${para}). Sonra kur kendiliğinden kullanılır, bir sonraki bozdurmaya kadar değişmez.`); }
    }
    const { error } = await db.from("satin_alma_kalemleri").insert({ siparis_id: sip.id, urun_id: urunId, adet, birim_fiyat: fiyat, para, kur });
    if (error) throw new Error(error.message);
    return `${yeni ? "Yeni ürün açıldı ve " : ""}partiye eklendi (${adet} adet). Stok parti kapanınca girer.`;
  });
}

export async function partidenKalemSil(f: FormData) {
  await yoneticiSart();
  const partiId = formMetin(f, "parti_id");
  await calistir(`/yonetim/parti/${partiId}`, async () => {
    const db = await supabase();
    const { error } = await db.from("satin_alma_kalemleri").delete().eq("id", formMetin(f, "kalem_id"));
    if (error) throw new Error(error.message);
    return "Kalem partiden çıkarıldı";
  });
}
