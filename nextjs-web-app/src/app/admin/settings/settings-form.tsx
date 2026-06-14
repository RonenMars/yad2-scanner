"use client";

import { useState, useTransition } from "react";
import { saveScanSettingsAction } from "@/app/actions/scan-settings";
import type { ScanSettings } from "@/db/queries/scan-settings";
import { HE } from "@/locales/he";

const LABEL = "flex flex-col gap-1 text-xs text-muted";
const CONTROL =
  "rounded-md border border-border bg-surface-raised px-2 py-1.5 text-sm text-foreground w-full";
const CONTROL_NARROW =
  "rounded-md border border-border bg-surface-raised px-2 py-1.5 text-sm text-foreground w-28";
const SECTION_HEADING =
  "text-xs font-semibold uppercase tracking-wide text-muted border-b border-border pb-1";

export function SettingsForm({ settings }: { settings: ScanSettings }) {
  const [form, setForm] = useState(settings);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saved" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [isPending, startTransition] = useTransition();

  function set<K extends keyof ScanSettings>(key: K, value: ScanSettings[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setSaveStatus("idle");
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await saveScanSettingsAction({
        priceMin: form.priceMin,
        priceMax: form.priceMax,
        roomsMin: form.roomsMin,
        roomsMax: form.roomsMax,
        area: form.area,
        requireBalcony: form.requireBalcony,
        requireShelter: form.requireShelter,
        requireWarehouse: form.requireWarehouse,
        requiredFeatures: form.requiredFeatures,
        quietStart: form.quietStart,
        quietEnd: form.quietEnd,
        scanIntervalMinutes: form.scanIntervalMinutes,
      });
      if (res.ok) {
        setForm(res.settings);
        setSaveStatus("saved");
      } else {
        setErrorMsg(res.error);
        setSaveStatus("error");
      }
    });
  }

  const btnLabel = isPending
    ? HE.settings.saving
    : saveStatus === "saved"
      ? HE.settings.saved
      : HE.settings.save;

  return (
    <form className="space-y-8" onSubmit={handleSubmit}>
      {/* ── Search params ── */}
      <section className="space-y-5">
        <h2 className={SECTION_HEADING}>{HE.settings.searchSection}</h2>

        {/* Price range */}
        <div className={LABEL}>
          <span>{HE.settings.priceRange}</span>
          <div className="flex items-center gap-2">
            <input
              className={CONTROL_NARROW}
              dir="ltr"
              min={0}
              onChange={(e) => set("priceMin", +e.target.value)}
              type="number"
              value={form.priceMin}
            />
            <span className="text-muted">–</span>
            <input
              className={CONTROL_NARROW}
              dir="ltr"
              min={0}
              onChange={(e) => set("priceMax", +e.target.value)}
              type="number"
              value={form.priceMax}
            />
            <span className="text-muted text-sm">₪</span>
          </div>
        </div>

        {/* Rooms range */}
        <div className={LABEL}>
          <span>{HE.settings.rooms}</span>
          <div className="flex items-center gap-2">
            <input
              className={CONTROL_NARROW}
              dir="ltr"
              min={0}
              onChange={(e) => set("roomsMin", +e.target.value)}
              step={0.5}
              type="number"
              value={form.roomsMin}
            />
            <span className="text-muted">–</span>
            <input
              className={CONTROL_NARROW}
              dir="ltr"
              min={0}
              onChange={(e) => set("roomsMax", +e.target.value)}
              step={0.5}
              type="number"
              value={form.roomsMax}
            />
            <span className="text-muted text-sm">{HE.settings.roomsUnit}</span>
          </div>
        </div>

        {/* Area code */}
        <div className={LABEL}>
          <span>{HE.settings.areaCode}</span>
          <input
            className={CONTROL_NARROW}
            dir="ltr"
            min={1}
            onChange={(e) => set("area", +e.target.value)}
            type="number"
            value={form.area}
          />
        </div>

        {/* Amenity flags */}
        <div className="flex flex-col gap-2">
          <span className="text-xs text-muted">{HE.settings.amenities}</span>
          {(
            [
              ["requireBalcony", HE.settings.requireBalcony],
              ["requireShelter", HE.settings.requireShelter],
              ["requireWarehouse", HE.settings.requireWarehouse],
            ] as const
          ).map(([key, label]) => (
            <label className="flex items-center gap-2 text-sm cursor-pointer" key={key}>
              <input
                checked={form[key]}
                className="h-4 w-4 rounded border-border accent-accent"
                onChange={(e) => set(key, e.target.checked)}
                type="checkbox"
              />
              {label}
            </label>
          ))}
        </div>

        {/* Required features */}
        <div className={LABEL}>
          <span>{HE.settings.requiredFeatures}</span>
          <input
            className={CONTROL}
            onChange={(e) =>
              set(
                "requiredFeatures",
                e.target.value
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean)
              )
            }
            placeholder={HE.settings.requiredFeaturesPlaceholder}
            type="text"
            value={(form.requiredFeatures ?? []).join(", ")}
          />
          <p className="text-xs text-faint">{HE.settings.requiredFeaturesHint}</p>
        </div>
      </section>

      {/* ── Schedule ── */}
      <section className="space-y-5">
        <h2 className={SECTION_HEADING}>{HE.settings.scheduleSection}</h2>

        {/* Quiet hours */}
        <div className={LABEL}>
          <span>{HE.settings.quietHours}</span>
          <div className="flex items-center gap-2">
            <input
              className={CONTROL_NARROW}
              dir="ltr"
              onChange={(e) => set("quietStart", e.target.value)}
              type="time"
              value={form.quietStart}
            />
            <span className="text-muted">–</span>
            <input
              className={CONTROL_NARROW}
              dir="ltr"
              onChange={(e) => set("quietEnd", e.target.value)}
              type="time"
              value={form.quietEnd}
            />
          </div>
        </div>

        {/* Scan interval */}
        <div className={LABEL}>
          <span>{HE.settings.scanInterval}</span>
          <div className="flex items-center gap-2">
            <input
              className={CONTROL_NARROW}
              dir="ltr"
              min={1}
              onChange={(e) => set("scanIntervalMinutes", +e.target.value)}
              type="number"
              value={form.scanIntervalMinutes}
            />
            <span className="text-muted text-sm">{HE.settings.minutes}</span>
          </div>
          <p className="text-xs text-faint">{HE.settings.scanIntervalHint}</p>
        </div>
      </section>

      {/* ── Footer ── */}
      <div className="flex items-center gap-4 pt-2">
        <button
          className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-fg hover:bg-accent-hover transition-colors disabled:opacity-40"
          disabled={isPending}
          type="submit"
        >
          {btnLabel}
        </button>
        {saveStatus === "error" && (
          <span className="text-xs text-danger">{errorMsg || HE.settings.saveFailed}</span>
        )}
        {form.updatedAt && saveStatus !== "error" && (
          <span className="text-xs text-muted">
            {HE.settings.updatedAt(new Date(form.updatedAt).toLocaleString("he-IL"))}
          </span>
        )}
      </div>
    </form>
  );
}
