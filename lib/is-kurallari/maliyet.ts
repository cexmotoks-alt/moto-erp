/**
 * Saf hesap fonksiyonları (eski cexmoto-ops/scripts mantığının TypeScript hali).
 * Veritabanındaki mal_kabul() ile AYNI sonucu verir; ekranda önizleme ve
 * sipariş öncesi ön-hesap için kullanılır. Yapay zekâ asla hesap yapmaz, bunları çağırır.
 */

export type Para = "EUR" | "TRY" | "USD" | "CNY";
export type Mense = "TR" | "CN" | "DIGER";

export class Durdur extends Error {
  constructor(mesaj: string) {
    super(`DURDU: ${mesaj}`);
  }
}

/** 1 EUR = kur[para] */
export type Kurlar = Partial<Record<Para, number>>;

export function eurya(tutar: number, para: Para, kurlar: Kurlar): number {
  if (para === "EUR") return tutar;
  const k = kurlar[para];
  if (!k || k <= 0) throw new Durdur(`${para} kuru yok. Önce kur girin (1 EUR = kaç ${para})`);
  return tutar / k;
}

export interface MaliyetParametreleri {
  navlunOrani: Record<Mense, number>; // mal bedelinin yüzdesi (TAHMİN)
  bankaOrani: Record<Mense, number>;
  gumrukTr: number;     // TR menşeli (A.TR/EUR.1 ile)
  gumrukDiger: number;
  kdvOrani: number;
  kdvUygula: boolean;   // kullanıcı kararı: KDV maliyete eklenmez
  belgeGerekli: boolean; // CE/ECE/tip onayı
}

export const VARSAYILAN_PARAMETRELER: MaliyetParametreleri = {
  navlunOrani: { TR: 0.08, CN: 0.15, DIGER: 0.12 },
  bankaOrani: { TR: 0.01, CN: 0.03, DIGER: 0.02 },
  gumrukTr: 0,
  gumrukDiger: 0.1,
  kdvOrani: 0.18,
  kdvUygula: false,
  belgeGerekli: false,
};

export interface GelmisMaliyetGirdi {
  birimFiyat: number;
  para: Para;
  adet: number;
  mense: Mense;
  kurlar: Kurlar;
  parametreler?: Partial<MaliyetParametreleri>;
  // bilinen gerçek tutarlar (EUR); verilmezse oranla TAHMİN edilir
  navlunEur?: number;
  bankaEur?: number;
  gumrukEur?: number;
  kdvEur?: number;
}

export interface GelmisMaliyet {
  mal: number;
  navlun: number;
  banka: number;
  gumruk: number;
  kdv: number;
  toplam: number;
  adetBasi: number;        // KDV dahil
  adetBasiKdvsiz: number;  // maliyete esas olan
  uyarilar: string[];
  tahminler: string[];
}

export function gelmisMaliyet(g: GelmisMaliyetGirdi): GelmisMaliyet {
  const p = { ...VARSAYILAN_PARAMETRELER, ...g.parametreler };
  if (!(g.adet > 0)) throw new Durdur("Adet 0'dan büyük olmalı");
  if (!(g.birimFiyat >= 0)) throw new Durdur("Birim fiyat geçersiz");
  const uyarilar: string[] = [];
  const tahminler: string[] = [];
  const mal = eurya(g.birimFiyat * g.adet, g.para, g.kurlar);

  let navlun = g.navlunEur;
  if (navlun === undefined) {
    navlun = mal * p.navlunOrani[g.mense];
    tahminler.push(`Navlun mal bedelinin %${(p.navlunOrani[g.mense] * 100).toFixed(0)}'i — TAHMİN`);
  }
  let banka = g.bankaEur;
  if (banka === undefined) {
    banka = mal * p.bankaOrani[g.mense];
    tahminler.push(`Banka/ödeme masrafı %${(p.bankaOrani[g.mense] * 100).toFixed(1)} — TAHMİN`);
  }
  const matrah = mal + navlun; // CIF
  let gumruk = g.gumrukEur;
  if (gumruk === undefined) {
    gumruk = matrah * (g.mense === "TR" ? p.gumrukTr : p.gumrukDiger);
    tahminler.push("Gümrük oranı kategori varsayılanı — TAHMİN");
    if (g.mense === "TR") tahminler.push("TR menşe indirimi için menşe belgesi (EUR.1/A.TR) gerekir");
  }
  let kdv = g.kdvEur;
  if (kdv === undefined) {
    if (p.kdvUygula) kdv = (matrah + gumruk) * p.kdvOrani;
    else {
      kdv = 0;
      if (g.mense !== "TR") uyarilar.push("KDV EKLENMEDİ (kullanıcı kararı): gümrük ithalat KDV'si isteyebilir, nakit planında göz önünde tutun");
    }
  }
  if (p.belgeGerekli) uyarilar.push("HUKUK TEYİDİ YOK: bu kategori için uygunluk belgesi (CE/ECE/tip onayı) teyit edilmeli");
  const toplam = mal + navlun + banka + gumruk + kdv;
  return {
    mal, navlun, banka, gumruk, kdv, toplam,
    adetBasi: toplam / g.adet,
    adetBasiKdvsiz: (toplam - kdv) / g.adet,
    uyarilar, tahminler,
  };
}

