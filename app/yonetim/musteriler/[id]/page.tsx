import Link from "next/link";
import { notFound } from "next/navigation";
import { Alan, Bildirim, Baslik, Bos, Kart, Rozet } from "@/components/ui";
import { eur, yuzde } from "@/lib/bicim";
import { Kategori, kategoriAgaci } from "@/lib/kategori";
import { rolSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { kategoriKurallariKaydet, rotaGunuKaydet, urunIstisnasiKaydet } from "./actions";

const TUR: Record<string, string> = { pesin: "Nakit", veresiye: "Veresiye", konsinye: "Konsinye" };
const GUNLER = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"];
const SECENEK = [["pesin", "Nakit"], ["veresiye", "Veresiye"], ["konsinye", "Konsinye"]] as const;

export default async function BayiSayfasi({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; hata?: string }> }) {
  await rolSart("yonetici");
  const { id } = await params;
  const ara = await searchParams;
  const db = await supabase();
  const [m, kt, kk, uk, ur] = await Promise.all([
    db.from("musteriler").select("*").eq("id", id).maybeSingle(),
    db.from("kategoriler").select("*"),
    db.from("bayi_kategori_kurallari").select("kategori_id, tur").eq("musteri_id", id),
    db.from("bayi_urun_kurallari").select("urun_id, tur, urun:urunler(kod, ad_tr, bayi_odeme_turu)").eq("musteri_id", id),
    db.from("urunler").select("id, kod, ad_tr, bayi_odeme_turu").eq("aktif", true).order("kod"),
  ]);
  if (!m.data) notFound();
  const hatalar = [kt.error, kk.error, uk.error, ur.error].filter(Boolean).map((e) => e!.message);
  const bayi = m.data;
  const agac = kategoriAgaci((kt.data ?? []) as Kategori[]);
  const kural = new Map((kk.data ?? []).map((k) => [k.kategori_id as string, k.tur as string]));

  return (
    <>
      <Baslik baslik={bayi.ad} alt={`${bayi.kod} · ${bayi.sehir} · rota: ${bayi.rota_gunu ? GUNLER[bayi.rota_gunu - 1] : "—"} · indirim ${yuzde(bayi.indirim_orani)} · limit ${eur(bayi.konsinye_limit_eur)}`}>
        <Link className="btn btn-ikincil btn-kucuk" href="/yonetim/musteriler">← Bayiler</Link>
      </Baslik>
      <Bildirim ara={ara} />
      {hatalar.length > 0 && <div role="alert" className="bildirim bildirim-hata">Yüklenemedi (veritabanı güncellemesi uygulanmamış olabilir): {hatalar.join(" | ")}</div>}

      <Kart baslik="Rota günü">
        <form action={rotaGunuKaydet} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="musteri_id" value={id} />
          <Alan etiket="Bu bayiye mal götürdüğünüz / ziyaret ettiğiniz gün">
            <select name="rota_gunu" className="girdi w-48" defaultValue={bayi.rota_gunu ?? ""}>
              <option value="">Belirlenmedi</option>{GUNLER.map((g, i) => <option key={g} value={i + 1}>{g}</option>)}
            </select>
          </Alan>
          <button className="btn btn-ikincil">Kaydet</button>
        </form>
      </Kart>

      <Kart baslik="Bu bayi hangi kategoriyi nasıl alır?">
        <p className="alt-metin mb-3">Üst kategoriyi seçerseniz altındaki tüm kategoriler de aynı şekilde olur. Alt kategoriye ayrı bir şey seçerseniz o geçerli olur. “Genel” seçili kalırsa ürünün kendi genel ayarı geçerlidir.</p>
        {agac.length === 0 ? <Bos>Kategori yok. Önce Kategoriler sayfasından “Aksesuar”, “Yedek parça” gibi kategoriler ekleyin.</Bos> : (
          <form action={kategoriKurallariKaydet} className="flex flex-col gap-2">
            <input type="hidden" name="musteri_id" value={id} />
            {agac.map((k) => (
              <label key={k.id} className="flex flex-wrap items-center justify-between gap-2" style={{ paddingLeft: `${k.derinlik * 20}px` }}>
                <span className={k.derinlik === 0 ? "font-semibold" : "text-sm"}>{k.ad_tr}</span>
                <select name={`k_${k.id}`} className="girdi w-40" defaultValue={kural.get(k.id) ?? ""}>
                  <option value="">Genel</option>{SECENEK.map(([v, a]) => <option key={v} value={v}>{a}</option>)}
                </select>
              </label>
            ))}
            <div><button className="btn">Kategori kurallarını kaydet</button></div>
          </form>
        )}
      </Kart>

      <Kart baslik="Ürün istisnaları (kategoriden farklı olanlar)">
        {(uk.data ?? []).length === 0 ? <Bos>İstisna yok.</Bos> : (
          <table className="tablo mb-3"><thead><tr><th>Ürün</th><th>Bu bayiye</th><th>Genel</th></tr></thead>
            <tbody>{(uk.data ?? []).map((x) => {
              const u = x.urun as unknown as { kod: string; ad_tr: string; bayi_odeme_turu: string };
              return <tr key={x.urun_id}><td>{u.kod} · {u.ad_tr}</td><td><Rozet ton="uyari">{TUR[x.tur]}</Rozet></td><td className="alt-metin">{TUR[u.bayi_odeme_turu]}</td></tr>;
            })}</tbody></table>
        )}
        <form action={urunIstisnasiKaydet} className="grid gap-2 md:grid-cols-3">
          <input type="hidden" name="musteri_id" value={id} />
          <Alan etiket="Ürün"><select name="urun_id" className="girdi" required><option value="">— seçin —</option>{(ur.data ?? []).map((u) => <option key={u.id} value={u.id}>{u.kod} · {u.ad_tr}</option>)}</select></Alan>
          <Alan etiket="Bu bayiye"><select name="tur" className="girdi"><option value="pesin">Nakit</option><option value="veresiye">Veresiye</option><option value="konsinye">Konsinye</option><option value="">İstisnayı kaldır</option></select></Alan>
          <div className="flex items-end"><button className="btn btn-ikincil">Kaydet</button></div>
        </form>
      </Kart>
    </>
  );
}
