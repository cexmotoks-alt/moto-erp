import { formMetin, formSayi } from "./bicim";

/** Formdaki tekrar eden satırları okur: urun_0, adet_0, fiyat_0 ... (boş satırlar atlanır). */
export function kalemleriOku(f: FormData, fiyatli: boolean, satir = 8) {
  const kalemler: { urun_id: string; adet: number; birim_fiyat?: number }[] = [];
  for (let i = 0; i < satir; i++) {
    const urun = formMetin(f, `urun_${i}`);
    if (!urun) continue;
    const adet = formSayi(f, `adet_${i}`);
    if (!Number.isInteger(adet) || adet <= 0) throw new Error(`${i + 1}. satır: adet pozitif tam sayı olmalı`);
    const k: { urun_id: string; adet: number; birim_fiyat?: number } = { urun_id: urun, adet };
    if (fiyatli) k.birim_fiyat = formSayi(f, `fiyat_${i}`);
    kalemler.push(k);
  }
  if (kalemler.length === 0) throw new Error("En az bir ürün satırı girin");
  return kalemler;
}
