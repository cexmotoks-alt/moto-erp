# Nasıl kullanılır? (sade anlatım)

İki yerden çalışırsınız:

1. **Web paneli**: stok, satış, alım, bayi, kasa. Telefondan da açılır.
2. **Claude sohbeti**: işi cümleyle anlatırsınız, CEO ilgili departmana verir.

Ajanların hazırladığı her şey önce **Onay kuyruğuna** düşer. Siz onaylamadan stok, kasa veya dışarıya giden hiçbir şey değişmez.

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

## Dükkan kasası ve barkod
- **Donanım:** USB barkod okuyucu (klavye gibi çalışır, program kurulmaz). Etiket için A4 etiket kâğıdı (3 × 8 = 24 etiket, 70 × 37 mm) ve normal yazıcı yeter.
- **Etiket basmak:** Panel → **Barkod etiketleri** → hangi üründen kaç etiket → *Etiketleri hazırla* → *Yazdır* (kenar boşluğu "Yok", ölçek %100). Etikette Arnavutça ad, perakende fiyat ve ürün kodunun barkodu olur; maliyet olmaz.
- **Kutusunda barkod olan ürün:** Ürün kartında "Kutudaki barkod" alanına okutun; etiket gerekmez.
- **Satış:** Panel → **Dükkan kasası** → barkodu okutun (aynı ürünü tekrar okutmak adedi artırır) → *Satışı tamamla*. Onay beklemez: stok hemen düşer, para **günlük kasaya** (dükkan çekmecesi) girer.
- **Tek stok, iki kasa:** Depo ve dükkan aynı stoktan satar. **Günlük kasa** = dükkan çekmecesi. **Toplam kasa** = şirketin bütün parası (çekmece dahil).
- **Standart bozuk para:** Yönetici kasa ekranında bir kez belirler (ör. 50 €). Çalışan bu tutarı görür; gün sonunda çekmecede o kadar bırakılır.
- **Gün sonu:** Kasa ekranının altında. Çekmecedeki parayı sayıp yazın. Standart bozuk para çekmecede kalır, gerisi toplam kasaya aktarılır. Sayım farkı varsa kaydedilir; farkı sadece yönetici görür (çalışan "olması gereken" toplamı görmez, böylece sayım dürüst olur).
- **Gün içi harcama:** Çekmeceden para harcandıysa kasa ekranında *Gün içi harcama*: tutar, ne için (zorunlu), fiş fotoğrafı (varsa). Para çekmeceden düşer, gün sonu hesabına kendiliğinden girer. Fişleri ve "fişsiz" işaretli harcamaları sadece yönetici görür.
- **Çekmeceye bozuk para:** Yönetici, kasa ekranından toplam kasadan çekmeceye para koyar.
- **Kira, maaş gibi büyük giderler ve kâr dağıtımı** toplam kasadan düşer: Finans → *Kasa hareketi* (kategori "Dükkan gideri") ve Finans → *Kâr dağıtımı*. Toplam kasada para yoksa kaydedilmez. Çekmecedeki para, gün sonu yapılmadan harcanamaz.
- **Dükkan çalışanı:** Kullanıcılar → yeni kullanıcı → rol "Dükkan çalışanı". Girişte doğrudan kasa açılır. Sadece liste fiyatından satar; fiyat değiştiremez, maliyet/kâr, toplam kasa ve günlük kasa bakiyesini göremez; gider giremez, satış iptal edemez. Panel dili Arnavutça seçilirse kasa ekranı Arnavutça olur.
- **Yanlış satış:** Yönetici **Satış** ekranından *İptal* eder; stok ve kasa geri alınır.
- Fotoğrafı veya fiyatı eksik ürün kasada satılamaz (genel kural).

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
