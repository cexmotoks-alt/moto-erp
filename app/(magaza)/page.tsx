import Link from "next/link";
import { KategoriCipleri } from "@/components/kategori-cipleri";
import { SepeteEkle } from "@/components/sepet";
import { eur } from "@/lib/bicim";
import { mAciklama, mAd, magazaKatalog, mAnaKategori, mKategori, type MagazaUrun } from "@/lib/magaza";
import { MAGAZA_SOZLUK } from "@/lib/magaza-sozluk";
import { medyaUrl } from "@/lib/supabase/sunucu";
import { dilAl } from "../bayi/dil";

export const dynamic = "force-dynamic";
const ton = { var: "rozet-basari", az: "rozet-uyari", yok: "rozet-hata" } as const;

export default async function Magaza({ searchParams }: { searchParams: Promise<{ q?: string; k?: string; a?: string }> }) {
  const ara = await searchParams;
  const { dil } = await dilAl();
  const t = MAGAZA_SOZLUK[dil];
  const { urunler, error } = await magazaKatalog();
  const kat = (u: MagazaUrun) => mKategori(u, dil);
  const ana = (u: MagazaUrun) => mAnaKategori(u, dil);
  const kategoriler = [...new Set(urunler.map(ana).filter(Boolean))];
  const altlar = ara.k ? [...new Set(urunler.filter((u) => ana(u) === ara.k).map(kat).filter((k) => k && k !== ara.k))] : [];
  const q = (ara.q ?? "").toLocaleLowerCase();
  const liste = urunler.filter((u) => (!q || `${u.kod} ${u.ad_tr} ${u.ad_sq} ${u.uyumlu_modeller ?? ""}`.toLocaleLowerCase().includes(q)) && (!ara.k || ana(u) === ara.k) && (!ara.a || kat(u) === ara.a));

  return (
    <>
      <section className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div><h1 className="sayfa-baslik">{t.baslik}</h1><p className="alt-metin mt-1">{t.alt}</p></div>
        <div className="kart flex items-start gap-3 py-3 md:max-w-sm">
          <span aria-hidden className="text-2xl">💶</span>
          <div><div className="font-semibold">{t.kapida}</div><p className="alt-metin">{t.kapidaAlt}</p></div>
        </div>
      </section>
      {error && <div className="bildirim bildirim-hata">{error.message}</div>}
      <form className="flex flex-wrap gap-2" role="search">
        <input name="q" defaultValue={ara.q} className="girdi max-w-xs" placeholder={t.ara} aria-label={t.ara} />
        {ara.k && <input type="hidden" name="k" value={ara.k} />}
        {ara.a && <input type="hidden" name="a" value={ara.a} />}
        <button className="btn btn-ikincil">{t.filtrele}</button>
      </form>
      <KategoriCipleri yol="/" kategoriler={kategoriler} altlar={altlar} secili={ara.k} altSecili={ara.a} q={ara.q} tumu={t.tumKategoriler} altTumu={t.tumu} />
      {liste.length === 0 ? <p className="alt-metin">{t.bos}</p> : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
          {liste.map((u) => (
            <article key={u.urun_id} className="kart flex flex-col gap-2 p-3">
              <Link href={`/urun/${u.urun_id}`} aria-label={`${t.detay}: ${mAd(u, dil)}`}>
                {u.gorsel_yol ? <img src={medyaUrl(u.gorsel_yol)!} alt={mAd(u, dil)} loading="lazy" className="aspect-square w-full rounded-lg bg-white object-contain" /> : <div className="aspect-square w-full rounded-lg bg-[var(--yuzey-2)]" />}
              </Link>
              <div className="alt-metin text-xs">{kat(u)}</div>
              <h2 className="font-semibold leading-tight"><Link href={`/urun/${u.urun_id}`} className="hover:underline">{mAd(u, dil)}</Link></h2>
              {mAciklama(u, dil) && <p className="alt-metin line-clamp-2 text-xs">{mAciklama(u, dil)}</p>}
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
                <span className="text-lg font-bold">{eur(u.fiyat_eur)}</span>
                <span className={`rozet ${ton[u.stok_durumu]}`}>{t[u.stok_durumu]}</span>
              </div>
              <SepeteEkle urunId={u.urun_id} metin={t.sepeteEkle} eklendi={t.eklendi} pasif={u.stok_durumu === "yok"} />
            </article>
          ))}
        </div>
      )}
    </>
  );
}
