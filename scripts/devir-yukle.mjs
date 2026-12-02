/**
 * Excel devri (02.12.2026) — tek seferlik açılış yüklemesi.
 * Girdi: plan.json (Excel'den kodla çıkarılmış: ürünler, stok, maliyet, konsinye, veresiye, kasa).
 * Sadece BOŞ veritabanına yükler (ürün varsa durur). Her adım iş kurallarındaki fonksiyonlarla yapılır
 * (acilis_stogu, konsinye_gonder, kasa_hareketi_ekle), yani stok ve kasa kuralları atlanmaz.
 *
 *   Önizleme (yazmaz):   node scripts/devir-yukle.mjs plan.json
 *   Yerel test:          node scripts/devir-yukle.mjs plan.json --pg postgresql://... --onaylandi
 *   Canlı:               NODE_USE_ENV_PROXY=1 node scripts/devir-yukle.mjs plan.json --onaylandi
 */
import { readFileSync } from "node:fs";

const [dosya, ...arg] = process.argv.slice(2);
const pgUrl = arg.includes("--pg") ? arg[arg.indexOf("--pg") + 1] : null;
const yaz = arg.includes("--onaylandi");
const plan = JSON.parse(readFileSync(dosya, "utf8"));
const TARIH = "2026-12-02";
const NOT = "Devir: Excel 02.12.2026";

// ---------- Müşteriler (kodlar eski sistemle aynı) ----------
const MUSTERILER = [
  ["MUS-001", "Ceycey"], ["MUS-002", "Derviş Güleç"], ["MUS-003", "Janberk"], ["MUS-004", "Oben"], ["MUS-005", "Şahin Baş"],
  ["MUS-006", "TCG"], ["MUS-007", "Yasin Adana"], ["MUS-008", "Şerif"], ["MUS-009", "AGNESA"], ["MUS-010", "İskender"],
  ["MUS-011", "BM Mehmet"], ["MUS-012", "BM Motors", "bayi"], ["MUS-013", "Moto Erol", "bayi"], ["MUS-015", "Hostel 8"],
  ["MUS-016", "Ünal Topçu"], ["MUS-017", "Furkan abi"], ["MUS-018", "Mete"], ["MUS-019", "+383 44 375 248"],
];
const BAYI_LIMIT = { "BM Motors": 2000, "Moto Erol": 1000 }; // kullanıcı kararı 02.12.2026
const KATEGORI_SQ = { "Elektronik": "Elektronikë", "Motor aksesuarı": "Aksesorë motori", "Giyim ve yağmurluk": "Veshje dhe mushama", "Kask": "Helmeta", "Koruma": "Mbrojtëse" };
const KURLAR = [{ tarih: "2026-11-26", para: "TRY", eur_karsiligi: 55.7895, kaynak: "bozdurma", aciklama: "Son gerçek bozdurma (26.11.2026)" }];
const ODEMELER = [
  { alacakli: "TED-01", tutar: 3000, para: "TRY", kosul: "SONRAKI_ALIM", aciklama: "3 Pcx diz örtüsü borcu — sonraki alımda ödenecek" },
  { alacakli: "Fuat", tutar: 150, para: "TRY", kosul: "SONRAKI_BOZDURMA", aciklama: "Mal ödemesi için alınan borç" },
];

// ---------- Bağlantı (canlı: Supabase REST, test: doğrudan Postgres servis rolüyle) ----------
async function baglan() {
  if (pgUrl) {
    const { default: pg } = await import("pg");
    const c = new pg.Client({ connectionString: pgUrl });
    await c.connect();
    const servis = async (sql, p) => {
      await c.query("begin; set local role service_role; select set_config('request.jwt.claim.role', 'service_role', true)");
      try { const r = await c.query(sql, p); await c.query("commit"); return r.rows; } catch (e) { await c.query("rollback"); throw e; }
    };
    return {
      ekle: async (t, satirlar) => {
        const out = [];
        for (const s of [].concat(satirlar)) {
          const k = Object.keys(s);
          out.push(...await servis(`insert into ${t} (${k.join(",")}) values (${k.map((_, i) => "$" + (i + 1)).join(",")}) returning *`, k.map((x) => s[x])));
        }
        return out;
      },
      rpc: async (ad, a) => {
        const k = Object.keys(a);
        const v = k.map((x) => (a[x] !== null && typeof a[x] === "object" ? JSON.stringify(a[x]) : a[x]));
        return (await servis(`select ${ad}(${k.map((x, i) => `${x} => $${i + 1}`).join(", ")}) as r`, v))[0].r;
      },
      say: async (t) => Number((await servis(`select count(*) n from ${t}`))[0].n),
      sorgu: async (sql) => servis(sql),
      kapat: () => c.end(),
    };
  }
  const { createClient } = await import("@supabase/supabase-js");
  const vekil = (g, a = {}) => { const h = new Headers(a.headers); h.delete("authorization"); return fetch(g, { ...a, headers: h }); };
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: vekil } });
  return {
    ekle: async (t, s) => { const { data, error } = await db.from(t).insert(s).select("*"); if (error) throw new Error(`${t}: ${error.message}`); return data; },
    rpc: async (ad, a) => { const { data, error } = await db.rpc(ad, a); if (error) throw new Error(`${ad}: ${error.message}`); return data; },
    say: async (t) => { const { count, error } = await db.from(t).select("*", { count: "exact" }).limit(1); if (error) throw new Error(error.message); return count; },
    sorgu: null,
    kapat: () => {},
  };
}

