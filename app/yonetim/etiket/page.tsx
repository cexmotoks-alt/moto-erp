import Link from "next/link";
import { Baslik, Bos, Kart } from "@/components/ui";
import { YazdirDugmesi } from "@/components/yazdir";
import { code128Svg } from "@/lib/barkod";
import { eur } from "@/lib/bicim";
import { rolSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";

/**
 * Barkod etiketleri (A4, 3 × 8 = 24 etiket, 70 × 37 mm — piyasadaki standart A4 etiket kâğıdı).
 * Etikette: ürün adı (Arnavutça varsa o), perakende fiyat, ürün kodunun barkodu.
 * Maliyet ve tedarikçi bilgisi bu sayfaya hiç çekilmez.
 *   1. adım: hangi üründen kaç etiket → "Etiketleri hazırla"
 *   2. adım: önizleme → Yazdır (yazıcı ayarında kenar boşluğu "Yok", ölçek %100)
 */
type Urun = { id: string; kod: string; ad_tr: string; ad_sq: string; liste_fiyat_eur: number | null; aktif: boolean };

export default async function Etiket({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await rolSart("yonetici");
  const ara = await searchParams;
  const db = await supabase();
  const [{ data: urunler }, { data: stok }] = await Promise.all([
    db.from("urunler").select("id, kod, ad_tr, ad_sq, liste_fiyat_eur, aktif").order("kod"),
    db.from("stok_durumu").select("urun_id, depo"),
  ]);
  const depo = new Map((stok ?? []).map((s) => [s.urun_id, Number(s.depo)]));
  const liste = ((urunler ?? []) as Urun[]).sort((a, b) => a.kod.localeCompare(b.kod, "tr", { numeric: true }));
  const bos = Number(ara.bos ?? 0) || 0; // kâğıtta daha önce kullanılmış etiket sayısı (atlanır)

  const secim = liste.flatMap((u) => {
    const n = Math.min(500, Math.max(0, Math.trunc(Number(ara[`n_${u.kod}`] ?? 0)) || 0));
    return Array.from({ length: n }, () => u);
  });

  if (ara.yazdir === "1" && secim.length > 0) {
    const hucreler: (Urun | null)[] = [...Array.from({ length: Math.min(23, Math.max(0, bos)) }, () => null), ...secim];
    const sayfalar: (Urun | null)[][] = [];
    for (let i = 0; i < hucreler.length; i += 24) sayfalar.push(hucreler.slice(i, i + 24));
    const geri = new URLSearchParams(Object.entries(ara).filter(([k, v]) => k !== "yazdir" && v !== undefined) as [string, string][]);
    return (
      <div className="flex flex-col gap-4">
        <style>{`
          @page { size: A4; margin: 0; }
          .etiket-sayfa { width: 210mm; height: 296mm; padding: 0.5mm 0; display: grid; grid-template-columns: repeat(3, 70mm); grid-template-rows: repeat(8, 37mm); background: #fff; color: #000; box-shadow: 0 0 0 1px var(--cizgi); }
          .etiket { box-sizing: border-box; padding: 2.5mm 4mm 2mm; display: flex; flex-direction: column; overflow: hidden; font-family: Arial, Helvetica, sans-serif; }
          .etiket-ad { font-size: 9pt; line-height: 1.15; font-weight: 600; max-height: 2.3em; overflow: hidden; }
          .etiket-fiyat { font-size: 15pt; font-weight: 800; margin-top: 0.5mm; }
          .etiket-barkod { flex: 1; min-height: 0; margin-top: 1mm; }
          .etiket-barkod svg { width: 100%; height: 100%; display: block; }
          .etiket-kod { font: 8pt/1 monospace; text-align: center; letter-spacing: 1px; margin-top: 0.5mm; }
          @media print {
            body * { visibility: hidden; }
            .etiket-alan, .etiket-alan * { visibility: visible; }
            .etiket-alan { position: absolute; left: 0; top: 0; }
            .etiket-sayfa { box-shadow: none; break-after: page; }
          }
        `}</style>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Link href={`/yonetim/etiket?${geri}`} className="btn btn-ikincil btn-kucuk">← Seçime dön</Link>
          <YazdirDugmesi metin="Yazdır" />
          <span className="alt-metin text-sm">{secim.length} etiket · {sayfalar.length} sayfa. Yazdırırken: kâğıt A4, kenar boşluğu <b>Yok</b>, ölçek <b>%100</b>. Önce düz kâğıda bir deneme basın.</span>
        </div>
        <div className="etiket-alan flex flex-col gap-4">
          {sayfalar.map((s, i) => (
            <div key={i} className="etiket-sayfa">
              {s.map((u, j) => u ? (
                <div key={j} className="etiket">
                  <div className="etiket-ad">{u.ad_sq || u.ad_tr}</div>
                  {u.liste_fiyat_eur !== null && <div className="etiket-fiyat">{eur(u.liste_fiyat_eur)}</div>}
                  <div className="etiket-barkod" dangerouslySetInnerHTML={{ __html: code128Svg(u.kod) }} />
                  <div className="etiket-kod">{u.kod}</div>
                </div>
              ) : <div key={j} />)}
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <>
      <Baslik baslik="Barkod etiketleri" alt="Etikete ürün kodunun barkodu, Arnavutça adı ve perakende fiyatı basılır. Dükkan kasasında okutulunca ürün sepete düşer." />
      {ara.yazdir === "1" && <div role="alert" className="bildirim bildirim-hata">Hiç etiket seçilmedi.</div>}
      <Kart>
        {liste.length === 0 ? <Bos>Henüz ürün yok.</Bos> : (
          <form method="get" className="flex flex-col gap-3">
            <input type="hidden" name="yazdir" value="1" />
            <div className="tablo-kap"><table className="tablo">
              <thead><tr><th>Kod</th><th>Ürün</th><th className="sag">Fiyat</th><th className="sag">Depo</th><th className="sag">Etiket adedi</th></tr></thead>
              <tbody>{liste.map((u) => (
                <tr key={u.id}>
                  <td className="font-mono text-xs">{u.kod}</td>
                  <td>{u.ad_tr}{u.ad_sq && <div className="alt-metin">{u.ad_sq}</div>}
                    {(!u.aktif || u.liste_fiyat_eur === null) && <div className="text-xs" style={{ color: "var(--uyari)" }}>Satışta değil (fotoğraf/fiyat eksik): kasada okutulursa satılamaz</div>}</td>
                  <td className="sag">{eur(u.liste_fiyat_eur)}</td>
                  <td className="sag">{depo.get(u.id) ?? 0}</td>
                  <td className="sag"><input name={`n_${u.kod}`} className="girdi w-20 text-right" inputMode="numeric" defaultValue={ara[`n_${u.kod}`] ?? ""} placeholder="0" aria-label={`${u.ad_tr} etiket adedi`} /></td>
                </tr>
              ))}</tbody>
            </table></div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="alan w-56"><span>Kâğıtta kullanılmış etiket (atla)</span><input name="bos" className="girdi" inputMode="numeric" defaultValue={ara.bos ?? ""} placeholder="0" /></label>
              <button className="btn">Etiketleri hazırla</button>
            </div>
            <p className="alt-metin text-sm">Kâğıt: A4, 3 × 8 = 24 etiket (70 × 37 mm). Kutusunda kendi barkodu olan ürüne etiket gerekmez: ürün kartında &quot;Kutudaki barkod&quot; alanına okutun.</p>
          </form>
        )}
      </Kart>
    </>
  );
}
