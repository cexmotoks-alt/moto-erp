import Link from "next/link";
import { Acilir, Alan, Bildirim, Baslik, Bos, Kart, ParaSec, Rozet } from "@/components/ui";
import { KalemSatirlari } from "@/components/kalem-satirlari";
import { guncelKurlar, maliyetParametreleri } from "@/lib/ayarlar";
import { eur, para, tarih } from "@/lib/bicim";
import { Durdur, Mense, Para } from "@/lib/is-kurallari/maliyet";
import { siparisOnHesap } from "@/lib/is-kurallari/on-hesap";
import { rolSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { hizliAlim, sevkiyatOlustur, siparisIptal, siparisOlustur } from "./actions";

type Ara = { ok?: string; hata?: string; oh_urun?: string; oh_fiyat?: string; oh_para?: string; oh_adet?: string; oh_mense?: string };

const DURUM_TON = { BEKLIYOR: "uyari", YOLDA: "uyari", GELDI: "basari", IPTAL: "hata" } as const;

export default async function SatinAlma({ searchParams }: { searchParams: Promise<Ara> }) {
  // Satın alma tedarikçi bilgisi içerir: sadece yönetici
  await rolSart("yonetici");
  const ara = await searchParams;
  const db = await supabase();
  const [{ data: siparisler }, { data: tedarikciler }, { data: urunler }, { data: sevkiyatlar }] = await Promise.all([
    db.from("satin_alma_siparisleri").select("id, kod, tarih, durum, mense, onhesap_toplam_eur, beklenen_gelis, sevkiyat:sevkiyatlar(id, kod), tedarikci:tedarikciler(kod, ad), kalemler:satin_alma_kalemleri(adet, birim_fiyat, para, gelen_adet, urun:urunler(kod, ad_tr))").order("tarih", { ascending: false }).limit(60),
    db.from("tedarikciler").select("id, kod, ad").eq("aktif", true).order("ad"),
    db.from("urunler").select("id, kod, ad_tr, kategori_id").order("kod"),
    db.from("sevkiyatlar").select("id, kod, aciklama, durum").in("durum", ["BEKLIYOR", "YOLDA"]).order("kod"),
  ]);

  // ---- Ön-hesap (sipariş vermeden önce, hiçbir şey yazmaz) ----
  let onHesap: ReturnType<typeof siparisOnHesap> | null = null;
  let onHesapHata = "";
  if (ara.oh_urun && ara.oh_fiyat && ara.oh_adet) {
    try {
      const [kurlar, kasa, bakiye, odemeler] = await Promise.all([
        guncelKurlar(),
        db.from("kasa_bakiyeleri").select("para, bakiye"),
        db.from("musteri_bakiyeleri").select("kalan_borc_eur"),
        db.from("odemeler").select("kod, alacakli, tutar, para, vade, kosul").eq("durum", "ACIK"),
      ]);
      const urun = (urunler ?? []).find((u) => u.id === ara.oh_urun);
      onHesap = siparisOnHesap({
        birimFiyat: Number(ara.oh_fiyat.replace(",", ".")), para: (ara.oh_para ?? "EUR") as Para, adet: Number(ara.oh_adet),
        mense: (ara.oh_mense ?? "TR") as Mense, kurlar, parametreler: await maliyetParametreleri(urun?.kategori_id),
        kasa: Object.fromEntries((kasa.data ?? []).map((k) => [k.para, Number(k.bakiye)])),
        acikAlacakEur: (bakiye.data ?? []).reduce((a, b) => a + Math.max(0, Number(b.kalan_borc_eur)), 0),
        odemeler: (odemeler.data ?? []).map((o) => ({ ...o, tutar: Number(o.tutar) })),
        bugun: new Date().toISOString().slice(0, 10),
      });
    } catch (e) {
      onHesapHata = e instanceof Durdur ? e.message : String(e);
    }
  }

  const tedSec = <select name="tedarikci_id" className="girdi" required><option value="">— tedarikçi —</option>{(tedarikciler ?? []).map((t) => <option key={t.id} value={t.id}>{t.kod} · {t.ad}</option>)}</select>;
  const acik = (siparisler ?? []).filter((s) => s.durum === "BEKLIYOR" || s.durum === "YOLDA");
  const kapali = (siparisler ?? []).filter((s) => s.durum !== "BEKLIYOR" && s.durum !== "YOLDA");

  return (
    <>
      <Baslik baslik="Satın alma ve tedarik" alt="Akış: ön-hesap → bütçe sınırını siz belirlersiniz → sipariş → mal gelince kabul (stok o zaman girer)." />
      <Bildirim ara={ara} />

      <Kart baslik="1 · Sipariş öncesi ön-hesap (hiçbir şey kaydetmez)">
        <form className="grid gap-3 md:grid-cols-6">
          <Alan etiket="Ürün" className="md:col-span-2"><select name="oh_urun" className="girdi" defaultValue={ara.oh_urun} required><option value="">— seçin —</option>{(urunler ?? []).map((u) => <option key={u.id} value={u.id}>{u.kod} · {u.ad_tr}</option>)}</select></Alan>
          <Alan etiket="Birim fiyat"><input name="oh_fiyat" className="girdi" inputMode="decimal" defaultValue={ara.oh_fiyat} required /></Alan>
          <Alan etiket="Para"><ParaSec ad="oh_para" varsayilan={ara.oh_para ?? "TRY"} /></Alan>
          <Alan etiket="Adet"><input name="oh_adet" className="girdi" inputMode="numeric" defaultValue={ara.oh_adet} required /></Alan>
          <Alan etiket="Menşe"><select name="oh_mense" className="girdi" defaultValue={ara.oh_mense ?? "TR"}><option value="TR">Türkiye</option><option value="CN">Çin</option><option value="DIGER">Diğer</option></select></Alan>
          <div className="md:col-span-6"><button className="btn btn-ikincil">Hesapla</button></div>
        </form>
        {onHesapHata && <div className="bildirim bildirim-hata mt-4">{onHesapHata}</div>}
        {onHesap && (
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <table className="tablo"><tbody>
              <tr><td>Mal bedeli</td><td className="sag">{eur(onHesap.gelmis.mal)}</td></tr>
              <tr><td>Navlun</td><td className="sag">{eur(onHesap.gelmis.navlun)}</td></tr>
              <tr><td>Gümrük</td><td className="sag">{eur(onHesap.gelmis.gumruk)}</td></tr>
              <tr><td>KDV</td><td className="sag">{eur(onHesap.gelmis.kdv)}</td></tr>
              <tr><td>Banka</td><td className="sag">{eur(onHesap.gelmis.banka)}</td></tr>
              <tr><td className="font-semibold">Gelmiş toplam</td><td className="sag font-semibold">{eur(onHesap.gelmis.toplam)}</td></tr>
              <tr><td className="font-semibold">Adet başı (KDV hariç)</td><td className="sag font-semibold">{eur(onHesap.gelmis.adetBasiKdvsiz)}</td></tr>
            </tbody></table>
            <table className="tablo"><tbody>
              <tr><td>Şu anki kasa</td><td className="sag">{eur(onHesap.kasaEur)}</td></tr>
              <tr><td>Açık alacak (tahsil edilmemiş)</td><td className="sag">{eur(onHesap.acikAlacakEur)}</td></tr>
              <tr><td>30 gün içindeki ödemeler</td><td className="sag">{eur(onHesap.yaklasanOdemelerEur)}</td></tr>
              <tr><td className="font-semibold">Ödeme sonrası kasa</td><td className="sag font-semibold" style={{ color: onHesap.odemeSonrasiKasaEur < 0 ? "var(--hata)" : "var(--basari)" }}>{eur(onHesap.odemeSonrasiKasaEur)}</td></tr>
            </tbody></table>
            <ul className="md:col-span-2 flex flex-col gap-1 text-sm">
              {onHesap.uyarilar.map((u) => <li key={u} style={{ color: "var(--hata)" }}>! {u}</li>)}
              {onHesap.gelmis.tahminler.map((t) => <li key={t} className="alt-metin">~ {t}</li>)}
              <li className="mt-2 font-semibold">Alım adedi ve bütçe sınırı ne olsun? Kararı siz verin, sonra aşağıdan siparişi açın.</li>
            </ul>
          </div>
        )}
      </Kart>

      <div className="grid gap-4 lg:grid-cols-2">
        <Acilir baslik="2 · Sipariş aç (stok değişmez)">
          <form action={siparisOlustur} className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-2">
              <Alan etiket="Tedarikçi">{tedSec}</Alan>
              <Alan etiket="Menşe"><select name="mense" className="girdi"><option value="TR">Türkiye</option><option value="CN">Çin</option><option value="DIGER">Diğer</option></select></Alan>
              <Alan etiket="Para birimi"><ParaSec varsayilan="TRY" /></Alan>
              <Alan etiket="Bütçe sınırı (€)"><input name="butce_siniri_eur" className="girdi" inputMode="decimal" placeholder="sizin kararınız" /></Alan>
              <Alan etiket="Karma sevkiyat (ops.)"><select name="sevkiyat_id" className="girdi"><option value="">— yok —</option>{(sevkiyatlar ?? []).map((s) => <option key={s.id} value={s.id}>{s.kod} {s.aciklama}</option>)}</select></Alan>
              <Alan etiket="Beklenen geliş"><input type="date" name="beklenen_gelis" className="girdi" /></Alan>
              <Alan etiket="Tedarikçi ödeme vadesi (ops.)"><input type="date" name="odeme_vadesi" className="girdi" /></Alan>
            </div>
            <KalemSatirlari urunler={urunler ?? []} fiyat fiyatEtiketi="Birim fiyat" />
            <Alan etiket="Not"><input name="notlar" className="girdi" /></Alan>
            <button className="btn">Siparişi aç</button>
          </form>
        </Acilir>
        <div className="flex flex-col gap-4">
          <Acilir baslik="Hızlı alım (aldım ve elimde)">
            <form action={hizliAlim} className="grid grid-cols-2 gap-2">
              <Alan etiket="Tedarikçi" className="col-span-2">{tedSec}</Alan>
              <Alan etiket="Ürün" className="col-span-2"><select name="urun_id" className="girdi" required><option value="">— seçin —</option>{(urunler ?? []).map((u) => <option key={u.id} value={u.id}>{u.kod} · {u.ad_tr}</option>)}</select></Alan>
              <Alan etiket="Adet"><input name="adet" className="girdi" inputMode="numeric" required /></Alan>
              <Alan etiket="Birim fiyat"><input name="birim_fiyat" className="girdi" inputMode="decimal" required /></Alan>
              <Alan etiket="Para"><ParaSec varsayilan="TRY" /></Alan>
              <Alan etiket="Nakliye vb. toplam (€)"><input name="masraf_eur" className="girdi" inputMode="decimal" placeholder="0" /></Alan>
              <label className="col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" name="mal_kasadan" defaultChecked /> Mal bedeli ve masraf kasadan ödendi</label>
              <Alan etiket="Not" className="col-span-2"><input name="notlar" className="girdi" /></Alan>
              <div className="col-span-2"><button className="btn">Kaydet ve stoğa al</button></div>
            </form>
          </Acilir>
          <Acilir baslik="Karma sevkiyat aç">
            <form action={sevkiyatOlustur} className="grid grid-cols-2 gap-2">
              <Alan etiket="Açıklama / güzergâh" className="col-span-2"><input name="aciklama" className="girdi" placeholder="ör. İstanbul → Priştine kargo" /></Alan>
              <Alan etiket="Çıkış tarihi"><input type="date" name="cikis_tarihi" className="girdi" /></Alan>
              <div className="col-span-2"><button className="btn btn-ikincil">Sevkiyat aç</button></div>
            </form>
          </Acilir>
        </div>
      </div>

      <Kart baslik={`3 · Yoldaki / bekleyen siparişler (${acik.length})`}>
        {acik.length === 0 ? <Bos>Açık sipariş yok.</Bos> : <SiparisTablosu liste={acik} acik />}
      </Kart>
      <Kart baslik="Geçmiş siparişler">
        {kapali.length === 0 ? <Bos>Henüz yok.</Bos> : <SiparisTablosu liste={kapali} />}
      </Kart>
    </>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function SiparisTablosu({ liste, acik = false }: { liste: any[]; acik?: boolean }) {
  return (
    <div className="tablo-kap"><table className="tablo">
      <thead><tr><th>Sipariş</th><th>Tarih</th><th>Tedarikçi</th><th>Kalemler</th><th className="sag">Ön-hesap</th><th>Durum</th>{acik && <th></th>}</tr></thead>
      <tbody>{liste.map((s) => (
        <tr key={s.id}>
          <td className="font-mono text-xs">{s.kod}{s.sevkiyat && <div className="alt-metin">{s.sevkiyat.kod}</div>}</td>
          <td>{tarih(s.tarih)}{s.beklenen_gelis && <div className="alt-metin">bkl. {tarih(s.beklenen_gelis)}</div>}</td>
          <td>{s.tedarikci?.ad}</td>
          <td className="text-sm">{s.kalemler.map((k: any, i: number) => <div key={i}>{k.adet}{k.gelen_adet !== null && k.gelen_adet !== k.adet ? ` (gelen ${k.gelen_adet})` : ""} × {k.urun?.ad_tr} · {para(k.birim_fiyat, k.para)}</div>)}</td>
          <td className="sag">{eur(s.onhesap_toplam_eur)}</td>
          <td><Rozet ton={DURUM_TON[s.durum as keyof typeof DURUM_TON]}>{s.durum}</Rozet></td>
          {acik && (
            <td className="whitespace-nowrap">
              <Link className="btn btn-kucuk" href={s.sevkiyat ? `/yonetim/satin-alma/kabul?sevkiyat=${s.sevkiyat.id}` : `/yonetim/satin-alma/kabul?siparis=${s.id}`}>Mal geldi</Link>{" "}
              <form action={siparisIptal} className="inline"><input type="hidden" name="id" value={s.id} /><button className="btn btn-tehlike btn-kucuk">İptal</button></form>
            </td>
          )}
        </tr>
      ))}</tbody>
    </table></div>
  );
}
