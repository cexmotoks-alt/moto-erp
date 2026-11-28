"use server";
import { calistir, rpc } from "@/lib/aksiyon";
import { formMetin, formSayi } from "@/lib/bicim";
import { kalemleriOku } from "@/lib/kalemler";
import { yoneticiSart } from "@/lib/oturum";

export async function sayimYap(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/stok", async () => {
    const fark = await rpc<number>("sayim_duzelt", { p_urun: formMetin(f, "urun_id"), p_sayilan: formSayi(f, "sayilan"), p_aciklama: formMetin(f, "aciklama") });
    return fark === 0 ? "Sayım tuttu, fark yok" : `Sayım farkı işlendi: ${fark > 0 ? "+" : ""}${fark} adet`;
  });
}

export async function konsinyeGonder(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/stok", async () => {
    await rpc("konsinye_gonder", { p_musteri: formMetin(f, "musteri_id"), p_kalemler: kalemleriOku(f, false), p_limit_onay: f.get("limit_onay") === "on", p_aciklama: formMetin(f, "aciklama") });
    return "Mallar bayiye konsinye gönderildi";
  });
}

export async function konsinyeIade(f: FormData) {
  await yoneticiSart();
  await calistir("/yonetim/stok", async () => {
    await rpc("konsinye_iade", { p_musteri: formMetin(f, "musteri_id"), p_kalemler: kalemleriOku(f, false), p_aciklama: formMetin(f, "aciklama") });
    return "Konsinye iade depoya alındı";
  });
}
