import Link from "next/link";
import { notFound } from "next/navigation";
import { SepeteEkle } from "@/components/sepet";
import { eur } from "@/lib/bicim";
import { mAciklama, mAd, magazaKatalog, mKategori } from "@/lib/magaza";
import { MAGAZA_SOZLUK } from "@/lib/magaza-sozluk";
import { medyaUrl } from "@/lib/supabase/sunucu";
import { dilAl } from "../../../bayi/dil";

export const dynamic = "force-dynamic";
const ton = { var: "rozet-basari", az: "rozet-uyari", yok: "rozet-hata" } as const;

export default async function MagazaUrun({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { dil } = await dilAl();
  const t = MAGAZA_SOZLUK[dil];
  const { urunler } = await magazaKatalog();
  const u = urunler.find((x) => x.urun_id === id);
  if (!u) notFound();
  const ad = mAd(u, dil);
  const aciklama = mAciklama(u, dil);
  const gorsel = medyaUrl(u.gorsel_yol);
  return (
    <>
      <Link href="/" className="alt-metin w-fit text-sm hover:underline">{t.geri}</Link>
      <div className="grid gap-5 md:grid-cols-2">
        {gorsel ? <div className="kart p-2"><img src={gorsel} alt={ad} className="aspect-square w-full rounded-lg bg-white object-contain" /></div>
          : <div className="kart aspect-square w-full bg-[var(--yuzey-2)]" />}
        <div className="flex flex-col gap-4">
          <div>
            <div className="alt-metin text-xs">{mKategori(u, dil)}</div>
            <h1 className="sayfa-baslik mt-1">{ad}</h1>
            <span className={`rozet mt-2 ${ton[u.stok_durumu]}`}>{t[u.stok_durumu]}</span>
          </div>
          <div className="text-3xl font-bold">{eur(u.fiyat_eur)}</div>
          <div className="flex flex-wrap items-center gap-3">
            <SepeteEkle urunId={u.urun_id} metin={t.sepeteEkle} eklendi={t.eklendi} pasif={u.stok_durumu === "yok"} />
            <Link href="/sepet" className="underline">{t.sepet} →</Link>
          </div>
          <div className="bildirim bildirim-ok"><strong>{t.kapida}.</strong> {t.kapidaAlt} {t.teslimat}</div>
          <section className="kart">
            <h2 className="mb-2 font-semibold">{t.aciklama}</h2>
            {aciklama && <p className="whitespace-pre-line leading-relaxed">{aciklama}</p>}
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="alt-metin">{t.kod}</dt><dd className="font-mono">{u.kod}</dd>
              {u.uyumlu_modeller && <><dt className="alt-metin">{t.uyumlu}</dt><dd>{u.uyumlu_modeller}</dd></>}
            </dl>
          </section>
        </div>
      </div>
    </>
  );
}
