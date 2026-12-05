"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { satisTamamla, urunBul, type KasaUrun } from "./actions";
import type { KasaMetin } from "./sozluk";

type Satir = KasaUrun & { adet: number; fiyat: number };
const eur = (v: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "EUR" }).format(v);
const sayiOku = (v: string) => Number(v.replace(",", "."));

/**
 * Barkod okuyucu klavye gibi çalışır: kodu yazar ve Enter'a basar.
 * Bu yüzden imleç hep okutma kutusunda tutulur.
 */
export function KasaEkrani({ t, yonetici, dil }: { t: KasaMetin; yonetici: boolean; dil: "tr" | "sq" }) {
  const router = useRouter();
  const girdi = useRef<HTMLInputElement>(null);
  const [kod, setKod] = useState("");
  const [sepet, setSepet] = useState<Satir[]>([]);
  const [notlar, setNotlar] = useState("");
  const [mesaj, setMesaj] = useState<{ tur: "ok" | "hata"; metin: string } | null>(null);
  const [bekliyor, basla] = useTransition();

  const odakla = () => { setTimeout(() => girdi.current?.focus(), 0); };
  useEffect(odakla, []);

  const ad = (u: KasaUrun) => (dil === "sq" && u.ad_sq ? u.ad_sq : u.ad_tr);
  const toplam = sepet.reduce((a, s) => a + s.adet * s.fiyat, 0);

  function okut(e: React.FormEvent) {
    e.preventDefault();
    const okunan = kod.trim();
    setKod("");
    if (!okunan) return;
    basla(async () => {
      const r = await urunBul(okunan);
      if (!r.ok) { setMesaj({ tur: "hata", metin: r.hata }); odakla(); return; }
      const u = r.veri;
      if (!u.aktif || u.fiyat_eur === null) {
        setMesaj({ tur: "hata", metin: `${ad(u)}: satışta değil (fotoğraf veya fiyat eksik). Yöneticiye haber verin.` });
        odakla();
        return;
      }
      setMesaj(null);
      setSepet((s) => {
        const var_ = s.find((x) => x.urun_id === u.urun_id);
        if (var_) return s.map((x) => (x.urun_id === u.urun_id ? { ...x, adet: x.adet + 1 } : x));
        return [...s, { ...u, adet: 1, fiyat: Number(u.fiyat_eur) }];
      });
      odakla();
    });
  }

  function degistir(id: string, alan: "adet" | "fiyat", deger: number) {
    if (!Number.isFinite(deger) || deger < 0) return;
    setSepet((s) => s.map((x) => (x.urun_id === id ? { ...x, [alan]: alan === "adet" ? Math.max(1, Math.trunc(deger)) : deger } : x)));
  }

  function tamamla() {
    if (sepet.length === 0) return;
    basla(async () => {
      const r = await satisTamamla(
        sepet.map((s) => ({ urun_id: s.urun_id, adet: s.adet, ...(yonetici ? { birim_fiyat: s.fiyat } : {}) })),
        notlar,
      );
      if (!r.ok) { setMesaj({ tur: "hata", metin: r.hata }); odakla(); return; }
      setMesaj({ tur: "ok", metin: `${t.basarili}: ${r.veri.satis} · ${eur(r.veri.toplam)}` });
      setSepet([]);
      setNotlar("");
      router.refresh();
      odakla();
    });
  }

  return (
    <section className="kart flex flex-col gap-4">
      <form onSubmit={okut} className="flex gap-2">
        <input
          ref={girdi} value={kod} onChange={(e) => setKod(e.target.value)} disabled={bekliyor}
          className="girdi flex-1 font-mono text-lg" placeholder={t.okut} aria-label={t.okut}
          autoComplete="off" autoCorrect="off" spellCheck={false} data-test="okut"
        />
        <button className="btn" disabled={bekliyor}>{t.ekle}</button>
      </form>

      {mesaj && <div role={mesaj.tur === "hata" ? "alert" : "status"} className={`bildirim ${mesaj.tur === "hata" ? "bildirim-hata" : "bildirim-ok"}`}>{mesaj.metin}</div>}

      {sepet.length === 0 ? <p className="alt-metin py-6 text-center">{t.bos}</p> : (
        <div className="tablo-kap"><table className="tablo">
          <thead><tr><th>{t.urun}</th><th className="sag">{t.fiyat}</th><th className="sag">{t.adet}</th><th className="sag">{t.tutar}</th><th></th></tr></thead>
          <tbody>{sepet.map((s) => (
            <tr key={s.urun_id}>
              <td className="font-semibold">{ad(s)}<div className="alt-metin font-mono text-xs">{s.kod} · {t.stok}: {s.depo}</div>
                {s.adet > s.depo && <div className="text-xs" style={{ color: "var(--hata)" }}>{t.stokUyari}</div>}</td>
              <td className="sag">{yonetici
                ? <input className="girdi w-24 text-right" inputMode="decimal" defaultValue={s.fiyat} aria-label={t.fiyat}
                    onBlur={(e) => degistir(s.urun_id, "fiyat", sayiOku(e.target.value))} />
                : eur(s.fiyat)}</td>
              <td className="sag whitespace-nowrap">
                <button type="button" className="btn btn-ikincil btn-kucuk" onClick={() => degistir(s.urun_id, "adet", s.adet - 1)} aria-label="−">−</button>
                <span className="mx-2 inline-block min-w-6 text-center font-semibold">{s.adet}</span>
                <button type="button" className="btn btn-ikincil btn-kucuk" onClick={() => degistir(s.urun_id, "adet", s.adet + 1)} aria-label="+">+</button>
              </td>
              <td className="sag">{eur(s.adet * s.fiyat)}</td>
              <td><button type="button" className="btn btn-tehlike btn-kucuk" onClick={() => { setSepet((x) => x.filter((y) => y.urun_id !== s.urun_id)); odakla(); }}>{t.sil}</button></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}

      {sepet.length > 0 && (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <label className="alan min-w-60 flex-1"><span>{t.not}</span><input className="girdi" value={notlar} onChange={(e) => setNotlar(e.target.value)} /></label>
          <div className="flex items-center gap-3">
            <span className="text-2xl font-bold">{t.toplam}: {eur(toplam)}</span>
            <button type="button" className="btn btn-ikincil" disabled={bekliyor} onClick={() => { setSepet([]); odakla(); }}>{t.temizle}</button>
            <button type="button" className="btn" disabled={bekliyor} onClick={tamamla} data-test="tamamla">{bekliyor ? t.kaydediliyor : t.tamamla}</button>
          </div>
        </div>
      )}
    </section>
  );
}
