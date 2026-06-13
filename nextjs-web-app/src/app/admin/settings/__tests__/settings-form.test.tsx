import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { HE } from "@/locales/he";
import type { ScanSettings } from "@/db/queries/scan-settings";
import { SettingsForm } from "../settings-form";

// ---- mock the server action ------------------------------------------------
vi.mock("@/app/actions/scan-settings", () => ({
  saveScanSettingsAction: vi.fn(),
}));

import { saveScanSettingsAction } from "@/app/actions/scan-settings";
const mockSave = vi.mocked(saveScanSettingsAction);

// ---- helpers ---------------------------------------------------------------

const initialSettings: ScanSettings = {
  id: 1,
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
  updatedAt: null,
};

function setup() {
  return {
    user: userEvent.setup(),
    ...render(<SettingsForm settings={initialSettings} />),
  };
}

// ---- tests -----------------------------------------------------------------

describe("SettingsForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("renders Hebrew labels", () => {
    it("shows all field section and input labels", () => {
      setup();

      expect(screen.getByText(HE.settings.priceRange)).toBeInTheDocument();
      expect(screen.getByText(HE.settings.rooms)).toBeInTheDocument();
      expect(screen.getByText(HE.settings.areaCode)).toBeInTheDocument();
      expect(screen.getByText(HE.settings.amenities)).toBeInTheDocument();
      expect(screen.getByText(HE.settings.requireBalcony)).toBeInTheDocument();
      expect(screen.getByText(HE.settings.requireShelter)).toBeInTheDocument();
      expect(screen.getByText(HE.settings.requireWarehouse)).toBeInTheDocument();
      expect(screen.getByText(HE.settings.quietHours)).toBeInTheDocument();
      expect(screen.getByText(HE.settings.scanInterval)).toBeInTheDocument();
    });
  });

  describe("scan_interval_minutes field", () => {
    it("renders the Windows Scheduler hint text", () => {
      setup();
      expect(screen.getByText(HE.settings.scanIntervalHint)).toBeInTheDocument();
    });
  });

  describe("price min input", () => {
    it("updates the displayed value when changed", async () => {
      const { user } = setup();
      const input = screen.getByDisplayValue(String(initialSettings.priceMin));

      await user.clear(input);
      await user.type(input, "7000");

      expect(input).toHaveValue(7000);
    });
  });

  describe("submit behavior", () => {
    it("calls saveScanSettingsAction with the current form values", async () => {
      mockSave.mockResolvedValue({ ok: true, settings: initialSettings });
      const { user } = setup();

      await user.click(screen.getByRole("button", { name: HE.settings.save }));

      expect(mockSave).toHaveBeenCalledOnce();
      expect(mockSave).toHaveBeenCalledWith(
        expect.objectContaining({
          priceMin: initialSettings.priceMin,
          priceMax: initialSettings.priceMax,
          roomsMin: initialSettings.roomsMin,
          roomsMax: initialSettings.roomsMax,
          area: initialSettings.area,
          requireBalcony: initialSettings.requireBalcony,
          quietStart: initialSettings.quietStart,
          quietEnd: initialSettings.quietEnd,
          scanIntervalMinutes: initialSettings.scanIntervalMinutes,
        })
      );
    });

    it("shows נשמר ✓ after a successful save", async () => {
      mockSave.mockResolvedValue({ ok: true, settings: initialSettings });
      const { user } = setup();

      await user.click(screen.getByRole("button", { name: HE.settings.save }));

      expect(
        await screen.findByRole("button", { name: HE.settings.saved })
      ).toBeInTheDocument();
    });

    it("shows שומר… and disables button while action is pending", async () => {
      let resolve!: (v: Awaited<ReturnType<typeof saveScanSettingsAction>>) => void;
      const deferred = new Promise<Awaited<ReturnType<typeof saveScanSettingsAction>>>(
        (r) => { resolve = r; }
      );
      mockSave.mockReturnValue(deferred);

      const { user } = setup();
      const button = screen.getByRole("button", { name: HE.settings.save });

      // Start the click but don't await so the transition stays in-flight
      const pending = user.click(button);

      await waitFor(() => {
        expect(screen.getByRole("button")).toHaveTextContent(HE.settings.saving);
        expect(screen.getByRole("button")).toBeDisabled();
      });

      await act(async () => { resolve({ ok: true, settings: initialSettings }); });
      await pending;

      expect(screen.getByRole("button")).toHaveTextContent(HE.settings.saved);
    });

    it("shows error message on failure", async () => {
      mockSave.mockResolvedValue({ ok: false, error: "שגיאת שרת" });
      const { user } = setup();

      await user.click(screen.getByRole("button", { name: HE.settings.save }));

      expect(await screen.findByText("שגיאת שרת")).toBeInTheDocument();
    });

    it("shows default error text when error is empty string", async () => {
      mockSave.mockResolvedValue({ ok: false, error: "" });
      const { user } = setup();

      await user.click(screen.getByRole("button", { name: HE.settings.save }));

      expect(await screen.findByText(HE.settings.saveFailed)).toBeInTheDocument();
    });
  });
});
