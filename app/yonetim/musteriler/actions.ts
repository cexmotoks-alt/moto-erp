"use server";
import { calistir, rpc, tabloYaz } from "@/lib/aksiyon";
import { formMetin, formSayi } from "@/lib/bicim";
import { yoneticiSart } from "@/lib/oturum";

export async function musteriKaydet(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/musteriler", async () => {
    const id = formMetin(f, "id");
    const v = {
      ad: formMetin(f, "ad"), tip: formMetin(f, "tip") || "perakende", telefon: formMetin(f, "telefon"),
      sehir: formMetin(f, "sehir"), ulke: formMetin(f, "ulke") || "XK",
      indirim_orani: formSayi(f, "indirim", 0) / 100, konsinye_limit_eur: formSayi(f, "limit", 0),
      vade_gun: formSayi(f, "vade_gun", 0), notlar: formMetin(f, "notlar"),
    };
    if (!v.ad) throw new Error("Ad zorunlu");
    await tabloYaz("musteriler", id ? "update" : "insert", v, id || undefined);
    return id ? "Müşteri güncellendi" : "Müşteri eklendi";
  });
}

export async function tahsilatGir(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/musteriler", async () => {
    await rpc("tahsilat_ekle", { p_musteri: formMetin(f, "musteri_id"), p_tutar: formSayi(f, "tutar"), p_para: formMetin(f, "para"), p_aciklama: formMetin(f, "aciklama") });
    return "Tahsilat kaydedildi, kasaya girdi";
  });
}
