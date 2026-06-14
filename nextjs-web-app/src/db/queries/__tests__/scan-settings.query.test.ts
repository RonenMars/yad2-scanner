import { beforeEach, describe, expect, it, vi } from "vitest";

// Must be hoisted so the import of @/db/client (which throws without DATABASE_URL)
// is replaced before any module that depends on it is loaded.
vi.mock("@/db/client", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
  },
}));

import { db } from "@/db/client";
import { getScanSettings, saveScanSettings } from "@/db/queries/scan-settings";

const mockDb = db as unknown as { select: ReturnType<typeof vi.fn>; insert: ReturnType<typeof vi.fn> };

// ---------------------------------------------------------------------------
// Chainable-mock helpers
// ---------------------------------------------------------------------------

function makeSelectChain(rows: unknown[]) {
  const limit = vi.fn().mockResolvedValue(rows);
  const where = vi.fn(() => ({ limit }));
  const from = vi.fn(() => ({ where }));
  return { from, where, limit };
}

function makeInsertChain(rows: unknown[]) {
  const returning = vi.fn().mockResolvedValue(rows);
  const onConflictDoUpdate = vi.fn(() => ({ returning }));
  const values = vi.fn(() => ({ onConflictDoUpdate }));
  return { values, onConflictDoUpdate, returning };
}

// ---------------------------------------------------------------------------
// getScanSettings
// ---------------------------------------------------------------------------

describe("getScanSettings", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns defaults with id=1 when DB returns no row", async () => {
    mockDb.select.mockReturnValue(makeSelectChain([]));

    const result = await getScanSettings();

    expect(result.id).toBe(1);
    expect(result.priceMin).toBe(6000);
    expect(result.priceMax).toBe(9000);
    expect(result.roomsMin).toBe(4);
    expect(result.roomsMax).toBe(5);
    expect(result.area).toBe(8);
    expect(result.requireBalcony).toBe(true);
    expect(result.requireShelter).toBe(true);
    expect(result.requireWarehouse).toBe(true);
    expect(result.requiredFeatures).toEqual([]);
    expect(result.quietStart).toBe("23:30");
    expect(result.quietEnd).toBe("08:30");
    expect(result.scanIntervalMinutes).toBe(180);
    expect(result.updatedAt).toBeNull();
  });

  it("returns the DB row when one exists", async () => {
    const dbRow = {
      id: 1,
      priceMin: 7000,
      priceMax: 10000,
      roomsMin: 3,
      roomsMax: 4.5,
      area: 3,
      requireBalcony: false,
      requireShelter: true,
      requireWarehouse: false,
      requiredFeatures: ["מרפסת"],
      quietStart: "22:00",
      quietEnd: "09:00",
      scanIntervalMinutes: 120,
      updatedAt: "2026-01-01T00:00:00Z",
    };
    mockDb.select.mockReturnValue(makeSelectChain([dbRow]));

    const result = await getScanSettings();

    expect(result).toEqual(dbRow);
  });
});

// ---------------------------------------------------------------------------
// saveScanSettings
// ---------------------------------------------------------------------------

describe("saveScanSettings", () => {
  beforeEach(() => vi.clearAllMocks());

  it("calls db.insert with onConflictDoUpdate and returns the saved row", async () => {
    const savedRow = {
      id: 1,
      priceMin: 7000,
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
      updatedAt: "2026-06-14T10:00:00Z",
    };
    const { values, onConflictDoUpdate } = makeInsertChain([savedRow]);
    mockDb.insert.mockReturnValue({ values });

    const result = await saveScanSettings({ priceMin: 7000 });

    expect(mockDb.insert).toHaveBeenCalledOnce();
    expect(onConflictDoUpdate).toHaveBeenCalledOnce();
    expect(result).toEqual(savedRow);
  });

  it("includes the patch values in the insert payload", async () => {
    const { values, onConflictDoUpdate } = makeInsertChain([
      { id: 1, priceMin: 8000, priceMax: 9000, roomsMin: 4, roomsMax: 5, area: 8, requireBalcony: true, requireShelter: true, requireWarehouse: true, requiredFeatures: [], quietStart: "23:30", quietEnd: "08:30", scanIntervalMinutes: 180, updatedAt: null },
    ]);
    mockDb.insert.mockReturnValue({ values });

    await saveScanSettings({ priceMin: 8000, scanIntervalMinutes: 60 });

    // onConflictDoUpdate set should contain the patched fields
    const [conflictArg] = onConflictDoUpdate.mock.calls[0] as unknown as [{ set: Record<string, unknown> }];
    expect(conflictArg.set).toMatchObject({
      priceMin: 8000,
      scanIntervalMinutes: 60,
    });
  });
});
