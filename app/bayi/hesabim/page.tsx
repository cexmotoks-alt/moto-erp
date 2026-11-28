import { Istatistik, Kart } from "@/components/ui";
import { eur, para, tarih, yuzde } from "@/lib/bicim";
import { rolSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { dilAl } from "../dil";

type Bakiye = {
  musteri: { kod: string; ad: string; indirim_orani: number; limit_eur: number; vade_gun: number };
  kalan_borc_eur: number; konsinye_adet: number; konsinye_deger_eur: number; risk_eur: number; limit_kullanimi: number | null;
  konsinyedeki_mallar: { kod: string; ad_tr: string; ad_sq: string; adet: number; bayi_fiyat_eur: number }[];
  tahsilatlar: { tarih: string; tutar: number; para: string; aciklama: string }[];
  satislar: { kod: string; tarih: string; tur: string; tutar_eur: number }[];
};

export default async function Hesabim() {
  await rolSart("bayi");
  const { dil, t } = await dilAl();
  const db = await supabase();
  const { data } = await db.rpc("bayi_bakiyem");
  const b = data as Bakiye | null;
  if (!b) return <p className="alt-metin">{t.hicbiri}</p>;
  const kul = Number(b.limit_kullanimi ?? 0);
  return (
    <>
      <div><h1 className="sayfa-baslik">{t.hesabim}</h1><p className="alt-metin mt-1">{b.musteri.kod} · {b.musteri.ad} · {t.indirim} {yuzde(b.musteri.indirim_orani)}</p></div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Istatistik etiket={t.borc} deger={eur(b.kalan_borc_eur)} ton={b.kalan_borc_eur > 0 ? "uyari" : undefined} />
        <Istatistik etiket={t.konsinyeDeger} deger={eur(b.konsinye_deger_eur)} alt={`${b.konsinye_adet} ${t.adet.toLowerCase()}`} />
        <Istatistik etiket={t.risk} deger={eur(b.risk_eur)} />
        <Istatistik etiket={t.limitKullanim} deger={yuzde(kul)} alt={`${t.limit} ${eur(b.musteri.limit_eur)}`} ton={kul >= 0.9 ? "hata" : undefined} />
      </div>
      <Kart baslik={t.konsinyeMallar}>
        {b.konsinyedeki_mallar.length === 0 ? <p className="alt-metin">{t.hicbiri}</p> : (
          <table className="tablo"><tbody>{b.konsinyedeki_mallar.map((m) => (
            <tr key={m.kod}><td>{dil === "sq" ? m.ad_sq || m.ad_tr : m.ad_tr}</td><td className="sag">{m.adet}</td><td className="sag">{eur(m.bayi_fiyat_eur)}</td><td className="sag">{eur(m.adet * m.bayi_fiyat_eur)}</td></tr>
          ))}</tbody></table>
        )}
      </Kart>
      <div className="grid gap-4 lg:grid-cols-2">
        <Kart baslik={t.alimlar}>
          {b.satislar.length === 0 ? <p className="alt-metin">{t.hicbiri}</p> : (
            <table className="tablo"><tbody>{b.satislar.map((s) => <tr key={s.kod}><td>{s.kod}</td><td>{tarih(s.tarih)}</td><td className="sag">{eur(s.tutar_eur)}</td></tr>)}</tbody></table>
          )}
        </Kart>
        <Kart baslik={t.odemeler}>
          {b.tahsilatlar.length === 0 ? <p className="alt-metin">{t.hicbiri}</p> : (
            <table className="tablo"><tbody>{b.tahsilatlar.map((x, i) => <tr key={i}><td>{tarih(x.tarih)}</td><td>{x.aciklama}</td><td className="sag">{para(x.tutar, x.para)}</td></tr>)}</tbody></table>
          )}
        </Kart>
      </div>
    </>
  );
}
