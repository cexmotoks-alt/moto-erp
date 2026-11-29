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
  await calistir("/bayi", async () => {
    const kalemler: { urun_id: string; adet: number }[] = [];
    for (const [k, v] of f.entries()) {
      if (!k.startsWith("adet_")) continue;
      const adet = Number(String(v).trim() || 0);
      if (!adet) continue;
      if (!Number.isInteger(adet) || adet < 0 || adet > 1000) throw new Error(`${t.adet}: ${v}`);
      kalemler.push({ urun_id: k.slice(5), adet });
    }
    if (!kalemler.length) throw new Error(t.bos);
    const kod = await rpc<string>("bayi_siparis_ver", { p_kalemler: kalemler, p_tur: "konsinye", /* ödeme türünü bayi değil yönetici seçer (onay ekranında, kalem bazında) */ p_notlar: formMetin(f, "notlar") });
    return `${kod} — ${t.siparisAlindi}`;
  }, () => "/bayi/siparislerim");
}

export async function dilDegistir(f: FormData) {
  const dil = formMetin(f, "dil");
  if (dil in SOZLUK) (await cookies()).set("dil", dil, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  redirect(formMetin(f, "geri") || "/bayi");
}
