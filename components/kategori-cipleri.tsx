import Link from "next/link";

/**
 * Kategorileri tek dokunuşla seçilen düğmeler olarak gösterir. Ana kategori seçilince altında alt kategoriler çıkar.
 * Adres: ?k=<ana>&a=<alt>&q=<arama>. Seçili olan vurgulanır, arama metni korunur.
 */
export function KategoriCipleri({ yol, kategoriler, altlar = [], secili, altSecili, q, tumu, altTumu }: {
  yol: string; kategoriler: string[]; altlar?: string[]; secili?: string; altSecili?: string; q?: string; tumu: string; altTumu: string;
}) {
  const adres = (k?: string, a?: string) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (k) p.set("k", k);
    if (a) p.set("a", a);
    const s = p.toString();
    return s ? `${yol}?${s}` : yol;
  };
  const cip = (ad: string, href: string, aktif: boolean, kucuk = false) => (
    <Link key={ad} href={href} scroll={false} aria-current={aktif ? "page" : undefined}
      className={`shrink-0 whitespace-nowrap rounded-full border font-semibold transition-colors ${kucuk ? "px-3 py-1.5 text-xs" : "px-4 py-2 text-sm"} ${aktif
        ? "border-[var(--vurgu)] bg-[var(--vurgu)] text-white"
        : "border-[var(--cizgi)] bg-[var(--yuzey)] hover:border-[var(--vurgu)] hover:text-[var(--vurgu)]"}`}>
      {ad}
    </Link>
  );
  const satir = "-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0";
  return (
    <div className="flex flex-col gap-2">
      <nav aria-label={tumu} className={satir}>
        {cip(tumu, adres(), !secili)}
        {kategoriler.map((k) => cip(k, adres(k), secili === k))}
      </nav>
      {secili && altlar.length > 0 && (
        <nav aria-label={secili} className={`${satir} border-l-2 border-[var(--vurgu)] pl-3 md:pl-3`}>
          {cip(altTumu, adres(secili), !altSecili, true)}
          {altlar.map((a) => cip(a, adres(secili, a), altSecili === a, true))}
        </nav>
      )}
    </div>
  );
}
