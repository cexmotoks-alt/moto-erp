// Duman testi: her rolle giriş yapar, sayfaları gezer, hata arar, ekran görüntüsü alır.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const URL = process.env.APP_URL ?? "http://127.0.0.1:3000";
const CIKTI = process.env.CIKTI ?? "/tmp";
const sonuc = [];
const kontrol = (ad, kosul, ek = "") => { sonuc.push(`${kosul ? "✓" : "✗"} ${ad}${ek ? " — " + ek : ""}`); if (!kosul) process.exitCode = 1; };

async function giris(sayfa, email, sifre) {
  await sayfa.goto(`${URL}/giris`);
  await sayfa.fill('input[name="email"]', email);
  await sayfa.fill('input[name="sifre"]', sifre);
  await Promise.all([sayfa.waitForURL((u) => !u.pathname.startsWith("/giris") && u.pathname !== "/"), sayfa.click('button[type="submit"]')]);
}

const tarayici = await chromium.launch();
process.on('exit', () => { if (!sonuc.at(-1)?.includes('JS hatası')) console.log(sonuc.join('\n')); });
const ctx = await tarayici.newContext({ viewport: { width: 1280, height: 900 } });
const s = await ctx.newPage();
const hatalar = [];
s.on("pageerror", (e) => hatalar.push(e.message));

// --- Mağaza (girişsiz) ---
{
  const r = await s.goto(URL + "/");
  const metin = await s.textContent("body");
  kontrol("mağaza girişsiz açılır", r.status() === 200 && /Pagesa në dorëzim|Kapıda ödeme/.test(metin), `HTTP ${r.status()}`);
  kontrol("mağazada bayi girişi bağlantısı var", await s.locator('a[href="/giris"]').count() > 0);
  kontrol("mağazada maliyet/toptan bilgisi yok", !/maliyet|toptan fiyat|kosto/i.test(metin));
  const sepet = await s.goto(URL + "/sepet");
  kontrol("sepet sayfası açılır", sepet.status() === 200);
}

// --- Yönetici ---
await giris(s, "yonetici@demo.local", "DemoYonetici-2026");
kontrol("yönetici girişte panoya yönlendi", s.url().endsWith("/yonetim"), s.url());
for (const yol of ["/yonetim", "/yonetim/onay", "/yonetim/perakende", "/yonetim/urunler", "/yonetim/kategoriler", "/yonetim/stok", "/yonetim/satin-alma", "/yonetim/tedarikciler", "/yonetim/satis", "/yonetim/musteriler", "/yonetim/finans", "/yonetim/kullanicilar"]) {
  const r = await s.goto(URL + yol);
  const metin = await s.textContent("body");
  kontrol(`yönetici ${yol}`, r.status() === 200 && !/Application error|Unhandled Runtime Error|Internal Server Error/.test(metin), `HTTP ${r.status()}`);
}
await s.goto(`${URL}/yonetim`); await s.screenshot({ path: `${CIKTI}/pano.png`, fullPage: true });
await s.goto(`${URL}/yonetim/urunler`); await s.screenshot({ path: `${CIKTI}/urunler.png`, fullPage: true });

// Görselsiz ürün satışa açılamaz (Statör)
await s.goto(`${URL}/yonetim/urunler?filtre=gorselsiz`);
await s.click("text=Statör GY6 150");
await s.click("button:has-text('Satışa aç')");
kontrol("görselsiz ürün satışa açılamadı", (await s.textContent(".bildirim-hata") ?? "").includes("Görseli olmayan ürün"));

// Satış gir → stok düşer
await s.goto(`${URL}/yonetim/stok`);
const satir = s.locator("tr", { hasText: "Kayış GY6 150" }).first();
const onceDepo = Number(await satir.locator("td").nth(2).textContent());
await s.goto(`${URL}/yonetim/satis`);
const kayisDeger = await s.locator('select[name="urun_0"] option', { hasText: "Kayış GY6 150" }).first().getAttribute("value");
await s.selectOption('select[name="urun_0"]', kayisDeger);
await s.fill('input[name="adet_0"]', "2");
await s.fill('input[name="fiyat_0"]', "12");
await s.click("button:has-text('Satışı kaydet')");
kontrol("satış kaydedildi", (await s.textContent(".bildirim-ok") ?? "").includes("Satış kaydedildi"), await s.textContent(".bildirim").catch(() => ""));
await s.goto(`${URL}/yonetim/stok`);
const sonraDepo = Number(await s.locator("tr", { hasText: "Kayış GY6 150" }).first().locator("td").nth(2).textContent());
kontrol("satış sonrası depo stoğu 2 azaldı", sonraDepo === onceDepo - 2, `${onceDepo} → ${sonraDepo}`);

