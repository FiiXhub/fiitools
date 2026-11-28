import { NextResponse } from "next/server";
import { getServiceSupabaseClient } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const supabase = getServiceSupabaseClient();
    const { data, error } = await supabase
      .from("builds")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ builds: data || [], source: "supabase" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gagal memuat riwayat build.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
