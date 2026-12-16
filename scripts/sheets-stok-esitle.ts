// Tek seferlik: Google Sheets "CEX Moto - Kasa ve Stok (GÜNCEL)" › Stok Takibi (16.12.2026) ile
// Supabase ürün listesini ve DEPO stoğunu eşitler.
//  - Stoğu olan 34 ürün: yoksa eklenir (pasif), liste fiyatı tablodakiyle eşitlenir, depo = tablodaki "Depodaki Fiziki Stok" (eksi ise 0).
//  - Diğer tüm ürünler: pasife alınır; depo ve konsinye stokları 0'a çekilir (sayım hareketi, kayıt silinmez).
//  - Konsinye stoğu bu 34 ürün için DEĞİŞMEZ (bayi bazında ayrıca eşitlenecek).
//  - Tedarikçi ve maliyet bilgisi taşınmaz.
// Kullanım: önizleme  → npx tsx scripts/sheets-stok-esitle.ts
//           uygula    → npx tsx scripts/sheets-stok-esitle.ts --onaylandi
import { createClient } from "@supabase/supabase-js";

// [tablodaki PRD kodu, ad, depodaki fiziki stok, liste fiyatı € (yoksa null)]
// Supabase'deki eski kayıtlar PRD-0NN için kod '1NN' ile tutuluyor (ör. PRD-009 → 109). Eşleştirme koda göredir.
const TABLO: [string, string, number, number | null][] = [
  ["PRD-001", "İntercom", 3, 30],
  ["PRD-002", "Diz Örtüsü", 5, 30],
  ["PRD-003", "Elcik Koruma", 2, 20],
  ["PRD-004", "Elcik Isıtma", 10, 30],
  ["PRD-005", "Buf", 76, 5],
  ["PRD-006", "Sis Farı", 4, 20],
  ["PRD-007", "Ampul", 16, 5],
  ["PRD-008", "Telefon Tutucu", 0, 25],
  ["PRD-009", "Kask", -1, 85],
  ["PRD-010", "Dizlik", 18, 20],
  ["PRD-011", "Eldiven", 4, 25],
  ["PRD-012", "Kamera", 2, 50],
  ["PRD-013", "İçlik", 10, 15],
  ["PRD-014", "Korse", 7, 10],
  ["PRD-015", "Silecek", 40, 3],
  ["PRD-016", "Pcx diz örtüsü", 4, 30],
  ["PRD-017", "Jumpstarter", 1, 100],
  ["PRD-018", "Çizme", 14, 25],
  ["PRD-020", "Yağmurluk", 4, 30],
  ["PRD-021", "Kask-2", 2, 50],
  ["PRD-022", "Kılıflı Telefon Tutucu", 9, 10],
  ["PRD-023", "Manet", 15, null],
  ["PRD-024", "Çakmak", 1000, null],
  ["PRD-025", "Çakmak Kılıfı", 1000, null],
  ["PRD-033", "Elcik Koruma-2", 2, 20],
  ["PRD-034", "Şapkalı Telefon Tutucu", 4, 30],
  ["PRD-035", "Sekiz Kollu Telefon Tutucu", 1, 25],
  ["PRD-036", "Anahtarlık", 500, null],
  ["PRD-037", "4'lü Koruma Seti", 8, 30],
  ["PRD-038", "Yünlü Dizlik", 1, 40],
  ["PRD-039", "Korumalı Yünlü Dizlik", 1, 50],
  ["PRD-040", "İntercom Eşleşmeli", 10, 30],
  ["PRD-043", "Yiben Kask", 2, 85],
  ["PRD-044", "Boyama Seti", 10, null],
];
const NOT = "Sheets eşitleme 16.12.2026";
const uygula = process.argv.includes("--onaylandi");

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

async function hepsi<T>(tablo: string, sec: string): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await db.from(tablo).select(sec).range(i, i + 999);
    if (error) throw error;
    out.push(...(data as T[]));
    if (data.length < 1000) return out;
  }
}

type Stok = { urun_id: string; kod: string; ad_tr: string; aktif: boolean; liste_fiyat_eur: number | null; depo: number; konsinye: number };
type Kons = { musteri_id: string; urun_id: string; adet: number };

const stok = await hepsi<Stok>("stok_durumu", "urun_id,kod,ad_tr,aktif,liste_fiyat_eur,depo,konsinye");
const kons = await hepsi<Kons>("konsinye_durumu", "musteri_id,urun_id,adet");
const kodIle = new Map(stok.map((s) => [s.kod, s]));

const satirlar: string[] = [];
const tutulan = new Set<string>();
const yeni: { kod: string | null; ad: string; depo: number; fiyat: number | null }[] = [];
const hareket: { urun_id: string; depo_degisim: number; konsinye_degisim: number; musteri_id: string | null; ad: string }[] = [];
const guncelle: { id: string; alan: Record<string, unknown> }[] = [];

