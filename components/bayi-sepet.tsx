"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { sepetDeposu, useSepet } from "@/components/sepet";
import { eur } from "@/lib/bicim";

/** Bayi sepeti: perakende sepetinden ayrı. Fiyatı ve ödeme türünü sunucu/yönetici belirler. */
const bayi = sepetDeposu("cex-bayi-sepet", 1000);

/** Ürün kartında: adet yazılınca "Sepete ekle" düğmesi çıkar. */
export function BayiSepeteEkle({ urunId, adetMetni, metin, eklendi, pasif }: { urunId: string; adetMetni: string; metin: string; eklendi: string; pasif?: boolean }) {
  const [adet, setAdet] = useState("");
  const [tamam, setTamam] = useState(false);
  const n = Number(adet);
  const gecerli = Number.isInteger(n) && n > 0 && n <= bayi.maksAdet;
  const ekle = () => {
    if (!gecerli) return;
    bayi.ekle(urunId, n);
    setAdet("");
    setTamam(true);
    setTimeout(() => setTamam(false), 1500);
  };
  return (
    <div className="flex flex-col items-end gap-1">
      <input aria-label={adetMetni} className="girdi w-20 text-right" inputMode="numeric" placeholder={adetMetni} disabled={pasif}
        value={adet} onChange={(e) => setAdet(e.target.value.replace(/[^0-9]/g, ""))} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); ekle(); } }} />
      {gecerli ? <button type="button" className="btn btn-kucuk" onClick={ekle}>{metin}</button>
        : tamam ? <span className="rozet rozet-basari">{eklendi}</span> : null}
    </div>
  );
}

export function BayiSepetDugmesi({ metin }: { metin: string }) {
  const n = useSepet(bayi).reduce((a, k) => a + k.adet, 0);
  return <Link href="/bayi/sepet" className="btn btn-kucuk">{metin}{n > 0 && <span className="rozet ml-1 bg-white text-[var(--vurgu)]">{n}</span>}</Link>;
}

export type BayiSepetUrun = { urun_id: string; ad: string; kod: string; fiyat_eur: number; gorsel: string | null; stokta: boolean };
type Metin = { sepetBos: string; katalogaDon: string; adet: string; kaldir: string; toplam: string };

/** Sepet sayfası: kalemler + sipariş formuna gizli alan olarak yazılır. */
export function BayiSepetListesi({ urunler, t, children }: { urunler: BayiSepetUrun[]; t: Metin; children: React.ReactNode }) {
  const sepet = useSepet(bayi);
  const harita = new Map(urunler.map((u) => [u.urun_id, u]));
  const gecerli = sepet.filter((k) => harita.get(k.urun_id)?.stokta);
  useEffect(() => { if (gecerli.length !== sepet.length) bayi.yaz(gecerli); }, [gecerli, sepet.length]);
  if (!gecerli.length) return <div className="kart flex flex-col gap-3"><p>{t.sepetBos}</p><Link href="/bayi" className="w-fit underline">{t.katalogaDon}</Link></div>;
  const toplam = gecerli.reduce((a, k) => a + k.adet * Number(harita.get(k.urun_id)!.fiyat_eur), 0);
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
                  <div className="alt-metin font-mono text-xs">{u.kod}</div>
                  <div className="font-semibold leading-tight">{u.ad}</div>
                  <div className="alt-metin whitespace-nowrap">{eur(Number(u.fiyat_eur))}</div>
                </div>
                <div className="flex items-center gap-3">
                  <input aria-label={`${t.adet}: ${u.ad}`} className="girdi w-20 shrink-0 text-right" inputMode="numeric" value={k.adet}
                    onChange={(e) => { const n = Number(e.target.value.replace(/[^0-9]/g, "")); if (n > 0) bayi.degistir(k.urun_id, n); }} />
                  <div className="min-w-20 flex-1 whitespace-nowrap text-right font-semibold tabular-nums sm:flex-none">{eur(k.adet * Number(u.fiyat_eur))}</div>
                  <button type="button" className="alt-metin shrink-0 whitespace-nowrap underline" onClick={() => bayi.degistir(k.urun_id, 0)}>{t.kaldir}</button>
                </div>
              </div>
            </li>
          );
        })}
        <li className="flex justify-between p-3 font-bold"><span>{t.toplam}</span><span className="tabular-nums">{eur(toplam)}</span></li>
      </ul>
      <input type="hidden" name="kalemler" form="bayi-siparis-formu" value={JSON.stringify(gecerli)} />
      {children}
    </>
  );
}

/** Sipariş gönderilince sepeti boşaltır. */
export function BayiSepetiBosalt() {
  useEffect(() => { bayi.yaz([]); }, []);
  return null;
}
