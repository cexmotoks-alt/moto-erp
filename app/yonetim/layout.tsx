import Link from "next/link";
import { rolSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";

const MENU: { href: string; ad: string; sadeceYonetici?: boolean }[] = [
  { href: "/yonetim", ad: "Pano" },
  { href: "/yonetim/onay", ad: "Onay kuyruğu" },
  { href: "/yonetim/siparis-onay", ad: "Sipariş onay", sadeceYonetici: true },
  { href: "/yonetim/urunler", ad: "Ürünler" },
  { href: "/yonetim/kategoriler", ad: "Kategoriler" },
  { href: "/yonetim/stok", ad: "Stok" },
  { href: "/yonetim/parti", ad: "Parti girişi", sadeceYonetici: true },
  { href: "/yonetim/satin-alma", ad: "Satın alma", sadeceYonetici: true },
  { href: "/yonetim/tedarikciler", ad: "Tedarikçiler", sadeceYonetici: true },
  { href: "/yonetim/satis", ad: "Satış" },
  { href: "/kasa", ad: "Dükkan kasası", sadeceYonetici: true },
  { href: "/yonetim/etiket", ad: "Barkod etiketleri", sadeceYonetici: true },
  { href: "/yonetim/musteriler", ad: "Bayiler ve müşteriler" },
  { href: "/yonetim/satis-sekilleri", ad: "Satış şekilleri", sadeceYonetici: true },
  { href: "/yonetim/pazarlama", ad: "Görsel ve pazarlama" },
  { href: "/yonetim/finans", ad: "Finans" },
  { href: "/yonetim/kullanicilar", ad: "Kullanıcılar", sadeceYonetici: true },
];

export default async function YonetimLayout({ children }: { children: React.ReactNode }) {
  const p = await rolSart("yonetici", "ortak");
  const db = await supabase();
  const sayim = async (siparis: boolean) => p.rol !== "yonetici" ? 0 : (await db.from("onay_kuyrugu").select("id", { count: "exact", head: true }).eq("durum", "beklemede")
    .or(siparis ? "kaynak_tablo.eq.bayi_siparisleri" : "kaynak_tablo.is.null,kaynak_tablo.neq.bayi_siparisleri")).count ?? 0;
  const [count, siparisSayisi] = await Promise.all([sayim(false), sayim(true)]);
  const menu = MENU.filter((m) => !m.sadeceYonetici || p.rol === "yonetici");
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="print:hidden border-b border-[var(--cizgi)] bg-[var(--yuzey)] md:sticky md:top-0 md:flex md:h-screen md:w-60 md:shrink-0 md:flex-col md:border-b-0 md:border-r">
        <div className="flex items-center justify-between px-4 py-3 md:block md:py-5">
          <Link href="/yonetim" className="text-lg font-bold">CEX <span style={{ color: "var(--vurgu)" }}>Moto</span></Link>
          <div className="alt-metin md:mt-1">{p.ad || p.email} · {p.rol === "yonetici" ? "Yönetici" : "Ortak (salt okunur)"}</div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:min-h-0 md:flex-1 md:flex-col md:overflow-y-auto md:overflow-x-hidden md:px-3" aria-label="Yönetim menüsü">
          {menu.map((m) => (
            <Link key={m.href} href={m.href} className="flex items-center justify-between whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium hover:bg-[var(--yuzey-2)]">
              {m.ad}
              {m.href === "/yonetim/onay" && count > 0 && <span className="rozet rozet-uyari ml-2">{count}</span>}
              {m.href === "/yonetim/siparis-onay" && siparisSayisi > 0 && <span className="rozet rozet-uyari ml-2">{siparisSayisi}</span>}
            </Link>
          ))}
          <form action="/cikis" method="post" className="md:mt-4">
            <button className="w-full whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium text-[var(--metin-2)] hover:bg-[var(--yuzey-2)]">Çıkış</button>
          </form>
        </nav>
      </aside>
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-4 py-5 md:px-8 md:py-8">{children}</main>
    </div>
  );
}
