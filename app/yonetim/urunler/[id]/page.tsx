import { notFound } from "next/navigation";
import { Alan, Baglanti, Bildirim, Baslik, Bos, Istatistik, Kart, Rozet } from "@/components/ui";
import { eur, tarih, yuzde } from "@/lib/bicim";
import { Kategori, kategoriAgaci } from "@/lib/kategori";
import { GorselYukle } from "@/components/gorsel-yukle";
import { profilAl } from "@/lib/oturum";
import { medyaUrl, supabase } from "@/lib/supabase/sunucu";
import { acilisStoguGir, aktiflikDegistir, anaGorselYap, gorselYukle, urunGuncelle, uyumKaydet } from "../actions";

export default async function UrunDetay({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; hata?: string }> }) {
  const [{ id }, ara] = await Promise.all([params, searchParams]);
  const p = (await profilAl())!;
  const yonetici = p.rol === "yonetici";
  const db = await supabase();
  const [{ data: u }, { data: kat }, { data: medya }, { data: modeller }, { data: uyum }, { data: stok }, { data: partiler }, { data: hareket }] = await Promise.all([
    db.from("urunler").select("*").eq("id", id).maybeSingle(),
    db.from("kategoriler").select("*"),
    db.from("medya").select("*").eq("urun_id", id).order("olusturma", { ascending: false }),
    db.from("motor_modelleri").select("*").order("marka").order("model"),
    db.from("urun_uyumlari").select("model_id").eq("urun_id", id),
    db.from("stok_durumu").select("*").eq("urun_id", id).maybeSingle(),
    db.from("partiler").select("kod, tarih, adet, birim_maliyet_eur, aciklama").eq("urun_id", id).order("tarih", { ascending: false }).limit(10),
    db.from("stok_hareketleri").select("id, tarih, tur, depo_degisim, konsinye_degisim, aciklama").eq("urun_id", id).order("tarih", { ascending: false }).limit(15),
  ]);
  if (!u) notFound();
  const agac = kategoriAgaci((kat ?? []) as Kategori[]);
  const secili = new Set((uyum ?? []).map((x) => x.model_id));
  const marj = u.liste_fiyat_eur && stok?.ortalama_maliyet_eur ? (u.liste_fiyat_eur - Number(stok.ortalama_maliyet_eur)) / u.liste_fiyat_eur : null;

  return (
    <>
      <Baslik baslik={`${u.katalog_kodu} · ${u.ad_tr}`} alt={u.ad_sq}>
        <Baglanti href="/yonetim/urunler">← Ürünler</Baglanti>
      </Baslik>
      <Bildirim ara={ara} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Istatistik etiket="Depo" deger={stok?.depo ?? 0} alt={`min. ${u.min_stok}`} ton={stok?.kritik ? "hata" : undefined} />
        <Istatistik etiket="Konsinyede" deger={stok?.konsinye ?? 0} />
        <Istatistik etiket="Ort. maliyet" deger={eur(stok?.ortalama_maliyet_eur)} />
        <Istatistik etiket="Liste fiyatı / marj" deger={eur(u.liste_fiyat_eur)} alt={marj === null ? "" : `marj ${yuzde(marj)}`} />
      </div>

      <Kart baslik="Satış durumu" sag={u.aktif ? <Rozet ton="basari">Satışta</Rozet> : <Rozet ton="uyari">Satışta değil</Rozet>}>
        {!u.ana_gorsel_id && <p className="mb-3 text-sm" style={{ color: "var(--uyari)" }}>Bu ürünün görseli yok. Ürün görseli yüklenmeden satışa açılamaz, bayi panelinde ve ilanlarda görünmez.</p>}
        {u.liste_fiyat_eur === null && <p className="mb-3 text-sm" style={{ color: "var(--uyari)" }}>Liste fiyatı girilmemiş.</p>}
        {yonetici && (
          <form action={aktiflikDegistir}>
            <input type="hidden" name="id" value={u.id} />
            <input type="hidden" name="aktif" value={String(!u.aktif)} />
            <button className={u.aktif ? "btn btn-ikincil" : "btn"}>{u.aktif ? "Satıştan kaldır" : "Satışa aç"}</button>
          </form>
        )}
      </Kart>

      <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
        <Kart baslik="Ürün bilgileri">
          <form action={urunGuncelle} className="grid gap-3 md:grid-cols-2">
            <fieldset disabled={!yonetici} className="contents">
              <input type="hidden" name="id" value={u.id} />
              <Alan etiket={`Model no (ürün kodu: ${u.katalog_kodu})`}><input name="kod" className="girdi" defaultValue={u.kod} /></Alan>
              <Alan etiket="Kategori">
                <select name="kategori_id" className="girdi" defaultValue={u.kategori_id ?? ""}><option value="">— seçin —</option>
                  {agac.map((k) => <option key={k.id} value={k.id}>{k.yol}</option>)}</select>
              </Alan>
              <Alan etiket="Ad (Türkçe)"><input name="ad_tr" className="girdi" defaultValue={u.ad_tr} required /></Alan>
              <Alan etiket="Ad (Arnavutça)"><input name="ad_sq" className="girdi" defaultValue={u.ad_sq} /></Alan>
              <Alan etiket="Perakende fiyat (€)"><input name="liste_fiyat_eur" className="girdi" inputMode="decimal" defaultValue={u.liste_fiyat_eur ?? ""} /></Alan>
              <Alan etiket="Toptan fiyat (€) — ürün koduna eklenir"><input name="toptan_fiyat_eur" className="girdi" inputMode="decimal" defaultValue={u.toptan_fiyat_eur ?? ""} /></Alan>
              <Alan etiket="Kutudaki barkod (varsa; yoksa boş bırakın)"><input name="barkod" className="girdi font-mono" inputMode="numeric" defaultValue={u.barkod ?? ""} placeholder="okuyucuyla okutun" /></Alan>
              <Alan etiket="Koli içi adet"><input name="koli_adet" className="girdi" inputMode="numeric" defaultValue={u.koli_adet ?? ""} /></Alan>
              <Alan etiket="Bayiye satış şekli"><select name="bayi_odeme_turu" className="girdi" defaultValue={u.bayi_odeme_turu}><option value="pesin">Nakit</option><option value="veresiye">Veresiye</option><option value="konsinye">Konsinye</option></select></Alan>
              <Alan etiket="Uyarı sınırı (minimum stok — gerçek stok değil)"><input name="min_stok" className="girdi" inputMode="numeric" defaultValue={u.min_stok} /></Alan>
              <Alan etiket="Açıklama (Türkçe)" className="md:col-span-2"><textarea name="aciklama_tr" className="girdi" rows={3} defaultValue={u.aciklama_tr} /></Alan>
              <Alan etiket="Açıklama (Arnavutça)" className="md:col-span-2"><textarea name="aciklama_sq" className="girdi" rows={3} defaultValue={u.aciklama_sq} /></Alan>
              <input type="hidden" name="birim" value={u.birim} />
              {yonetici && <div className="md:col-span-2"><button className="btn">Kaydet</button></div>}
            </fieldset>
          </form>
        </Kart>

        <Kart baslik="Görseller">
          {yonetici && (
            <GorselYukle urunId={u.id} eylem={gorselYukle} />
          )}
          {(medya ?? []).length === 0 ? <Bos>Görsel yok.</Bos> : (
            <div className="grid grid-cols-3 gap-2">
              {(medya ?? []).map((m) => (
                <div key={m.id} className="flex flex-col gap-1">
                  <a href={medyaUrl(m.yol)!} target="_blank" rel="noreferrer">
                    <img src={medyaUrl(m.yol)!} alt="" className="aspect-square w-full rounded-lg border border-[var(--cizgi)] object-cover" style={u.ana_gorsel_id === m.id ? { outline: "2px solid var(--vurgu)" } : undefined} />
                  </a>
                  <div className="flex flex-wrap items-center gap-1"><Rozet>{m.tur}{m.kanal ? ` · ${m.kanal}` : ""}</Rozet>
                    {yonetici && u.ana_gorsel_id !== m.id && (
                      <form action={anaGorselYap}><input type="hidden" name="id" value={u.id} /><input type="hidden" name="medya_id" value={m.id} />
                        <button className="text-xs underline">ana yap</button></form>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Kart>
      </div>

      <Kart baslik="Uyumlu motor modelleri">
        {(modeller ?? []).length === 0 ? <Bos>Önce <Baglanti href="/yonetim/kategoriler">motor modeli</Baglanti> ekleyin.</Bos> : (
          <form action={uyumKaydet} className="flex flex-col gap-3">
            <input type="hidden" name="id" value={u.id} />
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
              {(modeller ?? []).map((m) => (
                <label key={m.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="model_id" value={m.id} defaultChecked={secili.has(m.id)} disabled={!yonetici} />
                  {m.marka} {m.model} <span className="alt-metin">{m.motor_tipi}</span>
                </label>
              ))}
            </div>
            {yonetici && <div><button className="btn btn-ikincil">Uyumluluğu kaydet</button></div>}
          </form>
        )}
      </Kart>

      <div className="grid gap-4 lg:grid-cols-2">
        <Kart baslik="Partiler (alımlar)">
          {(partiler ?? []).length === 0 ? <Bos>Henüz alım yok.</Bos> : (
            <table className="tablo"><thead><tr><th>Parti</th><th>Tarih</th><th className="sag">Adet</th><th className="sag">Birim maliyet</th></tr></thead>
              <tbody>{(partiler ?? []).map((x) => <tr key={x.kod}><td>{x.kod}<div className="alt-metin">{x.aciklama}</div></td><td>{tarih(x.tarih)}</td><td className="sag">{x.adet}</td><td className="sag">{eur(x.birim_maliyet_eur)}</td></tr>)}</tbody>
            </table>
          )}
          {yonetici && (
            <details className="mt-4">
              <summary className="text-sm font-semibold underline">Açılış stoğu / siparişsiz giriş</summary>
              <form action={acilisStoguGir} className="mt-3 grid grid-cols-2 gap-2">
                <input type="hidden" name="id" value={u.id} />
                <Alan etiket="Adet"><input name="adet" className="girdi" inputMode="numeric" required /></Alan>
                <Alan etiket="Birim maliyet (€, nakliye dahil)"><input name="birim_maliyet_eur" className="girdi" inputMode="decimal" required /></Alan>
                <Alan etiket="Açıklama" className="col-span-2"><input name="aciklama" className="girdi" defaultValue="Açılış stoğu" /></Alan>
                <div className="col-span-2"><button className="btn btn-ikincil">Stok gir</button></div>
              </form>
            </details>
          )}
        </Kart>
        <Kart baslik="Son stok hareketleri">
          {(hareket ?? []).length === 0 ? <Bos>Hareket yok.</Bos> : (
            <table className="tablo"><thead><tr><th>Tarih</th><th>Tür</th><th className="sag">Depo</th><th className="sag">Kons.</th></tr></thead>
              <tbody>{(hareket ?? []).map((h) => (
                <tr key={h.id}><td>{tarih(h.tarih)}<div className="alt-metin">{h.aciklama}</div></td><td>{h.tur.replace("_", " ")}</td>
                  <td className="sag">{h.depo_degisim > 0 ? `+${h.depo_degisim}` : h.depo_degisim || ""}</td>
                  <td className="sag">{h.konsinye_degisim > 0 ? `+${h.konsinye_degisim}` : h.konsinye_degisim || ""}</td></tr>
              ))}</tbody>
            </table>
          )}
        </Kart>
      </div>
    </>
  );
}
