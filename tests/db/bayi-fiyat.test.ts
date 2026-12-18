import { afterAll, describe, expect, it } from "vitest";
import { havuz, islemde, kur } from "./yardimci";

afterAll(() => havuz.end());

describe("Bayiye özel ürün fiyatı", () => {
  it("özel fiyat varsa konsinye değeri, katalog ve sipariş onu kullanır; yoksa eski kural", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Kask", 85);
    const v = await k.urun("Buf", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 40)`, [u]);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 1)`, [v]);
    await b.olarak("yonetici", k.yonetici, `insert into bayi_urun_fiyatlari (musteri_id, urun_id, fiyat_eur) values ($1, $2, 80)`, [k.bayiMusteri, u]);
    await b.olarak("yonetici", k.yonetici, `select konsinye_gonder($1, $2::jsonb)`, [k.bayiMusteri, JSON.stringify([{ urun_id: u, adet: 2 }, { urun_id: v, adet: 3 }])]);
    const bak = await b.tek(`select * from musteri_bakiyeleri where musteri_id = $1`, [k.bayiMusteri]);
    expect(Number(bak.konsinye_deger_eur)).toBe(2 * 80 + 3 * 4); // Buf: özel fiyat yok → 5 × (1 − %20)
    const kat = await b.olarak("bayi", k.bayi, `select ad_tr, bayi_fiyat_eur from bayi_katalog() order by ad_tr`);
    expect(kat.map((x) => Number(x.bayi_fiyat_eur))).toEqual([4, 80]);
  }));

  it("ortak özel fiyatı görür ama yazamaz; bayi tabloyu göremez", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Kask", 85);
    await b.olarak("yonetici", k.yonetici, `insert into bayi_urun_fiyatlari (musteri_id, urun_id, fiyat_eur) values ($1, $2, 80)`, [k.bayiMusteri, u]);
    expect((await b.olarak("ortak", k.ortak, `select * from bayi_urun_fiyatlari`)).length).toBe(1);
    await expect(b.olarak("ortak", k.ortak, `update bayi_urun_fiyatlari set fiyat_eur = 1 returning 1`)).resolves.toEqual([]);
    expect(await b.olarak("bayi", k.bayi, `select * from bayi_urun_fiyatlari`)).toEqual([]);
  }));
});
