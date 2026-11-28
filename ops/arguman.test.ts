import { describe, expect, it } from "vitest";
import { ayristir, bayrak, kalemler, onaySart, OpsHatasi, sayiAl, tek } from "./arguman";

describe("ops argüman ayrıştırıcı", () => {
  it("komut, konum, seçenek ve tekrar eden kalem", () => {
    const a = ayristir(["satis-hazirla", "x", "--kalem", "aks-001:2:30", "--kalem=YP-001:1:12,5", "--para", "EUR", "--onaylandi"]);
    expect(a.komut).toBe("satis-hazirla");
    expect(a.konum).toEqual(["x"]);
    expect(tek(a, "para")).toBe("EUR");
    expect(bayrak(a, "onaylandi")).toBe(true);
    expect(kalemler(a, true)).toEqual([{ kod: "AKS-001", adet: 2, fiyat: 30 }, { kod: "YP-001", adet: 1, fiyat: 12.5 }]);
  });
  it("hatalı kalem ve eksik seçenek durdurur", () => {
    expect(() => kalemler(ayristir(["x", "--kalem", "A:0:1"]), true)).toThrow(OpsHatasi);
    expect(() => kalemler(ayristir(["x", "--kalem", "A:2"]), true)).toThrow(/fiyat eksik/);
    expect(() => tek(ayristir(["x"]), "musteri")).toThrow(/--musteri gerekli/);
    expect(() => sayiAl(ayristir(["x", "--adet", "iki"]), "adet")).toThrow(/sayı olmalı/);
    expect(sayiAl(ayristir(["x"]), "masraf", 0)).toBe(0);
  });
  it("kayıt yazan komut --onaylandi olmadan çalışmaz", () => {
    expect(() => onaySart(ayristir(["mal-kabul"]))).toThrow(/açıkça onaylarsa/);
    expect(() => onaySart(ayristir(["mal-kabul", "--onaylandi"]))).not.toThrow();
  });
});
