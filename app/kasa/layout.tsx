import Link from "next/link";
import { rolSart } from "@/lib/oturum";
import { KASA_SOZLUK } from "./sozluk";

export default async function KasaLayout({ children }: { children: React.ReactNode }) {
  const p = await rolSart("yonetici", "kasiyer");
  const t = KASA_SOZLUK[p.dil === "sq" ? "sq" : "tr"];
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b border-[var(--cizgi)] bg-[var(--yuzey)] print:hidden">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-3">
          <span className="text-lg font-bold">CEX <span style={{ color: "var(--vurgu)" }}>Moto</span> <span className="alt-metin font-normal">· {t.baslik} · {p.ad || p.email}</span></span>
          <nav className="flex items-center gap-1 text-sm font-medium">
            {p.rol === "yonetici" && <Link className="rounded-lg px-3 py-2 hover:bg-[var(--yuzey-2)]" href="/yonetim">← Yönetim</Link>}
            <form action="/cikis" method="post"><button className="rounded-lg px-3 py-2 text-[var(--metin-2)] hover:bg-[var(--yuzey-2)]">{t.cikis}</button></form>
          </nav>
        </div>
      </header>
      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">{children}</main>
    </div>
  );
}
