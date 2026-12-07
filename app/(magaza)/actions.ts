"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { hataMetni } from "@/lib/aksiyon";
import { formMetin } from "@/lib/bicim";
import { MAGAZA_SOZLUK } from "@/lib/magaza-sozluk";
import { supabase } from "@/lib/supabase/sunucu";
import { dilAl } from "../bayi/dil";

/** Kapıda ödemeli perakende sipariş. Giriş gerekmez; fiyat ve stok kontrolü veritabanında yapılır. */
export async function perakendeSiparis(f: FormData) {
  const { dil } = await dilAl();
  const t = MAGAZA_SOZLUK[dil];
  // Bot tuzağı: insanlar bu gizli alanı doldurmaz
  if (formMetin(f, "web_sitesi")) redirect("/siparis-alindi");
  let kod = "";
  let hata = "";
  try {
    let kalemler: unknown;
    try { kalemler = JSON.parse(formMetin(f, "kalemler") || "[]"); } catch { kalemler = []; }
    const db = await supabase();
    const { data, error } = await db.rpc("perakende_siparis_ver", {
      p_ad: formMetin(f, "ad"), p_telefon: formMetin(f, "telefon"), p_sehir: formMetin(f, "sehir"), p_adres: formMetin(f, "adres"),
      p_kalemler: kalemler, p_notlar: formMetin(f, "notlar"), p_dil: dil,
    });
    if (error) throw new Error(error.message);
    kod = String(data);
  } catch (e) {
    const m = hataMetni(e);
    hata = /Stokta yeterli yok/.test(m) ? `${t.stokYok}: ${m.split(":").slice(1).join(":").trim()}`
      : /bekleyen/.test(m) ? t.bekleyen
      : dil === "tr" ? m : `${t.hata}. ${m}`;
  }
  if (hata) redirect(`/sepet?hata=${encodeURIComponent(hata)}`);
  redirect(`/siparis-alindi?kod=${encodeURIComponent(kod)}`);
}

export async function dilSec(f: FormData) {
  const dil = formMetin(f, "dil");
  if (dil === "sq" || dil === "tr") (await cookies()).set("dil", dil, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  // Aynı sayfaya dön (sadece kendi sitemiz)
  let geri = "/";
  try {
    const r = new URL((await headers()).get("referer") ?? "");
    if (!r.pathname.startsWith("//")) geri = r.pathname + r.search.replace(/[?&](ok|hata)=[^&]*/g, "");
  } catch { /* referer yoksa ana sayfa */ }
  redirect(geri);
}
