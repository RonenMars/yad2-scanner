"use server";

import { revalidatePath } from "next/cache";
import { saveScanSettings, type ScanSettings, type ScanSettingsPatch } from "@/db/queries/scan-settings";

export type SaveResult =
  | { ok: true; settings: ScanSettings }
  | { ok: false; error: string };

export async function saveScanSettingsAction(patch: ScanSettingsPatch): Promise<SaveResult> {
  try {
    const settings = await saveScanSettings(patch);
    revalidatePath("/admin/settings");
    return { ok: true, settings };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}
