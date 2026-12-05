"use server";
import { calistir, rpc, tabloYaz } from "@/lib/aksiyon";
import { formMetin, formSayi } from "@/lib/bicim";
import { yoneticiSart } from "@/lib/oturum";

export async function dovizBozdur(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/finans", async () => {
    const kur = await rpc<number>("doviz_bozdur", { p_eur: formSayi(f, "eur"), p_para: formMetin(f, "para"), p_alinan: formSayi(f, "alinan"), p_aciklama: formMetin(f, "aciklama") });
    return `Bozdurma kaydedildi. Yeni kur: 1 € = ${Number(kur).toFixed(4)} ${formMetin(f, "para")} (bir sonraki bozdurmaya kadar geçerli)`;
  });
}

export async function kurGir(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/finans", async () => {
    await tabloYaz("kurlar", "insert", { para: formMetin(f, "para"), eur_karsiligi: formSayi(f, "kur"), kaynak: "elle", tarih: formMetin(f, "tarih") || undefined });
    return "Kur kaydedildi";
  });
}

export async function kasaHareketi(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/finans", async () => {
    await rpc("kasa_hareketi_ekle", { p_yon: formMetin(f, "yon"), p_kategori: formMetin(f, "kategori"), p_tutar: formSayi(f, "tutar"), p_para: formMetin(f, "para"), p_aciklama: formMetin(f, "aciklama") });
    return "Kasa hareketi kaydedildi";
  });
}

export async function karDagit(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/finans", async () => {
    const kime = formMetin(f, "kime");
    if (!kime) throw new Error("Kime dağıtıldığını yazın");
    const not = formMetin(f, "not");
    await rpc("kasa_hareketi_ekle", { p_yon: "cikis", p_kategori: "kar_dagitimi", p_tutar: formSayi(f, "tutar"), p_para: formMetin(f, "para"),
      p_aciklama: `Kâr dağıtımı: ${kime}${not ? " — " + not : ""}` });
    return "Kâr dağıtımı toplam kasadan düşüldü";
  });
}

export async function odemeEkle(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/finans", async () => {
    const vade = formMetin(f, "vade");
    const kosul = formMetin(f, "kosul");
    if (!vade && !kosul) throw new Error("Vade tarihi ya da koşul seçin");
    await tabloYaz("odemeler", "insert", { alacakli: formMetin(f, "alacakli"), tutar: formSayi(f, "tutar"), para: formMetin(f, "para"), vade: vade || null, kosul: kosul || null, aciklama: formMetin(f, "aciklama") });
    return "Ödeme hatırlatması eklendi";
  });
}

export async function odemeYap(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/finans", async () => {
    await rpc("odeme_yap", { p_odeme: formMetin(f, "id"), p_kasadan: f.get("kasadan") !== "hayir" });
    return "Ödeme kapatıldı";
  });
}
