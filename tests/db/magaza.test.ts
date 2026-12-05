import { afterAll, describe, expect, it } from "vitest";
import { Baglanti, havuz, islemde, kur, stok } from "./yardimci";

afterAll(() => havuz.end());

async function kasiyerAc(b: Baglanti) {
  const id = (await b.tek(`insert into auth.users (email) values ('kasiyer@test.local') returning id`)).id as string;
  await b.q(`update profiller set rol = 'kasiyer', ad = 'Arben' where id = $1`, [id]);
  return id;
}

describe("Dükkan kasası ve barkod", () => {
  it("kasiyer barkodu/kodu okutur: ürün, liste fiyatı ve depo stoğu gelir; maliyet gelmez", () => islemde(async (b) => {
    const k = await kur(b);
    const kas = await kasiyerAc(b);
    const u = await k.urun("Kask", 85);
    await b.q(`update urunler set kod = '101', toptan_fiyat_eur = 62.5, barkod = '8690000000017' where id = $1`, [u]);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 40)`, [u]);
    for (const kod of ["101", " 101 ", "101-06250", "8690000000017"]) {
      const [{ r }] = await b.olarak("kasiyer", kas, `select magaza_urun_bul($1) as r`, [kod]);
      expect(r.urun_id, kod).toBe(u);
      expect(Number(r.fiyat_eur)).toBe(85);
      expect(r.depo).toBe(10);
      expect(JSON.stringify(r)).not.toMatch(/maliyet|40/);
    }
    await expect(b.olarak("kasiyer", kas, `select magaza_urun_bul('999')`)).rejects.toThrow(/ÜRÜN BULUNAMADI/);
  }));

  it("kasiyer satışı onay beklemeden kaydedilir: stok düşer, kasaya EUR girer, liste fiyatı kullanılır", () => islemde(async (b) => {
    const k = await kur(b);
    const kas = await kasiyerAc(b);
    const u = await k.urun("Eldiven", 12.5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 5)`, [u]);
    const [{ r }] = await b.olarak("kasiyer", kas, `select magaza_satis($1::jsonb) as r`, [JSON.stringify([{ urun_id: u, adet: 3 }])]);
    expect(Number(r.toplam)).toBe(37.5);
    expect((await stok(b, u)).depo).toBe(7);
    const s = await b.tek(`select * from satislar where kod = $1`, [r.satis]);
    expect(s.durum).toBe("onayli");
    expect(s.kanal).toBe("magaza");
    expect(s.tur).toBe("pesin");
    expect(s.olusturan).toBe("Dükkan: Arben");
    expect(Number((await b.tek(`select bakiye from kasa_bakiyeleri where para = 'EUR'`)).bakiye)).toBe(37.5);
    expect(await b.q(`select 1 from onay_kuyrugu where kaynak_id = $1`, [s.id])).toEqual([]);
    const [{ g }] = await b.olarak("kasiyer", kas, `select magaza_gunluk() as g`);
    expect(g.length).toBe(1);
    expect(Number(g[0].toplam_eur)).toBe(37.5);
    expect(JSON.stringify(g)).not.toMatch(/maliyet/);
  }));

  it("kasiyer fiyat değiştiremez; yönetici indirimli satabilir", () => islemde(async (b) => {
    const k = await kur(b);
    const kas = await kasiyerAc(b);
    const u = await k.urun("Buf", 8);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 2)`, [u]);
    await expect(b.olarak("kasiyer", kas, `select magaza_satis($1::jsonb)`, [JSON.stringify([{ urun_id: u, adet: 1, birim_fiyat: 1 }])]))
      .rejects.toThrow(/fiyatı sadece yönetici/);
    expect((await stok(b, u)).depo).toBe(10);
    const [{ r }] = await b.olarak("yonetici", k.yonetici, `select magaza_satis($1::jsonb) as r`, [JSON.stringify([{ urun_id: u, adet: 2, birim_fiyat: 7 }])]);
    expect(Number(r.toplam)).toBe(14);
  }));

  it("stok yetmezse veya ürün satışta değilse satış hiç yazılmaz", () => islemde(async (b) => {
    const k = await kur(b);
    const kas = await kasiyerAc(b);
    const u = await k.urun("Az Stok", 10);
    const t = await k.urun("Görselsiz", 10, false);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 1, 2)`, [u]);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 5, 2)`, [t]);
    await expect(b.olarak("kasiyer", kas, `select magaza_satis($1::jsonb)`, [JSON.stringify([{ urun_id: u, adet: 2 }])])).rejects.toThrow(/STOK YETERSİZ/);
    await expect(b.olarak("kasiyer", kas, `select magaza_satis($1::jsonb)`, [JSON.stringify([{ urun_id: t, adet: 1 }])])).rejects.toThrow(/ÜRÜN AKTİF DEĞİL/);
    expect((await b.tek(`select count(*)::int as n from satislar`)).n).toBe(0);
  }));

  it("kasiyer tablolara erişemez, yönetici işlemlerini çağıramaz; ortak ve bayi kasayı kullanamaz", () => islemde(async (b) => {
    const k = await kur(b);
    const kas = await kasiyerAc(b);
    const u = await k.urun("Kask", 85);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 40)`, [u]);
    for (const t of ["urunler", "partiler", "tedarikciler", "musteriler", "stok_durumu", "satislar", "kasa_hareketleri", "urun_maliyetleri"]) {
      expect(await b.olarak("kasiyer", kas, `select * from ${t}`), t).toEqual([]);
    }
    await expect(b.olarak("kasiyer", kas, `select satis_olustur($1::jsonb, p_onayla := true)`, [JSON.stringify([{ urun_id: u, adet: 1, birim_fiyat: 1 }])])).rejects.toThrow(/YETKİ YOK/);
    await expect(b.olarak("kasiyer", kas, `select satis_onayla_ic(gen_random_uuid())`)).rejects.toThrow(/permission denied/);
    await expect(b.olarak("ortak", k.ortak, `select magaza_urun_bul('x')`)).rejects.toThrow(/YETKİ YOK/);
    await expect(b.olarak("bayi", k.bayi, `select magaza_satis('[]'::jsonb)`)).rejects.toThrow(/YETKİ YOK/);
  }));
});
