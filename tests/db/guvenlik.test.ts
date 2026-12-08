import { afterAll, describe, expect, it } from "vitest";
import { havuz, islemde, kur } from "./yardimci";

afterAll(() => havuz.end());

describe("Roller ve gizlilik", () => {
  it("ortak her şeyi okur ama hiçbir şey yazamaz", () => islemde(async (b) => {
    const k = await kur(b);
    await k.urun("Kask");
    expect((await b.olarak("ortak", k.ortak, `select * from urunler`)).length).toBe(1);
    expect((await b.olarak("ortak", k.ortak, `select * from stok_durumu`)).length).toBe(1);
    expect(await b.olarak("ortak", k.ortak, `update urunler set liste_fiyat_eur = 1 returning id`)).toEqual([]);
    await expect(b.olarak("ortak", k.ortak, `insert into kategoriler (ad_tr) values ('x')`)).rejects.toThrow(/row-level security/);
    await expect(b.olarak("ortak", k.ortak, `select acilis_stogu((select id from urunler limit 1), 5, 1)`)).rejects.toThrow(/YETKİ YOK/);
  }));

  it("ortak tedarikçi bilgisini göremez", () => islemde(async (b) => {
    const k = await kur(b);
    expect(await b.olarak("ortak", k.ortak, `select * from tedarikciler`)).toEqual([]);
    expect(await b.olarak("ortak", k.ortak, `select * from teklifler`)).toEqual([]);
    expect((await b.olarak("yonetici", k.yonetici, `select * from tedarikciler`)).length).toBe(1);
  }));

  it("bayi tablolara doğrudan erişemez (maliyet, tedarikçi, diğer bayiler görünmez)", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Elcik");
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 16)`, [u]);
    for (const t of ["urunler", "partiler", "tedarikciler", "musteriler", "stok_durumu", "satis_detay", "musteri_bakiyeleri", "kasa_hareketleri"]) {
      expect(await b.olarak("bayi", k.bayi, `select * from ${t}`), t).toEqual([]);
    }
  }));

  it("bayi katalogda kendi fiyatını ve stok durumunu görür, maliyeti görmez", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Elcik", 30);
    await k.urun("Taslak", 10, false); // aktif değil → katalogda yok
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 16)`, [u]);
    const kat = await b.olarak("bayi", k.bayi, `select * from bayi_katalog()`);
    expect(kat.length).toBe(1);
    expect(Number(kat[0].bayi_fiyat_eur)).toBe(24); // %20 indirim
    expect(kat[0].stok_durumu).toBe("var");
    expect(JSON.stringify(kat)).not.toMatch(/maliyet|16\.0/);
  }));

  it("toptan fiyat girilince bayi onu görür; ürün kodu = model no + toptan fiyat; koli adedi görünür", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Kask", 85);
    await b.q(`update urunler set kod = '101', toptan_fiyat_eur = 62.5, koli_adet = 6 where id = $1`, [u]);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 40)`, [u]);
    const kat = await b.olarak("bayi", k.bayi, `select * from bayi_katalog()`);
    expect(kat[0].kod).toBe("101-06250");
    expect(Number(kat[0].bayi_fiyat_eur)).toBe(62.5); // indirim oranı değil, sabit toptan fiyat
    expect(kat[0].koli_adet).toBe(6);
    await b.q(`update urunler set toptan_fiyat_eur = null where id = $1`, [u]);
    const kat2 = await b.olarak("bayi", k.bayi, `select * from bayi_katalog()`);
    expect(kat2[0].kod).toBe("101");
    expect(Number(kat2[0].bayi_fiyat_eur)).toBe(68); // toptan yoksa eski kural: 85 × (1 − %20)
  }));

  it("bayi sipariş verir → onay kuyruğuna düşer → yönetici onaylar → konsinye stok bayiye geçer", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Buf", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 30, 1.2)`, [u]);
    const [{ kod }] = await b.olarak("bayi", k.bayi, `select bayi_siparis_ver($1::jsonb) as kod`, [JSON.stringify([{ urun_id: u, adet: 10, birim_fiyat_eur: 0.01 }])]);
    expect(kod).toMatch(/^BSP-/);
    const q = await b.tek(`select * from onay_kuyrugu where tur = 'bayi_siparisi'`);
    expect(q.durum).toBe("beklemede");
    const sip = await b.olarak("bayi", k.bayi, `select bayi_siparislerim() as s`);
    expect(Number(sip[0].s[0].toplam_eur)).toBe(40); // fiyatı bayi değil sistem belirler: 10 × 4 €
    await expect(b.olarak("bayi", k.bayi, `select onay_karar($1, true)`, [q.id])).rejects.toThrow(/YETKİ YOK/);
    await b.olarak("yonetici", k.yonetici, `select onay_karar($1, true)`, [q.id]);
    const bak = await b.olarak("bayi", k.bayi, `select bayi_bakiyem() as b`);
    expect(bak[0].b.konsinye_adet).toBe(10);
    expect((await b.tek(`select durum from onay_kuyrugu where id = $1`, [q.id])).durum).toBe("onaylandi");
  }));

  it("bayi koli ile sipariş verir: en az 1 koli, adet = koli × koli içi; tane sipariş reddedilir", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Intercom", 40);
    await b.q(`update urunler set toptan_fiyat_eur = 32, koli_adet = 10 where id = $1`, [u]);
    const ver = (kalem: object) => b.olarak("bayi", k.bayi, `select bayi_siparis_ver($1::jsonb) as kod`, [JSON.stringify([{ urun_id: u, ...kalem }])]);
    await ver({ koli: 2, adet: 20 });
    const kalem = await b.tek(`select adet, birim_fiyat_eur from bayi_siparis_kalemleri`);
    expect([kalem.adet, Number(kalem.birim_fiyat_eur)]).toEqual([20, 32]);
    expect((await b.tek(`select ozet from onay_kuyrugu where tur = 'bayi_siparisi'`)).ozet).toMatch(/2 koli \(20 adet\)/);
    await expect(ver({ adet: 1 })).rejects.toThrow(/En az 1 koli/);
    await expect(ver({ adet: 15 })).rejects.toThrow(/koli katı/);
    await expect(ver({ koli: 0 })).rejects.toThrow(/Koli sayısı geçersiz/);
    // koli adedi tanımsız ürün: 1 koli = 1 adet
    await b.q(`update urunler set koli_adet = null where id = $1`, [u]);
    await ver({ koli: 3 });
    expect((await b.tek(`select count(*)::int as n from bayi_siparis_kalemleri where adet = 3`)).n).toBe(1);
  }));

  it("bayi başka bayinin bakiyesini/siparişini göremez", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Buf", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 30, 1.2)`, [u]);
    await b.olarak("yonetici", k.yonetici, `select konsinye_gonder($1, $2::jsonb)`, [k.digerBayiMusteri, JSON.stringify([{ urun_id: u, adet: 5 }])]);
    const bak = await b.olarak("bayi", k.bayi, `select bayi_bakiyem() as b`);
    expect(bak[0].b.konsinye_adet).toBe(0);
    expect(bak[0].b.musteri.ad).toBe("Demo Bayi");
  }));

  it("rolü atanmamış yeni kullanıcı hiçbir şey göremez", () => islemde(async (b) => {
    const k = await kur(b);
    await k.urun("Kask");
    const yeni = (await b.tek(`insert into auth.users (email) values ('yabanci@test.local') returning id`)).id;
    expect(await b.olarak("ortak", yeni, `select * from urunler`)).toEqual([]);
    await expect(b.olarak("ortak", yeni, `select * from bayi_katalog()`)).rejects.toThrow(/YETKİ YOK/);
  }));

  it("anonim kullanıcı hiçbir şeye erişemez", () => islemde(async (b) => {
    await kur(b);
    await expect(b.olarak("anonim", null, `select * from urunler`)).rejects.toThrow(/permission denied/);
    await expect(b.olarak("anonim", null, `select * from bayi_katalog()`)).rejects.toThrow(/permission denied/);
  }));
});
