import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient as createJsClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

export function supabaseUrl() {
  const u = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!u) throw new Error("NEXT_PUBLIC_SUPABASE_URL tanımlı değil (.env.local)");
  return u;
}

/** Oturumdaki kullanıcının yetkisiyle çalışan istemci (RLS geçerli). */
export async function supabase() {
  const cookieStore = await cookies();
  return createServerClient(supabaseUrl(), process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Server Component içinden çağrıldıysa yoksay; proxy oturumu yeniler.
        }
      },
    },
  });
}

/** Servis anahtarıyla (RLS'yi aşar). SADECE yönetici kontrolünden sonra, sunucuda: kullanıcı daveti gibi işler. */
export function servisIstemcisi() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY tanımlı değil");
  return createJsClient(supabaseUrl(), key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function medyaUrl(yol: string | null | undefined) {
  if (!yol) return null;
  return `${supabaseUrl()}/storage/v1/object/public/medya/${yol}`;
}
