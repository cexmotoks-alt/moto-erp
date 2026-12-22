import Link from "next/link";
import { Baslik, Bildirim } from "@/components/ui";
import { eur } from "@/lib/bicim";
import { rolSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { AracListe, type AracFiyatlar, type AracMusteri, type AracUrun } from "./arac-liste";
import { AracBorclar, AracKasasi, KonsinyeFiyatlari, YeniMusteri, type AracKonsFiyat, type AracBorc, type AracKasaOzet, type AracKasaSatir } from "./kasa-borc";
import { YolYardimBolumu, type YolYardim } from "./yol-yardim";
import { aracHareket, aracKasaTeslim, aracKonsinye, aracMusteriEkle, aracSatis, aracSayim, aracTahsilat, aracYolYardim, yolYardimIptal } from "./actions";

type Bolum = "stok" | "kasa" | "borc" | "kons" | "yol";

export default async function Arac({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string; sekme?: string; alt?: string; bayi?: string }> }) {
  const ara = await searchParams;
  const p = await rolSart("yonetici", "ortak", "arac");
  const bolum: Bolum = ara.sekme === "kasa" ? "kasa" : ara.sekme === "borc" ? "borc" : ara.sekme === "kons" ? "kons" : ara.sekme === "yol" ? "yol" : "stok";
  const bayi = bolum === "kons" && /^[0-9a-f-]{36}$/i.test(ara.bayi ?? "") ? ara.bayi! : "";
  const db = await supabase();
  // Ekran verisi sadece araç fonksiyonlarından gelir: araç elemanı maliyet ve ana kasayı göremez
  const [{ data: oz }, { data }, { data: mus }, { data: fy }, { data: df }, { data: br }, { data: kf }, { data: sayimAcik }, { data: yy }, { data: yyk }] = await Promise.all([
    db.rpc("arac_kasa_ozet"),
    bolum === "stok" ? db.rpc("arac_stok_listesi") : Promise.resolve({ data: [] }),
    bolum === "stok" || bolum === "kons" || bolum === "yol" ? db.rpc("arac_musteri_listesi") : Promise.resolve({ data: [] }),
    bolum === "stok" ? db.rpc("arac_fiyatlari") : Promise.resolve({ data: [] }),
    bolum === "kasa" ? db.rpc("arac_kasa_defteri", { p_adet: 30 }) : Promise.resolve({ data: [] }),
    bolum === "borc" ? db.rpc("arac_musteri_borclari") : Promise.resolve({ data: [] }),
    bayi ? db.rpc("arac_konsinye_fiyatlari", { p_musteri: bayi }) : Promise.resolve({ data: [] }),
    bolum === "stok" ? db.rpc("arac_sayim_acik_mi") : Promise.resolve({ data: false }),
    bolum === "yol" ? db.rpc("arac_yol_yardim_listesi", { p_adet: 30 }) : Promise.resolve({ data: [] }),
    bolum === "kasa" ? db.rpc("arac_kasa_defteri", { p_adet: 20, p_kaynak: "yol_yardimlari" }) : Promise.resolve({ data: [] }),
  ]);
  const ozet = ((oz ?? [])[0] ?? { bakiye_eur: 0, bugun_satis_eur: 0, bugun_tahsilat_eur: 0, son_teslim: null, bugun_yol_yardim_eur: 0, ay_yol_yardim_eur: 0, ay_yol_yardim_adet: 0 }) as AracKasaOzet;
  const urunler = (data ?? []) as AracUrun[];
  const fiyatlar: AracFiyatlar = {};
  for (const f of (fy ?? []) as { musteri_id: string | null; urun_id: string; fiyat_eur: number | null }[]) {
    fiyatlar[`${f.musteri_id ?? ""}|${f.urun_id}`] = f.fiyat_eur === null ? null : Number(f.fiyat_eur);
  }
  const sekme = (b: Bolum, ad: string, href: string) => (
    <Link href={href} role="tab" aria-selected={bolum === b} className={`btn px-1 py-3 text-sm ${bolum === b ? "" : "btn-ikincil"}`}>{ad}</Link>
  );
  return (
    <>
      <Baslik baslik="Araç" alt={`Araç kasasında ${eur(ozet.bakiye_eur)}. Araçtan peşin satış ve tahsilat araç kasasına girer; ana kasaya teslimle geçer.`} />
      <Bildirim ara={ara} />
      <nav className="grid grid-cols-5 gap-1" role="tablist" aria-label="Araç bölümleri">
        {sekme("stok", "Stok", "/arac")}
        {sekme("kasa", "Kasa", "/arac?sekme=kasa")}
        {sekme("borc", "Müşteriler", "/arac?sekme=borc")}
        {sekme("kons", "Konsinye", "/arac?sekme=kons")}
        {sekme("yol", "Yol yardım", "/arac?sekme=yol")}
      </nav>
      {bolum === "stok" && (
        <AracListe key={ara.ok ?? ""} urunler={urunler} musteriler={(mus ?? []) as AracMusteri[]} fiyatlar={fiyatlar}
          aksiyonlar={{ hareket: aracHareket, satis: aracSatis, konsinye: aracKonsinye }}
          yazabilir={p.rol === "yonetici" || p.rol === "arac"} limitGecebilir={p.rol === "yonetici"}
          ilkSekme={ara.alt === "arac" ? "arac" : ara.alt === "sayim" ? "sayim" : "yukle"}
          sayim={sayimAcik === true ? aracSayim : undefined} />
      )}
      {bolum === "kasa" && <AracKasasi ozet={ozet} defter={(df ?? []) as AracKasaSatir[]} yolYardim={(yyk ?? []) as AracKasaSatir[]} teslim={p.rol === "yonetici" ? aracKasaTeslim : undefined} />}
      {bolum === "borc" && (p.rol === "yonetici" || p.rol === "arac") && <YeniMusteri ekle={aracMusteriEkle} />}
      {bolum === "kons" && <KonsinyeFiyatlari bayiler={((mus ?? []) as AracMusteri[]).filter((m) => m.tip === "bayi")} bayi={bayi} satirlar={(kf ?? []) as AracKonsFiyat[]} />}
      {bolum === "yol" && (
        <YolYardimBolumu kayitlar={(yy ?? []) as YolYardim[]} musteriler={(mus ?? []) as AracMusteri[]}
          ekle={p.rol === "yonetici" || p.rol === "arac" ? aracYolYardim : undefined}
          iptal={p.rol === "yonetici" ? yolYardimIptal : undefined} limitGecebilir={p.rol === "yonetici"} />
      )}
      {bolum === "borc" && <AracBorclar borclar={(br ?? []) as AracBorc[]} tahsilat={p.rol === "yonetici" || p.rol === "arac" ? aracTahsilat : undefined} />}
    </>
  );
}
