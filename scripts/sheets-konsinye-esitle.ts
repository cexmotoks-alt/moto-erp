// Tek seferlik: Google Sheets "Konsinye - BM Motors" ve "Konsinye - Erol" sekmelerinde (18.12.2026)
// BAYİDE KALAN adetlerle uygulamadaki konsinye stoğunu eşitler (uygulamadaki 02.12 devri eskidi).
//  - Fark "sayım" hareketi olarak yazılır (kayıt silinmez). Tabloda olmayan konsinye 0'a çekilir.
//  - Depo stoğu DEĞİŞMEZ (depo zaten Stok Takibi'ndeki fiziki sayıyla eşitlendi).
//  - Fiyat: her bayi-ürün için tablodaki fiyat saklanır (bayi_urun_fiyatlari). Aynı üründe farklı fiyatlı
//    satırlar varsa ortalama alınır, böylece toplam değer tablodakiyle aynı çıkar.
//  - Stok Takibi'nde olmayan ürün (Balaklava) aktarılmaz, raporda gösterilir.
// Kullanım: önizleme → npx tsx scripts/sheets-konsinye-esitle.ts   ·   uygula → ... --onaylandi
import { createClient } from "@supabase/supabase-js";

// [bayi kodu, tablodaki ürün adı, uygulamadaki ürün kodu (null = uygulamada yok), bayide kalan adet, birim fiyat €]
const SATIRLAR: [string, string, string | null, number, number][] = [
  // BM Motors (MUS-012) — sadece "Bayide Kalan Adet" > 0 olan satırlar
  ["MUS-012", "Korse", "114", 3, 5],
  ["MUS-012", "İçlik", "113", 3, 12.5],
  ["MUS-012", "Eldiven", "111", 2, 22.5],
  ["MUS-012", "Sis Farı", "106", 3, 12],
  ["MUS-012", "Buf", "105", 7, 4],
  ["MUS-012", "Dizlik", "110", 4, 15],
  ["MUS-012", "Silecek", "115", 10, 2],
  ["MUS-012", "Ampul", "107", 4, 2.5],
  ["MUS-012", "Kask-2", "121", 1, 40],
  ["MUS-012", "Kask", "109", 1, 80],
  ["MUS-012", "Yağmurluk", "120", 3, 22.5],
  ["MUS-012", "Kılıflı Telefon Tutucu", "122", 2, 7.5],
  ["MUS-012", "Kılıflı Telefon Tutucu", "122", 3, 7.5],
  ["MUS-012", "Elcik Koruma-2", "133", 1, 15],
  ["MUS-012", "Kask", "109", 3, 80],
  ["MUS-012", "İntercom", "101", 5, 22.5],
  ["MUS-012", "4'lü Koruma Seti", "137", 2, 27.5],
  ["MUS-012", "PCX Diz Örtüsü", "116", 1, 30],
  ["MUS-012", "Elcik Isıtma", "104", 2, 22.5],
  ["MUS-012", "Kılıflı Telefon Tutucu", "122", 5, 7.5],
  ["MUS-012", "Elcik Isıtma", "104", 5, 25],
  ["MUS-012", "Balaklava", null, 5, 4],
  ["MUS-012", "Manet", "123", 5, 3.5],
  ["MUS-012", "Sekiz Kollu Telefon Tutucu", "135", 5, 20],
  ["MUS-012", "Şapkalı Telefon Tutucu", "134", 1, 17.5],
  ["MUS-012", "Şapkalı Telefon Tutucu", "134", 4, 17.5],
  ["MUS-012", "Sekiz Kollu Telefon Tutucu", "135", 1, 20],
  ["MUS-012", "Yağmurluk", "120", 1, 22.5],
  ["MUS-012", "Elcik Isıtma", "104", 5, 25],
  // Moto Erol (MUS-013)
  ["MUS-013", "Buf", "105", 4, 4],
  ["MUS-013", "İçlik", "113", 3, 12.5],
  ["MUS-013", "Korse", "114", 3, 5],
  ["MUS-013", "Eldiven", "111", 1, 20],
  ["MUS-013", "Dizlik", "110", 2, 10],
  ["MUS-013", "Telefon tutucu", "108", 1, 20],
  ["MUS-013", "Yağmurluk", "120", 2, 22.5],
];
// Tablodaki özetler (kontrol için)
const TABLO_OZET: Record<string, { adet: number; deger: number }> = { "MUS-012": { adet: 97, deger: 1529 }, "MUS-013": { adet: 16, deger: 173.5 } };
// Kullanıcının belirlediği güncel fiyatlar (tablo fiyatının yerine geçer; 18.12.2026)
const YENI_FIYAT: Record<string, number> = { "MUS-012|104": 25 }; // BM Motors · Elcik Isıtma
const NOT = "Sheets konsinye eşitleme 18.12.2026";
const uygula = process.argv.includes("--onaylandi");
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const yuvarla = (n: number) => Math.round(n * 100) / 100;

