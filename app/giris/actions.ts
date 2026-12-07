"use server";
import { redirect } from "next/navigation";
import { supabase } from "@/lib/supabase/sunucu";

export async function girisYap(form: FormData) {
  const email = String(form.get("email") ?? "").trim();
  const sifre = String(form.get("sifre") ?? "");
  const db = await supabase();
  const { error } = await db.auth.signInWithPassword({ email, password: sifre });
  if (error) redirect(`/giris?hata=${encodeURIComponent("E-posta veya şifre hatalı / Email ose fjalëkalim i gabuar")}`);
  redirect("/panel");
}