// Stoktan fazla satış reddedilir
await s.goto(`${URL}/yonetim/satis`);
await s.selectOption('select[name="urun_0"]', kayisDeger);
await s.fill('input[name="adet_0"]', "9999");
await s.fill('input[name="fiyat_0"]', "12");
await s.click("button:has-text('Satışı kaydet')");
kontrol("stoktan fazla satış reddedildi", (await s.textContent(".bildirim-hata") ?? "").includes("STOK YETERSİZ"));

// Onay kuyruğundaki ajan taslağını onayla
await s.goto(`${URL}/yonetim/onay`);
await s.screenshot({ path: `${CIKTI}/onay.png`, fullPage: true });
await s.click("button[value=onay]");
kontrol("ajan taslağı onaylandı", (await s.textContent(".bildirim-ok") ?? "").includes("Onaylandı"));

// Mal kabul: yoldaki karma sevkiyat
await s.goto(`${URL}/yonetim/satin-alma`);
await s.click("a:has-text('Mal geldi')");
await s.fill('input[name="navlun_eur"]', "60");
await s.screenshot({ path: `${CIKTI}/mal-kabul.png`, fullPage: true });
await s.click("button:has-text('Mal kabul et')");
kontrol("mal kabul edildi", (await s.textContent(".bildirim-ok") ?? "").includes("Mal kabul edildi"), await s.textContent(".bildirim").catch(() => ""));

// Ön hesap
await s.goto(`${URL}/yonetim/satin-alma`);
await s.selectOption('select[name="oh_urun"]', { index: 1 });
await s.fill('input[name="oh_fiyat"]', "500"); await s.fill('input[name="oh_adet"]', "10");
await s.click("button:has-text('Hesapla')");
kontrol("ön-hesap gösterildi", (await s.textContent("body")).includes("Ödeme sonrası kasa"));
await ctx.clearCookies();

// --- Ortak ---
await giris(s, "ortak@demo.local", "DemoOrtak-2026");
kontrol("ortak panoyu görür", s.url().endsWith("/yonetim"));
kontrol("ortak menüsünde tedarikçi yok", !(await s.textContent("nav")).includes("Tedarikçiler"));
await s.goto(`${URL}/yonetim/tedarikciler`);
kontrol("ortak tedarikçi sayfasına giremez", s.url().includes("/yetkisiz"), s.url());
await s.goto(`${URL}/yonetim/satis`);
kontrol("ortak satış formu görmez", !(await s.textContent("body")).includes("Satışı kaydet"));
await ctx.clearCookies();

