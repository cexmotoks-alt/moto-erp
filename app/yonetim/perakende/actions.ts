"use server";
import { calistir, rpc } from "@/lib/aksiyon";
import { formMetin } from "@/lib/bicim";
import { yoneticiSart } from "@/lib/oturum";

const DON = "/yonetim/perakende";

export async function perakendeTeyit(f: FormData) {
  await yoneticiSart();
  await calistir(DON, async () => {
    await rpc("perakende_siparis_onayla", { p_id: formMetin(f, "id"), p_not: formMetin(f, "not") });
    return "Sipariş teyit edildi. Teslim edip parayı alınca 'Teslim edildi' deyin.";
  });
}

export async function perakendeTeslim(f: FormData) {
  await yoneticiSart();
  await calistir(DON, async () => {
    const satis = await rpc<string>("perakende_siparis_teslim", { p_id: formMetin(f, "id") });
    return `Teslim edildi: ${satis} peşin satışı kaydedildi, stok düştü, kasaya girdi.`;
  });
}

export async function perakendeIptal(f: FormData) {
  await yoneticiSart();
  await calistir(DON, async () => {
    await rpc("perakende_siparis_iptal", { p_id: formMetin(f, "id"), p_not: formMetin(f, "not") });
    return "Sipariş iptal edildi. Stok ve kasa değişmedi.";
  });
}

export async function perakendeKargoyaVer(f: FormData) {
  await yoneticiSart();
  await calistir(DON, async () => {
    const satis = await rpc<string>("perakende_siparis_kargoya_ver", { p_id: formMetin(f, "id"), p_kargo: formMetin(f, "kargo") });
    return `Kargoya verildi: ${satis} kaydedildi, stok düştü. Para kargodan alacak olarak bekliyor (kasa değişmedi).`;
  });
}

export async function perakendeIade(f: FormData) {
  await yoneticiSart();
  await calistir(DON, async () => {
    await rpc("perakende_siparis_iade", { p_id: formMetin(f, "id"), p_not: formMetin(f, "not") });
    return "İade kaydedildi: stok geri döndü, kargodan alacak kapandı.";
  });
}

export async function kargoFirmasiEkle(f: FormData) {
  await yoneticiSart();
  await calistir(DON, async () => {
    await rpc("kargo_firmasi_ekle", { p_ad: formMetin(f, "ad") });
    return "Kargo firması eklendi.";
  });
}

export async function kargoOdemesi(f: FormData) {
  await yoneticiSart();
  const sayi = (ad: string) => Number(formMetin(f, ad).replace(",", ".") || 0);
  await calistir(DON, async () => {
    const yatan = sayi("yatan"), kesinti = sayi("kesinti");
    if (!Number.isFinite(yatan) || !Number.isFinite(kesinti)) throw new Error("Tutarı rakamla yazın");
    await rpc("kargo_odemesi", { p_kargo: formMetin(f, "kargo"), p_yatan: yatan, p_kesinti: kesinti, p_tarih: formMetin(f, "tarih") || undefined, p_aciklama: formMetin(f, "aciklama") });
    return `Kargo ödemesi kaydedildi: kasaya ${yatan} € girdi${kesinti ? `, ${kesinti} € kesinti gider yazıldı` : ""}.`;
  });
}
