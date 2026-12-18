import Link from "next/link";
import { Baslik, Bildirim } from "@/components/ui";
import { profilAl } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { AracListe, type AracUrun } from "./arac-liste";
import { aracHareket } from "./actions";

export default async function Arac({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string; sekme?: string }> }) {
  const ara = await searchParams;
  const p = (await profilAl())!;
  const db = await supabase();
  const { data } = await db.from("arac_stogu").select("urun_id, kod, ad_tr, aktif, depo, arac, depoda_kalan").or("depo.gt.0,arac.gt.0").order("ad_tr");
  const urunler = (data ?? []) as AracUrun[];
  const aracta = urunler.reduce((a, u) => a + u.arac, 0);
  return (
    <>
      <Baslik baslik="Araç stoğu" alt={`Araçta toplam ${aracta} adet. Araca yüklemek depo stoğunu değiştirmez; sadece ne kadarının araçta olduğunu gösterir.`}>
        <Link className="btn btn-ikincil btn-kucuk" href="/yonetim/stok">Stok</Link>
      </Baslik>
      <Bildirim ara={ara} />
      <AracListe key={ara.ok ?? ""} urunler={urunler} aksiyon={aracHareket} yazabilir={p.rol === "yonetici"} ilkSekme={ara.sekme === "arac" ? "arac" : "yukle"} />
    </>
  );
}
