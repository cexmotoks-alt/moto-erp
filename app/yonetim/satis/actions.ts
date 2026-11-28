"use server";
import { calistir, rpc } from "@/lib/aksiyon";
import { formMetin } from "@/lib/bicim";
import { kalemleriOku } from "@/lib/kalemler";
import { profilAl, yoneticiSart } from "@/lib/oturum";

export async function satisKaydet(f: FormData) {
  await yoneticiSart();
  const p = await profilAl();
  await calistir("/yonetim/satis", async () => {
    const tur = formMetin(f, "tur");
    const musteri = formMetin(f, "musteri_id") || null;
    if (tur !== "pesin" && !musteri) throw new Error("Veresiye ve konsinye satışta müşteri/bayi seçilmeli");
    await rpc("satis_olustur", {
      p_kalemler: kalemleriOku(f, true), p_tur: tur, p_kanal: formMetin(f, "kanal"), p_musteri: musteri,
      p_para: formMetin(f, "para"), p_tarih: formMetin(f, "tarih") || new Date().toISOString().slice(0, 10),
      p_notlar: formMetin(f, "notlar"), p_olusturan: p?.ad || p?.email || "yonetici",
      p_onayla: true, p_limit_onay: f.get("limit_onay") === "on",
    });
    return "Satış kaydedildi: stok düştü, kâr güncellendi";
  });
}

export async function satisOnayla(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/satis", async () => {
    await rpc("satis_onayla", { p_satis: formMetin(f, "id"), p_limit_onay: f.get("limit_onay") === "on" });
    return "Satış onaylandı";
  });
}

export async function satisIptal(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/satis", async () => {
    await rpc("satis_iptal", { p_satis: formMetin(f, "id"), p_neden: formMetin(f, "neden") || "Yönetici iptali" });
    return "Satış iptal edildi; stok ve kasa geri alındı";
  });
}
