import { Acilir, Alan, Bildirim, Baslik, Bos, Kart, ParaSec, Rozet } from "@/components/ui";
import { para, tarih } from "@/lib/bicim";
import { rolSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { hatirlatmaTamam, notEkle, puanEkle, tedarikciEkle, teklifEkle } from "./actions";

export default async function Tedarikciler({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string }> }) {
  await rolSart("yonetici");
  const ara = await searchParams;
  const db = await supabase();
  const bugun = new Date().toISOString().slice(0, 10);
  const [{ data: ted }, { data: puan }, { data: notlar }, { data: teklif }, { data: urunler }] = await Promise.all([
    db.from("tedarikciler").select("*").order("kod"),
    db.from("tedarikci_puanlari").select("tedarikci_id, kalite, teslimat, fiyat, iletisim"),
    db.from("tedarikci_notlari").select("id, tedarikci_id, tarih, tur, metin, hatirlatma_tarihi, tamamlandi").order("tarih", { ascending: false }).limit(100),
    db.from("teklifler").select("id, kod, tarih, tedarikci_id, urun_tanimi, birim_fiyat, para, adet, moq, mense, durum, urun:urunler(kod, ad_tr)").order("tarih", { ascending: false }).limit(50),
    db.from("urunler").select("id, kod, ad_tr").order("kod"),
  ]);
  const ort = new Map<string, number>();
  for (const t of ted ?? []) {
    const p = (puan ?? []).filter((x) => x.tedarikci_id === t.id);
    if (p.length) ort.set(t.id, p.reduce((a, x) => a + (x.kalite + x.teslimat + x.fiyat + x.iletisim) / 4, 0) / p.length);
  }
  const tedAd = new Map((ted ?? []).map((t) => [t.id, `${t.kod} · ${t.ad}`]));
  const hatirlatmalar = (notlar ?? []).filter((n) => n.hatirlatma_tarihi && !n.tamamlandi);
  const tedSec = <select name="tedarikci_id" className="girdi" required><option value="">— tedarikçi —</option>{(ted ?? []).map((t) => <option key={t.id} value={t.id}>{t.kod} · {t.ad}</option>)}</select>;

  return (
    <>
      <Baslik baslik="Tedarikçi ilişkileri" alt="Gizli: ortaklar ve bayiler bu sayfayı göremez. Banka bilgisi yazılmaz." />
      <Bildirim ara={ara} />

      {hatirlatmalar.length > 0 && (
        <Kart baslik="Hatırlatmalar">
          <table className="tablo"><tbody>{hatirlatmalar.map((n) => (
            <tr key={n.id}><td>{tarih(n.hatirlatma_tarihi)} {n.hatirlatma_tarihi! <= bugun && <Rozet ton="hata">bugün/geçti</Rozet>}</td><td>{tedAd.get(n.tedarikci_id)}</td><td>{n.metin}</td>
              <td><form action={hatirlatmaTamam}><input type="hidden" name="id" value={n.id} /><button className="btn btn-ikincil btn-kucuk">Tamam</button></form></td></tr>
          ))}</tbody></table>
        </Kart>
      )}

      <Kart baslik={`Tedarikçiler (${ted?.length ?? 0})`}>
        {(ted ?? []).length === 0 ? <Bos>Henüz tedarikçi yok.</Bos> : (
          <div className="tablo-kap"><table className="tablo">
            <thead><tr><th>Kod</th><th>Firma</th><th>Yer</th><th>Ürün grupları</th><th>Ödeme / teslim</th><th className="sag">Puan</th></tr></thead>
            <tbody>{(ted ?? []).map((t) => (
              <tr key={t.id}><td className="font-mono text-xs">{t.kod}</td><td className="font-semibold">{t.ad}<div className="alt-metin">{t.iletisim}</div></td>
                <td>{t.sehir} {t.ulke}</td><td className="text-sm">{t.urun_gruplari}</td>
                <td className="text-sm">{t.odeme_sarti}{t.teslim_suresi_gun ? ` · ${t.teslim_suresi_gun} gün` : ""}</td>
                <td className="sag">{ort.has(t.id) ? `${ort.get(t.id)!.toFixed(1)} / 5` : "—"}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Kart>

      <Kart baslik="Teklifler">
        {(teklif ?? []).length === 0 ? <Bos>Teklif yok.</Bos> : (
          <div className="tablo-kap"><table className="tablo">
            <thead><tr><th>Teklif</th><th>Tarih</th><th>Tedarikçi</th><th>Ürün</th><th className="sag">Birim fiyat</th><th className="sag">Adet / MOQ</th><th>Menşe</th><th>Durum</th></tr></thead>
            <tbody>{(teklif ?? []).map((t) => (
              <tr key={t.id}><td className="font-mono text-xs">{t.kod}</td><td>{tarih(t.tarih)}</td><td>{tedAd.get(t.tedarikci_id)}</td>
                <td>{(t.urun as unknown as { ad_tr: string } | null)?.ad_tr ?? t.urun_tanimi}</td><td className="sag">{para(t.birim_fiyat, t.para)}</td>
                <td className="sag">{t.adet}{t.moq ? ` / ${t.moq}` : ""}</td><td>{t.mense}</td><td><Rozet>{t.durum}</Rozet></td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Kart>

      <div className="grid gap-4 lg:grid-cols-2">
        <Acilir baslik="+ Yeni tedarikçi">
          <form action={tedarikciEkle} className="grid grid-cols-2 gap-2">
            <Alan etiket="Firma adı" className="col-span-2"><input name="ad" className="girdi" required /></Alan>
            <Alan etiket="Ülke"><input name="ulke" className="girdi" defaultValue="TR" /></Alan>
            <Alan etiket="Şehir"><input name="sehir" className="girdi" /></Alan>
            <Alan etiket="İletişim (telefon/e-posta/web)" className="col-span-2"><input name="iletisim" className="girdi" /></Alan>
            <Alan etiket="Ürün grupları" className="col-span-2"><input name="urun_gruplari" className="girdi" placeholder="ör. GY6 yedek parça, balata" /></Alan>
            <Alan etiket="Ödeme şartı"><input name="odeme_sarti" className="girdi" placeholder="ör. %30 peşin" /></Alan>
            <Alan etiket="Teslim süresi (gün)"><input name="teslim_suresi_gun" className="girdi" inputMode="numeric" /></Alan>
            <Alan etiket="Not" className="col-span-2"><input name="notlar" className="girdi" /></Alan>
            <div className="col-span-2"><button className="btn">Kaydet</button></div>
          </form>
        </Acilir>
        <Acilir baslik="+ Teklif kaydet">
          <form action={teklifEkle} className="grid grid-cols-2 gap-2">
            <Alan etiket="Tedarikçi" className="col-span-2">{tedSec}</Alan>
            <Alan etiket="Ürün (varsa)"><select name="urun_id" className="girdi"><option value="">— yeni ürün —</option>{(urunler ?? []).map((u) => <option key={u.id} value={u.id}>{u.kod} · {u.ad_tr}</option>)}</select></Alan>
            <Alan etiket="Ürün tanımı"><input name="urun_tanimi" className="girdi" /></Alan>
            <Alan etiket="Birim fiyat"><input name="birim_fiyat" className="girdi" inputMode="decimal" required /></Alan>
            <Alan etiket="Para"><ParaSec varsayilan="TRY" /></Alan>
            <Alan etiket="Adet"><input name="adet" className="girdi" inputMode="numeric" required /></Alan>
            <Alan etiket="MOQ"><input name="moq" className="girdi" inputMode="numeric" /></Alan>
            <Alan etiket="Menşe"><select name="mense" className="girdi"><option value="TR">Türkiye</option><option value="CN">Çin</option><option value="DIGER">Diğer</option></select></Alan>
            <Alan etiket="Geçerlilik"><input type="date" name="gecerlilik" className="girdi" /></Alan>
            <Alan etiket="Not" className="col-span-2"><input name="notlar" className="girdi" /></Alan>
            <div className="col-span-2"><button className="btn">Kaydet</button></div>
          </form>
        </Acilir>
        <Acilir baslik="+ Görüşme notu / hatırlatma">
          <form action={notEkle} className="grid grid-cols-2 gap-2">
            <Alan etiket="Tedarikçi" className="col-span-2">{tedSec}</Alan>
            <Alan etiket="Tür"><select name="tur" className="girdi"><option value="gorusme">Görüşme</option><option value="mesaj">Mesaj</option><option value="not">Not</option><option value="sikayet">Şikâyet</option><option value="hatirlatma">Hatırlatma</option></select></Alan>
            <Alan etiket="Hatırlatma tarihi"><input type="date" name="hatirlatma_tarihi" className="girdi" /></Alan>
            <Alan etiket="Metin" className="col-span-2"><textarea name="metin" className="girdi" rows={2} required /></Alan>
            <div className="col-span-2"><button className="btn btn-ikincil">Kaydet</button></div>
          </form>
        </Acilir>
        <Acilir baslik="+ Tedarikçi puanla">
          <form action={puanEkle} className="grid grid-cols-2 gap-2">
            <Alan etiket="Tedarikçi" className="col-span-2">{tedSec}</Alan>
            {["kalite", "teslimat", "fiyat", "iletisim"].map((k) => (
              <Alan key={k} etiket={`${k[0].toUpperCase()}${k.slice(1)} (1–5)`}><select name={k} className="girdi" defaultValue="4">{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</select></Alan>
            ))}
            <Alan etiket="Not" className="col-span-2"><input name="notlar" className="girdi" /></Alan>
            <div className="col-span-2"><button className="btn btn-ikincil">Kaydet</button></div>
          </form>
        </Acilir>
      </div>
    </>
  );
}
