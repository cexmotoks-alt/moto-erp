import type { NextConfig } from "next";

const supabaseHost = (() => {
  try { return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321"); } catch { return null; }
})();

const nextConfig: NextConfig = {
  experimental: { serverActions: { bodySizeLimit: "16mb" } }, // ürün fotoğrafı yükleme
  images: supabaseHost ? { remotePatterns: [{ protocol: supabaseHost.protocol.replace(":", "") as "http" | "https", hostname: supabaseHost.hostname, port: supabaseHost.port }] } : undefined,
};
export default nextConfig;
