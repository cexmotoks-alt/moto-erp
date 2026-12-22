import { afterAll, describe, expect, it } from "vitest";
import { havuz, islemde, kur } from "./yardimci";

afterAll(() => havuz.end());

const hareket = (tur: string, kalemler: unknown) =>
  [`select arac_hareket($1, $2::jsonb, 'test') as n`, [tur, JSON.stringify(kalemler)]] as [string, unknown[]];

describe("Araç stoğu", () => {
  it("araca yükleme depo adedini değiştirmez; araç adedi görünür; boşaltma geri alır", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Buf", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 1)`, [u]);
    const [{ n }] = await b.olarak("yonetici", k.yonetici, ...hareket("yukleme", [{ urun_id: u, adet: 4 }]));
    expect(n).toBe(4);
    let a = await b.tek(`select * from arac_stogu where urun_id = $1`, [u]);
    expect([a.depo, a.arac, a.depoda_kalan]).toEqual([10, 4, 6]);
    await b.olarak("yonetici", k.yonetici, ...hareket("bosaltma", [{ urun_id: u, adet: 1 }]));
    a = await b.tek(`select * from arac_stogu where urun_id = $1`, [u]);
    expect([a.depo, a.arac]).toEqual([10, 3]);
  }));

  it("depodakinden fazla yüklenemez, araçtakinden fazla boşaltılamaz", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Buf", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 5, 1)`, [u]);
    await expect(b.olarak("yonetici", k.yonetici, ...hareket("yukleme", [{ urun_id: u, adet: 6 }]))).rejects.toThrow(/Depoda yeterli yok/);
    await b.olarak("yonetici", k.yonetici, ...hareket("yukleme", [{ urun_id: u, adet: 5 }]));
    await expect(b.olarak("yonetici", k.yonetici, ...hareket("yukleme", [{ urun_id: u, adet: 1 }]))).rejects.toThrow(/araçta zaten 5/);
    await expect(b.olarak("yonetici", k.yonetici, ...hareket("bosaltma", [{ urun_id: u, adet: 6 }]))).rejects.toThrow(/Araçta o kadar yok/);
    await expect(b.olarak("yonetici", k.yonetici, ...hareket("yukleme", [{ urun_id: u, adet: 0 }]))).rejects.toThrow(/Adet geçersiz/);
  }));

  it("ortak araç stoğunu görür ama yükleyemez; kayıt silinemez", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Buf", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 5, 1)`, [u]);
    await b.olarak("yonetici", k.yonetici, ...hareket("yukleme", [{ urun_id: u, adet: 2 }]));
    expect((await b.olarak("ortak", k.ortak, `select * from arac_stogu`)).length).toBe(1);
    await expect(b.olarak("ortak", k.ortak, ...hareket("yukleme", [{ urun_id: u, adet: 1 }]))).rejects.toThrow(/YETKİ YOK/);
    expect(await b.olarak("bayi", k.bayi, `select * from arac_stogu`)).toEqual([]);
    await expect(b.q(`delete from arac_stok_hareketleri`)).rejects.toThrow(/SİLME YASAK/);
  }));
});

