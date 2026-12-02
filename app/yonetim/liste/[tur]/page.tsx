import Link from "next/link";
import { notFound } from "next/navigation";
import { eur } from "@/lib/bicim";
import { rolSart } from "@/lib/oturum";
import { medyaUrl, supabase } from "@/lib/supabase/sunucu";
import { YazdirDugmesi } from "@/components/yazdir";

/**
 * Yazdırılabilir listeler (tarayıcıdan "PDF olarak kaydet").
 *   /yonetim/liste/perakende — müşteriye perakende fiyat listesi
 *   /yonetim/liste/toptan    — bayiye toptan katalog: ürün kodu, fotoğraf, koli içi adet, toptan fiyat
 * Maliyet ve tedarikçi bilgisi bu sayfalara hiç çekilmez.
 * Sadece fiyatı girilmiş ve depoda stoğu olan ürünler listelenir (?tumu=1 ile stoksuzlar da).
 */
type Urun = {
  id: string; kod: string; katalog_kodu: string; ad_tr: string; ad_sq: string; liste_fiyat_eur: number | null;
  toptan_fiyat_eur: number | null; koli_adet: number | null; kategori_id: string | null;
  medya: { yol: string } | null; kategori: { ad_tr: string; ad_sq: string; sira: number | null } | null;
};

export default async function Liste({ params, searchParams }: { params: Promise<{ tur: string }>; searchParams: Promise<{ tumu?: string }> }) {
  await rolSart("yonetici", "ortak");
  const [{ tur }, ara] = await Promise.all([params, searchParams]);
  if (tur !== "perakende" && tur !== "toptan") notFound();
  const toptan = tur === "toptan";
  const db = await supabase();
  const [{ data: urunler }, { data: stok }, { data: ayar }] = await Promise.all([
    db.from("urunler").select("id, kod, katalog_kodu, ad_tr, ad_sq, liste_fiyat_eur, toptan_fiyat_eur, koli_adet, kategori_id, medya:medya!urunler_ana_gorsel_fk(yol), kategori:kategoriler(ad_tr, ad_sq, sira)"),
    db.from("stok_durumu").select("urun_id, depo"),
    db.from("ayarlar").select("deger").eq("anahtar", "sirket").maybeSingle(),
  ]);
  const depo = new Map((stok ?? []).map((s) => [s.urun_id, Number(s.depo)]));
  const sirket = ((ayar?.deger ?? {}) as { ad?: string; telefon?: string }) ;
  const liste = ((urunler ?? []) as unknown as Urun[])
    .filter((u) => (toptan ? u.toptan_fiyat_eur !== null : u.liste_fiyat_eur !== null))
    .filter((u) => ara.tumu === "1" || (depo.get(u.id) ?? 0) > 0)
    .sort((a, b) => (a.kategori?.sira ?? 999) - (b.kategori?.sira ?? 999) || (a.kategori?.ad_tr ?? "").localeCompare(b.kategori?.ad_tr ?? "", "tr") || a.kod.localeCompare(b.kod, "tr", { numeric: true }));
  const gruplar = new Map<string, Urun[]>();
  for (const u of liste) {
    const k = u.kategori ? `${u.kategori.ad_tr}${u.kategori.ad_sq ? " / " + u.kategori.ad_sq : ""}` : "Diğer / Të tjera";
    gruplar.set(k, [...(gruplar.get(k) ?? []), u]);
  }
  const bugun = new Date().toLocaleDateString("tr-TR");
  const baslik = toptan ? "Toptan Katalog · Katalog me shumicë" : "Fiyat Listesi · Lista e çmimeve";

  return (
    <div className="liste-sayfa flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <Link href="/yonetim/urunler" className="btn btn-ikincil btn-kucuk">← Ürünler</Link>
        <Link href={`/yonetim/liste/${toptan ? "perakende" : "toptan"}`} className="btn btn-ikincil btn-kucuk">{toptan ? "Perakende listeye geç" : "Toptan kataloğa geç"}</Link>
        <Link href={`/yonetim/liste/${tur}${ara.tumu === "1" ? "" : "?tumu=1"}`} className="btn btn-ikincil btn-kucuk">{ara.tumu === "1" ? "Sadece stoktakiler" : "Stoksuzları da göster"}</Link>
        <YazdirDugmesi />
        <span className="alt-metin text-xs">{liste.length} ürün · Yazdır penceresinde "PDF olarak kaydet" seçin.</span>
      </div>

      <header className="flex items-end justify-between border-b-2 border-[var(--vurgu)] pb-2">
        <div><div className="text-2xl font-bold">{sirket.ad || "CEX Moto"}</div><div className="text-lg">{baslik}</div></div>
        <div className="text-right text-sm">{bugun}{sirket.telefon ? <div>{sirket.telefon}</div> : null}</div>
      </header>

      {liste.length === 0 ? <p className="alt-metin">Listelenecek ürün yok. {toptan ? "Ürünlere toptan fiyat girin." : "Ürünlere perakende fiyat girin."}</p> : toptan ? (
        [...gruplar].map(([kat, us]) => (
          <section key={kat} className="break-inside-avoid-page">
            <h2 className="mb-2 rounded bg-[var(--yuzey-2)] px-2 py-1 font-bold">{kat}</h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 print:grid-cols-3">
              {us.map((u) => (
                <article key={u.id} className="flex break-inside-avoid flex-col gap-1 rounded-lg border border-[var(--cizgi)] p-2">
                  {u.medya?.yol ? <img src={medyaUrl(u.medya.yol)!} alt="" className="h-36 w-full rounded bg-white object-contain" /> : <div className="flex h-36 w-full items-center justify-center rounded bg-[var(--yuzey-2)] text-xs alt-metin">foto yok</div>}
                  <div className="font-mono text-base font-bold">{u.katalog_kodu}</div>
                  <div className="font-semibold leading-tight">{u.ad_tr}</div>
                  {u.ad_sq && <div className="alt-metin text-sm leading-tight">{u.ad_sq}</div>}
                  <div className="mt-auto text-sm">Koli içi / Copë në kuti: <b>{u.koli_adet ?? "—"}</b></div>
                  <div className="flex items-baseline justify-between text-sm">
                    <span>Toptan / Shumicë: <b className="text-base">{eur(u.toptan_fiyat_eur)}</b></span>
                    {u.liste_fiyat_eur !== null && <span className="alt-metin">Perakende: {eur(u.liste_fiyat_eur)}</span>}
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))
      ) : (
        <table className="tablo">
          <thead><tr><th>Kod</th><th>Ürün</th><th>Produkti</th><th className="sag">Fiyat / Çmimi</th></tr></thead>
          <tbody>{[...gruplar].map(([kat, us]) => [
            <tr key={kat}><td colSpan={4} className="font-bold">{kat}</td></tr>,
            ...us.map((u) => (
              <tr key={u.id} className="break-inside-avoid">
                <td className="whitespace-nowrap font-mono text-xs">{u.kod}</td>
                <td>{u.ad_tr}</td><td>{u.ad_sq}</td>
                <td className="sag font-semibold">{eur(u.liste_fiyat_eur)}</td>
              </tr>
            )),
          ])}</tbody>
        </table>
      )}
      {toptan && <p className="text-xs alt-metin">Fiyatlar € cinsindendir. Çmimet janë në €.</p>}
    </div>
  );
}