const { data: bayiler, error: e1 } = await db.from("musteriler").select("id, kod, ad").in("kod", Object.keys(TABLO_OZET));
if (e1) throw e1;
const kodlar = [...new Set(SATIRLAR.map((s) => s[2]).filter(Boolean))] as string[];
const { data: urunler, error: e2 } = await db.from("urunler").select("id, kod, ad_tr").in("kod", kodlar);
if (e2) throw e2;
const { data: mevcut, error: e3 } = await db.from("konsinye_durumu").select("musteri_id, urun_id, adet");
if (e3) throw e3;

const bayi = new Map((bayiler ?? []).map((b) => [b.kod, b]));
const urun = new Map((urunler ?? []).map((u) => [u.kod, u]));
for (const k of kodlar) if (!urun.has(k)) throw new Error(`DURDU: uygulamada ${k} kodlu ürün yok`);
for (const k of Object.keys(TABLO_OZET)) if (!bayi.has(k)) throw new Error(`DURDU: uygulamada ${k} bayisi yok`);

// bayi + ürün bazında topla
type Kalem = { bayi: string; kod: string; ad: string; adet: number; deger: number };
const top = new Map<string, Kalem>();
const atlanan: string[] = [];
for (const [b, ad, kod, adet, fiyat] of SATIRLAR) {
  if (!kod) { atlanan.push(`${bayi.get(b)!.ad}: ${ad} ${adet} adet × ${fiyat} € (Stok Takibi'nde yok)`); continue; }
  const k = `${b}|${kod}`;
  const x = top.get(k) ?? { bayi: b, kod, ad: urun.get(kod)!.ad_tr, adet: 0, deger: 0 };
  x.adet += adet; x.deger += adet * fiyat;
  top.set(k, x);
}

