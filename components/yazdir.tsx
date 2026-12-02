"use client";
export function YazdirDugmesi({ metin = "Yazdır / PDF kaydet" }: { metin?: string }) {
  return <button type="button" className="btn print:hidden" onClick={() => window.print()}>{metin}</button>;
}
