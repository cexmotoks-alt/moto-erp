import { Alan, Bildirim, Bos, Istatistik, Kart, Rozet } from "@/components/ui";
import { eur, tarih } from "@/lib/bicim";
import { rpc } from "@/lib/aksiyon";
import { rolSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { cekmeceyeKoy, gunSonu } from "./actions";
import { KasaEkrani } from "./kasa-ekrani";
import { KASA_SOZLUK } from "./sozluk";

type Gunluk = { kod: string; saat: string; durum: string; olusturan: string; toplam_eur: number; kalemler: { ad: string; adet: number; birim_fiyat: number }[] }[];

export default async function Kasa({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string }> }) {
  const ara = await searchParams;
  const p = await rolSart("yonetici", "kasiyer");
  const yonetici = p.rol === "yonetici";
  const t = KASA_SOZLUK[p.dil === "sq" ? "sq" : "tr"];
  const gunluk = await rpc<Gunluk>("magaza_gunluk");
  const gunToplam = gunluk.filter((s) => s.durum === "onayli").reduce((a, s) => a + Number(s.toplam_eur), 0);

  // Kasa bakiyeleri ve gün sonu farkları SADECE yöneticiye (çalışan için veritabanı zaten boş döner)
  const db = await supabase();
  const [{ data: bakiyeler }, { data: gunSonlari }] = yonetici
    ? await Promise.all([
        db.from("kasa_bakiyeleri_ayrintili").select("kasa, para, bakiye").eq("para", "EUR"),
        db.from("gun_sonlari").select("*").order("olusturma", { ascending: false }).limit(10),
      ])
    : [{ data: [] }, { data: [] }];
  const bak = (k: string) => Number((bakiyeler ?? []).find((b) => b.kasa === k)?.bakiye ?? 0);

  return (
    <>
      <Bildirim ara={ara} />
      <KasaEkrani t={t} yonetici={yonetici} dil={p.dil === "sq" ? "sq" : "tr"} />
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

      <Kart baslik={t.gunSonu}>
        <p className="alt-metin mb-3 text-sm">{t.gunSonuAcik}</p>
        <form action={gunSonu} className="grid gap-2 md:grid-cols-4">
          <Alan etiket={t.sayilan}><input name="sayilan" className="girdi" inputMode="decimal" required autoComplete="off" /></Alan>
          <Alan etiket={t.birakilan}><input name="birakilan" className="girdi" inputMode="decimal" defaultValue="0" /></Alan>
          <Alan etiket={t.not}><input name="notlar" className="girdi" /></Alan>
          <div className="flex items-end"><button className="btn">{t.gunSonuYap}</button></div>
        </form>
      </Kart>

      {yonetici && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <Istatistik etiket="Günlük kasa (çekmecede olmalı)" deger={eur(bak("gunluk"))} />
            <Istatistik etiket="Toplam kasa (EUR)" deger={eur(bak("gunluk") + bak("merkez"))} alt="Sadece yönetici görür" />
            <Kart>
              <form action={cekmeceyeKoy} className="flex flex-col gap-2">
                <Alan etiket="Çekmeceye bozuk para koy (€)"><input name="tutar" className="girdi" inputMode="decimal" required /></Alan>
                <input type="hidden" name="aciklama" value="Çekmeceye bozuk para" />
                <button className="btn btn-ikincil btn-kucuk">Toplam kasadan çekmeceye aktar</button>
              </form>
            </Kart>
          </div>
          <Kart baslik="Son gün sonları">
            {(gunSonlari ?? []).length === 0 ? <Bos>Henüz gün sonu yapılmadı.</Bos> : (
              <div className="tablo-kap"><table className="tablo">
                <thead><tr><th>Kod</th><th>Tarih</th><th>Yapan</th><th className="sag">Olması gereken</th><th className="sag">Sayılan</th><th className="sag">Fark</th><th className="sag">Aktarılan</th><th className="sag">Bırakılan</th></tr></thead>
                <tbody>{(gunSonlari ?? []).map((g) => (
                  <tr key={g.id}>
                    <td className="font-mono text-xs">{g.kod}</td><td>{tarih(g.tarih)}</td><td>{g.yapan || "—"}{g.notlar && <div className="alt-metin">{g.notlar}</div>}</td>
                    <td className="sag">{eur(g.beklenen_eur)}</td><td className="sag">{eur(g.sayilan_eur)}</td>
                    <td className="sag">{Number(g.fark_eur) === 0 ? <Rozet ton="basari">tamam</Rozet> : <Rozet ton="hata">{Number(g.fark_eur) > 0 ? "+" : ""}{eur(g.fark_eur)}</Rozet>}</td>
                    <td className="sag">{eur(g.aktarilan_eur)}</td><td className="sag">{eur(g.birakilan_eur)}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </Kart>
        </>
      )}
    </>
  );
}
