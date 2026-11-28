/**
 * BOŞ veritabanına SAHTE demo verisi yükler (geliştirme ve son test için).
 * Gerçek işletme verisi değildir; canlıya geçmeden önce `npx supabase db reset` ile silinir.
 *   npx tsx scripts/demo-yukle.ts
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
if (!url || !key) throw new Error(".env.local yüklenmeli: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY");
if (!/127\.0\.0\.1|localhost/.test(url) && process.env.DEMO_UZAK !== "evet") {
  throw new Error("Güvenlik: demo veri sadece yerel veritabanına yüklenir (uzak için DEMO_UZAK=evet)");
}
const db = createClient(url, key, { auth: { persistSession: false } });

async function rpc<T = unknown>(ad: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(ad, args);
  if (error) throw new Error(`${ad}: ${error.message}`);
  return data as T;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Satir = Record<string, any>;
async function ekle(tablo: string, veri: Satir | Satir[]): Promise<(Satir & { id: string; kod?: string })[]> {
  const { data, error } = await db.from(tablo).insert(veri as never).select("*");
  if (error) throw new Error(`${tablo}: ${error.message}`);
  return data as (Satir & { id: string; kod?: string })[];
}

export const DEMO_KULLANICILAR = {
  yonetici: { email: "yonetici@demo.local", sifre: "DemoYonetici-2026", ad: "Demo Yönetici" },
  ortak: { email: "ortak@demo.local", sifre: "DemoOrtak-2026", ad: "Demo Ortak" },
  bayi: { email: "bayi@demo.local", sifre: "DemoBayi-2026", ad: "Demo Bayi Kullanıcısı" },
};

async function kullanici(k: { email: string; sifre: string; ad: string }) {
  const { data, error } = await db.auth.admin.createUser({ email: k.email, password: k.sifre, email_confirm: true, user_metadata: { ad: k.ad } });
  if (error) throw new Error(`kullanıcı ${k.email}: ${error.message}`);
  return data.user.id;
}

async function main() {
  const { count } = await db.from("urunler").select("id", { count: "exact", head: true });
  if ((count ?? 0) > 0) throw new Error("Veritabanı boş değil. Önce: npx supabase db reset");

  // Kullanıcılar (ilk oluşturulan otomatik yönetici olur)
  const yon = await kullanici(DEMO_KULLANICILAR.yonetici);
  await db.from("profiller").update({ ad: DEMO_KULLANICILAR.yonetici.ad }).eq("id", yon);

  // Kurlar
  await ekle("kurlar", [{ para: "TRY", eur_karsiligi: 55.9, kaynak: "bozdurma", tarih: "2026-11-01" }, { para: "USD", eur_karsiligi: 1.08, kaynak: "elle", tarih: "2026-11-01" }]);

  // Kategori ağacı
  const kat = async (ad_tr: string, ad_sq: string, ust_id: string | null = null, ek: Record<string, unknown> = {}) =>
    (await ekle("kategoriler", { ad_tr, ad_sq, ust_id, ...ek }))[0].id;
  const aks = await kat("Aksesuar", "Aksesorë", null, { gumruk_tr: 0, gumruk_diger: 0.1, kdv_orani: 0.18 });
  const elcik = await kat("Elcik ve gidon", "Doreza dhe timon", aks);
  const tutucu = await kat("Telefon tutucu", "Mbajtëse telefoni", aks);
  const ekip = await kat("Sürücü ekipmanı", "Pajisje për motoristë", null, { gumruk_tr: 0, gumruk_diger: 0.1, kdv_orani: 0.18, belge_gerekli: true });
  const kask = await kat("Kask", "Helmeta", ekip);
  const yp = await kat("Yedek parça", "Pjesë këmbimi", null, { gumruk_tr: 0, gumruk_diger: 0.1, kdv_orani: 0.18 });
  const motor = await kat("Motor", "Motori", yp);
  const kayis = await kat("Kayış ve varyatör", "Rrip dhe variator", motor);
  const fren = await kat("Fren", "Frena", yp);
  const elek = await kat("Elektrik", "Elektrika", yp);

  // Motor modelleri
  const modeller = await ekle("motor_modelleri", [
    { marka: "NAS", model: "X-Star 150", motor_tipi: "GY6 150 (152QMI)" },
    { marka: "Znen", model: "R9", motor_tipi: "GY6 150 (152QMI)" },
    { marka: "Shineray", model: "XY50Q-9", motor_tipi: "GY6 50 (139QMB)" },
  ]);
  const m150 = modeller.filter((m) => String(m.motor_tipi).startsWith("GY6 150")).map((m) => m.id);

  // Ürünler
  const urunTanim = [
    { kod: "AKS-001", ad_tr: "Elcik Isıtma", ad_sq: "Ngrohëse doreze", kategori_id: elcik, liste_fiyat_eur: 30, min_stok: 5, aciklama_tr: "12V, 3 kademe ısı.", aciklama_sq: "12V, 3 nivele ngrohjeje." },
    { kod: "AKS-002", ad_tr: "Elcik Koruma", ad_sq: "Mbrojtëse doreze", kategori_id: elcik, liste_fiyat_eur: 20, min_stok: 5, aciklama_tr: "Su geçirmez, kışlık.", aciklama_sq: "Kundër ujit, për dimër." },
    { kod: "AKS-003", ad_tr: "Telefon Tutucu (8 kollu)", ad_sq: "Mbajtëse telefoni (8 krahë)", kategori_id: tutucu, liste_fiyat_eur: 30, min_stok: 3 },
    { kod: "EKP-001", ad_tr: "Kask (açık yüz)", ad_sq: "Helmetë (fytyrë e hapur)", kategori_id: kask, liste_fiyat_eur: 45, min_stok: 3 },
    { kod: "YP-001", ad_tr: "Kayış GY6 150", ad_sq: "Rrip GY6 150", kategori_id: kayis, liste_fiyat_eur: 12, min_stok: 10, aciklama_tr: "Ölçü 842×20×30.", aciklama_sq: "Masa 842×20×30.", uyum: m150 },
    { kod: "YP-002", ad_tr: "Ön Varyatör Komple GY6 150", ad_sq: "Variator i përparmë GY6 150", kategori_id: kayis, liste_fiyat_eur: 35, min_stok: 3, uyum: m150 },
    { kod: "YP-003", ad_tr: "Ön Disk Balatası 77,5 mm", ad_sq: "Fërkime disku 77,5 mm", kategori_id: fren, liste_fiyat_eur: 6, min_stok: 10 },
    { kod: "YP-004", ad_tr: "Buji C7HSA", ad_sq: "Kandelë C7HSA", kategori_id: elek, liste_fiyat_eur: 3, min_stok: 20, uyum: modeller.map((m) => m.id) },
    { kod: "YP-005", ad_tr: "Statör GY6 150", ad_sq: "Statori GY6 150", kategori_id: elek, liste_fiyat_eur: 28, min_stok: 2, gorselsiz: true },
  ];
  const tmp = mkdtempSync(join(tmpdir(), "demo-gorsel-"));
  execFileSync("python3", [join(process.cwd(), "scripts/demo-gorsel.py"), tmp, ...urunTanim.map((u) => u.kod)]);
  const urun: Record<string, string> = {};
  for (const t of urunTanim) {
    const { uyum, gorselsiz, ...v } = t as typeof t & { uyum?: string[]; gorselsiz?: boolean };
    const [u] = await ekle("urunler", v);
    urun[t.kod] = u.id;
    if (uyum?.length) await ekle("urun_uyumlari", uyum.map((model_id) => ({ urun_id: u.id, model_id })));
    if (!gorselsiz) {
      const yol = `urunler/${u.id}/ham-demo.jpg`;
      const { error } = await db.storage.from("medya").upload(yol, readFileSync(join(tmp, `${t.kod}.jpg`)), { contentType: "image/jpeg", upsert: true });
      if (error) throw new Error(`görsel ${t.kod}: ${error.message}`);
      const [m] = await ekle("medya", { urun_id: u.id, tur: "ham", yol, onayli: true });
      const { error: e2 } = await db.from("urunler").update({ ana_gorsel_id: m.id, aktif: true }).eq("id", u.id);
      if (e2) throw new Error(e2.message);
    }
  }

  // Tedarikçiler (sahte)
  const [tA, tB] = await ekle("tedarikciler", [
    { ad: "Demo Aksesuar Toptan", ulke: "TR", sehir: "İstanbul", urun_gruplari: "Elcik, telefon tutucu, kask", odeme_sarti: "Peşin", teslim_suresi_gun: 7 },
    { ad: "Demo GY6 Parça", ulke: "TR", sehir: "Bursa", urun_gruplari: "GY6 kayış, varyatör, balata, elektrik", odeme_sarti: "%50 peşin", teslim_suresi_gun: 10 },
  ]);
  await ekle("tedarikci_puanlari", [{ tedarikci_id: tA.id, kalite: 4, teslimat: 5, fiyat: 4, iletisim: 5 }, { tedarikci_id: tB.id, kalite: 4, teslimat: 3, fiyat: 5, iletisim: 4 }]);

  // Sermaye ve döviz
  await rpc("kasa_hareketi_ekle", { p_yon: "giris", p_kategori: "sermaye", p_tutar: 4000, p_para: "EUR", p_aciklama: "Demo açılış sermayesi", p_tarih: "2026-11-01" });
  await rpc("doviz_bozdur", { p_eur: 1500, p_para: "TRY", p_alinan: 83850, p_tarih: "2026-11-02", p_aciklama: "Demo bozdurma" });

  // Alımlar (TL, nakliye dahil) → stok girer
  const al = (u: string, ted: string, adet: number, fiyat: number, masraf: number, tarih: string) =>
    rpc("hizli_alim", { p_tedarikci: ted, p_urun: urun[u], p_adet: adet, p_birim_fiyat: fiyat, p_para: "TRY", p_masraf_eur: masraf, p_tarih: tarih });
  await al("AKS-001", tA.id, 30, 725, 40, "2026-11-03");
  await al("AKS-002", tA.id, 20, 510, 15, "2026-11-03");
  await al("AKS-003", tA.id, 10, 450, 10, "2026-11-03");
  await al("EKP-001", tA.id, 8, 1300, 12, "2026-11-04");
  await al("YP-001", tB.id, 40, 210, 20, "2026-11-05");
  await al("YP-002", tB.id, 6, 980, 8, "2026-11-05");
  await al("YP-003", tB.id, 12, 120, 5, "2026-11-05");
  await al("YP-004", tB.id, 50, 45, 5, "2026-11-05");

  // Yoldaki karma sevkiyat (stok GİRMEZ, mal gelince kabul edilecek)
  const [svk] = await ekle("sevkiyatlar", { aciklama: "Bursa → Priştine kargo (demo)", cikis_tarihi: "2026-11-25", durum: "YOLDA" });
  const [sip] = await ekle("satin_alma_siparisleri", { tedarikci_id: tB.id, sevkiyat_id: svk.id, mense: "TR", durum: "YOLDA", beklenen_gelis: "2026-12-05", onhesap_toplam_eur: 120 });
  await ekle("satin_alma_kalemleri", [
    { siparis_id: sip.id, urun_id: urun["YP-005"], adet: 4, birim_fiyat: 1100, para: "TRY", kur: 55.9 },
    { siparis_id: sip.id, urun_id: urun["YP-001"], adet: 20, birim_fiyat: 210, para: "TRY", kur: 55.9 },
  ]);
  await ekle("odemeler", { alacakli: "Kargo firması (demo)", tutar: 60, para: "EUR", kosul: "MAL_GELINCE", sevkiyat_id: svk.id, aciklama: `${svk.kod} navlunu` });
  await ekle("odemeler", { alacakli: "Dükkân kirası (demo)", tutar: 300, para: "EUR", vade: new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10) });

  // Müşteriler ve bayi hesabı
  const [b1, b2] = await ekle("musteriler", [
    { ad: "Demo Moto Servis", tip: "bayi", sehir: "Prizren", indirim_orani: 0.2, konsinye_limit_eur: 1000, vade_gun: 15 },
    { ad: "Demo Kurye Ajansı", tip: "bayi", sehir: "Prishtinë", indirim_orani: 0.15, konsinye_limit_eur: 600, vade_gun: 30 },
  ]);
  await ekle("musteriler", { ad: "Demo Perakende Müşteri", tip: "perakende", sehir: "Prishtinë", konsinye_limit_eur: 100 });
  const ortak = await kullanici(DEMO_KULLANICILAR.ortak);
  await db.from("profiller").update({ rol: "ortak", ad: DEMO_KULLANICILAR.ortak.ad }).eq("id", ortak);
  const bayi = await kullanici(DEMO_KULLANICILAR.bayi);
  await db.from("profiller").update({ rol: "bayi", ad: DEMO_KULLANICILAR.bayi.ad, musteri_id: b1.id, dil: "sq" }).eq("id", bayi);

  // Satışlar
  const sat = (kalemler: { k: string; adet: number; fiyat: number }[], ek: Record<string, unknown> = {}) =>
    rpc("satis_olustur", { p_kalemler: kalemler.map((x) => ({ urun_id: urun[x.k], adet: x.adet, birim_fiyat: x.fiyat })), p_onayla: true, p_olusturan: "demo", ...ek });
  await sat([{ k: "AKS-001", adet: 3, fiyat: 30 }, { k: "YP-004", adet: 10, fiyat: 3 }], { p_tarih: "2026-11-10", p_kanal: "magaza" });
  await sat([{ k: "EKP-001", adet: 1, fiyat: 45 }], { p_tarih: "2026-11-12", p_kanal: "instagram" });
  await sat([{ k: "YP-001", adet: 6, fiyat: 12 }, { k: "YP-003", adet: 4, fiyat: 6 }], { p_tarih: "2026-11-18", p_kanal: "whatsapp" });
  await sat([{ k: "AKS-002", adet: 2, fiyat: 18 }], { p_tarih: "2026-11-21", p_notlar: "İndirimli satış" });
  await rpc("konsinye_gonder", { p_musteri: b1.id, p_kalemler: [{ urun_id: urun["AKS-001"], adet: 8 }, { urun_id: urun["YP-001"], adet: 10 }] });
  await sat([{ k: "AKS-001", adet: 3, fiyat: 24 }], { p_tur: "konsinye_satis", p_kanal: "bayi", p_musteri: b1.id, p_tarih: "2026-11-24" });
  await sat([{ k: "AKS-003", adet: 4, fiyat: 25.5 }], { p_tur: "veresiye", p_kanal: "bayi", p_musteri: b2.id, p_tarih: "2026-11-25" });
  await rpc("tahsilat_ekle", { p_musteri: b1.id, p_tutar: 40, p_para: "EUR", p_aciklama: "Demo kısmi tahsilat" });

  // Ajanın hazırladığı, onay bekleyen taslak satış
  const taslak = await rpc<string>("satis_olustur", {
    p_kalemler: [{ urun_id: urun["YP-002"], adet: 1, birim_fiyat: 35 }], p_kanal: "whatsapp", p_olusturan: "muhasebe-ajani",
    p_notlar: "WhatsApp mesajından: '1 varyatör sattım 35€'",
  });
  await ekle("onay_kuyrugu", {
    tur: "satis", baslik: "Satış taslağı: 1 × Ön Varyatör Komple GY6 150 · 35 €", ozet: "Kanal: WhatsApp · Peşin · Stok yeterli (6 adet)",
    kaynak_tablo: "satislar", kaynak_id: taslak, departman: "satis", olusturan: "muhasebe-ajani",
    denetci_sonucu: "GEÇTİ — ürün adı eşleşti, stok yeterli, fiyat liste fiyatıyla aynı",
  });

  console.log("Demo verisi yüklendi.");
  for (const [rol, k] of Object.entries(DEMO_KULLANICILAR)) console.log(`  ${rol.padEnd(9)} ${k.email} / ${k.sifre}`);
}

main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
