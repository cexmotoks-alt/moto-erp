import Link from "next/link";
import { Acilir, Alan, Bildirim, Baslik, Kart, Rozet } from "@/components/ui";
import { rolSart } from "@/lib/oturum";
import { servisIstemcisi, supabase } from "@/lib/supabase/sunucu";
import { kullaniciOlustur, rolDegistir } from "./actions";

const ROL: Record<string, string> = { yonetici: "Yönetici", ortak: "Ortak (salt okunur)", bayi: "Bayi", kasiyer: "Dükkan çalışanı (sadece kasa)" };

export default async function Kullanicilar({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string }> }) {
  await rolSart("yonetici");
  const ara = await searchParams;
  const db = await supabase();
  const [{ data: profiller }, { data: bayiler }, { data: liste }] = await Promise.all([
    db.from("profiller").select("*").order("olusturma"),
    db.from("musteriler").select("id, ad").eq("tip", "bayi").order("ad"),
    Promise.resolve().then(() => servisIstemcisi().auth.admin.listUsers({ perPage: 200 })).catch((e: Error) => ({ data: null, error: e })),
  ]);
  const email = new Map((liste?.users ?? []).map((u) => [u.id, u.email]));
  const bayiAd = new Map((bayiler ?? []).map((b) => [b.id, b.ad]));
  return (
    <>
      <Baslik baslik="Kullanıcılar ve yetkiler" alt="Yönetici her şeyi yapar · Ortak her şeyi görür, hiçbir şey değiştiremez, tedarikçileri göremez · Dükkan çalışanı sadece kasayı kullanır: barkod okutur, liste fiyatından satar; maliyet, kâr ve kasa bakiyesini göremez · Bayi girişleri Bayiler sayfasından açılır." />
      <Bildirim ara={ara} />
      <Kart>
        <div className="tablo-kap"><table className="tablo">
          <thead><tr><th>Kullanıcı</th><th>Rol</th><th>Yetki değiştir</th></tr></thead>
          <tbody>{(profiller ?? []).map((p) => (
            <tr key={p.id}>
              <td className="font-semibold">{p.ad || "—"}<div className="alt-metin">{email.get(p.id)}</div></td>
              <td>{p.rol ? <Rozet ton={p.rol === "yonetici" ? "basari" : undefined}>{ROL[p.rol]}</Rozet> : <Rozet ton="uyari">Yetkisiz</Rozet>}</td>
              <td>
                <form action={rolDegistir} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="id" value={p.id} />
                  {p.rol === "bayi" && <input type="hidden" name="musteri_id" value={p.musteri_id ?? ""} />}
                  <select name="rol" className="girdi w-44" defaultValue={p.rol ?? ""}>
                    <option value="">Yetkisiz (giriş kapalı)</option>
                    {p.rol === "bayi" ? <option value="bayi">Bayi</option> : <><option value="kasiyer">{ROL.kasiyer}</option><option value="ortak">{ROL.ortak}</option><option value="yonetici">{ROL.yonetici}</option></>}
                  </select>
                  {p.rol === "bayi" && <span className="alt-metin">{bayiAd.get(p.musteri_id ?? "") ?? ""}</span>}
                  <button className="btn btn-ikincil btn-kucuk">Kaydet</button>
                </form>
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      </Kart>
      <p className="alt-metin">Bayiye giriş açmak için: <Link href="/yonetim/musteriler" className="underline">Bayiler ve müşteriler</Link> sayfası.</p>
      <Acilir baslik="+ Yeni kullanıcı (dükkan çalışanı, ortak veya yönetici)">
        <form action={kullaniciOlustur} className="grid gap-2 md:grid-cols-3">
          <Alan etiket="Ad"><input name="ad" className="girdi" required /></Alan>
          <Alan etiket="E-posta"><input name="email" type="email" className="girdi" required /></Alan>
          <Alan etiket="Geçici şifre (en az 10 karakter)"><input name="sifre" className="girdi" required minLength={10} autoComplete="new-password" /></Alan>
          <Alan etiket="Rol"><select name="rol" className="girdi"><option value="kasiyer">{ROL.kasiyer}</option><option value="ortak">Ortak (salt okunur)</option><option value="yonetici">Yönetici</option></select></Alan>
          <Alan etiket="Panel dili"><select name="dil" className="girdi"><option value="tr">Türkçe</option><option value="sq">Arnavutça</option></select></Alan>
          <div className="md:col-span-3"><button className="btn">Kullanıcıyı oluştur</button></div>
        </form>
      </Acilir>
    </>
  );
}
