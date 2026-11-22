"use server";
// "동기화" 버튼: 이 유저·모드의 새 경기를 넥슨 API에서 받는다. 같은 유저·모드는 3분에 한 번만 실제로 호출한다.
import { revalidatePath } from "next/cache";
import { getPool } from "@/lib/db";
import { parseMode } from "@/lib/modes";
import { getNexon } from "@/lib/nexon-server";
import { resolveUser } from "@/lib/sync";

export interface SyncActionState {
  status: "idle" | "synced" | "cooldown" | "limit" | "error";
  message: string;
  nextSyncAt: string | null;
}

export async function syncUserAction(_previous: SyncActionState, formData: FormData): Promise<SyncActionState> {
  const nickname = String(formData.get("nickname") ?? "").trim();
  const mode = parseMode(String(formData.get("mode") ?? ""));
  if (nickname.length === 0 || nickname.length > 32) return { status: "error", message: "오류가 발생했습니다.", nextSyncAt: null };
  try {
    const result = await resolveUser(getPool(), getNexon(), nickname, mode.matchType);
    revalidatePath(`/users/${encodeURIComponent(nickname)}`);
    switch (result.status) {
      case "synced":
        return {
          status: "synced",
          message: result.inserted ? `새 경기 ${result.inserted}개를 불러왔습니다.` : "새 경기가 없습니다. 이미 최신입니다.",
          nextSyncAt: result.nextSyncAt ?? null,
        };
      case "cached":
        return { status: "cooldown", message: "방금 동기화했습니다. 잠시 뒤에 다시 시도하세요.", nextSyncAt: result.nextSyncAt ?? null };
      case "limit":
        return { status: "limit", message: "오늘 넥슨 API 호출 한도에 도달했습니다. 저장된 데이터를 보여 줍니다.", nextSyncAt: null };
      default:
        return { status: "error", message: "오류가 발생했습니다.", nextSyncAt: null };
    }
  } catch (error) {
    console.error(error);
    return { status: "error", message: "오류가 발생했습니다.", nextSyncAt: null };
  }
}
