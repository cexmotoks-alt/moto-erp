/** ops komut satırı ayrıştırıcı (saf, testli). `--ad deger`, `--bayrak`, tekrar eden `--kalem` desteklenir. */
export interface Argumanlar {
  komut: string;
  konum: string[];
  secenek: Record<string, string[]>;
}

export function ayristir(argv: string[]): Argumanlar {
  const [komut = "yardim", ...kalan] = argv;
  const konum: string[] = [];
  const secenek: Record<string, string[]> = {};
  for (let i = 0; i < kalan.length; i++) {
    const a = kalan[i];
    if (a.startsWith("--")) {
      const esit = a.indexOf("=");
      const ad = esit > 0 ? a.slice(2, esit) : a.slice(2);
      let deger: string;
      if (esit > 0) deger = a.slice(esit + 1);
      else if (i + 1 < kalan.length && !kalan[i + 1].startsWith("--")) deger = kalan[++i];
      else deger = "true";
      (secenek[ad] ??= []).push(deger);
    } else konum.push(a);
  }
  return { komut, konum, secenek };
}

export class OpsHatasi extends Error {}

export function tek(a: Argumanlar, ad: string, zorunlu = true): string {
  const v = a.secenek[ad]?.at(-1);
  if (v === undefined && zorunlu) throw new OpsHatasi(`--${ad} gerekli`);
  return v ?? "";
}

export function sayiAl(a: Argumanlar, ad: string, varsayilan?: number): number {
  const v = a.secenek[ad]?.at(-1);
  if (v === undefined) {
    if (varsayilan !== undefined) return varsayilan;
    throw new OpsHatasi(`--${ad} gerekli`);
  }
  const n = Number(v.replace(",", "."));
  if (!Number.isFinite(n)) throw new OpsHatasi(`--${ad} sayı olmalı: ${v}`);
  return n;
}

export function bayrak(a: Argumanlar, ad: string) {
  return a.secenek[ad]?.at(-1) === "true";
}

/** "KOD:adet[:fiyat]" kalemlerini çözer. */
export function kalemler(a: Argumanlar, fiyatli: boolean) {
  const liste = a.secenek["kalem"] ?? [];
  if (!liste.length) throw new OpsHatasi(`En az bir --kalem gerekli (${fiyatli ? "KOD:adet:fiyat" : "KOD:adet"})`);
  return liste.map((k) => {
    const p = k.split(":");
    const adet = Number(p[1]);
    if (!p[0] || !Number.isInteger(adet) || adet <= 0) throw new OpsHatasi(`Kalem hatalı: ${k}`);
    const fiyat = fiyatli ? Number((p[2] ?? "").replace(",", ".")) : undefined;
    if (fiyatli && !(fiyat! >= 0 && p[2])) throw new OpsHatasi(`Kalemde fiyat eksik: ${k} (KOD:adet:fiyat)`);
    return { kod: p[0].toUpperCase(), adet, fiyat };
  });
}

/** Para, stok veya kasa değiştiren komutlar: kullanıcı sohbette açıkça "tamam" demeden çalışmaz. */
export function onaySart(a: Argumanlar) {
  if (!bayrak(a, "onaylandi")) {
    throw new OpsHatasi("Bu komut kayıt yazar. Önce kullanıcıya gösterin; kullanıcı açıkça onaylarsa --onaylandi ile tekrar çalıştırın.");
  }
}
