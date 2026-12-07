import { NextResponse, type NextRequest } from "next/server";
import { medyaUrl, servisIstemcisi } from "@/lib/supabase/sunucu";

export const dynamic = "force-dynamic";

const csv = (v: unknown) => {
  const s = String(v ?? "").replace(/\r?\n/g, " ");
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * Meta (Facebook/Instagram Shop, WhatsApp katalog) ürün feed'i — Commerce Manager "planlı feed" olarak okur.
 * Sadece SATIŞTAKİ ürünlerin herkese açık bilgileri (ad, açıklama, liste fiyatı, stok durumu, görsel).
 * Maliyet, tedarikçi, bayi fiyatı ASLA yoktur. Adres gizli anahtarla korunur.
 */
export async function GET(req: NextRequest) {
  const db = servisIstemcisi();
  const { data: ayar } = await db.from("ayarlar").select("anahtar, deger").in("anahtar", ["feed_anahtari", "marka"]);
  const a = new Map((ayar ?? []).map((r) => [r.anahtar, r.deger]));
  if (!a.get("feed_anahtari") || req.nextUrl.searchParams.get("anahtar") !== a.get("feed_anahtari")) {
    return new NextResponse("Yetkisiz", { status: 401 });
  }
  const marka = (a.get("marka") ?? {}) as { ad?: string; whatsapp?: string };
  const [{ data: urunler }, { data: mockup }] = await Promise.all([
    db.from("stok_durumu").select("urun_id, kod, ad_tr, ad_sq, depo, liste_fiyat_eur, aktif").eq("aktif", true),
    db.from("medya").select("urun_id, yol, olusturma").eq("tur", "mockup").eq("kanal", "katalog").eq("onayli", true).order("olusturma", { ascending: false }),
  ]);
  const { data: detay } = await db.from("urunler").select("id, aciklama_sq, aciklama_tr, medya:medya!urunler_ana_gorsel_fk(yol)").in("id", (urunler ?? []).map((u) => u.urun_id));
  const d = new Map((detay ?? []).map((x) => [x.id, x]));
  const katalogGorsel = new Map<string, string>();
  for (const m of mockup ?? []) if (!katalogGorsel.has(m.urun_id)) katalogGorsel.set(m.urun_id, m.yol);
  const tel = (marka.whatsapp ?? "").replace(/\D/g, "");
  const satirlar = [["id", "title", "description", "availability", "condition", "price", "link", "image_link", "brand"].join(",")];
  for (const u of urunler ?? []) {
    const x = d.get(u.urun_id);
    const gorsel = katalogGorsel.get(u.urun_id) ?? (x?.medya as unknown as { yol: string } | null)?.yol;
    if (!gorsel) continue;
    const baslik = u.ad_sq || u.ad_tr;
    // Ürün sayfası mağazada (kapıda ödemeli sipariş); satışta olmayan ürün mağazada da yoktur
    const link = Number(u.liste_fiyat_eur) > 0 ? `${req.nextUrl.origin}/urun/${u.urun_id}` : tel ? `https://wa.me/${tel}?text=${encodeURIComponent(`${baslik} (${u.kod})`)}` : `${req.nextUrl.origin}/`;
    satirlar.push([u.kod, baslik, x?.aciklama_sq || x?.aciklama_tr || baslik, u.depo > 0 ? "in stock" : "out of stock", "new",
      `${Number(u.liste_fiyat_eur).toFixed(2)} EUR`, link, medyaUrl(gorsel), marka.ad ?? ""].map(csv).join(","));
  }
  return new NextResponse(satirlar.join("\n") + "\n", { headers: { "content-type": "text/csv; charset=utf-8", "cache-control": "no-store" } });
}
