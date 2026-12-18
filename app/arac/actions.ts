"use server";
import { calistir, rpc } from "@/lib/aksiyon";
import { formMetin } from "@/lib/bicim";
import { rolSart } from "@/lib/oturum";

/** Telefondan gelen seçim (JSON). Adet, fiyat ve araç kontrolünü veritabanı yapar. */
function kalemOku(f: FormData): unknown {
  try { return JSON.parse(formMetin(f, "kalemler") || "[]"); } catch { throw new Error("Seçim okunamadı, tekrar deneyin"); }
}
const adetToplam = (k: unknown) => (Array.isArray(k) ? k.reduce((a, x) => a + Number(x?.adet ?? 0), 0) : 0);

/** Araca yükle / araçtan depoya geri koy */
export async function aracHareket(f: FormData) {
  await rolSart("yonetici", "arac");
  const tur = formMetin(f, "tur") === "bosaltma" ? "bosaltma" : "yukleme";
  await calistir(`/arac${tur === "bosaltma" ? "?sekme=arac" : ""}`, async () => {
    const n = await rpc<number>("arac_hareket", { p_tur: tur, p_kalemler: kalemOku(f), p_aciklama: formMetin(f, "aciklama") });
    return tur === "yukleme" ? `Araca ${n} adet yüklendi` : `${n} adet depoya geri kondu`;
  });
}

/** Araçtan satış (peşin / veresiye): satış onaylı yazılır, depo ve araç düşer */
export async function aracSatis(f: FormData) {
  const p = await rolSart("yonetici", "arac");
  await calistir("/arac?sekme=arac", async () => {
    const kalemler = kalemOku(f);
    const tur = formMetin(f, "tur_satis") === "veresiye" ? "veresiye" : "pesin";
    const kod = await rpc<string>("arac_satis", {
      p_kalemler: kalemler, p_tur: tur, p_musteri: formMetin(f, "musteri_id") || null,
      p_notlar: formMetin(f, "notlar"), p_olusturan: p.ad || p.email || (p.rol === "arac" ? "araç elemanı" : "yonetici"), p_limit_onay: f.get("limit_onay") === "on",
    });
    return `Satış ${kod} kaydedildi (${adetToplam(kalemler)} adet, ${tur === "pesin" ? "peşin: kasaya girdi" : "veresiye: borca yazıldı"})`;
  });
}

/** Araçtan bayiye konsinye */
export async function aracKonsinye(f: FormData) {
  await rolSart("yonetici", "arac");
  await calistir("/arac?sekme=arac", async () => {
    const kalemler = kalemOku(f);
    await rpc("arac_konsinye", { p_musteri: formMetin(f, "musteri_id"), p_kalemler: kalemler, p_limit_onay: f.get("limit_onay") === "on", p_aciklama: formMetin(f, "notlar") });
    return `${adetToplam(kalemler)} adet bayiye konsinye verildi`;
  });
}
