/**
 * ops — ajanların (ve CEO'nun) sistemi kullandığı TEK araç.
 * Ajanlar veritabanına SQL yazmaz; bu komutlar uygulamanın aynı iş kurallarını çağırır.
 *   npm run ops -- yardim
 * Kural: para/stok/kasa değiştiren komutlar --onaylandi olmadan çalışmaz (kullanıcı sohbette "tamam" demeli).
 * Taslaklar (satış, içerik, kampanya, ilan) onay kuyruğuna düşer; yönetici ekrandan veya sohbetten onaylar.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { ayristir, Argumanlar, bayrak, kalemler, onaySart, OpsHatasi, sayiAl, tek } from "./arguman";
import { Bulgu, icerikDenetle, satisDenetle, sonuc } from "./denetim";
import { gelmisMaliyet, Mense, Para, VARSAYILAN_PARAMETRELER } from "../lib/is-kurallari/maliyet";
import { siparisOnHesap } from "../lib/is-kurallari/on-hesap";
import { perakendeYuvarla, toptanYuvarla, PAHALI_ESIK } from "../lib/is-kurallari/yuvarlama";

// ---------------------------------------------------------------- bağlantı
function baglan(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new OpsHatasi("NEXT_PUBLIC_SUPABASE_URL ve SUPABASE_SERVICE_ROLE_KEY ortam değişkenleri gerekli (.env.local veya güvenli ortam ayarı)");
  // Bulut oturumunda gerçek anahtar dosyada durmaz: değer "proxy" ise ağ katmanı "apikey" başlığına
  // gerçek anahtarı kendisi koyar; çakışmasın diye Authorization başlığı gönderilmez.
  if (key === "proxy") {
    const vekilFetch: typeof fetch = (girdi, ayar) => {
      const h = new Headers(ayar?.headers ?? (girdi instanceof Request ? girdi.headers : undefined));
      h.delete("authorization");
      return fetch(girdi, { ...ayar, headers: h });
    };
    return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: vekilFetch } });
  }
  return createClient(url, key, { auth: { persistSession: false } });
}
let _db: SupabaseClient | null = null;
const db = () => (_db ??= baglan());

async function rpc<T = unknown>(ad: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db().rpc(ad, args);
  if (error) throw new OpsHatasi(error.message.replace(/^DURDU:\s*/, ""));
  return data as T;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function sorgu<T = any>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q;
  if (error) throw new OpsHatasi(error.message);
  return data as T;
}
/** Uzun kimlik listesini parçalara bölerek sorgular (tek sorguda yüzlerce id URL/başlık sınırını aşıyor). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function parcaliIn<T = any>(ids: string[], q: (parca: string[]) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 100) out.push(...(await sorgu<T[]>(q(ids.slice(i, i + 100)))));
  return out;
}
/** 1000 satır sınırını aşmak için sayfa sayfa okur. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function tumSayfalar<T = any>(q: (bas: number, son: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; ; i += 1000) { const s = await sorgu<T[]>(q(i, i + 999)); out.push(...s); if (s.length < 1000) break; }
  return out;
}

// ---------------------------------------------------------------- yardımcılar
const eur = (n: number | string | null | undefined) => (n === null || n === undefined ? "—" : `${Number(n).toFixed(2)} €`);
const bugun = () => new Date().toISOString().slice(0, 10);
let JSON_CIKTI = false;
const yaz = (...s: unknown[]) => { if (!JSON_CIKTI) console.log(...s); };
function cikti(veri: unknown, metin?: string) { if (JSON_CIKTI) console.log(JSON.stringify(veri, null, 2)); else if (metin) console.log(metin); }
const bulguYaz = (b: Bulgu[]) => b.map((x) => `${x.seviye === "KALDI" ? "✗" : x.seviye === "UYARI" ? "!" : "✓"} ${x.mesaj}`).join("\n");

async function urunBul(kod: string) {
  const u = await sorgu(db().from("urunler").select("id, kod, ad_tr, ad_sq, aktif, liste_fiyat_eur, kategori_id").or(`kod.ilike.${kod},katalog_kodu.ilike.${kod}`).maybeSingle());
  if (!u) throw new OpsHatasi(`Ürün kodu bulunamadı: ${kod}. 'ops urun-bul <metin>' ile arayın.`);
  return u as { id: string; kod: string; ad_tr: string; ad_sq: string; aktif: boolean; liste_fiyat_eur: number | null; kategori_id: string | null };
}
async function kodlaBul(tablo: string, kod: string, alan = "id, kod") {
  const r = await sorgu(db().from(tablo).select(alan).ilike("kod", kod).maybeSingle());
  if (!r) throw new OpsHatasi(`${tablo}: ${kod} bulunamadı`);
  return r as Record<string, string>;
}
async function kuyrugaEkle(v: { tur: string; baslik: string; ozet: string; kaynak_tablo: string; kaynak_id: string; departman: string; olusturan: string; denetci_sonucu?: string }) {
  const r = await sorgu(db().from("onay_kuyrugu").insert(v).select("id").single());
  return (r as { id: string }).id;
}
async function onayIdBul(ref: string): Promise<string> {
  if (/^[0-9a-f-]{36}$/i.test(ref)) return ref;
  const tablo = ref.toUpperCase().startsWith("SAT-") ? "satislar" : ref.toUpperCase().startsWith("BSP-") ? "bayi_siparisleri" : ref.toUpperCase().startsWith("KMP-") ? "kampanyalar" : null;
  if (!tablo) throw new OpsHatasi("Onay kaydı id'si ya da SAT-/BSP-/KMP- kodu verin");
  const k = await kodlaBul(tablo, ref);
  const q = await sorgu(db().from("onay_kuyrugu").select("id").eq("kaynak_id", k.id).eq("durum", "beklemede").maybeSingle());
  if (!q) throw new OpsHatasi(`${ref} için bekleyen onay yok`);
  return (q as { id: string }).id;
}

// ---------------------------------------------------------------- komutlar
type Komut = { aciklama: string; departman: string; calistir: (a: Argumanlar) => Promise<void> };
const KOMUTLAR: Record<string, Komut> = {};
const komut = (ad: string, departman: string, aciklama: string, calistir: Komut["calistir"]) => { KOMUTLAR[ad] = { aciklama, departman, calistir }; };

// ===== CEO =====
komut("durum", "CEO", "Günlük özet: bu ay satış/kâr, kritik stok, görselsiz ürün, bekleyen onaylar, yaklaşan ödemeler", async () => {
  const ay = bugun().slice(0, 7) + "-01";
  const yedi = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const [ozet, stok, onay, odeme, kasa, bayi, aracKasa] = await Promise.all([
    sorgu(db().from("aylik_ozet").select("*").eq("ay", ay).maybeSingle()),
    sorgu(db().from("stok_durumu").select("kod, ad_tr, depo, min_stok, kritik, aktif, gorsel_eksik")),
    sorgu(db().from("onay_kuyrugu").select("tur, baslik, olusturan").eq("durum", "beklemede")),
    sorgu(db().from("odemeler").select("kod, alacakli, tutar, para, vade, kosul").eq("durum", "ACIK").or(`vade.lte.${yedi},kosul.not.is.null`)),
    sorgu(db().from("kasa_bakiyeleri").select("para, bakiye")),
    sorgu(db().from("musteri_bakiyeleri").select("ad, kalan_borc_eur, limit_kullanimi")),
    sorgu(db().rpc("arac_kasa_ozet")),
  ]);
  const kritik = stok.filter((s: { aktif: boolean; kritik: boolean }) => s.aktif && s.kritik);
  const gorselsiz = stok.filter((s: { gorsel_eksik: boolean }) => s.gorsel_eksik);
  const limit = bayi.filter((b: { limit_kullanimi: number | null }) => Number(b.limit_kullanimi ?? 0) >= 0.9);
  const aracBakiye = Number(aracKasa?.[0]?.bakiye_eur ?? 0);
  const v = { ay, ozet, kasa, arac_kasasi_eur: aracBakiye, kritik, gorselsiz, bekleyen_onay: onay, yaklasan_odemeler: odeme, limit_yakin: limit };
  cikti(v, [
    `DURUM — ${bugun()}`,
    `Bu ay: ciro ${eur(ozet?.ciro_eur ?? 0)} · kâr ${eur(ozet?.kar_eur ?? 0)} · ${ozet?.adet ?? 0} adet`,
    `Kasa: ${kasa.map((k: { para: string; bakiye: number }) => `${k.para} ${Number(k.bakiye).toFixed(2)}`).join(" · ") || "—"}`,
    `Araç kasası (teslim edilmemiş): EUR ${aracBakiye.toFixed(2)}`,
    `Bekleyen onay: ${onay.length}${onay.length ? "\n  " + onay.map((o: { tur: string; baslik: string }) => `[${o.tur}] ${o.baslik}`).join("\n  ") : ""}`,
    `Kritik stok: ${kritik.length}${kritik.length ? "\n  " + kritik.map((k: { kod: string; ad_tr: string; depo: number; min_stok: number }) => `${k.kod} ${k.ad_tr}: depo ${k.depo} / min ${k.min_stok}`).join("\n  ") : ""}`,
    `Görseli eksik: ${gorselsiz.length}${gorselsiz.length ? "\n  " + gorselsiz.map((k: { kod: string; ad_tr: string }) => `${k.kod} ${k.ad_tr}`).join("\n  ") : ""}`,
    `7 gün içindeki/koşullu ödemeler: ${odeme.length}${odeme.length ? "\n  " + odeme.map((o: { kod: string; alacakli: string; tutar: number; para: string; vade: string | null; kosul: string | null }) => `${o.kod} ${o.alacakli} ${o.tutar} ${o.para} · ${o.vade ?? o.kosul}`).join("\n  ") : ""}`,
    limit.length ? `! Limitine yaklaşan bayi: ${limit.map((b: { ad: string }) => b.ad).join(", ")}` : "",
  ].filter(Boolean).join("\n"));
});

komut("rapor", "CEO", "Haftalık CEO raporu verisi (--gun 7): satış, en çok satanlar, düşük marjlılar, stok, alacak, ödemeler", async (a) => {
  const gun = sayiAl(a, "gun", 7);
  const bas = new Date(Date.now() - gun * 864e5).toISOString().slice(0, 10);
  const [satis, stok, bakiye, odeme, onay, icerik] = await Promise.all([
    sorgu(db().from("satis_detay").select("tarih, urun_id, adet, ciro_eur, kar_eur, kanal").gte("tarih", bas)),
    sorgu(db().from("stok_durumu").select("urun_id, kod, ad_tr, depo, konsinye, min_stok, kritik, aktif, gorsel_eksik, ortalama_maliyet_eur, liste_fiyat_eur, stok_maliyet_degeri_eur")),
    sorgu(db().from("musteri_bakiyeleri").select("ad, kalan_borc_eur, risk_eur, limit_kullanimi")),
    sorgu(db().from("odemeler").select("kod, alacakli, tutar, para, vade, kosul").eq("durum", "ACIK")),
    sorgu(db().from("onay_kuyrugu").select("tur").eq("durum", "beklemede")),
    sorgu(db().from("icerikler").select("durum").gte("olusturma", bas)),
  ]);
  const ad = new Map(stok.map((s: { urun_id: string; kod: string; ad_tr: string }) => [s.urun_id, `${s.kod} ${s.ad_tr}`]));
  const urunBazli = new Map<string, { adet: number; ciro: number; kar: number }>();
  const kanalBazli = new Map<string, number>();
  for (const s of satis) {
    const x = urunBazli.get(s.urun_id) ?? { adet: 0, ciro: 0, kar: 0 };
    x.adet += s.adet; x.ciro += Number(s.ciro_eur); x.kar += Number(s.kar_eur);
    urunBazli.set(s.urun_id, x);
    kanalBazli.set(s.kanal, (kanalBazli.get(s.kanal) ?? 0) + Number(s.ciro_eur));
  }
  const ciro = satis.reduce((t: number, s: { ciro_eur: number }) => t + Number(s.ciro_eur), 0);
  const kar = satis.reduce((t: number, s: { kar_eur: number }) => t + Number(s.kar_eur), 0);
  const enCok = [...urunBazli.entries()].sort((x, y) => y[1].ciro - x[1].ciro).slice(0, 5).map(([id, v]) => ({ urun: ad.get(id), ...v }));
  const dusukMarj = stok.filter((s: { liste_fiyat_eur: number | null; ortalama_maliyet_eur: number | null; aktif: boolean }) =>
    s.aktif && s.liste_fiyat_eur && s.ortalama_maliyet_eur && (s.liste_fiyat_eur - s.ortalama_maliyet_eur) / s.liste_fiyat_eur < 0.2)
    .map((s: { kod: string; ad_tr: string; liste_fiyat_eur: number; ortalama_maliyet_eur: number }) => ({ urun: `${s.kod} ${s.ad_tr}`, marj: (s.liste_fiyat_eur - s.ortalama_maliyet_eur) / s.liste_fiyat_eur }));
  const satilmayan = stok.filter((s: { urun_id: string; aktif: boolean; depo: number }) => s.aktif && s.depo > 0 && !urunBazli.has(s.urun_id)).map((s: { kod: string; ad_tr: string; depo: number }) => `${s.kod} ${s.ad_tr} (depo ${s.depo})`);
  const v = {
    donem: { bas, bit: bugun(), gun }, ciro_eur: ciro, kar_eur: kar, marj: ciro ? kar / ciro : 0, satis_adedi: satis.reduce((t: number, s: { adet: number }) => t + s.adet, 0),
    kanallar: Object.fromEntries(kanalBazli), en_cok_satanlar: enCok, dusuk_marjli_urunler: dusukMarj, bu_donem_satilmayan: satilmayan,
    kritik_stok: stok.filter((s: { aktif: boolean; kritik: boolean }) => s.aktif && s.kritik).map((s: { kod: string; ad_tr: string; depo: number; min_stok: number }) => `${s.kod} ${s.ad_tr}: ${s.depo}/${s.min_stok}`),
    gorseli_eksik: stok.filter((s: { gorsel_eksik: boolean }) => s.gorsel_eksik).map((s: { kod: string }) => s.kod),
    stok_maliyet_degeri_eur: stok.reduce((t: number, s: { stok_maliyet_degeri_eur: number }) => t + Number(s.stok_maliyet_degeri_eur ?? 0), 0),
    acik_alacak_eur: bakiye.reduce((t: number, b: { kalan_borc_eur: number }) => t + Math.max(0, Number(b.kalan_borc_eur)), 0),
    limit_yakin_bayiler: bakiye.filter((b: { limit_kullanimi: number | null }) => Number(b.limit_kullanimi ?? 0) >= 0.9).map((b: { ad: string }) => b.ad),
    acik_odemeler: odeme, bekleyen_onay: onay.length,
    icerik: { uretilen: icerik.length, yayinda: icerik.filter((i: { durum: string }) => i.durum === "yayinda").length },
  };
  cikti(v, JSON.stringify(v, null, 2));
});

komut("kontrol", "Denetim", "Veri bütünlüğü denetimi (bedava, kurallı). KALDI varsa çıkış kodu 1", async () => {
  const [stok, urunler, kasa, bakiye, odeme, bayiSip, ilan] = await Promise.all([
    sorgu(db().from("stok_durumu").select("kod, ad_tr, aktif, kritik, depo, konsinye, gorsel_eksik, liste_fiyat_eur, ortalama_maliyet_eur")),
    sorgu(db().from("urunler").select("kod, ad_sq, aciklama_sq, kategori_id, aktif")),
    sorgu(db().from("kasa_bakiyeleri").select("para, bakiye")),
    sorgu(db().from("musteri_bakiyeleri").select("ad, limit_kullanimi")),
    sorgu(db().from("odemeler").select("kod, alacakli, vade").eq("durum", "ACIK").lt("vade", bugun())),
    sorgu(db().from("bayi_siparisleri").select("kod, tarih").eq("durum", "beklemede").lt("tarih", new Date(Date.now() - 2 * 864e5).toISOString())),
    sorgu(db().from("ilanlar").select("kanal, fiyat_eur, durum, urun:urunler(kod, liste_fiyat_eur, aktif)").eq("durum", "yayinda")),
  ]);
  const b: Bulgu[] = [];
  for (const s of stok) {
    if (s.depo < 0 || s.konsinye < 0) b.push({ seviye: "KALDI", mesaj: `${s.kod}: eksi stok (${s.depo}/${s.konsinye})` });
    if (s.aktif && s.liste_fiyat_eur && s.ortalama_maliyet_eur && s.liste_fiyat_eur < s.ortalama_maliyet_eur) b.push({ seviye: "KALDI", mesaj: `${s.kod} ${s.ad_tr}: liste fiyatı ${eur(s.liste_fiyat_eur)} maliyetin (${eur(s.ortalama_maliyet_eur)}) altında` });
    else if (s.aktif && s.liste_fiyat_eur && s.ortalama_maliyet_eur && (s.liste_fiyat_eur - s.ortalama_maliyet_eur) / s.liste_fiyat_eur < 0.15) b.push({ seviye: "UYARI", mesaj: `${s.kod} ${s.ad_tr}: marj %15'in altında` });
    if (s.aktif && s.kritik) b.push({ seviye: "UYARI", mesaj: `${s.kod} ${s.ad_tr}: kritik stok (${s.depo})` });
    if (s.gorsel_eksik && s.depo > 0) b.push({ seviye: "UYARI", mesaj: `${s.kod} ${s.ad_tr}: stokta ${s.depo} adet var ama görseli yok, satışa çıkamıyor` });
  }
  for (const u of urunler) {
    if (u.aktif && !u.ad_sq) b.push({ seviye: "UYARI", mesaj: `${u.kod}: Arnavutça ad eksik (bayi paneli)` });
    if (!u.kategori_id) b.push({ seviye: "UYARI", mesaj: `${u.kod}: kategorisi yok` });
  }
  for (const k of kasa) if (Number(k.bakiye) < 0) b.push({ seviye: "KALDI", mesaj: `Kasa ${k.para} eksi: ${Number(k.bakiye).toFixed(2)} — eksik giriş olabilir` });
  for (const x of bakiye) if (Number(x.limit_kullanimi ?? 0) > 1) b.push({ seviye: "UYARI", mesaj: `${x.ad}: limit aşıldı (%${(Number(x.limit_kullanimi) * 100).toFixed(0)})` });
  for (const o of odeme) b.push({ seviye: "UYARI", mesaj: `${o.kod} ${o.alacakli}: vadesi geçti (${o.vade})` });
  for (const s of bayiSip) b.push({ seviye: "UYARI", mesaj: `${s.kod}: bayi siparişi 2 günden fazladır bekliyor` });
  for (const i of ilan) {
    const u = i.urun as { kod: string; liste_fiyat_eur: number; aktif: boolean };
    if (!u.aktif) b.push({ seviye: "KALDI", mesaj: `${u.kod} ${i.kanal}: ürün satışta değil ama ilan yayında` });
    if (i.fiyat_eur !== null && u.liste_fiyat_eur !== null && Math.abs(i.fiyat_eur - u.liste_fiyat_eur) > 0.01) b.push({ seviye: "UYARI", mesaj: `${u.kod} ${i.kanal}: ilan fiyatı ${eur(i.fiyat_eur)} ≠ liste ${eur(u.liste_fiyat_eur)}` });
  }
  if (!b.length) b.push({ seviye: "TAMAM", mesaj: "Sorun bulunmadı" });
  cikti({ sonuc: sonuc(b), bulgular: b }, `KONTROL: ${sonuc(b)}\n${bulguYaz(b)}`);
  if (sonuc(b) === "KALDI") process.exitCode = 1;
});

// ===== Onay (sadece kullanıcı sohbette açıkça onay verdiyse) =====
komut("onaylar", "CEO", "Bekleyen onay listesi", async () => {
  const q = await sorgu(db().from("onay_kuyrugu").select("id, tur, baslik, ozet, departman, olusturan, denetci_sonucu, olusturma").eq("durum", "beklemede").order("olusturma"));
  cikti(q, q.length ? q.map((x: { id: string; tur: string; baslik: string; denetci_sonucu: string }) => `${x.id}  [${x.tur}] ${x.baslik}\n    denetçi: ${x.denetci_sonucu || "—"}`).join("\n") : "Bekleyen onay yok");
});
komut("onayla", "CEO", "onayla <onay-id|SAT-..|BSP-..> [--limit-onay] — SADECE kullanıcı açıkça onay verdiyse", async (a) => {
  const id = await onayIdBul(a.konum[0] ?? tek(a, "id"));
  await rpc("onay_karar", { p_id: id, p_onay: true, p_not: tek(a, "not", false) || "sohbetten onay", p_limit_onay: bayrak(a, "limit-onay") });
  cikti({ id, durum: "onaylandi" }, `Onaylandı ve uygulandı: ${id}`);
});
komut("reddet", "CEO", "reddet <onay-id|kod> --not \"neden\"", async (a) => {
  const id = await onayIdBul(a.konum[0] ?? tek(a, "id"));
  await rpc("onay_karar", { p_id: id, p_onay: false, p_not: tek(a, "not") });
  cikti({ id, durum: "reddedildi" }, `Reddedildi: ${id}`);
});
komut("denetci-yaz", "Denetim", "denetci-yaz <onay-id> --sonuc \"GEÇTİ — ...\" | \"KALDI — ...\" (denetçi kararını kuyruğa yazar)", async (a) => {
  const id = a.konum[0] ?? tek(a, "id");
  const s = tek(a, "sonuc");
  if (!/^(GEÇTİ|KALDI)/.test(s)) throw new OpsHatasi("--sonuc 'GEÇTİ — gerekçe' ya da 'KALDI — gerekçe' ile başlamalı");
  const q = await sorgu(db().from("onay_kuyrugu").update({ denetci_sonucu: s }).eq("id", id).eq("durum", "beklemede").select("id, kaynak_tablo, kaynak_id"));
  if (!q.length) throw new OpsHatasi("Bekleyen onay kaydı bulunamadı");
  if (q[0].kaynak_tablo === "icerikler") await sorgu(db().from("icerikler").update({ denetci_sonucu: s }).eq("id", q[0].kaynak_id).select("id"));
  cikti({ id, sonuc: s }, `Denetçi sonucu yazıldı: ${s}`);
});

// ===== Stok ve Kategori =====
komut("urun-bul", "Stok", "urun-bul <metin> — kod/ad (TR/SQ) ile ara; ajanlar ürün adını koda çevirmek için kullanır", async (a) => {
  const m = a.konum.join(" ").trim();
  if (!m) throw new OpsHatasi("Aranacak metin verin");
  const like = `%${m.replace(/[%_]/g, "")}%`;
  const r = await sorgu(db().from("stok_durumu").select("kod, ad_tr, ad_sq, depo, konsinye, liste_fiyat_eur, aktif").or(`kod.ilike.${like},ad_tr.ilike.${like},ad_sq.ilike.${like}`).limit(10));
  cikti(r, r.length ? r.map((u: { kod: string; ad_tr: string; ad_sq: string; depo: number; liste_fiyat_eur: number | null; aktif: boolean }) => `${u.kod}  ${u.ad_tr} / ${u.ad_sq}  depo ${u.depo}  ${eur(u.liste_fiyat_eur)}${u.aktif ? "" : "  (satışta değil)"}`).join("\n") : "Bulunamadı");
});
komut("urun-bilgi", "Stok", "urun-bilgi <KOD> [--maliyet] — içerik/ilan yazmak için ürün bilgisi (maliyet sadece --maliyet ile)", async (a) => {
  const u = await urunBul(a.konum[0] ?? tek(a, "urun"));
  const [tam, stok, uyum, medya, kat] = await Promise.all([
    sorgu(db().from("urunler").select("kod, ad_tr, ad_sq, aciklama_tr, aciklama_sq, liste_fiyat_eur, min_stok, aktif, ana_gorsel_id").eq("id", u.id).single()),
    sorgu(db().from("stok_durumu").select("depo, konsinye, ortalama_maliyet_eur").eq("urun_id", u.id).single()),
    sorgu(db().from("urun_uyumlari").select("model:motor_modelleri(marka, model, motor_tipi)").eq("urun_id", u.id)),
    sorgu(db().from("medya").select("id, tur, kanal, yol, onayli").eq("urun_id", u.id)),
    u.kategori_id ? sorgu(db().from("kategoriler").select("ad_tr, ad_sq").eq("id", u.kategori_id).single()) : Promise.resolve(null),
  ]);
  const url = (y: string) => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/medya/${y}`;
  const v = { ...tam, kategori: kat, depo: stok.depo, konsinye: stok.konsinye, ...(bayrak(a, "maliyet") ? { ortalama_maliyet_eur: stok.ortalama_maliyet_eur } : {}),
    uyumlu_modeller: uyum.map((x: { model: { marka: string; model: string; motor_tipi: string } }) => `${x.model.marka} ${x.model.model} (${x.model.motor_tipi})`),
    gorseller: medya.map((m: { tur: string; kanal: string | null; yol: string; onayli: boolean; id: string }) => ({ ...m, url: url(m.yol), ana: m.id === tam.ana_gorsel_id })) };
  cikti(v, JSON.stringify(v, null, 2));
});
komut("urun-ekle", "Stok", "urun-ekle --ad-tr .. [--ad-sq ..] [--kod ..] [--kategori ad] [--fiyat ..] [--toptan ..] [--koli ..] [--min-stok 5] [--aciklama-tr ..] [--aciklama-sq ..] --onaylandi (pasif açılır; görsel gelince satışa çıkar)", async (a) => {
  onaySart(a);
  let kategori_id: string | null = null;
  const k = tek(a, "kategori", false);
  if (k) {
    const r = await sorgu(db().from("kategoriler").select("id, ad_tr").ilike("ad_tr", k));
    if (r.length !== 1) throw new OpsHatasi(`Kategori "${k}" ${r.length ? "birden fazla eşleşti" : "bulunamadı"}`);
    kategori_id = r[0].id;
  }
  const v: Record<string, unknown> = { ad_tr: tek(a, "ad-tr"), ad_sq: tek(a, "ad-sq", false), aciklama_tr: tek(a, "aciklama-tr", false), aciklama_sq: tek(a, "aciklama-sq", false),
    kategori_id, min_stok: sayiAl(a, "min-stok", 5) };
  if (a.secenek["fiyat"]) v.liste_fiyat_eur = sayiAl(a, "fiyat");
  if (a.secenek["toptan"]) v.toptan_fiyat_eur = sayiAl(a, "toptan");
  if (a.secenek["koli"]) v.koli_adet = Math.round(sayiAl(a, "koli"));
  if (tek(a, "kod", false)) v.kod = tek(a, "kod").toUpperCase();
  const r = await sorgu(db().from("urunler").insert(v).select("kod, katalog_kodu").single());
  cikti(r, `Ürün açıldı: ${r.katalog_kodu} (satışta değil — görsel ve fiyat gelince satışa açılır)`);
});

// ===== Satış =====
komut("satis-hazirla", "Satış", "satis-hazirla --kalem KOD:adet:fiyat [...] [--para EUR] [--tur pesin|veresiye|konsinye_satis] [--kanal magaza|whatsapp|instagram|..] [--musteri MUS-..] [--tarih] [--not ..] [--olusturan ajan] — TASLAK + kurallı denetim + onay kuyruğu", async (a) => {
  const k = kalemler(a, true);
  const para = (tek(a, "para", false) || "EUR") as Para;
  const tur = tek(a, "tur", false) || "pesin";
  const kur = para === "EUR" ? 1 : await rpc<number>("kur_al", { p_para: para });
  type Musteri = { id: string; ad: string; konsinye_limit_eur: number };
  let musteri: Musteri | null = null;
  if (tek(a, "musteri", false)) musteri = (await kodlaBul("musteriler", tek(a, "musteri"), "id, ad, konsinye_limit_eur")) as unknown as Musteri;
  if (tur !== "pesin" && !musteri) throw new OpsHatasi("Veresiye/konsinye satışta --musteri gerekli");
  const bilgiler = [];
  for (const x of k) {
    const u = await urunBul(x.kod);
    const s = await sorgu(db().from("stok_durumu").select("depo, ortalama_maliyet_eur").eq("urun_id", u.id).single());
    let kons = 0;
    if (musteri) kons = (await sorgu(db().from("konsinye_durumu").select("adet").eq("urun_id", u.id).eq("musteri_id", musteri.id).maybeSingle()))?.adet ?? 0;
    bilgiler.push({ u, kod: u.kod, ad: u.ad_tr, aktif: u.aktif, depo: s.depo, konsinye_bayide: kons, adet: x.adet, fiyat: x.fiyat!, fiyat_eur: x.fiyat! / kur,
      liste_fiyat_eur: u.liste_fiyat_eur === null ? null : Number(u.liste_fiyat_eur), ortalama_maliyet_eur: s.ortalama_maliyet_eur === null ? null : Number(s.ortalama_maliyet_eur) });
  }
  const toplam = bilgiler.reduce((t, b) => t + b.adet * b.fiyat_eur, 0);
  const risk = musteri ? Number((await sorgu(db().from("musteri_bakiyeleri").select("risk_eur").eq("musteri_id", musteri.id).single())).risk_eur) : 0;
  const bulgular = satisDenetle(bilgiler, { tur, toplam_eur: toplam, risk_eur: risk, limit_eur: musteri ? Number(musteri.konsinye_limit_eur) : undefined });
  const s = sonuc(bulgular);
  if (s === "KALDI" && !bayrak(a, "yine-de-kaydet")) {
    cikti({ sonuc: s, bulgular }, `KALDI — taslak AÇILMADI:\n${bulguYaz(bulgular)}\n(Kullanıcıya sorun. Bilerek kaydetmek için --yine-de-kaydet)`);
    process.exitCode = 1;
    return;
  }
  const olusturan = tek(a, "olusturan", false) || "satis-ajani";
  const id = await rpc<string>("satis_olustur", {
    p_kalemler: bilgiler.map((b) => ({ urun_id: b.u.id, adet: b.adet, birim_fiyat: b.fiyat })), p_tur: tur, p_kanal: tek(a, "kanal", false) || "magaza",
    p_musteri: musteri?.id ?? null, p_para: para, p_tarih: tek(a, "tarih", false) || bugun(), p_notlar: tek(a, "not", false), p_olusturan: olusturan, p_onayla: false,
  });
  const satis = await sorgu(db().from("satislar").select("kod").eq("id", id).single());
  const ozet = `${bilgiler.map((b) => `${b.adet} × ${b.ad} · ${b.fiyat} ${para}`).join("\n")}\nTür: ${tur}${musteri ? ` · Müşteri: ${musteri.ad}` : ""} · Toplam ≈ ${eur(toplam)}\nKurallı denetim:\n${bulguYaz(bulgular)}`;
  const onayId = await kuyrugaEkle({ tur: "satis", baslik: `Satış taslağı ${satis.kod}: ${bilgiler.map((b) => `${b.adet} × ${b.ad}`).join(", ")}`, ozet, kaynak_tablo: "satislar", kaynak_id: id, departman: "satis", olusturan,
    denetci_sonucu: s === "GEÇTİ" ? "" : `KALDI — ${bulgular.filter((b) => b.seviye === "KALDI").map((b) => b.mesaj).join("; ")}` });
  cikti({ satis: satis.kod, onay_id: onayId, sonuc: s, bulgular, toplam_eur: toplam }, `Taslak ${satis.kod} hazır (stok/kasa DEĞİŞMEDİ). Onay id: ${onayId}\n${ozet}`);
});

// ===== Satın Alma ve Tedarik =====
komut("on-hesap", "Satın Alma", "on-hesap --urun KOD --fiyat .. --para TRY --adet .. [--mense TR|CN] — sipariş öncesi gelmiş maliyet + nakit etkisi (yazmaz)", async (a) => {
  const u = await urunBul(tek(a, "urun"));
  const [kurlar, kasa, bakiye, odeme, ayar] = await Promise.all([
    sorgu(db().from("kurlar").select("para, eur_karsiligi, tarih").order("tarih", { ascending: false })),
    sorgu(db().from("kasa_bakiyeleri").select("para, bakiye")),
    sorgu(db().from("musteri_bakiyeleri").select("kalan_borc_eur")),
    sorgu(db().from("odemeler").select("kod, alacakli, tutar, para, vade, kosul").eq("durum", "ACIK")),
    sorgu(db().from("ayarlar").select("anahtar, deger")),
  ]);
  const k: Record<string, number> = {};
  for (const r of kurlar) if (!(r.para in k)) k[r.para] = Number(r.eur_karsiligi);
  const ay = new Map(ayar.map((r: { anahtar: string; deger: unknown }) => [r.anahtar, r.deger]));
  const r = siparisOnHesap({
    birimFiyat: sayiAl(a, "fiyat"), para: tek(a, "para") as Para, adet: sayiAl(a, "adet"), mense: (tek(a, "mense", false) || "TR") as Mense, kurlar: k,
    parametreler: { navlunOrani: (ay.get("navlun_orani") as Record<Mense, number>) ?? VARSAYILAN_PARAMETRELER.navlunOrani, bankaOrani: (ay.get("banka_orani") as Record<Mense, number>) ?? VARSAYILAN_PARAMETRELER.bankaOrani, kdvUygula: ay.get("kdv_uygula") === true },
    kasa: Object.fromEntries(kasa.map((x: { para: string; bakiye: number }) => [x.para, Number(x.bakiye)])),
    acikAlacakEur: bakiye.reduce((t: number, b: { kalan_borc_eur: number }) => t + Math.max(0, Number(b.kalan_borc_eur)), 0),
    odemeler: odeme.map((o: { tutar: number }) => ({ ...o, tutar: Number(o.tutar) })), bugun: bugun(),
  });
  cikti(r, [
    `ÖN-HESAP — ${u.kod} ${u.ad_tr}`,
    `Mal ${eur(r.gelmis.mal)} · Navlun ${eur(r.gelmis.navlun)} · Gümrük ${eur(r.gelmis.gumruk)} · KDV ${eur(r.gelmis.kdv)} · Banka ${eur(r.gelmis.banka)}`,
    `GELMİŞ TOPLAM ${eur(r.gelmis.toplam)} · adet başı (KDV hariç) ${eur(r.gelmis.adetBasiKdvsiz)}`,
    `Kasa ${eur(r.kasaEur)} · açık alacak ${eur(r.acikAlacakEur)} · 30 gün ödemeler ${eur(r.yaklasanOdemelerEur)} · ÖDEME SONRASI KASA ${eur(r.odemeSonrasiKasaEur)}`,
    ...r.uyarilar.map((x) => `! ${x}`), ...r.gelmis.tahminler.map((x) => `~ ${x}`),
    "Alım adedi ve bütçe sınırı ne olsun? (kararı kullanıcı verir)",
  ].join("\n"));
});
komut("siparis-ac", "Satın Alma", "siparis-ac --tedarikci TED-.. --kalem KOD:adet:fiyat [...] --para TRY [--mense TR] [--sevkiyat SVK-..] [--butce ..] [--vade YYYY-MM-DD] [--beklenen ..] --onaylandi (stok değişmez)", async (a) => {
  onaySart(a);
  const ted = await kodlaBul("tedarikciler", tek(a, "tedarikci"));
  const para = tek(a, "para") as Para;
  const mense = (tek(a, "mense", false) || "TR") as Mense;
  const kur = para === "EUR" ? 1 : await rpc<number>("kur_al", { p_para: para });
  const svk = tek(a, "sevkiyat", false) ? await kodlaBul("sevkiyatlar", tek(a, "sevkiyat")) : null;
  const satirlar = [];
  let toplam = 0;
  for (const x of kalemler(a, true)) {
    const u = await urunBul(x.kod);
    const m = gelmisMaliyet({ birimFiyat: x.fiyat!, para, adet: x.adet, mense, kurlar: { [para]: kur } });
    toplam += m.toplam;
    satirlar.push({ urun_id: u.id, adet: x.adet, birim_fiyat: x.fiyat, para, kur, onhesap_birim_eur: Math.round(m.adetBasiKdvsiz * 1e4) / 1e4 });
  }
  if (a.secenek["butce"] && toplam > sayiAl(a, "butce")) throw new OpsHatasi(`Ön-hesap ${eur(toplam)} bütçe sınırını (${eur(sayiAl(a, "butce"))}) aşıyor. Kullanıcı sınırı bilerek yükseltmeli (Yönetim Kurulu denetçisi).`);
  const s = await sorgu(db().from("satin_alma_siparisleri").insert({ tedarikci_id: ted.id, mense, sevkiyat_id: svk?.id ?? null, durum: svk ? "YOLDA" : "BEKLIYOR",
    beklenen_gelis: tek(a, "beklenen", false) || null, butce_siniri_eur: a.secenek["butce"] ? sayiAl(a, "butce") : null, onhesap_toplam_eur: Math.round(toplam * 100) / 100 }).select("id, kod").single());
  await sorgu(db().from("satin_alma_kalemleri").insert(satirlar.map((x) => ({ ...x, siparis_id: s.id }))).select("id"));
  if (tek(a, "vade", false)) await sorgu(db().from("odemeler").insert({ alacakli: `Tedarikçi ödemesi ${s.kod}`, tutar: satirlar.reduce((t, x) => t + x.adet * x.birim_fiyat!, 0), para, vade: tek(a, "vade"), siparis_id: s.id }).select("id"));
  cikti({ siparis: s.kod, onhesap_toplam_eur: toplam }, `Sipariş ${s.kod} açıldı · ön-hesap ${eur(toplam)} · stok mal gelince girer`);
});
komut("mal-kabul", "Satın Alma", "mal-kabul (--siparis SIP-..|--sevkiyat SVK-..) [--gelen KOD=adet ...] [--navlun ..] [--gumruk ..] [--kdv ..] [--banka ..] [--kasadan-degil] --onaylandi", async (a) => {
  onaySart(a);
  const sip = tek(a, "siparis", false) ? await kodlaBul("satin_alma_siparisleri", tek(a, "siparis")) : null;
  const svk = tek(a, "sevkiyat", false) ? await kodlaBul("sevkiyatlar", tek(a, "sevkiyat")) : null;
  if (!sip === !svk) throw new OpsHatasi("--siparis YA DA --sevkiyat verin");
  const gelen: Record<string, number> = {};
  if (a.secenek["gelen"]?.length) {
    const kal = await sorgu(db().from("satin_alma_kalemleri").select("id, urun:urunler(kod), siparis:satin_alma_siparisleri!inner(id, sevkiyat_id)").eq(sip ? "siparis.id" : "siparis.sevkiyat_id", (sip ?? svk)!.id));
    for (const g of a.secenek["gelen"]) {
      const [kod, adet] = g.split("=");
      const eslesen = kal.filter((k: { urun: { kod: string } }) => k.urun.kod.toUpperCase() === kod.toUpperCase());
      if (eslesen.length !== 1) throw new OpsHatasi(`--gelen ${g}: kalem bulunamadı ya da birden fazla`);
      gelen[eslesen[0].id] = Number(adet);
    }
  }
  const r = await rpc<{ partiler: { parti: string; gelen: number; siparis_adet: number; birim_maliyet_eur: number; onhesap_birim_eur: number | null }[] }>("mal_kabul", {
    p_siparis: sip?.id ?? null, p_sevkiyat: svk?.id ?? null, p_gelen: gelen, p_navlun_eur: sayiAl(a, "navlun", 0), p_gumruk_eur: sayiAl(a, "gumruk", 0),
    p_kdv_eur: sayiAl(a, "kdv", 0), p_banka_eur: sayiAl(a, "banka", 0), p_masraflar_kasadan: !bayrak(a, "kasadan-degil"),
  });
  cikti(r, `Mal kabul edildi:\n${r.partiler.map((p) => `${p.parti}: ${p.gelen}/${p.siparis_adet} geldi · birim maliyet ${eur(p.birim_maliyet_eur)} (ön-hesap ${eur(p.onhesap_birim_eur)})${p.gelen < p.siparis_adet ? " ! EKSİK TESLİM" : ""}${p.onhesap_birim_eur && Math.abs(p.birim_maliyet_eur - p.onhesap_birim_eur) / p.onhesap_birim_eur > 0.1 ? " ! ön-hesaptan %10+ fark" : ""}`).join("\n")}`);
});
komut("hizli-alim", "Satın Alma", "hizli-alim --tedarikci TED-.. --urun KOD --adet .. --fiyat .. --para TRY [--masraf €] [--kasadan-degil] --onaylandi", async (a) => {
  onaySart(a);
  const ted = await kodlaBul("tedarikciler", tek(a, "tedarikci"));
  const u = await urunBul(tek(a, "urun"));
  const r = await rpc<{ siparis: string; partiler: { birim_maliyet_eur: number }[] }>("hizli_alim", { p_tedarikci: ted.id, p_urun: u.id, p_adet: sayiAl(a, "adet"), p_birim_fiyat: sayiAl(a, "fiyat"), p_para: tek(a, "para"), p_masraf_eur: sayiAl(a, "masraf", 0), p_mal_kasadan: !bayrak(a, "kasadan-degil") });
  cikti(r, `${r.siparis}: ${u.ad_tr} stoğa girdi · birim maliyet ${eur(r.partiler[0].birim_maliyet_eur)}`);
});

// ===== Tedarikçi İlişkileri =====
komut("tedarikciler", "Tedarikçi", "Tedarikçi listesi ve ortalama puanlar", async () => {
  const [t, p] = await Promise.all([sorgu(db().from("tedarikciler").select("id, kod, ad, ulke, sehir, urun_gruplari, odeme_sarti, teslim_suresi_gun").eq("aktif", true).order("kod")), sorgu(db().from("tedarikci_puanlari").select("tedarikci_id, kalite, teslimat, fiyat, iletisim"))]);
  const v = t.map((x: { id: string }) => { const ps = p.filter((y: { tedarikci_id: string }) => y.tedarikci_id === x.id); return { ...x, puan: ps.length ? ps.reduce((s: number, y: { kalite: number; teslimat: number; fiyat: number; iletisim: number }) => s + (y.kalite + y.teslimat + y.fiyat + y.iletisim) / 4, 0) / ps.length : null }; });
  cikti(v, v.map((x: { kod: string; ad: string; sehir: string; urun_gruplari: string; puan: number | null }) => `${x.kod} ${x.ad} (${x.sehir}) · ${x.urun_gruplari} · puan ${x.puan?.toFixed(1) ?? "—"}`).join("\n"));
});
komut("tedarikci-not", "Tedarikçi", "tedarikci-not --tedarikci TED-.. --metin .. [--tur gorusme|mesaj|not|sikayet|hatirlatma] [--hatirlat YYYY-MM-DD]", async (a) => {
  const t = await kodlaBul("tedarikciler", tek(a, "tedarikci"));
  await sorgu(db().from("tedarikci_notlari").insert({ tedarikci_id: t.id, metin: tek(a, "metin"), tur: tek(a, "tur", false) || "not", hatirlatma_tarihi: tek(a, "hatirlat", false) || null }).select("id"));
  cikti({ ok: true }, "Not kaydedildi");
});
komut("teklif-ekle", "Tedarikçi", "teklif-ekle --tedarikci TED-.. (--urun KOD|--tanim ..) --fiyat .. --para .. --adet .. [--moq ..] [--mense TR|CN] [--teslim-gun ..] [--gecerlilik ..]", async (a) => {
  const t = await kodlaBul("tedarikciler", tek(a, "tedarikci"));
  const u = tek(a, "urun", false) ? await urunBul(tek(a, "urun")) : null;
  const r = await sorgu(db().from("teklifler").insert({ tedarikci_id: t.id, urun_id: u?.id ?? null, urun_tanimi: tek(a, "tanim", false) || u?.ad_tr || "", birim_fiyat: sayiAl(a, "fiyat"), para: tek(a, "para"), adet: sayiAl(a, "adet"),
    moq: a.secenek["moq"] ? sayiAl(a, "moq") : null, mense: tek(a, "mense", false) || "TR", teslim_suresi_gun: a.secenek["teslim-gun"] ? sayiAl(a, "teslim-gun") : null, gecerlilik: tek(a, "gecerlilik", false) || null }).select("kod").single());
  cikti(r, `Teklif kaydedildi: ${r.kod}`);
});
komut("hatirlatmalar", "Tedarikçi", "Vadesi gelen tedarikçi hatırlatmaları", async () => {
  const r = await sorgu(db().from("tedarikci_notlari").select("id, metin, hatirlatma_tarihi, tedarikci:tedarikciler(kod, ad)").eq("tamamlandi", false).not("hatirlatma_tarihi", "is", null).lte("hatirlatma_tarihi", bugun()));
  cikti(r, r.length ? r.map((x: { hatirlatma_tarihi: string; metin: string; tedarikci: { kod: string; ad: string } }) => `${x.hatirlatma_tarihi} ${x.tedarikci.kod} ${x.tedarikci.ad}: ${x.metin}`).join("\n") : "Hatırlatma yok");
});

// ===== Finans =====
komut("tahsilat", "Finans", "tahsilat --musteri MUS-.. --tutar .. [--para EUR] [--aciklama ..] --onaylandi", async (a) => {
  onaySart(a);
  const m = await kodlaBul("musteriler", tek(a, "musteri"), "id, kod, ad");
  await rpc("tahsilat_ekle", { p_musteri: m.id, p_tutar: sayiAl(a, "tutar"), p_para: tek(a, "para", false) || "EUR", p_aciklama: tek(a, "aciklama", false) });
  cikti({ ok: true }, `Tahsilat kaydedildi: ${m.ad}`);
});
komut("bozdurma", "Finans", "bozdurma --eur 2200 --para TRY --alinan 123000 --onaylandi (gerçek kur kaydedilir)", async (a) => {
  onaySart(a);
  const kur = await rpc<number>("doviz_bozdur", { p_eur: sayiAl(a, "eur"), p_para: tek(a, "para"), p_alinan: sayiAl(a, "alinan"), p_aciklama: tek(a, "aciklama", false) });
  cikti({ kur }, `Kur: 1 € = ${Number(kur).toFixed(4)} ${tek(a, "para")}`);
});
komut("konsinye-gonder", "Satış", "konsinye-gonder --musteri MUS-.. --kalem KOD:adet [...] [--limit-onay] --onaylandi", async (a) => {
  onaySart(a);
  const m = await kodlaBul("musteriler", tek(a, "musteri"), "id, kod, ad");
  const k = [];
  for (const x of kalemler(a, false)) k.push({ urun_id: (await urunBul(x.kod)).id, adet: x.adet });
  await rpc("konsinye_gonder", { p_musteri: m.id, p_kalemler: k, p_limit_onay: bayrak(a, "limit-onay") });
  cikti({ ok: true }, `Konsinye gönderildi: ${m.ad}`);
});

// ===== Görsel Ajans =====
komut("foto-indir", "Görsel", "foto-indir <KOD> [--hedef klasör] — ürünün ana (ham) fotoğrafını indirir (mock-up için)", async (a) => {
  const u = await urunBul(a.konum[0] ?? tek(a, "urun"));
  const m = await sorgu(db().from("urunler").select("medya:medya!urunler_ana_gorsel_fk(yol)").eq("id", u.id).single());
  const yol = (m.medya as { yol: string } | null)?.yol;
  if (!yol) throw new OpsHatasi(`${u.kod}: fotoğraf yok. Kullanıcıdan beyaz zeminli fotoğraf isteyin (ürün sayfasından yüklenir).`);
  const { data, error } = await db().storage.from("medya").download(yol);
  if (error) throw new OpsHatasi(error.message);
  const hedef = tek(a, "hedef", false) || "cikti/gorsel";
  mkdirSync(hedef, { recursive: true });
  const dosya = join(hedef, `${u.kod}-ham${extname(yol)}`);
  writeFileSync(dosya, Buffer.from(await data.arrayBuffer()));
  cikti({ dosya }, `İndirildi: ${dosya}`);
});
komut("medya-ekle", "Görsel", "medya-ekle --urun KOD --dosya yol.png --tur mockup|temiz|sahne [--kanal instagram_post|story|kare] — yükler, onay kuyruğuna koyar", async (a) => {
  const u = await urunBul(tek(a, "urun"));
  const dosya = tek(a, "dosya");
  const tur = tek(a, "tur");
  if (!["mockup", "temiz", "sahne"].includes(tur)) throw new OpsHatasi("--tur mockup|temiz|sahne olmalı");
  const uz = extname(dosya).toLowerCase();
  const tip = uz === ".png" ? "image/png" : uz === ".webp" ? "image/webp" : "image/jpeg";
  const yol = `urunler/${u.id}/${tur}-${tek(a, "kanal", false) || "genel"}-${Date.now()}${uz}`;
  const { error } = await db().storage.from("medya").upload(yol, readFileSync(dosya), { contentType: tip });
  if (error) throw new OpsHatasi(error.message);
  const m = await sorgu(db().from("medya").insert({ urun_id: u.id, tur, kanal: tek(a, "kanal", false) || null, yol, onayli: false }).select("id").single());
  const onayId = await kuyrugaEkle({ tur: "gorsel", baslik: `${u.kod} ${u.ad_tr}: ${tur} (${tek(a, "kanal", false) || "genel"})`, ozet: basename(dosya), kaynak_tablo: "medya", kaynak_id: m.id, departman: "gorsel", olusturan: tek(a, "olusturan", false) || "gorsel-ajans" });
  cikti({ medya_id: m.id, onay_id: onayId, yol }, `Yüklendi, onay bekliyor: ${yol} (onay id ${onayId})`);
});

komut("mockup", "Görsel", "mockup <KOD> [--bant \"E RE\"] [--eski-fiyat ..] [--fiyat ..] — fotoğraftan tek Instagram mock-up'ı üretir, yükler, onaya koyar (LLM kullanmaz, ücretsiz)", async (a) => {
  const u = await urunBul(a.konum[0] ?? tek(a, "urun"));
  const yuklenen = await mockupUret(u, a);
  cikti({ urun: u.kod, yuklenen }, `${u.kod}: ${yuklenen.length} mock-up üretildi ve onaya kondu\n${yuklenen.map((y) => `  ${y.kanal}: ${y.dosya}`).join("\n")}\nStüdyo denetçisi bu dosyalara bakmalı (ürün düzgün kesilmiş mi, yazı ve fiyat doğru mu).`);
});

/** Ana fotoğrafı son mock-up'tan yeni olan (ya da hiç mock-up'ı olmayan) ürünler. */
async function mockupBekleyenler() {
  const urunler = await sorgu(db().from("urunler").select("id, kod, ad_tr, ad_sq, aktif, liste_fiyat_eur, kategori_id, ana:medya!urunler_ana_gorsel_fk(olusturma, tur)").not("ana_gorsel_id", "is", null));
  const mock = await sorgu(db().from("medya").select("urun_id, olusturma").eq("tur", "mockup"));
  const son = new Map<string, string>();
  for (const m of mock as { urun_id: string; olusturma: string }[]) if (!son.has(m.urun_id) || son.get(m.urun_id)! < m.olusturma) son.set(m.urun_id, m.olusturma);
  // "temiz" = aynı fotoğrafın iyileştirilmiş hâli (gorsel-iyilestir): ürün değişmedi, mock-up'ı varsa yenisi gerekmez
  return (urunler as (Awaited<ReturnType<typeof urunBul>> & { ana: { olusturma: string; tur: string } | null })[])
    .filter((u) => u.ana && (!son.has(u.id) || (u.ana.tur !== "temiz" && Date.parse(son.get(u.id)!) < Date.parse(u.ana.olusturma))));
}

