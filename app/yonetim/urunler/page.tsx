import Link from "next/link";
import { Acilir, Alan, Bildirim, Baslik, Bos, Kart, Rozet } from "@/components/ui";
import { FotoluForm } from "@/components/gorsel-yukle";
import { eur } from "@/lib/bicim";
import { Kategori, kategoriAgaci } from "@/lib/kategori";
import { profilAl } from "@/lib/oturum";
import { medyaUrl, supabase } from "@/lib/supabase/sunucu";
import { bayiOdemeTuruKaydet, urunEkle } from "./actions";

type Ara = { ok?: string; hata?: string; filtre?: string; q?: string; kategori?: string };

export default async function Urunler({ searchParams }: { searchParams: Promise<Ara> }) {
  const ara = await searchParams;
  const p = (await profilAl())!;
  const db = await supabase();
  const [{ data: urunler }, { data: kat }, { data: stok }] = await Promise.all([
    db.from("urunler").select("id, kod, katalog_kodu, toptan_fiyat_eur, koli_adet, ad_tr, ad_sq, kategori_id, liste_fiyat_eur, aktif, bayi_odeme_turu, ana_gorsel_id, medya:medya!urunler_ana_gorsel_fk(yol)").order("kod"),
    db.from("kategoriler").select("*"),
    db.from("stok_durumu").select("urun_id, depo, konsinye, kritik"),
  ]);
  const agac = kategoriAgaci((kat ?? []) as Kategori[]);
  const katYol = new Map(agac.map((k) => [k.id, k.yol]));
  const stokMap = new Map((stok ?? []).map((s) => [s.urun_id, s]));
  const q = (ara.q ?? "").toLocaleLowerCase("tr");
  const altKategoriler = (id: string): string[] => [id, ...agac.filter((k) => k.ust_id === id).flatMap((k) => altKategoriler(k.id))];
  const katFiltre = ara.kategori ? new Set(altKategoriler(ara.kategori)) : null;
  const liste = (urunler ?? []).filter((u) =>
    (!q || `${u.kod} ${u.katalog_kodu} ${u.ad_tr} ${u.ad_sq}`.toLocaleLowerCase("tr").includes(q)) &&
    (!katFiltre || (u.kategori_id && katFiltre.has(u.kategori_id))) &&
    (ara.filtre !== "gorselsiz" || !u.ana_gorsel_id) &&
    (ara.filtre !== "pasif" || !u.aktif));

  return (
    <>
      <Baslik baslik="Ürünler" alt="Ürün kodu = model no + toptan fiyat (ör. 101-03000 = toptan 30,00 €). Görseli ve perakende fiyatı olmayan ürün satışa açılamaz.">
        <Link className="btn btn-ikincil btn-kucuk" href="/yonetim/liste/perakende">Perakende fiyat listesi</Link>
        <Link className="btn btn-ikincil btn-kucuk" href="/yonetim/liste/toptan">Toptan katalog</Link>
        <Link className={`btn ${ara.filtre === "gorselsiz" ? "" : "btn-ikincil"} btn-kucuk`} href="/yonetim/urunler?filtre=gorselsiz">Görseli eksik</Link>
        <Link className={`btn ${ara.filtre === "pasif" ? "" : "btn-ikincil"} btn-kucuk`} href="/yonetim/urunler?filtre=pasif">Satışta değil</Link>
        <Link className="btn btn-ikincil btn-kucuk" href="/yonetim/urunler">Tümü</Link>
      </Baslik>
      <Bildirim ara={ara} />

      {p.rol === "yonetici" && (
        <Acilir baslik="+ Yeni ürün">
          <FotoluForm eylem={urunEkle} className="grid gap-3 md:grid-cols-3" dugme="Ürünü stoğa gir ve satışa aç">
            <Alan etiket="Model no (boş bırakılırsa otomatik: 101, 102…)"><input name="kod" className="girdi" placeholder="ör. 101" /></Alan>
            <Alan etiket="Ad (Türkçe)" className="md:col-span-2"><input name="ad_tr" className="girdi" required placeholder="ör. Kayış GY6 150" /></Alan>
            <Alan etiket="Ad (Arnavutça)"><input name="ad_sq" className="girdi" placeholder="ör. Rrip GY6 150" /></Alan>
            <Alan etiket="Kategori">
              <select name="kategori_id" className="girdi"><option value="">— seçin —</option>
                {agac.map((k) => <option key={k.id} value={k.id}>{k.yol}</option>)}</select>
            </Alan>
            <Alan etiket="Perakende fiyat (€)"><input name="liste_fiyat_eur" className="girdi" inputMode="decimal" required /></Alan>
            <Alan etiket="Toptan fiyat (€) — ürün koduna eklenir"><input name="toptan_fiyat_eur" className="girdi" inputMode="decimal" /></Alan>
            <Alan etiket="Koli içi adet"><input name="koli_adet" className="girdi" inputMode="numeric" /></Alan>
            <Alan etiket="Stok adedi (gelen)"><input name="adet" className="girdi" inputMode="numeric" required /></Alan>
            <Alan etiket="Birim maliyet (€, gelmiş)"><input name="birim_maliyet_eur" className="girdi" inputMode="decimal" required /></Alan>
            <Alan etiket="Uyarı sınırı (minimum stok — gerçek stok değil)"><input name="min_stok" className="girdi" inputMode="numeric" defaultValue={5} /></Alan>
            <Alan etiket="Açıklama (Türkçe)" className="md:col-span-3"><textarea name="aciklama_tr" className="girdi" rows={2} placeholder="Ölçü, uyumlu motor tipi, malzeme…" /></Alan>
            <Alan etiket="Açıklama (Arnavutça)" className="md:col-span-3"><textarea name="aciklama_sq" className="girdi" rows={2} /></Alan>
            <Alan etiket="Ürün fotoğrafı (zorunlu, beyaz zemin en iyisi)" className="md:col-span-3"><input type="file" name="dosya" accept="image/*" className="girdi" required /></Alan>
          </FotoluForm>
        </Acilir>
      )}

      <Kart>
        <form className="mb-3 flex flex-wrap gap-2">
          <input name="q" defaultValue={ara.q} className="girdi max-w-xs" placeholder="Ara: kod veya ad" />
          <select name="kategori" defaultValue={ara.kategori} className="girdi max-w-xs"><option value="">Tüm kategoriler</option>
            {agac.map((k) => <option key={k.id} value={k.id}>{k.yol}</option>)}</select>
          {ara.filtre && <input type="hidden" name="filtre" value={ara.filtre} />}
          <button className="btn btn-ikincil">Filtrele</button>
        </form>
        {liste.length === 0 ? <Bos>Ürün bulunamadı.</Bos> : (
          <div className="tablo-kap"><table className="tablo">
            <thead><tr><th></th><th>Kod</th><th>Ürün</th><th>Kategori</th><th className="sag">Perakende</th><th className="sag">Toptan</th><th className="sag">Koli</th><th className="sag">Depo</th><th className="sag">Konsinye</th><th>Bayiye satış</th><th>Durum</th></tr></thead>
            <tbody>{liste.map((u) => {
              const s = stokMap.get(u.id);
              const g = (u.medya as unknown as { yol: string } | null)?.yol;
              return (
                <tr key={u.id}>
                  <td className="w-12">{g ? <img src={medyaUrl(g)!} alt="" className="h-10 w-10 rounded bg-white object-contain" /> : <div className="h-10 w-10 rounded bg-[var(--yuzey-2)]" />}</td>
                  <td className="whitespace-nowrap font-mono text-xs">{u.katalog_kodu}</td>
                  <td><Link href={`/yonetim/urunler/${u.id}`} className="font-semibold hover:underline">{u.ad_tr}</Link><div className="alt-metin">{u.ad_sq}</div></td>
                  <td className="alt-metin">{(u.kategori_id && katYol.get(u.kategori_id)) || "—"}</td>
                  <td className="sag">{eur(u.liste_fiyat_eur)}</td><td className="sag">{u.toptan_fiyat_eur === null ? "—" : eur(u.toptan_fiyat_eur)}</td><td className="sag">{u.koli_adet ?? "—"}</td>
                  <td className="sag">{s?.depo ?? 0}{s?.kritik && u.aktif ? " ⚠" : ""}</td>
                  <td className="sag">{s?.konsinye ?? 0}</td>
                  <td>{p.rol === "yonetici" ? (
                    <form action={bayiOdemeTuruKaydet} className="flex gap-1"><input type="hidden" name="id" value={u.id} />
                      <select name="bayi_odeme_turu" className="girdi w-28" defaultValue={u.bayi_odeme_turu}><option value="pesin">Nakit</option><option value="veresiye">Veresiye</option><option value="konsinye">Konsinye</option></select>
                      <button className="btn btn-ikincil btn-kucuk">Kaydet</button></form>
                  ) : <Rozet>{({ pesin: "Nakit", veresiye: "Veresiye", konsinye: "Konsinye" } as Record<string, string>)[u.bayi_odeme_turu]}</Rozet>}</td>
                  <td>{u.aktif ? <Rozet ton="basari">Satışta</Rozet> : !u.ana_gorsel_id ? <Rozet ton="uyari">Görsel yok</Rozet> : <Rozet>Pasif</Rozet>}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </Kart>
    </>
  );
}
