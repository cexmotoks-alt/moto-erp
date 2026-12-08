/** Bayi paneli metinleri. Yeni dil eklemek için aynı anahtarlarla bir blok ekleyin. */
export const SOZLUK = {
  sq: {
    katalog: "Katalogu", siparislerim: "Porositë e mia", hesabim: "Llogaria ime", cikis: "Dil",
    katalogAlt: "Çmimet tuaja me zbritje. Porositë bëhen me kuti: shkruani numrin e kutive dhe shtojeni në shportë.",
    sepet: "Shporta", koliSay: "Kuti", koliBirim: "kuti", adetBirim: "copë", koliFiyat: "Çmimi për kuti", minKoli: "Porosia minimale: 1 kuti", sepeteEkle: "Shto në shportë", eklendi: "U shtua ✓", sepetBos: "Shporta është bosh.", katalogaDon: "Kthehu te katalogu", kaldir: "Hiq",
    ara: "Kërko produkt", tumKategoriler: "Të gjitha kategoritë", tumu: "Të gjitha", filtrele: "Filtro",
    liste: "Çmimi i listës", sizin: "Çmimi juaj", stok: "Stoku", var: "Në stok", az: "Pak", yok: "S'ka", adet: "Sasia", koli: "Copë në kuti", toptanListe: "Lista e çmimeve me shumicë",
    uyumlu: "I përshtatshëm për", siparisTuru: "Lloji i porosisë", konsinye: "Konsinjacion", pesin: "Me para në dorë", veresiye: "Me afat pagese",
    not: "Shënim", gonder: "Dërgo porosinë", bos: "Nuk ka produkte.", siparisAlindi: "Porosia u dërgua. Do t'ju njoftojmë pas konfirmimit.",
    durum: { beklemede: "Në pritje", onaylandi: "E konfirmuar", reddedildi: "E refuzuar", teslim_edildi: "E dorëzuar" },
    toplam: "Totali", tarih: "Data", kod: "Kodi", urunler: "Produktet", yonetici: "Shënim nga administratori", siparisYok: "Nuk keni porosi ende.",
    borc: "Borxhi i mbetur", konsinyeDeger: "Malli në konsinjacion", risk: "Rreziku total", limit: "Limiti", limitKullanim: "Përdorimi i limitit",
    konsinyeMallar: "Malli në konsinjacion", odemeler: "Pagesat", alimlar: "Blerjet", hicbiri: "Asnjë.", indirim: "Zbritja juaj",
    aciklama: "Përshkrimi", aciklamaYok: "Përshkrimi do të shtohet së shpejti.", geri: "← Katalogu", detay: "Shiko detajet", kategori: "Kategoria", gorselBuyut: "Hape fotografinë në madhësi të plotë",
  },
  tr: {
    katalog: "Katalog", siparislerim: "Siparişlerim", hesabim: "Hesabım", cikis: "Çıkış",
    katalogAlt: "Size özel indirimli fiyatlar. Sipariş koli ile verilir: koli sayısını yazıp sepete ekleyin.",
    sepet: "Sepet", koliSay: "Koli", koliBirim: "koli", adetBirim: "adet", koliFiyat: "Koli fiyatı", minKoli: "En az 1 koli sipariş verilir", sepeteEkle: "Sepete ekle", eklendi: "Eklendi ✓", sepetBos: "Sepetiniz boş.", katalogaDon: "Kataloğa dön", kaldir: "Kaldır",
    ara: "Ürün ara", tumKategoriler: "Tüm kategoriler", tumu: "Tümü", filtrele: "Filtrele",
    liste: "Liste fiyatı", sizin: "Sizin fiyatınız", stok: "Stok", var: "Var", az: "Az", yok: "Yok", adet: "Adet", koli: "Koli içi", toptanListe: "Toptan fiyat listesi",
    uyumlu: "Uyumlu modeller", siparisTuru: "Sipariş türü", konsinye: "Konsinye", pesin: "Nakit", veresiye: "Veresiye",
    not: "Not", gonder: "Siparişi gönder", bos: "Ürün yok.", siparisAlindi: "Siparişiniz alındı. Onaylanınca bilgilendirileceksiniz.",
    durum: { beklemede: "Beklemede", onaylandi: "Onaylandı", reddedildi: "Reddedildi", teslim_edildi: "Teslim edildi" },
    toplam: "Toplam", tarih: "Tarih", kod: "Kod", urunler: "Ürünler", yonetici: "Yönetici notu", siparisYok: "Henüz siparişiniz yok.",
    borc: "Kalan borç", konsinyeDeger: "Konsinyedeki mal", risk: "Toplam risk", limit: "Limit", limitKullanim: "Limit kullanımı",
    konsinyeMallar: "Konsinyedeki mallar", odemeler: "Ödemeleriniz", alimlar: "Alımlarınız", hicbiri: "Yok.", indirim: "İndiriminiz",
    aciklama: "Açıklama", aciklamaYok: "Açıklama yakında eklenecek.", geri: "← Katalog", detay: "Detayları gör", kategori: "Kategori", gorselBuyut: "Fotoğrafı tam boyutta aç",
  },
} as const;
export type Dil = keyof typeof SOZLUK;
export type Metinler = (typeof SOZLUK)[Dil];
