"use client";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";

/** Sepet: tarayıcıda sadece ürün kimliği ve adet tutulur. Fiyatı her zaman sunucu belirler. */
export type Kalem = { urun_id: string; adet: number };
const OLAY = "cex-sepet-degisti";
const BOS: Kalem[] = [];

/** Bir sepet deposu: perakende ("cex-sepet", en çok 20) ve bayi ("cex-bayi-sepet", en çok 1000) ayrı tutulur. */
export function sepetDeposu(anahtar: string, maksAdet: number) {
  const oku = (): Kalem[] => {
    try {
      const v = JSON.parse(localStorage.getItem(anahtar) ?? "[]");
      return Array.isArray(v) ? v.filter((k) => typeof k?.urun_id === "string" && Number.isInteger(k?.adet) && k.adet > 0) : [];
    } catch {
      return [];
    }
  };
  const yaz = (kalemler: Kalem[]) => {
    localStorage.setItem(anahtar, JSON.stringify(kalemler));
    window.dispatchEvent(new Event(OLAY));
  };
  let onbellek = "";
  let onbellekDeger: Kalem[] = [];
  const anlik = (): Kalem[] => {
    const ham = localStorage.getItem(anahtar) ?? "[]";
    if (ham !== onbellek) { onbellek = ham; onbellekDeger = oku(); }
    return onbellekDeger;
  };
  const abone = (fn: () => void) => {
    window.addEventListener(OLAY, fn);
    window.addEventListener("storage", fn);
    return () => { window.removeEventListener(OLAY, fn); window.removeEventListener("storage", fn); };
  };
  const ekle = (urunId: string, adet: number) => {
    const s = oku();
    const k = s.find((x) => x.urun_id === urunId);
    if (k) k.adet = Math.min(maksAdet, k.adet + adet); else s.push({ urun_id: urunId, adet: Math.min(maksAdet, adet) });
    yaz(s);
  };
  const degistir = (urunId: string, adet: number) =>
    yaz(oku().map((k) => (k.urun_id === urunId ? { ...k, adet: Math.min(maksAdet, adet) } : k)).filter((k) => k.adet > 0));
  return { oku, yaz, ekle, degistir, maksAdet, abone, anlik };
}
export type SepetDeposu = ReturnType<typeof sepetDeposu>;
export function useSepet(d: SepetDeposu) { return useSyncExternalStore(d.abone, d.anlik, () => BOS); }

const perakende = sepetDeposu("cex-sepet", 20);
const MAKS_ADET = perakende.maksAdet;
const yaz = perakende.yaz;

export function SepeteEkle({ urunId, metin, eklendi, pasif }: { urunId: string; metin: string; eklendi: string; pasif?: boolean }) {
  const [tamam, setTamam] = useState(false);
  return (
    <button type="button" className="btn btn-kucuk" disabled={pasif} onClick={() => {
      perakende.ekle(urunId, 1);
      setTamam(true);
      setTimeout(() => setTamam(false), 1500);
    }}>{tamam ? eklendi : metin}</button>
  );
}

export function SepetDugmesi({ metin }: { metin: string }) {
  const n = useSepet(perakende).reduce((a, k) => a + k.adet, 0);
  return (
    <Link href="/sepet" className="btn btn-kucuk">{metin}{n > 0 && <span className="rozet ml-1 bg-white text-[var(--vurgu)]">{n}</span>}</Link>
  );
}

export type SepetUrun = { urun_id: string; ad: string; fiyat_eur: number; gorsel: string | null; stokta: boolean };
type Metin = { sepetBos: string; alisveriseDevam: string; adet: string; kaldir: string; toplam: string };

const eur = (v: number) => new Intl.NumberFormat("sq-AL", { style: "currency", currency: "EUR" }).format(v);

/** Sepet listesi + sipariş formuna gizli alan olarak kalemleri yazar. */
export function SepetListesi({ urunler, t, children }: { urunler: SepetUrun[]; t: Metin; children: React.ReactNode }) {
  const sepet = useSepet(perakende);
  const harita = new Map(urunler.map((u) => [u.urun_id, u]));
  const gecerli = sepet.filter((k) => harita.get(k.urun_id)?.stokta);
  // Satıştan kalkmış / stoku bitmiş ürünleri sepetten temizle
  useEffect(() => { if (gecerli.length !== sepet.length) yaz(gecerli); }, [gecerli, sepet.length]);
  if (!gecerli.length) return (<div className="kart flex flex-col gap-3"><p>{t.sepetBos}</p><Link href="/" className="w-fit underline">{t.alisveriseDevam}</Link></div>);
  const toplam = gecerli.reduce((a, k) => a + k.adet * Number(harita.get(k.urun_id)!.fiyat_eur), 0);
  const degistir = perakende.degistir;
  return (
    <>
      <ul className="kart flex flex-col divide-y divide-[var(--cizgi)] p-0">
        {gecerli.map((k) => {
          const u = harita.get(k.urun_id)!;
          return (
            <li key={k.urun_id} className="flex gap-3 p-3">
              {u.gorsel ? <img src={u.gorsel} alt="" className="h-16 w-16 shrink-0 rounded-lg border border-[var(--cizgi)] bg-white object-contain" /> : <div className="h-16 w-16 shrink-0 rounded-lg bg-[var(--yuzey-2)]" />}
              <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold leading-tight">{u.ad}</div>
                  <div className="alt-metin whitespace-nowrap">{eur(Number(u.fiyat_eur))}</div>
                </div>
                <div className="flex items-center gap-3">
                  <select aria-label={`${t.adet}: ${u.ad}`} className="girdi w-20 shrink-0" value={k.adet} onChange={(e) => degistir(k.urun_id, Number(e.target.value))}>
                    {Array.from({ length: MAKS_ADET }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                  <div className="min-w-20 flex-1 text-right font-semibold tabular-nums whitespace-nowrap sm:flex-none">{eur(k.adet * Number(u.fiyat_eur))}</div>
                  <button type="button" className="alt-metin shrink-0 whitespace-nowrap underline" onClick={() => degistir(k.urun_id, 0)}>{t.kaldir}</button>
                </div>
              </div>
            </li>
          );
        })}
        <li className="flex justify-between p-3 font-bold"><span>{t.toplam}</span><span className="tabular-nums">{eur(toplam)}</span></li>
      </ul>
      <input type="hidden" name="kalemler" form="siparis-formu" value={JSON.stringify(gecerli)} />
      {children}
    </>
  );
}

/** Sipariş alındı sayfasında sepeti boşaltır. */
export function SepetiBosalt() {
  useEffect(() => { yaz([]); }, []);
  return null;
}
