# Moto ERP

Motor aksesuarı ve yedek parça işletmesi için stok, satın alma, satış, bayi paneli, finans ve pazarlama sistemi. Yanında yapay zekâ "şirketi" çalışır: bir CEO, departmanlar ve her departmanın bir denetçisi.

- **Kullanıcı rehberi:** [KULLANIM.md](KULLANIM.md)
- **Kurulum:** [KURULUM.md](KURULUM.md)
- **CEO ve ajan kuralları:** [CLAUDE.md](CLAUDE.md), `.claude/agents/`

## Yapı
| Klasör | İçerik |
|---|---|
| `supabase/migrations/` | Tablolar, iş kuralları (satış onayı, mal kabul, konsinye, limit), güvenlik (RLS) |
| `lib/is-kurallari/` | Gelmiş maliyet, nakliye paylaştırma, fiyat/marj, sipariş ön-hesabı |
| `app/yonetim/` | Yönetim paneli (yönetici; ortaklar salt okunur) |
| `app/bayi/` | Bayi paneli (Arnavutça/Türkçe) |
| `app/feed/meta/` | Facebook/Instagram Shop katalog feed'i |
| `ops/` | Ajanların kullandığı komut aracı (`npm run ops -- yardim`) |
| `gorsel/` | Mock-up üretici (beyaz zemin fotoğraftan kanal görselleri) |

## Testler
```bash
scripts/db-sifirla.sh && npm test                 # veritabanı + iş kuralları + ops
python3 -m unittest discover -s tests/gorsel       # mock-up
node e2e/duman.mjs                                 # tarayıcı (uygulama ve demo veri çalışırken)
```
