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

  it("fotoğrafsız (aktif olmayan) ürün araçtan satılır ve kasaya girer; normal satışta kural aynen geçerli", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Fotosuz Buf", 5, false);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 1)`, [u]);
    await b.olarak("yonetici", k.yonetici, ...hareket("yukleme", [{ urun_id: u, adet: 4 }]));
    const [{ kod }] = await b.olarak("yonetici", k.yonetici, `select arac_satis($1::jsonb) as kod`, [JSON.stringify([{ urun_id: u, adet: 2, birim_fiyat: 7 }])]);
    const s = await b.tek(`select id, durum from satislar where kod = $1`, [kod]);
    expect(s.durum).toBe("onayli");
    const kasa = await b.tek(`select tutar from kasa_hareketleri where kaynak_tablo = 'satislar' and kaynak_id = $1`, [s.id]);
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
