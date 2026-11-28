import "server-only";
import { cookies } from "next/headers";
import { profilAl } from "@/lib/oturum";
import { Dil, SOZLUK } from "@/lib/sozluk";

/** Dil: önce çerez (kullanıcının seçimi), sonra profil, varsayılan Arnavutça. */
export async function dilAl(): Promise<{ dil: Dil; t: (typeof SOZLUK)[Dil] }> {
  const c = (await cookies()).get("dil")?.value;
  const p = await profilAl();
  const dil: Dil = c === "tr" || c === "sq" ? c : p?.dil === "tr" ? "tr" : "sq";
  return { dil, t: SOZLUK[dil] };
}
