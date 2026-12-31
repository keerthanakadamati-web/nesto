import {
  adminFsDeleteDoc,
  adminFsGetDoc,
  adminFsPatchDoc,
  adminFsQueryUntil,
  adminStorageDeleteObject,
} from "@/integrations/firebase/admin-rest.server";
import { buildExpiredAudioPatch } from "@/lib/chat";

/**
 * Deletes expired chat voice clips from Firebase Storage while keeping chat text,
 * sender identity, timestamp, and any saved speech transcript permanently in Firestore.
 * Bounded to once per UTC day via `chat_cleanup_runs/{YYYY-MM-DD}`.
 */
export async function runScheduledChatAudioCleanup(now = new Date()): Promise<{
  skipped?: boolean;
  deletedAudio: number;
  failed: number;
}> {
  const today = now.toISOString().slice(0, 10);
  const runDoc = await adminFsGetDoc(`chat_cleanup_runs/${today}`).catch(() => null);
  if (runDoc && runDoc["status"] === "completed") {
    return { skipped: true, deletedAudio: 0, failed: 0 };
  }

  const nowIso = now.toISOString();
  const expiredEntries = await adminFsQueryUntil("chat_audio_index", "expires_at", nowIso, 100).catch(() => []);
  let deletedAudio = 0;
  let failed = 0;

  for (const entry of expiredEntries) {
    if (entry["expired"] === true) continue;
    const msgPath = typeof entry["message_path"] === "string" ? entry["message_path"] : "";
    const storagePath = typeof entry["storage_path"] === "string" ? entry["storage_path"] : "";
    const indexId = typeof entry["id"] === "string" ? entry["id"] : "";
    if (!indexId) continue;

    try {
      if (storagePath) {
        await adminStorageDeleteObject(storagePath).catch(() => false);
      }
      if (msgPath) {
        await adminFsPatchDoc(msgPath, buildExpiredAudioPatch()).catch(() => {});
      }
      await adminFsDeleteDoc(`chat_audio_index/${indexId}`);
      deletedAudio += 1;
    } catch {
      failed += 1;
    }
  }

  await adminFsPatchDoc(`chat_cleanup_runs/${today}`, {
    run_date: today,
    completed_at: new Date().toISOString(),
    deleted_audio: deletedAudio,
    failed,
    status: failed === 0 ? "completed" : "partial",
  }).catch(() => {});

  return { deletedAudio, failed };
}
