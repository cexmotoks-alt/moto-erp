import { Acilir, Alan, Bildirim, Baslik, Kart, Rozet } from "@/components/ui";
import { rolSart } from "@/lib/oturum";
import { servisIstemcisi, supabase } from "@/lib/supabase/sunucu";
import { kullaniciOlustur, rolDegistir } from "./actions";

const ROL: Record<string, string> = { yonetici: "Yönetici", ortak: "Ortak (salt okunur)", bayi: "Bayi" };

export default async function Kullanicilar({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string }> }) {
  await rolSart("yonetici");
  const ara = await searchParams;
  const db = await supabase();
  const [{ data: profiller }, { data: bayiler }, { data: liste }] = await Promise.all([
    db.from("profiller").select("*").order("olusturma"),
    db.from("musteriler").select("id, ad").eq("tip", "bayi").order("ad"),
    servisIstemcisi().auth.admin.listUsers({ perPage: 200 }),
  ]);
  const email = new Map((liste?.users ?? []).map((u) => [u.id, u.email]));
  const bayiSec = (v?: string | null) => (
    <select name="musteri_id" className="girdi" defaultValue={v ?? ""}><option value="">— bayi kaydı —</option>{(bayiler ?? []).map((b) => <option key={b.id} value={b.id}>{b.ad}</option>)}</select>
  );
  return (
    <>
      <Baslik baslik="Kullanıcılar ve yetkiler" alt="Yönetici her şeyi yapar · Ortak her şeyi görür, hiçbir şey değiştiremez, tedarikçileri göremez · Bayi sadece kendi panelini görür." />
      <Bildirim ara={ara} />
      <Kart>
        <div className="tablo-kap"><table className="tablo">
          <thead><tr><th>Kullanıcı</th><th>Rol</th><th>Yetki değiştir</th></tr></thead>
          <tbody>{(profiller ?? []).map((p) => (
            <tr key={p.id}>
              <td className="font-semibold">{p.ad || "—"}<div className="alt-metin">{email.get(p.id)}</div></td>
              <td>{p.rol ? <Rozet ton={p.rol === "yonetici" ? "basari" : undefined}>{ROL[p.rol]}</Rozet> : <Rozet ton="uyari">Yetkisiz</Rozet>}</td>
              <td>
                <form action={rolDegistir} className="flex flex-wrap gap-2">
                  <input type="hidden" name="id" value={p.id} />
                  <select name="rol" className="girdi w-44" defaultValue={p.rol ?? ""}><option value="">Yetkisiz</option>{Object.entries(ROL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                  <div className="w-44">{bayiSec(p.musteri_id)}</div>
                  <button className="btn btn-ikincil btn-kucuk">Kaydet</button>
                </form>
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      </Kart>
      <Acilir baslik="+ Yeni kullanıcı (ortak veya bayi)">
        <form action={kullaniciOlustur} className="grid gap-2 md:grid-cols-3">
          <Alan etiket="Ad"><input name="ad" className="girdi" required /></Alan>
          <Alan etiket="E-posta"><input name="email" type="email" className="girdi" required /></Alan>
          <Alan etiket="Geçici şifre (en az 10 karakter)"><input name="sifre" className="girdi" required minLength={10} autoComplete="new-password" /></Alan>
          <Alan etiket="Rol"><select name="rol" className="girdi"><option value="ortak">Ortak (salt okunur)</option><option value="bayi">Bayi</option><option value="yonetici">Yönetici</option></select></Alan>
          <Alan etiket="Bayi kaydı (rol bayi ise)">{bayiSec()}</Alan>
          <Alan etiket="Panel dili"><select name="dil" className="girdi"><option value="sq">Arnavutça</option><option value="tr">Türkçe</option></select></Alan>
          <div className="md:col-span-3"><button className="btn">Kullanıcıyı oluştur</button></div>
        </form>
      </Acilir>
    </>
  );
}
