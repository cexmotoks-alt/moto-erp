const eurBicim = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "EUR" });
const sayiBicim = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });

export function eur(v: number | string | null | undefined) {
  if (v === null || v === undefined || v === "") return "—";
  return eurBicim.format(Number(v));
}

export function para(v: number | string | null | undefined, birim: string) {
  if (v === null || v === undefined || v === "") return "—";
  const sembol: Record<string, string> = { EUR: "€", TRY: "₺", USD: "$", CNY: "¥" };
  return `${sayiBicim.format(Number(v))} ${sembol[birim] ?? birim}`;
}

export function sayi(v: number | string | null | undefined) {
  if (v === null || v === undefined || v === "") return "—";
  return sayiBicim.format(Number(v));
}

export function yuzde(v: number | string | null | undefined) {
  if (v === null || v === undefined || v === "") return "—";
  return `%${(Number(v) * 100).toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`;
}

export function tarih(v: string | Date | null | undefined) {
  if (!v) return "—";
  const d = typeof v === "string" ? new Date(v.length === 10 ? v + "T00:00:00" : v) : v;
  return d.toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function ayAdi(v: string) {
  return new Date(v + "T00:00:00").toLocaleDateString("tr-TR", { month: "long", year: "numeric" });
}

/** Formdan sayı oku: "12,5" ve "12.5" kabul edilir. */
export function formSayi(f: FormData, ad: string, varsayilan?: number): number {
  const v = String(f.get(ad) ?? "").trim().replace(/\s/g, "").replace(",", ".");
  if (v === "") {
    if (varsayilan !== undefined) return varsayilan;
    throw new Error(`"${ad}" boş olamaz`);
  }
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`"${ad}" sayı olmalı`);
  return n;
}

export function formMetin(f: FormData, ad: string) {
  return String(f.get(ad) ?? "").trim();
}
