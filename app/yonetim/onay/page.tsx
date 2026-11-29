import { Bildirim, Baslik, Bos, Kart, Rozet } from "@/components/ui";
import { tarih } from "@/lib/bicim";
import { rolSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { karar } from "./actions";

export default async function Onay({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string }> }) {
  await rolSart("yonetici");
  const ara = await searchParams;
  const db = await supabase();
  const [{ data: bekleyen }, { data: gecmis }] = await Promise.all([
    db.from("onay_kuyrugu").select("*").eq("durum", "beklemede").or("kaynak_tablo.is.null,kaynak_tablo.neq.bayi_siparisleri").order("olusturma"),
    db.from("onay_kuyrugu").select("*").neq("durum", "beklemede").or("kaynak_tablo.is.null,kaynak_tablo.neq.bayi_siparisleri").order("karar_zamani", { ascending: false }).limit(20),
  ]);
  return (
    <>
      <Baslik baslik="Onay kuyruğu" alt="Ajanların hazırladığı satış, içerik, görsel ve ilan taslakları (bayi siparişleri “Sipariş onay” bölümünde). Onaylamadan hiçbiri stoğa, kasaya veya dışarıya yansımaz." />
      <Bildirim ara={ara} />
      <Kart baslik={`Bekleyen (${bekleyen?.length ?? 0})`}>
        {(bekleyen ?? []).length === 0 ? <Bos>Onay bekleyen iş yok.</Bos> : (
          <ul className="flex flex-col divide-y divide-[var(--cizgi)]">
            {(bekleyen ?? []).map((q) => (
              <li key={q.id} className="flex flex-col gap-2 py-3 md:flex-row md:items-start md:justify-between">
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2"><Rozet>{q.tur}</Rozet>{q.departman && <Rozet>{q.departman}</Rozet>}<span className="font-semibold">{q.baslik}</span></div>
                  {q.tur === "gorsel" && q.ozet.startsWith("http")
                    ? <a href={q.ozet} target="_blank" rel="noreferrer"><img src={q.ozet} alt={q.baslik} className="max-h-64 rounded-lg border border-[var(--cizgi)]" /></a>
                    : q.ozet && <p className="whitespace-pre-line text-sm">{q.ozet}</p>}
                  {q.denetci_sonucu && <p className="text-sm"><span className="font-semibold">Denetçi:</span> <span style={{ color: q.denetci_sonucu.startsWith("GEÇTİ") ? "var(--basari)" : "var(--hata)" }}>{q.denetci_sonucu}</span></p>}
                  <p className="alt-metin">{q.olusturan} · {tarih(q.olusturma)}</p>
                </div>
                <form action={karar} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="id" value={q.id} />
                  <input name="not" className="girdi w-40" placeholder="Not (ops.)" />
                  <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="limit_onay" /> limit aşımına izin</label>
                  <button name="karar" value="onay" className="btn btn-kucuk">Onayla</button>
                  <button name="karar" value="red" className="btn btn-tehlike btn-kucuk">Reddet</button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Kart>
      <Kart baslik="Son kararlar">
        {(gecmis ?? []).length === 0 ? <Bos>Henüz karar yok.</Bos> : (
          <table className="tablo"><tbody>{(gecmis ?? []).map((q) => (
            <tr key={q.id}><td><Rozet ton={q.durum === "onaylandi" ? "basari" : "hata"}>{q.durum}</Rozet></td><td>{q.baslik}<div className="alt-metin">{q.karar_notu}</div></td><td className="alt-metin">{tarih(q.karar_zamani)}</td></tr>
          ))}</tbody></table>
        )}
      </Kart>
    </>
  );
}
