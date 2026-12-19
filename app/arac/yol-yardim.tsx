import { Alan, Bos, Kart, Rozet } from "@/components/ui";
import { eur } from "@/lib/bicim";

export interface YolYardim {
  id: string; kod: string; tarih: string; kisi: string; telefon: string; konum: string; motor: string;
  sorun: string; yapilan: string; tutar_eur: number; odeme: "pesin" | "veresiye" | "ucretsiz"; durum: "tamam" | "iptal"; musteri_ad: string | null;
}

const ODEME: Record<YolYardim["odeme"], string> = { pesin: "Peşin", veresiye: "Veresiye", ucretsiz: "Ücretsiz" };
const zaman = (v: string) => new Date(v).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Yol yardım: yolda kalan motora yapılan yardımı kaydet; son kayıtlar */
export function YolYardimBolumu({ kayitlar, musteriler, ekle, iptal, limitGecebilir }: {
  kayitlar: YolYardim[]; musteriler: { id: string; ad: string; tip: string }[];
  ekle?: (f: FormData) => Promise<void>; iptal?: (f: FormData) => Promise<void>; limitGecebilir: boolean;
}) {
  const bugun = new Date().toDateString();
  const bugunkuler = kayitlar.filter((k) => k.durum === "tamam" && new Date(k.tarih).toDateString() === bugun);
  return (
    <div className="flex flex-col gap-4">
      {ekle && (
        <Kart baslik="Yeni yol yardım">
          <form action={ekle} className="flex flex-col gap-3">
            <Alan etiket="Kayıtlı müşteri (varsa)">
              <select name="musteri_id" className="girdi py-3 text-base" defaultValue="">
                <option value="">— kayıtlı değil —</option>
                {musteriler.map((m) => <option key={m.id} value={m.id}>{m.ad}{m.tip === "bayi" ? " (bayi)" : ""}</option>)}
              </select>
            </Alan>
            <Alan etiket="Kişi / kurye adı"><input name="kisi" className="girdi py-3 text-base" /></Alan>
            <Alan etiket="Telefon"><input name="telefon" type="tel" className="girdi py-3 text-base" /></Alan>
            <Alan etiket="Konum"><input name="konum" className="girdi py-3 text-base" placeholder="ör. Bulevardi Bill Clinton, Prishtinë" /></Alan>
            <Alan etiket="Motor / plaka"><input name="motor" className="girdi py-3 text-base" placeholder="ör. Honda PCX · 01-123-AB" /></Alan>
            <Alan etiket="Sorun"><input name="sorun" className="girdi py-3 text-base" placeholder="ör. lastik patladı, akü bitti" /></Alan>
            <Alan etiket="Yapılan iş"><input name="yapilan" className="girdi py-3 text-base" placeholder="ör. iç lastik değişti" /></Alan>
            <Alan etiket="Ücret (€)"><input name="tutar" inputMode="decimal" className="girdi py-3 text-base" placeholder="0" /></Alan>
            <fieldset className="grid grid-cols-3 gap-2">
              <legend className="alt-metin mb-1">Ödeme</legend>
              {(["pesin", "veresiye", "ucretsiz"] as const).map((o) => (
                <label key={o} className="girdi flex items-center gap-2 py-3 text-base">
                  <input type="radio" name="odeme" value={o} defaultChecked={o === "pesin"} /> {ODEME[o]}
                </label>
              ))}
            </fieldset>
            {limitGecebilir && (
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="limit_onay" /> Veresiyede limit aşılırsa yine de kaydet (yönetici)</label>
            )}
            <p className="alt-metin">Peşin ücret araç kasasına girer. Veresiye sadece kayıtlı müşteriye yazılır. Araçtan parça kullandıysanız parçayı ayrıca &quot;Stok → Araçtan sat&quot; ile satın.</p>
            <button className="btn w-full py-3 text-base">Yol yardımı kaydet</button>
          </form>
        </Kart>
      )}
      <Kart baslik="Son yol yardımları" sag={<span className="alt-metin">Bugün {bugunkuler.length} · {eur(bugunkuler.reduce((a, k) => a + Number(k.tutar_eur), 0))}</span>}>
        {kayitlar.length === 0 ? <Bos>Henüz yol yardım kaydı yok.</Bos> : (
          <ul className="flex flex-col divide-y divide-[var(--cizgi)]">
            {kayitlar.map((k) => (
              <li key={k.id} className="flex flex-col gap-1 py-2" style={k.durum === "iptal" ? { opacity: 0.55 } : undefined}>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 font-medium">
                    {k.kisi || k.musteri_ad || "—"} {k.durum === "iptal" ? <Rozet ton="hata">İptal</Rozet> : <Rozet>{ODEME[k.odeme]}</Rozet>}
                  </div>
                  <div className="font-semibold">{eur(k.tutar_eur)}</div>
                </div>
                <div className="alt-metin">{k.kod} · {zaman(k.tarih)}{k.telefon ? ` · ${k.telefon}` : ""}{k.motor ? ` · ${k.motor}` : ""}</div>
                {(k.konum || k.sorun || k.yapilan) && (
                  <div className="alt-metin">{[k.konum, k.sorun, k.yapilan].filter(Boolean).join(" · ")}</div>
                )}
                {iptal && k.durum === "tamam" && (
                  <details>
                    <summary className="btn btn-ikincil btn-kucuk cursor-pointer">İptal et</summary>
                    <form action={iptal} className="mt-2 flex gap-2">
                      <input type="hidden" name="id" value={k.id} />
                      <input name="neden" className="girdi flex-1" placeholder="İptal nedeni" required />
                      <button className="btn btn-kucuk">İptal et</button>
                    </form>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </Kart>
    </div>
  );
}
