import "server-only";
import { tabloYaz } from "@/lib/aksiyon";
import { supabase } from "@/lib/supabase/sunucu";
import { mockupIsiniBaslat, pazarlamaZinciriniBaslat } from "@/lib/mockup-tetik";

export const UZANTI: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export async function fotoKaydet(id: string, dosya: File): Promise<string> {
  {
    const uz = UZANTI[dosya.type];
    if (!uz) throw new Error("Sadece JPG, PNG veya WEBP yüklenebilir");
    if (dosya.size > 15 * 1024 * 1024) throw new Error("Fotoğraf 15 MB'tan büyük olamaz");
    const db = await supabase();
    const yol = `urunler/${id}/ham-${Date.now()}.${uz}`;
    const { error } = await db.storage.from("medya").upload(yol, dosya, { contentType: dosya.type, upsert: false });
    if (error) throw new Error(`Yükleme başarısız: ${error.message}`);
    const medyaId = await tabloYaz("medya", "insert", { urun_id: id, tur: "ham", yol, onayli: true });
    const { data: u } = await db.from("urunler").select("ana_gorsel_id").eq("id", id).single();
    if (!u?.ana_gorsel_id) await tabloYaz("urunler", "update", { ana_gorsel_id: medyaId }, id);
    if (await pazarlamaZinciriniBaslat("Yeni ürün fotoğrafı yüklendi")) return "Fotoğraf yüklendi. Pazarlama zinciri başladı: mock-up birkaç dakika içinde Onay ekranına düşecek.";
    if (await mockupIsiniBaslat()) return "Fotoğraf yüklendi. Mock-up'lar birkaç dakika içinde Onay ekranına düşecek.";
    return "Fotoğraf yüklendi. Mock-up'lar bir sonraki otomatik turda Onay ekranına düşecek.";
  }
}

