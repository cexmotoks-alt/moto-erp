"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { calistir, rpc } from "@/lib/aksiyon";
import { formMetin } from "@/lib/bicim";
import { rolSart } from "@/lib/oturum";
import { SOZLUK } from "@/lib/sozluk";
import { dilAl } from "./dil";

export async function siparisVer(f: FormData) {
  await rolSart("bayi");
  const { t } = await dilAl();
  await calistir("/bayi/sepet", async () => {
    // Sepetten gelen kalemler: [{ urun_id, koli, adet }] — adet = koli × koli içi; veritabanı koli adedini kendisi uygular
    let ham: unknown;
    try { ham = JSON.parse(formMetin(f, "kalemler") || "[]"); } catch { ham = []; }
    const kalemler: { urun_id: string; koli: number; adet: number }[] = [];
    for (const k of Array.isArray(ham) ? ham : []) {
      const koli = Number(k?.koli);
      if (typeof k?.urun_id !== "string" || !koli) continue;
      if (!Number.isInteger(koli) || koli < 1 || koli > 500) throw new Error(`${t.koliSay}: ${k.koli}`);
      kalemler.push({ urun_id: k.urun_id, koli, adet: Number(k?.adet) || koli });
    }
    if (!kalemler.length) throw new Error(t.bos);
    const kod = await rpc<string>("bayi_siparis_ver", { p_kalemler: kalemler, p_tur: "konsinye", /* ödeme türünü bayi değil yönetici seçer (onay ekranında, kalem bazında) */ p_notlar: formMetin(f, "notlar") });
    return `${kod} — ${t.siparisAlindi}`;
  }, () => "/bayi/siparislerim?gonderildi=1");
}

export async function dilDegistir(f: FormData) {
  const dil = formMetin(f, "dil");
  if (dil in SOZLUK) (await cookies()).set("dil", dil, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  redirect(formMetin(f, "geri") || "/bayi");
}
