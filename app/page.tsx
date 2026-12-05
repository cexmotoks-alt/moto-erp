import { redirect } from "next/navigation";
import { profilAl } from "@/lib/oturum";

export default async function Ana() {
  const p = await profilAl();
  if (!p) redirect("/giris");
  if (p.rol === "bayi") redirect("/bayi");
  if (p.rol === "kasiyer") redirect("/kasa");
  if (p.rol === "yonetici" || p.rol === "ortak") redirect("/yonetim");
  redirect("/yetkisiz");
}
