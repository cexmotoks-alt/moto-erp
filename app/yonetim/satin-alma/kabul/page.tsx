import { Alan, Baglanti, Bildirim, Baslik, Bos, Kart } from "@/components/ui";
import { eur, para } from "@/lib/bicim";
import { masrafPaylastir, Para } from "@/lib/is-kurallari/maliyet";
import { rolSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { malKabul } from "../actions";

type Ara = { ok?: string; hata?: string; siparis?: string; sevkiyat?: string; navlun?: string; gumruk?: string; banka?: string };

export default async function MalKabul({ searchParams }: { searchParams: Promise<Ara> }) {
  await rolSart("yonetici");
  const ara = await searchParams;
  const db = await supabase();
  let q = db.from("satin_alma_kalemleri")
    .select("id, adet, birim_fiyat, para, kur, onhesap_birim_eur, urun:urunler(kod, ad_tr), siparis:satin_alma_siparisleri!inner(id, kod, durum, sevkiyat_id)")
    .in("siparis.durum", ["BEKLIYOR", "YOLDA"]);
  q = ara.sevkiyat ? q.eq("siparis.sevkiyat_id", ara.sevkiyat) : q.eq("siparis.id", ara.siparis ?? "00000000-0000-0000-0000-000000000000");
  const { data: kalemler } = await q;
  const { data: svk } = ara.sevkiyat ? await db.from("sevkiyatlar").select("kod, aciklama").eq("id", ara.sevkiyat).maybeSingle() : { data: null };
  const liste = (kalemler ?? []) as unknown as { id: string; adet: number; birim_fiyat: number; para: Para; kur: number; onhesap_birim_eur: number | null; urun: { kod: string; ad_tr: string }; siparis: { kod: string } }[];
  const masraf = ["navlun", "gumruk", "banka"].reduce((a, k) => a + Number((ara[k as keyof Ara] ?? "0").replace(",", ".") || 0), 0);
  const onizleme = liste.length ? masrafPaylastir(liste.map((k) => ({ id: k.id, adet: k.adet, birimFiyat: Number(k.birim_fiyat), para: k.para, kur: Number(k.kur) })), masraf) : [];
  const onMap = new Map(onizleme.map((o) => [o.id, o]));

  return (
    <>
      <Baslik baslik={`Mal kabul ${svk ? `· ${svk.kod}` : ""}`} alt="Gelen adetleri ve gerçek masrafları girin. Masraflar mal değeri payına göre dağıtılır; KDV maliyete eklenmez.">
        <Baglanti href="/yonetim/satin-alma">← Satın alma</Baglanti>
      </Baslik>
      <Bildirim ara={ara} />
      {liste.length === 0 ? <Kart><Bos>Kabul edilecek açık kalem yok.</Bos></Kart> : (
        <form action={malKabul} className="flex flex-col gap-4">
          {ara.siparis && <input type="hidden" name="siparis_id" value={ara.siparis} />}
          {ara.sevkiyat && <input type="hidden" name="sevkiyat_id" value={ara.sevkiyat} />}
          <Kart baslik="Gerçekleşen masraflar (€)">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Alan etiket="Navlun / kargo"><input name="navlun_eur" className="girdi" inputMode="decimal" defaultValue={ara.navlun ?? ""} placeholder="0" /></Alan>
              <Alan etiket="Gümrük vergisi"><input name="gumruk_eur" className="girdi" inputMode="decimal" defaultValue={ara.gumruk ?? ""} placeholder="0" /></Alan>
              <Alan etiket="İthalat KDV (maliyete girmez)"><input name="kdv_eur" className="girdi" inputMode="decimal" placeholder="0" /></Alan>
              <Alan etiket="Banka masrafı"><input name="banka_eur" className="girdi" inputMode="decimal" defaultValue={ara.banka ?? ""} placeholder="0" /></Alan>
            </div>
            <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" name="masraflar_kasadan" defaultChecked /> Bu masraflar kasadan ödendi (kasaya gider yazılır)</label>
          </Kart>
          <Kart baslik="Gelen mallar">
            <div className="tablo-kap"><table className="tablo">
              <thead><tr><th>Sipariş</th><th>Ürün</th><th className="sag">Sipariş</th><th className="sag">Gelen</th><th className="sag">Fiyat</th><th className="sag">Ön-hesap/ad</th><th className="sag">Önizleme/ad*</th></tr></thead>
              <tbody>{liste.map((k) => (
                <tr key={k.id}>
                  <td className="font-mono text-xs">{k.siparis.kod}</td><td>{k.urun.kod} · {k.urun.ad_tr}</td><td className="sag">{k.adet}</td>
                  <td className="sag"><input name={`gelen_${k.id}`} className="girdi w-20 text-right" inputMode="numeric" defaultValue={k.adet} /></td>
                  <td className="sag">{para(k.birim_fiyat, k.para)}</td><td className="sag">{eur(k.onhesap_birim_eur)}</td>
                  <td className="sag">{eur(onMap.get(k.id)?.birimMaliyetEur)}</td>
                </tr>
              ))}</tbody>
            </table></div>
            <p className="alt-metin mt-2">* Önizleme tam teslim ve yukarıdaki adres satırındaki masraflarla hesaplanır; kesin değer kabulde veritabanında hesaplanır. Eksik teslimde birim maliyet yükselir.</p>
          </Kart>
          <div><button className="btn">Mal kabul et ve stoğa al</button></div>
        </form>
      )}
    </>
  );
}
