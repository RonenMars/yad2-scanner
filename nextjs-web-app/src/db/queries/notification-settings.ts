import { sql } from "drizzle-orm";
import { db } from "@/db/client";

export type NotificationSettings = {
  chat_id: string;
  muted: boolean;
  schedule_preset: string;
  updated_at: string | null;
};

export const VALID_PRESETS = new Set(["always", "daytime", "business", "evening", "default"]);

export async function listNotificationSettings(): Promise<NotificationSettings[]> {
  const rows = await db.execute(
    sql`SELECT chat_id, muted, schedule_preset, updated_at FROM notification_settings ORDER BY chat_id`
  );
  return rows.rows as NotificationSettings[];
}

export async function getNotificationSettings(chatId: string): Promise<NotificationSettings | null> {
  const rows = await db.execute(
    sql`SELECT chat_id, muted, schedule_preset, updated_at FROM notification_settings WHERE chat_id = ${chatId}`
  );
  return (rows.rows[0] as NotificationSettings) ?? null;
}

export async function upsertNotificationSettings(
  chatId: string,
  patch: { muted?: boolean; schedule_preset?: string }
): Promise<NotificationSettings> {
  const rows = await db.execute(
    sql`INSERT INTO notification_settings (chat_id, muted, schedule_preset)
        VALUES (${chatId}, ${patch.muted ?? false}, ${patch.schedule_preset ?? "default"})
        ON CONFLICT (chat_id) DO UPDATE SET
          muted            = COALESCE(${patch.muted ?? null}, notification_settings.muted),
          schedule_preset  = COALESCE(${patch.schedule_preset ?? null}, notification_settings.schedule_preset),
          updated_at       = NOW()
        RETURNING chat_id, muted, schedule_preset, updated_at`
  );
  return rows.rows[0] as NotificationSettings;
}
