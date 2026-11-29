"use server";
import { calistir, rpc } from "@/lib/aksiyon";
import { formMetin } from "@/lib/bicim";
import { yoneticiSart } from "@/lib/oturum";
import { pazarlamaZinciriniBaslat } from "@/lib/mockup-tetik";
import { supabase } from "@/lib/supabase/sunucu";

export async function karar(f: FormData) {
  await yoneticiSart();
  const onay = formMetin(f, "karar") === "onay";
  await calistir("/yonetim/onay", async () => {
    const db = await supabase();
    const { data: kayit } = await db.from("onay_kuyrugu").select("tur").eq("id", formMetin(f, "id")).maybeSingle();
    await rpc("onay_karar", { p_id: formMetin(f, "id"), p_onay: onay, p_not: formMetin(f, "not"), p_limit_onay: f.get("limit_onay") === "on" });
    // Görsel ya da Arnavutça çeviri onaylanınca zincirin sonraki adımları (içerik + ilan taslağı) hemen başlasın
    if (onay && (kayit?.tur === "gorsel" || kayit?.tur === "ceviri") && (await pazarlamaZinciriniBaslat(kayit.tur === "ceviri" ? "Arnavutça çeviri onaylandı" : "Görsel onaylandı"))) return "Onaylandı. Sonraki adımlar (içerik ve ilan taslakları) hazırlanıyor, birazdan Onay ekranına düşecek.";
    return onay ? "Onaylandı ve uygulandı" : "Reddedildi";
  });
}
