import { describe, expect, it } from "vitest";
import { perakendeYuvarla, toptanYuvarla } from "./yuvarlama";

describe("perakende yuvarlama", () => {
  it("50 € altı ,90 ile biter, hep yukarı", () => {
    expect(perakendeYuvarla(1.54)).toBe(1.9);
    expect(perakendeYuvarla(9.12)).toBe(9.9);
    expect(perakendeYuvarla(24.9)).toBe(24.9);
    expect(perakendeYuvarla(24.95)).toBe(25.9);
    expect(perakendeYuvarla(30)).toBe(30); // elle girilmiş yuvarlak fiyat korunur
    expect(perakendeYuvarla(47.52)).toBe(47.9);
    expect(perakendeYuvarla(49.95)).toBe(50.9);
  });
  it("50 € ve üstü 5'in katı tam sayı", () => {
    expect(perakendeYuvarla(78.32)).toBe(80);
    expect(perakendeYuvarla(85)).toBe(85);
    expect(perakendeYuvarla(121)).toBe(125);
    expect(perakendeYuvarla(116.6)).toBe(120);
    expect(perakendeYuvarla(1315.6)).toBe(1320);
  });
});

describe("bayi (toptan) yuvarlama", () => {
  it("10 € altı 0,50 adım", () => {
    expect(toptanYuvarla(1.27)).toBe(1.5);
    expect(toptanYuvarla(3.5)).toBe(3.5);
    expect(toptanYuvarla(9.6)).toBe(10);
  });
  it("10–50 € tam euro, 50 € üstü 5'in katı", () => {
    expect(toptanYuvarla(16.67)).toBe(17);
    expect(toptanYuvarla(25)).toBe(25);
    expect(toptanYuvarla(64.5)).toBe(65);
    expect(toptanYuvarla(1083.44)).toBe(1085);
    expect(toptanYuvarla(52)).toBe(55);
    expect(toptanYuvarla(120)).toBe(120);
  });
});
