import { Baslik, Bildirim } from "@/components/ui";
import { rolSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { AracListe, type AracFiyatlar, type AracMusteri, type AracUrun } from "./arac-liste";
import { aracHareket, aracKonsinye, aracSatis } from "./actions";

export default async function Arac({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string; sekme?: string }> }) {
  const ara = await searchParams;
  const p = await rolSart("yonetici", "ortak", "arac");
  const db = await supabase();
  // Ekran verisi sadece araç fonksiyonlarından gelir: araç elemanı maliyet, kasa ve borç göremez
  const [{ data }, { data: mus }, { data: fy }] = await Promise.all([
    db.rpc("arac_stok_listesi"),
    db.rpc("arac_musteri_listesi"),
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
      <Baslik baslik="Araç stoğu" alt={`Araçta toplam ${aracta} adet. Yüklemek depo stoğunu değiştirmez; araçtan satış ve bayiye verme hem depodan hem araçtan düşer.`} />
      <Bildirim ara={ara} />
      <AracListe key={ara.ok ?? ""} urunler={urunler} musteriler={musteriler} fiyatlar={fiyatlar}
        aksiyonlar={{ hareket: aracHareket, satis: aracSatis, konsinye: aracKonsinye }}
        yazabilir={p.rol === "yonetici" || p.rol === "arac"} limitGecebilir={p.rol === "yonetici"}
        ilkSekme={ara.sekme === "arac" ? "arac" : "yukle"} />
    </>
  );
}
