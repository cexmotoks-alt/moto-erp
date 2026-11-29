import { Bildirim, Baslik, Bos, Kart, Rozet } from "@/components/ui";
import { eur, tarih } from "@/lib/bicim";
import { rolSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { siparisKarar } from "./actions";

type Kalem = { id: string; tur: string | null; adet: number; birim_fiyat_eur: number; urun: { kod: string; ad_tr: string } };
type Siparis = { id: string; kod: string; tarih: string; tur: string; durum: string; notlar: string; yonetici_notu: string; musteri: { ad: string }; kalemler: Kalem[] };

export default async function SiparisOnay({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string }> }) {
  await rolSart("yonetici");
  const ara = await searchParams;
  const db = await supabase();
  const [bekleyen, gecmis, kuyruk] = await Promise.all([
    db.from("bayi_siparisleri").select("id, kod, tarih, tur, durum, notlar, yonetici_notu, musteri:musteriler(ad), kalemler:bayi_siparis_kalemleri(id, tur, adet, birim_fiyat_eur, urun:urunler(kod, ad_tr))").eq("durum", "beklemede").order("tarih"),
    db.from("bayi_siparisleri").select("id, kod, tarih, tur, durum, notlar, yonetici_notu, musteri:musteriler(ad), kalemler:bayi_siparis_kalemleri(id, tur, adet, birim_fiyat_eur, urun:urunler(kod, ad_tr))").neq("durum", "beklemede").order("tarih", { ascending: false }).limit(20),
    db.from("onay_kuyrugu").select("id, kaynak_id, denetci_sonucu").eq("kaynak_tablo", "bayi_siparisleri").eq("durum", "beklemede"),
  ]);
  const hatalar = [bekleyen.error, gecmis.error, kuyruk.error].filter(Boolean).map((e) => e!.message);
  const kuyrukId = new Map((kuyruk.data ?? []).map((q) => [q.kaynak_id as string, q.id as string]));
  const liste = (bekleyen.data ?? []) as unknown as Siparis[];
  const eskiler = (gecmis.data ?? []) as unknown as Siparis[];
  const toplam = (s: Siparis) => s.kalemler.reduce((t, k) => t + k.adet * Number(k.birim_fiyat_eur), 0);

  return (
    <>
      <Baslik baslik="Sipariş onay" alt="Bayilerin verdiği siparişler. Nakit, veresiye veya konsinyeyi her mal için siz seçersiniz. Onaylayınca stok ve bayi hesabı güncellenir, reddedince hiçbir şey değişmez." />
      <Bildirim ara={ara} />
      {hatalar.length > 0 && <div role="alert" className="bildirim bildirim-hata">Siparişler yüklenemedi: {hatalar.join(" | ")}</div>}
      <Kart baslik={`Bekleyen siparişler (${liste.length})`}>
        {liste.length === 0 ? <Bos>Onay bekleyen sipariş yok.</Bos> : (
          <ul className="flex flex-col divide-y divide-[var(--cizgi)]">
            {liste.map((s) => {
              const qid = kuyrukId.get(s.id);
              return (
                <li key={s.id} className="flex flex-col gap-2 py-3 md:flex-row md:items-start md:justify-between">
                  <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2"><Rozet>{s.kod}</Rozet><span className="font-semibold">{s.musteri?.ad}</span></div>
                    {!qid && <ul className="text-sm">{s.kalemler.map((k) => <li key={k.id}>{k.adet} × {k.urun.ad_tr} · {eur(k.birim_fiyat_eur)}</li>)}</ul>}
                    <p className="text-sm font-semibold">Toplam: {eur(toplam(s))}</p>
                    {s.notlar && <p className="text-sm">Not: {s.notlar}</p>}
                    <p className="alt-metin">{tarih(s.tarih)}</p>
                  </div>
                  {qid ? (
                    <form action={siparisKarar} className="flex flex-col gap-2">
                      <input type="hidden" name="id" value={qid} />
                      <input type="hidden" name="siparis" value={s.id} />
                      <p className="alt-metin">Her mal için ödeme türünü siz seçin:</p>
                      {s.kalemler.map((k) => (
                        <label key={k.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                          <span>{k.adet} × {k.urun.ad_tr} · {eur(k.birim_fiyat_eur)}</span>
                          <select name={`tur_${k.id}`} className="girdi w-40" required defaultValue={k.tur ?? ""}>
                            <option value="" disabled>Seçin…</option><option value="pesin">Nakit</option><option value="veresiye">Veresiye</option><option value="konsinye">Konsinye</option>
                          </select>
                        </label>
                      ))}
                      <div className="flex flex-wrap items-center gap-2">
                      <input name="not" className="girdi w-40" placeholder="Not (ops.)" />
                      <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="limit_onay" /> limit aşımına izin</label>
                      <button name="karar" value="onay" className="btn btn-kucuk">Onayla</button>
                      <button name="karar" value="red" formNoValidate className="btn btn-tehlike btn-kucuk">Reddet</button>
                      </div>
                    </form>
                  ) : <Rozet ton="hata">onay kaydı yok</Rozet>}
                </li>
              );
            })}
          </ul>
        )}
      </Kart>
      <Kart baslik="Son siparişler">
        {eskiler.length === 0 ? <Bos>Henüz karar verilmiş sipariş yok.</Bos> : (
          <table className="tablo"><tbody>{eskiler.map((s) => (
            <tr key={s.id}><td><Rozet>{s.durum}</Rozet></td><td>{s.kod} · {s.musteri?.ad}<div className="alt-metin">{s.kalemler.map((k) => `${k.adet} × ${k.urun.ad_tr}`).join(", ")}</div></td><td className="sag">{eur(toplam(s))}</td><td className="alt-metin">{tarih(s.tarih)}</td></tr>
          ))}</tbody></table>
        )}
      </Kart>
    </>
  );
}
