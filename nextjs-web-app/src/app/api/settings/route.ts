import { listNotificationSettings } from "@/db/queries/notification-settings";

export const dynamic = "force-dynamic";

export async function GET() {
  const rows = await listNotificationSettings();
  return Response.json(rows);
}
