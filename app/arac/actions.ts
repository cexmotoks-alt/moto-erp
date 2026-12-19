"use server";
import { calistir, rpc } from "@/lib/aksiyon";
import { eur, formMetin, formSayi } from "@/lib/bicim";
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
  await calistir(`/arac${tur === "bosaltma" ? "?alt=arac" : ""}`, async () => {
    const kalemler = kalemOku(f);
    // İlk yükleme (depoda kalan adet girildi): depo stoğu sayıma göre güncellenir
    const ilk = tur === "yukleme" && Array.isArray(kalemler) && kalemler.some((k) => k && typeof k === "object" && "depoda" in k);
    if (ilk) {
      const n = await rpc<number>("arac_ilk_yukleme", { p_kalemler: kalemler, p_aciklama: formMetin(f, "aciklama") });
      return `Araca ${n} adet yüklendi. İlk yüklemedeki ürünlerin depo stoğu sayıma göre güncellendi.`;
    }
    const n = await rpc<number>("arac_hareket", { p_tur: tur, p_kalemler: kalemler, p_aciklama: formMetin(f, "aciklama") });
    return tur === "yukleme" ? `Araca ${n} adet yüklendi` : `${n} adet depoya geri kondu`;
  });
}

/** Araçtan satış (peşin / veresiye): satış onaylı yazılır, depo ve araç düşer */
export async function aracSatis(f: FormData) {
  const p = await rolSart("yonetici", "arac");
  await calistir("/arac?alt=arac", async () => {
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
  await calistir("/arac?alt=arac", async () => {
    const kalemler = kalemOku(f);
    await rpc("arac_konsinye", { p_musteri: formMetin(f, "musteri_id"), p_kalemler: kalemler, p_limit_onay: f.get("limit_onay") === "on", p_aciklama: formMetin(f, "notlar") });
    return `${adetToplam(kalemler)} adet bayiye konsinye verildi`;
  });
}

/** Araç kasasından ana kasaya teslim: yönetici "teslim aldım" der */
export async function aracKasaTeslim(f: FormData) {
  await rolSart("yonetici");
  await calistir("/arac?sekme=kasa", async () => {
    const tutar = formSayi(f, "tutar");
    const kalan = await rpc<number>("arac_kasa_teslim", { p_tutar: tutar, p_aciklama: formMetin(f, "aciklama") });
    return `${eur(tutar)} ana kasaya geçti. Araç kasasında kalan: ${eur(kalan)}`;
  });
}

/** Araçtan tahsilat: müşterinin borcundan düşer, para araç kasasına girer */
export async function aracTahsilat(f: FormData) {
  await rolSart("yonetici", "arac");
  await calistir("/arac?sekme=borc", async () => {
    const tutar = formSayi(f, "tutar");
    const kalan = await rpc<number>("arac_tahsilat", { p_musteri: formMetin(f, "musteri_id"), p_tutar: tutar, p_aciklama: formMetin(f, "aciklama") });
    return `${eur(tutar)} tahsil edildi, araç kasasına girdi. Kalan borç: ${eur(kalan)}`;
  });
}

/** Araçtan yeni müşteri kaydı (şartlar 0 başlar, yönetici belirler) */
export async function aracMusteriEkle(f: FormData) {
  await rolSart("yonetici", "arac");
  await calistir("/arac?sekme=borc", async () => {
    const ad = formMetin(f, "ad");
    await rpc("arac_musteri_ekle", {
      p_ad: ad, p_tip: formMetin(f, "tip") === "bayi" ? "bayi" : "perakende",
      p_telefon: formMetin(f, "telefon"), p_sehir: formMetin(f, "sehir"), p_not: formMetin(f, "notlar"),
    });
    return `${ad} müşteri olarak kaydedildi. Peşin satışta hemen seçilebilir; veresiye ve konsinye için yöneticinin limit girmesi gerekir.`;
  });
}

/** Araç ekranından sayım: araçtaki ve depoda kalan gerçek adet; depo stoğu buna göre güncellenir */
export async function aracSayim(f: FormData) {
  await rolSart("yonetici", "arac");
  await calistir("/arac?alt=sayim", async () => {
    const n = await rpc<number>("arac_sayim", { p_kalemler: kalemOku(f), p_aciklama: formMetin(f, "aciklama") });
    return `Sayım kaydedildi: ${n} üründe depo ve araç stoğu güncellendi`;
  });
}

/** Yol yardım kaydı: peşin ücret araç kasasına, veresiye müşterinin borcuna */
export async function aracYolYardim(f: FormData) {
  const p = await rolSart("yonetici", "arac");
  await calistir("/arac?sekme=yol", async () => {
    const odeme = ["pesin", "veresiye", "ucretsiz"].includes(formMetin(f, "odeme")) ? formMetin(f, "odeme") : "pesin";
    const tutar = odeme === "ucretsiz" ? 0 : formSayi(f, "tutar", 0);
    const kod = await rpc<string>("arac_yol_yardim", {
      p_kisi: formMetin(f, "kisi"), p_telefon: formMetin(f, "telefon"), p_konum: formMetin(f, "konum"), p_motor: formMetin(f, "motor"),
      p_sorun: formMetin(f, "sorun"), p_yapilan: formMetin(f, "yapilan"), p_tutar: tutar, p_odeme: odeme,
      p_musteri: formMetin(f, "musteri_id") || null, p_olusturan: p.ad || p.email || (p.rol === "arac" ? "araç elemanı" : "yonetici"),
      p_limit_onay: f.get("limit_onay") === "on",
    });
    return `Yol yardım ${kod} kaydedildi${odeme === "pesin" ? `: ${eur(tutar)} araç kasasına girdi` : odeme === "veresiye" ? `: ${eur(tutar)} müşterinin borcuna yazıldı` : " (ücretsiz)"}`;
  });
}

/** Yol yardım iptali (sadece yönetici): peşin ücret kasadan geri çıkar */
export async function yolYardimIptal(f: FormData) {
  await rolSart("yonetici");
  await calistir("/arac?sekme=yol", async () => {
    await rpc("yol_yardim_iptal", { p_id: formMetin(f, "id"), p_neden: formMetin(f, "neden") });
    return "Yol yardım kaydı iptal edildi";
  });
}
