import Link from "next/link";
import { cookies } from "next/headers";
import { girisYap } from "./actions";
import { EMAIL_CEREZ, HATIRLA_CEREZ } from "@/lib/hatirla";

export default async function Giris({ searchParams }: { searchParams: Promise<{ hata?: string }> }) {
  const { hata } = await searchParams;
  const c = await cookies();
  const sonEmail = c.get(EMAIL_CEREZ)?.value ?? "";
  const hatirla = c.get(HATIRLA_CEREZ)?.value !== "0";
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-4">
      <div>
        <Link href="/" className="alt-metin text-sm hover:underline">← Dyqani · Mağaza</Link>
        <h1 className="sayfa-baslik mt-3">CEX Moto</h1>
        <p className="alt-metin mt-1">Bayi ve yönetim girişi · Hyrja për partnerë</p>
      </div>
      {hata && <div role="alert" className="bildirim bildirim-hata">{hata}</div>}
      <form action={girisYap} className="kart flex flex-col gap-4">
        <label className="alan"><span>E-posta · Email</span><input className="girdi" name="email" type="email" autoComplete="email" defaultValue={sonEmail} required /></label>
        <label className="alan"><span>Şifre · Fjalëkalimi</span><input className="girdi" name="sifre" type="password" autoComplete="current-password" required /></label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="hatirla" value="1" defaultChecked={hatirla} className="h-4 w-4 accent-[var(--vurgu)]" />
          <span>Beni hatırla · Më mbaj mend</span>
        </label>
        <button className="btn" type="submit">Giriş · Hyr</button>
      </form>
      <p className="alt-metin text-center">Bayi hesabınız yoksa bizden davet isteyin · Nëse nuk keni llogari partneri, kërkoni ftesë nga ne. Perakende alışveriş için giriş gerekmez · Për blerje nuk nevojitet llogari.</p>
    </main>
  );
}
