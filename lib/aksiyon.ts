import "server-only";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { supabase } from "./supabase/sunucu";

export function hataMetni(e: unknown): string {
  const m = typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
  return m.replace(/^DURDU:\s*/, "").replace(/^Error:\s*/, "");
}

/**
 * Form aksiyonu sarmalayıcı: işi yapar, sonucu ?ok= / ?hata= ile aynı sayfaya geri yollar.
 * (redirect() try içinde çağrılmaz; Next yönlendirmesi hata gibi yakalanmasın.)
 */
export async function calistir(donus: string, is: () => Promise<string | void>, basariDonusu?: () => string) {
  let ok = true;
  let mesaj = "Kaydedildi";
  try {
    mesaj = (await is()) || mesaj;
  } catch (e) {
    ok = false;
    mesaj = hataMetni(e);
  }
  revalidatePath("/", "layout");
  const hedef = ok && basariDonusu ? basariDonusu() : donus;
  const ayirac = hedef.includes("?") ? "&" : "?";
  redirect(`${hedef}${ayirac}${ok ? "ok" : "hata"}=${encodeURIComponent(mesaj)}`);
}

/** Veritabanı fonksiyonu çağırır; hata varsa fırlatır. */
export async function rpc<T = unknown>(ad: string, args: Record<string, unknown> = {}): Promise<T> {
  const db = await supabase();
  const { data, error } = await db.rpc(ad, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export async function tabloYaz(tablo: string, islem: "insert" | "update", veri: Record<string, unknown>, id?: string) {
  const db = await supabase();
  const q = islem === "insert" ? db.from(tablo).insert(veri).select("id").single() : db.from(tablo).update(veri).eq("id", id!).select("id").single();
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Kayıt yazılamadı (yetki?)");
  return (data as { id: string }).id;
}