describe("Araçtan satış ve konsinye", () => {
  it("araçtan peşin satış: satış onaylı yazılır, depo ve araç düşer, kanal 'arac'", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Buf", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 1)`, [u]);
    await b.olarak("yonetici", k.yonetici, ...hareket("yukleme", [{ urun_id: u, adet: 4 }]));
    const [{ kod }] = await b.olarak("yonetici", k.yonetici, `select arac_satis($1::jsonb) as kod`, [JSON.stringify([{ urun_id: u, adet: 3, birim_fiyat: 5 }])]);
    const s = await b.tek(`select durum, kanal, tur from satislar where kod = $1`, [kod]);
    expect([s.durum, s.kanal, s.tur]).toEqual(["onayli", "arac", "pesin"]);
    const a = await b.tek(`select depo, arac from arac_stogu where urun_id = $1`, [u]);
    expect([a.depo, a.arac]).toEqual([7, 1]);
  }));

  it("fotoğrafsız (aktif olmayan) ürün araçtan satılır ve araç kasasına girer; normal satışta kural aynen geçerli", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Fotosuz Buf", 5, false);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 1)`, [u]);
    await b.olarak("yonetici", k.yonetici, ...hareket("yukleme", [{ urun_id: u, adet: 4 }]));
    const [{ kod }] = await b.olarak("yonetici", k.yonetici, `select arac_satis($1::jsonb) as kod`, [JSON.stringify([{ urun_id: u, adet: 2, birim_fiyat: 7 }])]);
    const s = await b.tek(`select id, durum from satislar where kod = $1`, [kod]);
    expect(s.durum).toBe("onayli");
    const kasa = await b.tek(`select tutar from arac_kasa_hareketleri where kaynak_tablo = 'satislar' and kaynak_id = $1`, [s.id]);
    expect(Number(kasa.tutar)).toBe(14);
    const a = await b.tek(`select depo, arac from arac_stogu where urun_id = $1`, [u]);
    expect([a.depo, a.arac]).toEqual([8, 2]);
    await expect(b.olarak("yonetici", k.yonetici, `select satis_olustur($1::jsonb, 'pesin', 'magaza', null, 'EUR', current_date, '', '', true)`,
      [JSON.stringify([{ urun_id: u, adet: 1, birim_fiyat: 7 }])])).rejects.toThrow(/AKTİF DEĞİL/);
  }));

  it("araçta yoksa satış ve konsinye reddedilir, hiçbir şey yazılmaz; veresiye müşterisiz olmaz", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Buf", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 1)`, [u]);
    await b.olarak("yonetici", k.yonetici, ...hareket("yukleme", [{ urun_id: u, adet: 2 }]));
    await expect(b.olarak("yonetici", k.yonetici, `select arac_satis($1::jsonb)`, [JSON.stringify([{ urun_id: u, adet: 3, birim_fiyat: 5 }])])).rejects.toThrow(/Araçta o kadar yok/);
    await expect(b.olarak("yonetici", k.yonetici, `select arac_konsinye($1, $2::jsonb)`, [k.bayiMusteri, JSON.stringify([{ urun_id: u, adet: 3 }])])).rejects.toThrow(/Araçta o kadar yok/);
    await expect(b.olarak("yonetici", k.yonetici, `select arac_satis($1::jsonb, 'veresiye')`, [JSON.stringify([{ urun_id: u, adet: 1, birim_fiyat: 5 }])])).rejects.toThrow(/müşteri seçilmeli/);
    expect((await b.tek(`select count(*)::int as n from satislar`)).n).toBe(0);
  }));

  it("araçtan konsinye: bayiye geçer, depo ve araç düşer; değer bayiye özel fiyatla", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Kask", 85);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 5, 40)`, [u]);
    await b.olarak("yonetici", k.yonetici, `insert into bayi_urun_fiyatlari (musteri_id, urun_id, fiyat_eur) values ($1, $2, 80)`, [k.bayiMusteri, u]);
    await b.olarak("yonetici", k.yonetici, ...hareket("yukleme", [{ urun_id: u, adet: 3 }]));
    const fiyat = await b.olarak("yonetici", k.yonetici, `select fiyat_eur from arac_fiyatlari() where musteri_id = $1`, [k.bayiMusteri]);
    expect(Number(fiyat[0].fiyat_eur)).toBe(80);
    await b.olarak("yonetici", k.yonetici, `select arac_konsinye($1, $2::jsonb)`, [k.bayiMusteri, JSON.stringify([{ urun_id: u, adet: 2 }])]);
    const a = await b.tek(`select depo, arac from arac_stogu where urun_id = $1`, [u]);
    expect([a.depo, a.arac]).toEqual([3, 1]);
    const bak = await b.tek(`select konsinye_adet, konsinye_deger_eur from musteri_bakiyeleri where musteri_id = $1`, [k.bayiMusteri]);
    expect([bak.konsinye_adet, Number(bak.konsinye_deger_eur)]).toEqual([2, 160]);
    expect(await b.olarak("bayi", k.bayi, `select * from arac_fiyatlari()`)).toEqual([]);
  }));
});

describe("Araç elemanı", () => {
  const eleman = async (b: Parameters<Parameters<typeof islemde>[0]>[0]) => {
    const id = (await b.tek(`insert into auth.users (email) values ('eleman@test.local') returning id`)).id as string;
    await b.q(`update profiller set rol = 'arac' where id = $1`, [id]);
    return id;
  };

  it("araca yükler, araçtan peşin satar (araç kasasına girer), bayiye verir; ekran verisini görür", () => islemde(async (b) => {
    const k = await kur(b);
    const e = await eleman(b);
    const u = await k.urun("Buf", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 1)`, [u]);
    await b.olarak("ortak", e, ...hareket("yukleme", [{ urun_id: u, adet: 6 }]));
    const liste = await b.olarak("ortak", e, `select * from arac_stok_listesi()`);
    expect([liste[0].depo, liste[0].arac]).toEqual([10, 6]);
    expect((await b.olarak("ortak", e, `select * from arac_musteri_listesi()`)).length).toBeGreaterThan(0);
    expect((await b.olarak("ortak", e, `select * from arac_fiyatlari()`)).length).toBeGreaterThan(0);
    const [{ kod }] = await b.olarak("ortak", e, `select arac_satis($1::jsonb, 'pesin', null, '', 'Eleman') as kod`, [JSON.stringify([{ urun_id: u, adet: 2, birim_fiyat: 6 }])]);
    const s = await b.tek(`select id, durum, kanal from satislar where kod = $1`, [kod]);
    expect([s.durum, s.kanal]).toEqual(["onayli", "arac"]);
    expect(Number((await b.tek(`select tutar from arac_kasa_hareketleri where kaynak_id = $1`, [s.id])).tutar)).toBe(12);
    await b.olarak("ortak", e, `select arac_konsinye($1, $2::jsonb)`, [k.bayiMusteri, JSON.stringify([{ urun_id: u, adet: 1 }])]);
    await b.olarak("ortak", e, ...hareket("bosaltma", [{ urun_id: u, adet: 1 }]));
    const a = await b.tek(`select depo, arac from arac_stogu where urun_id = $1`, [u]);
    expect([a.depo, a.arac]).toEqual([7, 2]);
  }));

  it("maliyet, kasa, müşteri ve stok tablolarını göremez; yönetici işlemi yapamaz; limiti geçemez", () => islemde(async (b) => {
    const k = await kur(b);
    const e = await eleman(b);
    const u = await k.urun("Kask", 85);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 20, 40)`, [u]);
    await b.olarak("ortak", e, ...hareket("yukleme", [{ urun_id: u, adet: 10 }]));
    for (const t of ["kasa_hareketleri", "stok_hareketleri", "musteriler", "tedarikciler", "satislar", "satis_kalemleri", "stok_durumu", "arac_stogu"]) {
      expect(await b.olarak("ortak", e, `select * from ${t}`), t).toEqual([]);
    }
    await expect(b.olarak("ortak", e, `select satis_olustur($1::jsonb, 'pesin', 'magaza', null, 'EUR', current_date, '', '', true)`,
      [JSON.stringify([{ urun_id: u, adet: 1, birim_fiyat: 7 }])])).rejects.toThrow(/YETKİ YOK/);
    await expect(b.olarak("ortak", e, `select konsinye_gonder($1, $2::jsonb)`, [k.bayiMusteri, JSON.stringify([{ urun_id: u, adet: 1 }])])).rejects.toThrow(/YETKİ YOK/);
    await expect(b.olarak("ortak", e, `select arac_dus($1::jsonb, 'x')`, [JSON.stringify([{ urun_id: u, adet: 1 }])])).rejects.toThrow(/permission denied/);
    // limit 500 €, bayi fiyatı 85×0,8=68 → 10 adet 680 € → limit aşımı; "yine de kaydet" elemanda çalışmaz
    await expect(b.olarak("ortak", e, `select arac_konsinye($1, $2::jsonb, true)`, [k.bayiMusteri, JSON.stringify([{ urun_id: u, adet: 10 }])])).rejects.toThrow(/LİMİT AŞIMI/);
    // bayi ve ortak araç işlemi yapamaz
    await expect(b.olarak("bayi", k.bayi, ...hareket("yukleme", [{ urun_id: u, adet: 1 }]))).rejects.toThrow(/YETKİ YOK/);
    await expect(b.olarak("ortak", k.ortak, `select arac_satis($1::jsonb)`, [JSON.stringify([{ urun_id: u, adet: 1, birim_fiyat: 5 }])])).rejects.toThrow(/YETKİ YOK/);
    expect(await b.olarak("bayi", k.bayi, `select * from arac_stok_listesi()`)).toEqual([]);
  }));
});