komut("mockup-otomatik", "Görsel", "mockup-otomatik — yeni fotoğrafı olan her ürüne mock-up üretir, onaya koyar (fiyat yoksa fiyatsız yapar). Otomatik iş bunu çalıştırır.", async () => {
  const bekleyen = await mockupBekleyenler();
  const sonuclar: { urun: string; durum: string }[] = [];
  for (const u of bekleyen) {
    try {
      const y = await mockupUret(u);
      sonuclar.push({ urun: u.kod, durum: `${y.length} mock-up onaya kondu${u.liste_fiyat_eur === null ? " (fiyat yok, fiyatsız yapıldı)" : ""}` });
    } catch (e) {
      sonuclar.push({ urun: u.kod, durum: `hata: ${(e as Error).message}` });
    }
  }
  cikti({ sonuclar }, sonuclar.length ? sonuclar.map((s) => `${s.urun}: ${s.durum}`).join("\n") : "Mock-up bekleyen ürün yok");
  if (sonuclar.some((s) => s.durum.startsWith("hata"))) process.exitCode = 1;
});

komut("zincir-bekleyen", "Pazarlama", "zincir-bekleyen — mock-up'ı onaylanmış, Arnavutça çevirisi onay beklemeyen ama henüz içerik/ilan hazırlanmamış ürünler (otomatik pazarlama zinciri bunları işler)", async () => {
  const onayli = await tumSayfalar((b, e) => db().from("onay_kuyrugu").select("kaynak_id").eq("tur", "gorsel").eq("kaynak_tablo", "medya").eq("durum", "onaylandi").order("kaynak_id").range(b, e));
  const ids = (onayli as { kaynak_id: string }[]).map((x) => x.kaynak_id);
  if (!ids.length) return cikti({ urunler: [] }, "Zincir bekleyen ürün yok");
  const md = await parcaliIn(ids, (p) => db().from("medya").select("urun_id").in("id", p).eq("tur", "mockup"));
  const urunIds = [...new Set((md as { urun_id: string }[]).map((m) => m.urun_id))];
  const icerik = await parcaliIn(urunIds, (p) => db().from("icerikler").select("urun_id").in("urun_id", p));
  const yapilmis = new Set((icerik as { urun_id: string }[]).map((x) => x.urun_id));
  // Arnavutça çeviri önerisi onay bekliyorsa içerik/ilan çeviri onaylanana kadar beklesin (başlık Arnavutça adla yazılsın)
  const cevBek = await tumSayfalar<{ kaynak_id: string }>((b, e) => db().from("onay_kuyrugu").select("kaynak_id").eq("kaynak_tablo", "ceviri_onerileri").eq("durum", "beklemede").order("kaynak_id").range(b, e));
  const cevUrun = new Set((await parcaliIn<{ urun_id: string }>(cevBek.map((b) => b.kaynak_id), (p) => db().from("ceviri_onerileri").select("urun_id").in("id", p))).map((o) => o.urun_id));
  const bekleyen = urunIds.filter((id) => !yapilmis.has(id) && !cevUrun.has(id));
  const ur = await parcaliIn(bekleyen, (p) => db().from("urunler").select("kod, ad_tr, liste_fiyat_eur").in("id", p));
  cikti({ urunler: ur }, ur.length ? (ur as { kod: string; ad_tr: string; liste_fiyat_eur: number | null }[]).map((u) => `${u.kod} ${u.ad_tr} · fiyat: ${eur(u.liste_fiyat_eur)}`).join("\n") : "Zincir bekleyen ürün yok");
});

