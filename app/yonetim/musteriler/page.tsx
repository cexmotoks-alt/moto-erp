import { Acilir, Alan, Bildirim, Baslik, Bos, Kart, ParaSec, Rozet } from "@/components/ui";
import { eur, yuzde } from "@/lib/bicim";
import { profilAl } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { musteriKaydet, tahsilatGir } from "./actions";

export default async function Musteriler({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string }> }) {
  const ara = await searchParams;
  const p = (await profilAl())!;
  const db = await supabase();
  const [{ data: musteriler }, { data: bakiye }] = await Promise.all([
    db.from("musteriler").select("*").order("tip").order("ad"),
    db.from("musteri_bakiyeleri").select("*"),
  ]);
  const b = new Map((bakiye ?? []).map((x) => [x.musteri_id, x]));
  const yonetici = p.rol === "yonetici";
  return (
    <>
      <Baslik baslik="Bayiler ve müşteriler" alt="Risk = kalan borç + bayideki konsinye malın bayi fiyatıyla değeri. Limit aşımı yönetici onayı ister." />
      <Bildirim ara={ara} />
      <Kart>
        {(musteriler ?? []).length === 0 ? <Bos>Henüz müşteri yok.</Bos> : (
          <div className="tablo-kap"><table className="tablo">
            <thead><tr><th>Kod</th><th>Ad</th><th>Tip</th><th className="sag">İndirim</th><th className="sag">Kalan borç</th><th className="sag">Konsinye</th><th className="sag">Risk / limit</th></tr></thead>
            <tbody>{(musteriler ?? []).map((m) => {
              const x = b.get(m.id);
              const kul = Number(x?.limit_kullanimi ?? 0);
              return (
                <tr key={m.id}>
                  <td className="font-mono text-xs">{m.kod}</td>
                  <td className="font-semibold">{m.ad}<div className="alt-metin">{m.sehir} {m.telefon}</div></td>
                  <td>{m.tip === "bayi" ? <Rozet ton="basari">Bayi</Rozet> : <Rozet>Perakende</Rozet>}</td>
                  <td className="sag">{yuzde(m.indirim_orani)}</td>
                  <td className="sag">{eur(x?.kalan_borc_eur)}</td>
                  <td className="sag">{x?.konsinye_adet ?? 0} ad · {eur(x?.konsinye_deger_eur)}</td>
                  <td className="sag">{eur(x?.risk_eur)} / {eur(m.konsinye_limit_eur)} {kul >= 0.9 && <Rozet ton="hata">{yuzde(kul)}</Rozet>}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </Kart>
      {yonetici && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Acilir baslik="+ Yeni bayi / müşteri">
            <form action={musteriKaydet} className="grid grid-cols-2 gap-2">
              <Alan etiket="Ad / firma" className="col-span-2"><input name="ad" className="girdi" required /></Alan>
              <Alan etiket="Tip"><select name="tip" className="girdi"><option value="bayi">Bayi</option><option value="perakende">Perakende</option></select></Alan>
              <Alan etiket="Telefon"><input name="telefon" className="girdi" /></Alan>
              <Alan etiket="Şehir"><input name="sehir" className="girdi" /></Alan>
              <Alan etiket="Ülke"><input name="ulke" className="girdi" defaultValue="XK" /></Alan>
              <Alan etiket="Bayi indirimi (%)"><input name="indirim" className="girdi" inputMode="decimal" defaultValue="0" /></Alan>
              <Alan etiket="Konsinye/veresiye limiti (€)"><input name="limit" className="girdi" inputMode="decimal" defaultValue="1000" /></Alan>
              <Alan etiket="Vade (gün)"><input name="vade_gun" className="girdi" inputMode="numeric" defaultValue="0" /></Alan>
              <Alan etiket="Not" className="col-span-2"><input name="notlar" className="girdi" /></Alan>
              <div className="col-span-2"><button className="btn">Kaydet</button></div>
            </form>
          </Acilir>
          <Acilir baslik="+ Tahsilat gir">
            <form action={tahsilatGir} className="grid grid-cols-2 gap-2">
              <Alan etiket="Müşteri / bayi" className="col-span-2"><select name="musteri_id" className="girdi" required><option value="">— seçin —</option>{(musteriler ?? []).map((m) => <option key={m.id} value={m.id}>{m.ad} (borç {eur(b.get(m.id)?.kalan_borc_eur)})</option>)}</select></Alan>
              <Alan etiket="Tutar"><input name="tutar" className="girdi" inputMode="decimal" required /></Alan>
              <Alan etiket="Para"><ParaSec /></Alan>
              <Alan etiket="Açıklama" className="col-span-2"><input name="aciklama" className="girdi" /></Alan>
              <div className="col-span-2"><button className="btn">Tahsilatı kaydet</button></div>
            </form>
          </Acilir>
        </div>
      )}
    </>
  );
}
