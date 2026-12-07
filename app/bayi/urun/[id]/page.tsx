import Link from "next/link";
import { notFound } from "next/navigation";
import { Bildirim } from "@/components/ui";
import { eur } from "@/lib/bicim";
import { rolSart } from "@/lib/oturum";
import { medyaUrl, supabase } from "@/lib/supabase/sunucu";
import { siparisVer } from "../../actions";
import { dilAl } from "../../dil";
import { katalogAl, stokTon, urunAciklama, urunAd, urunKategori } from "../../katalog";

export default async function UrunSayfasi({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; hata?: string }> }) {
  await rolSart("bayi");
  const [{ id }, ara] = await Promise.all([params, searchParams]);
  const { dil, t } = await dilAl();
  const { urunler, error } = await katalogAl();
  if (error) return <div className="bildirim bildirim-hata">{error.message}</div>;
  const u = urunler.find((x) => x.urun_id === id);
  if (!u) notFound();
  const db = await supabase();
  const { data: turData } = await db.rpc("bayi_odeme_turleri");
  const tur = ((turData ?? {}) as Record<string, "konsinye" | "pesin" | "veresiye">)[u.urun_id];
  const ad = urunAd(u, dil);
  const aciklama = urunAciklama(u, dil);
  const gorsel = u.gorsel_yol ? medyaUrl(u.gorsel_yol) : null;

  return (
    <>
      <Link href="/bayi" className="alt-metin w-fit text-sm hover:underline">{t.geri}</Link>
      <Bildirim ara={ara} />
      <div className="grid gap-5 md:grid-cols-2">
        {gorsel ? (
          <a href={gorsel} target="_blank" rel="noreferrer" title={t.gorselBuyut} className="kart block p-2">
            <img src={gorsel} alt={ad} className="aspect-square w-full rounded-lg bg-white object-contain" />
          </a>
        ) : <div className="kart aspect-square w-full bg-[var(--yuzey-2)]" />}

        <div className="flex flex-col gap-4">
          <div>
            <div className="alt-metin font-mono text-xs">{u.kod}{urunKategori(u, dil) && ` · ${urunKategori(u, dil)}`}</div>
            <h1 className="sayfa-baslik mt-1">{ad}</h1>
            <div className="mt-2 flex flex-wrap gap-2">
              <span className={`rozet ${stokTon[u.stok_durumu]}`}>{t.stok}: {t[u.stok_durumu]}</span>
              {tur && <span className={`rozet ${tur === "konsinye" ? "rozet-uyari" : "rozet-basari"}`}>{t[tur]}</span>}
            </div>
          </div>

          <div>
            <div className="alt-metin text-xs">{t.sizin}</div>
            <div className="text-2xl font-bold">{eur(u.bayi_fiyat_eur)}</div>
            {Number(u.liste_fiyat_eur) !== Number(u.bayi_fiyat_eur) && <div className="alt-metin text-sm">{t.liste}: <span className="line-through">{eur(u.liste_fiyat_eur)}</span></div>}
          </div>

          <section className="kart">
            <h2 className="mb-2 font-semibold">{t.aciklama}</h2>
            {aciklama ? <p className="whitespace-pre-line leading-relaxed">{aciklama}</p> : <p className="alt-metin">{t.aciklamaYok}</p>}
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="alt-metin">{t.kod}</dt><dd className="font-mono">{u.kod}</dd>
              {urunKategori(u, dil) && <><dt className="alt-metin">{t.kategori}</dt><dd>{urunKategori(u, dil)}</dd></>}
              {u.koli_adet && <><dt className="alt-metin">{t.koli}</dt><dd>{u.koli_adet}</dd></>}
              {u.uyumlu_modeller && <><dt className="alt-metin">{t.uyumlu}</dt><dd>{u.uyumlu_modeller}</dd></>}
            </dl>
          </section>

          {u.stok_durumu !== "yok" && (
            <form action={siparisVer} className="kart flex flex-wrap items-end gap-3">
              <label className="alan w-24"><span>{t.adet}</span><input name={`adet_${u.urun_id}`} className="girdi text-right" inputMode="numeric" required /></label>
              <label className="alan min-w-40 flex-1"><span>{t.not}</span><input name="notlar" className="girdi" maxLength={500} /></label>
              <button className="btn">{t.gonder}</button>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
