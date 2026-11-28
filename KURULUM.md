# Kurulum (bir kez yapılır)

Bu adımları birlikte yapacağız. Hesapları siz açarsınız, ayarları Claude anlatır.
Şifre ve anahtarları **sohbete yapıştırmayın**. Sadece ilgili sitenin ayar ekranına girersiniz.

## 1. GitHub (kodun kalıcı yeri)
1. https://github.com/new adresinden `moto-erp` adında **Private** (özel) bir depo açın. README eklemeyin.
2. Claude'a "açtım" yazın. Kod bu depoya yüklenir.

## 2. Supabase (veritabanı, giriş sistemi, fotoğraf deposu)
1. https://supabase.com adresinden ücretsiz hesap açın.
2. **New project** ile proje açın. Bölge olarak Avrupa seçin (ör. Frankfurt). Veritabanı şifresini kendi şifre yöneticinize kaydedin.
3. **Authentication → Sign In / Providers → Email** ekranında **"Allow new users to sign up"** seçeneğini kapatın. Kullanıcıları sadece yönetici ekler.
4. Tabloları kurmak için Claude size iki komut verir (`npx supabase link` ve `npx supabase db push`). Bu komutlar `supabase/migrations` klasöründeki dosyaları sırayla uygular.

## 3. Vercel (web panelinin yayınlandığı yer)
1. https://vercel.com adresinden GitHub hesabınızla giriş yapın ve `moto-erp` deposunu içe aktarın (**Import**).
2. **Environment Variables** bölümüne Supabase'deki **Project Settings → API** ekranından şu üç değeri girin:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (gizli anahtar; sadece buraya girilir)
3. **Deploy** düğmesine basın. Size `https://moto-erp-xxx.vercel.app` gibi bir adres verilir. İsterseniz sonra kendi alan adınızı (ör. `panel.firmaniz.com`) bağlarsınız.
4. **Not:** Vercel'in ücretsiz planı ticari kullanıma izin vermez. Gerçek işe geçerken Vercel Pro (~20 $/ay) veya ücretsiz Cloudflare Pages seçilir.

## 4. İlk yönetici
1. Supabase → **Authentication → Users → Add user** ekranından kendi e-postanızla ve güçlü bir şifreyle kullanıcı oluşturun. **İlk oluşturulan kullanıcı otomatik olarak yönetici olur.**
2. Panelde **Kullanıcılar** ekranından ortaklarınızı (salt okunur) ve bayileri (kendi bayi kaydına bağlı) ekleyin.

## 5. Claude ajanlarının sisteme erişimi
- Ajanlar `ops` aracını kullanır. Bu araç Supabase adresine ve gizli anahtara ihtiyaç duyar.
- Anahtar hiçbir dosyaya yazılmaz. Claude Code ortamında güvenli bir form ile eklenir; Claude size bu formu açar.

## 6. Facebook / Instagram Shop (isteğe bağlı)
1. Meta **Commerce Manager → Katalog → Veri kaynakları → Planlı feed** adımlarını izleyin.
2. Adres olarak Claude'un `ops feed-adresi` komutuyla verdiği adresi girin. Katalog her gün kendiliğinden güncellenir. Sadece satıştaki ürünler gider; maliyet ve bayi fiyatı gitmez.

## Geliştirici notları
- Yerel çalışma için şunlar kullanılır: `npx supabase start`, ardından `.env.local` dosyası (`.env.example` örneğine bakın), `npm run dev`, ve demo veri için `npm run demo:yukle`.
- Demo veri sahtedir. Canlıya geçmeden önce `npx supabase db reset` ile silinir.
