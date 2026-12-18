"use server";
import { calistir, tabloYaz } from "@/lib/aksiyon";
import { formMetin } from "@/lib/bicim";
import { hesapAc } from "@/lib/hesap";
import { yoneticiSart } from "@/lib/oturum";

export async function kullaniciOlustur(f: FormData) {
  await yoneticiSart(); // servis anahtarı SADECE yönetici kontrolünden sonra kullanılır
  await calistir("/yonetim/kullanicilar", async () => {
    const r = formMetin(f, "rol");
    const rol = r === "yonetici" ? "yonetici" : r === "arac" ? "arac" : "ortak";
    return hesapAc({ email: formMetin(f, "email"), sifre: formMetin(f, "sifre"), ad: formMetin(f, "ad"), rol, dil: formMetin(f, "dil") || "tr" });
  });
}

export async function rolDegistir(f: FormData) {
  const ben = await yoneticiSart();
  await calistir("/yonetim/kullanicilar", async () => {
    const id = formMetin(f, "id");
    const r = formMetin(f, "rol");
    const rol = ["yonetici", "ortak", "bayi", "arac"].includes(r) ? r : null;
    if (id === ben.id && rol !== "yonetici") throw new Error("Kendi yönetici yetkinizi kaldıramazsınız");
    const musteri = formMetin(f, "musteri_id") || null;
    if (rol === "bayi" && !musteri) throw new Error("Bayi girişi Bayiler sayfasından açılır");
    await tabloYaz("profiller", "update", { rol, musteri_id: rol === "bayi" ? musteri : null }, id);
    return "Yetki güncellendi";
  });
}
