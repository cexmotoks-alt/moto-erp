/**
 * Denetimin bedava ilk katmanı: kurallı kontroller. Haiku denetçi bunların
 * yakalayamadığı şeylere (anlam, dil, görsel) bakar. Hesap burada yapılır, LLM'de değil.
 */
export type Seviye = "KALDI" | "UYARI" | "TAMAM";
export interface Bulgu { seviye: Seviye; mesaj: string }

export interface SatisKalemiBilgi {
  kod: string; ad: string; aktif: boolean; depo: number; konsinye_bayide?: number;
  adet: number; fiyat_eur: number; liste_fiyat_eur: number | null; ortalama_maliyet_eur: number | null;
}

export function satisDenetle(kalemler: SatisKalemiBilgi[], secenek: { tur: string; risk_eur?: number; limit_eur?: number; toplam_eur: number }): Bulgu[] {
  const b: Bulgu[] = [];
  for (const k of kalemler) {
    if (!k.aktif) b.push({ seviye: "KALDI", mesaj: `${k.kod} ${k.ad}: ürün satışta değil (görsel/fiyat eksik)` });
    const eldeki = secenek.tur === "konsinye_satis" ? k.konsinye_bayide ?? 0 : k.depo;
    if (k.adet > eldeki) b.push({ seviye: "KALDI", mesaj: `${k.kod} ${k.ad}: ${secenek.tur === "konsinye_satis" ? "bayideki konsinye" : "depo"} ${eldeki}, satış ${k.adet} — stok yetmez` });
    if (k.ortalama_maliyet_eur && k.fiyat_eur < k.ortalama_maliyet_eur) {
      b.push({ seviye: "KALDI", mesaj: `${k.kod}: satış fiyatı ${k.fiyat_eur.toFixed(2)} € maliyetin (${k.ortalama_maliyet_eur.toFixed(2)} €) altında — zararına satış, kullanıcıya sorulmalı` });
    }
    if (k.liste_fiyat_eur && Math.abs(k.fiyat_eur - k.liste_fiyat_eur) / k.liste_fiyat_eur > 0.15) {
      b.push({ seviye: "UYARI", mesaj: `${k.kod}: fiyat ${k.fiyat_eur.toFixed(2)} € liste fiyatından (${k.liste_fiyat_eur.toFixed(2)} €) %15'ten fazla farklı — indirim notu var mı?` });
    }
  }
  if (secenek.tur === "veresiye" && secenek.limit_eur !== undefined) {
    const yeni = (secenek.risk_eur ?? 0) + secenek.toplam_eur;
    if (yeni > secenek.limit_eur) b.push({ seviye: "UYARI", mesaj: `Müşteri riski ${yeni.toFixed(2)} € olur, limit ${secenek.limit_eur.toFixed(2)} € — yönetici limit onayı gerekir` });
  }
  if (!b.length) b.push({ seviye: "TAMAM", mesaj: "Ürünler satışta, stok yeterli, fiyat maliyetin üstünde ve liste fiyatına yakın" });
  return b;
}

export function sonuc(b: Bulgu[]): "GEÇTİ" | "KALDI" {
  return b.some((x) => x.seviye === "KALDI") ? "KALDI" : "GEÇTİ";
}

/** İçerik metni kural kontrolü (fiyat doğruluğu, yasak iddialar, uzunluk). */
export function icerikDenetle(i: { kanal: string; metin: string; dil: string }, urun: { liste_fiyat_eur: number | null; aktif: boolean; stok: number } | null): Bulgu[] {
  const b: Bulgu[] = [];
  const LIMIT: Record<string, number> = { instagram_post: 2200, instagram_story: 250, instagram_reels: 2200, tiktok: 2200, facebook_post: 5000, facebook_marketplace: 5000, whatsapp_katalog: 500, whatsapp_durum: 700 };
  if (LIMIT[i.kanal] && i.metin.length > LIMIT[i.kanal]) b.push({ seviye: "KALDI", mesaj: `${i.kanal} için metin ${i.metin.length} karakter, sınır ${LIMIT[i.kanal]}` });
  if (urun) {
    if (!urun.aktif) b.push({ seviye: "KALDI", mesaj: "Ürün satışta değil: içerik yayınlanamaz" });
    if (urun.stok <= 0) b.push({ seviye: "UYARI", mesaj: "Depoda stok yok: yayın öncesi kontrol edin" });
    const fiyatlar = [...i.metin.matchAll(/(\d+(?:[.,]\d{1,2})?)\s?(?:€|eur|euro)/gi)].map((m) => Number(m[1].replace(",", ".")));
    for (const f of fiyatlar) {
      if (urun.liste_fiyat_eur !== null && Math.abs(f - urun.liste_fiyat_eur) > 0.01) b.push({ seviye: "KALDI", mesaj: `Metindeki fiyat ${f} € ama liste fiyatı ${urun.liste_fiyat_eur} € — kampanya fiyatı ise kampanyaya bağlayın` });
    }
  }
  const yasak = [/garanti(li)?\b/i, /garanci/i, /\bCE\b/, /\bECE\b/, /sertifika/i, /certifik/i, /orijinal/i, /origjinal/i, /en ucuz/i, /më i lir[ëi]/i];
  for (const r of yasak) if (r.test(i.metin)) b.push({ seviye: "UYARI", mesaj: `Doğrulanması gereken iddia: "${i.metin.match(r)![0]}" — belge/kaynak yoksa çıkarın` });
  if (!b.length) b.push({ seviye: "TAMAM", mesaj: "Uzunluk, fiyat ve iddia kontrolleri geçti" });
  return b;
}