describe("Araç kasası", () => {
  const eleman = async (b: Parameters<Parameters<typeof islemde>[0]>[0]) => {
    const id = (await b.tek(`insert into auth.users (email) values ('eleman2@test.local') returning id`)).id as string;
    await b.q(`update profiller set rol = 'arac' where id = $1`, [id]);
    return id;
  };
  const anaKasa = async (b: Parameters<Parameters<typeof islemde>[0]>[0]) =>
    Number((await b.tek(`select coalesce(sum(case when yon = 'giris' then tutar else -tutar end), 0) as t from kasa_hareketleri where para = 'EUR'`)).t);

  it("araçtan peşin satış araç kasasına girer, ana kasa değişmez; teslimle ana kasaya geçer", () => islemde(async (b) => {
    const k = await kur(b);
    const e = await eleman(b);
    const u = await k.urun("Buf", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 1)`, [u]);
    await b.olarak("ortak", e, ...hareket("yukleme", [{ urun_id: u, adet: 5 }]));
    const once = await anaKasa(b);
    await b.olarak("ortak", e, `select arac_satis($1::jsonb)`, [JSON.stringify([{ urun_id: u, adet: 3, birim_fiyat: 10 }])]);
    expect(await anaKasa(b)).toBe(once);
    let [oz] = await b.olarak("ortak", e, `select * from arac_kasa_ozet()`);
    expect([Number(oz.bakiye_eur), Number(oz.bugun_satis_eur)]).toEqual([30, 30]);
    // eleman teslim kaydedemez, yönetici kaydeder
    await expect(b.olarak("ortak", e, `select arac_kasa_teslim(30)`)).rejects.toThrow(/YETKİ YOK/);
    await expect(b.olarak("yonetici", k.yonetici, `select arac_kasa_teslim(31)`)).rejects.toThrow(/Araç kasasında yeterli para yok/);
    await b.olarak("yonetici", k.yonetici, `select arac_kasa_teslim(25, 'akşam')`);
    expect(await anaKasa(b)).toBe(once + 25);
    [oz] = await b.olarak("ortak", e, `select * from arac_kasa_ozet()`);
    expect(Number(oz.bakiye_eur)).toBe(5);
    const defter = await b.olarak("ortak", e, `select * from arac_kasa_defteri()`);
    expect(defter.map((d) => [d.tur, Number(d.bakiye)])).toEqual([["teslim", 5], ["satis", 30]]);
    // eleman ana kasayı ve araç kasası tablosunu doğrudan göremez
    expect(await b.olarak("ortak", e, `select * from arac_kasa_hareketleri`)).toEqual([]);
    expect(await b.olarak("ortak", e, `select * from kasa_hareketleri`)).toEqual([]);
    await expect(b.olarak("ortak", e, `insert into arac_kasa_hareketleri (yon, tur, tutar) values ('giris', 'duzeltme', 100)`)).rejects.toThrow(/permission denied|row-level/);
  }));

  it("araç satışı iptal: para araç kasasındaysa oradan, teslim edildiyse ana kasadan çıkar; veresiye kasaya girmez", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Buf", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 1)`, [u]);
    await b.olarak("yonetici", k.yonetici, ...hareket("yukleme", [{ urun_id: u, adet: 6 }]));
    const [{ kod: k1 }] = await b.olarak("yonetici", k.yonetici, `select arac_satis($1::jsonb) as kod`, [JSON.stringify([{ urun_id: u, adet: 1, birim_fiyat: 10 }])]);
    const [{ kod: k2 }] = await b.olarak("yonetici", k.yonetici, `select arac_satis($1::jsonb) as kod`, [JSON.stringify([{ urun_id: u, adet: 1, birim_fiyat: 20 }])]);
    await b.olarak("yonetici", k.yonetici, `select arac_satis($1::jsonb, 'veresiye', $2)`, [JSON.stringify([{ urun_id: u, adet: 1, birim_fiyat: 15 }]), k.bayiMusteri]);
    const ozet = async () => Number((await b.olarak("yonetici", k.yonetici, `select bakiye_eur from arac_kasa_ozet()`))[0].bakiye_eur);
    expect(await ozet()).toBe(30);
    const id1 = (await b.tek(`select id from satislar where kod = $1`, [k1])).id;
    await b.olarak("yonetici", k.yonetici, `select satis_iptal($1, 'yanlış')`, [id1]);
    expect(await ozet()).toBe(20);
    await b.olarak("yonetici", k.yonetici, `select arac_kasa_teslim(20)`);
    const once = await anaKasa(b);
    const id2 = (await b.tek(`select id from satislar where kod = $1`, [k2])).id;
    await b.olarak("yonetici", k.yonetici, `select satis_iptal($1, 'iade')`, [id2]);
    expect(await ozet()).toBe(0);
    expect(await anaKasa(b)).toBe(once - 20);
    const borc = await b.olarak("yonetici", k.yonetici, `select * from arac_musteri_borclari() where musteri_id = $1`, [k.bayiMusteri]);
    expect(Number(borc[0].kalan_borc_eur)).toBe(15);
  }));

  it("araç elemanı müşteri borçlarını görür, bayi görmez; araç kasası teslimi elle kasa hareketiyle girilemez", () => islemde(async (b) => {
    const k = await kur(b);
    const e = await eleman(b);
    const u = await k.urun("Buf", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 1)`, [u]);
    await b.olarak("yonetici", k.yonetici, `select satis_olustur($1::jsonb, 'veresiye', 'magaza', $2, 'EUR', current_date, '', '', true)`,
      [JSON.stringify([{ urun_id: u, adet: 2, birim_fiyat: 30 }]), k.bayiMusteri]);
    const borc = await b.olarak("ortak", e, `select * from arac_musteri_borclari()`);
    expect(borc.map((x) => [x.ad, Number(x.kalan_borc_eur)])).toEqual([["Demo Bayi", 60]]);
    expect(await b.olarak("bayi", k.bayi, `select * from arac_musteri_borclari()`)).toEqual([]);
    await expect(b.olarak("yonetici", k.yonetici, `select kasa_hareketi_ekle('giris', 'arac_teslim', 10, 'EUR', 'x')`)).rejects.toThrow(/kendi ekranından/);
  }));
});

describe("Araçtan tahsilat", () => {
  it("eleman borç tahsil eder: borç düşer, para araç kasasına girer, ana kasa değişmez; borçtan fazla alınamaz", () => islemde(async (b) => {
    const k = await kur(b);
    const e = (await b.tek(`insert into auth.users (email) values ('eleman3@test.local') returning id`)).id as string;
    await b.q(`update profiller set rol = 'arac' where id = $1`, [e]);
    const u = await k.urun("Buf", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 1)`, [u]);
    await b.olarak("yonetici", k.yonetici, `select satis_olustur($1::jsonb, 'veresiye', 'magaza', $2, 'EUR', current_date, '', '', true)`,
      [JSON.stringify([{ urun_id: u, adet: 2, birim_fiyat: 30 }]), k.bayiMusteri]);
    const ana = async () => Number((await b.tek(`select coalesce(sum(case when yon = 'giris' then tutar else -tutar end), 0) as t from kasa_hareketleri`)).t);
    const once = await ana();
    await expect(b.olarak("ortak", e, `select arac_tahsilat($1, 61)`, [k.bayiMusteri])).rejects.toThrow(/borçtan fazla/);
    const [{ kalan }] = await b.olarak("ortak", e, `select arac_tahsilat($1, 40, 'nakit') as kalan`, [k.bayiMusteri]);
    expect(Number(kalan)).toBe(20);
    expect(await ana()).toBe(once);
    const [oz] = await b.olarak("ortak", e, `select * from arac_kasa_ozet()`);
    expect([Number(oz.bakiye_eur), Number(oz.bugun_tahsilat_eur)]).toEqual([40, 40]);
    const borc = await b.olarak("ortak", e, `select kalan_borc_eur from arac_musteri_borclari() where musteri_id = $1`, [k.bayiMusteri]);
    expect(Number(borc[0].kalan_borc_eur)).toBe(20);
    await expect(b.olarak("bayi", k.bayi, `select arac_tahsilat($1, 1)`, [k.bayiMusteri])).rejects.toThrow(/YETKİ YOK/);
    await expect(b.olarak("ortak", k.ortak, `select arac_tahsilat($1, 1)`, [k.bayiMusteri])).rejects.toThrow(/YETKİ YOK/);
    await b.olarak("yonetici", k.yonetici, `select arac_kasa_teslim(40)`);
    expect(await ana()).toBe(once + 40);
  }));
});

