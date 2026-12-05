import { Acilir, Alan, Bildirim, Baslik, Bos, Istatistik, Kart, ParaSec, Rozet } from "@/components/ui";
import { ayAdi, eur, para, sayi, tarih, yuzde } from "@/lib/bicim";
import { profilAl } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { dovizBozdur, karDagit, kasaHareketi, kurGir, odemeEkle, odemeYap } from "./actions";

const PARALAR = ["EUR", "TRY"]; // kasada her zaman görünsün (hareket olmasa da 0)
const KATEGORI: Record<string, string> = { dukkan_gider: "dükkan gideri", kar_dagitimi: "kâr dağıtımı", aktarim: "kasalar arası", satis: "satış", tahsilat: "tahsilat", alim: "alım", gider: "gider", sermaye: "sermaye", nakliye: "nakliye", gumruk: "gümrük", doviz: "döviz", duzeltme: "düzeltme", diger: "diğer" };
const KOSUL: Record<string, string> = { SONRAKI_ALIM: "sonraki alımda", SONRAKI_BOZDURMA: "sonraki bozdurmada", MAL_GELINCE: "mal gelince" };

export default async function Finans({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string; ay?: string }> }) {
  const ara = await searchParams;
  const p = (await profilAl())!;
  const yonetici = p.rol === "yonetici";
  const db = await supabase();
  const [{ data: kasa }, { data: hareket, error: hareketHata }, { data: kurlar }, { data: ozet }, { data: urunKar }, odemeler] = await Promise.all([
    db.from("kasa_bakiyeleri").select("*"),
    db.from("kasa_defteri").select("*").order("tarih", { ascending: false }).order("olusturma", { ascending: false }).limit(60),
    db.from("kurlar").select("*").order("tarih", { ascending: false }).limit(10),
    db.from("aylik_ozet").select("*").order("ay", { ascending: false }).limit(12),
    db.from("aylik_karlilik").select("*").order("kar_eur", { ascending: false }),
    yonetici ? db.from("odemeler").select("*").eq("durum", "ACIK").order("vade", { nullsFirst: false }) : Promise.resolve({ data: [] as never[] }),
  ]);
  const { data: ayrinti } = await db.from("kasa_bakiyeleri_ayrintili").select("kasa, para, bakiye").eq("kasa", "gunluk").eq("para", "EUR");
  const cekmece = Number(ayrinti?.[0]?.bakiye ?? 0);
  const ay = ara.ay ?? ozet?.[0]?.ay;
  const ayUrun = (urunKar ?? []).filter((u) => u.ay === ay);

  return (
    <>
      <Baslik baslik="Finans" alt="Para birimi bazında kasa, gerçek bozdurma kuru, aylık kârlılık ve vadeli ödemeler." />
      <Bildirim ara={ara} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {PARALAR.concat((kasa ?? []).map((k) => k.para).filter((x) => !PARALAR.includes(x))).map((pb) => {
          const b = Number((kasa ?? []).find((k) => k.para === pb)?.bakiye ?? 0);
          return <Istatistik key={pb} etiket={`Toplam kasa ${pb}`} deger={para(b, pb)} ton={b < 0 ? "hata" : undefined}
            alt={pb === "EUR" && cekmece !== 0 ? `${para(cekmece, "EUR")} dükkan çekmecesinde (gün sonunda aktarılır)` : undefined} />;
        })}
        <Istatistik etiket="Günlük kasa (dükkan çekmecesi)" deger={para(cekmece, "EUR")} alt="Toplam kasanın içindedir" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Kart baslik="Aylık özet">
          {(ozet ?? []).length === 0 ? <Bos>Onaylı satış yok.</Bos> : (
            <table className="tablo"><thead><tr><th>Ay</th><th className="sag">Ciro</th><th className="sag">Maliyet</th><th className="sag">Kâr</th><th className="sag">Marj</th></tr></thead>
              <tbody>{(ozet ?? []).map((o) => (
                <tr key={o.ay}><td><a href={`?ay=${o.ay}`} className={o.ay === ay ? "font-bold underline" : "underline"}>{ayAdi(o.ay)}</a></td>
                  <td className="sag">{eur(o.ciro_eur)}</td><td className="sag">{eur(o.maliyet_eur)}</td><td className="sag">{eur(o.kar_eur)}</td><td className="sag">{yuzde(o.marj)}</td></tr>
              ))}</tbody></table>
          )}
        </Kart>
        <Kart baslik={ay ? `Ürün kârlılığı · ${ayAdi(ay)}` : "Ürün kârlılığı"}>
          {ayUrun.length === 0 ? <Bos>Veri yok.</Bos> : (
            <div className="tablo-kap"><table className="tablo"><thead><tr><th>Ürün</th><th className="sag">Adet</th><th className="sag">Ciro</th><th className="sag">Kâr</th><th className="sag">Marj</th></tr></thead>
              <tbody>{ayUrun.map((u) => <tr key={u.urun_id}><td>{u.kod} · {u.ad_tr}</td><td className="sag">{u.adet}</td><td className="sag">{eur(u.ciro_eur)}</td><td className="sag">{eur(u.kar_eur)}</td><td className="sag">{yuzde(u.marj)}</td></tr>)}</tbody>
            </table></div>
          )}
        </Kart>
      </div>

      {yonetici && (
        <Kart baslik="Açık ödemeler">
          {(odemeler.data ?? []).length === 0 ? <Bos>Açık ödeme yok.</Bos> : (
            <table className="tablo"><thead><tr><th>Kod</th><th>Alacaklı</th><th>Vade / koşul</th><th className="sag">Tutar</th><th></th></tr></thead>
              <tbody>{(odemeler.data ?? []).map((o) => {
                const gecti = o.vade && o.vade < new Date().toISOString().slice(0, 10);
                return (
                  <tr key={o.id}><td className="font-mono text-xs">{o.kod}</td><td>{o.alacakli}<div className="alt-metin">{o.aciklama}</div></td>
                    <td>{o.vade ? <>{tarih(o.vade)} {gecti && <Rozet ton="hata">vadesi geçti</Rozet>}</> : <Rozet ton="uyari">{KOSUL[o.kosul]}</Rozet>}</td>
                    <td className="sag">{para(o.tutar, o.para)}</td>
                    <td><form action={odemeYap}><input type="hidden" name="id" value={o.id} /><button className="btn btn-kucuk">Ödendi</button></form></td></tr>
                );
              })}</tbody></table>
          )}
        </Kart>
      )}

      {yonetici && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Acilir baslik="Döviz bozdurdum">
            <form action={dovizBozdur} className="flex flex-col gap-2">
              <Alan etiket="Bozdurulan €"><input name="eur" className="girdi" inputMode="decimal" required /></Alan>
              <Alan etiket="Alınan para birimi"><select name="para" className="girdi"><option>TRY</option><option>USD</option><option>CNY</option></select></Alan>
              <Alan etiket="Alınan tutar"><input name="alinan" className="girdi" inputMode="decimal" required /></Alan>
              <Alan etiket="Not"><input name="aciklama" className="girdi" /></Alan>
              <button className="btn">Kaydet (kur güncellenir)</button>
            </form>
          </Acilir>
          <Acilir baslik="Kasa hareketi (gider, sermaye…)">
            <form action={kasaHareketi} className="flex flex-col gap-2">
              <Alan etiket="Yön"><select name="yon" className="girdi"><option value="cikis">Çıkış (gider)</option><option value="giris">Giriş</option></select></Alan>
              <Alan etiket="Kategori"><select name="kategori" className="girdi"><option value="gider">Gider</option><option value="dukkan_gider">Dükkan gideri (kira, elektrik, maaş…)</option><option value="sermaye">Sermaye</option><option value="nakliye">Nakliye</option><option value="gumruk">Gümrük</option><option value="duzeltme">Düzeltme</option><option value="diger">Diğer</option></select></Alan>
              <div className="grid grid-cols-2 gap-2"><Alan etiket="Tutar"><input name="tutar" className="girdi" inputMode="decimal" required /></Alan><Alan etiket="Para"><ParaSec /></Alan></div>
              <Alan etiket="Açıklama (zorunlu)"><input name="aciklama" className="girdi" required /></Alan>
              <button className="btn btn-ikincil">Kaydet</button>
            </form>
          </Acilir>
          <Acilir baslik="Kâr dağıtımı (toplam kasadan)">
            <form action={karDagit} className="flex flex-col gap-2">
              <Alan etiket="Kime (ortak adı)"><input name="kime" className="girdi" required /></Alan>
              <div className="grid grid-cols-2 gap-2"><Alan etiket="Tutar"><input name="tutar" className="girdi" inputMode="decimal" required /></Alan><Alan etiket="Para"><ParaSec /></Alan></div>
              <Alan etiket="Dönem / not"><input name="not" className="girdi" placeholder="ör. Kasım 2026 kârı" /></Alan>
              <button className="btn btn-ikincil">Kâr dağıtımını kaydet</button>
              <p className="alt-metin text-xs">Tutarı siz belirlersiniz. Toplam kasada yoksa kaydedilmez. Kâr raporunu değiştirmez; sadece kasadan düşer.</p>
            </form>
          </Acilir>
          <Acilir baslik="Vadeli / koşullu ödeme ekle">
            <form action={odemeEkle} className="flex flex-col gap-2">
              <Alan etiket="Alacaklı"><input name="alacakli" className="girdi" required /></Alan>
              <div className="grid grid-cols-2 gap-2"><Alan etiket="Tutar"><input name="tutar" className="girdi" inputMode="decimal" required /></Alan><Alan etiket="Para"><ParaSec /></Alan></div>
              <Alan etiket="Vade"><input type="date" name="vade" className="girdi" /></Alan>
              <Alan etiket="ya da koşul"><select name="kosul" className="girdi"><option value="">—</option>{Object.entries(KOSUL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Alan>
              <Alan etiket="Açıklama"><input name="aciklama" className="girdi" /></Alan>
              <button className="btn btn-ikincil">Ekle</button>
            </form>
          </Acilir>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Kart baslik="Kasa defteri (son 60 hareket)">
          {hareketHata ? <div role="alert" className="bildirim bildirim-hata">Kasa defteri yüklenemedi (veritabanı güncellemesi uygulanmamış olabilir): {hareketHata.message}</div> : (hareket ?? []).length === 0 ? <Bos>Hareket yok.</Bos> : (
            <div className="tablo-kap"><table className="tablo"><thead><tr><th>Tarih</th><th>Açıklama</th><th className="sag">Giriş</th><th className="sag">Çıkış</th><th className="sag">Bakiye</th><th>Para birimi</th></tr></thead>
              <tbody>{(hareket ?? []).map((h) => (
                <tr key={h.id}><td>{tarih(h.tarih)}</td><td className="text-sm">{h.aciklama}<div className="alt-metin"><Rozet>{KATEGORI[h.kategori] ?? h.kategori}</Rozet>{h.kasa === "gunluk" && <> <Rozet ton="uyari">çekmece</Rozet></>}</div></td>
                  <td className="sag" style={{ color: "var(--basari)" }}>{h.giris !== null ? sayi(h.giris) : ""}</td>
                  <td className="sag" style={{ color: "var(--hata)" }}>{h.cikis !== null ? sayi(h.cikis) : ""}</td>
                  <td className="sag font-semibold" style={Number(h.bakiye) < 0 ? { color: "var(--hata)" } : undefined}>{sayi(h.bakiye)}</td>
                  <td>{h.para}</td></tr>
              ))}</tbody></table></div>
          )}
        </Kart>
        <Kart baslik="Kurlar (1 € = …)">
          {(kurlar ?? []).length === 0 ? <Bos>Kur girilmemiş. TL/USD işlemleri için önce kur gerekir.</Bos> : (
            <table className="tablo"><tbody>{(kurlar ?? []).map((k) => <tr key={k.id}><td>{tarih(k.tarih)}</td><td>{k.para}</td><td className="sag">{Number(k.eur_karsiligi).toLocaleString("tr-TR", { maximumFractionDigits: 4 })}</td><td><Rozet>{k.kaynak}</Rozet></td></tr>)}</tbody></table>
          )}
          {yonetici && (
            <form action={kurGir} className="mt-3 grid grid-cols-3 gap-2">
              <select name="para" className="girdi"><option>TRY</option><option>USD</option><option>CNY</option></select>
              <input name="kur" className="girdi" inputMode="decimal" placeholder="1 € =" required />
              <button className="btn btn-ikincil">Kur gir</button>
            </form>
          )}
        </Kart>
      </div>
    </>
  );
}
