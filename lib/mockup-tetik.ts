// Fotoğraf yüklenince GitHub'daki "mockup" işini hemen başlatır (yapay zekâ kullanmaz, ücretsiz).
// Vercel'de GITHUB_MOCKUP_TOKEN (sadece bu depoda "Actions: yazma" izni olan anahtar) tanımlı değilse
// hiçbir şey yapmaz; mock-up'lar bu durumda zamanlanmış turda üretilir.
const DEPO = process.env.GITHUB_DEPO ?? "cexmotoks-alt/moto-erp";

export async function mockupIsiniBaslat(): Promise<boolean> {
  const anahtar = process.env.GITHUB_MOCKUP_TOKEN;
  if (!anahtar) return false;
  try {
    const r = await fetch(`https://api.github.com/repos/${DEPO}/actions/workflows/mockup.yml/dispatches`, {
      method: "POST",
      headers: { Authorization: `Bearer ${anahtar}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
      body: JSON.stringify({ ref: "main" }),
      signal: AbortSignal.timeout(5000),
    });
    return r.status === 204;
  } catch {
    return false;
  }
}

/**
 * Pazarlama zincirini (mock-up → içerik → ilan; kampanya hariç) bekletmeden başlatır.
 * Claude'daki "Pazarlama zinciri" görevinin API tetikleyicisini çağırır (deneysel özellik).
 * Vercel'de şunlar tanımlıysa çalışır, yoksa hiçbir şey yapmaz (görev zaten 2 saatte bir kendi turunu yapar):
 *   PAZARLAMA_TETIK_URL   = görevin "Fire URL" adresi (https://api.anthropic.com/v1/claude_code/routines/trig_.../fire)
 *   PAZARLAMA_TETIK_ANAHTAR = o görev için üretilen anahtar (sk-ant-oat01-...)
 */
export async function pazarlamaZinciriniBaslat(neden: string): Promise<boolean> {
  const url = process.env.PAZARLAMA_TETIK_URL;
  const anahtar = process.env.PAZARLAMA_TETIK_ANAHTAR;
  if (!url || !anahtar) return false;
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${anahtar}`,
        "anthropic-version": "2023-06-01",
        "anthropic-beta": "experimental-cc-routine-2026-04-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text: neden }),
      signal: AbortSignal.timeout(8000),
    });
    return r.ok;
  } catch {
    return false;
  }
}