describe("Araçtan yeni müşteri", () => {
  it("eleman müşteri açar; şartlar 0 başlar; aynı ad+telefon ikinci kez açılmaz; bayi/ortak açamaz", () => islemde(async (b) => {
    const k = await kur(b);
    const e = (await b.tek(`insert into auth.users (email) values ('eleman4@test.local') returning id`)).id as string;
    await b.q(`update profiller set rol = 'arac', ad = 'Ali' where id = $1`, [e]);
    const [{ id }] = await b.olarak("ortak", e, `select arac_musteri_ekle('Yeni Kurye', 'perakende', '044 123 456', 'Prizren') as id`);
    const m = await b.tek(`select kod, tip, telefon, sehir, konsinye_limit_eur, indirim_orani, notlar from musteriler where id = $1`, [id]);
    expect([m.tip, m.telefon, m.sehir, Number(m.konsinye_limit_eur), Number(m.indirim_orani)]).toEqual(["perakende", "044 123 456", "Prizren", 0, 0]);
    expect(m.kod).toMatch(/^MUS-/);
    expect(m.notlar).toContain("Ali");
    expect((await b.olarak("ortak", e, `select * from arac_musteri_listesi() where id = $1`, [id])).length).toBe(1);
    await expect(b.olarak("ortak", e, `select arac_musteri_ekle('yeni kurye', 'perakende', '044123456')`)).rejects.toThrow(/zaten var/);
    await expect(b.olarak("ortak", e, `select arac_musteri_ekle('X', 'perakende')`)).rejects.toThrow(/adını yazın/);
    await expect(b.olarak("bayi", k.bayi, `select arac_musteri_ekle('Başka', 'perakende')`)).rejects.toThrow(/YETKİ YOK/);
    await expect(b.olarak("ortak", k.ortak, `select arac_musteri_ekle('Başka', 'perakende')`)).rejects.toThrow(/YETKİ YOK/);
  }));
});

