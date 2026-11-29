import Link from "next/link";
import { Acilir, Alan, Bildirim, Baslik, Bos, Kart, ParaSec, Rozet } from "@/components/ui";
import { eur, yuzde } from "@/lib/bicim";
import { profilAl } from "@/lib/oturum";
import { servisIstemcisi, supabase } from "@/lib/supabase/sunucu";
import { bayiGirisiAc, bayiKuraliKaydet, musteriKaydet, tahsilatGir } from "./actions";

const TUR: Record<string, string> = { pesin: "Nakit", veresiye: "Veresiye", konsinye: "Konsinye" };

export default async function Musteriler({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string }> }) {
  const ara = await searchParams;
  const p = (await profilAl())!;
  const db = await supabase();
  const [{ data: musteriler }, { data: bakiye }, { data: kurallar }, { data: urunler }] = await Promise.all([
    db.from("musteriler").select("*").order("tip").order("ad"),
    db.from("musteri_bakiyeleri").select("*"),
    db.from("bayi_urun_kurallari").select("musteri_id, urun_id, tur, musteri:musteriler(ad), urun:urunler(kod, ad_tr, bayi_odeme_turu)"),
    db.from("urunler").select("id, kod, ad_tr, bayi_odeme_turu").eq("aktif", true).order("kod"),
  ]);
  const b = new Map((bakiye ?? []).map((x) => [x.musteri_id, x]));
  const yonetici = p.rol === "yonetici";
  // Bayi paneli girişleri (e-postalar sadece yöneticiye)
  const giris = new Map<string, string>();
  let girisUyari = "";
  if (yonetici) {
    const { data: prof } = await db.from("profiller").select("id, musteri_id").eq("rol", "bayi");
    const email = new Map<string, string>();
    try {
      const { data: kul, error } = await servisIstemcisi().auth.admin.listUsers({ perPage: 200 });
      if (error) throw error;
      for (const u of kul?.users ?? []) email.set(u.id, u.email ?? "");
    } catch (e) {
      // Sayfa yine açılsın; sadece e-postalar gösterilemez
      girisUyari = `Panel girişleri okunamadı: ${(e as Error).message}. Vercel'deki SUPABASE_SERVICE_ROLE_KEY ayarını kontrol edin.`;
    }
    for (const x of prof ?? []) if (x.musteri_id) giris.set(x.musteri_id, [giris.get(x.musteri_id), email.get(x.id) || "var"].filter(Boolean).join(", "));
  }
  const girissizBayiler = (musteriler ?? []).filter((m) => m.tip === "bayi" && !giris.has(m.id));
  return (
    <>
      <Baslik baslik="Bayiler ve müşteriler" alt="Risk = kalan borç + bayideki konsinye malın bayi fiyatıyla değeri. Limit aşımı yönetici onayı ister." />
      <Bildirim ara={ara} />
      {girisUyari && <div role="alert" className="bildirim bildirim-hata">{girisUyari}</div>}
      <Kart>
        {(musteriler ?? []).length === 0 ? <Bos>Henüz müşteri yok.</Bos> : (
          <div className="tablo-kap"><table className="tablo">
            <thead><tr><th>Kod</th><th>Ad</th><th>Tip</th><th>Rota</th><th className="sag">İndirim</th><th className="sag">Kalan borç</th><th className="sag">Konsinye</th><th className="sag">Risk / limit</th>{yonetici && <th>Panel girişi</th>}</tr></thead>
            <tbody>{(musteriler ?? []).map((m) => {
              const x = b.get(m.id);
              const kul = Number(x?.limit_kullanimi ?? 0);
              return (
                <tr key={m.id}>
                  <td className="font-mono text-xs">{m.kod}</td>
                  <td className="font-semibold">{yonetici && m.tip === "bayi" ? <Link href={`/yonetim/musteriler/${m.id}`} className="hover:underline">{m.ad}</Link> : m.ad}<div className="alt-metin">{m.sehir} {m.telefon}</div></td>
                  <td>{m.tip === "bayi" ? <Rozet ton="basari">Bayi</Rozet> : <Rozet>Perakende</Rozet>}</td>
                  <td className="text-sm">{m.tip === "bayi" && m.rota_gunu ? ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"][m.rota_gunu - 1] : "—"}</td>
                  <td className="sag">{yuzde(m.indirim_orani)}</td>
                  <td className="sag">{eur(x?.kalan_borc_eur)}</td>
                  <td className="sag">{x?.konsinye_adet ?? 0} ad · {eur(x?.konsinye_deger_eur)}</td>
                  <td className="sag">{eur(x?.risk_eur)} / {eur(m.konsinye_limit_eur)} {kul >= 0.9 && <Rozet ton="hata">{yuzde(kul)}</Rozet>}</td>
                  {yonetici && <td className="text-sm">{m.tip !== "bayi" ? "" : giris.get(m.id) ?? <Rozet ton="uyari">Yok</Rozet>}</td>}
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </Kart>
      {yonetici && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Acilir baslik="+ Yeni bayi / müşteri">
            <form action={musteriKaydet} className="grid grid-cols-2 gap-2">
              <Alan etiket="Ad / firma" className="col-span-2"><input name="ad" className="girdi" required /></Alan>
              <Alan etiket="Tip"><select name="tip" className="girdi"><option value="bayi">Bayi</option><option value="perakende">Perakende</option></select></Alan>
              <Alan etiket="Telefon"><input name="telefon" className="girdi" /></Alan>
              <Alan etiket="Şehir"><input name="sehir" className="girdi" /></Alan>
              <Alan etiket="Ülke"><input name="ulke" className="girdi" defaultValue="XK" /></Alan>
              <Alan etiket="Bayi indirimi (%)"><input name="indirim" className="girdi" inputMode="decimal" defaultValue="0" /></Alan>
              <Alan etiket="Konsinye/veresiye limiti (€)"><input name="limit" className="girdi" inputMode="decimal" defaultValue="1000" /></Alan>
              <Alan etiket="Vade (gün)"><input name="vade_gun" className="girdi" inputMode="numeric" defaultValue="0" /></Alan>
              <Alan etiket="Not" className="col-span-2"><input name="notlar" className="girdi" /></Alan>
              <p className="alt-metin col-span-2 mt-2">Bayi paneli girişi (isteğe bağlı — bayi kendi panelinden sipariş verir, bakiyesini görür):</p>
              <Alan etiket="Bayinin e-postası"><input name="email" type="email" className="girdi" autoComplete="off" /></Alan>
              <Alan etiket="Geçici şifre (en az 10 karakter)"><input name="sifre" className="girdi" minLength={10} autoComplete="new-password" /></Alan>
              <Alan etiket="Panel dili"><select name="dil" className="girdi"><option value="sq">Arnavutça</option><option value="tr">Türkçe</option></select></Alan>
              <div className="col-span-2"><button className="btn">Kaydet</button></div>
            </form>
          </Acilir>
          {girissizBayiler.length > 0 && (
            <Acilir baslik={`Bayiye panel girişi aç (${girissizBayiler.length} bayide yok)`}>
              <form action={bayiGirisiAc} className="grid grid-cols-2 gap-2">
                <Alan etiket="Bayi" className="col-span-2"><select name="musteri_id" className="girdi" required><option value="">— seçin —</option>{girissizBayiler.map((m) => <option key={m.id} value={m.id}>{m.ad}</option>)}</select></Alan>
                <Alan etiket="Kişinin adı"><input name="ad_kisi" className="girdi" /></Alan>
                <Alan etiket="E-posta"><input name="email" type="email" className="girdi" required autoComplete="off" /></Alan>
                <Alan etiket="Geçici şifre (en az 10 karakter)"><input name="sifre" className="girdi" required minLength={10} autoComplete="new-password" /></Alan>
                <Alan etiket="Panel dili"><select name="dil" className="girdi"><option value="sq">Arnavutça</option><option value="tr">Türkçe</option></select></Alan>
                <div className="col-span-2"><button className="btn">Girişi aç</button></div>
              </form>
            </Acilir>
          )}
          <Acilir baslik="Bayiye özel satış şekli (hangi bayiye hangi mal nakit / veresiye / konsinye)">
            <form action={bayiKuraliKaydet} className="grid grid-cols-2 gap-2">
              <Alan etiket="Bayi" className="col-span-2"><select name="musteri_id" className="girdi" required><option value="">— seçin —</option>{(musteriler ?? []).filter((m) => m.tip === "bayi").map((m) => <option key={m.id} value={m.id}>{m.ad}</option>)}</select></Alan>
              <Alan etiket="Ürün" className="col-span-2"><select name="urun_id" className="girdi" required><option value="">— seçin —</option>{(urunler ?? []).map((u) => <option key={u.id} value={u.id}>{u.kod} · {u.ad_tr} (genel: {TUR[u.bayi_odeme_turu]})</option>)}</select></Alan>
              <Alan etiket="Bu bayiye satış şekli" className="col-span-2"><select name="tur" className="girdi"><option value="pesin">Nakit</option><option value="veresiye">Veresiye</option><option value="konsinye">Konsinye</option><option value="">Özel kuralı kaldır (ürünün genel ayarı)</option></select></Alan>
              <div className="col-span-2"><button className="btn">Kaydet</button></div>
            </form>
            {(kurallar ?? []).length > 0 && (
              <table className="tablo mt-3"><thead><tr><th>Bayi</th><th>Ürün</th><th>Bu bayiye</th><th>Genel</th></tr></thead>
                <tbody>{(kurallar ?? []).map((k) => {
                  const u = k.urun as unknown as { kod: string; ad_tr: string; bayi_odeme_turu: string };
                  return <tr key={`${k.musteri_id}${k.urun_id}`}><td>{(k.musteri as unknown as { ad: string }).ad}</td><td>{u.kod} · {u.ad_tr}</td><td><Rozet ton="uyari">{TUR[k.tur]}</Rozet></td><td className="alt-metin">{TUR[u.bayi_odeme_turu]}</td></tr>;
                })}</tbody></table>
            )}
          </Acilir>
          <Acilir baslik="+ Tahsilat gir">
            <form action={tahsilatGir} className="grid grid-cols-2 gap-2">
              <Alan etiket="Müşteri / bayi" className="col-span-2"><select name="musteri_id" className="girdi" required><option value="">— seçin —</option>{(musteriler ?? []).map((m) => <option key={m.id} value={m.id}>{m.ad} (borç {eur(b.get(m.id)?.kalan_borc_eur)})</option>)}</select></Alan>
              <Alan etiket="Tutar"><input name="tutar" className="girdi" inputMode="decimal" required /></Alan>
              <Alan etiket="Para"><ParaSec /></Alan>
              <Alan etiket="Açıklama" className="col-span-2"><input name="aciklama" className="girdi" /></Alan>
              <div className="col-span-2"><button className="btn">Tahsilatı kaydet</button></div>
            </form>
          </Acilir>
        </div>
      )}
    </>
  );
}