// ---------- Önizleme ----------
const urunler = plan.urunler;
const eur = (v) => (v === null || v === undefined ? "—" : Number(v).toFixed(2));
console.log(`Ürün: ${urunler.length} · toplam ${urunler.reduce((s, u) => s + u.toplam, 0)} adet (depo ${urunler.reduce((s, u) => s + u.depo, 0)}, bayide ${urunler.reduce((s, u) => s + u.kons, 0)})`);
console.log(`Stok maliyeti: ${eur(urunler.reduce((s, u) => s + u.toplam * (u.maliyet ?? 0), 0))} €`);
for (const [m, d] of Object.entries(plan.konsinye)) console.log(`Konsinye ${m}: ${Object.values(d).reduce((a, b) => a + b, 0)} adet`);
console.log(`Veresiye (açılış borcu): ${Object.entries(plan.veresiye).map(([k, v]) => `${k} ${v}`).join(", ")} = ${Object.values(plan.veresiye).reduce((a, b) => a + b, 0)} €`);
console.log(`Kasa: ${plan.kasa.TRY} TRY, ${plan.kasa.EUR} EUR · Ödenecek: ${ODEMELER.map((o) => `${o.alacakli} ${o.tutar} ${o.para}`).join(", ")}`);
if (!yaz) { console.log("\nÖNİZLEME — hiçbir şey yazılmadı. Yazmak için --onaylandi"); process.exit(0); }

// ---------- Yükleme ----------
const db = await baglan();
if ((await db.say("urunler")) > 0) throw new Error("DURDU: veritabanında ürün var; devir sadece boş veritabanına yapılır");
const adim = (m) => console.log("✓ " + m);

await db.ekle("kurlar", KURLAR); adim("TRY kuru 55,7895 (26.11.2026 bozdurma)");

const katAdlari = [...new Set(urunler.map((u) => u.kategori).filter(Boolean))];
const kat = new Map((await db.ekle("kategoriler", katAdlari.map((ad, i) => ({ ad_tr: ad, ad_sq: KATEGORI_SQ[ad] ?? "", sira: i + 1 })))).map((k) => [k.ad_tr, k.id]));
adim(`${kat.size} kategori`);

const eklenen = await db.ekle("urunler", urunler.map((u) => ({
  kod: u.kod, ad_tr: u.ad_tr, ad_sq: u.ad_sq, aciklama_tr: u.aciklama_tr, aciklama_sq: u.aciklama_sq,
  kategori_id: kat.get(u.kategori) ?? null, liste_fiyat_eur: u.fiyat, aktif: false,
})));
const urunId = new Map(eklenen.map((u) => [u.kod, u.id]));
const prdId = new Map(urunler.map((u) => [u.prd, urunId.get(u.kod)]));
adim(`${eklenen.length} ürün kartı (satışta değil — fotoğraf yüklenince açılır)`);

let n = 0;
for (const u of urunler) {
  if (u.toplam <= 0) continue;
  if (u.maliyet === null) throw new Error(`${u.kod} ${u.ad_tr}: maliyet yok`);
  await db.rpc("acilis_stogu", { p_urun: urunId.get(u.kod), p_adet: u.toplam, p_birim_maliyet_eur: u.maliyet, p_aciklama: NOT, p_tarih: TARIH });
  n++;
}
adim(`${n} ürüne açılış stoğu`);

const ver = plan.veresiye;
const musteri = new Map((await db.ekle("musteriler", MUSTERILER.map(([kod, ad, tip]) => ({
  kod, ad, tip: tip ?? "perakende", konsinye_limit_eur: BAYI_LIMIT[ad] ?? 0, acilis_borc_eur: ver[ad] ?? 0,
  notlar: ver[ad] ? `${NOT}: açılış borcu ${ver[ad]} €` : "",
})))).map((m) => [m.ad, m.id]));
for (const ad of Object.keys(ver)) if (!musteri.has(ad)) throw new Error(`Veresiye müşterisi listede yok: ${ad}`);
adim(`${musteri.size} müşteri, açılış borcu toplam ${Object.values(ver).reduce((a, b) => a + b, 0)} €`);

for (const [ad, d] of Object.entries(plan.konsinye)) {
  const kalemler = Object.entries(d).map(([prd, adet]) => ({ urun_id: prdId.get(prd), adet }));
  await db.rpc("konsinye_gonder", { p_musteri: musteri.get(ad), p_kalemler: kalemler, p_limit_onay: true, p_aciklama: NOT });
  adim(`${ad}: ${kalemler.reduce((s, k) => s + k.adet, 0)} adet konsinye`);
}

for (const [para, tutar] of Object.entries(plan.kasa)) {
  if (tutar > 0) await db.rpc("kasa_hareketi_ekle", { p_yon: "giris", p_kategori: "sermaye", p_tutar: tutar, p_para: para, p_aciklama: `${NOT}: açılış kasası`, p_tarih: TARIH });
}
adim(`Kasa: ${plan.kasa.TRY} TRY, ${plan.kasa.EUR} EUR`);

await db.ekle("odemeler", ODEMELER); adim(`${ODEMELER.length} bekleyen ödeme`);
await db.kapat();
console.log("\nDevir tamamlandı.");
