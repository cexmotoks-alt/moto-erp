"use server";
import { calistir, rpc } from "@/lib/aksiyon";
import { formMetin } from "@/lib/bicim";
import { yoneticiSart } from "@/lib/oturum";

export async function siparisKarar(f: FormData) {
  await yoneticiSart();
  const onay = formMetin(f, "karar") === "onay";
  await calistir("/yonetim/siparis-onay", async () => {
    if (onay) {
      // Her kalem için yöneticinin seçtiği ödeme türü (nakit / veresiye / konsinye)
      const turler: Record<string, string> = {};
      for (const [k, v] of f.entries()) if (k.startsWith("tur_") && String(v)) turler[k.slice(4)] = String(v);
      await rpc("bayi_kalem_turleri_ata", { p_siparis: formMetin(f, "siparis"), p_turler: turler });
    }
    await rpc("onay_karar", { p_id: formMetin(f, "id"), p_onay: onay, p_not: formMetin(f, "not"), p_limit_onay: f.get("limit_onay") === "on" });
    return onay ? "Sipariş onaylandı ve uygulandı" : "Sipariş reddedildi";
  });
}
