/** Perakende mağaza metinleri (Arnavutça varsayılan, Türkçe). */
export const MAGAZA_SOZLUK = {
  sq: {
    baslik: "Pajisje dhe aksesorë për motoçikleta", alt: "Porosit online — paguaj në dorë kur të arrijë porosia.",
    kapida: "Pagesa në dorëzim", kapidaAlt: "Nuk paguani asgjë online. Paguani me para në dorë kur ta merrni porosinë.",
    teslimat: "Çmimi i dërgesës ju tregohet në telefonatën e konfirmimit.",
    ara: "Kërko produkt ose model motori", tumKategoriler: "Të gjitha kategoritë", tumu: "Të gjitha", filtrele: "Filtro", bos: "Nuk u gjet asnjë produkt.",
    var: "Në stok", az: "Pak në stok", yok: "Pa stok", sepeteEkle: "Shto në shportë", eklendi: "U shtua ✓", detay: "Detajet",
    sepet: "Shporta", sepetBos: "Shporta është bosh.", alisveriseDevam: "← Vazhdo blerjen", adet: "Sasia", kaldir: "Hiq", toplam: "Totali i produkteve",
    bilgiler: "Të dhënat për dërgesë", adSoyad: "Emri dhe mbiemri", telefon: "Numri i telefonit", sehir: "Qyteti", adres: "Adresa", not: "Shënim (opsional)",
    siparisVer: "Dërgo porosinë — paguaj në dorëzim", onayNotu: "Pas porosisë do t'ju telefonojmë për konfirmim.",
    tesekkur: "Faleminderit! Porosia u pranua.", siparisNo: "Numri i porosisë", aranacak: "Do t'ju telefonojmë së shpejti për konfirmim dhe çmimin e dërgesës. Pagesa bëhet në dorë kur ta merrni porosinë.",
    aciklama: "Përshkrimi", uyumlu: "I përshtatshëm për", kod: "Kodi", kategori: "Kategoria", geri: "← Produktet",
    bayi: "Jeni dyqan ose agjenci kurierësh?", bayiAlt: "Bizneset partnere kanë çmime me shumicë dhe panel porosish.", bayiGiris: "Hyrja për partnerë", panel: "Paneli im",
    hata: "Porosia nuk u dërgua", stokYok: "Nuk ka mjaftueshëm në stok", bekleyen: "Keni porosi në pritje; do t'ju telefonojmë.",
  },
  tr: {
    baslik: "Motosiklet ekipman ve aksesuarları", alt: "Online sipariş verin — ödemeyi ürün gelince kapıda yapın.",
    kapida: "Kapıda ödeme", kapidaAlt: "İnternetten ödeme yok. Siparişi teslim alırken nakit ödersiniz.",
    teslimat: "Teslimat ücreti onay telefonunda bildirilir.",
    ara: "Ürün veya motor modeli ara", tumKategoriler: "Tüm kategoriler", tumu: "Tümü", filtrele: "Filtrele", bos: "Ürün bulunamadı.",
    var: "Stokta", az: "Az kaldı", yok: "Stokta yok", sepeteEkle: "Sepete ekle", eklendi: "Eklendi ✓", detay: "Detay",
    sepet: "Sepet", sepetBos: "Sepetiniz boş.", alisveriseDevam: "← Alışverişe devam", adet: "Adet", kaldir: "Kaldır", toplam: "Ürünler toplamı",
    bilgiler: "Teslimat bilgileri", adSoyad: "Ad soyad", telefon: "Telefon", sehir: "Şehir", adres: "Adres", not: "Not (isteğe bağlı)",
    siparisVer: "Siparişi gönder — kapıda öde", onayNotu: "Siparişten sonra teyit için sizi arayacağız.",
    tesekkur: "Teşekkürler! Siparişiniz alındı.", siparisNo: "Sipariş no", aranacak: "Teyit ve teslimat ücreti için kısa süre içinde sizi arayacağız. Ödemeyi teslim alırken kapıda yaparsınız.",
    aciklama: "Açıklama", uyumlu: "Uyumlu modeller", kod: "Kod", kategori: "Kategori", geri: "← Ürünler",
    bayi: "Mağaza veya kurye ajansı mısınız?", bayiAlt: "Bayilerimize toptan fiyat ve sipariş paneli.", bayiGiris: "Bayi girişi", panel: "Panelim",
    hata: "Sipariş gönderilemedi", stokYok: "Stok yetersiz", bekleyen: "Bekleyen siparişiniz var; sizi arayacağız.",
  },
} as const;
export type MagazaMetin = (typeof MAGAZA_SOZLUK)["sq"] | (typeof MAGAZA_SOZLUK)["tr"];
