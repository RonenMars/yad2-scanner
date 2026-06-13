import { eq } from "drizzle-orm";
import { db } from "../client";
import { scanSettings } from "../schema.app";

export type ScanSettings = typeof scanSettings.$inferSelect;
export type ScanSettingsPatch = Partial<Omit<ScanSettings, "id" | "updatedAt">>;

const DEFAULTS: Omit<ScanSettings, "id" | "updatedAt"> = {
  priceMin: 6000,
  priceMax: 9000,
  roomsMin: 4,
  roomsMax: 5,
  area: 8,
  requireBalcony: true,
  requireShelter: true,
  requireWarehouse: true,
  requiredFeatures: [],
  quietStart: "23:30",
  quietEnd: "08:30",
  scanIntervalMinutes: 180,
};

export async function getScanSettings(): Promise<ScanSettings> {
  const [row] = await db
    .select()
    .from(scanSettings)
    .where(eq(scanSettings.id, 1))
    .limit(1);
  return row ?? { id: 1, updatedAt: null, ...DEFAULTS };
}

export async function saveScanSettings(patch: ScanSettingsPatch): Promise<ScanSettings> {
  const now = new Date().toISOString();
  const [row] = await db
    .insert(scanSettings)
    .values({ id: 1, ...DEFAULTS, ...patch, updatedAt: now })
    .onConflictDoUpdate({
      target: scanSettings.id,
      set: { ...patch, updatedAt: now },
    })
    .returning();
  return row;
}
