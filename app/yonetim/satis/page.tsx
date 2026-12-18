import { Acilir, Alan, Bildirim, Baslik, Bos, Kart, ParaSec, Rozet } from "@/components/ui";
import { KalemSatirlari } from "@/components/kalem-satirlari";
import { eur, para, tarih } from "@/lib/bicim";
import { profilAl } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { satisIptal, satisKaydet, satisOnayla } from "./actions";

const KANAL: Record<string, string> = { magaza: "Mağaza", bayi: "Bayi", pazar_yeri: "Pazar yeri", instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", whatsapp: "WhatsApp", web: "Web", arac: "Araç", diger: "Diğer" };
const TUR: Record<string, string> = { pesin: "Peşin", veresiye: "Veresiye", konsinye_satis: "Konsinye satış" };

export default async function Satis({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string }> }) {
  const ara = await searchParams;
  const p = (await profilAl())!;
  const yonetici = p.rol === "yonetici";
  const db = await supabase();
  const [{ data: satislar }, { data: stok }, { data: musteriler }] = await Promise.all([
    db.from("satislar").select("id, kod, tarih, kanal, tur, para, kur, durum, notlar, olusturan, musteri:musteriler(ad), kalemler:satis_kalemleri(adet, birim_fiyat, birim_maliyet_eur, urun:urunler(kod, ad_tr))").order("olusturma", { ascending: false }).limit(80),
    db.from("stok_durumu").select("urun_id, kod, ad_tr, depo, liste_fiyat_eur, aktif").eq("aktif", true).order("kod"),
    db.from("musteriler").select("id, kod, ad, tip").eq("aktif", true).order("ad"),
  ]);
  const urunler = (stok ?? []).map((s) => ({ id: s.urun_id, kod: s.kod, ad_tr: s.ad_tr, depo: s.depo, liste_fiyat_eur: s.liste_fiyat_eur }));
  const taslaklar = (satislar ?? []).filter((s) => s.durum === "taslak");

  return (
    <>
      <Baslik baslik="Satış" alt="Onaylanan satış stoğu düşürür, peşin satış kasaya girer, kâr ortalama maliyetle hesaplanır." />
      <Bildirim ara={ara} />

      {yonetici && (
        <Acilir baslik="+ Satış gir" acik>
          <form action={satisKaydet} className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
              <Alan etiket="Tür"><select name="tur" className="girdi"><option value="pesin">Peşin</option><option value="veresiye">Veresiye</option><option value="konsinye_satis">Bayinin konsinyeden satışı</option></select></Alan>
              <Alan etiket="Kanal"><select name="kanal" className="girdi">{Object.entries(KANAL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Alan>
              <Alan etiket="Müşteri / bayi"><select name="musteri_id" className="girdi"><option value="">— perakende —</option>{(musteriler ?? []).map((m) => <option key={m.id} value={m.id}>{m.ad}{m.tip === "bayi" ? " (bayi)" : ""}</option>)}</select></Alan>
              <Alan etiket="Para"><ParaSec /></Alan>
              <Alan etiket="Tarih"><input type="date" name="tarih" className="girdi" defaultValue={new Date().toISOString().slice(0, 10)} /></Alan>
            </div>
            <KalemSatirlari urunler={urunler} fiyat fiyatEtiketi="Satış fiyatı" />
            <Alan etiket="Not"><input name="notlar" className="girdi" placeholder="ör. indirimli satış" /></Alan>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="limit_onay" /> Müşteri limiti aşılırsa yine de kaydet (yönetici onayı)</label>
            <div><button className="btn">Satışı kaydet</button></div>
          </form>
        </Acilir>
      )}

      {taslaklar.length > 0 && (
        <Kart baslik={`Onay bekleyen taslaklar (${taslaklar.length})`}>
          <p className="alt-metin mb-2">Ajanların hazırladığı satışlar onaylanana kadar stoğa ve kasaya dokunmaz.</p>
          <SatisTablosu liste={taslaklar} yonetici={yonetici} />
        </Kart>
      )}
      <Kart baslik="Son satışlar">
        {(satislar ?? []).length === 0 ? <Bos>Henüz satış yok.</Bos> : <SatisTablosu liste={(satislar ?? []).filter((s) => s.durum !== "taslak")} yonetici={yonetici} />}
      </Kart>
    </>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function SatisTablosu({ liste, yonetici }: { liste: any[]; yonetici: boolean }) {
  return (
    <div className="tablo-kap"><table className="tablo">
      <thead><tr><th>Satış</th><th>Tarih</th><th>Müşteri</th><th>Ürünler</th><th className="sag">Tutar</th><th className="sag">Kâr</th><th>Durum</th>{yonetici && <th></th>}</tr></thead>
      <tbody>{liste.map((s) => {
        const toplam = s.kalemler.reduce((a: number, k: any) => a + k.adet * Number(k.birim_fiyat), 0);
        const kar = s.durum === "onayli" ? s.kalemler.reduce((a: number, k: any) => a + k.adet * (Number(k.birim_fiyat) / Number(s.kur) - Number(k.birim_maliyet_eur ?? 0)), 0) : null;
        return (
          <tr key={s.id}>
            <td className="font-mono text-xs">{s.kod}<div className="alt-metin">{KANAL[s.kanal]} · {TUR[s.tur]}</div></td>
            <td>{tarih(s.tarih)}</td><td>{s.musteri?.ad ?? "Perakende"}</td>
            <td className="text-sm">{s.kalemler.map((k: any, i: number) => <div key={i}>{k.adet} × {k.urun?.ad_tr} · {para(k.birim_fiyat, s.para)}</div>)}{s.notlar && <div className="alt-metin">{s.notlar}</div>}</td>
            <td className="sag">{para(toplam, s.para)}</td><td className="sag">{kar === null ? "—" : eur(kar)}</td>
            <td><Rozet ton={s.durum === "onayli" ? "basari" : s.durum === "iptal" ? "hata" : "uyari"}>{s.durum}</Rozet>{s.olusturan && <div className="alt-metin">{s.olusturan}</div>}</td>
            {yonetici && (
              <td className="whitespace-nowrap">
                {s.durum === "taslak" && <form action={satisOnayla} className="inline"><input type="hidden" name="id" value={s.id} /><button className="btn btn-kucuk">Onayla</button></form>}{" "}
                {s.durum !== "iptal" && <form action={satisIptal} className="inline"><input type="hidden" name="id" value={s.id} /><input type="hidden" name="neden" value="Ekrandan iptal" /><button className="btn btn-tehlike btn-kucuk">İptal</button></form>}
              </td>
            )}
          </tr>
        );
      })}</tbody>
    </table></div>
  );
}
