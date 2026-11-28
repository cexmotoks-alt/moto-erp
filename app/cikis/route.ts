import { NextResponse, type NextRequest } from "next/server";
import { supabase } from "@/lib/supabase/sunucu";

export async function POST(req: NextRequest) {
  const db = await supabase();
  await db.auth.signOut();
  return NextResponse.redirect(new URL("/giris", req.url), { status: 303 });
}
