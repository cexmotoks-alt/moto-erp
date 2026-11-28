"use server";
import { calistir, tabloYaz } from "@/lib/aksiyon";
import { formMetin } from "@/lib/bicim";
import { yoneticiSart } from "@/lib/oturum";

export async function yayinlandi(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/pazarlama", async () => {
    await tabloYaz("icerikler", "update", { durum: "yayinda", yayin_linki: formMetin(f, "link") }, formMetin(f, "id"));
    return "İçerik yayında olarak işaretlendi";
  });
}

export async function ilanDurum(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/pazarlama", async () => {
    await tabloYaz("ilanlar", "update", { durum: formMetin(f, "durum"), dis_link: formMetin(f, "link") || undefined, son_kontrol: new Date().toISOString() }, formMetin(f, "id"));
    return "İlan güncellendi";
  });
}
