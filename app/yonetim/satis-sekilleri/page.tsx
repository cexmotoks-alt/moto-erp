import { Alan, Bildirim, Baslik, Bos, Kart, Acilir } from "@/components/ui";
import { Kategori, kategoriAgaci } from "@/lib/kategori";
import { rolSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { tabloKaydet, topluUygula } from "./actions";

type Ara = { ok?: string; hata?: string; q?: string; kategori?: string };
const SECENEK = [["pesin", "Nakit"], ["veresiye", "Veresiye"], ["konsinye", "Konsinye"]] as const;

export default async function SatisSekilleri({ searchParams }: { searchParams: Promise<Ara> }) {
  await rolSart("yonetici");
  const ara = await searchParams;
  const db = await supabase();
  const [u, b, k, kt] = await Promise.all([
    db.from("urunler").select("id, kod, ad_tr, kategori_id, bayi_odeme_turu").eq("aktif", true).order("kod"),
    db.from("musteriler").select("id, ad").eq("tip", "bayi").order("ad"),
    db.from("bayi_urun_kurallari").select("musteri_id, urun_id, tur"),
    db.from("kategoriler").select("*"),
  ]);
  const hatalar = [u.error, b.error, k.error, kt.error].filter(Boolean).map((e) => e!.message);
  const agac = kategoriAgaci((kt.data ?? []) as Kategori[]);
  const altlar = (id: string): string[] => [id, ...agac.filter((x) => x.ust_id === id).flatMap((x) => altlar(x.id))];
  const izinli = ara.kategori ? new Set(altlar(ara.kategori)) : null;
  const q = (ara.q ?? "").toLocaleLowerCase("tr");
  const liste = (u.data ?? []).filter((x) => (!q || `${x.kod} ${x.ad_tr}`.toLocaleLowerCase("tr").includes(q)) && (!izinli || (x.kategori_id && izinli.has(x.kategori_id))));
  const bayiler = b.data ?? [];
  const kural = new Map((k.data ?? []).map((x) => [`${x.musteri_id}_${x.urun_id}`, x.tur as string]));

  return (
    <>
      <Baslik baslik="Satış şekilleri" alt="Hangi mal nakit, veresiye ya da konsinye gider? “Genel” her bayi için geçerli ayardır. Bayi sütununda “Genel” seçili kalırsa o bayiye özel kural yoktur." />
      <Bildirim ara={ara} />
      {hatalar.length > 0 && <div role="alert" className="bildirim bildirim-hata">Yüklenemedi (veritabanı güncellemesi uygulanmamış olabilir): {hatalar.join(" | ")}</div>}

      <Acilir baslik="Toplu ata (ör. bir kategorinin tamamını bir bayiye konsinye yap)">
        <form action={topluUygula} className="grid gap-2 md:grid-cols-4">
          <Alan etiket="Kime"><select name="hedef" className="girdi" required><option value="">— seçin —</option><option value="genel">Genel ayar (tüm bayiler)</option>{bayiler.map((x) => <option key={x.id} value={x.id}>{x.ad}</option>)}</select></Alan>
          <Alan etiket="Hangi mallar"><select name="toplu_kategori" className="girdi"><option value="">Tüm satıştaki ürünler</option>{agac.map((x) => <option key={x.id} value={x.id}>{x.yol}</option>)}</select></Alan>
          <Alan etiket="Satış şekli"><select name="tur" className="girdi"><option value="" >Özel kuralı kaldır (sadece bayi seçiliyse)</option>{SECENEK.map(([v, a]) => <option key={v} value={v}>{a}</option>)}</select></Alan>
          <div className="flex items-end"><button className="btn">Uygula</button></div>
        </form>
      </Acilir>

      <Kart>
        <form className="mb-3 flex flex-wrap gap-2">
          <input name="q" defaultValue={ara.q} className="girdi max-w-xs" placeholder="Ara: kod veya ad" />
          <select name="kategori" defaultValue={ara.kategori} className="girdi max-w-xs"><option value="">Tüm kategoriler</option>{agac.map((x) => <option key={x.id} value={x.id}>{x.yol}</option>)}</select>
          <button className="btn btn-ikincil">Filtrele</button>
        </form>
        {liste.length === 0 ? <Bos>Satışta ürün yok.</Bos> : bayiler.length === 0 ? <Bos>Henüz bayi yok. Önce “Bayiler ve müşteriler” sayfasından bayi ekleyin.</Bos> : (
          <form action={tabloKaydet}>
            <input type="hidden" name="q" value={ara.q ?? ""} /><input type="hidden" name="kategori" value={ara.kategori ?? ""} />
            <div className="tablo-kap"><table className="tablo">
              <thead><tr><th>Ürün</th><th>Genel</th>{bayiler.map((x) => <th key={x.id}>{x.ad}</th>)}</tr></thead>
              <tbody>{liste.map((x) => (
                <tr key={x.id}>
                  <td className="whitespace-nowrap"><span className="font-mono text-xs">{x.kod}</span> <span className="font-semibold">{x.ad_tr}</span></td>
                  <td><select name={`g_${x.id}`} className="girdi w-28" defaultValue={x.bayi_odeme_turu}>{SECENEK.map(([v, a]) => <option key={v} value={v}>{a}</option>)}</select></td>
                  {bayiler.map((y) => (
                    <td key={y.id}><select name={`b_${y.id}_${x.id}`} className="girdi w-28" defaultValue={kural.get(`${y.id}_${x.id}`) ?? ""}>
                      <option value="">Genel</option>{SECENEK.map(([v, a]) => <option key={v} value={v}>{a}</option>)}</select></td>
                  ))}
                </tr>
              ))}</tbody>
            </table></div>
            <div className="sticky bottom-3 mt-3"><button className="btn">Değişiklikleri kaydet</button></div>
          </form>
        )}
      </Kart>
    </>
  );
}
