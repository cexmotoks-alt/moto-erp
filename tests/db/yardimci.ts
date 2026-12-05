import { Pool, PoolClient } from "pg";

export const DB_URL = process.env.TEST_DB_URL ?? "postgresql://postgres@127.0.0.1:54330/moto_erp_test";
export const havuz = new Pool({ connectionString: DB_URL, max: 4 });

export type Rol = "yonetici" | "ortak" | "bayi" | "kasiyer" | "servis" | "anonim";

/** Her test kendi işleminde (transaction) çalışır ve sonunda geri alınır. */
export async function islemde(fn: (c: Baglanti) => Promise<void>) {
  const c = await havuz.connect();
  await c.query("begin");
  try {
    await fn(new Baglanti(c));
  } finally {
    await c.query("rollback");
    c.release();
  }
}

export class Baglanti {
  constructor(public c: PoolClient) {}

  /** Sorguyu belirtilen kullanıcı gibi çalıştırır (Supabase JWT taklidi). */
  async olarak<T = any>(rol: Rol, uid: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
    await this.c.query("savepoint s");
    try {
      if (rol === "servis") await this.c.query("set local role service_role");
      else if (rol === "anonim") await this.c.query("set local role anon");
      else await this.c.query("set local role authenticated");
      await this.c.query("select set_config('request.jwt.claim.sub', $1, true)", [uid ?? ""]);
      await this.c.query("select set_config('request.jwt.claim.role', $1, true)",
        [rol === "servis" ? "service_role" : rol === "anonim" ? "anon" : "authenticated"]);
      const r = await this.c.query(sql, params);
      await this.c.query("reset role");
      await this.c.query("release savepoint s");
      return r.rows as T[];
    } catch (e) {
      await this.c.query("rollback to savepoint s");
      await this.c.query("reset role");
      throw e;
    }
  }

  /** Süper kullanıcı olarak (sadece test hazırlığı). */
  async q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
    return (await this.c.query(sql, params)).rows as T[];
  }
  async tek<T = any>(sql: string, params: unknown[] = []): Promise<T> {
    return (await this.q<T>(sql, params))[0];
  }
}

export interface Kurulum {
  yonetici: string;
  ortak: string;
  bayi: string;
  bayiMusteri: string;
  digerBayiMusteri: string;
  tedarikci: string;
  kategori: string;
  urun: (ad: string, fiyat?: number, aktif?: boolean) => Promise<string>;
}

/** Yönetici, ortak, bayi kullanıcıları + temel kayıtlar. */
export async function kur(b: Baglanti): Promise<Kurulum> {
  const kullanici = async (email: string) => (await b.tek(`insert into auth.users (email) values ($1) returning id`, [email])).id as string;
  const yonetici = await kullanici("yonetici@test.local"); // ilk kullanıcı → yönetici
  const ortak = await kullanici("ortak@test.local");
  const bayi = await kullanici("bayi@test.local");
  const bayiMusteri = (await b.tek(`insert into musteriler (ad, tip, indirim_orani, konsinye_limit_eur) values ('Demo Bayi', 'bayi', 0.2, 500) returning id`)).id;
  const digerBayiMusteri = (await b.tek(`insert into musteriler (ad, tip, indirim_orani, konsinye_limit_eur) values ('Diğer Bayi', 'bayi', 0.1, 500) returning id`)).id;
  await b.q(`update profiller set rol = 'ortak' where id = $1`, [ortak]);
  await b.q(`update profiller set rol = 'bayi', musteri_id = $2 where id = $1`, [bayi, bayiMusteri]);
  await b.q(`insert into kurlar (tarih, para, eur_karsiligi) values ('2026-01-01', 'TRY', 50), ('2026-01-01', 'USD', 1.10)`);
  const tedarikci = (await b.tek(`insert into tedarikciler (ad) values ('Gizli Tedarikçi A.Ş.') returning id`)).id;
  const kategori = (await b.tek(`insert into kategoriler (ad_tr, ad_sq) values ('Aksesuar', 'Aksesorë') returning id`)).id;
  const urun = async (ad: string, fiyat = 30, aktif = true) => {
    const u = (await b.tek(`insert into urunler (ad_tr, ad_sq, kategori_id, liste_fiyat_eur) values ($1, $1, $2, $3) returning id`, [ad, kategori, fiyat])).id;
    if (aktif) {
      const m = (await b.tek(`insert into medya (urun_id, tur, yol) values ($1, 'ham', $2) returning id`, [u, `urunler/${u}/ham.jpg`])).id;
      await b.q(`update urunler set ana_gorsel_id = $2, aktif = true where id = $1`, [u, m]);
    }
    return u as string;
  };
  return { yonetici, ortak, bayi, bayiMusteri, digerBayiMusteri, tedarikci, kategori, urun };
}

export async function stok(b: Baglanti, urun: string) {
  return b.tek<{ depo: number; konsinye: number; toplam: number; ortalama_maliyet_eur: string | null }>(
    `select depo, konsinye, toplam, ortalama_maliyet_eur from stok_durumu where urun_id = $1`, [urun]);
}
