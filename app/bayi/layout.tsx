import Link from "next/link";
import { BayiSepetDugmesi } from "@/components/bayi-sepet";
import { rolSart } from "@/lib/oturum";
import { dilDegistir } from "./actions";
import { dilAl } from "./dil";

export default async function BayiLayout({ children }: { children: React.ReactNode }) {
  const p = await rolSart("bayi");
  const { dil, t } = await dilAl();
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b border-[var(--cizgi)] bg-[var(--yuzey)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <Link href="/bayi" className="text-lg font-bold">CEX <span style={{ color: "var(--vurgu)" }}>Moto</span> <span className="alt-metin font-normal">· {p.ad || p.email}</span></Link>
          <nav className="flex flex-wrap items-center gap-1 text-sm font-medium" aria-label="Bayi menüsü">
            <Link className="rounded-lg px-3 py-2 hover:bg-[var(--yuzey-2)]" href="/bayi">{t.katalog}</Link>
            <Link className="rounded-lg px-3 py-2 hover:bg-[var(--yuzey-2)]" href="/bayi/siparislerim">{t.siparislerim}</Link>
            <Link className="rounded-lg px-3 py-2 hover:bg-[var(--yuzey-2)]" href="/bayi/hesabim">{t.hesabim}</Link>
            <form action={dilDegistir}><input type="hidden" name="dil" value={dil === "sq" ? "tr" : "sq"} />
              <button className="rounded-lg px-3 py-2 hover:bg-[var(--yuzey-2)]" aria-label="Gjuha / Dil">{dil === "sq" ? "TR" : "SQ"}</button></form>
            <BayiSepetDugmesi metin={t.sepet} />
            <form action="/cikis" method="post"><button className="rounded-lg px-3 py-2 text-[var(--metin-2)] hover:bg-[var(--yuzey-2)]">{t.cikis}</button></form>
          </nav>
        </div>
      </header>
      <main className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6">{children}</main>
    </div>
  );
}
