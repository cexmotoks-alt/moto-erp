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