async function mockupUret(u: Awaited<ReturnType<typeof urunBul>>, a: Argumanlar = { komut: "", konum: [], secenek: {} }) {
  const fiyat = a.secenek["fiyat"] ? sayiAl(a, "fiyat") : u.liste_fiyat_eur;
  const m = await sorgu(db().from("urunler").select("medya:medya!urunler_ana_gorsel_fk(yol)").eq("id", u.id).single());
  const yol = (m.medya as { yol: string } | null)?.yol;
  if (!yol) throw new OpsHatasi(`${u.kod}: fotoğraf yok. Kullanıcıdan beyaz zeminli fotoğraf isteyin (ürün sayfasından yüklenir).`);
  const { data, error } = await db().storage.from("medya").download(yol);
  if (error) throw new OpsHatasi(error.message);
  const klasor = join("cikti", "gorsel", u.kod);
  mkdirSync(klasor, { recursive: true });
  const ham = join(klasor, `ham${extname(yol)}`);
  writeFileSync(ham, Buffer.from(await data.arrayBuffer()));
  const marka = (await sorgu(db().from("ayarlar").select("deger").eq("anahtar", "marka").maybeSingle()))?.deger ?? {};
  const { execFileSync } = await import("node:child_process");
  const argv = ["gorsel/mockup.py", "--foto", ham, "--ad", u.ad_sq || u.ad_tr, ...(fiyat === null ? [] : ["--fiyat", String(fiyat)]), "--cikti", klasor,
    "--marka", marka.ad ?? "Moto ERP", "--alt", marka.slogan_sq ?? "", "--renk", marka.renk ?? "#e4572e"];
  if (tek(a, "bant", false)) argv.push("--bant", tek(a, "bant"));
  if (a.secenek["eski-fiyat"]) argv.push("--eski-fiyat", String(sayiAl(a, "eski-fiyat")));
  let dosyalar: Record<string, string>;
  try {
    dosyalar = JSON.parse(execFileSync("python3", argv, { encoding: "utf8" }));
  } catch (e) {
    const out = String((e as { stdout?: string }).stdout ?? e);
    throw new OpsHatasi(out.includes("DURDU:") ? out.trim().replace(/^DURDU:\s*/, "") : `mockup.py hatası: ${out}`);
  }
  const yuklenen = [];
  for (const [kanal, dosya] of Object.entries(dosyalar)) {
    if (kanal === "temiz") continue;
    const uz = extname(dosya).toLowerCase();
    const hedef = `urunler/${u.id}/mockup-${kanal}-${Date.now()}${uz}`;
    const up = await db().storage.from("medya").upload(hedef, readFileSync(dosya), { contentType: uz === ".png" ? "image/png" : "image/jpeg" });
    if (up.error) throw new OpsHatasi(up.error.message);
    const md = await sorgu(db().from("medya").insert({ urun_id: u.id, tur: "mockup", kanal, yol: hedef, onayli: false, genislik: null, yukseklik: null }).select("id").single());
    const onayId = await kuyrugaEkle({ tur: "gorsel", baslik: `${u.kod} ${u.ad_tr}: mock-up (${kanal})`, ozet: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/medya/${hedef}`, kaynak_tablo: "medya", kaynak_id: md.id, departman: "gorsel", olusturan: "gorsel-ajans" });
    yuklenen.push({ kanal, dosya, onay_id: onayId });
  }
  return yuklenen;
}

komut("fiyat-yuvarla", "Stok", `fiyat-yuvarla [--onaylandi] — perakende ve toptan fiyatları satış fiyatına yuvarlar (hep yukarı). Perakende: ${PAHALI_ESIK} € altı ,90 · üstü 5'in katı. Toptan: 10 € altı 0,50 · 10–${PAHALI_ESIK} € tam euro · üstü 5'in katı. Onaysız: sadece önizleme`, async (a) => {
  type U = { id: string; kod: string; katalog_kodu: string; ad_tr: string; aktif: boolean; liste_fiyat_eur: number | null; toptan_fiyat_eur: number | null };
  const tum: U[] = [];
  for (let i = 0; ; i += 1000) {
    const sayfa = await sorgu(db().from("urunler").select("id, kod, katalog_kodu, ad_tr, aktif, liste_fiyat_eur, toptan_fiyat_eur").order("kod").range(i, i + 999));
    tum.push(...sayfa);
    if (sayfa.length < 1000) break;
  }
  const degisen = tum.map((u) => {
    const l = u.liste_fiyat_eur === null ? null : Number(u.liste_fiyat_eur);
    const t = u.toptan_fiyat_eur === null ? null : Number(u.toptan_fiyat_eur);
    const yl = l === null ? null : perakendeYuvarla(l);
    const yt = t === null ? null : toptanYuvarla(t);
    const yeniKod = yt === null ? u.katalog_kodu : `${u.kod}-${String(Math.round(yt * 100)).padStart(5, "0")}`;
    return { ...u, l, t, yl, yt, yeniKod };
  }).filter((x) => x.yl !== x.l || x.yt !== x.t);
  const art = (e: number | null, y: number | null) => (e && y ? (y - e) / e : 0);
  const ort = (v: number[]) => (v.length ? v.reduce((p, c) => p + c, 0) / v.length : 0);
  const pl = degisen.filter((x) => x.yl !== x.l), tp = degisen.filter((x) => x.yt !== x.t);
  const ters = degisen.filter((x) => x.yl !== null && x.yt !== null && x.yt >= x.yl);
  const kodDeg = degisen.filter((x) => x.yeniKod !== x.katalog_kodu);
  const yuzde_ = (n: number) => `%${(n * 100).toFixed(1)}`;
  const enCok = (v: typeof degisen, f: (x: (typeof degisen)[0]) => number) => v.reduce((m, x) => (f(x) > f(m) ? x : m), v[0]);
  const ornek = [...degisen.filter((x) => (x.l ?? 0) < PAHALI_ESIK).slice(0, 4), ...degisen.filter((x) => (x.l ?? 0) >= PAHALI_ESIK).slice(0, 4)];
  const ozet = {
    urun_sayisi: tum.length, degisen: degisen.length, satista_degisen: degisen.filter((x) => x.aktif).length,
    perakende: { degisen: pl.length, ort_artis: ort(pl.map((x) => art(x.l, x.yl))), en_cok: pl.length ? (() => { const m = enCok(pl, (x) => art(x.l, x.yl)); return { kod: m.katalog_kodu, eski: m.l, yeni: m.yl }; })() : null },
    toptan: { degisen: tp.length, ort_artis: ort(tp.map((x) => art(x.t, x.yt))), en_cok: tp.length ? (() => { const m = enCok(tp, (x) => art(x.t, x.yt)); return { kod: m.katalog_kodu, eski: m.t, yeni: m.yt }; })() : null },
    kod_degisen: kodDeg.length, bayi_perakendeyi_gecen: ters.map((x) => x.katalog_kodu),
    ornekler: ornek.map((x) => ({ kod: x.katalog_kodu, ad: x.ad_tr, perakende: [x.l, x.yl], toptan: [x.t, x.yt], yeni_kod: x.yeniKod })),
  };
  if (bayrak(a, "onaylandi")) {
    if (ters.length) throw new OpsHatasi(`Toptan fiyat perakendeye eşit/üstünde olacak ürünler var: ${ters.map((x) => x.katalog_kodu).join(", ")}. Önce bunları düzeltin.`);
    let n = 0;
    for (const x of degisen) {
      await sorgu(db().from("urunler").update({ liste_fiyat_eur: x.yl, toptan_fiyat_eur: x.yt }).eq("id", x.id));
      n++;
    }
    return cikti({ ...ozet, yazildi: n }, `${n} ürünün fiyatı yuvarlandı (eski fiyatlar işlem kaydında). Ürün kodu değişen: ${kodDeg.length}`);
  }
  cikti(ozet, [
    `Fiyat yuvarlama ÖNİZLEMESİ (kayıt yazılmadı) — ${degisen.length}/${tum.length} ürün değişir (${ozet.satista_degisen} satışta)`,
    `Perakende: ${pl.length} ürün, ortalama artış ${yuzde_(ozet.perakende.ort_artis)}${ozet.perakende.en_cok ? `, en çok: ${ozet.perakende.en_cok.kod} ${eur(ozet.perakende.en_cok.eski)} → ${eur(ozet.perakende.en_cok.yeni)}` : ""}`,
    `Toptan:    ${tp.length} ürün, ortalama artış ${yuzde_(ozet.toptan.ort_artis)}${ozet.toptan.en_cok ? `, en çok: ${ozet.toptan.en_cok.kod} ${eur(ozet.toptan.en_cok.eski)} → ${eur(ozet.toptan.en_cok.yeni)}` : ""}`,
    `Ürün kodu değişecek: ${kodDeg.length} (kod toptan fiyattan üretilir)`,
    ters.length ? `UYARI: toptan ≥ perakende olacak: ${ters.map((x) => x.katalog_kodu).join(", ")}` : "Kontrol: tüm ürünlerde toptan < perakende ✓",
    "Örnekler (perakende | toptan | yeni kod):",
    ...ornek.map((x) => `  ${x.katalog_kodu} ${x.ad_tr.slice(0, 32)}: ${eur(x.l)} → ${eur(x.yl)} | ${eur(x.t)} → ${eur(x.yt)} | ${x.yeniKod}`),
  ].join("\n"));
});

// ===== Görsel iyileştirme (yapay zekâ yok, ücretsiz) =====
komut("gorsel-iyilestir", "Görsel", "gorsel-iyilestir [KOD ...] [--hepsi] [--onaylandi] — ana fotoğrafı kırpar, zemini beyazlatır, 1200×1200 kareye büyütür. Onaysız: sadece cikti/gorsel-iyilestir/ klasörüne önizleme üretir. --onaylandi: yükler ve ana görsel yapar (eski fotoğraf silinmez)", async (a) => {
  const hepsi = bayrak(a, "hepsi");
  const kodlar = a.konum.map((k) => k.toUpperCase());
  if (!hepsi && !kodlar.length) throw new OpsHatasi("Ürün kodu verin ya da --hepsi yazın");
  const yaz_ = bayrak(a, "onaylandi");
  const tum: { id: string; kod: string; katalog_kodu: string; ad_tr: string; ana: { yol: string; tur: string } | null }[] = [];
  for (let i = 0; ; i += 1000) {
    const sayfa = await sorgu(db().from("urunler").select("id, kod, katalog_kodu, ad_tr, ana:medya!urunler_ana_gorsel_fk(yol, tur)").not("ana_gorsel_id", "is", null).order("kod").range(i, i + 999));
    tum.push(...sayfa);
    if (sayfa.length < 1000) break;
  }
  const liste = tum.filter((u) => u.ana && u.ana.tur !== "temiz" && u.ana.tur !== "mockup" && (hepsi || kodlar.includes(u.kod.toUpperCase()) || kodlar.includes(u.katalog_kodu.toUpperCase())));
  const klasor = join("cikti", "gorsel-iyilestir");
  mkdirSync(klasor, { recursive: true });
  const { execFileSync } = await import("node:child_process");
  const sonuc: { kod: string; dosya?: string; dusuk?: boolean; hata?: string }[] = [];
  for (const u of liste) {
    try {
      const { data, error } = await db().storage.from("medya").download(u.ana!.yol);
      if (error) throw new Error(error.message);
      const ham = join(klasor, `${u.katalog_kodu}-ham${extname(u.ana!.yol)}`);
      const dosya = join(klasor, `${u.katalog_kodu}.jpg`);
      writeFileSync(ham, Buffer.from(await data.arrayBuffer()));
      let bilgi: { dusuk_cozunurluk: boolean };
      try {
        bilgi = JSON.parse(execFileSync("python3", ["gorsel/iyilestir.py", "--foto", ham, "--cikti", dosya, "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
      } catch (e) {
        throw new Error(String((e as { stderr?: string }).stderr ?? e).trim().replace(/^DURDU:\s*/, ""));
      }
      if (yaz_) {
        const hedef = `urunler/${u.id}/temiz-${Date.now()}.jpg`;
        const up = await db().storage.from("medya").upload(hedef, readFileSync(dosya), { contentType: "image/jpeg" });
        if (up.error) throw new Error(up.error.message);
        const md = await sorgu(db().from("medya").insert({ urun_id: u.id, tur: "temiz", yol: hedef, onayli: true, genislik: 1200, yukseklik: 1200 }).select("id").single());
        await sorgu(db().from("urunler").update({ ana_gorsel_id: md.id }).eq("id", u.id));
      }
      sonuc.push({ kod: u.katalog_kodu, dosya, dusuk: bilgi.dusuk_cozunurluk });
    } catch (e) {
      sonuc.push({ kod: u.katalog_kodu, hata: (e as Error).message });
    }
  }
  const hata = sonuc.filter((s) => s.hata);
  const dusuk = sonuc.filter((s) => s.dusuk);
  cikti({ islenen: sonuc.length - hata.length, yazildi: yaz_, dusuk_cozunurluk: dusuk.map((s) => s.kod), hatalar: hata },
    `${sonuc.length - hata.length} görsel iyileştirildi${yaz_ ? " ve ana görsel yapıldı (eski fotoğraflar duruyor)" : ` (önizleme: ${klasor}/ — kaydetmek için --onaylandi)`}` +
    (dusuk.length ? `\nÇok küçük fotoğraf (500 pikselden küçük, yenisi çekilirse daha iyi olur): ${dusuk.length} ürün` : "") +
    (hata.length ? `\nHata: ${hata.map((h) => `${h.kod}: ${h.hata}`).join("; ")}` : "") +
    (liste.length === 0 ? "\nİyileştirilecek görsel yok (hepsi zaten iyileştirilmiş ya da fotoğraf yok)." : ""));
  if (hata.length) process.exitCode = 1;
});

// ===== Arnavutça çeviri önerisi =====
komut("ceviri-bekleyen", "İçerik", "ceviri-bekleyen — Arnavutça adı ya da açıklaması boş olan (ve bekleyen önerisi olmayan) ürünler; Türkçe bilgileriyle birlikte", async () => {
  const urunler = await tumSayfalar((b, e) => db().from("urunler").select("id, kod, ad_tr, ad_sq, aciklama_tr, aciklama_sq, liste_fiyat_eur").order("kod").range(b, e));
  const bekleyen = await tumSayfalar<{ kaynak_id: string }>((b, e) => db().from("onay_kuyrugu").select("kaynak_id").eq("kaynak_tablo", "ceviri_onerileri").eq("durum", "beklemede").order("kaynak_id").range(b, e));
  const oneriler = await parcaliIn(bekleyen.map((b) => b.kaynak_id), (p) => db().from("ceviri_onerileri").select("urun_id").in("id", p));
  const var_ = new Set((oneriler as { urun_id: string }[]).map((o) => o.urun_id));
  const liste = (urunler as { id: string; kod: string; ad_tr: string; ad_sq: string; aciklama_tr: string; aciklama_sq: string }[])
    .filter((u) => !var_.has(u.id) && (u.ad_sq.trim() === "" || (u.aciklama_tr.trim() !== "" && u.aciklama_sq.trim() === "")))
    .map((u) => ({ kod: u.kod, ad_tr: u.ad_tr, ad_sq: u.ad_sq, aciklama_tr: u.aciklama_tr, aciklama_sq: u.aciklama_sq }));
  cikti({ urunler: liste }, liste.length ? liste.map((u) => `${u.kod} · ${u.ad_tr}${u.ad_sq ? "" : "  [Arnavutça ad yok]"}${u.aciklama_tr && !u.aciklama_sq ? "  [Arnavutça açıklama yok]" : ""}`).join("\n") : "Çeviri bekleyen ürün yok");
});
komut("ceviri-oner", "İçerik", "ceviri-oner --urun KOD [--ad-sq ..] [--aciklama-sq ..] — Arnavutça ad/açıklama ÖNERİSİ; onay kuyruğuna düşer, onaylanınca yalnız boş alanlar dolar", async (a) => {
  const u = await urunBul(a.konum[0] ?? tek(a, "urun"));
  const adSq = tek(a, "ad-sq", false).trim();
  const acSq = tek(a, "aciklama-sq", false).trim();
  if (!adSq && !acSq) throw new OpsHatasi("--ad-sq ve/veya --aciklama-sq verin");
  const tam = await sorgu(db().from("urunler").select("ad_tr, aciklama_tr, ad_sq, aciklama_sq").eq("id", u.id).single());
  const r = await sorgu(db().from("ceviri_onerileri").insert({ urun_id: u.id, ad_sq: adSq, aciklama_sq: acSq }).select("id").single());
  const ozet = [
    adSq ? `Ad — Türkçe: ${tam.ad_tr}\nAd — Arnavutça (öneri): ${adSq}` : "",
    acSq ? `Açıklama — Türkçe: ${tam.aciklama_tr}\nAçıklama — Arnavutça (öneri): ${acSq}` : "",
    "—\nOnaylayınca yalnız ürünün BOŞ Arnavutça alanları dolar. Çeviri yapay zekâ önerisidir; yayınlamadan önce bir Arnavutça bilene okutun.",
  ].filter(Boolean).join("\n\n");
  const onayId = await kuyrugaEkle({ tur: "ceviri", baslik: `${u.kod} ${u.ad_tr}: Arnavutça çeviri önerisi`, ozet, kaynak_tablo: "ceviri_onerileri", kaynak_id: r.id, departman: "icerik", olusturan: tek(a, "olusturan", false) || "icerik-ajani" });
  cikti({ oneri_id: r.id, onay_id: onayId }, `Çeviri önerisi onay kuyruğuna kondu (onay id ${onayId})`);
});

// ===== Dijital Pazarlama / Reklam ve İçerik =====
komut("kampanya-ekle", "Pazarlama", "kampanya-ekle --ad .. --amac .. --urun KOD [--urun KOD] [--kanal instagram ..] [--hedef ..] [--baslangic ..] [--bitis ..] [--butce ..] [--kampanya-fiyati KOD=fiyat]", async (a) => {
  const r = await sorgu(db().from("kampanyalar").insert({ ad: tek(a, "ad"), amac: tek(a, "amac", false), hedef_kitle: tek(a, "hedef", false), baslangic: tek(a, "baslangic", false) || null,
    bitis: tek(a, "bitis", false) || null, kanallar: a.secenek["kanal"] ?? [], butce_eur: sayiAl(a, "butce", 0), durum: "taslak", olusturan: tek(a, "olusturan", false) || "dijital-pazarlama" }).select("id, kod").single());
  const kf = Object.fromEntries((a.secenek["kampanya-fiyati"] ?? []).map((x) => { const [k, f] = x.split("="); return [k.toUpperCase(), Number(f.replace(",", "."))]; }));
  for (const kod of a.secenek["urun"] ?? []) {
    const u = await urunBul(kod);
    await sorgu(db().from("kampanya_urunleri").insert({ kampanya_id: r.id, urun_id: u.id, kampanya_fiyati_eur: kf[u.kod] ?? null }).select("urun_id"));
  }
  const onayId = await kuyrugaEkle({ tur: "kampanya", baslik: `Kampanya ${r.kod}: ${tek(a, "ad")}`, ozet: `${tek(a, "amac", false)}\nÜrünler: ${(a.secenek["urun"] ?? []).join(", ")}\nKanallar: ${(a.secenek["kanal"] ?? []).join(", ")} · Bütçe ${eur(sayiAl(a, "butce", 0))}`, kaynak_tablo: "kampanyalar", kaynak_id: r.id, departman: "pazarlama", olusturan: tek(a, "olusturan", false) || "dijital-pazarlama" });
  cikti({ kampanya: r.kod, onay_id: onayId }, `Kampanya taslağı ${r.kod} (onay id ${onayId})`);
});
komut("icerik-ekle", "İçerik", "icerik-ekle --urun KOD --kanal instagram_post|instagram_story|instagram_reels|tiktok|facebook_post|facebook_marketplace|whatsapp_katalog|whatsapp_durum --dil sq|tr --metin .. [--baslik ..] [--etiketler ..] [--kampanya KMP-..] [--tarih ..] — kurallı denetim + onay kuyruğu", async (a) => {
  const u = await urunBul(tek(a, "urun"));
  const kmp = tek(a, "kampanya", false) ? await kodlaBul("kampanyalar", tek(a, "kampanya")) : null;
  const metin = tek(a, "metin");
  const kanal = tek(a, "kanal");
  const dil = tek(a, "dil", false) || "sq";
  const s = await sorgu(db().from("stok_durumu").select("depo").eq("urun_id", u.id).single());
  let fiyat = u.liste_fiyat_eur === null ? null : Number(u.liste_fiyat_eur);
  if (kmp) { const kf = await sorgu(db().from("kampanya_urunleri").select("kampanya_fiyati_eur").eq("kampanya_id", kmp.id).eq("urun_id", u.id).maybeSingle()); if (kf?.kampanya_fiyati_eur) fiyat = Number(kf.kampanya_fiyati_eur); }
  const bulgular = icerikDenetle({ kanal, metin, dil }, { liste_fiyat_eur: fiyat, aktif: u.aktif, stok: s.depo });
  if (sonuc(bulgular) === "KALDI" && !bayrak(a, "yine-de-kaydet")) {
    cikti({ sonuc: "KALDI", bulgular }, `KALDI — içerik KAYDEDİLMEDİ, düzeltip tekrar deneyin:\n${bulguYaz(bulgular)}`);
    process.exitCode = 1;
    return;
  }
  const ana = await sorgu(db().from("urunler").select("ana_gorsel_id").eq("id", u.id).single());
  const r = await sorgu(db().from("icerikler").insert({ urun_id: u.id, kampanya_id: kmp?.id ?? null, kanal, dil, baslik: tek(a, "baslik", false), metin, etiketler: tek(a, "etiketler", false),
    medya_id: ana.ana_gorsel_id, planlanan_tarih: tek(a, "tarih", false) || null, olusturan: tek(a, "olusturan", false) || "icerik-ajani",
    denetci_sonucu: sonuc(bulgular) === "KALDI" ? `KALDI — ${bulgular.filter((b) => b.seviye === "KALDI").map((b) => b.mesaj).join("; ")}` : "" }).select("id").single());
  const onayId = await kuyrugaEkle({ tur: "icerik", baslik: `${u.kod} ${kanal} (${dil})${kmp ? ` · ${kmp.kod}` : ""}`, ozet: `${metin}${tek(a, "etiketler", false) ? `\n${tek(a, "etiketler")}` : ""}\n—\nKurallı denetim:\n${bulguYaz(bulgular)}`,
    kaynak_tablo: "icerikler", kaynak_id: r.id, departman: "icerik", olusturan: tek(a, "olusturan", false) || "icerik-ajani",
    denetci_sonucu: sonuc(bulgular) === "KALDI" ? `KALDI — ${bulgular.filter((b) => b.seviye === "KALDI").map((b) => b.mesaj).join("; ")}` : "" });
  cikti({ icerik_id: r.id, onay_id: onayId, sonuc: sonuc(bulgular), bulgular }, `İçerik taslağı (onay id ${onayId}) — kurallı denetim: ${sonuc(bulgular)}\n${bulguYaz(bulgular)}`);
  if (sonuc(bulgular) === "KALDI") process.exitCode = 1;
});
komut("icerik-yayinlandi", "İçerik", "icerik-yayinlandi --id <icerik-id> [--link ..] — kullanıcı paylaştıktan sonra işaretler", async (a) => {
  const r = await sorgu(db().from("icerikler").update({ durum: "yayinda", yayin_linki: tek(a, "link", false) }).eq("id", tek(a, "id")).eq("durum", "onayli").select("id"));
  if (!r.length) throw new OpsHatasi("Sadece onaylı içerik yayında işaretlenebilir");
  cikti({ ok: true }, "Yayında olarak işaretlendi");
});

// ===== E-ticaret ve Pazar Yeri =====
komut("ilan-hazirla", "E-ticaret", "ilan-hazirla --urun KOD --kanal meta_katalog|facebook_marketplace|gjirafa50|merrjep [--baslik ..] [--not ..] — onay kuyruğuna", async (a) => {
  const u = await urunBul(tek(a, "urun"));
  if (!u.aktif) throw new OpsHatasi(`${u.kod} satışta değil (görsel/fiyat eksik): ilan hazırlanamaz`);
  const kanal = tek(a, "kanal");
  const r = await sorgu(db().from("ilanlar").upsert({ urun_id: u.id, kanal, baslik: tek(a, "baslik", false) || u.ad_sq || u.ad_tr, fiyat_eur: u.liste_fiyat_eur, durum: "taslak", notlar: tek(a, "not", false) }, { onConflict: "urun_id,kanal" }).select("id").single());
  const onayId = await kuyrugaEkle({ tur: "ilan", baslik: `${u.kod} ${u.ad_tr} → ${kanal}`, ozet: `${tek(a, "baslik", false) || u.ad_sq || u.ad_tr} · ${eur(u.liste_fiyat_eur)}\n${tek(a, "not", false)}`, kaynak_tablo: "ilanlar", kaynak_id: r.id, departman: "eticaret", olusturan: tek(a, "olusturan", false) || "eticaret-ajani" });
  cikti({ ilan_id: r.id, onay_id: onayId }, `İlan taslağı hazır (onay id ${onayId})`);
});
komut("feed-adresi", "E-ticaret", "Meta (Facebook/Instagram Shop) katalog feed adresini gösterir", async () => {
  const a = await sorgu(db().from("ayarlar").select("deger").eq("anahtar", "feed_anahtari").single());
  const site = process.env.SITE_URL ?? "https://<site-adresiniz>";
  cikti({ url: `${site}/feed/meta?anahtar=${a.deger}` }, `Meta Commerce Manager → Katalog → Veri kaynakları → Planlı feed:\n${site}/feed/meta?anahtar=${a.deger}`);
});

// ---------------------------------------------------------------- çalıştır
async function main() {
  const a = ayristir(process.argv.slice(2));
  JSON_CIKTI = bayrak(a, "json");
  if (a.komut === "yardim" || a.komut === "help" || !KOMUTLAR[a.komut]) {
    if (a.komut !== "yardim" && a.komut !== "help") console.log(`Bilinmeyen komut: ${a.komut}\n`);
    const gruplar = new Map<string, string[]>();
    for (const [ad, k] of Object.entries(KOMUTLAR)) gruplar.set(k.departman, [...(gruplar.get(k.departman) ?? []), `  ${ad.padEnd(18)} ${k.aciklama}`]);
    console.log("ops — Moto ERP ajan aracı. Kullanım: npm run ops -- <komut> [seçenekler] [--json]\n");
    for (const [d, s] of gruplar) console.log(`[${d}]\n${s.join("\n")}\n`);
    return;
  }
  await KOMUTLAR[a.komut].calistir(a);
}

main().catch((e) => {
  const m = e instanceof OpsHatasi ? e.message : `Beklenmeyen hata: ${e?.message ?? e}`;
  if (JSON_CIKTI) console.log(JSON.stringify({ hata: m })); else console.error(`DURDU: ${m}`);
  process.exit(2);
});