let hata = false;
type Hareket = { musteri_id: string; urun_id: string; fark: number };
const hareket: Hareket[] = [];
for (const b of Object.keys(TABLO_OZET)) {
  const m = bayi.get(b)!;
  const satir = [...top.values()].filter((x) => x.bayi === b);
  console.log(`\n${m.ad} (${b})          tablo adet × fiyat = değer   | uygulamada → olacak`);
  for (const x of satir) {
    const uid = urun.get(x.kod)!.id;
    const zaten = (mevcut ?? []).find((k) => k.musteri_id === m.id && k.urun_id === uid)?.adet ?? 0;
    if (x.adet !== zaten) hareket.push({ musteri_id: m.id, urun_id: uid, fark: x.adet - zaten });
    const yf = YENI_FIYAT[`${b}|${x.kod}`];
    console.log(`  ${x.ad.padEnd(27)} ${String(x.adet).padStart(3)} × ${yuvarla(x.deger / x.adet).toFixed(2).padStart(6)} € = ${yuvarla(x.deger).toFixed(2).padStart(7)} €${yf !== undefined ? ` → yeni fiyat ${yf.toFixed(2)} € (${(yf * x.adet).toFixed(2)} €)` : ""}  | ${String(zaten).padStart(3)} → ${x.adet}${x.adet === zaten ? "" : `  (${x.adet - zaten > 0 ? "+" : ""}${x.adet - zaten})`}`);
  }
  // uygulamada olup tabloda kalmayanlar → 0
  for (const k of (mevcut ?? []).filter((k) => k.musteri_id === m.id && !satir.some((x) => urun.get(x.kod)!.id === k.urun_id))) {
    hareket.push({ musteri_id: m.id, urun_id: k.urun_id, fark: -k.adet });
    const { data } = await db.from("urunler").select("ad_tr").eq("id", k.urun_id).single();
    console.log(`  ${(data?.ad_tr ?? "?").padEnd(27)}   0 (tabloda kalmamış)                     | ${String(k.adet).padStart(3)} → 0  (${-k.adet})`);
  }
  const adet = satir.reduce((a, x) => a + x.adet, 0);
  const deger = yuvarla(satir.reduce((a, x) => a + x.deger, 0));
  const ozet = TABLO_OZET[b];
  const atl = SATIRLAR.filter((s) => s[0] === b && !s[2]).reduce((a, s) => [a[0] + s[3], a[1] + s[3] * s[4]], [0, 0]);
  console.log(`  TOPLAM ${adet} adet · ${deger.toFixed(2)} €  | tablo: ${ozet.adet} adet · ${ozet.deger.toFixed(2)} €` +
    (atl[0] ? ` (aktarılmayan ${atl[0]} adet · ${atl[1].toFixed(2)} € dahil)` : ""));
  if (adet + atl[0] !== ozet.adet || yuvarla(deger + atl[1]) !== ozet.deger) { console.log("  ✗ TABLO TOPLAMI TUTMUYOR"); hata = true; }
}
if (atlanan.length) { console.log("\nAKTARILMAYAN:"); atlanan.forEach((a) => console.log("  " + a)); }
const yeniDeger = (b: string) => yuvarla([...top.values()].filter((x) => x.bayi === b).reduce((a, x) => a + (YENI_FIYAT[`${b}|${x.kod}`] ?? x.deger / x.adet) * x.adet, 0));
for (const b of Object.keys(TABLO_OZET)) console.log(`${bayi.get(b)!.ad}: uygulamadaki konsinye değeri ${yeniDeger(b).toFixed(2)} €`);
console.log(`\n${hareket.length} konsinye düzeltmesi · ${top.size} bayi-ürün fiyatı. Depo stoğu değişmez.`);
if (hata) { console.log("\nDURDU: tablo toplamı tutmadı — hiçbir şey yazılmadı."); process.exit(1); }
if (!uygula) { console.log("\nÖNİZLEME — hiçbir şey yazılmadı. Uygulamak için --onaylandi"); process.exit(0); }

const kalemler = [...top.values()];
const { error: e4 } = await db.from("bayi_urun_fiyatlari").upsert(kalemler.map((x) => ({
  musteri_id: bayi.get(x.bayi)!.id, urun_id: urun.get(x.kod)!.id, fiyat_eur: YENI_FIYAT[`${x.bayi}|${x.kod}`] ?? yuvarla(x.deger / x.adet), aciklama: NOT,
})), { onConflict: "musteri_id,urun_id" });
if (e4) throw e4;
if (hareket.length) {
  const { error: e5 } = await db.from("stok_hareketleri").insert(hareket.map((h) => ({
    urun_id: h.urun_id, tur: "sayim", depo_degisim: 0, konsinye_degisim: h.fark, musteri_id: h.musteri_id, aciklama: NOT,
  })));
  if (e5) throw e5;
}
console.log("\nUYGULANDI.");