describe("Araçta konsinye fiyatları", () => {
  it("eleman seçtiği bayinin konsinye fiyatlarını ve bayideki adedi görür; bayi göremez", () => islemde(async (b) => {
    const k = await kur(b);
    const e = (await b.tek(`insert into auth.users (email) values ('eleman5@test.local') returning id`)).id as string;
    await b.q(`update profiller set rol = 'arac' where id = $1`, [e]);
    const u = await k.urun("Kask", 85);
    const u2 = await k.urun("Eldiven", 20);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 5, 40)`, [u]);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 3, 8)`, [u2]);
    await b.olarak("yonetici", k.yonetici, `insert into bayi_urun_fiyatlari (musteri_id, urun_id, fiyat_eur) values ($1, $2, 80)`, [k.bayiMusteri, u]);
    await b.olarak("yonetici", k.yonetici, `select konsinye_gonder($1, $2::jsonb)`, [k.bayiMusteri, JSON.stringify([{ urun_id: u, adet: 2 }])]);
    const r = await b.olarak("ortak", e, `select * from arac_konsinye_fiyatlari($1)`, [k.bayiMusteri]);
    expect(r.map((x) => [x.ad_tr, Number(x.fiyat_eur), x.bayide])).toEqual([["Kask", 80, 2], ["Eldiven", 16, 0]]);
    expect(Object.keys(r[0])).not.toContain("maliyet");
    expect(await b.olarak("bayi", k.bayi, `select * from arac_konsinye_fiyatlari($1)`, [k.bayiMusteri])).toEqual([]);
  }));
});

