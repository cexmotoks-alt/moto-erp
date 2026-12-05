/** Dükkan kasası metinleri (çalışan Arnavutça da kullanabilir). */
export const KASA_SOZLUK = {
  tr: {
    baslik: "Dükkan kasası", okut: "Barkodu okutun veya ürün kodunu yazın", ekle: "Ekle", urun: "Ürün", adet: "Adet",
    fiyat: "Fiyat", tutar: "Tutar", toplam: "Toplam", stok: "stok", sil: "Sil", bos: "Sepet boş. Barkod okutun.",
    tamamla: "Satışı tamamla", temizle: "Sepeti boşalt", kaydediliyor: "Kaydediliyor…", basarili: "Satış kaydedildi",
    bugun: "Bugünkü dükkan satışları", hicSatis: "Bugün henüz satış yok.", gunToplam: "Günün toplamı", cikis: "Çıkış",
    not: "Not (isteğe bağlı)", stokUyari: "Depoda bu kadar yok", iptal: "iptal",
    gunSonu: "Gün sonu", gunSonuAcik: "Çekmecedeki parayı sayın ve yazın. Kalan para toplam kasaya aktarılır.",
    sayilan: "Çekmecede sayılan para (€)", birakilan: "Çekmecede bırakılan bozuk para (€)", gunSonuYap: "Gün sonunu kaydet",
  },
  sq: {
    baslik: "Arka e dyqanit", okut: "Skanoni barkodin ose shkruani kodin e produktit", ekle: "Shto", urun: "Produkti", adet: "Sasia",
    fiyat: "Çmimi", tutar: "Shuma", toplam: "Totali", stok: "stok", sil: "Fshi", bos: "Shporta është bosh. Skanoni barkodin.",
    tamamla: "Përfundo shitjen", temizle: "Zbraz shportën", kaydediliyor: "Duke ruajtur…", basarili: "Shitja u regjistrua",
    bugun: "Shitjet e sotme në dyqan", hicSatis: "Sot ende nuk ka shitje.", gunToplam: "Totali i ditës", cikis: "Dil",
    not: "Shënim (opsional)", stokUyari: "Nuk ka aq në depo", iptal: "anuluar",
    gunSonu: "Mbyllja e ditës", gunSonuAcik: "Numëroni paratë në arkë dhe shkruani shumën. Pjesa tjetër transferohet në arkën qendrore.",
    sayilan: "Paratë e numëruara në arkë (€)", birakilan: "Kusur që mbetet në arkë (€)", gunSonuYap: "Ruaj mbylljen e ditës",
  },
} as const;
export type KasaMetin = { [K in keyof (typeof KASA_SOZLUK)["tr"]]: string };
