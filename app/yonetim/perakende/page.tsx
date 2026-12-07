import { Baslik, Bildirim, Bos, Kart, Rozet } from "@/components/ui";
import { eur } from "@/lib/bicim";
import { rolSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { kargoFirmasiEkle, kargoOdemesi, perakendeIade, perakendeIptal, perakendeKargoyaVer, perakendeTeslim, perakendeTeyit } from "./actions";

type Kalem = { id: string; adet: number; birim_fiyat_eur: number; urun: { kod: string; ad_tr: string } };
type Durum = "beklemede" | "onaylandi" | "kargoda" | "teslim_edildi" | "iptal" | "iade";
type Siparis = { id: string; kod: string; tarih: string; ad: string; telefon: string; sehir: string; adres: string; notlar: string; dil: string;
  durum: Durum; yonetici_notu: string; kargo_id: string | null; satis: { kod: string } | null; kargo: { ad: string } | null; kalemler: Kalem[] };
const DURUM: Record<Durum, readonly [string, "uyari" | "basari" | "hata"]> = {
  beklemede: ["Teyit bekliyor", "uyari"], onaylandi: ["Teyitli · gönderilecek", "basari"], kargoda: ["Kargoda", "uyari"],
  teslim_edildi: ["Teslim edildi", "basari"], iptal: ["İptal", "hata"], iade: ["İade geldi", "hata"],
};
const SECIM = "id, kod, tarih, ad, telefon, sehir, adres, notlar, dil, durum, yonetici_notu, kargo_id, satis:satislar(kod), kargo:musteriler!kargo_id(ad), kalemler:perakende_siparis_kalemleri(id, adet, birim_fiyat_eur, urun:urunler(kod, ad_tr))";
const zaman = (v: string) => new Date(v).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default async function Perakende({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string }> }) {
  const p = await rolSart("yonetici", "ortak");
  const ara = await searchParams;
  const db = await supabase();
  const [acik, gecmis, kargoSorgu] = await Promise.all([
    db.from("perakende_siparisleri").select(SECIM).in("durum", ["beklemede", "onaylandi", "kargoda"]).order("tarih"),
    db.from("perakende_siparisleri").select(SECIM).in("durum", ["teslim_edildi", "iptal", "iade"]).order("tarih", { ascending: false }).limit(30),
    db.from("musteriler").select("id, ad").eq("kargo", true).eq("aktif", true).order("ad"),
  ]);
  const kargolar = (kargoSorgu.data ?? []) as { id: string; ad: string }[];
  const bak = kargolar.length ? await db.from("musteri_bakiyeleri").select("musteri_id, kalan_borc_eur").in("musteri_id", kargolar.map((k) => k.id)) : { data: [], error: null };
  const hata = acik.error?.message ?? gecmis.error?.message ?? kargoSorgu.error?.message ?? bak.error?.message;
  const alacak = new Map((bak.data ?? []).map((r) => [r.musteri_id as string, Number(r.kalan_borc_eur)]));
  const acikList = (acik.data ?? []) as unknown as Siparis[];
  const eskiler = (gecmis.data ?? []) as unknown as Siparis[];
  const toplam = (s: Siparis) => s.kalemler.reduce((t, k) => t + k.adet * Number(k.birim_fiyat_eur), 0);
  const yonetici = p.rol === "yonetici";

  const Satir = ({ s }: { s: Siparis }) => (
    <li className="flex flex-col gap-2 py-3 md:flex-row md:items-start md:justify-between">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <Rozet>{s.kod}</Rozet><Rozet ton={DURUM[s.durum][1]}>{DURUM[s.durum][0]}</Rozet>
          <span className="font-semibold">{s.ad}</span><span className="alt-metin">{zaman(s.tarih)} · {s.dil.toUpperCase()}</span>
        </div>
        <div className="text-sm">📞 <a className="underline" href={`tel:${s.telefon}`}>{s.telefon}</a> · <a className="underline" href={`https://wa.me/${s.telefon.replace(/\D/g, "")}`} target="_blank" rel="noreferrer">WhatsApp</a></div>
        <div className="text-sm">📍 {s.sehir} — {s.adres}</div>
        {s.notlar && <div className="alt-metin">Müşteri notu: {s.notlar}</div>}
        <ul className="text-sm">{s.kalemler.map((k) => <li key={k.id}>{k.adet} × {k.urun.ad_tr} <span className="alt-metin">({k.urun.kod})</span> · {eur(k.birim_fiyat_eur)}</li>)}</ul>
        <div className="font-semibold">Ürünler toplamı: {eur(toplam(s))} <span className="alt-metin font-normal">+ teslimat ücreti (telefonda söylenen)</span></div>
        {s.yonetici_notu && <div className="alt-metin">Not: {s.yonetici_notu}</div>}
        {s.kargo && <div className="alt-metin">Kargo: {s.kargo.ad}</div>}
        {s.satis && <div className="alt-metin">Satış: {s.satis.kod}</div>}
      </div>
      {yonetici && (s.durum === "beklemede" || s.durum === "onaylandi" || s.durum === "kargoda") && (
        <div className="flex flex-col gap-2 md:w-80">
          {s.durum === "beklemede" && (
            <form action={perakendeTeyit} className="flex flex-col gap-2">
              <input type="hidden" name="id" value={s.id} />
              <input name="not" className="girdi" placeholder="Not (ör. teslimat 3 €, yarın)" maxLength={300} />
              <button className="btn">Telefonla teyit edildi</button>
            </form>
          )}
          {s.durum === "onaylandi" && (
            <>
              <form action={perakendeKargoyaVer} className="flex gap-2">
                <input type="hidden" name="id" value={s.id} />
                <select name="kargo" className="girdi" required aria-label="Kargo firması" defaultValue={kargolar.length === 1 ? kargolar[0].id : ""}>
                  <option value="" disabled>Kargo firması…</option>
                  {kargolar.map((k) => <option key={k.id} value={k.id}>{k.ad}</option>)}
                </select>
                <button className="btn whitespace-nowrap" disabled={!kargolar.length}>Kargoya verildi</button>
              </form>
              <form action={perakendeTeslim}>
                <input type="hidden" name="id" value={s.id} />
                <button className="btn btn-ikincil w-full">Elden teslim ettik, para alındı</button>
              </form>
            </>
          )}
          {s.durum === "kargoda" ? (
            <>
              <form action={perakendeTeslim}>
                <input type="hidden" name="id" value={s.id} />
                <button className="btn w-full">Kargo teslim etti</button>
              </form>
              <form action={perakendeIade} className="flex gap-2">
                <input type="hidden" name="id" value={s.id} />
                <input name="not" className="girdi" placeholder="İade nedeni" required maxLength={300} />
                <button className="btn btn-tehlike whitespace-nowrap">İade geldi</button>
              </form>
            </>
          ) : (
            <form action={perakendeIptal} className="flex gap-2">
              <input type="hidden" name="id" value={s.id} />
              <input name="not" className="girdi" placeholder="İptal nedeni" required maxLength={300} />
              <button className="btn btn-tehlike">İptal</button>
            </form>
          )}
        </div>
      )}
    </li>
  );

  return (
    <>
      <Baslik baslik="Perakende siparişler" alt="Mağazadan gelen kapıda ödemeli siparişler. 1) Müşteriyi arayıp teyit edin, teslimat ücretini söyleyin (stok değişmez). 2) Kargoya verince stok düşer, para kargodan alacak olarak bekler. 3) Kargo ödeme yapınca aşağıdan 'Kargo ödedi' ile kasaya girin." />
      <Bildirim ara={ara} />
      {hata && <div role="alert" className="bildirim bildirim-hata">Siparişler yüklenemedi: {hata}</div>}
      <Kart baslik={`Açık siparişler (${acikList.length})`}>
        {acikList.length === 0 ? <Bos>Açık perakende sipariş yok.</Bos> : <ul className="flex flex-col divide-y divide-[var(--cizgi)]">{acikList.map((s) => <Satir key={s.id} s={s} />)}</ul>}
      </Kart>
      <Kart baslik="Kargodan alacak (kapıda ödeme)">
        <p className="alt-metin mb-3">Kargoya verilen siparişin parası kargo firmasında birikir. Kargo ödediğinde yatan tutarı ve kestiği ücreti yazın: alacak kapanır, kasaya yatan tutar girer, kesinti gider olarak yazılır.</p>
        {kargolar.length === 0 ? <Bos>Henüz kargo firması yok. Aşağıdan ekleyin.</Bos> : (
          <ul className="flex flex-col divide-y divide-[var(--cizgi)]">
            {kargolar.map((k) => (
              <li key={k.id} className="flex flex-col gap-2 py-3 md:flex-row md:items-end md:justify-between">
                <div>
                  <div className="font-semibold">{k.ad}</div>
                  <div className="text-sm">Bekleyen alacak: <strong>{eur(alacak.get(k.id) ?? 0)}</strong>
                    <span className="alt-metin"> · kargoda {acikList.filter((s) => s.durum === "kargoda" && s.kargo_id === k.id).length} sipariş</span></div>
                </div>
                {yonetici && (
                  <form action={kargoOdemesi} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="kargo" value={k.id} />
                    <label className="alan w-24"><span>Yatan €</span><input name="yatan" className="girdi" inputMode="decimal" required /></label>
                    <label className="alan w-24"><span>Kesinti €</span><input name="kesinti" className="girdi" inputMode="decimal" placeholder="0" /></label>
                    <label className="alan w-36"><span>Tarih</span><input name="tarih" type="date" className="girdi" /></label>
                    <button className="btn">Kargo ödedi</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {yonetici && (
          <form action={kargoFirmasiEkle} className="mt-3 flex flex-wrap items-end gap-2">
            <label className="alan"><span>Yeni kargo firması</span><input name="ad" className="girdi" required minLength={2} maxLength={100} /></label>
            <button className="btn btn-ikincil">Ekle</button>
          </form>
        )}
      </Kart>
      <Kart baslik="Son kapanan siparişler">
        {eskiler.length === 0 ? <Bos>Henüz yok.</Bos> : <ul className="flex flex-col divide-y divide-[var(--cizgi)]">{eskiler.map((s) => <Satir key={s.id} s={s} />)}</ul>}
      </Kart>
    </>
  );
}