export interface SevkiyatKalemi {
  id: string;
  adet: number;
  gelen?: number;      // verilmezse tam geldi
  birimFiyat: number;
  para: Para;
  kur: number;         // 1 EUR = kur para (sipariş anındaki)
}

export interface PaylastirilmisKalem {
  id: string;
  gelen: number;
  degerEur: number;
  pay: number;
  birimMalEur: number;
  birimMasrafEur: number;
  birimMaliyetEur: number;
  eksik: number;
}

/**
 * Karma sevkiyatta masrafları (navlun + gümrük + banka) mal DEĞERİ payına göre dağıtır.
 * KDV maliyete eklenmez. Eksik gelen malın bedeli de ödendiği için gelen adede bölünür.
 * Veritabanındaki mal_kabul() ile birebir aynı kuraldır.
 */
export function masrafPaylastir(kalemler: SevkiyatKalemi[], masrafEur: number): PaylastirilmisKalem[] {
  if (masrafEur < 0) throw new Durdur("Masraf eksi olamaz");
  const degerler = kalemler.map((k) => (k.adet * k.birimFiyat) / k.kur);
  const toplam = degerler.reduce((a, b) => a + b, 0);
  return kalemler.flatMap((k, i) => {
    const gelen = k.gelen ?? k.adet;
    if (gelen < 0 || gelen > k.adet) throw new Durdur(`Gelen adet 0 ile ${k.adet} arasında olmalı`);
    if (gelen === 0) return [];
    const pay = toplam > 0 ? degerler[i] / toplam : 0;
    const birimMalEur = degerler[i] / gelen;
    const birimMasrafEur = (masrafEur * pay) / gelen;
    return [{ id: k.id, gelen, degerEur: degerler[i], pay, birimMalEur, birimMasrafEur, birimMaliyetEur: birimMalEur + birimMasrafEur, eksik: k.adet - gelen }];
  });
}

/** Ağırlıklı ortalama maliyet */
export function ortalamaMaliyet(partiler: { adet: number; birimMaliyetEur: number }[]): number {
  const adet = partiler.reduce((a, p) => a + p.adet, 0);
  return adet ? partiler.reduce((a, p) => a + p.adet * p.birimMaliyetEur, 0) / adet : 0;
}

/** Marj satış fiyatı üzerinden brüt kâr oranıdır (0.35 = %35). */
export function satisFiyati(maliyetEur: number, marj: number): number {
  if (!(marj >= 0 && marj < 1)) throw new Durdur("Marj 0 ile 1 arasında olmalı (ör. 0.35)");
  return maliyetEur / (1 - marj);
}

export function marjHesapla(satisEur: number, maliyetEur: number): number {
  return satisEur > 0 ? (satisEur - maliyetEur) / satisEur : 0;
}

/** Bayi fiyatı = liste × (1 − indirim) */
export function bayiFiyati(listeEur: number, indirim: number): number {
  return Math.round(listeEur * (1 - indirim) * 100) / 100;
}
