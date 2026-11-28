/**
 * Sipariş öncesi ön-hesap (eski siparis_kontrol.py): ödeme yapmadan önce
 * gelmiş tutar + kasa + alacaklar + yaklaşan ödemeler → ödeme sonrası kalan nakit.
 * Bütçe sınırını kullanıcı belirler; bu fonksiyon öneri yapmaz, sadece gösterir.
 */
import { eurya, gelmisMaliyet, GelmisMaliyetGirdi, Kurlar, Para } from "./maliyet";

export interface AcikOdeme {
  kod: string;
  alacakli: string;
  tutar: number;
  para: Para;
  vade?: string | null;   // YYYY-MM-DD
  kosul?: "SONRAKI_ALIM" | "SONRAKI_BOZDURMA" | "MAL_GELINCE" | null;
}

export interface OnHesapGirdi extends GelmisMaliyetGirdi {
  kasa: Partial<Record<Para, number>>;   // para birimi bazında kasa bakiyesi
  acikAlacakEur: number;                  // veresiye + konsinye (tahsil edilmemiş)
  odemeler: AcikOdeme[];
  bugun: string;                          // YYYY-MM-DD
  gun?: number;                           // ileriye bakış (varsayılan 30)
}

export interface OnHesap {
  gelmis: ReturnType<typeof gelmisMaliyet>;
  kasaEur: number;
  acikAlacakEur: number;
  yaklasanOdemelerEur: number;
  yaklasanOdemeler: (AcikOdeme & { eur: number })[];
  odemeSonrasiKasaEur: number;
  uyarilar: string[];
}

function gunFarki(a: string, b: string) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}

export function siparisOnHesap(g: OnHesapGirdi): OnHesap {
  const gelmis = gelmisMaliyet(g);
  const kurlar: Kurlar = g.kurlar;
  const kasaEur = Object.entries(g.kasa).reduce((a, [p, v]) => a + eurya(v ?? 0, p as Para, kurlar), 0);
  const ufuk = g.gun ?? 30;
  const yaklasan = g.odemeler
    .filter((o) => o.kosul === "SONRAKI_ALIM" || o.kosul === "MAL_GELINCE" || (o.vade && gunFarki(g.bugun, o.vade) <= ufuk))
    .map((o) => ({ ...o, eur: eurya(o.tutar, o.para, kurlar) }));
  const yaklasanEur = yaklasan.reduce((a, o) => a + o.eur, 0);
  const kalan = kasaEur - gelmis.toplam - yaklasanEur;
  const uyarilar = [...gelmis.uyarilar];
  if (kalan < 0) uyarilar.push(`UYARI: ödeme sonrası kasa EKSİYE düşer (${kalan.toFixed(2)} €)`);
  if (g.odemeler.length === 0) uyarilar.push("ÖDEME VERİSİ YOK: yaklaşan ödemeler girilmemiş olabilir");
  for (const o of yaklasan) if (o.vade && gunFarki(g.bugun, o.vade) < 0) uyarilar.push(`VADESİ GEÇMİŞ: ${o.kod} ${o.alacakli}`);
  return { gelmis, kasaEur, acikAlacakEur: g.acikAlacakEur, yaklasanOdemelerEur: yaklasanEur, yaklasanOdemeler: yaklasan, odemeSonrasiKasaEur: kalan, uyarilar };
}
