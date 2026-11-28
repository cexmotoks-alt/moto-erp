import Link from "next/link";

export function Bildirim({ ara }: { ara: { ok?: string; hata?: string } }) {
  if (ara.hata) return <div role="alert" className="bildirim bildirim-hata">{ara.hata}</div>;
  if (ara.ok) return <div role="status" className="bildirim bildirim-ok">{ara.ok}</div>;
  return null;
}

export function Baslik({ baslik, alt, children }: { baslik: string; alt?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="sayfa-baslik">{baslik}</h1>
        {alt && <p className="alt-metin mt-1">{alt}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function Kart({ baslik, sag, children, className = "" }: { baslik?: React.ReactNode; sag?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`kart ${className}`}>
      {baslik && <div className="kart-baslik"><span>{baslik}</span>{sag}</div>}
      {children}
    </section>
  );
}

export function Alan({ etiket, children, className = "" }: { etiket: string; children: React.ReactNode; className?: string }) {
  return <label className={`alan ${className}`}><span>{etiket}</span>{children}</label>;
}

export function Istatistik({ etiket, deger, alt, ton }: { etiket: string; deger: React.ReactNode; alt?: React.ReactNode; ton?: "hata" | "uyari" | "basari" }) {
  const renk = ton ? { color: `var(--${ton})` } : undefined;
  return (
    <div className="kart istatistik">
      <span className="etiket">{etiket}</span>
      <span className="deger" style={renk}>{deger}</span>
      {alt && <span className="alt-metin">{alt}</span>}
    </div>
  );
}

export function Bos({ children }: { children: React.ReactNode }) {
  return <p className="alt-metin py-6 text-center">{children}</p>;
}

export function Rozet({ ton, children }: { ton?: "basari" | "hata" | "uyari"; children: React.ReactNode }) {
  return <span className={`rozet ${ton ? `rozet-${ton}` : ""}`}>{children}</span>;
}

export function Acilir({ baslik, children, acik = false }: { baslik: string; children: React.ReactNode; acik?: boolean }) {
  return (
    <details className="kart" open={acik}>
      <summary className="kart-baslik !mb-0"><span>{baslik}</span><span className="btn btn-ikincil btn-kucuk">Aç / kapat</span></summary>
      <div className="mt-4">{children}</div>
    </details>
  );
}

export function Baglanti({ href, children }: { href: string; children: React.ReactNode }) {
  return <Link href={href} className="font-semibold underline decoration-[var(--cizgi)] underline-offset-4 hover:decoration-[var(--vurgu)]">{children}</Link>;
}

export const PARA_SECENEKLERI = ["EUR", "TRY", "USD", "CNY"] as const;
export function ParaSec({ ad = "para", varsayilan = "EUR" }: { ad?: string; varsayilan?: string }) {
  return (
    <select name={ad} defaultValue={varsayilan} className="girdi">
      {PARA_SECENEKLERI.map((p) => <option key={p} value={p}>{p}</option>)}
    </select>
  );
}
