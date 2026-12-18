"use server";
import { calistir, rpc } from "@/lib/aksiyon";
import { formMetin } from "@/lib/bicim";
import { yoneticiSart } from "@/lib/oturum";

/** Telefondan gelen seçim: kalemler = [{"urun_id","adet"}] (JSON). Kontrolü veritabanı yapar. */
export async function aracHareket(f: FormData) {
  await yoneticiSart();
  const tur = formMetin(f, "tur") === "bosaltma" ? "bosaltma" : "yukleme";
  await calistir(`/yonetim/arac${tur === "bosaltma" ? "?sekme=arac" : ""}`, async () => {
    let kalemler: unknown;
    try { kalemler = JSON.parse(formMetin(f, "kalemler") || "[]"); } catch { throw new Error("Seçim okunamadı, tekrar deneyin"); }
    const n = await rpc<number>("arac_hareket", { p_tur: tur, p_kalemler: kalemler, p_aciklama: formMetin(f, "aciklama") });
    return tur === "yukleme" ? `Araca ${n} adet yüklendi` : `Araçtan ${n} adet düşüldü`;
  });
}