describe("Araç ilk yüklemesi (ilk sayım)", () => {
  const eleman = async (b: Parameters<Parameters<typeof islemde>[0]>[0]) => {
    const id = (await b.tek(`insert into auth.users (email) values ('eleman3@test.local') returning id`)).id as string;
    await b.q(`update profiller set rol = 'arac' where id = $1`, [id]);
    return id;
  };
  const ilk = (kalemler: unknown) => [`select arac_ilk_yukleme($1::jsonb, 'test') as n`, [JSON.stringify(kalemler)]] as [string, unknown[]];

  it("eleman ilk seferde depodakinden fazla koyar; depoda kalanı girer; depo = araç + depoda kalan", () => islemde(async (b) => {
    const k = await kur(b);
    const e = await eleman(b);
    const u = await k.urun("Buf", 5);
    const bos = await k.urun("Eldiven", 5); // sistemde hiç stok yok
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 3, 1)`, [u]);
    let liste = await b.olarak("ortak", e, `select * from arac_stok_listesi()`);
    expect(liste.map((x) => [x.ad_tr, x.ilk])).toEqual([["Buf", true], ["Eldiven", true]]);
    const [{ n }] = await b.olarak("ortak", e, ...ilk([{ urun_id: u, adet: 6, depoda: 4 }, { urun_id: bos, adet: 2, depoda: 0 }]));
    expect(n).toBe(8);
    let a = await b.tek(`select depo, arac, depoda_kalan from arac_stogu where urun_id = $1`, [u]);
    expect([a.depo, a.arac, a.depoda_kalan]).toEqual([10, 6, 4]);
    a = await b.tek(`select depo, arac from arac_stogu where urun_id = $1`, [bos]);
    expect([a.depo, a.arac]).toEqual([2, 2]);
    const s = await b.tek(`select depo_degisim, aciklama from stok_hareketleri where urun_id = $1 and tur = 'sayim'`, [u]);
    expect(s.depo_degisim).toBe(7);
    expect(s.aciklama).toMatch(/Araç ilk sayım: araçta 6, depoda 4/);
    liste = await b.olarak("ortak", e, `select * from arac_stok_listesi() where urun_id = $1`, [u]);
    expect(liste[0].ilk).toBe(false);
  }));

  it("sayım depoyu azaltabilir; ikinci kez ilk sayım yapılamaz, sonra normal kural geçerli", () => islemde(async (b) => {
    const k = await kur(b);
    const e = await eleman(b);
    const u = await k.urun("Buf", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 1)`, [u]);
    await b.olarak("ortak", e, ...ilk([{ urun_id: u, adet: 2, depoda: 3 }]));
    const a = await b.tek(`select depo, arac from arac_stogu where urun_id = $1`, [u]);
    expect([a.depo, a.arac]).toEqual([5, 2]);
    await expect(b.olarak("ortak", e, ...ilk([{ urun_id: u, adet: 5, depoda: 0 }]))).rejects.toThrow(/İlk sayım bir kez yapılır/);
    await expect(b.olarak("ortak", e, ...hareket("yukleme", [{ urun_id: u, adet: 4 }]))).rejects.toThrow(/Depoda yeterli yok/);
    // aynı çağrıda normal kalem de olabilir (depoda yoksa normal kural)
    await expect(b.olarak("ortak", e, ...ilk([{ urun_id: u, adet: 4 }]))).rejects.toThrow(/Depoda yeterli yok/);
    const [{ n }] = await b.olarak("ortak", e, ...ilk([{ urun_id: u, adet: 3 }]));
    expect(n).toBe(3);
  }));

  it("eksik/negatif adet reddedilir; ortak ve bayi yapamaz", () => islemde(async (b) => {
    const k = await kur(b);
    const e = await eleman(b);
    const u = await k.urun("Buf", 5);
    await expect(b.olarak("ortak", e, ...ilk([{ urun_id: u, adet: 2, depoda: null }]))).rejects.toThrow(/Depoda kalan adet geçersiz/);
    await expect(b.olarak("ortak", e, ...ilk([{ urun_id: u, adet: -1, depoda: 1 }]))).rejects.toThrow(/Adet geçersiz/);
    await expect(b.olarak("ortak", k.ortak, ...ilk([{ urun_id: u, adet: 1, depoda: 1 }]))).rejects.toThrow(/YETKİ YOK/);
    await expect(b.olarak("bayi", k.bayi, ...ilk([{ urun_id: u, adet: 1, depoda: 1 }]))).rejects.toThrow(/YETKİ YOK/);
    expect((await b.tek(`select count(*)::int as n from stok_hareketleri where urun_id = $1`, [u])).n).toBe(0);
  }));
});

