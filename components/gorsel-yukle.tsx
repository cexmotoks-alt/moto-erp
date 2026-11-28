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

/** Seçilen fotoğrafı gönderilebilir hâle getirir: küçültülmüş JPEG ya da hata metni. */
async function hazirla(secilen: File): Promise<{ dosya: File } | { hata: string }> {
  let dosya: File;
  try {
    dosya = await kucult(secilen);
  } catch {
    // Tarayıcı açamadıysa (ör. bazı telefonlarda HEIC) ve dosya zaten uygunsa olduğu gibi gönder.
    if (DOGRUDAN_TURLER.includes(secilen.type) && secilen.size <= SUNUCU_SINIRI) dosya = secilen;
    else return { hata: "Bu fotoğraf açılamadı. Telefon kamerasının ayarlarından biçimi 'En uyumlu / JPG' yapıp tekrar çekin ya da ekran görüntüsünü yükleyin." };
  }
  if (dosya.size > SUNUCU_SINIRI) return { hata: "Fotoğraf hâlâ çok büyük. Başka bir fotoğraf deneyin." };
  return { dosya };
}

/** İçinde isteğe bağlı name="dosya" fotoğraf alanı olan form: fotoğrafı göndermeden önce küçültür. */
export function FotoluForm({ eylem, className, dugme, children }: { eylem: (f: FormData) => Promise<void>; className?: string; dugme: string; children: React.ReactNode }) {
  const [hata, setHata] = useState("");
  const [hazirlaniyor, setHazirlaniyor] = useState(false);
  const [bekliyor, gecis] = useTransition();

  async function gonder(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setHata("");
    const f = new FormData(e.currentTarget);
    const secilen = f.get("dosya");
    if (secilen instanceof File && secilen.size > 0) {
      setHazirlaniyor(true);
      const r = await hazirla(secilen);
      setHazirlaniyor(false);
      if ("hata" in r) return setHata(r.hata);
      f.set("dosya", r.dosya);
    } else f.delete("dosya");
    gecis(async () => { await eylem(f); });
  }

  return (
    <form onSubmit={gonder} className={className}>
      {children}
      {hata && <div role="alert" className="bildirim bildirim-hata md:col-span-3">{hata}</div>}
      <div className="md:col-span-3"><button className="btn" disabled={hazirlaniyor || bekliyor}>{hazirlaniyor ? "Fotoğraf hazırlanıyor…" : bekliyor ? "Kaydediliyor…" : dugme}</button></div>
    </form>
  );
}

export function GorselYukle({ urunId, eylem }: { urunId: string; eylem: (f: FormData) => Promise<void> }) {
  return (
    <FotoluForm eylem={eylem} className="mb-4 flex flex-col gap-2" dugme="Fotoğraf yükle">
      <input type="hidden" name="id" value={urunId} />
      <label className="alan">
        <span>Beyaz zeminde çekilmiş ürün fotoğrafı</span>
        <input type="file" name="dosya" accept="image/*" className="girdi" required />
      </label>
    </FotoluForm>
  );
}
