export type Kategori = { id: string; ust_id: string | null; ad_tr: string; ad_sq: string; sira: number; gumruk_tr: number | null; gumruk_diger: number | null; kdv_orani: number | null; belge_gerekli: boolean };
export type AgacDugumu = Kategori & { derinlik: number; yol: string };

/** Düz kategori listesini ağaç sırasına dizer; her düğüme "Üst › Alt" yolunu ekler. */
export function kategoriAgaci(liste: Kategori[]): AgacDugumu[] {
  const cocuk = (ust: string | null, d: number, onek: string): AgacDugumu[] =>
    liste.filter((k) => k.ust_id === ust).sort((a, b) => a.sira - b.sira || a.ad_tr.localeCompare(b.ad_tr, "tr"))
      .flatMap((k) => {
        const yol = onek ? `${onek} › ${k.ad_tr}` : k.ad_tr;
        return [{ ...k, derinlik: d, yol }, ...cocuk(k.id, d + 1, yol)];
      });
  return cocuk(null, 0, "");
}
