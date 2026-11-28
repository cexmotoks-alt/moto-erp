type Urun = { id: string; kod: string; ad_tr: string; liste_fiyat_eur?: number | null; depo?: number };

/** JavaScript gerektirmeyen çok satırlı ürün girişi (boş satırlar yok sayılır). */
export function KalemSatirlari({ urunler, fiyat, fiyatEtiketi = "Birim fiyat", satir = 4 }: { urunler: Urun[]; fiyat: boolean; fiyatEtiketi?: string; satir?: number }) {
  return (
    <div className="flex flex-col gap-2">
      {Array.from({ length: satir }, (_, i) => (
        <div key={i} className={`grid gap-2 ${fiyat ? "grid-cols-[1fr_80px_110px]" : "grid-cols-[1fr_90px]"}`}>
          <select name={`urun_${i}`} className="girdi" aria-label={`${i + 1}. ürün`} defaultValue="">
            <option value="">{i === 0 ? "— ürün seçin —" : "— (boş) —"}</option>
            {urunler.map((u) => (
              <option key={u.id} value={u.id}>{u.kod} · {u.ad_tr}{u.depo !== undefined ? ` (depo ${u.depo})` : ""}{u.liste_fiyat_eur ? ` · ${u.liste_fiyat_eur} €` : ""}</option>
            ))}
          </select>
          <input name={`adet_${i}`} className="girdi" inputMode="numeric" placeholder="Adet" aria-label={`${i + 1}. adet`} />
          {fiyat && <input name={`fiyat_${i}`} className="girdi" inputMode="decimal" placeholder={fiyatEtiketi} aria-label={`${i + 1}. ${fiyatEtiketi}`} />}
        </div>
      ))}
    </div>
  );
}
