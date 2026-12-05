"use server";
import { revalidatePath } from "next/cache";
import { calistir, hataMetni, rpc } from "@/lib/aksiyon";
import { formMetin, formSayi } from "@/lib/bicim";
import { rolSart, yoneticiSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";

export type KasaUrun = { urun_id: string; kod: string; ad_tr: string; ad_sq: string; fiyat_eur: number | null; depo: number; aktif: boolean };
export type Sonuc<T> = { ok: true; veri: T } | { ok: false; hata: string };

/** Okutulan barkod / ürün kodu → ürün (maliyet gelmez). */
export async function urunBul(kod: string): Promise<Sonuc<KasaUrun>> {
  await rolSart("yonetici", "kasiyer");
  try {
    return { ok: true, veri: await rpc<KasaUrun>("magaza_urun_bul", { p_kod: kod }) };
  } catch (e) {
    return { ok: false, hata: hataMetni(e) };
  }
}

/** Peşin dükkan satışı: onay beklemeden kaydedilir (stok düşer, kasaya girer). Fiyatı sadece yönetici değiştirebilir (veritabanı da kontrol eder). */
export async function satisTamamla(kalemler: { urun_id: string; adet: number; birim_fiyat?: number }[], notlar: string): Promise<Sonuc<{ satis: string; toplam: number }>> {
  const p = await rolSart("yonetici", "kasiyer");
  try {
    const temiz = kalemler.map((k) => ({
      urun_id: String(k.urun_id), adet: Math.trunc(Number(k.adet)),
      ...(p.rol === "yonetici" && k.birim_fiyat !== undefined ? { birim_fiyat: Number(k.birim_fiyat) } : {}),
    }));
    const r = await rpc<{ satis: string; toplam: number }>("magaza_satis", { p_kalemler: temiz, p_notlar: String(notlar ?? "").slice(0, 200) });
    revalidatePath("/kasa");
    return { ok: true, veri: { satis: r.satis, toplam: Number(r.toplam) } };
  } catch (e) {
    return { ok: false, hata: hataMetni(e) };
  }
}

/** Gün sonu: çekmece sayılır; (sayılan − bırakılan) toplam kasaya aktarılır. Çalışan beklenen tutarı görmez. */
export async function gunSonu(f: FormData) {
  const p = await rolSart("yonetici", "kasiyer");
  await calistir("/kasa", async () => {
    // Çalışan bırakılan tutarı göndermez: standart bozuk para uygulanır. Yönetici isterse farklı tutar girer.
    const birak = p.rol === "yonetici" && formMetin(f, "birakilan") !== "" ? formSayi(f, "birakilan") : null;
    const r = await rpc<{ kod: string; aktarilan_eur: number; fark_eur: number | null }>("gun_sonu_yap", {
      p_sayilan: formSayi(f, "sayilan"), p_birakilan: birak, p_notlar: formMetin(f, "notlar"),
    });
    const tr = p.dil !== "sq";
    const aktar = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "EUR" }).format(Number(r.aktarilan_eur));
    let m = tr ? `${r.kod} kaydedildi: ${aktar} toplam kasaya aktarıldı` : `${r.kod} u regjistrua: ${aktar} u transferua`;
    if (r.fark_eur !== null && Number(r.fark_eur) !== 0) m += ` · Sayım farkı: ${Number(r.fark_eur) > 0 ? "+" : ""}${Number(r.fark_eur).toFixed(2)} €`;
    return m;
  });
}

/** Yönetici çekmeceye bozuk para koyar (toplam kasadan günlük kasaya). */
export async function cekmeceyeKoy(f: FormData) {
  await yoneticiSart();
  await calistir("/kasa", async () => {
    await rpc("gunluk_kasaya_koy", { p_tutar: formSayi(f, "tutar"), p_aciklama: formMetin(f, "aciklama") });
    return "Çekmeceye para konuldu";
  });
}

const FIS_TURU: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "application/pdf": "pdf" };

/** Gün içi harcama: fiş fotoğrafı zorunlu; para çekmeceden (günlük kasa) düşer. Fiş gizli depoya gider, sadece yönetici görür. */
export async function giderEkle(f: FormData) {
  const p = await rolSart("yonetici", "kasiyer");
  await calistir("/kasa", async () => {
    const tr = p.dil !== "sq";
    const fis = f.get("fis");
    if (!(fis instanceof File) || fis.size === 0) throw new Error(tr ? "FİŞ ZORUNLU: fişin fotoğrafını çekin" : "Fatura është e detyrueshme: fotografoni faturën");
    const uz = FIS_TURU[fis.type];
    if (!uz) throw new Error(tr ? "Fiş fotoğraf (JPG/PNG/HEIC) veya PDF olmalı" : "Fatura duhet të jetë foto ose PDF");
    if (fis.size > 10 * 1024 * 1024) throw new Error(tr ? "Fiş dosyası 10 MB'tan büyük olamaz" : "Skedari është më i madh se 10 MB");
    const yol = `fisler/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${uz}`;
    const db = await supabase();
    const { error } = await db.storage.from("fisler").upload(yol, fis, { contentType: fis.type, upsert: false });
    if (error) throw new Error(`${tr ? "Fiş yüklenemedi" : "Fatura nuk u ngarkua"}: ${error.message}`);
    const kod = await rpc<string>("gunluk_gider_ekle", { p_tutar: formSayi(f, "tutar"), p_aciklama: formMetin(f, "aciklama"), p_fis_yol: yol });
    return tr ? `${kod} harcama kaydedildi (çekmeceden düştü)` : `${kod} shpenzimi u regjistrua`;
  });
}

/** Yönetici standart bozuk para tutarını belirler. */
export async function bozukParaAyarla(f: FormData) {
  await yoneticiSart();
  await calistir("/kasa", async () => {
    await rpc("bozuk_para_ayarla", { p_tutar: formSayi(f, "tutar") });
    return "Standart bozuk para güncellendi";
  });
}
