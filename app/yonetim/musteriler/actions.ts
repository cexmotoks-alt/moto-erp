"use server";
import { calistir, rpc, tabloYaz } from "@/lib/aksiyon";
import { formMetin, formSayi } from "@/lib/bicim";
import { hesapAc } from "@/lib/hesap";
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
    const email = formMetin(f, "email");
    const sifre = formMetin(f, "sifre");
    if (email && v.tip !== "bayi") throw new Error("Panel girişi sadece bayiye açılır (Tip: Bayi seçin)");
    if (email && sifre.length < 10) throw new Error("Geçici şifre en az 10 karakter olmalı");
    const yeniId = await tabloYaz("musteriler", id ? "update" : "insert", v, id || undefined);
    if (!email) return id ? "Müşteri güncellendi" : v.tip === "bayi" ? "Bayi eklendi. Panel girişi açmak için aşağıdaki 'Bayiye panel girişi aç' formunu kullanın." : "Müşteri eklendi";
    try {
      return `Bayi eklendi. ${await hesapAc({ email, sifre, ad: v.ad as string, rol: "bayi", musteriId: id || yeniId, dil: formMetin(f, "dil") || "sq" })}`;
    } catch (e) {
      return `Bayi eklendi ama panel girişi açılamadı: ${(e as Error).message}`;
    }
  });
}

export async function tahsilatGir(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/musteriler", async () => {
    await rpc("tahsilat_ekle", { p_musteri: formMetin(f, "musteri_id"), p_tutar: formSayi(f, "tutar"), p_para: formMetin(f, "para"), p_aciklama: formMetin(f, "aciklama") });
    return "Tahsilat kaydedildi, kasaya girdi";
  });
}

export async function bayiGirisiAc(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/musteriler", async () => {
    const musteriId = formMetin(f, "musteri_id");
    if (!musteriId) throw new Error("Bayi seçin");
    return hesapAc({ email: formMetin(f, "email"), sifre: formMetin(f, "sifre"), ad: formMetin(f, "ad_kisi") || formMetin(f, "bayi_ad"), rol: "bayi", musteriId, dil: formMetin(f, "dil") || "sq" });
  });
}

export async function bayiKuraliKaydet(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/musteriler", async () => {
    const tur = formMetin(f, "tur");
    await rpc("bayi_kural_kaydet", { p_musteri: formMetin(f, "musteri_id"), p_urun: formMetin(f, "urun_id"), p_tur: tur });
    return tur ? "Bayiye özel satış şekli kaydedildi" : "Bayiye özel kural kaldırıldı (ürünün kendi ayarı geçerli)";
  });
}
