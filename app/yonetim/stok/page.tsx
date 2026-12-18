import Link from "next/link";
import { Acilir, Alan, Bildirim, Baslik, Bos, Istatistik, Kart, Rozet } from "@/components/ui";
import { KalemSatirlari } from "@/components/kalem-satirlari";
import { eur, sayi } from "@/lib/bicim";
import { profilAl } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { konsinyeGonder, konsinyeIade, sayimYap } from "./actions";

export default async function Stok({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string; filtre?: string }> }) {
  const ara = await searchParams;
  const p = (await profilAl())!;
  const db = await supabase();
  const [{ data: stok }, { data: bayiler }, { data: kons }] = await Promise.all([
    db.from("stok_durumu").select("*").order("kod"),
    db.from("musteriler").select("id, kod, ad").eq("tip", "bayi").eq("aktif", true).order("ad"),
    db.from("konsinye_durumu").select("musteri_id, urun_id, adet"),
  ]);
  const liste = (stok ?? []).filter((s) => ara.filtre !== "kritik" || (s.aktif && s.kritik));
  const urunAd = new Map((stok ?? []).map((s) => [s.urun_id, `${s.kod} · ${s.ad_tr}`]));
  const bayiAd = new Map((bayiler ?? []).map((b) => [b.id, b.ad]));
  const toplam = (k: string) => (stok ?? []).reduce((a, s) => a + Number(s[k] ?? 0), 0);
  const urunSecenek = (stok ?? []).map((s) => ({ id: s.urun_id, kod: s.kod, ad_tr: s.ad_tr, depo: s.depo }));
  const yonetici = p.rol === "yonetici";

  return (
    <>
      <Baslik baslik="Stok" alt="Stok, hareketlerin toplamıdır: alım girer, satış ve konsinye düşer. Elle yazılmaz, sayımla düzeltilir.">
        <Link className={`btn ${ara.filtre === "kritik" ? "" : "btn-ikincil"} btn-kucuk`} href="/yonetim/stok?filtre=kritik">Sadece kritik</Link>
        <Link className="btn btn-ikincil btn-kucuk" href="/yonetim/stok">Tümü</Link>
        <Link className="btn btn-kucuk" href="/yonetim/arac">Araç stoğu</Link>
      </Baslik>
      <Bildirim ara={ara} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Istatistik etiket="Depodaki adet" deger={sayi(toplam("depo"))} />
        <Istatistik etiket="Konsinyedeki adet" deger={sayi(toplam("konsinye"))} />
        <Istatistik etiket="Stok değeri (maliyet)" deger={eur(toplam("stok_maliyet_degeri_eur"))} />
        <Istatistik etiket="Stok değeri (liste)" deger={eur(toplam("stok_satis_degeri_eur"))} />
      </div>

      <Kart>
        {liste.length === 0 ? <Bos>Kayıt yok.</Bos> : (
          <div className="tablo-kap"><table className="tablo">
            <thead><tr><th>Kod</th><th>Ürün</th><th className="sag">Depo</th><th className="sag">Konsinye</th><th className="sag">Toplam</th><th className="sag">Min.</th><th className="sag">Ort. maliyet</th><th className="sag">Değer</th><th></th></tr></thead>
            <tbody>{liste.map((s) => (
              <tr key={s.urun_id}>
                <td className="font-mono text-xs">{s.kod}</td>
                <td><Link href={`/yonetim/urunler/${s.urun_id}`} className="hover:underline">{s.ad_tr}</Link></td>
                <td className="sag font-semibold">{s.depo}</td><td className="sag">{s.konsinye}</td><td className="sag">{s.toplam}</td><td className="sag">{s.min_stok}</td>
                <td className="sag">{eur(s.ortalama_maliyet_eur)}</td><td className="sag">{eur(s.stok_maliyet_degeri_eur)}</td>
                <td>{s.aktif && s.kritik && <Rozet ton="hata">kritik</Rozet>} {s.gorsel_eksik && <Rozet ton="uyari">görsel yok</Rozet>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Kart>

      <Kart baslik="Bayilerdeki konsinye mallar">
        {(kons ?? []).length === 0 ? <Bos>Konsinyede mal yok.</Bos> : (
          <table className="tablo"><thead><tr><th>Bayi</th><th>Ürün</th><th className="sag">Adet</th></tr></thead>
            <tbody>{(kons ?? []).map((k) => <tr key={`${k.musteri_id}-${k.urun_id}`}><td>{bayiAd.get(k.musteri_id) ?? "—"}</td><td>{urunAd.get(k.urun_id)}</td><td className="sag">{k.adet}</td></tr>)}</tbody>
          </table>
        )}
      </Kart>

      {yonetici && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Acilir baslik="Bayiye konsinye gönder">
            <form action={konsinyeGonder} className="flex flex-col gap-3">
              <Alan etiket="Bayi"><select name="musteri_id" className="girdi" required><option value="">— seçin —</option>{(bayiler ?? []).map((b) => <option key={b.id} value={b.id}>{b.ad}</option>)}</select></Alan>
              <KalemSatirlari urunler={urunSecenek} fiyat={false} />
              <Alan etiket="Not"><input name="aciklama" className="girdi" /></Alan>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="limit_onay" /> Limit aşılırsa yine de gönder (yönetici onayı)</label>
              <button className="btn">Gönder</button>
            </form>
          </Acilir>
          <Acilir baslik="Konsinye iade al">
            <form action={konsinyeIade} className="flex flex-col gap-3">
              <Alan etiket="Bayi"><select name="musteri_id" className="girdi" required><option value="">— seçin —</option>{(bayiler ?? []).map((b) => <option key={b.id} value={b.id}>{b.ad}</option>)}</select></Alan>
              <KalemSatirlari urunler={urunSecenek} fiyat={false} />
              <Alan etiket="Not"><input name="aciklama" className="girdi" /></Alan>
              <button className="btn btn-ikincil">İadeyi depoya al</button>
            </form>
          </Acilir>
          <Acilir baslik="Sayım düzeltmesi">
            <form action={sayimYap} className="grid grid-cols-2 gap-3">
              <Alan etiket="Ürün" className="col-span-2"><select name="urun_id" className="girdi" required><option value="">— seçin —</option>{urunSecenek.map((u) => <option key={u.id} value={u.id}>{u.kod} · {u.ad_tr} (sistemde {u.depo})</option>)}</select></Alan>
              <Alan etiket="Depoda sayılan adet"><input name="sayilan" className="girdi" inputMode="numeric" required /></Alan>
              <Alan etiket="Açıklama (zorunlu)"><input name="aciklama" className="girdi" required placeholder="ör. Aralık sayımı" /></Alan>
              <div className="col-span-2"><button className="btn btn-ikincil">Farkı işle</button></div>
            </form>
          </Acilir>
        </div>
      )}
    </>
  );
}
