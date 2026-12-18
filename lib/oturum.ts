import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { supabase } from "./supabase/sunucu";

export type Rol = "yonetici" | "ortak" | "bayi" | "arac";
export interface Profil {
  id: string;
  rol: Rol | null;
  ad: string;
  dil: "tr" | "sq" | "en";
  musteri_id: string | null;
  email: string;
}

export const profilAl = cache(async (): Promise<Profil | null> => {
  const db = await supabase();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return null;
  const { data } = await db.from("profiller").select("id, rol, ad, dil, musteri_id").eq("id", user.id).maybeSingle();
  if (!data) return { id: user.id, rol: null, ad: "", dil: "tr", musteri_id: null, email: user.email ?? "" };
  return { ...(data as Omit<Profil, "email">), email: user.email ?? "" };
});

/** Sayfa/aksiyon girişinde rol kontrolü. Yetkisizse yönlendirir. */
export async function rolSart(...roller: Rol[]): Promise<Profil> {
  const p = await profilAl();
  if (!p) redirect("/giris");
  if (p.rol === "arac" && !roller.includes("arac")) redirect("/arac"); // araç elemanı sadece araç bölümünü görür
  if (!p.rol || !roller.includes(p.rol)) redirect("/yetkisiz");
  return p;
}

export async function yoneticiSart() {
  return rolSart("yonetici");
}
