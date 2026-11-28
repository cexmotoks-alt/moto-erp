"use server";
import { calistir, tabloYaz } from "@/lib/aksiyon";
import { formMetin, formSayi } from "@/lib/bicim";
import { yoneticiSart } from "@/lib/oturum";

const oran = (f: FormData, ad: string) => {
  const v = formMetin(f, ad);
  return v === "" ? null : formSayi(f, ad) / 100;
};

export async function kategoriKaydet(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/kategoriler", async () => {
    const id = formMetin(f, "id");
    const veri = {
      ad_tr: formMetin(f, "ad_tr"), ad_sq: formMetin(f, "ad_sq"),
      ust_id: formMetin(f, "ust_id") || null, sira: formSayi(f, "sira", 0),
      gumruk_tr: oran(f, "gumruk_tr"), gumruk_diger: oran(f, "gumruk_diger"), kdv_orani: oran(f, "kdv_orani"),
      belge_gerekli: f.get("belge_gerekli") === "on",
    };
    if (!veri.ad_tr) throw new Error("Kategori adı (TR) zorunlu");
    await tabloYaz("kategoriler", id ? "update" : "insert", veri, id || undefined);
    return id ? "Kategori güncellendi" : "Kategori eklendi";
  });
}

export async function modelKaydet(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/kategoriler", async () => {
    const veri = { marka: formMetin(f, "marka"), model: formMetin(f, "model"), motor_tipi: formMetin(f, "motor_tipi") };
    if (!veri.marka || !veri.model) throw new Error("Marka ve model zorunlu");
    await tabloYaz("motor_modelleri", "insert", veri);
    return "Motor modeli eklendi";
  });
}
