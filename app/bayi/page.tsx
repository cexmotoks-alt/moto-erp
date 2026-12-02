import { Bildirim } from "@/components/ui";
import { eur } from "@/lib/bicim";
import { rolSart } from "@/lib/oturum";
import { medyaUrl, supabase } from "@/lib/supabase/sunucu";
import { siparisVer } from "./actions";
import { dilAl } from "./dil";

type Urun = { urun_id: string; kod: string; ad_tr: string; ad_sq: string; aciklama_tr: string; aciklama_sq: string; kategori_tr: string | null; kategori_sq: string | null;
  liste_fiyat_eur: number; bayi_fiyat_eur: number; stok_durumu: "var" | "az" | "yok"; gorsel_yol: string | null; uyumlu_modeller: string | null; koli_adet: number | null };

export default async function Katalog({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string; q?: string; k?: string }> }) {
  await rolSart("bayi");
  const ara = await searchParams;
  const { dil, t } = await dilAl();
  const db = await supabase();
  const { data, error } = await db.rpc("bayi_katalog");
  const urunler = (data ?? []) as Urun[];
  const { data: turData } = await db.rpc("bayi_odeme_turleri");
  const tur = (turData ?? {}) as Record<string, "konsinye" | "pesin" | "veresiye">;
  const ad = (u: Urun) => (dil === "sq" ? u.ad_sq || u.ad_tr : u.ad_tr);
  const kat = (u: Urun) => (dil === "sq" ? u.kategori_sq || u.kategori_tr : u.kategori_tr) ?? "";
  const kategoriler = [...new Set(urunler.map(kat).filter(Boolean))].sort();
  const q = (ara.q ?? "").toLocaleLowerCase();
  const liste = urunler.filter((u) => (!q || `${u.kod} ${u.ad_tr} ${u.ad_sq} ${u.uyumlu_modeller ?? ""}`.toLocaleLowerCase().includes(q)) && (!ara.k || kat(u) === ara.k));
  const ton = { var: "rozet-basari", az: "rozet-uyari", yok: "rozet-hata" } as const;

  return (
    <>
      <div><h1 className="sayfa-baslik">{t.katalog}</h1><p className="alt-metin mt-1">{t.katalogAlt}</p></div>
      <Bildirim ara={ara} />
      {error && <div className="bildirim bildirim-hata">{error.message}</div>}
      <form className="flex flex-wrap gap-2">
        <input name="q" defaultValue={ara.q} className="girdi max-w-xs" placeholder={t.ara} />
        <select name="k" defaultValue={ara.k} className="girdi max-w-xs"><option value="">{t.tumKategoriler}</option>{kategoriler.map((k) => <option key={k}>{k}</option>)}</select>
        <button className="btn btn-ikincil">{t.filtrele}</button>
      </form>
      {liste.length === 0 ? <p className="alt-metin">{t.bos}</p> : (
        <form action={siparisVer} className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {liste.map((u) => (
              <article key={u.urun_id} className="kart flex gap-3">
                {u.gorsel_yol ? <img src={medyaUrl(u.gorsel_yol)!} alt={ad(u)} className="h-24 w-24 shrink-0 rounded-lg border border-[var(--cizgi)] bg-white object-contain" /> : <div className="h-24 w-24 shrink-0 rounded-lg bg-[var(--yuzey-2)]" />}
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="alt-metin font-mono text-xs">{u.kod} · {kat(u)}</div>
                  <h2 className="font-semibold leading-tight">{ad(u)}</h2>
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
