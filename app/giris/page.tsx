import { girisYap } from "./actions";

export default async function Giris({ searchParams }: { searchParams: Promise<{ hata?: string }> }) {
  const { hata } = await searchParams;
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-4">
      <div>
        <h1 className="sayfa-baslik">CEX Moto</h1>
        <p className="alt-metin mt-1">Giriş yapın · Hyni në llogari</p>
      </div>
      {hata && <div role="alert" className="bildirim bildirim-hata">{hata}</div>}
      <form action={girisYap} className="kart flex flex-col gap-4">
        <label className="alan"><span>E-posta · Email</span><input className="girdi" name="email" type="email" autoComplete="email" required /></label>
        <label className="alan"><span>Şifre · Fjalëkalimi</span><input className="girdi" name="sifre" type="password" autoComplete="current-password" required /></label>
        <button className="btn" type="submit">Giriş · Hyr</button>
      </form>
      <p className="alt-metin text-center">Hesabınız yoksa yöneticiden davet isteyin · Nëse nuk keni llogari, kërkoni ftesë nga administratori.</p>
    </main>
  );
}
