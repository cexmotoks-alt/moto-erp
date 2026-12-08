import Link from "next/link";
import { KategoriCipleri } from "@/components/kategori-cipleri";
import { Bildirim } from "@/components/ui";
import { eur } from "@/lib/bicim";
import { rolSart } from "@/lib/oturum";
import { medyaUrl, supabase } from "@/lib/supabase/sunucu";
import { siparisVer } from "./actions";
import { dilAl } from "./dil";
import { KatalogUrun as Urun, katalogAl, stokTon as ton, urunAciklama, urunAd, urunAnaKategori, urunKategori } from "./katalog";

export default async function Katalog({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string; q?: string; k?: string; a?: string }> }) {
  await rolSart("bayi");
  const ara = await searchParams;
  const { dil, t } = await dilAl();
  const db = await supabase();
  const { urunler, error } = await katalogAl();
  const { data: turData } = await db.rpc("bayi_odeme_turleri");
  const tur = (turData ?? {}) as Record<string, "konsinye" | "pesin" | "veresiye">;
  const ad = (u: Urun) => urunAd(u, dil);
  const kat = (u: Urun) => urunKategori(u, dil);
  const ana = (u: Urun) => urunAnaKategori(u, dil);
  const kategoriler = [...new Set(urunler.map(ana).filter(Boolean))].sort();
  const altlar = ara.k ? [...new Set(urunler.filter((u) => ana(u) === ara.k).map(kat).filter((k) => k && k !== ara.k))].sort() : [];
  const q = (ara.q ?? "").toLocaleLowerCase();
  const liste = urunler.filter((u) => (!q || `${u.kod} ${u.ad_tr} ${u.ad_sq} ${u.uyumlu_modeller ?? ""}`.toLocaleLowerCase().includes(q)) && (!ara.k || ana(u) === ara.k) && (!ara.a || kat(u) === ara.a));

  return (
    <>
      <div><h1 className="sayfa-baslik">{t.katalog}</h1><p className="alt-metin mt-1">{t.katalogAlt}</p></div>
      <Bildirim ara={ara} />
      {error && <div className="bildirim bildirim-hata">{error.message}</div>}
      <form className="flex flex-wrap gap-2">
        <input name="q" defaultValue={ara.q} className="girdi max-w-xs" placeholder={t.ara} />
        {ara.k && <input type="hidden" name="k" value={ara.k} />}
        {ara.a && <input type="hidden" name="a" value={ara.a} />}
        <button className="btn btn-ikincil">{t.filtrele}</button>
      </form>
      <KategoriCipleri yol="/bayi" kategoriler={kategoriler} altlar={altlar} secili={ara.k} altSecili={ara.a} q={ara.q} tumu={t.tumKategoriler} altTumu={t.tumu} />
      {liste.length === 0 ? <p className="alt-metin">{t.bos}</p> : (
        <form action={siparisVer} className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {liste.map((u) => (
              <article key={u.urun_id} className="kart flex gap-3">
                <Link href={`/bayi/urun/${u.urun_id}`} className="shrink-0" aria-label={`${t.detay}: ${ad(u)}`}>
                  {u.gorsel_yol ? <img src={medyaUrl(u.gorsel_yol)!} alt={ad(u)} className="h-24 w-24 rounded-lg border border-[var(--cizgi)] bg-white object-contain" /> : <div className="h-24 w-24 rounded-lg bg-[var(--yuzey-2)]" />}
                </Link>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="alt-metin font-mono text-xs">{u.kod} · {kat(u)}</div>
                  <h2 className="font-semibold leading-tight"><Link href={`/bayi/urun/${u.urun_id}`} className="hover:underline">{ad(u)}</Link></h2>
                  {urunAciklama(u, dil) && <p className="alt-metin line-clamp-2 text-xs">{urunAciklama(u, dil)}</p>}
                  <Link href={`/bayi/urun/${u.urun_id}`} className="w-fit text-xs underline">{t.detay}</Link>
                  {tur[u.urun_id] && <span className={`rozet w-fit ${tur[u.urun_id] === "konsinye" ? "rozet-uyari" : "rozet-basari"}`}>{t[tur[u.urun_id]]}</span>}
                  {u.koli_adet && <p className="alt-metin text-xs">{t.koli}: {u.koli_adet}</p>}
                  {u.uyumlu_modeller && <p className="alt-metin text-xs">{t.uyumlu}: {u.uyumlu_modeller}</p>}
                  <div className="mt-auto flex items-end justify-between gap-2">
                    <div>
                      <div className="text-lg font-bold">{eur(u.bayi_fiyat_eur)}</div>
                      {Number(u.liste_fiyat_eur) !== Number(u.bayi_fiyat_eur) && <div className="alt-metin text-xs line-through">{eur(u.liste_fiyat_eur)}</div>}
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className={`rozet ${ton[u.stok_durumu]}`}>{t[u.stok_durumu]}</span>
                      <input name={`adet_${u.urun_id}`} aria-label={`${t.adet}: ${ad(u)}`} className="girdi w-20 text-right" inputMode="numeric" placeholder={t.adet} disabled={u.stok_durumu === "yok"} />
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
          <div className="kart sticky bottom-3 flex flex-wrap items-end gap-3">
            <label className="alan flex-1"><span>{t.not}</span><input name="notlar" className="girdi" maxLength={500} /></label>
            <button className="btn">{t.gonder}</button>
          </div>
        </form>
      )}
    </>
  );
}
