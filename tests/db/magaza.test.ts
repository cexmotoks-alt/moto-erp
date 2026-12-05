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
      expect(Object.keys(r).sort()).toEqual(["ad_sq", "ad_tr", "aktif", "depo", "fiyat_eur", "kod", "urun_id"]); // maliyet yok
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

  it("dükkan satışı günlük kasaya girer; toplam kasa = merkez + günlük; çekmecedeki para merkezden harcanamaz", () => islemde(async (b) => {
    const k = await kur(b);
    const kas = await kasiyerAc(b);
    const u = await k.urun("Eldiven", 20);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 10, 5)`, [u]);
    await b.olarak("kasiyer", kas, `select magaza_satis($1::jsonb)`, [JSON.stringify([{ urun_id: u, adet: 2 }])]);
    const bak = async (kasa: string) => Number((await b.tek(`select coalesce((select bakiye from kasa_bakiyeleri_ayrintili where kasa = $1 and para = 'EUR'), 0) as b`, [kasa])).b);
    expect(await bak("gunluk")).toBe(40);
    expect(await bak("merkez")).toBe(0);
    expect(Number((await b.tek(`select bakiye from kasa_bakiyeleri where para = 'EUR'`)).bakiye)).toBe(40); // toplam
    await expect(b.olarak("yonetici", k.yonetici, `select kasa_hareketi_ekle('cikis', 'gider', 10, 'EUR', 'Kira')`))
      .rejects.toThrow(/dükkan çekmecesinde; önce gün sonu yapın/);
  }));

  it("gün sonu: kör sayım, standart bozuk para çekmecede kalır, eksik fark yazılır, kalan toplam kasaya aktarılır", () => islemde(async (b) => {
    const k = await kur(b);
    const kas = await kasiyerAc(b);
    const u = await k.urun("Buf", 8);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 20, 2)`, [u]);
    await b.olarak("yonetici", k.yonetici, `select kasa_hareketi_ekle('giris', 'sermaye', 100, 'EUR', 'Sermaye')`);
    await b.olarak("yonetici", k.yonetici, `select gunluk_kasaya_koy(20)`); // çekmeceye bozuk para
    await b.olarak("kasiyer", kas, `select magaza_satis($1::jsonb)`, [JSON.stringify([{ urun_id: u, adet: 5 }])]); // 40 €
    await b.olarak("yonetici", k.yonetici, `select bozuk_para_ayarla(20)`);
    const [{ a }] = await b.olarak("kasiyer", kas, `select magaza_ayarlari() as a`);
    expect(Number(a.bozuk_para_eur)).toBe(20); // çalışan standart bozuk parayı görür
    expect(Object.keys(a)).toEqual(["bozuk_para_eur"]); // bakiye görmez
    // çekmecede 60 olmalı; çalışan 58 sayar; standart 20 kalır (çalışanın yazdığı 0 dikkate alınmaz)
    const [{ r }] = await b.olarak("kasiyer", kas, `select gun_sonu_yap(58, 0) as r`);
    expect(Number(r.birakilan_eur)).toBe(20);
    expect(Number(r.aktarilan_eur)).toBe(38);
    expect(r.fark_eur).toBeNull(); // çalışan beklenen/farkı görmez
    expect(r.beklenen_eur).toBeNull();
    const g = await b.tek(`select * from gun_sonlari`);
    expect(Number(g.beklenen_eur)).toBe(60);
    expect(Number(g.fark_eur)).toBe(-2);
    expect(g.yapan).toBe("Arben");
    const bak = async (kasa: string) => Number((await b.tek(`select bakiye from kasa_bakiyeleri_ayrintili where kasa = $1 and para = 'EUR'`, [kasa])).bakiye);
    expect(await bak("gunluk")).toBe(20);
    expect(await bak("merkez")).toBe(100 - 20 + 38);
    expect(Number((await b.tek(`select bakiye from kasa_bakiyeleri where para = 'EUR'`)).bakiye)).toBe(138); // 100 + 40 satış − 2 eksik
    expect(await b.olarak("kasiyer", kas, `select * from gun_sonlari`)).toEqual([]);
    await expect(b.olarak("yonetici", k.yonetici, `select gun_sonu_yap(10, 20)`)).rejects.toThrow(/bırakılan/);
    await expect(b.olarak("kasiyer", kas, `select bozuk_para_ayarla(0)`)).rejects.toThrow(/YETKİ YOK/);
    await expect(b.olarak("kasiyer", kas, `select gunluk_kasaya_koy(5)`)).rejects.toThrow(/YETKİ YOK/);
  }));

  it("dükkan satışı iptali: gün sonundan önce çekmeceden, sonra toplam kasadan geri verilir", () => islemde(async (b) => {
    const k = await kur(b);
    const kas = await kasiyerAc(b);
    const u = await k.urun("Kask", 50);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 5, 20)`, [u]);
    const sat = async () => (await b.olarak("kasiyer", kas, `select magaza_satis($1::jsonb) as r`, [JSON.stringify([{ urun_id: u, adet: 1 }])]))[0].r.satis;
    const iptal = async (kod: string) => b.olarak("yonetici", k.yonetici, `select satis_iptal((select id from satislar where kod = $1), 'test')`, [kod]);
    const bak = async (kasa: string) => Number((await b.tek(`select coalesce((select bakiye from kasa_bakiyeleri_ayrintili where kasa = $1 and para = 'EUR'), 0) as b`, [kasa])).b);
    await iptal(await sat());
    expect(await bak("gunluk")).toBe(0);
    const ikinci = await sat();
    await b.olarak("kasiyer", kas, `select gun_sonu_yap(50)`);
    expect(await bak("merkez")).toBe(50);
    await iptal(ikinci);
    expect(await bak("merkez")).toBe(0);
    expect(await bak("gunluk")).toBe(0);
    expect((await stok(b, u)).depo).toBe(5);
  }));

  it("dükkan gideri ve kâr dağıtımı toplam kasadan düşer; sadece çıkış; çalışan giremez ve toplam kasayı göremez", () => islemde(async (b) => {
    const k = await kur(b);
    const kas = await kasiyerAc(b);
    await b.olarak("yonetici", k.yonetici, `select kasa_hareketi_ekle('giris', 'sermaye', 1000, 'EUR', 'Sermaye')`);
    await b.olarak("yonetici", k.yonetici, `select kasa_hareketi_ekle('cikis', 'dukkan_gider', 300, 'EUR', 'Dükkan kirası Aralık')`);
    await b.olarak("yonetici", k.yonetici, `select kasa_hareketi_ekle('cikis', 'kar_dagitimi', 200, 'EUR', 'Kâr dağıtımı: Ortak A')`);
    const rows = await b.q(`select kategori, kasa from kasa_hareketleri where kategori in ('dukkan_gider', 'kar_dagitimi')`);
    expect(rows.every((r: { kasa: string }) => r.kasa === "merkez")).toBe(true);
    expect(Number((await b.tek(`select bakiye from kasa_bakiyeleri where para = 'EUR'`)).bakiye)).toBe(500);
    await expect(b.olarak("yonetici", k.yonetici, `select kasa_hareketi_ekle('giris', 'kar_dagitimi', 5, 'EUR', 'x')`)).rejects.toThrow(/sadece çıkış/);
    await expect(b.olarak("yonetici", k.yonetici, `select kasa_hareketi_ekle('cikis', 'kar_dagitimi', 501, 'EUR', 'x')`)).rejects.toThrow(/Kasada yeterli EUR yok/);
    await expect(b.olarak("kasiyer", kas, `select kasa_hareketi_ekle('cikis', 'dukkan_gider', 5, 'EUR', 'x')`)).rejects.toThrow(/YETKİ YOK/);
    for (const t of ["kasa_bakiyeleri", "kasa_bakiyeleri_ayrintili", "kasa_defteri", "gun_sonlari"]) {
      expect(await b.olarak("kasiyer", kas, `select * from ${t}`), t).toEqual([]);
    }
  }));

  it("gün içi harcama çekmeceden düşer; fiş isteğe bağlı ama açıklama zorunlu; para yetmezse çalışana tutar gösterilmez", () => islemde(async (b) => {
    const k = await kur(b);
    const kas = await kasiyerAc(b);
    const u = await k.urun("Kask", 50);
    await b.olarak("yonetici", k.yonetici, `select acilis_stogu($1, 5, 20)`, [u]);
    await b.olarak("kasiyer", kas, `select magaza_satis($1::jsonb)`, [JSON.stringify([{ urun_id: u, adet: 1 }])]); // çekmece 50
    const [{ kod }] = await b.olarak("kasiyer", kas, `select gunluk_gider_ekle(12.5, 'Kargo ücreti', 'fisler/2026-12-05/a.jpg') as kod`);
    expect(kod).toMatch(/^GDR-/);
    const bak = async (kasa: string) => Number((await b.tek(`select coalesce((select bakiye from kasa_bakiyeleri_ayrintili where kasa = $1 and para = 'EUR'), 0) as b`, [kasa])).b);
    expect(await bak("gunluk")).toBe(37.5);
    expect((await b.tek(`select kategori from kasa_hareketleri where kaynak_tablo = 'gunluk_giderler'`)).kategori).toBe("dukkan_gider");
    const [{ kod: fissiz }] = await b.olarak("kasiyer", kas, `select gunluk_gider_ekle(2.5, 'Çırak bahşişi', null) as kod`);
    expect((await b.tek(`select fis_yol from gunluk_giderler where kod = $1`, [fissiz])).fis_yol).toBeNull();
    expect((await b.tek(`select aciklama from kasa_hareketleri where aciklama like $1`, [fissiz + "%"])).aciklama).toMatch(/fişsiz/);
    expect(await bak("gunluk")).toBe(35);
    await expect(b.olarak("kasiyer", kas, `select gunluk_gider_ekle(5, '', 'fisler/x.jpg')`)).rejects.toThrow(/Ne için/);
    const hata = await b.olarak("kasiyer", kas, `select gunluk_gider_ekle(100, 'Büyük', 'fisler/b.jpg')`).catch((e: Error) => e.message);
    expect(hata).toMatch(/yeterli para görünmüyor/);
    expect(hata).not.toMatch(/37/); // bakiye sızmaz
    expect(await b.olarak("kasiyer", kas, `select * from gunluk_giderler`)).toEqual([]); // listeyi yönetici görür
    // gün sonunda beklenen tutar harcamaları hesaba katar: 35 sayılırsa fark yok
    await b.olarak("kasiyer", kas, `select gun_sonu_yap(35)`);
    expect(Number((await b.tek(`select fark_eur from gun_sonlari`)).fark_eur)).toBe(0);
  }));
});
