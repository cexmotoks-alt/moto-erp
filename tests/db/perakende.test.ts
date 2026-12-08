import { afterAll, describe, expect, it } from "vitest";
import { havuz, islemde, kur, stok } from "./yardimci";

afterAll(() => havuz.end());

const siparis = (kalemler: unknown, telefon = "+383 44 123 456") =>
  [`select perakende_siparis_ver('Arben Krasniqi', $1, 'Prishtinë', 'Rr. Agim Ramadani 12', $2::jsonb, 'Pas ora 17', 'sq') as kod`,
    [telefon, JSON.stringify(kalemler)]] as const;

describe("Perakende mağaza (kapıda ödeme)", () => {
  it("anonim müşteri kataloğu görür: liste fiyatı ve stok durumu var; maliyet, toptan fiyat, taslak ürün yok", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Kask", 85);
    await k.urun("Taslak", 10, false);
    await b.q(`update urunler set kod = '101', toptan_fiyat_eur = 62.5 where id = $1`, [u]);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 40)`, [u]);
    const kat = await b.olarak("anonim", null, `select * from magaza_katalog()`);
    expect(kat.length).toBe(1);
    expect(kat[0].kod).toBe("101"); // katalog kodu toptan fiyatı içerir: müşteriye düz kod
    expect(Number(kat[0].fiyat_eur)).toBe(85);
    expect(kat[0].stok_durumu).toBe("var");
    expect(JSON.stringify(kat.map(({ urun_id, gorsel_yol, ...x }) => x))).not.toMatch(/62|06250|maliyet|40\.0|Tedarik/); // kimlik/görsel yolu rastgele UUID
    // tablolara doğrudan erişim hâlâ yok
    await expect(b.olarak("anonim", null, `select * from perakende_siparisleri`)).rejects.toThrow(/permission denied/);
    await expect(b.olarak("anonim", null, `select * from urunler`)).rejects.toThrow(/permission denied/);
  }));

  it("katalog alt kategoriyle birlikte ana kategoriyi de verir (mağaza ve bayi)", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Kask Drago çene açılır", 60);
    const ana = await b.tek(`insert into kategoriler (ad_tr, ad_sq) values ('Kask', 'Helmeta') returning id`);
    const alt = await b.tek(`insert into kategoriler (ad_tr, ad_sq, ust_id) values ('Çene açılır kask', 'Helmeta me nofull', $1) returning id`, [ana.id]);
    await b.q(`update urunler set kategori_id = $1 where id = $2`, [alt.id, u]);
    const [m] = await b.olarak("anonim", null, `select * from magaza_katalog()`);
    expect([m.ana_kategori_tr, m.kategori_tr, m.ana_kategori_sq]).toEqual(["Kask", "Çene açılır kask", "Helmeta"]);
    const [bk] = await b.olarak("bayi", k.bayi, `select * from bayi_katalog()`);
    expect([bk.ana_kategori_tr, bk.kategori_tr]).toEqual(["Kask", "Çene açılır kask"]);
    // ana kategorideki ürünün ana kategorisi kendisidir
    await b.q(`update urunler set kategori_id = $1 where id = $2`, [ana.id, u]);
    const [m2] = await b.olarak("anonim", null, `select * from magaza_katalog()`);
    expect([m2.ana_kategori_tr, m2.kategori_tr]).toEqual(["Kask", "Kask"]);
  }));

  it("anonim sipariş verir → fiyatı sistem belirler → onay kuyruğuna düşer; stok değişmez", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Buf", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 30, 1.2)`, [u]);
    const [sql, p] = siparis([{ urun_id: u, adet: 3, birim_fiyat_eur: 0.01 }]);
    const [{ kod }] = await b.olarak("anonim", null, sql, [...p]);
    expect(kod).toMatch(/^PSP-\d{5}$/);
    const ps = await b.tek(`select * from perakende_siparisleri where kod = $1`, [kod]);
    expect(ps.telefon).toBe("+38344123456");
    expect(ps.odeme).toBe("kapida");
    expect(Number((await b.tek(`select sum(adet * birim_fiyat_eur) t from perakende_siparis_kalemleri where siparis_id = $1`, [ps.id])).t)).toBe(15);
    const q = await b.tek(`select * from onay_kuyrugu where kaynak_id = $1`, [ps.id]);
    expect(q.tur).toBe("perakende_siparisi");
    expect(q.durum).toBe("beklemede");
    expect((await stok(b, u)).depo).toBe(30);
  }));

  it("stok yetmezse, ürün satışta değilse, bilgi eksikse sipariş alınmaz", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Buf", 5);
    const taslak = await k.urun("Taslak", 10, false);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 2, 1.2)`, [u]);
    const [s1, p1] = siparis([{ urun_id: u, adet: 3 }]);
    await expect(b.olarak("anonim", null, s1, [...p1])).rejects.toThrow(/Stokta yeterli yok/);
    const [s2, p2] = siparis([{ urun_id: taslak, adet: 1 }]);
    await expect(b.olarak("anonim", null, s2, [...p2])).rejects.toThrow(/satışta değil/);
    const [s3, p3] = siparis([{ urun_id: u, adet: 1 }], "123");
    await expect(b.olarak("anonim", null, s3, [...p3])).rejects.toThrow(/Telefon/);
    const [s4, p4] = siparis([]);
    await expect(b.olarak("anonim", null, s4, [...p4])).rejects.toThrow(/Sepet boş/);
    const [s5, p5] = siparis([{ urun_id: u, adet: 50 }]);
    await expect(b.olarak("anonim", null, s5, [...p5])).rejects.toThrow(/Adet/);
  }));

  it("aynı telefondan en fazla 3 bekleyen sipariş", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Buf", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 30, 1.2)`, [u]);
    const [sql, p] = siparis([{ urun_id: u, adet: 1 }]);
    for (let i = 0; i < 3; i++) await b.olarak("anonim", null, sql, [...p]);
    await expect(b.olarak("anonim", null, sql, [...p])).rejects.toThrow(/bekleyen/);
  }));

  it("teyit → teslim: peşin web satışı olur, stok düşer, kasaya girer; bayi/anonim yönetemez", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Buf", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 30, 1.2)`, [u]);
    const [sql, p] = siparis([{ urun_id: u, adet: 4 }]);
    const [{ kod }] = await b.olarak("anonim", null, sql, [...p]);
    const ps = await b.tek(`select id from perakende_siparisleri where kod = $1`, [kod]);
    const q = await b.tek(`select id from onay_kuyrugu where kaynak_id = $1`, [ps.id]);
    await expect(b.olarak("anonim", null, `select perakende_siparis_onayla($1)`, [ps.id])).rejects.toThrow(/permission denied/);
    await expect(b.olarak("bayi", k.bayi, `select onay_karar($1, true)`, [q.id])).rejects.toThrow(/YETKİ YOK/);
    await expect(b.olarak("yonetici", k.yonetici, `select perakende_siparis_teslim($1)`, [ps.id])).rejects.toThrow(/teyit/);
    await b.olarak("yonetici", k.yonetici, `select onay_karar($1, true, 'Telefonla teyit edildi')`, [q.id]);
    expect((await b.tek(`select durum from perakende_siparisleri where id = $1`, [ps.id])).durum).toBe("onaylandi");
    expect((await b.tek(`select durum from onay_kuyrugu where id = $1`, [q.id])).durum).toBe("onaylandi");
    expect((await stok(b, u)).depo).toBe(30); // teyitte stok değişmez
    const [{ s }] = await b.olarak("yonetici", k.yonetici, `select perakende_siparis_teslim($1) as s`, [ps.id]);
    expect(s).toMatch(/^SAT-/);
    expect((await stok(b, u)).depo).toBe(26);
    const sat = await b.tek(`select tur, kanal, durum from satislar where kod = $1`, [s]);
    expect(sat).toEqual({ tur: "pesin", kanal: "web", durum: "onayli" });
    expect(Number((await b.tek(`select tutar from kasa_hareketleri where aciklama = $1`, [`Satış ${s}`])).tutar)).toBe(20);
    expect((await b.tek(`select durum from perakende_siparisleri where id = $1`, [ps.id])).durum).toBe("teslim_edildi");
  }));

  it("reddedilen / iptal edilen siparişte stok ve kasa değişmez", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Buf", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 30, 1.2)`, [u]);
    const [sql, p] = siparis([{ urun_id: u, adet: 2 }]);
    const [{ kod }] = await b.olarak("anonim", null, sql, [...p]);
    const ps = await b.tek(`select id from perakende_siparisleri where kod = $1`, [kod]);
    const q = await b.tek(`select id from onay_kuyrugu where kaynak_id = $1`, [ps.id]);
    await b.olarak("yonetici", k.yonetici, `select onay_karar($1, false, 'Telefona cevap yok')`, [q.id]);
    const son = await b.tek(`select durum, yonetici_notu from perakende_siparisleri where id = $1`, [ps.id]);
    expect(son).toEqual({ durum: "iptal", yonetici_notu: "Telefona cevap yok" });
    expect((await stok(b, u)).depo).toBe(30);
    expect((await b.tek(`select count(*)::int n from kasa_hareketleri where kategori = 'satis'`)).n).toBe(0);
  }));

  it("kargo ile kapıda ödeme: kargoya verince stok düşer, kasa değişmez, kargodan alacak doğar; kargo kesintiyle öder", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Buf", 25);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 30, 10)`, [u]);
    await b.olarak("yonetici", k.yonetici, `select kasa_hareketi_ekle('giris', 'sermaye', 100, 'EUR', 'Başlangıç')`);
    const [{ kargo }] = await b.olarak("yonetici", k.yonetici, `select kargo_firmasi_ekle('Test Kargo') as kargo`);
    await expect(b.olarak("yonetici", k.yonetici, `select kargo_firmasi_ekle('test kargo')`)).rejects.toThrow(/zaten/);
    const [sql, p] = siparis([{ urun_id: u, adet: 2 }]);
    const [{ kod }] = await b.olarak("anonim", null, sql, [...p]);
    const ps = (await b.tek(`select id from perakende_siparisleri where kod = $1`, [kod])).id;
    await expect(b.olarak("yonetici", k.yonetici, `select perakende_siparis_kargoya_ver($1, $2)`, [ps, kargo])).rejects.toThrow(/teyit/);
    await b.olarak("yonetici", k.yonetici, `select perakende_siparis_onayla($1)`, [ps]);
    await expect(b.olarak("yonetici", k.yonetici, `select perakende_siparis_kargoya_ver($1, $2)`, [ps, k.bayiMusteri])).rejects.toThrow(/Kargo firması/);
    const kasa = async () => Number((await b.tek(`select coalesce(sum(case when yon = 'giris' then tutar else -tutar end), 0) t from kasa_hareketleri where para = 'EUR'`)).t);
    const [{ s }] = await b.olarak("yonetici", k.yonetici, `select perakende_siparis_kargoya_ver($1, $2) as s`, [ps, kargo]);
    expect(s).toMatch(/^SAT-/);
    expect((await stok(b, u)).depo).toBe(28);
    expect(await kasa()).toBe(100);
    const borc = async () => Number((await b.tek(`select kalan_borc_eur from musteri_bakiyeleri where musteri_id = $1`, [kargo])).kalan_borc_eur);
    expect(await borc()).toBe(50);
    await b.olarak("yonetici", k.yonetici, `select perakende_siparis_teslim($1)`, [ps]);
    expect((await b.tek(`select durum from perakende_siparisleri where id = $1`, [ps])).durum).toBe("teslim_edildi");
    expect(await kasa()).toBe(100); // teslimde de kasa değişmez: para kargoda
    await b.olarak("yonetici", k.yonetici, `select kargo_odemesi($1, 46, 4)`, [kargo]);
    expect(await borc()).toBe(0);
    expect(await kasa()).toBe(146); // net yatan
    expect(Number((await b.tek(`select tutar from kasa_hareketleri where kategori = 'gider'`)).tutar)).toBe(4);
  }));

  it("kargodaki sipariş iade gelirse: stok geri döner, kargodan alacak kapanır, kasa değişmez", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Buf", 25);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 30, 10)`, [u]);
    const [{ kargo }] = await b.olarak("yonetici", k.yonetici, `select kargo_firmasi_ekle('Test Kargo') as kargo`);
    const [sql, p] = siparis([{ urun_id: u, adet: 3 }]);
    const [{ kod }] = await b.olarak("anonim", null, sql, [...p]);
    const ps = (await b.tek(`select id from perakende_siparisleri where kod = $1`, [kod])).id;
    await b.olarak("yonetici", k.yonetici, `select perakende_siparis_onayla($1)`, [ps]);
    await b.olarak("yonetici", k.yonetici, `select perakende_siparis_kargoya_ver($1, $2)`, [ps, kargo]);
    await b.olarak("yonetici", k.yonetici, `select perakende_siparis_iade($1, 'Müşteri teslim almadı')`, [ps]);
    expect((await stok(b, u)).depo).toBe(30);
    expect(Number((await b.tek(`select kalan_borc_eur from musteri_bakiyeleri where musteri_id = $1`, [kargo])).kalan_borc_eur)).toBe(0);
    expect((await b.tek(`select count(*)::int n from kasa_hareketleri`)).n).toBe(0);
    expect((await b.tek(`select durum from perakende_siparisleri where id = $1`, [ps])).durum).toBe("iade");
  }));
});
