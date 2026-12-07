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
