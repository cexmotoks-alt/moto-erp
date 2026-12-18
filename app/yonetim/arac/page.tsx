import { redirect } from "next/navigation";

/** Araç stoğu ayrı bölüme taşındı: /arac */
export default function EskiArac() {
  redirect("/arac");
}
