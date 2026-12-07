# Nasıl kullanılır? (sade anlatım)

İki yerden çalışırsınız:

1. **Web paneli**: stok, satış, alım, bayi, kasa. Telefondan da açılır.
2. **Claude sohbeti**: işi cümleyle anlatırsınız, CEO ilgili departmana verir.

Ajanların hazırladığı her şey önce **Onay kuyruğuna** düşer. Siz onaylamadan stok, kasa veya dışarıya giden hiçbir şey değişmez.

---

## Mağaza (perakende, kapıda ödeme) ve bayi girişi
- Sitenin ana sayfası artık **mağaza**dır: giriş gerekmez, ürünler liste fiyatıyla görünür (Arnavutça, üstte TR düğmesi). Maliyet, tedarikçi ve toptan fiyat görünmez.
- Müşteri sepete ekler, ad / telefon / şehir / adres yazar, siparişi gönderir. **Ödeme kapıda nakit.** Teslimat ücreti sepette yazmaz; teyit telefonunda siz söylersiniz.
- Sipariş **Yönetim → Perakende siparişler** ekranına düşer (menüde sayı çıkar):
  1. Müşteriyi arayın → **Telefonla teyit edildi** (teslimat ücretini nota yazabilirsiniz). Stok değişmez.
  2. Kargoya verince → kargo firmasını seçip **Kargoya verildi**: satış kargo firmasına alacak olarak kaydedilir, stok düşer, **kasa değişmez** (para kargoda).
  3. Kargo teslim edince → **Kargo teslim etti**. Müşteri almadıysa → **İade geldi**: stok geri döner, alacak kapanır.
  4. Kargo ödeme yaptığı gün → **Kargodan alacak** bölümünde **Kargo ödedi**: yatan tutar ve kargonun kestiği ücret yazılır. Alacak kapanır, kasaya yatan tutar girer, kesinti gider olarak yazılır.
  - Kendiniz götürüp parayı aldıysanız → **Elden teslim ettik, para alındı** (peşin satış, kasaya girer).
  - Müşteri vazgeçerse (kargoya vermeden önce) → **İptal**. Stok ve kasa değişmez.
- Kargo firmasını ilk seferde aynı ekrandan **Yeni kargo firması** ile ekleyin.
- Stokta olmayan ürün sipariş edilemez; aynı telefondan en fazla 3 teyit bekleyen sipariş alınır.
- **Bayi girişi**: mağazanın üstünde ve altında "Hyrja për partnerë / Bayi girişi" bağlantısı. Bayiler ve yönetim eskisi gibi oradan girer.
- Teslimat ücreti kasaya otomatik yazılmaz; alındıysa Finans ekranından ayrı giriş yapın.

---

## Sohbette ne yazabilirim?

### Satış

| Siz yazarsınız | Ne olur |
|---|---|
| "2 elcik ısıtma sattım 30 €'dan, nakit" | Satış taslağı hazırlanır, stok ve fiyat kontrol edilir, denetçi bakar. Siz "tamam" deyince stok düşer, kâr güncellenir. |
| "Demo Moto Servis konsinyeden 3 elcik sattı, 24 €" | Bayinin konsinye stoğundan düşer, bayinin borcuna yazılır. |
| "BM'ye 10 buf konsinye gönder" | Önce limit kontrol edilir, "tamam" deyince mal bayiye geçer. |
| "BM 200 € ödedi" | Tahsilat girer, kasaya eklenir, bayi borcu düşer. |

### Alım

| Siz yazarsınız | Ne olur |
|---|---|
| "Kayış GY6'dan 40 adet alacağım, tanesi 210 TL" | Ön-hesap çıkar: gelmiş maliyet, ödeme sonrası kasa, yaklaşan ödemeler. Size sadece "Alım adedi ve bütçe sınırı ne olsun?" diye sorulur. |
| "Tamam, 40 adet, sınır 200 €" | Sipariş açılır. Stok değişmez, mal gelince girer. |
| "SVK-0001 geldi, nakliye 60 €, balatadan 2 eksik" | Mal kabul önizlemesi gelir. "Tamam" deyince stok girer, nakliye ürün değerine göre paylaştırılır, gerçek maliyet hesaplanır. |
| "Euro bozdurdum: 2.200 € verdim, 123.000 TL aldım" | Gerçek kur kaydedilir. TL'li alımlar bu kurla hesaplanır. |

### Ürün, görsel ve pazarlama

| Siz yazarsınız | Ne olur |
|---|---|
| "Yeni ürün: Kayış GY6 150, 12 €" | Ürün kartı açılır, Türkçe ve Arnavutça hazırlanır. **Görsel yüklenene kadar satışa açılmaz.** |
| (Panelde ürün sayfasından fotoğraf yüklersiniz) "Foto yükledim, YP-001 için kampanya" | Zincir başlar: Görsel Ajans mock-up'ları üretir → Dijital Pazarlama kampanya fikirleri çıkarır → Reklam ve İçerik metinleri yazar → E-ticaret ilan hazırlar. Her adımda denetçi kontrol eder. |
| "Onaylananları göster" | Paylaşmaya hazır görseller ve metinler listelenir. **Paylaşımı siz yaparsınız**, sonra panelde "Paylaştım" dersiniz. |

### Tedarik ve araştırma

| Siz yazarsınız | Ne olur |
|---|---|
| "Varyatör için Türkiye ve Çin'den 3 tedarikçi bul, karşılaştır" | Araştırma departmanı çalışır (Sonnet), denetçi kaynakları kontrol eder. |
| "Bursa'daki tedarikçiye fiyat soran mesaj yaz" | Mesaj taslağı gelir. Gönderen sizsiniz. |

### Rapor

| Siz yazarsınız | Ne olur |
|---|---|
| "Durum ne?" | Bugünün özeti gelir: satış, kâr, kritik stok, bekleyen onaylar, ödemeler. |
| "Haftalık rapor" | CEO raporu gelir. Her pazartesi otomatik hazırlanması da ayarlanabilir. |

---

## Kurallar (sistem bunları otomatik uygular)

- **Görsel yoksa satış yok.** Görseli olmayan ürün satışa, bayi paneline ve ilanlara çıkamaz.
- **Stok elle yazılmaz.** Alım girer, satış ve konsinye düşer. Fark varsa "sayım düzeltmesi" yapılır ve açıklama zorunludur.
- **Stoktan fazla satılamaz**, maliyetin altında satış sorulmadan kaydedilmez.
- **Bayi limiti** aşılırsa sizin onayınız gerekir.
- **Kayıt silinmez.** Yanlış kayıt iptal edilir; iptal stoğu ve kasayı geri alır. Kimin neyi değiştirdiği kayıtlıdır.
- **Ortaklar** her şeyi görür ama hiçbir şey değiştiremez, tedarikçileri göremez. **Bayiler** sadece kendi panellerini görür; maliyeti, tedarikçiyi ve diğer bayileri göremez.

## Maliyet (yapay zekâ kullanımı)

- Hesapların hepsini kod yapar, yapay zekâ hesap yapmaz.
- Rutin işler ve bütün denetçiler en ucuz model **Haiku** ile çalışır.
- Araştırma ve kampanya stratejisi **Sonnet** ile çalışır.
- **Opus** sadece büyük kararlarda kullanılır: bütçe aşımı, yeni kategori, yeni ülke.
- Mock-up görselleri yapay zekâ olmadan kodla üretilir, ücretsizdir.
