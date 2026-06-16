import {
  getNotificationSettings,
  upsertNotificationSettings,
  VALID_PRESETS,
} from "@/db/queries/notification-settings";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ chat_id: string }> }
) {
  const { chat_id } = await params;
  const row = await getNotificationSettings(chat_id);
  if (!row) return Response.json({ error: "chat_id not found" }, { status: 404 });
  return Response.json(row);
}

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ chat_id: string }> }
) {
  const { chat_id } = await params;
  const body = await req.json().catch(() => ({}));

  if (body.schedule_preset !== undefined && !VALID_PRESETS.has(body.schedule_preset)) {
    return Response.json(
      { error: `Invalid schedule_preset. Valid values: ${[...VALID_PRESETS].sort().join(", ")}` },
      { status: 422 }
    );
  }

  const updated = await upsertNotificationSettings(chat_id, {
    muted: typeof body.muted === "boolean" ? body.muted : undefined,
    schedule_preset: typeof body.schedule_preset === "string" ? body.schedule_preset : undefined,
  });
  return Response.json(updated);
}
