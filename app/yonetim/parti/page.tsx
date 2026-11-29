import Link from "next/link";
import { Alan, Bildirim, Baslik, Bos, Kart, Rozet } from "@/components/ui";
import { rolSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { partiAc } from "./actions";

type Ara = { ok?: string; hata?: string };

export default async function Partiler({ searchParams }: { searchParams: Promise<Ara> }) {
  await rolSart("yonetici");
  const ara = await searchParams;
  const db = await supabase();
  const [{ data: acik }, { data: ted }] = await Promise.all([
    db.from("sevkiyatlar").select("id, kod, aciklama, cikis_tarihi, siparis:satin_alma_siparisleri(kalemler:satin_alma_kalemleri(id))").eq("durum", "YOLDA").order("kod", { ascending: false }),
    db.from("tedarikciler").select("id, kod, ad").eq("aktif", true).order("ad"),
  ]);
  return (
    <>
      <Baslik baslik="Parti girişi" alt="Yeni gelen malı parti numarasıyla girin: ürünleri tek tek fotoğrafla ekleyin, en sonda nakliyeyi yazınca maliyet dağıtılır ve hepsi stoğa girer." />
      <Bildirim ara={ara} />
      <Kart baslik="Yeni parti aç">
        <form action={partiAc} className="grid gap-3 md:grid-cols-4">
          <Alan etiket="Tedarikçi"><select name="tedarikci_id" className="girdi" required><option value="">— seçin —</option>{(ted ?? []).map((t) => <option key={t.id} value={t.id}>{t.kod} · {t.ad}</option>)}</select></Alan>
          <Alan etiket="Menşe"><select name="mense" className="girdi"><option value="TR">Türkiye</option><option value="CN">Çin</option><option value="DIGER">Diğer</option></select></Alan>
          <Alan etiket="Not (isteğe bağlı)" className="md:col-span-2"><input name="aciklama" className="girdi" placeholder="ör. Kasım ikinci sevkiyat" /></Alan>
          <div><button className="btn">Partiyi aç</button></div>
        </form>
        {(ted ?? []).length === 0 && <p className="alt-metin mt-2">Önce Tedarikçiler sayfasından bir tedarikçi ekleyin.</p>}
      </Kart>
      <Kart baslik="Açık partiler (stoğa girmemiş)">
        {(acik ?? []).length === 0 ? <Bos>Açık parti yok.</Bos> : (
          <table className="tablo"><thead><tr><th>Parti</th><th>Not</th><th className="sag">Kalem</th><th></th></tr></thead>
            <tbody>{(acik ?? []).map((s) => {
              const n = ((s.siparis ?? []) as unknown as { kalemler: unknown[] }[]).reduce((a, x) => a + x.kalemler.length, 0);
              return <tr key={s.id}><td className="font-mono text-xs">{s.kod}</td><td>{s.aciklama}</td><td className="sag">{n}</td><td><Link className="btn btn-ikincil btn-kucuk" href={`/yonetim/parti/${s.id}`}>Aç</Link></td></tr>;
            })}</tbody></table>
        )}
      </Kart>
      <p className="alt-metin"><Rozet>Not</Rozet> Bu sayfada stok değişmez. Stok, parti kapatılıp nakliye girilince girer.</p>
    </>
  );
}
