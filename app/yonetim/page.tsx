import { Baglanti, Baslik, Bos, Istatistik, Kart, Rozet } from "@/components/ui";
import { ayAdi, eur, para, sayi, tarih, yuzde } from "@/lib/bicim";
import { profilAl } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";

export default async function Pano() {
  const p = (await profilAl())!;
  const db = await supabase();
  const buAy = new Date().toISOString().slice(0, 7) + "-01";
  const yediGunSonra = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const [ozet, stok, kasa, bakiye, odemeler, onay] = await Promise.all([
    db.from("aylik_ozet").select("*").order("ay", { ascending: false }).limit(6),
    db.from("stok_durumu").select("urun_id, kod, ad_tr, depo, konsinye, min_stok, kritik, gorsel_eksik, aktif, stok_maliyet_degeri_eur, stok_satis_degeri_eur"),
    db.from("kasa_bakiyeleri").select("*"),
    db.from("musteri_bakiyeleri").select("kalan_borc_eur, konsinye_deger_eur, limit_kullanimi, ad, musteri_id"),
    p.rol === "yonetici"
      ? db.from("odemeler").select("kod, alacakli, tutar, para, vade, kosul").eq("durum", "ACIK").or(`vade.lte.${yediGunSonra},kosul.not.is.null`).order("vade")
      : Promise.resolve({ data: [] as never[] }),
    p.rol === "yonetici" ? db.from("onay_kuyrugu").select("id", { count: "exact", head: true }).eq("durum", "beklemede") : Promise.resolve({ count: 0 }),
  ]);
  const aylar = ozet.data ?? [];
  const bu = aylar.find((a) => a.ay === buAy);
  const urunler = stok.data ?? [];
  const kritik = urunler.filter((u) => u.aktif && u.kritik);
  const gorselsiz = urunler.filter((u) => u.gorsel_eksik);
  const stokMaliyet = urunler.reduce((a, u) => a + Number(u.stok_maliyet_degeri_eur ?? 0), 0);
  const alacak = (bakiye.data ?? []).reduce((a, b) => a + Number(b.kalan_borc_eur ?? 0), 0);
  const limitYakin = (bakiye.data ?? []).filter((b) => Number(b.limit_kullanimi ?? 0) >= 0.9);

  return (
    <>
      <Baslik baslik="Pano" alt={`${ayAdi(buAy)} özeti`} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Istatistik etiket="Bu ay ciro" deger={eur(bu?.ciro_eur ?? 0)} alt={`${sayi(bu?.adet ?? 0)} adet satış`} />
        <Istatistik etiket="Bu ay net kâr" deger={eur(bu?.kar_eur ?? 0)} alt={`Marj ${yuzde(bu?.marj ?? 0)}`} ton="basari" />
        <Istatistik etiket="Stok (maliyet)" deger={eur(stokMaliyet)} alt={`${urunler.length} ürün`} />
        <Istatistik etiket="Açık alacak" deger={eur(alacak)} alt="veresiye + konsinye satış" ton={alacak > 0 ? "uyari" : undefined} />
      </div>

      {(kritik.length > 0 || gorselsiz.length > 0 || limitYakin.length > 0 || (onay.count ?? 0) > 0) && (
        <Kart baslik="Dikkat">
          <ul className="flex flex-col gap-2 text-sm">
            {(onay.count ?? 0) > 0 && <li><Rozet ton="uyari">{onay.count}</Rozet> iş onayınızı bekliyor — <Baglanti href="/yonetim/onay">Onay kuyruğu</Baglanti></li>}
            {kritik.length > 0 && <li><Rozet ton="hata">{kritik.length}</Rozet> üründe depo stoğu minimumun altında — <Baglanti href="/yonetim/stok?filtre=kritik">Kritik stok</Baglanti></li>}
            {gorselsiz.length > 0 && <li><Rozet ton="uyari">{gorselsiz.length}</Rozet> ürünün görseli yok (satışa/panele çıkamaz) — <Baglanti href="/yonetim/urunler?filtre=gorselsiz">Görsel ekle</Baglanti></li>}
            {limitYakin.map((b) => <li key={b.musteri_id}><Rozet ton="hata">limit</Rozet> {b.ad}: limitin {yuzde(b.limit_kullanimi)}'i kullanılıyor</li>)}
          </ul>
        </Kart>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Kart baslik="Kasa">
          {(kasa.data ?? []).length === 0 ? <Bos>Henüz kasa hareketi yok.</Bos> : (
            <table className="tablo"><tbody>
              {(kasa.data ?? []).map((k) => <tr key={k.para}><td>{k.para}</td><td className="sag font-semibold">{para(k.bakiye, k.para)}</td></tr>)}
            </tbody></table>
          )}
        </Kart>
        <Kart baslik="Son aylar">
          {aylar.length === 0 ? <Bos>Henüz onaylı satış yok.</Bos> : (
            <div className="tablo-kap"><table className="tablo">
              <thead><tr><th>Ay</th><th className="sag">Adet</th><th className="sag">Ciro</th><th className="sag">Kâr</th><th className="sag">Marj</th></tr></thead>
              <tbody>{aylar.map((a) => (
                <tr key={a.ay}><td>{ayAdi(a.ay)}</td><td className="sag">{sayi(a.adet)}</td><td className="sag">{eur(a.ciro_eur)}</td><td className="sag">{eur(a.kar_eur)}</td><td className="sag">{yuzde(a.marj)}</td></tr>
              ))}</tbody>
            </table></div>
          )}
        </Kart>
        {p.rol === "yonetici" && (
          <Kart baslik="Yaklaşan ödemeler (7 gün)" sag={<Baglanti href="/yonetim/finans">Finans</Baglanti>}>
            {(odemeler.data ?? []).length === 0 ? <Bos>Yaklaşan ödeme yok.</Bos> : (
              <table className="tablo"><tbody>
                {(odemeler.data ?? []).map((o) => (
                  <tr key={o.kod}><td>{o.kod}</td><td>{o.alacakli}</td><td>{o.vade ? tarih(o.vade) : <Rozet>{o.kosul}</Rozet>}</td><td className="sag">{para(o.tutar, o.para)}</td></tr>
                ))}
              </tbody></table>
            )}
          </Kart>
        )}
        <Kart baslik="Kritik stok" sag={<Baglanti href="/yonetim/stok">Tüm stok</Baglanti>}>
          {kritik.length === 0 ? <Bos>Kritik ürün yok.</Bos> : (
            <table className="tablo"><thead><tr><th>Ürün</th><th className="sag">Depo</th><th className="sag">Min.</th></tr></thead>
              <tbody>{kritik.slice(0, 10).map((u) => <tr key={u.urun_id}><td>{u.kod} · {u.ad_tr}</td><td className="sag">{u.depo}</td><td className="sag">{u.min_stok}</td></tr>)}</tbody>
            </table>
          )}
        </Kart>
      </div>
    </>
  );
}
