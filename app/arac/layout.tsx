import Link from "next/link";
import { rolSart } from "@/lib/oturum";

const ROL_AD = { yonetici: "Yönetici", ortak: "Ortak (salt okunur)", arac: "Araç elemanı" } as const;

/** Araç bölümü: telefonda tek ekran. Araç elemanı sadece burayı görür. */
export default async function AracLayout({ children }: { children: React.ReactNode }) {
  const p = await rolSart("yonetici", "ortak", "arac");
  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-[var(--cizgi)] bg-[var(--yuzey)] px-4 py-3">
        <div>
          <div className="text-lg font-bold">CEX <span style={{ color: "var(--vurgu)" }}>Moto</span> · Araç</div>
          <div className="alt-metin">{p.ad || p.email} · {ROL_AD[p.rol as keyof typeof ROL_AD]}</div>
        </div>
        <div className="flex items-center gap-2">
          {p.rol !== "arac" && <Link href="/yonetim" className="btn btn-ikincil btn-kucuk">Yönetim</Link>}
          <form action="/cikis" method="post"><button className="btn btn-ikincil btn-kucuk">Çıkış</button></form>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-4 py-5">{children}</main>
    </div>
  );
}
