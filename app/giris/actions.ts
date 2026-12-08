"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { supabase } from "@/lib/supabase/sunucu";
import { BIR_YIL, EMAIL_CEREZ, HATIRLA_CEREZ } from "@/lib/hatirla";

export async function girisYap(form: FormData) {
  const email = String(form.get("email") ?? "").trim();
  const sifre = String(form.get("sifre") ?? "");
  const hatirla = form.get("hatirla") === "1";
  const c = await cookies();
  // Tercih, oturum çerezleri yazılmadan önce kaydedilir; sunucu istemcisi buna bakar.
  c.set(HATIRLA_CEREZ, hatirla ? "1" : "0", { path: "/", sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production", ...(hatirla ? { maxAge: BIR_YIL } : {}) });
  const db = await supabase(hatirla ? "1" : "0");
  const { error } = await db.auth.signInWithPassword({ email, password: sifre });
  if (error) redirect(`/giris?hata=${encodeURIComponent("E-posta veya şifre hatalı / Email ose fjalëkalim i gabuar")}`);
  if (hatirla) c.set(EMAIL_CEREZ, email, { path: "/giris", sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production", maxAge: BIR_YIL });
  else c.delete({ name: EMAIL_CEREZ, path: "/giris" });
  redirect("/panel");
}
