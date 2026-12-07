import Link from "next/link";
import { SepetiBosalt } from "@/components/sepet";
import { MAGAZA_SOZLUK } from "@/lib/magaza-sozluk";
import { dilAl } from "../../bayi/dil";

export default async function SiparisAlindi({ searchParams }: { searchParams: Promise<{ kod?: string }> }) {
  const { kod } = await searchParams;
  const { dil } = await dilAl();
  const t = MAGAZA_SOZLUK[dil];
  return (
    <section className="kart mx-auto flex max-w-lg flex-col gap-3 text-center">
      <SepetiBosalt />
      <h1 className="sayfa-baslik">{t.tesekkur}</h1>
      {kod && /^PSP-\d+$/.test(kod) && <p>{t.siparisNo}: <strong className="font-mono">{kod}</strong></p>}
      <p className="alt-metin">{t.aranacak}</p>
      <Link href="/" className="btn btn-ikincil mx-auto w-fit">{t.alisveriseDevam}</Link>
    </section>
  );
}
