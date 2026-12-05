import { afterAll, describe, expect, it } from "vitest";
import { havuz, islemde, kur, stok } from "./yardimci";

afterAll(() => havuz.end());

describe("Ürün kuralları", () => {
  it("görseli olmayan ürün aktif edilemez", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Elcik Isıtma", 30, false);
    await expect(b.olarak("yonetici", k.yonetici, `update urunler set aktif = true where id = $1`, [u]))
      .rejects.toThrow(/aktif_urun_gorsel_ister/);
  }));

  it("aktif olmayan ürün satılamaz", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Taslak Ürün", 30, false);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 5, 10)`, [u]);
    await expect(b.olarak("yonetici", k.yonetici,
      `select satis_olustur($1::jsonb, p_onayla := true)`, [JSON.stringify([{ urun_id: u, adet: 1, birim_fiyat: 30 }])]))
      .rejects.toThrow(/ÜRÜN AKTİF DEĞİL/);
  }));
});

describe("Alım ve mal kabul", () => {
  it("hızlı alım stoğu artırır, nakliye birim maliyete eklenir, kasadan düşer", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Kayış GY6 150");
    await b.olarak("yonetici", k.yonetici, `select kasa_hareketi_ekle('giris', 'sermaye', 500, 'EUR', 'Sermaye')`);
    await b.olarak("yonetici", k.yonetici, `select hizli_alim($1, $2, 20, 4, 'EUR', 30)`, [k.tedarikci, u]);
    const s = await stok(b, u);
    expect(s.depo).toBe(20);
    expect(Number(s.ortalama_maliyet_eur)).toBeCloseTo(4 + 30 / 20, 4); // 5,50 €
    const kasa = await b.tek(`select bakiye from kasa_bakiyeleri where para = 'EUR'`);
    expect(Number(kasa.bakiye)).toBe(500 - (80 + 30));
  }));

  it("kasada para yoksa hızlı alım reddedilir, stok girmez", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Para Yok Ürünü");
    await expect(b.olarak("yonetici", k.yonetici, `select hizli_alim($1, $2, 20, 4, 'EUR', 30)`, [k.tedarikci, u])).rejects.toThrow(/Kasada yeterli EUR yok/);
    expect((await b.tek(`select count(*)::int as n from stok_hareketleri where urun_id = $1`, [u])).n).toBe(0);
  }));

  it("eski sistemle aynı: 10×10 €, 8 geldi, navlun 20 + banka 1 → 15,125 €/ad (KDV hariç)", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Ürün");
    await b.olarak("yonetici", k.yonetici, `select kasa_hareketi_ekle('giris', 'sermaye', 100, 'EUR', 'Sermaye')`);
    const sip = (await b.tek(`insert into satin_alma_siparisleri (tedarikci_id) values ($1) returning id`, [k.tedarikci])).id;
    const kalem = (await b.tek(`insert into satin_alma_kalemleri (siparis_id, urun_id, adet, birim_fiyat, para) values ($1, $2, 10, 10, 'EUR') returning id`, [sip, u])).id;
    const [r] = await b.olarak("yonetici", k.yonetici,
      `select mal_kabul(p_siparis := $1, p_gelen := $2::jsonb, p_navlun_eur := 20, p_kdv_eur := 21.6, p_banka_eur := 1) as r`,
      [sip, JSON.stringify({ [kalem]: 8 })]);
    expect(Number(r.r.partiler[0].birim_maliyet_eur)).toBeCloseTo(15.125, 4);
    expect((await stok(b, u)).depo).toBe(8);
    expect((await b.tek(`select durum from satin_alma_siparisleri where id = $1`, [sip])).durum).toBe("GELDI");
    await expect(b.olarak("yonetici", k.yonetici, `select mal_kabul(p_siparis := $1)`, [sip])).rejects.toThrow(/açık sipariş yok/);
  }));

  it("eski sistemle aynı: karma sevkiyatta navlun DEĞER PAYINA göre → A 3,00 €, B 11,25 €", () => islemde(async (b) => {
    const k = await kur(b);
    const a = await k.urun("A");
    const bb = await k.urun("B");
    await b.olarak("yonetici", k.yonetici, `select kasa_hareketi_ekle('giris', 'sermaye', 100, 'EUR', 'Sermaye')`);
    const svk = (await b.tek(`insert into sevkiyatlar (aciklama) values ('karma') returning id`)).id;
    const siparis = async (u: string, fiyat: number) => {
      const s = (await b.tek(`insert into satin_alma_siparisleri (tedarikci_id, sevkiyat_id) values ($1, $2) returning id`, [k.tedarikci, svk])).id;
      return (await b.tek(`insert into satin_alma_kalemleri (siparis_id, urun_id, adet, birim_fiyat, para, kur) values ($1, $2, 10, $3, 'TRY', 50) returning id`, [s, u, fiyat])).id;
    };
    await siparis(a, 100);           // 1000 TRY = 20 €
    const kb = await siparis(bb, 300); // 3000 TRY = 60 €
    await b.olarak("yonetici", k.yonetici, `select mal_kabul(p_sevkiyat := $1, p_gelen := $2::jsonb, p_navlun_eur := 40)`,
      [svk, JSON.stringify({ [kb]: 8 })]);
    expect(Number((await stok(b, a)).ortalama_maliyet_eur)).toBeCloseTo(3.0, 4);
    expect(Number((await stok(b, bb)).ortalama_maliyet_eur)).toBeCloseTo(11.25, 4);
    expect((await b.tek(`select durum from sevkiyatlar where id = $1`, [svk])).durum).toBe("GELDI");
  }));

  it("ağırlıklı ortalama maliyet iki partiden hesaplanır", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Buf");
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 1)`, [u]);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 30, 2)`, [u]);
    expect(Number((await stok(b, u)).ortalama_maliyet_eur)).toBeCloseTo((10 * 1 + 30 * 2) / 40, 4);
  }));
});

