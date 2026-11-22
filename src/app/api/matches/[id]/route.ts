import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { getMatchDetail } from "@/lib/queries";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-zA-Z]{1,64}$/.test(id)) return NextResponse.json({ error: "잘못된 매치 ID" }, { status: 400 });

  const detail = await getMatchDetail(getPool(), id);
  if (!detail) return NextResponse.json({ error: "매치를 찾을 수 없습니다" }, { status: 404 });
  return NextResponse.json(detail);
}