describe("Araç ilk yüklemesi: pasif ürün", () => {
  it("pasif ürün ilk yükleme listesinde yok ve ilk sayım yapılamaz; stoğu varsa normal yüklenir", () => islemde(async (b) => {
    const k = await kur(b);
    const pasif = await k.urun("Pasif Buf", 5, false);
    const pasifStoklu = await k.urun("Pasif Kask", 5, false);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 3, 1)`, [pasifStoklu]);
    const liste = await b.olarak("yonetici", k.yonetici, `select * from arac_stok_listesi()`);
    expect(liste.find((x) => x.urun_id === pasif)).toBeUndefined();
    expect(liste.find((x) => x.urun_id === pasifStoklu)?.ilk).toBe(false);
    await expect(b.olarak("yonetici", k.yonetici, `select arac_ilk_yukleme($1::jsonb)`, [JSON.stringify([{ urun_id: pasifStoklu, adet: 5, depoda: 0 }])])).rejects.toThrow(/Pasif üründe ilk sayım yapılmaz/);
    await expect(b.olarak("yonetici", k.yonetici, ...hareket("yukleme", [{ urun_id: pasifStoklu, adet: 4 }]))).rejects.toThrow(/Depoda yeterli yok/);
    const [{ n }] = await b.olarak("yonetici", k.yonetici, ...hareket("yukleme", [{ urun_id: pasifStoklu, adet: 3 }]));
    expect(n).toBe(3);
  }));
});

describe("Araç ekranından sayım", () => {
  const eleman = async (b: Parameters<Parameters<typeof islemde>[0]>[0]) => {
    const id = (await b.tek(`insert into auth.users (email) values ('eleman4@test.local') returning id`)).id as string;
    await b.q(`update profiller set rol = 'arac' where id = $1`, [id]);
    return id;
  };
  const say = (k: unknown) => [`select arac_sayim($1::jsonb, 'test') as n`, [JSON.stringify(k)]] as [string, unknown[]];

  it("eleman gerçek adedi girer: depo = araçta + depoda, araç adedi sayıma gelir (daha önce yüklenmiş üründe de)", () => islemde(async (b) => {
    const k = await kur(b);
    const e = await eleman(b);
    const u = await k.urun("Buf", 5);
    const v = await k.urun("Kask", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 1)`, [u]);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 4, 1)`, [v]);
    await b.olarak("ortak", e, ...hareket("yukleme", [{ urun_id: u, adet: 5 }]));
    await b.olarak("ortak", e, ...hareket("yukleme", [{ urun_id: v, adet: 4 }]));
    expect((await b.olarak("ortak", e, `select arac_sayim_acik_mi() as a`))[0].a).toBe(true);
    const [{ n }] = await b.olarak("ortak", e, ...say([{ urun_id: u, arac: 8, depoda: 7 }, { urun_id: v, arac: 1, depoda: 0 }, { urun_id: v, arac: 1, depoda: 0 }]));
    expect(n).toBe(2); // aynı değer ikinci kez gelince değişiklik yok
    let a = await b.tek(`select depo, arac, depoda_kalan from arac_stogu where urun_id = $1`, [u]);
    expect([a.depo, a.arac, a.depoda_kalan]).toEqual([15, 8, 7]);
    a = await b.tek(`select depo, arac from arac_stogu where urun_id = $1`, [v]);
    expect([a.depo, a.arac]).toEqual([1, 1]);
    expect((await b.tek(`select aciklama from stok_hareketleri where urun_id = $1 and tur = 'sayim'`, [u])).aciklama).toMatch(/Araç sayımı: araçta 8, depoda 7/);
    await expect(b.olarak("ortak", e, ...say([{ urun_id: u, arac: 1, depoda: null }]))).rejects.toThrow(/Depoda kalan adet geçersiz/);
  }));

  it("sayım kapalıysa eleman yapamaz (yönetici yapar); ortak ve bayi hiç yapamaz", () => islemde(async (b) => {
    const k = await kur(b);
    const e = await eleman(b);
    const u = await k.urun("Buf", 5);
    await b.q(`update ayarlar set deger = 'false' where anahtar = 'arac_sayim_acik'`);
    await expect(b.olarak("ortak", e, ...say([{ urun_id: u, arac: 1, depoda: 1 }]))).rejects.toThrow(/sayımı şu an kapalı/);
    await expect(b.olarak("ortak", k.ortak, ...say([{ urun_id: u, arac: 1, depoda: 1 }]))).rejects.toThrow(/YETKİ YOK/);
    await expect(b.olarak("bayi", k.bayi, ...say([{ urun_id: u, arac: 1, depoda: 1 }]))).rejects.toThrow(/YETKİ YOK/);
    const [{ n }] = await b.olarak("yonetici", k.yonetici, ...say([{ urun_id: u, arac: 1, depoda: 2 }]));
    expect(n).toBe(1);
  }));
});

describe("Yol yardım", () => {
  const yy = (tutar: number, odeme: string, musteri: string | null = null, onay = false) =>
    [`select arac_yol_yardim('Kurye Arben', '044111222', 'Prishtinë', 'PCX', 'lastik patladı', 'iç lastik değişti', $1, $2, $3, 'test', $4) as kod`,
      [tutar, odeme, musteri, onay]] as [string, unknown[]];

  it("peşin: araç kasasına girer, ana kasa değişmez; teslimle ana kasaya geçer", () => islemde(async (b) => {
    const k = await kur(b);
    const e = (await b.tek(`insert into auth.users (email) values ('yy1@test.local') returning id`)).id as string;
    await b.q(`update profiller set rol = 'arac' where id = $1`, [e]);
    const ana = async () => Number((await b.tek(`select coalesce(sum(case when yon = 'giris' then tutar else -tutar end), 0) as t from kasa_hareketleri`)).t);
    const once = await ana();
    const [{ kod }] = await b.olarak("ortak", e, ...yy(15, "pesin"));
    expect(kod).toMatch(/^YY-\d{4}$/);
    const [oz] = await b.olarak("ortak", e, `select * from arac_kasa_ozet()`);
    expect(Number(oz.bakiye_eur)).toBe(15);
    expect(await ana()).toBe(once);
    const l = await b.olarak("ortak", e, `select * from arac_yol_yardim_listesi()`);
    expect([l.length, l[0].kisi, Number(l[0].tutar_eur), l[0].odeme]).toEqual([1, "Kurye Arben", 15, "pesin"]);
    await b.olarak("yonetici", k.yonetici, `select arac_kasa_teslim(15)`);
    expect(await ana()).toBe(once + 15);
  }));

  it("veresiye: kayıtlı müşterinin borcuna yazılır, limit kontrolü var; araçtan tahsil edilir", () => islemde(async (b) => {
    const k = await kur(b);
    const e = (await b.tek(`insert into auth.users (email) values ('yy2@test.local') returning id`)).id as string;
    await b.q(`update profiller set rol = 'arac' where id = $1`, [e]);
    await expect(b.olarak("ortak", e, ...yy(20, "veresiye"))).rejects.toThrow(/kayıtlı müşteri/);
    await b.olarak("ortak", e, ...yy(20, "veresiye", k.bayiMusteri));
    const borc = async () => Number((await b.tek(`select kalan_borc_eur from musteri_bakiyeleri where musteri_id = $1`, [k.bayiMusteri])).kalan_borc_eur);
    expect(await borc()).toBe(20);
    const [oz] = await b.olarak("ortak", e, `select * from arac_kasa_ozet()`);
    expect(Number(oz.bakiye_eur)).toBe(0);
    // limit 500 €: eleman geçemez, yönetici geçer
    await expect(b.olarak("ortak", e, ...yy(600, "veresiye", k.bayiMusteri, true))).rejects.toThrow(/LİMİT AŞIMI/);
    await b.olarak("yonetici", k.yonetici, ...yy(600, "veresiye", k.bayiMusteri, true));
    expect(await borc()).toBe(620);
    await b.olarak("ortak", e, `select arac_tahsilat($1, 20)`, [k.bayiMusteri]);
    expect(await borc()).toBe(600);
  }));

  it("ücretsiz sadece kayıt; ücret/sorun zorunlu; yetkisiz yazamaz, kayıt silinmez", () => islemde(async (b) => {
    const k = await kur(b);
    await b.olarak("yonetici", k.yonetici, ...yy(50, "ucretsiz"));
    expect(Number((await b.tek(`select tutar_eur from yol_yardimlari`)).tutar_eur)).toBe(0);
    await expect(b.olarak("yonetici", k.yonetici, ...yy(0, "pesin"))).rejects.toThrow(/Ücreti yazın/);
    await expect(b.olarak("yonetici", k.yonetici, `select arac_yol_yardim('', '', '', '', '', '', 5, 'pesin')`)).rejects.toThrow(/Sorunu veya yapılan/);
    await expect(b.olarak("ortak", k.ortak, ...yy(5, "pesin"))).rejects.toThrow(/YETKİ YOK/);
    await expect(b.olarak("bayi", k.bayi, ...yy(5, "pesin"))).rejects.toThrow(/YETKİ YOK/);
    await expect(b.olarak("ortak", k.ortak, `insert into yol_yardimlari (odeme) values ('ucretsiz')`)).rejects.toThrow();
    expect(await b.olarak("bayi", k.bayi, `select * from arac_yol_yardim_listesi()`)).toEqual([]);
    await expect(b.q(`delete from yol_yardimlari`)).rejects.toThrow(/SİLME YASAK/);
  }));

  it("iptal: sadece yönetici; peşin ücret araç kasasından, teslim edildiyse ana kasadan çıkar; veresiye borçtan düşer", () => islemde(async (b) => {
    const k = await kur(b);
    const e = (await b.tek(`insert into auth.users (email) values ('yy3@test.local') returning id`)).id as string;
    await b.q(`update profiller set rol = 'arac' where id = $1`, [e]);
    await b.olarak("ortak", e, ...yy(10, "pesin"));
    await b.olarak("ortak", e, ...yy(30, "veresiye", k.bayiMusteri));
    const id = async (o: string) => (await b.tek(`select id from yol_yardimlari where odeme = $1`, [o])).id;
    await expect(b.olarak("ortak", e, `select yol_yardim_iptal($1, 'yanlış')`, [await id("pesin")])).rejects.toThrow(/YETKİ YOK/);
    await b.olarak("yonetici", k.yonetici, `select arac_kasa_teslim(10)`);
    const ana = async () => Number((await b.tek(`select coalesce(sum(case when yon = 'giris' then tutar else -tutar end), 0) as t from kasa_hareketleri`)).t);
    const once = await ana();
    await b.olarak("yonetici", k.yonetici, `select yol_yardim_iptal($1, 'yanlış')`, [await id("pesin")]);
    expect(await ana()).toBe(once - 10);
    await b.olarak("yonetici", k.yonetici, `select yol_yardim_iptal($1, 'yanlış')`, [await id("veresiye")]);
    expect(Number((await b.tek(`select kalan_borc_eur from musteri_bakiyeleri where musteri_id = $1`, [k.bayiMusteri])).kalan_borc_eur)).toBe(0);
    await expect(b.olarak("yonetici", k.yonetici, `select yol_yardim_iptal($1, 'x')`, [await id("pesin")])).rejects.toThrow(/zaten iptal/);
  }));
});

describe("Araç kasasında yol yardım", () => {
  it("özet bugünkü/aylık peşin yol yardımı ayrı verir; defter yol yardım hareketlerini süzer", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Buf", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 1)`, [u]);
    await b.olarak("yonetici", k.yonetici, `select arac_hareket('yukleme', $1::jsonb)`, [JSON.stringify([{ urun_id: u, adet: 2 }])]);
    await b.olarak("yonetici", k.yonetici, `select arac_satis($1::jsonb)`, [JSON.stringify([{ urun_id: u, adet: 1, birim_fiyat: 8 }])]);
    const yy = `select arac_yol_yardim('A', '', '', '', 'lastik', '', $1, $2, $3)`;
    await b.olarak("yonetici", k.yonetici, yy, [15, "pesin", null]);
    await b.olarak("yonetici", k.yonetici, yy, [25, "veresiye", k.bayiMusteri]);
    await b.olarak("yonetici", k.yonetici, yy, [0, "ucretsiz", null]);
    const [oz] = await b.olarak("yonetici", k.yonetici, `select * from arac_kasa_ozet()`);
    expect([Number(oz.bakiye_eur), Number(oz.bugun_satis_eur), Number(oz.bugun_yol_yardim_eur), Number(oz.ay_yol_yardim_eur), oz.ay_yol_yardim_adet])
      .toEqual([23, 8, 15, 15, 3]);
    const d = await b.olarak("yonetici", k.yonetici, `select * from arac_kasa_defteri(20, 'yol_yardimlari')`);
    expect(d.map((r) => [r.tur, Number(r.tutar)])).toEqual([["yol_yardim", 15]]);
    expect((await b.olarak("yonetici", k.yonetici, `select * from arac_kasa_defteri(20)`)).length).toBe(2);
    expect(await b.olarak("bayi", k.bayi, `select * from arac_kasa_ozet()`)).toEqual([]);
  }));
});
