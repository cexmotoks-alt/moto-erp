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
