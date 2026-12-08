import { BayiSepetiBosalt } from "@/components/bayi-sepet";
import { Bildirim } from "@/components/ui";
import { eur, tarih } from "@/lib/bicim";
import { rolSart } from "@/lib/oturum";
import { supabase } from "@/lib/supabase/sunucu";
import { dilAl } from "../dil";

type Siparis = { id: string; kod: string; tarih: string; tur: "konsinye" | "pesin" | "veresiye"; durum: "beklemede" | "onaylandi" | "reddedildi" | "teslim_edildi"; notlar: string; yonetici_notu: string; toplam_eur: number;
  kalemler: { kod: string; ad_tr: string; ad_sq: string; adet: number; tur?: "konsinye" | "pesin" | "veresiye" | null; birim_fiyat_eur: number }[] };

export default async function Siparislerim({ searchParams }: { searchParams: Promise<{ ok?: string; hata?: string; gonderildi?: string }> }) {
  await rolSart("bayi");
  const ara = await searchParams;
  const { dil, t } = await dilAl();
  const db = await supabase();
  const { data } = await db.rpc("bayi_siparislerim");
  const liste = (data ?? []) as Siparis[];
  const ton = { beklemede: "rozet-uyari", onaylandi: "rozet-basari", reddedildi: "rozet-hata", teslim_edildi: "rozet-basari" } as const;
  return (
    <>
      <h1 className="sayfa-baslik">{t.siparislerim}</h1>
      <Bildirim ara={ara} />
      {ara.gonderildi && ara.ok && <BayiSepetiBosalt />}
      {liste.length === 0 ? <p className="alt-metin">{t.siparisYok}</p> : (
        <div className="flex flex-col gap-3">
          {liste.map((s) => (
            <article key={s.id} className="kart flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold">{s.kod} <span className="alt-metin font-normal">· {tarih(s.tarih)}</span></div>
                <span className={`rozet ${ton[s.durum]}`}>{t.durum[s.durum]}</span>
              </div>
              <table className="tablo"><tbody>{s.kalemler.map((k, i) => (
                <tr key={i}><td>{dil === "sq" ? k.ad_sq || k.ad_tr : k.ad_tr}{k.tur && <span className="rozet ml-2">{t[k.tur]}</span>}</td><td className="sag">{k.adet} × {eur(k.birim_fiyat_eur)}</td><td className="sag">{eur(k.adet * k.birim_fiyat_eur)}</td></tr>
              ))}<tr><td className="font-semibold">{t.toplam}</td><td></td><td className="sag font-semibold">{eur(s.toplam_eur)}</td></tr></tbody></table>
              {s.notlar && <p className="alt-metin">{t.not}: {s.notlar}</p>}
              {s.yonetici_notu && <p className="text-sm">{t.yonetici}: {s.yonetici_notu}</p>}
            </article>
          ))}
        </div>
      )}
    </>
  );
}
