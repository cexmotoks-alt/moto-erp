import Link from "next/link";

/** Kategorileri tek dokunuşla seçilen büyük düğmeler olarak gösterir; seçili olan vurgulanır, arama metni korunur. */
export function KategoriCipleri({ yol, kategoriler, secili, q, tumu }: { yol: string; kategoriler: string[]; secili?: string; q?: string; tumu: string }) {
  const adres = (k?: string) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (k) p.set("k", k);
    const s = p.toString();
    return s ? `${yol}?${s}` : yol;
  };
  const cip = (ad: string, k: string | undefined, aktif: boolean) => (
    <Link key={ad} href={adres(k)} scroll={false} aria-current={aktif ? "page" : undefined}
      className={`shrink-0 whitespace-nowrap rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${aktif
        ? "border-[var(--vurgu)] bg-[var(--vurgu)] text-white"
        : "border-[var(--cizgi)] bg-[var(--yuzey)] hover:border-[var(--vurgu)] hover:text-[var(--vurgu)]"}`}>
      {ad}
    </Link>
  );
  return (
    <nav aria-label={tumu} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
      {cip(tumu, undefined, !secili)}
      {kategoriler.map((k) => cip(k, k, secili === k))}
    </nav>
  );
}
