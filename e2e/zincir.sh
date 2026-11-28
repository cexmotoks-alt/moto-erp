#!/usr/bin/env bash
# Ürün yolculuğu (demo veriyle): teklif → ön-hesap → sipariş → mal kabul → mock-up → kampanya → içerik → ilan → satış → rapor
set -euo pipefail
o() { echo; echo "▶ ops $*"; npm run -s ops -- "$@"; }
oj() { npm run -s ops -- "$@" --json; }
o teklif-ekle --tedarikci TED-002 --urun YP-002 --fiyat 950 --para TRY --adet 10 --moq 5 --mense TR
o on-hesap --urun YP-002 --fiyat 950 --para TRY --adet 10 --mense TR
o siparis-ac --tedarikci TED-002 --kalem YP-002:10:950 --para TRY --butce 220 --onaylandi
SIP=$(psql "${DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}" -tAc "select kod from satin_alma_siparisleri order by olusturma desc limit 1")
o mal-kabul --siparis "$SIP" --gelen YP-002=9 --navlun 15 --onaylandi
o mockup YP-002 --bant "E RE"
o kampanya-ekle --ad "Kış bakımı" --amac "Varyatör ve kayış bakım paketi" --urun YP-002 --kanal instagram --kanal tiktok --butce 20
o icerik-ekle --urun YP-002 --kanal instagram_post --dil sq --metin "Variator i përparmë GY6 150 — 35 € 🛵 Për NAS X-Star dhe Znen R9. Shkruani në DM ose WhatsApp!" --etiketler "#moto #kosova #gy6"
o ilan-hazirla --urun YP-002 --kanal facebook_marketplace
o satis-hazirla --kalem YP-002:2:35 --kanal instagram --not "Instagram DM: 2 varyatör 35€" --olusturan satis-musteri
SAT=$(oj onaylar | node -e 'const a=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(a.find(x=>x.tur==="satis").id)')
o denetci-yaz "$SAT" --sonuc "GEÇTİ — ürün, adet, fiyat ve kanal kullanıcının cümlesiyle aynı"
o onayla "$SAT"
o kontrol
o durum
