import { Bos, Kart, Rozet } from "@/components/ui";
import { eur } from "@/lib/bicim";
import { rpc } from "@/lib/aksiyon";
import { rolSart } from "@/lib/oturum";
import { KasaEkrani } from "./kasa-ekrani";
import { KASA_SOZLUK } from "./sozluk";

type Gunluk = { kod: string; saat: string; durum: string; olusturan: string; toplam_eur: number; kalemler: { ad: string; adet: number; birim_fiyat: number }[] }[];

export default async function Kasa() {
  const p = await rolSart("yonetici", "kasiyer");
  const t = KASA_SOZLUK[p.dil === "sq" ? "sq" : "tr"];
  const gunluk = await rpc<Gunluk>("magaza_gunluk");
  const gunToplam = gunluk.filter((s) => s.durum === "onayli").reduce((a, s) => a + Number(s.toplam_eur), 0);
  return (
    <>
      <KasaEkrani t={t} yonetici={p.rol === "yonetici"} dil={p.dil === "sq" ? "sq" : "tr"} />
      <Kart baslik={t.bugun} sag={<span className="font-semibold">{t.gunToplam}: {eur(gunToplam)}</span>}>
        {gunluk.length === 0 ? <Bos>{t.hicSatis}</Bos> : (
          <div className="tablo-kap"><table className="tablo">
            <tbody>{gunluk.map((s) => (
              <tr key={s.kod}>
                <td className="font-mono text-xs">{s.saat}<div className="alt-metin">{s.kod}</div></td>
                <td className="text-sm">{s.kalemler.map((k, i) => <div key={i}>{k.adet} × {k.ad}</div>)}</td>
                <td className="alt-metin text-xs">{s.olusturan}</td>
                <td className="sag">{s.durum === "iptal" ? <Rozet ton="hata">{t.iptal}</Rozet> : eur(s.toplam_eur)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Kart>
    </>
  );
}
