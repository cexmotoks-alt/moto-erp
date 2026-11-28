import { Alan, Bildirim, Baslik, Bos, Kart, Rozet } from "@/components/ui";
import { yuzde } from "@/lib/bicim";
import { profilAl } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { Kategori, kategoriAgaci } from "@/lib/kategori";
import { kategoriKaydet, modelKaydet } from "./actions";

export default async function Kategoriler({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string }> }) {
  const ara = await searchParams;
  const p = (await profilAl())!;
  const db = await supabase();
  const [{ data: kat }, { data: modeller }] = await Promise.all([
    db.from("kategoriler").select("*"),
    db.from("motor_modelleri").select("*").order("marka").order("model"),
  ]);
  const agac = kategoriAgaci((kat ?? []) as Kategori[]);
  const yonetici = p.rol === "yonetici";
  return (
    <>
      <Baslik baslik="Kategoriler ve motor modelleri" alt="Kategori ağacı (ör. Yedek Parça › Motor › Kayış) ve ürün uyumluluğu için motor modelleri" />
      <Bildirim ara={ara} />
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Kart baslik="Kategori ağacı">
          {agac.length === 0 ? <Bos>Henüz kategori yok.</Bos> : (
            <div className="tablo-kap"><table className="tablo">
              <thead><tr><th>Kategori</th><th>Arnavutça</th><th className="sag">Gümrük TR / diğer</th><th className="sag">KDV</th><th>Belge</th></tr></thead>
              <tbody>{agac.map((k) => (
                <tr key={k.id}>
                  <td style={{ paddingLeft: 10 + k.derinlik * 18 }}>{k.derinlik > 0 && "└ "}{k.ad_tr}</td>
                  <td>{k.ad_sq}</td>
                  <td className="sag">{k.gumruk_tr === null ? "üstten" : yuzde(k.gumruk_tr)} / {k.gumruk_diger === null ? "üstten" : yuzde(k.gumruk_diger)}</td>
                  <td className="sag">{k.kdv_orani === null ? "üstten" : yuzde(k.kdv_orani)}</td>
                  <td>{k.belge_gerekli && <Rozet ton="uyari">CE/ECE</Rozet>}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </Kart>
        {yonetici && (
          <Kart baslik="Yeni kategori">
            <form action={kategoriKaydet} className="flex flex-col gap-3">
              <Alan etiket="Ad (Türkçe)"><input name="ad_tr" className="girdi" required /></Alan>
              <Alan etiket="Ad (Arnavutça)"><input name="ad_sq" className="girdi" /></Alan>
              <Alan etiket="Üst kategori">
                <select name="ust_id" className="girdi"><option value="">— Ana kategori —</option>
                  {agac.map((k) => <option key={k.id} value={k.id}>{k.yol}</option>)}</select>
              </Alan>
              <div className="grid grid-cols-3 gap-2">
                <Alan etiket="Gümrük TR %"><input name="gumruk_tr" className="girdi" inputMode="decimal" placeholder="üstten" /></Alan>
                <Alan etiket="Gümrük diğer %"><input name="gumruk_diger" className="girdi" inputMode="decimal" placeholder="üstten" /></Alan>
                <Alan etiket="KDV %"><input name="kdv_orani" className="girdi" inputMode="decimal" placeholder="üstten" /></Alan>
              </div>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="belge_gerekli" /> Uygunluk belgesi gerekir (CE/ECE/tip onayı)</label>
              <input type="hidden" name="sira" value="0" />
              <button className="btn">Kategori ekle</button>
            </form>
          </Kart>
        )}
      </div>
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Kart baslik={`Motor modelleri (${modeller?.length ?? 0})`}>
          {(modeller ?? []).length === 0 ? <Bos>Henüz model yok.</Bos> : (
            <div className="tablo-kap"><table className="tablo">
              <thead><tr><th>Marka</th><th>Model</th><th>Motor tipi</th></tr></thead>
              <tbody>{(modeller ?? []).map((m) => <tr key={m.id}><td>{m.marka}</td><td>{m.model}</td><td>{m.motor_tipi}</td></tr>)}</tbody>
            </table></div>
          )}
        </Kart>
        {yonetici && (
          <Kart baslik="Yeni motor modeli">
            <form action={modelKaydet} className="flex flex-col gap-3">
              <Alan etiket="Marka"><input name="marka" className="girdi" required /></Alan>
              <Alan etiket="Model"><input name="model" className="girdi" required /></Alan>
              <Alan etiket="Motor tipi"><input name="motor_tipi" className="girdi" placeholder="ör. GY6 150 (152QMI)" /></Alan>
              <button className="btn">Model ekle</button>
            </form>
          </Kart>
        )}
      </div>
    </>
  );
}
