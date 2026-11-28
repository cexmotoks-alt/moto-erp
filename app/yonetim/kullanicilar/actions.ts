"use server";
import { calistir, tabloYaz } from "@/lib/aksiyon";
import { formMetin } from "@/lib/bicim";
import { yoneticiSart } from "@/lib/oturum";
import { servisIstemcisi } from "@/lib/supabase/sunucu";

export async function kullaniciOlustur(f: FormData) {
  await yoneticiSart(); // servis anahtarı SADECE yönetici kontrolünden sonra kullanılır
  await calistir("/yonetim/kullanicilar", async () => {
    const email = formMetin(f, "email");
    const sifre = formMetin(f, "sifre");
    if (sifre.length < 10) throw new Error("Geçici şifre en az 10 karakter olmalı");
    const { data, error } = await servisIstemcisi().auth.admin.createUser({ email, password: sifre, email_confirm: true, user_metadata: { ad: formMetin(f, "ad") } });
    if (error) throw new Error(error.message);
    const rol = formMetin(f, "rol");
    const musteri = formMetin(f, "musteri_id") || null;
    if (rol === "bayi" && !musteri) throw new Error("Bayi hesabı bir bayi kaydına bağlanmalı");
    await tabloYaz("profiller", "update", { rol, ad: formMetin(f, "ad"), musteri_id: rol === "bayi" ? musteri : null, dil: formMetin(f, "dil") || "tr" }, data.user.id);
    return `${email} oluşturuldu. Geçici şifreyi kişiye güvenli yoldan iletin; ilk girişte değiştirmesini isteyin.`;
  });
}

export async function rolDegistir(f: FormData) {
  const ben = await yoneticiSart();
  await calistir("/yonetim/kullanicilar", async () => {
    const id = formMetin(f, "id");
    const rol = formMetin(f, "rol") || null;
    if (id === ben.id && rol !== "yonetici") throw new Error("Kendi yönetici yetkinizi kaldıramazsınız");
    const musteri = formMetin(f, "musteri_id") || null;
    if (rol === "bayi" && !musteri) throw new Error("Bayi rolü için bayi kaydı seçin");
    await tabloYaz("profiller", "update", { rol, musteri_id: rol === "bayi" ? musteri : null }, id);
    return "Yetki güncellendi";
  });
}
