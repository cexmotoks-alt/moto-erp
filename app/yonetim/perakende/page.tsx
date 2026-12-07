import { Baslik, Bildirim, Bos, Kart, Rozet } from "@/components/ui";
import { eur } from "@/lib/bicim";
import { rolSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { perakendeIptal, perakendeTeslim, perakendeTeyit } from "./actions";

type Kalem = { id: string; adet: number; birim_fiyat_eur: number; urun: { kod: string; ad_tr: string } };
type Siparis = { id: string; kod: string; tarih: string; ad: string; telefon: string; sehir: string; adres: string; notlar: string; dil: string;
  durum: "beklemede" | "onaylandi" | "teslim_edildi" | "iptal"; yonetici_notu: string; satis: { kod: string } | null; kalemler: Kalem[] };
const DURUM = { beklemede: ["Teyit bekliyor", "uyari"], onaylandi: ["Teyitli · teslim edilecek", "basari"], teslim_edildi: ["Teslim edildi", "basari"], iptal: ["İptal", "hata"] } as const;
const SECIM = "id, kod, tarih, ad, telefon, sehir, adres, notlar, dil, durum, yonetici_notu, satis:satislar(kod), kalemler:perakende_siparis_kalemleri(id, adet, birim_fiyat_eur, urun:urunler(kod, ad_tr))";
const zaman = (v: string) => new Date(v).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default async function Perakende({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string }> }) {
  const p = await rolSart("yonetici", "ortak");
  const ara = await searchParams;
  const db = await supabase();
  const [acik, gecmis] = await Promise.all([
    db.from("perakende_siparisleri").select(SECIM).in("durum", ["beklemede", "onaylandi"]).order("tarih"),
    db.from("perakende_siparisleri").select(SECIM).in("durum", ["teslim_edildi", "iptal"]).order("tarih", { ascending: false }).limit(30),
  ]);
  const hata = acik.error?.message ?? gecmis.error?.message;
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
        {s.satis && <div className="alt-metin">Satış: {s.satis.kod}</div>}
      </div>
      {yonetici && (s.durum === "beklemede" || s.durum === "onaylandi") && (
        <div className="flex flex-col gap-2 md:w-72">
          {s.durum === "beklemede" ? (
            <form action={perakendeTeyit} className="flex flex-col gap-2">
              <input type="hidden" name="id" value={s.id} />
              <input name="not" className="girdi" placeholder="Not (ör. teslimat 3 €, yarın)" maxLength={300} />
              <button className="btn">Telefonla teyit edildi</button>
            </form>
          ) : (
            <form action={perakendeTeslim}>
              <input type="hidden" name="id" value={s.id} />
              <button className="btn w-full">Teslim edildi, para alındı</button>
            </form>
          )}
          <form action={perakendeIptal} className="flex gap-2">
            <input type="hidden" name="id" value={s.id} />
            <input name="not" className="girdi" placeholder="İptal nedeni" required maxLength={300} />
            <button className="btn btn-tehlike">İptal</button>
          </form>
        </div>
      )}
    </li>
  );

  return (
    <>
      <Baslik baslik="Perakende siparişler" alt="Mağazadan (kapıda ödeme) gelen siparişler. 1) Müşteriyi arayıp teyit edin ve teslimat ücretini söyleyin. 2) Teslim edip parayı alınca 'Teslim edildi' deyin: peşin satış kaydedilir, stok düşer, kasaya girer. Teyitte stok değişmez." />
      <Bildirim ara={ara} />
      {hata && <div role="alert" className="bildirim bildirim-hata">Siparişler yüklenemedi: {hata}</div>}
      <Kart baslik={`Açık siparişler (${acikList.length})`}>
        {acikList.length === 0 ? <Bos>Açık perakende sipariş yok.</Bos> : <ul className="flex flex-col divide-y divide-[var(--cizgi)]">{acikList.map((s) => <Satir key={s.id} s={s} />)}</ul>}
      </Kart>
      <Kart baslik="Son kapanan siparişler">
        {eskiler.length === 0 ? <Bos>Henüz yok.</Bos> : <ul className="flex flex-col divide-y divide-[var(--cizgi)]">{eskiler.map((s) => <Satir key={s.id} s={s} />)}</ul>}
      </Kart>
    </>
  );
}