describe("Satış", () => {
  it("peşin satış stoğu düşürür, kasaya girer, aylık kâr güncellenir", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Elcik Isıtma");
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 16)`, [u]);
    await b.olarak("yonetici", k.yonetici, `select satis_olustur($1::jsonb, p_tarih := '2026-11-26', p_onayla := true)`,
      [JSON.stringify([{ urun_id: u, adet: 2, birim_fiyat: 30 }])]);
    expect((await stok(b, u)).depo).toBe(8);
    const ay = await b.tek(`select * from aylik_karlilik where urun_id = $1`, [u]);
    expect(ay.ay.toISOString().slice(0, 7)).toBe("2026-11");
    expect(Number(ay.ciro_eur)).toBe(60);
    expect(Number(ay.maliyet_eur)).toBe(32);
    expect(Number(ay.kar_eur)).toBe(28);
    expect(Number((await b.tek(`select bakiye from kasa_bakiyeleri where para = 'EUR'`)).bakiye)).toBe(60);
  }));

  it("TL ile satış EUR'ya gerçek kurla çevrilir", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Ampul");
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 1)`, [u]);
    await b.olarak("yonetici", k.yonetici, `select satis_olustur($1::jsonb, p_para := 'TRY', p_onayla := true)`,
      [JSON.stringify([{ urun_id: u, adet: 1, birim_fiyat: 250 }])]);
    expect(Number((await b.tek(`select ciro_eur from satis_detay`)).ciro_eur)).toBe(5);
    expect(Number((await b.tek(`select bakiye from kasa_bakiyeleri where para = 'TRY'`)).bakiye)).toBe(250);
  }));

  it("stok yetmezse satış onaylanmaz ve hiçbir şey yazılmaz", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Kask");
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 1, 20)`, [u]);
    await expect(b.olarak("yonetici", k.yonetici, `select satis_olustur($1::jsonb, p_onayla := true)`,
      [JSON.stringify([{ urun_id: u, adet: 2, birim_fiyat: 40 }])])).rejects.toThrow(/STOK YETERSİZ/);
    expect((await stok(b, u)).depo).toBe(1);
    expect((await b.q(`select * from satislar`)).length).toBe(0);
  }));

  it("ajan taslağı stoğa dokunmaz; onaydan sonra düşer; iptal geri alır", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Diz Örtüsü");
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 5, 19)`, [u]);
    const [{ id }] = await b.olarak("servis", null, `select satis_olustur($1::jsonb, p_olusturan := 'muhasebe-ajani') as id`,
      [JSON.stringify([{ urun_id: u, adet: 3, birim_fiyat: 30 }])]);
    expect((await stok(b, u)).depo).toBe(5);
    await b.olarak("yonetici", k.yonetici, `select satis_onayla($1)`, [id]);
    expect((await stok(b, u)).depo).toBe(2);
    await b.olarak("yonetici", k.yonetici, `select satis_iptal($1, 'yanlış giriş')`, [id]);
    expect((await stok(b, u)).depo).toBe(5);
    expect(Number((await b.tek(`select bakiye from kasa_bakiyeleri where para = 'EUR'`)).bakiye)).toBe(0);
  }));

  it("veresiye limit aşımı yönetici onayı ister", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("İntercom", 30);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 50, 17)`, [u]);
    const kal = JSON.stringify([{ urun_id: u, adet: 20, birim_fiyat: 30 }]); // 600 € > 500 € limit
    await expect(b.olarak("yonetici", k.yonetici, `select satis_olustur($1::jsonb, 'veresiye', 'bayi', $2, p_onayla := true)`, [kal, k.bayiMusteri]))
      .rejects.toThrow(/LİMİT AŞIMI/);
    await b.olarak("yonetici", k.yonetici, `select satis_olustur($1::jsonb, 'veresiye', 'bayi', $2, p_onayla := true, p_limit_onay := true)`, [kal, k.bayiMusteri]);
    expect(Number((await b.tek(`select kalan_borc_eur from musteri_bakiyeleri where musteri_id = $1`, [k.bayiMusteri])).kalan_borc_eur)).toBe(600);
    await b.olarak("yonetici", k.yonetici, `select tahsilat_ekle($1, 200)`, [k.bayiMusteri]);
    expect(Number((await b.tek(`select kalan_borc_eur from musteri_bakiyeleri where musteri_id = $1`, [k.bayiMusteri])).kalan_borc_eur)).toBe(400);
  }));
});

describe("Konsinye", () => {
  it("konsinye gönderim depodan bayiye geçer, bayi satınca konsinyeden düşer", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Buf", 5);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 20, 1.2)`, [u]);
    await b.olarak("yonetici", k.yonetici, `select konsinye_gonder($1, $2::jsonb)`, [k.bayiMusteri, JSON.stringify([{ urun_id: u, adet: 10 }])]);
    let s = await stok(b, u);
    expect([s.depo, s.konsinye, s.toplam]).toEqual([10, 10, 20]);
    await b.olarak("yonetici", k.yonetici, `select satis_olustur($1::jsonb, 'konsinye_satis', 'bayi', $2, p_onayla := true)`,
      [JSON.stringify([{ urun_id: u, adet: 4, birim_fiyat: 4 }]), k.bayiMusteri]);
    s = await stok(b, u);
    expect([s.depo, s.konsinye]).toEqual([10, 6]);
    const bak = await b.tek(`select * from musteri_bakiyeleri where musteri_id = $1`, [k.bayiMusteri]);
    expect(Number(bak.kalan_borc_eur)).toBe(16);
    expect(Number(bak.konsinye_deger_eur)).toBe(24); // 6 × 5 € × (1 − %20)
    await expect(b.olarak("yonetici", k.yonetici, `select konsinye_iade($1, $2::jsonb)`, [k.bayiMusteri, JSON.stringify([{ urun_id: u, adet: 7 }])]))
      .rejects.toThrow(/KONSİNYE YETERSİZ/);
  }));
});

