"use server";
import { calistir, tabloYaz } from "@/lib/aksiyon";
import { formMetin, formSayi } from "@/lib/bicim";
import { yoneticiSart } from "@/lib/oturum";

export async function tedarikciEkle(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/tedarikciler", async () => {
    const ad = formMetin(f, "ad");
    if (!ad) throw new Error("Firma adı zorunlu");
    const iletisim = formMetin(f, "iletisim");
    if (/\bIBAN\b|TR\d{2}\s?\d{4}/i.test(iletisim)) throw new Error("Banka bilgisi (IBAN) buraya yazılmaz");
    await tabloYaz("tedarikciler", "insert", {
      ad, ulke: formMetin(f, "ulke") || "TR", sehir: formMetin(f, "sehir"), iletisim,
      urun_gruplari: formMetin(f, "urun_gruplari"), odeme_sarti: formMetin(f, "odeme_sarti"),
      teslim_suresi_gun: formMetin(f, "teslim_suresi_gun") ? formSayi(f, "teslim_suresi_gun") : null, notlar: formMetin(f, "notlar"),
    });
    return "Tedarikçi eklendi";
  });
}

export async function notEkle(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/tedarikciler", async () => {
    await tabloYaz("tedarikci_notlari", "insert", {
      tedarikci_id: formMetin(f, "tedarikci_id"), tur: formMetin(f, "tur") || "not", metin: formMetin(f, "metin"),
      hatirlatma_tarihi: formMetin(f, "hatirlatma_tarihi") || null,
    });
    return "Not kaydedildi";
  });
}

export async function puanEkle(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/tedarikciler", async () => {
    await tabloYaz("tedarikci_puanlari", "insert", {
      tedarikci_id: formMetin(f, "tedarikci_id"), kalite: formSayi(f, "kalite"), teslimat: formSayi(f, "teslimat"),
      fiyat: formSayi(f, "fiyat"), iletisim: formSayi(f, "iletisim"), notlar: formMetin(f, "notlar"),
    });
    return "Puan kaydedildi";
  });
}

export async function teklifEkle(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/tedarikciler", async () => {
    await tabloYaz("teklifler", "insert", {
      tedarikci_id: formMetin(f, "tedarikci_id"), urun_id: formMetin(f, "urun_id") || null, urun_tanimi: formMetin(f, "urun_tanimi"),
      birim_fiyat: formSayi(f, "birim_fiyat"), para: formMetin(f, "para"), adet: formSayi(f, "adet"),
      moq: formMetin(f, "moq") ? formSayi(f, "moq") : null, mense: formMetin(f, "mense") || "TR",
      teslim_suresi_gun: formMetin(f, "teslim_suresi_gun") ? formSayi(f, "teslim_suresi_gun") : null,
      gecerlilik: formMetin(f, "gecerlilik") || null, notlar: formMetin(f, "notlar"),
    });
    return "Teklif kaydedildi";
  });
}

export async function hatirlatmaTamam(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/tedarikciler", async () => {
    await tabloYaz("tedarikci_notlari", "update", { tamamlandi: true }, formMetin(f, "id"));
    return "Hatırlatma kapatıldı";
  });
}