// --- Bayi: yönetim paneline giremez ---
await giris(s, "bayi@demo.local", "DemoBayi-2026");
await s.waitForLoadState("networkidle").catch(() => {});
await s.goto(`${URL}/yonetim`).catch(() => s.waitForURL(/yetkisiz/));
kontrol("bayi yönetime giremez", s.url().includes("/yetkisiz"), s.url());
await s.goto(`${URL}/bayi`);
const katalog = await s.textContent("main");
kontrol("bayi kataloğu Arnavutça açılır", katalog.includes("Katalogu") && katalog.includes("Ngrohëse doreze"));
kontrol("bayi indirimli fiyatı görür (30 € → 24 €)", katalog.includes("24,00"));
kontrol("bayi görselsiz ürünü görmez", !katalog.includes("Statori"));
kontrol("bayi maliyet görmez", !/maliyet|kosto/i.test(katalog));
await s.screenshot({ path: `${CIKTI}/bayi-katalog.png`, fullPage: true });
kontrol("katalogda kısa açıklama görünür", katalog.includes("3 nivele ngrohjeje"));
await s.click("article:has-text('Ngrohëse doreze') h2 a");
await s.waitForURL(/\/bayi\/urun\//);
const detay = await s.textContent("main");
kontrol("ürün sayfası: büyük görsel + açıklama + fiyat", (await s.locator("main img").count()) > 0 && detay.includes("Përshkrimi") && detay.includes("12V, 3 nivele ngrohjeje.") && detay.includes("24,00"));
kontrol("ürün sayfasında maliyet yok", !/maliyet|kosto/i.test(detay));
await s.screenshot({ path: `${CIKTI}/bayi-urun.png`, fullPage: true });
await s.goto(`${URL}/bayi`);
const kart = s.locator("article", { hasText: "Ngrohëse doreze" });
await kart.locator("input").fill("2");
await kart.locator("button:has-text('Shto në shportë')").click();
kontrol("bayi sepetinde 2 adet", (await s.textContent("header")).includes("2"));
await s.goto(`${URL}/bayi/sepet`);
kontrol("bayi sepet sayfasında ürün ve indirimli fiyat", (await s.textContent("main")).includes("Ngrohëse doreze") && (await s.textContent("main")).includes("48,00"));
await s.click("button:has-text('Dërgo porosinë')");
await s.waitForURL(/siparislerim/);
kontrol("bayi siparişi gönderildi", (await s.textContent(".bildirim-ok") ?? "").includes("BSP-"));
kontrol("sipariş 'Në pritje' görünüyor", (await s.textContent("main")).includes("Në pritje"));
await s.goto(`${URL}/bayi/hesabim`);
const once = (await s.textContent("main"));
await Promise.all([s.waitForURL(`${URL}/bayi`), s.click("button[aria-label='Gjuha / Dil']")]);
await s.goto(`${URL}/bayi/hesabim`);
kontrol("dil Türkçeye geçer", (await s.textContent("main")).includes("Konsinyedeki mallar"));
await ctx.clearCookies();
await giris(s, "yonetici@demo.local", "DemoYonetici-2026");
await s.goto(`${URL}/yonetim/onay`);
kontrol("bayi siparişi görsellerin olduğu onay kuyruğunda görünmez", await s.locator("li", { hasText: "BSP-" }).count() === 0);
await s.goto(`${URL}/yonetim/siparis-onay`);
const bayiIs = s.locator("li", { hasText: "BSP-" });
kontrol("bayi siparişi Sipariş onay bölümünde", await bayiIs.count() === 1);
await bayiIs.locator("button[value=onay]").click();
kontrol("yönetici bayi siparişini onayladı", (await s.textContent(".bildirim-ok") ?? "").includes("onaylandı"));
await ctx.clearCookies();
await giris(s, "bayi@demo.local", "DemoBayi-2026");
await s.goto(`${URL}/bayi/siparislerim`);
kontrol("bayi onayı görür", (await s.textContent("main")).includes("E konfirmuar"));
await s.goto(`${URL}/bayi/hesabim`);
await s.screenshot({ path: `${CIKTI}/bayi-hesap.png`, fullPage: true });

// Telefon görünümü
const tel = await tarayici.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const t = await tel.newPage();
await giris(t, "yonetici@demo.local", "DemoYonetici-2026");
await t.goto(`${URL}/yonetim/urunler`);
const tasma = await t.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
kontrol("telefonda yatay taşma yok", !tasma);
await t.screenshot({ path: `${CIKTI}/telefon-urunler.png` });

// Meta katalog feed: anahtarsız 401, anahtarla sadece satıştaki ürünler, maliyet yok
const feedIstek = (await tarayici.newContext()).request;
const yetkisizFeed = await feedIstek.get(`${URL}/feed/meta`);
kontrol("feed anahtarsız açılmaz", yetkisizFeed.status() === 401);
const anahtar = process.env.FEED_ANAHTARI;
if (anahtar) {
  const r = await feedIstek.get(`${URL}/feed/meta?anahtar=${anahtar}`);
  const govde = await r.text();
  kontrol("feed CSV döner", r.status() === 200 && govde.startsWith("id,title"));
  kontrol("feed görselsiz ürünü içermez", !govde.includes("YP-005"));
  kontrol("feed maliyet içermez", !/maliyet|cost/i.test(govde));
}
kontrol("tarayıcı JS hatası yok", hatalar.length === 0, hatalar.join(" | "));
console.log(sonuc.join("\n"));
await tarayici.close();
