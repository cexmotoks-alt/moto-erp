"use server";
import { calistir, rpc } from "@/lib/aksiyon";
import { formMetin } from "@/lib/bicim";
import { yoneticiSart } from "@/lib/oturum";

export async function siparisKarar(f: FormData) {
  await yoneticiSart();
  const onay = formMetin(f, "karar") === "onay";
  await calistir("/yonetim/siparis-onay", async () => {
    await rpc("onay_karar", { p_id: formMetin(f, "id"), p_onay: onay, p_not: formMetin(f, "not"), p_limit_onay: f.get("limit_onay") === "on" });
    return onay ? "Sipariş onaylandı ve uygulandı" : "Sipariş reddedildi";
  });
}
