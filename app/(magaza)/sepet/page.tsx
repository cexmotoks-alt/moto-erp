import { SepetListesi } from "@/components/sepet";
import { Bildirim } from "@/components/ui";
import { mAd, magazaKatalog } from "@/lib/magaza";
import { MAGAZA_SOZLUK } from "@/lib/magaza-sozluk";
import { medyaUrl } from "@/lib/supabase/sunucu";
import { dilAl } from "../../bayi/dil";
import { perakendeSiparis } from "../actions";

export const dynamic = "force-dynamic";

export default async function Sepet({ searchParams }: { searchParams: Promise<{ hata?: string }> }) {
  const ara = await searchParams;
  const { dil } = await dilAl();
  const t = MAGAZA_SOZLUK[dil];
  const { urunler } = await magazaKatalog();
  const sepetUrunleri = urunler.map((u) => ({ urun_id: u.urun_id, ad: mAd(u, dil), fiyat_eur: Number(u.fiyat_eur), gorsel: medyaUrl(u.gorsel_yol), stokta: u.stok_durumu !== "yok" }));
  return (
    <>
      <h1 className="sayfa-baslik">{t.sepet}</h1>
      <Bildirim ara={ara} />
      <SepetListesi urunler={sepetUrunleri} t={t}>
        <form id="siparis-formu" action={perakendeSiparis} className="kart flex flex-col gap-4">
          <h2 className="font-semibold">{t.bilgiler}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="alan"><span>{t.adSoyad}</span><input className="girdi" name="ad" autoComplete="name" required minLength={2} maxLength={100} /></label>
            <label className="alan"><span>{t.telefon}</span><input className="girdi" name="telefon" type="tel" autoComplete="tel" inputMode="tel" required pattern="[0-9+ \(\)\-]{8,20}" placeholder="+383 44 ..." /></label>
            <label className="alan"><span>{t.sehir}</span><input className="girdi" name="sehir" autoComplete="address-level2" required minLength={2} maxLength={60} /></label>
            <label className="alan"><span>{t.adres}</span><input className="girdi" name="adres" autoComplete="street-address" required minLength={5} maxLength={300} /></label>
          </div>
          <label className="alan"><span>{t.not}</span><input className="girdi" name="notlar" maxLength={500} /></label>
          <input type="text" name="web_sitesi" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
          <div className="bildirim bildirim-ok"><strong>{t.kapida}.</strong> {t.kapidaAlt} {t.teslimat}</div>
          <button className="btn">{t.siparisVer}</button>
          <p className="alt-metin">{t.onayNotu}</p>
        </form>
      </SepetListesi>
    </>
  );
}
