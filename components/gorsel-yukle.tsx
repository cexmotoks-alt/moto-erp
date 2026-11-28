"use client";

import { useState, useTransition } from "react";

// Telefon fotoğrafları çoğu zaman 4–10 MB olur. Vercel bir isteği 4,5 MB'ta keser,
// bu yüzden fotoğraf tarayıcıda küçültülüp JPEG'e çevrilir, sonra gönderilir.
const EN_BUYUK_KENAR = 2000;
const KALITE = 0.85;
const SUNUCU_SINIRI = 4 * 1024 * 1024;
const DOGRUDAN_TURLER = ["image/jpeg", "image/png", "image/webp"];

async function kucult(dosya: File): Promise<File> {
  const adres = URL.createObjectURL(dosya);
  try {
    const img = new Image();
    img.src = adres;
    await img.decode(); // tarayıcı EXIF yönünü uygular
    const oran = Math.min(1, EN_BUYUK_KENAR / Math.max(img.naturalWidth, img.naturalHeight));
    const g = Math.max(1, Math.round(img.naturalWidth * oran));
    const y = Math.max(1, Math.round(img.naturalHeight * oran));
    const tuval = document.createElement("canvas");
    tuval.width = g;
    tuval.height = y;
    const ctx = tuval.getContext("2d");
    if (!ctx) throw new Error("tuval yok");
    ctx.fillStyle = "#fff"; // saydam PNG'de siyah zemin olmasın
    ctx.fillRect(0, 0, g, y);
    ctx.drawImage(img, 0, 0, g, y);
    const blob = await new Promise<Blob | null>((ok) => tuval.toBlob(ok, "image/jpeg", KALITE));
    if (!blob) throw new Error("dönüştürülemedi");
    const ad = (dosya.name.replace(/\.[^.]+$/, "") || "foto") + ".jpg";
    return new File([blob], ad, { type: "image/jpeg" });
  } finally {
    URL.revokeObjectURL(adres);
  }
}

export function GorselYukle({ urunId, eylem }: { urunId: string; eylem: (f: FormData) => Promise<void> }) {
  const [hata, setHata] = useState("");
  const [durum, setDurum] = useState("");
  const [bekliyor, gecis] = useTransition();

  async function gonder(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setHata("");
    const secilen = (e.currentTarget.elements.namedItem("dosya") as HTMLInputElement).files?.[0];
    if (!secilen) return setHata("Fotoğraf seçin");
    setDurum("Fotoğraf hazırlanıyor…");
    let dosya: File;
    try {
      dosya = await kucult(secilen);
    } catch {
      // Tarayıcı açamadıysa (ör. bazı telefonlarda HEIC) ve dosya zaten uygunsa olduğu gibi gönder.
      if (DOGRUDAN_TURLER.includes(secilen.type) && secilen.size <= SUNUCU_SINIRI) dosya = secilen;
      else {
        setDurum("");
        return setHata("Bu fotoğraf açılamadı. Telefon kamerasının ayarlarından biçimi 'En uyumlu / JPG' yapıp tekrar çekin ya da ekran görüntüsünü yükleyin.");
      }
    }
    if (dosya.size > SUNUCU_SINIRI) {
      setDurum("");
      return setHata("Fotoğraf hâlâ çok büyük. Başka bir fotoğraf deneyin.");
    }
    const f = new FormData();
    f.set("id", urunId);
    f.set("dosya", dosya);
    setDurum("Yükleniyor…");
    gecis(async () => {
      await eylem(f); // başarı/hata mesajıyla sayfaya geri döner
    });
  }

  const mesgul = bekliyor || durum === "Fotoğraf hazırlanıyor…";
  return (
    <form onSubmit={gonder} className="mb-4 flex flex-col gap-2">
      <label className="alan">
        <span>Beyaz zeminde çekilmiş ürün fotoğrafı</span>
        <input type="file" name="dosya" accept="image/*" className="girdi" required onChange={() => { setHata(""); setDurum(""); }} />
      </label>
      {hata && <div role="alert" className="bildirim bildirim-hata">{hata}</div>}
      <button className="btn" disabled={mesgul}>{mesgul ? durum || "Yükleniyor…" : "Fotoğraf yükle"}</button>
    </form>
  );
}
