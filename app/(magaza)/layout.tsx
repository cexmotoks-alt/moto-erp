import type { Metadata } from "next";
import Link from "next/link";
import { SepetDugmesi } from "@/components/sepet";
import { MAGAZA_SOZLUK } from "@/lib/magaza-sozluk";
import { profilAl } from "@/lib/oturum";
import { dilAl } from "../bayi/dil";
import { dilSec } from "./actions";

export const metadata: Metadata = { title: "CEX Moto — Pajisje për motoçikleta", description: "Porosit online, paguaj në dorëzim. Pagesa në dorëzim në Kosovë." };

export default async function MagazaLayout({ children }: { children: React.ReactNode }) {
  const [{ dil }, p] = await Promise.all([dilAl(), profilAl()]);
  const t = MAGAZA_SOZLUK[dil];
  const panel = p?.rol ? "/panel" : null;
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b border-[var(--cizgi)] bg-[var(--yuzey)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <Link href="/" className="text-lg font-bold">CEX <span style={{ color: "var(--vurgu)" }}>Moto</span></Link>
          <nav className="flex flex-wrap items-center gap-1 text-sm font-medium" aria-label="Menu">
            <form action={dilSec}><input type="hidden" name="dil" value={dil === "sq" ? "tr" : "sq"} />
              <button className="rounded-lg px-3 py-2 hover:bg-[var(--yuzey-2)]" aria-label="Gjuha / Dil">{dil === "sq" ? "TR" : "SQ"}</button></form>
            <Link href={panel ?? "/giris"} className="rounded-lg px-3 py-2 hover:bg-[var(--yuzey-2)]">{panel ? t.panel : t.bayiGiris}</Link>
            <SepetDugmesi metin={t.sepet} />
          </nav>
        </div>
      </header>
      <main className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6">{children}</main>
      <footer className="mx-auto max-w-6xl px-4 pb-8">
        <section className="kart flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-semibold">{t.bayi}</h2><p className="alt-metin">{t.bayiAlt}</p></div>
          <Link href="/giris" className="btn btn-ikincil">{t.bayiGiris} →</Link>
        </section>
      </footer>
    </div>
  );
}
