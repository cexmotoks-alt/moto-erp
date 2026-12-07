import { Bildirim, Baslik, Bos, Kart, Rozet } from "@/components/ui";
import { eur, tarih } from "@/lib/bicim";
import { profilAl } from "@/lib/oturum";
import { medyaUrl, supabase } from "@/lib/supabase/sunucu";
import { ilanDurum, yayinlandi } from "./actions";

const KANAL: Record<string, string> = { instagram_post: "Instagram gönderi", instagram_story: "Instagram hikâye", instagram_reels: "Reels", tiktok: "TikTok", facebook_post: "Facebook", facebook_marketplace: "Marketplace", whatsapp_katalog: "WhatsApp katalog", whatsapp_durum: "WhatsApp durum", gjirafa50: "Gjirafa50", merrjep: "MerrJep", meta_katalog: "Meta katalog", diger: "Diğer" };
const TON: Record<string, "basari" | "uyari" | "hata" | undefined> = { onayli: "basari", yayinda: "basari", taslak: "uyari", reddedildi: "hata", durduruldu: "hata", fikir: undefined, bitti: undefined, iptal: "hata" };

export default async function Pazarlama({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string }> }) {
  const ara = await searchParams;
  const p = (await profilAl())!;
  const yonetici = p.rol === "yonetici";
  const db = await supabase();
  const [{ data: kampanyalar, error: e1 }, { data: icerikler, error: e2 }, { data: ilanlar, error: e3 }, { data: mockup, error: e4 }, feed] = await Promise.all([
    db.from("kampanyalar").select("id, kod, ad, amac, durum, baslangic, bitis, kanallar, butce_eur, urunler:kampanya_urunleri(kampanya_fiyati_eur, urun:urunler(kod, ad_tr))").order("olusturma", { ascending: false }).limit(20),
    db.from("icerikler").select("id, kanal, dil, baslik, metin, etiketler, durum, denetci_sonucu, planlanan_tarih, yayin_linki, olusturan, urun:urunler(kod, ad_tr), medya:medya(yol)").order("olusturma", { ascending: false }).limit(40),
    db.from("ilanlar").select("id, kanal, baslik, fiyat_eur, durum, dis_link, son_kontrol, urun:urunler(kod, ad_tr, aktif)").order("kanal"),
    db.from("medya").select("id, yol, tur, kanal, onayli, urun:urunler!urun_id(kod, ad_tr)").order("olusturma", { ascending: false }).limit(12),
    yonetici ? db.from("ayarlar").select("deger").eq("anahtar", "feed_anahtari").maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const hatalar = [e1, e2, e3, e4].filter(Boolean).map((e) => e!.message);
  return (
    <>
      <Baslik baslik="Görsel, kampanya ve pazar yerleri" alt="Görsel Ajans → Dijital Pazarlama → Reklam ve İçerik → E-ticaret. Onay kuyruğundan onaylanan içeriği siz paylaşırsınız." />
      <Bildirim ara={ara} />
      {hatalar.length > 0 && <div role="alert" className="bildirim bildirim-hata">Bazı bölümler yüklenemedi (liste boş görünebilir): {hatalar.join(" | ")}</div>}

      <Kart baslik="Son görseller (mock-up, temiz, sahne)">
        {(mockup ?? []).length === 0 ? <Bos>Henüz görsel yok. Ajana: “AKS-001 için mock-up hazırla” deyin.</Bos> : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {(mockup ?? []).map((m) => (
              <a key={m.id} href={medyaUrl(m.yol)!} target="_blank" rel="noreferrer" className="flex flex-col gap-1">
                <img src={medyaUrl(m.yol)!} alt="" className="aspect-square w-full rounded-lg border border-[var(--cizgi)] bg-white object-contain" />
                <span className="text-xs">{(m.urun as unknown as { kod: string }).kod} · {m.tur} · {KANAL[m.kanal ?? ""] ?? m.kanal ?? "genel"}</span>
                <Rozet ton={m.onayli ? "basari" : "uyari"}>{m.onayli ? "onaylı" : "onay bekliyor"}</Rozet>
              </a>
            ))}
          </div>
        )}
      </Kart>

      <Kart baslik="Kampanyalar">
        {(kampanyalar ?? []).length === 0 ? <Bos>Kampanya yok.</Bos> : (
          <div className="tablo-kap"><table className="tablo">
            <thead><tr><th>Kampanya</th><th>Ürünler</th><th>Kanallar</th><th>Tarih</th><th className="sag">Bütçe</th><th>Durum</th></tr></thead>
            <tbody>{(kampanyalar ?? []).map((k) => (
              <tr key={k.id}><td className="font-semibold">{k.kod} · {k.ad}<div className="alt-metin">{k.amac}</div></td>
                <td className="text-sm">{(k.urunler as unknown as { kampanya_fiyati_eur: number | null; urun: { kod: string; ad_tr: string } }[]).map((u) => <div key={u.urun.kod}>{u.urun.ad_tr}{u.kampanya_fiyati_eur ? ` · ${eur(u.kampanya_fiyati_eur)}` : ""}</div>)}</td>
                <td className="text-sm">{k.kanallar.join(", ")}</td><td>{tarih(k.baslangic)} – {tarih(k.bitis)}</td><td className="sag">{eur(k.butce_eur)}</td><td><Rozet ton={TON[k.durum]}>{k.durum}</Rozet></td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Kart>

      <Kart baslik="İçerikler">
        {(icerikler ?? []).length === 0 ? <Bos>İçerik yok.</Bos> : (
          <ul className="flex flex-col divide-y divide-[var(--cizgi)]">
            {(icerikler ?? []).map((i) => {
              const g = (i.medya as unknown as { yol: string } | null)?.yol;
              return (
                <li key={i.id} className="flex flex-col gap-3 py-3 md:flex-row">
                  {g && <img src={medyaUrl(g)!} alt="" className="h-20 w-20 shrink-0 rounded-lg border border-[var(--cizgi)] bg-white object-contain" />}
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2"><Rozet>{KANAL[i.kanal] ?? i.kanal}</Rozet><Rozet>{i.dil.toUpperCase()}</Rozet><Rozet ton={TON[i.durum]}>{i.durum}</Rozet>
                      <span className="text-sm font-semibold">{(i.urun as unknown as { kod: string; ad_tr: string } | null)?.ad_tr}</span></div>
                    <p className="whitespace-pre-line text-sm">{i.metin}</p>
                    {i.etiketler && <p className="alt-metin text-sm">{i.etiketler}</p>}
                    {i.denetci_sonucu && <p className="text-xs">Denetçi: {i.denetci_sonucu}</p>}
                  </div>
                  {yonetici && i.durum === "onayli" && (
                    <form action={yayinlandi} className="flex shrink-0 flex-col gap-2">
                      <input type="hidden" name="id" value={i.id} />
                      <input name="link" className="girdi w-56" placeholder="Paylaşım linki (ops.)" />
                      <button className="btn btn-kucuk">Paylaştım</button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Kart>

      <Kart baslik="Pazar yeri ilanları" sag={feed.data ? <span className="alt-metin text-xs">Meta feed: /feed/meta?anahtar={String(feed.data.deger)}</span> : undefined}>
        {(ilanlar ?? []).length === 0 ? <Bos>İlan yok.</Bos> : (
          <div className="tablo-kap"><table className="tablo">
            <thead><tr><th>Kanal</th><th>Ürün</th><th>Başlık</th><th className="sag">Fiyat</th><th>Durum</th>{yonetici && <th></th>}</tr></thead>
            <tbody>{(ilanlar ?? []).map((l) => {
              const u = l.urun as unknown as { kod: string; ad_tr: string; aktif: boolean };
              return (
                <tr key={l.id}><td>{KANAL[l.kanal] ?? l.kanal}</td><td>{u.kod} · {u.ad_tr}</td><td className="text-sm">{l.baslik}{l.dis_link && <div><a className="underline" href={l.dis_link} target="_blank" rel="noreferrer">ilan</a></div>}</td>
                  <td className="sag">{eur(l.fiyat_eur)}</td><td><Rozet ton={TON[l.durum]}>{l.durum}</Rozet></td>
                  {yonetici && <td><form action={ilanDurum} className="flex gap-1"><input type="hidden" name="id" value={l.id} />
                    <input name="link" className="girdi w-36" placeholder="İlan linki" defaultValue={l.dis_link} />
                    <select name="durum" className="girdi w-32" defaultValue={l.durum}><option value="taslak">taslak</option><option value="yayinda">yayında</option><option value="durduruldu">durduruldu</option></select>
                    <button className="btn btn-ikincil btn-kucuk">Kaydet</button></form></td>}
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </Kart>
    </>
  );
}
