"use server";
import { calistir, rpc, tabloYaz } from "@/lib/aksiyon";
import { maliyetParametreleri } from "@/lib/ayarlar";
import { formMetin, formSayi } from "@/lib/bicim";
import { gelmisMaliyet, Mense, Para } from "@/lib/is-kurallari/maliyet";
import { kalemleriOku } from "@/lib/kalemler";
import { yoneticiSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";

export async function siparisOlustur(f: FormData) {
  await yoneticiSart();
  let sid = "";
  await calistir("/yonetim/satin-alma", async () => {
    const para = formMetin(f, "para") as Para;
    const mense = formMetin(f, "mense") as Mense;
    const kalemler = kalemleriOku(f, true);
    const kur = para === "EUR" ? 1 : await rpc<number>("kur_al", { p_para: para });
    const db = await supabase();
    const { data: urunler } = await db.from("urunler").select("id, kategori_id").in("id", kalemler.map((k) => k.urun_id));
    const kat = new Map((urunler ?? []).map((u) => [u.id, u.kategori_id]));
    let toplam = 0;
    const satirlar = [];
    for (const k of kalemler) {
      const m = gelmisMaliyet({ birimFiyat: k.birim_fiyat!, para, adet: k.adet, mense, kurlar: { [para]: kur }, parametreler: await maliyetParametreleri(kat.get(k.urun_id)) });
      toplam += m.toplam;
      satirlar.push({ urun_id: k.urun_id, adet: k.adet, birim_fiyat: k.birim_fiyat, para, kur, onhesap_birim_eur: Math.round(m.adetBasiKdvsiz * 10000) / 10000 });
    }
    const butce = formMetin(f, "butce_siniri_eur");
    if (butce && toplam > Number(butce.replace(",", "."))) {
      throw new Error(`Ön-hesap ${toplam.toFixed(2)} € — belirlediğiniz bütçe sınırını (${butce} €) aşıyor. Adedi azaltın ya da sınırı bilerek yükseltin.`);
    }
    sid = await tabloYaz("satin_alma_siparisleri", "insert", {
      tedarikci_id: formMetin(f, "tedarikci_id"), mense, sevkiyat_id: formMetin(f, "sevkiyat_id") || null,
      beklenen_gelis: formMetin(f, "beklenen_gelis") || null, butce_siniri_eur: butce ? Number(butce.replace(",", ".")) : null,
      onhesap_toplam_eur: Math.round(toplam * 100) / 100, notlar: formMetin(f, "notlar"),
      durum: formMetin(f, "sevkiyat_id") ? "YOLDA" : "BEKLIYOR",
    });
    const { error } = await db.from("satin_alma_kalemleri").insert(satirlar.map((s) => ({ ...s, siparis_id: sid })));
    if (error) throw new Error(error.message);
    const vade = formMetin(f, "odeme_vadesi");
    if (vade) {
      const { data: s } = await db.from("satin_alma_siparisleri").select("kod").eq("id", sid).single();
      const tutar = satirlar.reduce((a, s) => a + s.adet * Number(s.birim_fiyat), 0);
      await tabloYaz("odemeler", "insert", { alacakli: `Tedarikçi ödemesi ${s?.kod}`, tutar, para, vade, siparis_id: sid });
    }
    return `Sipariş açıldı. Ön-hesap gelmiş maliyet ${toplam.toFixed(2)} €. Stok mal gelince girer.`;
  });
}

export async function sevkiyatOlustur(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/satin-alma", async () => {
    await tabloYaz("sevkiyatlar", "insert", { aciklama: formMetin(f, "aciklama"), cikis_tarihi: formMetin(f, "cikis_tarihi") || null, durum: "YOLDA" });
    return "Sevkiyat açıldı";
  });
}

export async function hizliAlim(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/satin-alma", async () => {
    const r = await rpc<{ siparis: string; partiler: { birim_maliyet_eur: number }[] }>("hizli_alim", {
      p_tedarikci: formMetin(f, "tedarikci_id"), p_urun: formMetin(f, "urun_id"), p_adet: formSayi(f, "adet"),
      p_birim_fiyat: formSayi(f, "birim_fiyat"), p_para: formMetin(f, "para"), p_masraf_eur: formSayi(f, "masraf_eur", 0),
      p_mal_kasadan: f.get("mal_kasadan") === "on", p_notlar: formMetin(f, "notlar"),
    });
    return `${r.siparis} alındı ve stoğa girdi. Birim maliyet ${Number(r.partiler[0].birim_maliyet_eur).toFixed(2)} €`;
  });
}

export async function malKabul(f: FormData) {
  await yoneticiSart();
  const siparis = formMetin(f, "siparis_id") || null;
  const sevkiyat = formMetin(f, "sevkiyat_id") || null;
  const donus = `/yonetim/satin-alma/kabul?${siparis ? `siparis=${siparis}` : `sevkiyat=${sevkiyat}`}`;
  await calistir(donus, async () => {
    const gelen: Record<string, number> = {};
    for (const [k, v] of f.entries()) if (k.startsWith("gelen_")) gelen[k.slice(6)] = Number(String(v).replace(",", "."));
    const r = await rpc<{ partiler: unknown[] }>("mal_kabul", {
      p_siparis: siparis, p_sevkiyat: sevkiyat, p_gelen: gelen,
      p_navlun_eur: formSayi(f, "navlun_eur", 0), p_gumruk_eur: formSayi(f, "gumruk_eur", 0),
      p_kdv_eur: formSayi(f, "kdv_eur", 0), p_banka_eur: formSayi(f, "banka_eur", 0),
      p_masraflar_kasadan: f.get("masraflar_kasadan") === "on",
    });
    // Stoğa giren, fotoğrafı ve liste fiyatı olan ürünler satışa açılır
    const db = await supabase();
    const ids = (r.partiler as { urun_id?: string }[]).map((x) => x.urun_id).filter(Boolean) as string[];
    if (ids.length) await db.from("urunler").update({ aktif: true }).in("id", ids).not("ana_gorsel_id", "is", null).not("liste_fiyat_eur", "is", null);
    return `Mal kabul edildi: ${r.partiler.length} parti stoğa girdi`;
  }, () => "/yonetim/satin-alma");
}

export async function siparisIptal(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/satin-alma", async () => {
    const db = await supabase();
    const { data, error } = await db.from("satin_alma_siparisleri").update({ durum: "IPTAL" }).eq("id", formMetin(f, "id")).in("durum", ["BEKLIYOR", "YOLDA"]).select("kod");
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error("Sadece gelmemiş sipariş iptal edilebilir");
    return `${data[0].kod} iptal edildi`;
  });
}