describe("Sayım ve silme yasağı", () => {
  it("sayım farkı hareket olarak yazılır, açıklama zorunlu", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Sis Farı");
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 8, 7)`, [u]);
    await expect(b.olarak("yonetici", k.yonetici, `select sayim_duzelt($1, 7, '')`, [u])).rejects.toThrow(/açıklama zorunlu/);
    const [{ f }] = await b.olarak("yonetici", k.yonetici, `select sayim_duzelt($1, 7, 'Kasım sayımı') as f`, [u]);
    expect(f).toBe(-1);
    expect((await stok(b, u)).depo).toBe(7);
  }));

  it("stok hareketi ve kasa kaydı silinemez; her değişiklik işlem kaydına düşer", () => islemde(async (b) => {
    const k = await kur(b);
    const u = await k.urun("Kilit");
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 1, 1)`, [u]);
    await expect(b.olarak("yonetici", k.yonetici, `delete from stok_hareketleri`)).rejects.toThrow(/SİLME YASAK/);
    const log = await b.q(`select * from islem_kaydi where tablo = 'stok_hareketleri'`);
    expect(log.length).toBeGreaterThan(0);
  }));
});

describe("Finans", () => {
  it("döviz bozdurma gerçek kuru kaydeder ve iki kasayı günceller", () => islemde(async (b) => {
    const k = await kur(b);
    await b.olarak("yonetici", k.yonetici, `select kasa_hareketi_ekle('giris', 'sermaye', 3000, 'EUR', 'Sermaye')`);
    const [{ kur: oran }] = await b.olarak("yonetici", k.yonetici, `select doviz_bozdur(2200, 'TRY', 123000, '2026-11-28') as kur`);
    expect(Number(oran)).toBeCloseTo(123000 / 2200, 4);
    const kasa = Object.fromEntries((await b.q(`select para, bakiye from kasa_bakiyeleri`)).map((r) => [r.para, Number(r.bakiye)]));
    expect(kasa).toEqual({ EUR: 800, TRY: 123000 });
    expect(Number((await b.tek(`select kur_al('TRY', '2026-11-29') as k`)).k)).toBeCloseTo(55.909, 3);
  }));

  it("ödeme kapatılınca kasadan düşer; satış kategorisi elle girilemez", () => islemde(async (b) => {
    const k = await kur(b);
    await b.olarak("yonetici", k.yonetici, `select kasa_hareketi_ekle('giris', 'sermaye', 500, 'EUR', 'Sermaye')`);
    const o = (await b.tek(`insert into odemeler (alacakli, tutar, para, vade) values ('Kargo', 230, 'EUR', '2026-12-01') returning id`)).id;
    await b.olarak("yonetici", k.yonetici, `select odeme_yap($1)`, [o]);
    expect(Number((await b.tek(`select bakiye from kasa_bakiyeleri where para = 'EUR'`)).bakiye)).toBe(270);
    await expect(b.olarak("yonetici", k.yonetici, `select odeme_yap($1)`, [o])).rejects.toThrow(/zaten ODENDI/);
    await expect(b.olarak("yonetici", k.yonetici, `select kasa_hareketi_ekle('giris', 'satis', 10, 'EUR', 'x')`)).rejects.toThrow(/kendi ekranından/);
  }));

  it("kasada yeterli bakiye yoksa bozdurma, çıkış ve ödeme reddedilir (kasa değişmez)", () => islemde(async (b) => {
    const k = await kur(b);
    await b.olarak("yonetici", k.yonetici, `select kasa_hareketi_ekle('giris', 'sermaye', 300, 'EUR', 'Sermaye')`);
    await expect(b.olarak("yonetici", k.yonetici, `select doviz_bozdur(1000, 'TRY', 55000, '2026-11-29')`)).rejects.toThrow(/Kasada yeterli EUR yok/);
    await expect(b.olarak("yonetici", k.yonetici, `select kasa_hareketi_ekle('cikis', 'gider', 301, 'EUR', 'x')`)).rejects.toThrow(/Kasada yeterli EUR yok/);
    await expect(b.olarak("yonetici", k.yonetici, `select kasa_hareketi_ekle('cikis', 'gider', 10, 'TRY', 'x')`)).rejects.toThrow(/Kasada yeterli TRY yok/);
    const o = (await b.tek(`insert into odemeler (alacakli, tutar, para, vade) values ('Kargo', 400, 'EUR', '2026-12-01') returning id`)).id;
    await expect(b.olarak("yonetici", k.yonetici, `select odeme_yap($1)`, [o])).rejects.toThrow(/Kasada yeterli EUR yok/);
    expect(Number((await b.tek(`select bakiye from kasa_bakiyeleri where para = 'EUR'`)).bakiye)).toBe(300);
    expect((await b.q(`select 1 from kasa_bakiyeleri where para = 'TRY'`)).length).toBe(0);
    expect((await b.tek(`select count(*)::int as n from kurlar where kaynak = 'bozdurma' and tarih = '2026-11-29'`)).n).toBe(0); // kur() hazır kurları da 'bozdurma' kaynaklı ekler
    await b.olarak("yonetici", k.yonetici, `select doviz_bozdur(300, 'TRY', 16500, '2026-11-29')`); // tam bakiye bozdurulabilir
  }));

  it("kasa defteri her para biriminin akan bakiyesini verir", () => islemde(async (b) => {
    const k = await kur(b);
    await b.olarak("yonetici", k.yonetici, `select kasa_hareketi_ekle('giris', 'sermaye', 1000, 'EUR', 'Sermaye', '2026-11-28')`);
    await b.olarak("yonetici", k.yonetici, `select doviz_bozdur(400, 'TRY', 22000, '2026-11-29')`);
    const d = await b.q(`select para, giris, cikis, bakiye from kasa_defteri order by para, tarih, olusturma, id`);
    expect(d.map((r) => [r.para, Number(r.bakiye)])).toEqual([["EUR", 1000], ["EUR", 600], ["TRY", 22000]]);
  }));
});
