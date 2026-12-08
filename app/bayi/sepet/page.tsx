import { BayiSepetListesi } from "@/components/bayi-sepet";
import { Bildirim } from "@/components/ui";
import { rolSart } from "@/lib/oturum";
import { medyaUrl } from "@/lib/supabase/sunucu";
import { siparisVer } from "../actions";
import { dilAl } from "../dil";
import { katalogAl, urunAd } from "../katalog";

export default async function BayiSepet({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string }> }) {
  await rolSart("bayi");
  const ara = await searchParams;
  const { dil, t } = await dilAl();
  const { urunler } = await katalogAl();
  const sepetUrunleri = urunler.map((u) => ({ urun_id: u.urun_id, kod: u.kod, ad: urunAd(u, dil), fiyat_eur: Number(u.bayi_fiyat_eur), koli_adet: u.koli_adet, gorsel: medyaUrl(u.gorsel_yol), stokta: u.stok_durumu !== "yok" }));
  return (
    <>
      <h1 className="sayfa-baslik">{t.sepet}</h1>
      <Bildirim ara={ara} />
      <p className="alt-metin">{t.minKoli}</p>
      <BayiSepetListesi urunler={sepetUrunleri} t={t}>
        <form id="bayi-siparis-formu" action={siparisVer} className="kart flex flex-col gap-4">
          <label className="alan"><span>{t.not}</span><input name="notlar" className="girdi" maxLength={500} /></label>
          <button className="btn">{t.gonder}</button>
        </form>
      </BayiSepetListesi>
    </>
  );
}
