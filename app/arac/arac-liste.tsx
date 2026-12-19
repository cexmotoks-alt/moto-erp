"use client";
import { useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import { eur } from "@/lib/bicim";

export interface AracUrun { urun_id: string; kod: string; ad_tr: string; aktif: boolean; depo: number; arac: number; depoda_kalan: number; ilk: boolean }
export interface AracMusteri { id: string; ad: string; tip: "bayi" | "perakende" }
/** anahtar: `${musteri_id ?? ""}|${urun_id}` → önerilen birim fiyat (€). Boş müşteri = liste fiyatı. */
export type AracFiyatlar = Record<string, number | null>;
type Aksiyon = (f: FormData) => Promise<void>;
type Sekme = "yukle" | "arac" | "sayim";
type Islem = "satis" | "konsinye" | "depo";

const kucuk = (s: string) => s.toLocaleLowerCase("tr");
const sayiOku = (s: string) => Number(s.replace(",", "."));

function Gonder({ metin, pasif }: { metin: string; pasif: boolean }) {
  const { pending } = useFormStatus();
  return <button className="btn w-full py-3 text-base disabled:opacity-50" disabled={pasif || pending}>{pending ? "Kaydediliyor…" : metin}</button>;
}

/** Telefon için: ürün ara, − / + ile adet seç; araca yükle, ya da araçtan sat / bayiye ver / depoya koy. */
export function AracListe({ urunler, musteriler, fiyatlar, aksiyonlar, yazabilir, limitGecebilir, ilkSekme, sayim }: {
  urunler: AracUrun[]; musteriler: AracMusteri[]; fiyatlar: AracFiyatlar;
  aksiyonlar: { hareket: Aksiyon; satis: Aksiyon; konsinye: Aksiyon }; yazabilir: boolean; limitGecebilir: boolean; ilkSekme: Sekme;
  /** Sayım açıksa: araçtaki ve depodaki gerçek adet girilir */
  sayim?: Aksiyon;
}) {
  const [sekme, setSekme] = useState<Sekme>(ilkSekme === "sayim" && !sayim ? "yukle" : ilkSekme);
  if (sekme === "sayim" && sayim) return <SayimListe urunler={urunler} gonder={sayim} sekmeler={<Sekmeler sekme={sekme} degis={setSekme} aracta={urunler.reduce((a, u) => a + u.arac, 0)} sayimVar />} />;
  return <AracIslem {...{ urunler, musteriler, fiyatlar, aksiyonlar, yazabilir, limitGecebilir, sekme, setSekme, sayimVar: !!sayim }} />;
}

function Sekmeler({ sekme, degis, aracta, sayimVar }: { sekme: Sekme; degis: (s: Sekme) => void; aracta: number; sayimVar: boolean }) {
  const b = (s: Sekme, ad: string) => (
    <button type="button" role="tab" aria-selected={sekme === s} className={`btn py-3 ${sekme === s ? "" : "btn-ikincil"}`} onClick={() => degis(s)}>{ad}</button>
  );
  return (
    <div className={`grid ${sayimVar ? "grid-cols-3" : "grid-cols-2"} gap-2`} role="tablist">
      {b("yukle", "Araca yükle")}{b("arac", `Araçta (${aracta})`)}{sayimVar && b("sayim", "Sayım")}
    </div>
  );
}

/** Sayım: her ürün için araçtaki ve depoda kalan gerçek adet. Sadece değişen ürünler gönderilir. */
function SayimListe({ urunler, gonder, sekmeler }: { urunler: AracUrun[]; gonder: Aksiyon; sekmeler: React.ReactNode }) {
  const [ara, setAra] = useState("");
  const [deger, setDeger] = useState<Record<string, { arac: string; depoda: string }>>({});
  const ilkDeger = (u: AracUrun) => ({ arac: String(u.arac), depoda: String(Math.max(u.depo - u.arac, 0)) });
  const liste = useMemo(() => {
    const q = kucuk(ara.trim());
    return urunler.filter((u) => !q || kucuk(`${u.ad_tr} ${u.kod}`).includes(q));
  }, [urunler, ara]);
  const yaz = (u: AracUrun, alan: "arac" | "depoda", v: string) =>
    setDeger((s) => ({ ...s, [u.urun_id]: { ...(s[u.urun_id] ?? ilkDeger(u)), [alan]: v.replace(/[^0-9]/g, "").slice(0, 6) } }));
  const degisen = urunler.flatMap((u) => {
    const d = deger[u.urun_id];
    if (!d) return [];
    const i = ilkDeger(u);
    if (d.arac === i.arac && d.depoda === i.depoda && u.depo === u.arac + Number(i.depoda)) return [];
    return [{ urun_id: u.urun_id, arac: d.arac === "" ? null : Number(d.arac), depoda: d.depoda === "" ? null : Number(d.depoda) }];
  });
  const bosVar = degisen.some((k) => k.arac === null || k.depoda === null);
  return (
    <div className="flex flex-col gap-3 pb-36">
      {sekmeler}
      <p className="alt-metin">Her ürün için <b>araçtaki</b> ve <b>depoda kalan</b> gerçek adedi yazın. Kaydedince depo stoğu = araçtaki + depoda kalan olur. Sadece değiştirdiğiniz ürünler kaydedilir.</p>
      <input type="search" className="girdi py-3 text-base" placeholder="Ürün ara (ad veya kod)" value={ara} onChange={(e) => setAra(e.target.value)} aria-label="Ürün ara" />
      <ul className="flex flex-col gap-2">
        {liste.map((u) => {
          const d = deger[u.urun_id] ?? ilkDeger(u);
          const degisti = degisen.some((k) => k.urun_id === u.urun_id);
          return (
            <li key={u.urun_id} className={`kart flex flex-col gap-2 !p-3 ${degisti ? "!border-[var(--vurgu)]" : ""}`}>
              <div>
                <div className="font-semibold leading-tight">{u.ad_tr}</div>
                <div className="alt-metin mt-0.5"><span className="font-mono">{u.kod}</span> · Sistemde: depo {u.depo}, araçta {u.arac}</div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="alt-metin flex items-center gap-2">Araçta
                  <input className="girdi h-11 w-full text-center text-base" inputMode="numeric" aria-label={`${u.ad_tr} araçta`} value={d.arac} onChange={(e) => yaz(u, "arac", e.target.value)} />
                </label>
                <label className="alt-metin flex items-center gap-2">Depoda
                  <input className="girdi h-11 w-full text-center text-base" inputMode="numeric" aria-label={`${u.ad_tr} depoda kalan`} value={d.depoda} onChange={(e) => yaz(u, "depoda", e.target.value)} />
                </label>
              </div>
              {degisti && <div className="alt-metin">Yeni depo stoğu: <b>{Number(d.arac || 0) + Number(d.depoda || 0)}</b></div>}
            </li>
          );
        })}
      </ul>
      <form action={gonder} className="alt-cubuk">
        <input type="hidden" name="kalemler" value={JSON.stringify(degisen)} />
        <div className="mx-auto flex max-w-xl flex-col gap-2">
          {bosVar
            ? <div className="bildirim bildirim-hata text-center">Boş kutu var: hiç yoksa 0 yazın.</div>
            : <div className="alt-metin text-center">{degisen.length === 0 ? "Değişen ürün yok" : `${degisen.length} üründe sayım değişti`}</div>}
          <Gonder metin={`Sayımı kaydet${degisen.length ? ` (${degisen.length})` : ""}`} pasif={degisen.length === 0 || bosVar} />
        </div>
      </form>
    </div>
  );
}

function AracIslem({ urunler, musteriler, fiyatlar, aksiyonlar, yazabilir, limitGecebilir, sekme, setSekme, sayimVar }: {
  urunler: AracUrun[]; musteriler: AracMusteri[]; fiyatlar: AracFiyatlar;
  aksiyonlar: { hareket: Aksiyon; satis: Aksiyon; konsinye: Aksiyon }; yazabilir: boolean; limitGecebilir: boolean;
  sekme: Sekme; setSekme: (s: Sekme) => void; sayimVar: boolean;
}) {
  const [ara, setAra] = useState("");
  const [secim, setSecim] = useState<Record<string, number>>({});
  const [islem, setIslem] = useState<Islem | null>(null);
  // İlk yükleme (ürün araca hiç yüklenmedi): depoda kalan adet de sayılıp girilir
  const [depoda, setDepoda] = useState<Record<string, string>>({});

  // Yükle sekmesinde sınır: depoda kalan (araçta olmayan); ilk yüklemede sınır yok (sayım); araç sekmesinde: araçtaki adet
  const ilkMi = (u: AracUrun) => sekme === "yukle" && u.ilk;
  const sinir = (u: AracUrun) => (sekme === "yukle" ? (u.ilk ? 10000 : u.depoda_kalan) : u.arac);
  const liste = useMemo(() => {
    const q = kucuk(ara.trim());
    return urunler.filter((u) => (sekme === "yukle" ? u.depo > 0 || u.ilk : u.arac > 0) && (!q || kucuk(`${u.ad_tr} ${u.kod}`).includes(q)));
  }, [urunler, sekme, ara]);

  const ayarla = (u: AracUrun, n: number) => setSecim((s) => {
    const yeni = { ...s };
    const v = Math.max(0, Math.min(sinir(u), Math.floor(n) || 0));
    if (v > 0) yeni[u.urun_id] = v; else delete yeni[u.urun_id];
    return yeni;
  });
  const sekmeDegis = (s: Sekme) => { setSekme(s); setSecim({}); setDepoda({}); setIslem(null); };

  const kalemler = Object.entries(secim).map(([urun_id, adet]) => ({ urun_id, adet }));
  // Yükleme gönderimi: ilk ürünlerde "depoda" da gider; sadece depoda kalanı girilen ilk ürün de sayılır
  const ilkIdler = new Set(urunler.filter((u) => u.ilk).map((u) => u.urun_id));
  const yuklemeKalemler = [
    ...kalemler.map((k) => (ilkIdler.has(k.urun_id) ? { ...k, depoda: depoda[k.urun_id] === undefined || depoda[k.urun_id] === "" ? null : Number(depoda[k.urun_id]) } : k)),
    ...Object.entries(depoda).filter(([id, v]) => v !== "" && !secim[id] && ilkIdler.has(id)).map(([urun_id, v]) => ({ urun_id, adet: 0, depoda: Number(v) })),
  ];
  const depodaEksik = yuklemeKalemler.some((k) => "depoda" in k && k.depoda === null);
  const toplam = kalemler.reduce((a, k) => a + k.adet, 0);
  const aractaToplam = urunler.reduce((a, u) => a + u.arac, 0);
  const urunAd = new Map(urunler.map((u) => [u.urun_id, u.ad_tr]));

  return (
    <div className="flex flex-col gap-3 pb-36">
      <Sekmeler sekme={sekme} degis={sekmeDegis} aracta={aractaToplam} sayimVar={sayimVar} />
      {sekme === "yukle" && urunler.some((u) => u.ilk) && <p className="alt-metin"><b>İlk yükleme</b> yazan üründe sistemdeki depo adedinden fazlasını koyabilirsiniz. Depoda kalan adedi de sayıp yazın; depo stoğu buna göre güncellenir (araçtaki + depoda kalan). Bu bir kez yapılır.</p>}
      {sekme === "arac" && <p className="alt-metin">Araçtaki ürünleri seç, sonra alttan <b>Sat</b>, <b>Bayiye ver</b> ya da <b>Depoya koy</b>.</p>}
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
                  {ilkMi(u) && <span className="rozet ml-1">ilk yükleme</span>}
                </div>
                {ilkMi(u) && yazabilir && (
                  <label className="alt-metin mt-1 flex items-center gap-2">
                    Depoda kalan
                    <input className="girdi h-10 w-16 text-center text-base" inputMode="numeric" aria-label={`${u.ad_tr} depoda kalan`} placeholder="?"
                      value={depoda[u.urun_id] ?? ""} onChange={(e) => setDepoda((s) => ({ ...s, [u.urun_id]: e.target.value.replace(/[^0-9]/g, "").slice(0, 6) }))} />
                  </label>
                )}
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

      {yazabilir && sekme === "yukle" && (
        <form action={aksiyonlar.hareket} className="alt-cubuk">
          <input type="hidden" name="tur" value="yukleme" />
          <input type="hidden" name="kalemler" value={JSON.stringify(yuklemeKalemler)} />
          <div className="mx-auto flex max-w-xl flex-col gap-2">
            {depodaEksik
              ? <div className="bildirim bildirim-hata text-center">İlk yüklemede depoda kalan adedi de yazın (hiç yoksa 0).</div>
              : <div className="alt-metin text-center">{yuklemeKalemler.length === 0 ? "Ürün seçin" : `${yuklemeKalemler.length} ürün · ${toplam} adet seçildi`}</div>}
            <Gonder metin={`Araca yükle${toplam ? ` (${toplam})` : ""}`} pasif={yuklemeKalemler.length === 0 || depodaEksik} />
          </div>
        </form>
      )}

      {yazabilir && sekme === "arac" && !islem && (
        <div className="alt-cubuk">
          <div className="mx-auto flex max-w-xl flex-col gap-2">
            <div className="alt-metin text-center">{kalemler.length === 0 ? "Araçtan ürün seçin" : `${kalemler.length} ürün · ${toplam} adet seçildi`}</div>
            <div className="grid grid-cols-3 gap-2">
              <button type="button" className="btn py-3 disabled:opacity-50" disabled={!toplam} onClick={() => setIslem("satis")}>Sat</button>
              <button type="button" className="btn py-3 disabled:opacity-50" disabled={!toplam} onClick={() => setIslem("konsinye")}>Bayiye ver</button>
              <button type="button" className="btn btn-ikincil py-3 disabled:opacity-50" disabled={!toplam} onClick={() => setIslem("depo")}>Depoya koy</button>
            </div>
          </div>
        </div>
      )}

      {yazabilir && islem && (
        <IslemPaneli islem={islem} kalemler={kalemler} urunAd={urunAd} musteriler={musteriler} fiyatlar={fiyatlar} aksiyonlar={aksiyonlar} limitGecebilir={limitGecebilir} kapat={() => setIslem(null)} />
      )}
    </div>
  );
}

/** Alttan açılan panel: seçilen ürünlerle satış / konsinye / depoya koyma formu */
function IslemPaneli({ islem, kalemler, urunAd, musteriler, fiyatlar, aksiyonlar, limitGecebilir, kapat }: {
  islem: Islem; kalemler: { urun_id: string; adet: number }[]; urunAd: Map<string, string>;
  musteriler: AracMusteri[]; fiyatlar: AracFiyatlar; aksiyonlar: { hareket: Aksiyon; satis: Aksiyon; konsinye: Aksiyon }; limitGecebilir: boolean; kapat: () => void;
}) {
  const [tur, setTur] = useState<"pesin" | "veresiye">("pesin");
  const [musteri, setMusteri] = useState("");
  const [elleFiyat, setElleFiyat] = useState<Record<string, string>>({});
  const bayiler = musteriler.filter((m) => m.tip === "bayi");
  const secilen = musteriler.find((m) => m.id === musteri);

  // Önerilen fiyat: bayiyse bayi fiyatı, değilse liste fiyatı. Satışta elle değiştirilebilir.
  const oneri = (urun: string) => {
    const bayiFiyat = secilen?.tip === "bayi" ? fiyatlar[`${secilen.id}|${urun}`] : undefined;
    return bayiFiyat ?? fiyatlar[`|${urun}`] ?? null;
  };
  const fiyat = (urun: string): number | null => {
    const e = elleFiyat[urun];
    if (e !== undefined && e.trim() !== "") return sayiOku(e);
    return oneri(urun);
  };
  const fiyatEksik = islem === "satis" && kalemler.some((k) => { const f = fiyat(k.urun_id); return f === null || !Number.isFinite(f) || f < 0; });
  const tutar = kalemler.reduce((a, k) => a + k.adet * (fiyat(k.urun_id) ?? 0), 0);

  const baslik = islem === "satis" ? "Araçtan satış" : islem === "konsinye" ? "Bayiye konsinye ver" : "Depoya geri koy";
  const aksiyon = islem === "satis" ? aksiyonlar.satis : islem === "konsinye" ? aksiyonlar.konsinye : aksiyonlar.hareket;
  const gonderKalemler = islem === "satis" ? kalemler.map((k) => ({ ...k, birim_fiyat: fiyat(k.urun_id) })) : kalemler;
  const musteriGerekli = islem === "konsinye" || (islem === "satis" && tur === "veresiye");
  const pasif = fiyatEksik || (musteriGerekli && !musteri);
  const gonderMetni = islem === "satis" ? `Satışı kaydet · ${eur(tutar)}` : islem === "konsinye" ? `Bayiye ver · ${eur(tutar)}` : "Depoya koy";

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-end bg-black/40" role="dialog" aria-modal="true" aria-label={baslik}>
      <form action={aksiyon} className="max-h-[90vh] overflow-y-auto rounded-t-2xl bg-[var(--yuzey)] px-4 pt-4 pb-[max(16px,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-xl flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">{baslik}</h2>
            <button type="button" className="btn btn-ikincil btn-kucuk" onClick={kapat}>Vazgeç</button>
          </div>
          <input type="hidden" name="kalemler" value={JSON.stringify(gonderKalemler)} />
          {islem === "depo" && <input type="hidden" name="tur" value="bosaltma" />}

          {islem === "satis" && (
            <div className="grid grid-cols-2 gap-2">
              <input type="hidden" name="tur_satis" value={tur} />
              <button type="button" className={`btn py-3 ${tur === "pesin" ? "" : "btn-ikincil"}`} onClick={() => setTur("pesin")}>Peşin</button>
              <button type="button" className={`btn py-3 ${tur === "veresiye" ? "" : "btn-ikincil"}`} onClick={() => setTur("veresiye")}>Veresiye</button>
            </div>
          )}
          {(islem === "satis" || islem === "konsinye") && (
            <label className="alan">
              {islem === "konsinye" ? "Bayi" : tur === "veresiye" ? "Müşteri (zorunlu)" : "Müşteri (isteğe bağlı)"}
              <select name="musteri_id" className="girdi py-3 text-base" value={musteri} onChange={(e) => { setMusteri(e.target.value); setElleFiyat({}); }} required={musteriGerekli}>
                <option value="">— seçin —</option>
                {(islem === "konsinye" ? bayiler : musteriler).map((m) => <option key={m.id} value={m.id}>{m.ad}{islem === "satis" && m.tip === "bayi" ? " (bayi)" : ""}</option>)}
              </select>
            </label>
          )}

          <ul className="flex flex-col divide-y divide-[var(--cizgi)] rounded-lg border border-[var(--cizgi)]">
            {kalemler.map((k) => {
              const f = fiyat(k.urun_id);
              return (
                <li key={k.urun_id} className="flex items-center gap-2 px-3 py-2">
                  <div className="min-w-0 flex-1"><div className="font-medium leading-tight">{urunAd.get(k.urun_id)}</div><div className="alt-metin">{k.adet} adet</div></div>
                  {islem === "satis" ? (
                    <label className="flex items-center gap-1 text-sm">
                      <input className="girdi h-11 w-20 text-right text-base" inputMode="decimal" aria-label={`${urunAd.get(k.urun_id)} birim fiyat`}
                        value={elleFiyat[k.urun_id] ?? (oneri(k.urun_id) ?? "").toString()} placeholder="fiyat"
                        onChange={(e) => setElleFiyat((s) => ({ ...s, [k.urun_id]: e.target.value.replace(/[^0-9.,]/g, "") }))} /> €
                    </label>
                  ) : islem === "konsinye" ? (
                    <span className="text-sm">{f === null ? "fiyat yok" : `${eur(f)} · ${eur(f * k.adet)}`}</span>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {fiyatEksik && <p className="bildirim bildirim-hata">Fiyatı olmayan ürüne satış fiyatı yazın.</p>}
          {islem === "konsinye" && musteri && <p className="alt-metin">Fiyatlar bu bayiye özel konsinye fiyatlarıdır.</p>}

          {islem !== "depo" && <input name="notlar" className="girdi py-3 text-base" placeholder="Not (isteğe bağlı)" />}
          {islem === "depo" && <input name="aciklama" className="girdi py-3 text-base" placeholder="Not (isteğe bağlı)" />}
          {limitGecebilir && (islem === "konsinye" || (islem === "satis" && tur === "veresiye")) && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="limit_onay" className="h-5 w-5" /> Limit aşılırsa yine de kaydet</label>
          )}
          <Gonder metin={gonderMetni} pasif={pasif} />
        </div>
      </form>
    </div>
  );
}
