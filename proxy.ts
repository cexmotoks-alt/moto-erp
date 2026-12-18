import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { HATIRLA_CEREZ, oturumSecenek } from "@/lib/hatirla";

/** Her istekte Supabase oturumunu yeniler; girişsiz kullanıcıyı korumalı sayfalardan /giris'e yollar. */
export default async function proxy(req: NextRequest) {
  let res = NextResponse.next({ request: req });
  const db = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        list.forEach(({ name, value, options }) => res.cookies.set(name, value, oturumSecenek(options, req.cookies.get(HATIRLA_CEREZ)?.value)));
      },
    },
  });
  const { data: { user } } = await db.auth.getUser();
  const yol = req.nextUrl.pathname;
  if (!user && (yol.startsWith("/yonetim") || yol.startsWith("/bayi") || yol.startsWith("/arac"))) {
    const u = req.nextUrl.clone();
    u.pathname = "/giris";
    u.search = "";
    return NextResponse.redirect(u);
  }
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|feed/|.*\\.(?:png|jpg|jpeg|webp|svg)$).*)"],
};
