import { notFound } from "next/navigation";
import Link from "next/link";
import { Alan, Baglanti, Bildirim, Baslik, Bos, Kart, ParaSec } from "@/components/ui";
import { FotoluForm } from "@/components/gorsel-yukle";
import { para } from "@/lib/bicim";
import { Para } from "@/lib/is-kurallari/maliyet";
import { kategoriAgaci, Kategori } from "@/lib/kategori";
import { rolSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { partidenKalemSil, partiyeUrunEkle } from "../actions";

type Ara = { ok?: string; hata?: string };

export default async function PartiDetay({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Ara> }) {
  await rolSart("yonetici");
  const { id } = await params;
  const ara = await searchParams;
  const db = await supabase();
  const { data: svk } = await db.from("sevkiyatlar").select("id, kod, aciklama, durum").eq("id", id).maybeSingle();
  if (!svk) notFound();
  const [{ data: kalemler }, { data: urunler }, { data: kat }] = await Promise.all([
    db.from("satin_alma_kalemleri").select("id, adet, birim_fiyat, para, urun:urunler(kod, ad_tr, ana_gorsel_id), siparis:satin_alma_siparisleri!inner(sevkiyat_id)").eq("siparis.sevkiyat_id", id),
    db.from("urunler").select("id, kod, ad_tr").order("kod"),
    db.from("kategoriler").select("*"),
  ]);
  const agac = kategoriAgaci((kat ?? []) as Kategori[]);
  const liste = (kalemler ?? []) as unknown as { id: string; adet: number; birim_fiyat: number; para: Para; urun: { kod: string; ad_tr: string } }[];
  const acik = svk.durum === "YOLDA";
  return (
    <>
      <Baslik baslik={`Parti ${svk.kod}`} alt={svk.aciklama || "Ürünleri tek tek ekleyin; en sonda nakliyeyi girip stoğa alın."}>
        <Baglanti href="/yonetim/parti">← Partiler</Baglanti>
      </Baslik>
      <Bildirim ara={ara} />
      <Kart baslik={`Partideki ürünler (${liste.length})`}>
        {liste.length === 0 ? <Bos>Henüz ürün eklenmedi.</Bos> : (
          <table className="tablo"><thead><tr><th>Ürün</th><th className="sag">Adet</th><th className="sag">Alış fiyatı</th><th></th></tr></thead>
            <tbody>{liste.map((k) => (
              <tr key={k.id}><td>{k.urun.kod} · {k.urun.ad_tr}</td><td className="sag">{k.adet}</td><td className="sag">{para(k.birim_fiyat, k.para)}</td>
                <td>{acik && <form action={partidenKalemSil}><input type="hidden" name="parti_id" value={id} /><input type="hidden" name="kalem_id" value={k.id} /><button className="btn btn-ikincil btn-kucuk">Çıkar</button></form>}</td></tr>
            ))}</tbody></table>
        )}
      </Kart>
      {acik && (
        <>
          <Kart baslik="Ürün ekle">
            <FotoluForm eylem={partiyeUrunEkle} className="grid gap-3 md:grid-cols-3" dugme="Partiye ekle">
              <input type="hidden" name="parti_id" value={id} />
              <Alan etiket="Mevcut ürün (yeni ise boş bırakın)" className="md:col-span-3"><select name="urun_id" className="girdi"><option value="">— YENİ ÜRÜN —</option>{(urunler ?? []).map((u) => <option key={u.id} value={u.id}>{u.kod} · {u.ad_tr}</option>)}</select></Alan>
              <Alan etiket="Yeni ürün adı (Türkçe)"><input name="ad_tr" className="girdi" /></Alan>
              <Alan etiket="Ad (Arnavutça)"><input name="ad_sq" className="girdi" /></Alan>
              <Alan etiket="Kategori"><select name="kategori_id" className="girdi"><option value="">— seçin —</option>{agac.map((k) => <option key={k.id} value={k.id}>{k.yol}</option>)}</select></Alan>
              <Alan etiket="Liste satış fiyatı (€) — yeni ürün"><input name="liste_fiyat_eur" className="girdi" inputMode="decimal" /></Alan>
              <Alan etiket="Uyarı sınırı (minimum stok)"><input name="min_stok" className="girdi" inputMode="numeric" defaultValue={5} /></Alan>
              <div />
              <Alan etiket="Adet"><input name="adet" className="girdi" inputMode="numeric" required /></Alan>
              <Alan etiket="Alış fiyatı (birim)"><input name="birim_fiyat" className="girdi" inputMode="decimal" required /></Alan>
              <Alan etiket="Para"><ParaSec varsayilan="TRY" /></Alan>
              <Alan etiket="Ürün fotoğrafı (yeni üründe zorunlu)" className="md:col-span-3"><input type="file" name="dosya" accept="image/*" className="girdi" /></Alan>
            </FotoluForm>
          </Kart>
          <Kart baslik="Partiyi kapat">
            <p className="alt-metin mb-3">Tüm ürünler eklendiyse nakliye/gümrük masrafını girin. Masraf, mal değeri payına göre ürünlere dağıtılır ve hepsi stoğa girer; fotoğrafı ve fiyatı olan ürünler satışa açılır.</p>
            {liste.length === 0 ? <Bos>Önce ürün ekleyin.</Bos> : <Link className="btn" href={`/yonetim/satin-alma/kabul?sevkiyat=${id}`}>Nakliyeyi gir ve stoğa al</Link>}
          </Kart>
        </>
      )}
    </>
  );
}
