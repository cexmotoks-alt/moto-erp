import Link from "next/link";
import { Baslik, Bildirim } from "@/components/ui";
import { profilAl } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { AracListe, type AracFiyatlar, type AracMusteri, type AracUrun } from "./arac-liste";
import { aracHareket, aracKonsinye, aracSatis } from "./actions";

export default async function Arac({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string; sekme?: string }> }) {
  const ara = await searchParams;
  const p = (await profilAl())!;
  const db = await supabase();
  const [{ data }, { data: mus }, { data: fy }] = await Promise.all([
    db.from("arac_stogu").select("urun_id, kod, ad_tr, aktif, depo, arac, depoda_kalan").or("depo.gt.0,arac.gt.0").order("ad_tr"),
    db.from("musteriler").select("id, ad, tip").eq("aktif", true).order("tip").order("ad"),
    db.rpc("arac_fiyatlari"),
  ]);
  const urunler = (data ?? []) as AracUrun[];
  const musteriler = (mus ?? []) as AracMusteri[];
  const fiyatlar: AracFiyatlar = {};
  for (const f of (fy ?? []) as { musteri_id: string | null; urun_id: string; fiyat_eur: number | null }[]) {
    fiyatlar[`${f.musteri_id ?? ""}|${f.urun_id}`] = f.fiyat_eur === null ? null : Number(f.fiyat_eur);
  }
  const aracta = urunler.reduce((a, u) => a + u.arac, 0);
  return (
    <>
      <Baslik baslik="Araç stoğu" alt={`Araçta toplam ${aracta} adet. Yüklemek depo stoğunu değiştirmez; araçtan satış ve bayiye verme hem depodan hem araçtan düşer.`}>
        <Link className="btn btn-ikincil btn-kucuk" href="/yonetim/stok">Stok</Link>
      </Baslik>
      <Bildirim ara={ara} />
      <AracListe key={ara.ok ?? ""} urunler={urunler} musteriler={musteriler} fiyatlar={fiyatlar} aksiyonlar={{ hareket: aracHareket, satis: aracSatis, konsinye: aracKonsinye }} yazabilir={p.rol === "yonetici"} ilkSekme={ara.sekme === "arac" ? "arac" : "yukle"} />
    </>
  );
}
