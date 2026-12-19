import { Alan, Bos, Istatistik, Kart, Rozet } from "@/components/ui";
import { eur } from "@/lib/bicim";

export interface AracKasaOzet { bakiye_eur: number; bugun_satis_eur: number; bugun_tahsilat_eur: number; son_teslim: string | null }
export interface AracKasaSatir { id: number; tarih: string; yon: "giris" | "cikis"; tur: string; tutar: number; aciklama: string; bakiye: number }
export interface AracBorc { musteri_id: string; ad: string; tip: string; kalan_borc_eur: number; konsinye_adet: number; konsinye_deger_eur: number }

const TUR: Record<string, string> = { satis: "Satış", tahsilat: "Tahsilat", teslim: "Ana kasaya teslim", iptal: "İptal", duzeltme: "Düzeltme" };
const zaman = (v: string | null) => v ? new Date(v).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";

/** Araç kasası: bakiye, bugünkü satış, son hareketler; yöneticide "teslim aldım" formu */
export function AracKasasi({ ozet, defter, teslim }: { ozet: AracKasaOzet; defter: AracKasaSatir[]; teslim?: (f: FormData) => Promise<void> }) {
  const bakiye = Number(ozet.bakiye_eur);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        <Istatistik etiket="Araç kasasında" deger={eur(bakiye)} alt="ana kasaya teslim edilecek" ton={bakiye > 0 ? "uyari" : undefined} />
        <Istatistik etiket="Bugün: satış + tahsilat" deger={eur(Number(ozet.bugun_satis_eur) + Number(ozet.bugun_tahsilat_eur))} alt={`Satış ${eur(ozet.bugun_satis_eur)} · tahsilat ${eur(ozet.bugun_tahsilat_eur)} · son teslim ${zaman(ozet.son_teslim)}`} />
      </div>
      {teslim && bakiye > 0 && (
        <Kart baslik="Ana kasaya teslim aldım">
          <form action={teslim} className="flex flex-col gap-3">
            <Alan etiket="Teslim alınan tutar (€)">
              <input name="tutar" inputMode="decimal" className="girdi py-3 text-base" defaultValue={bakiye.toFixed(2)} required />
            </Alan>
            <input name="aciklama" className="girdi py-3 text-base" placeholder="Not (isteğe bağlı)" />
            <button className="btn w-full py-3 text-base">Teslim aldım, ana kasaya geçir</button>
          </form>
        </Kart>
      )}
      <Kart baslik="Araç kasası hareketleri">
        {defter.length === 0 ? <Bos>Henüz hareket yok.</Bos> : (
          <ul className="flex flex-col divide-y divide-[var(--cizgi)]">
            {defter.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <div className="font-medium">{TUR[d.tur] ?? d.tur}</div>
                  <div className="alt-metin truncate">{zaman(d.tarih)} · {d.aciklama}</div>
                </div>
                <div className="text-right">
                  <div className="font-semibold" style={{ color: d.yon === "giris" ? "var(--basari)" : undefined }}>{d.yon === "giris" ? "+" : "−"}{eur(d.tutar)}</div>
                  <div className="alt-metin">{eur(d.bakiye)}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Kart>
    </div>
  );
}

/** Müşteri borçları: açık veresiye borcu ve bayideki konsinye mal */
/** Yeni müşteri kaydı (araç elemanı ve yönetici) */
export function YeniMusteri({ ekle }: { ekle: (f: FormData) => Promise<void> }) {
  return (
    <details className="kart">
      <summary className="btn w-full cursor-pointer py-3 text-base">+ Yeni müşteri</summary>
      <form action={ekle} className="mt-3 flex flex-col gap-3">
        <Alan etiket="Ad / firma (zorunlu)"><input name="ad" className="girdi py-3 text-base" required minLength={2} /></Alan>
        <Alan etiket="Tür">
          <select name="tip" className="girdi py-3 text-base" defaultValue="perakende">
            <option value="perakende">Perakende (kurye, bireysel)</option>
            <option value="bayi">Bayi</option>
          </select>
        </Alan>
        <Alan etiket="Telefon"><input name="telefon" type="tel" className="girdi py-3 text-base" /></Alan>
        <Alan etiket="Şehir"><input name="sehir" className="girdi py-3 text-base" /></Alan>
        <input name="notlar" className="girdi py-3 text-base" placeholder="Not (isteğe bağlı)" />
        <p className="alt-metin">Peşin satışta hemen seçilebilir. Veresiye ve bayiye konsinye için limiti yönetici girer.</p>
        <button className="btn w-full py-3 text-base">Müşteriyi kaydet</button>
      </form>
    </details>
  );
}

export function AracBorclar({ borclar, tahsilat }: { borclar: AracBorc[]; tahsilat?: (f: FormData) => Promise<void> }) {
  const toplam = borclar.reduce((a, b) => a + Number(b.kalan_borc_eur), 0);
  return (
    <Kart baslik="Müşteri borçları" sag={<span className="font-semibold">{eur(toplam)}</span>}>
      {borclar.length === 0 ? <Bos>Açık borç yok.</Bos> : (
        <ul className="flex flex-col divide-y divide-[var(--cizgi)]">
          {borclar.map((b) => (
            <li key={b.musteri_id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <div className="font-medium">{b.ad} {b.tip === "bayi" && <Rozet>Bayi</Rozet>}</div>
                {b.konsinye_adet > 0 && <div className="alt-metin">Konsinyede {b.konsinye_adet} adet · {eur(b.konsinye_deger_eur)}</div>}
              </div>
              <div className="text-right font-semibold" style={{ color: Number(b.kalan_borc_eur) > 0 ? "var(--hata)" : undefined }}>{eur(b.kalan_borc_eur)}</div>
              {tahsilat && Number(b.kalan_borc_eur) > 0 && (
                <details className="w-full">
                  <summary className="btn btn-ikincil w-full cursor-pointer py-2">Tahsil et</summary>
                  <form action={tahsilat} className="mt-2 flex flex-col gap-2">
                    <input type="hidden" name="musteri_id" value={b.musteri_id} />
                    <Alan etiket={`Alınan tutar (€) · borç ${eur(b.kalan_borc_eur)}`}>
                      <input name="tutar" inputMode="decimal" className="girdi py-3 text-base" defaultValue={Number(b.kalan_borc_eur).toFixed(2)} required />
                    </Alan>
                    <input name="aciklama" className="girdi py-3 text-base" placeholder="Not (isteğe bağlı)" />
                    <button className="btn w-full py-3 text-base">Tahsil ettim, araç kasasına yaz</button>
                  </form>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </Kart>
  );
}