for (const [prd, ad, depoTablo, fiyat] of TABLO) {
  const hedef = Math.max(0, depoTablo);
  const eskiKod = "1" + prd.slice(-2);
  // Eski kayıtlar 101–142 arasında; 143 ve sonrası katalog ürünleri, eşleştirilmez.
  const s = Number(prd.slice(-3)) <= 42 ? kodIle.get(eskiKod) : undefined;
  if (!s) {
    // Eski kod boştaysa onu kullan (123, 124 ...); doluysa otomatik kod verilir.
    const kod = Number(prd.slice(-3)) <= 42 && !stok.some((x) => x.kod === eskiKod) ? eskiKod : null;
    yeni.push({ kod, ad, depo: hedef, fiyat });
    satirlar.push(`${prd} YENİ  | ${ad.padEnd(26)} | depo 0 → ${hedef} | fiyat ${fiyat ?? "satışta girilecek"}`);
    continue;
  }
  tutulan.add(s.urun_id);
  const fark = hedef - s.depo;
  if (fark !== 0) hareket.push({ urun_id: s.urun_id, depo_degisim: fark, konsinye_degisim: 0, musteri_id: null, ad });
  const alan: Record<string, unknown> = {};
  const notlar: string[] = [];
  if (s.ad_tr !== ad) { alan.ad_tr = ad; notlar.push(`ad "${s.ad_tr}" → "${ad}"`); }
  if (fiyat !== null && Number(s.liste_fiyat_eur) !== fiyat) { alan.liste_fiyat_eur = fiyat; notlar.push(`fiyat ${s.liste_fiyat_eur ?? "yok"} → ${fiyat}`); }
  if (Object.keys(alan).length) guncelle.push({ id: s.urun_id, alan });
  satirlar.push(`${prd} VAR   | ${ad.padEnd(26)} | depo ${s.depo} → ${hedef}${depoTablo < 0 ? " (tabloda " + depoTablo + ")" : ""}` +
    (notlar.length ? " | " + notlar.join(" | ") : ""));
}

const digerleri = stok.filter((s) => !tutulan.has(s.urun_id));
let pasif = 0, depoSifir = 0, depoAdet = 0, konsSifir = 0;
for (const s of digerleri) {
  if (s.aktif) pasif++;
  if (s.depo !== 0) { hareket.push({ urun_id: s.urun_id, depo_degisim: -s.depo, konsinye_degisim: 0, musteri_id: null, ad: s.ad_tr }); depoSifir++; depoAdet += s.depo; }
}
for (const k of kons.filter((k) => !tutulan.has(k.urun_id) && k.adet !== 0)) {
  hareket.push({ urun_id: k.urun_id, depo_degisim: 0, konsinye_degisim: -k.adet, musteri_id: k.musteri_id, ad: "" });
  konsSifir++;
}

console.log("STOKTAKİ 34 ÜRÜN (tablo = doğru kaynak)");
satirlar.forEach((l) => console.log("  " + l));
console.log(`\nDİĞER ${digerleri.length} ÜRÜN`);
console.log(`  pasife alınacak (şu an aktif): ${pasif}`);
console.log(`  depo stoğu 0'a çekilecek: ${depoSifir} ürün, toplam ${depoAdet} adet`);
console.log(`  konsinye stoğu 0'a çekilecek: ${konsSifir} bayi-ürün satırı`);
console.log(`\nToplam: ${yeni.length} yeni ürün · ${guncelle.length} ad/fiyat düzeltme · ${hareket.length + yeni.filter((y) => y.depo > 0).length} sayım hareketi`);

if (!uygula) { console.log("\nÖNİZLEME — hiçbir şey yazılmadı. Uygulamak için --onaylandi"); process.exit(0); }

for (const y of yeni) {
  const { data, error } = await db.from("urunler").insert({ ...(y.kod ? { kod: y.kod } : {}), ad_tr: y.ad, liste_fiyat_eur: y.fiyat, aktif: false }).select("id").single();
  if (error) throw error;
  if (y.depo > 0) hareket.push({ urun_id: data.id, depo_degisim: y.depo, konsinye_degisim: 0, musteri_id: null, ad: y.ad });
}
for (const g of guncelle) {
  const { error } = await db.from("urunler").update(g.alan).eq("id", g.id);
  if (error) throw error;
}
// Önce artışlar, sonra azalışlar (stok eksiye düşmesin diye)
hareket.sort((a, b) => (b.depo_degisim + b.konsinye_degisim) - (a.depo_degisim + a.konsinye_degisim));
for (let i = 0; i < hareket.length; i += 200) {
  const { error } = await db.from("stok_hareketleri").insert(hareket.slice(i, i + 200).map((h) => ({
    urun_id: h.urun_id, tur: "sayim", depo_degisim: h.depo_degisim, konsinye_degisim: h.konsinye_degisim,
    musteri_id: h.musteri_id, aciklama: NOT,
  })));
  if (error) throw error;
}
const ids = digerleri.filter((s) => s.aktif).map((s) => s.urun_id);
for (let i = 0; i < ids.length; i += 200) {
  const { error } = await db.from("urunler").update({ aktif: false }).in("id", ids.slice(i, i + 200));
  if (error) throw error;
}
console.log("\nUYGULANDI.");
