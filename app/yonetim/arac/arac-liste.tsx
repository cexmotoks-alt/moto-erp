"use client";
import { useMemo, useState } from "react";
import { useFormStatus } from "react-dom";

export interface AracUrun { urun_id: string; kod: string; ad_tr: string; aktif: boolean; depo: number; arac: number; depoda_kalan: number }
type Sekme = "yukle" | "arac";

const kucuk = (s: string) => s.toLocaleLowerCase("tr");

function Gonder({ metin, pasif }: { metin: string; pasif: boolean }) {
  const { pending } = useFormStatus();
  return <button className="btn w-full py-3 text-base disabled:opacity-50" disabled={pasif || pending}>{pending ? "Kaydediliyor…" : metin}</button>;
}

/** Telefon için: ürün ara, − / + ile adet seç, alttaki düğmeyle araca yükle veya araçtan düş. */
export function AracListe({ urunler, aksiyon, yazabilir, ilkSekme }: { urunler: AracUrun[]; aksiyon: (f: FormData) => Promise<void>; yazabilir: boolean; ilkSekme: Sekme }) {
  const [sekme, setSekme] = useState<Sekme>(ilkSekme);
  const [ara, setAra] = useState("");
  const [secim, setSecim] = useState<Record<string, number>>({});

  // Yükle sekmesinde sınır: depoda kalan (araçta olmayan); araç sekmesinde: araçtaki adet
  const sinir = (u: AracUrun) => (sekme === "yukle" ? u.depoda_kalan : u.arac);
  const liste = useMemo(() => {
    const q = kucuk(ara.trim());
    return urunler.filter((u) => (sekme === "yukle" ? u.depo > 0 : u.arac > 0) && (!q || kucuk(`${u.ad_tr} ${u.kod}`).includes(q)));
  }, [urunler, sekme, ara]);

  const ayarla = (u: AracUrun, n: number) => setSecim((s) => {
    const yeni = { ...s };
    const v = Math.max(0, Math.min(sinir(u), Math.floor(n) || 0));
    if (v > 0) yeni[u.urun_id] = v; else delete yeni[u.urun_id];
    return yeni;
  });
  const sekmeDegis = (s: Sekme) => { setSekme(s); setSecim({}); };

  const kalemler = Object.entries(secim).map(([urun_id, adet]) => ({ urun_id, adet }));
  const toplam = kalemler.reduce((a, k) => a + k.adet, 0);
  const aractaToplam = urunler.reduce((a, u) => a + u.arac, 0);

  return (
    <div className="flex flex-col gap-3 pb-28">
      <div className="grid grid-cols-2 gap-2" role="tablist">
        <button type="button" role="tab" aria-selected={sekme === "yukle"} className={`btn py-3 ${sekme === "yukle" ? "" : "btn-ikincil"}`} onClick={() => sekmeDegis("yukle")}>Araca yükle</button>
        <button type="button" role="tab" aria-selected={sekme === "arac"} className={`btn py-3 ${sekme === "arac" ? "" : "btn-ikincil"}`} onClick={() => sekmeDegis("arac")}>Araçta ({aractaToplam})</button>
      </div>
      <input type="search" className="girdi py-3 text-base" placeholder="Ürün ara (ad veya kod)" value={ara} onChange={(e) => setAra(e.target.value)} aria-label="Ürün ara" />

      {liste.length === 0 && <p className="alt-metin py-6 text-center">{sekme === "yukle" ? "Stokta ürün yok." : "Araçta ürün yok."}</p>}
      <ul className="flex flex-col gap-2">
        {liste.map((u) => {
          const n = secim[u.urun_id] ?? 0;
          const max = sinir(u);
          return (
            <li key={u.urun_id} className={`kart flex items-center gap-3 !p-3 ${n > 0 ? "!border-[var(--vurgu)]" : ""}`}>
              <div className="min-w-0 flex-1">
                <div className="font-semibold leading-tight">{u.ad_tr}</div>
                <div className="alt-metin mt-0.5">
                  <span className="font-mono">{u.kod}</span> · Depo {u.depo} · Araçta <b>{u.arac}</b>
                  {u.arac > u.depo && <span className="rozet rozet-uyari ml-1">araç &gt; depo</span>}
                </div>
              </div>
              {yazabilir && (max > 0 ? (
                <div className="flex shrink-0 items-center gap-1">
                  <button type="button" className="btn btn-ikincil h-11 w-11 !p-0 text-xl" aria-label={`${u.ad_tr} azalt`} onClick={() => ayarla(u, n - 1)} disabled={n === 0}>−</button>
                  <input className="girdi h-11 w-14 text-center text-base" inputMode="numeric" aria-label={`${u.ad_tr} adet`} value={n || ""} placeholder="0"
                    onChange={(e) => ayarla(u, Number(e.target.value.replace(/[^0-9]/g, "")))} />
                  <button type="button" className="btn h-11 w-11 !p-0 text-xl" aria-label={`${u.ad_tr} artır`} onClick={() => ayarla(u, n + 1)} disabled={n >= max}>+</button>
                </div>
              ) : <span className="rozet shrink-0">hepsi araçta</span>)}
            </li>
          );
        })}
      </ul>

      {yazabilir && (
        <form action={aksiyon} className="fixed inset-x-0 bottom-0 z-10 border-t border-[var(--cizgi)] bg-[var(--yuzey)] px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          <input type="hidden" name="tur" value={sekme === "yukle" ? "yukleme" : "bosaltma"} />
          <input type="hidden" name="kalemler" value={JSON.stringify(kalemler)} />
          <div className="mx-auto flex max-w-xl flex-col gap-2">
            <div className="alt-metin text-center">{kalemler.length === 0 ? "Ürün seçin" : `${kalemler.length} ürün · ${toplam} adet seçildi`}</div>
            <Gonder metin={sekme === "yukle" ? `Araca yükle${toplam ? ` (${toplam})` : ""}` : `Araçtan düş${toplam ? ` (${toplam})` : ""}`} pasif={toplam === 0} />
          </div>
        </form>
      )}
    </div>
  );
}
