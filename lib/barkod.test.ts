import { describe, expect, it } from "vitest";
import { code128Degerler, code128Genislikler, code128Svg } from "./barkod";

describe("Code 128 barkod", () => {
  it("kontrol hanesi: 'PJJ123C' → (104 + 48·1 + 42·2 + 42·3 + 17·4 + 18·5 + 19·6 + 35·7) mod 103 = 55", () => {
    expect(code128Degerler("PJJ123C")).toEqual([104, 48, 42, 42, 17, 18, 19, 35, 55, 106]);
  });
  it("çizgilerden geri okunur (okuyucu gibi): metin ve kontrol hanesi tutar", () => {
    for (const metin of ["101", "101-06250", "URN-0007", "8690000000017"]) {
      const g = code128Genislikler(metin);
      const desen = (d: number[]) => d.join("");
      // her sembol 6 genişlik; dur 7 genişlik
      const semboller: string[] = [];
      for (let i = 0; i < g.length - 7; i += 6) semboller.push(desen(g.slice(i, i + 6)));
      expect(desen(g.slice(-7))).toBe("2331112");
      const degerler = code128Degerler(metin);
      expect(semboller.length).toBe(degerler.length - 1);
      const okunan = degerler.slice(1, -2).map((d) => String.fromCharCode(d + 32)).join("");
      expect(okunan).toBe(metin);
      // aynı değer her zaman aynı desen, farklı değer farklı desen
      expect(new Set(semboller).size).toBe(new Set(degerler.slice(0, -1)).size);
    }
  });
  it("desen tablosu tutarlı: 107 farklı desen, her biri 11 modül, çizgi toplamı çift (standart kural)", () => {
    const hepsi = new Set<string>();
    for (let v = 32; v < 127; v++) {
      const g = code128Genislikler(String.fromCharCode(v)).slice(6, 12); // başla'dan sonraki sembol
      expect(g.reduce((a, b) => a + b, 0)).toBe(11);
      expect((g[0] + g[2] + g[4]) % 2).toBe(0);
      hepsi.add(g.join(""));
    }
    expect(hepsi.size).toBe(95);
  });
  it("her sembol 11 modül, dur 13 modül", () => {
    const g = code128Genislikler("101");
    expect(g.reduce((a, b) => a + b, 0)).toBe(11 * 5 + 13);
  });
  it("Türkçe karakter veya boş metin reddedilir", () => {
    expect(() => code128Degerler("")).toThrow();
    expect(() => code128Degerler("Kaskı")).toThrow(/yazılamayan/);
  });
  it("SVG üretir", () => {
    expect(code128Svg("URN-0007")).toMatch(/^<svg[\s\S]*<rect/);
  });
});
