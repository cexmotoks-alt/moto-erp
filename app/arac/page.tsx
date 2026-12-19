import Link from "next/link";
import { Baslik, Bildirim } from "@/components/ui";
import { eur } from "@/lib/bicim";
import { rolSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { AracListe, type AracFiyatlar, type AracMusteri, type AracUrun } from "./arac-liste";
import { AracBorclar, AracKasasi, YeniMusteri, type AracBorc, type AracKasaOzet, type AracKasaSatir } from "./kasa-borc";
import { aracHareket, aracKasaTeslim, aracKonsinye, aracMusteriEkle, aracSatis, aracTahsilat } from "./actions";

type Bolum = "stok" | "kasa" | "borc";

export default async function Arac({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string; sekme?: string; alt?: string }> }) {
  const ara = await searchParams;
  const p = await rolSart("yonetici", "ortak", "arac");
  const bolum: Bolum = ara.sekme === "kasa" ? "kasa" : ara.sekme === "borc" ? "borc" : "stok";
  const db = await supabase();
  // Ekran verisi sadece araç fonksiyonlarından gelir: araç elemanı maliyet ve ana kasayı göremez
  const [{ data: oz }, { data }, { data: mus }, { data: fy }, { data: df }, { data: br }] = await Promise.all([
    db.rpc("arac_kasa_ozet"),
    bolum === "stok" ? db.rpc("arac_stok_listesi") : Promise.resolve({ data: [] }),
    bolum === "stok" ? db.rpc("arac_musteri_listesi") : Promise.resolve({ data: [] }),
    bolum === "stok" ? db.rpc("arac_fiyatlari") : Promise.resolve({ data: [] }),
    bolum === "kasa" ? db.rpc("arac_kasa_defteri", { p_adet: 30 }) : Promise.resolve({ data: [] }),
    bolum === "borc" ? db.rpc("arac_musteri_borclari") : Promise.resolve({ data: [] }),
  ]);
  const ozet = ((oz ?? [])[0] ?? { bakiye_eur: 0, bugun_satis_eur: 0, bugun_tahsilat_eur: 0, son_teslim: null }) as AracKasaOzet;
  const urunler = (data ?? []) as AracUrun[];
  const fiyatlar: AracFiyatlar = {};
  for (const f of (fy ?? []) as { musteri_id: string | null; urun_id: string; fiyat_eur: number | null }[]) {
    fiyatlar[`${f.musteri_id ?? ""}|${f.urun_id}`] = f.fiyat_eur === null ? null : Number(f.fiyat_eur);
  }
  const sekme = (b: Bolum, ad: string, href: string) => (
    <Link href={href} role="tab" aria-selected={bolum === b} className={`btn py-3 ${bolum === b ? "" : "btn-ikincil"}`}>{ad}</Link>
  );
  return (
    <>
      <Baslik baslik="Araç" alt={`Araç kasasında ${eur(ozet.bakiye_eur)}. Araçtan peşin satış ve tahsilat araç kasasına girer; ana kasaya teslimle geçer.`} />
      <Bildirim ara={ara} />
      <nav className="grid grid-cols-3 gap-2" role="tablist" aria-label="Araç bölümleri">
        {sekme("stok", "Stok ve satış", "/arac")}
        {sekme("kasa", "Araç kasası", "/arac?sekme=kasa")}
        {sekme("borc", "Müşteriler", "/arac?sekme=borc")}
      </nav>
      {bolum === "stok" && (
        <AracListe key={ara.ok ?? ""} urunler={urunler} musteriler={(mus ?? []) as AracMusteri[]} fiyatlar={fiyatlar}
          aksiyonlar={{ hareket: aracHareket, satis: aracSatis, konsinye: aracKonsinye }}
          yazabilir={p.rol === "yonetici" || p.rol === "arac"} limitGecebilir={p.rol === "yonetici"}
          ilkSekme={ara.alt === "arac" ? "arac" : "yukle"} />
      )}
      {bolum === "kasa" && <AracKasasi ozet={ozet} defter={(df ?? []) as AracKasaSatir[]} teslim={p.rol === "yonetici" ? aracKasaTeslim : undefined} />}
      {bolum === "borc" && (p.rol === "yonetici" || p.rol === "arac") && <YeniMusteri ekle={aracMusteriEkle} />}
      {bolum === "borc" && <AracBorclar borclar={(br ?? []) as AracBorc[]} tahsilat={p.rol === "yonetici" || p.rol === "arac" ? aracTahsilat : undefined} />}
    </>
  );
}
