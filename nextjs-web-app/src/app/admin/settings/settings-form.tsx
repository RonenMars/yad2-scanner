"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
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
const FIELD_ERROR = "text-xs text-danger mt-0.5";

const isHalfStep = (v: number) => Math.round(v * 2) === v * 2;

const schema = z
  .object({
    priceMin: z
      .number({ error: "חובה מספר" })
      .int("חייב להיות מספר שלם")
      .min(0, "חייב להיות 0 לפחות"),
    priceMax: z
      .number({ error: "חובה מספר" })
      .int("חייב להיות מספר שלם")
      .min(0, "חייב להיות 0 לפחות"),
    roomsMin: z
      .number({ error: "חובה מספר" })
      .min(0, "חייב להיות 0 לפחות")
      .refine(isHalfStep, "חייב להיות מכפלה של 0.5"),
    roomsMax: z
      .number({ error: "חובה מספר" })
      .min(0, "חייב להיות 0 לפחות")
      .refine(isHalfStep, "חייב להיות מכפלה של 0.5"),
    area: z
      .number({ error: "חובה מספר" })
      .int("חייב להיות מספר שלם")
      .min(1, "חייב להיות לפחות 1"),
    requireBalcony: z.boolean(),
    requireShelter: z.boolean(),
    requireWarehouse: z.boolean(),
    requiredFeatures: z.string(),
    quietStart: z.string().regex(/^\d{2}:\d{2}$/, "פורמט שעה לא תקין"),
    quietEnd: z.string().regex(/^\d{2}:\d{2}$/, "פורמט שעה לא תקין"),
    scanIntervalMinutes: z
      .number({ error: "חובה מספר" })
      .int("חייב להיות מספר שלם")
      .min(1, "חייב להיות לפחות 1"),
  })
  .superRefine((d, ctx) => {
    if (d.priceMin > d.priceMax) {
      ctx.addIssue({
        code: "custom",
        message: "מינימום לא יכול לעלות על מקסימום",
        path: ["priceMin"],
      });
    }
    if (d.roomsMin > d.roomsMax) {
      ctx.addIssue({
        code: "custom",
        message: "מינימום לא יכול לעלות על מקסימום",
        path: ["roomsMin"],
      });
    }
  });

type FormValues = z.infer<typeof schema>;

function toFormValues(s: ScanSettings): FormValues {
  return {
    priceMin: s.priceMin,
    priceMax: s.priceMax,
    roomsMin: s.roomsMin,
    roomsMax: s.roomsMax,
    area: s.area,
    requireBalcony: s.requireBalcony,
    requireShelter: s.requireShelter,
    requireWarehouse: s.requireWarehouse,
    requiredFeatures: (s.requiredFeatures ?? []).join(", "),
    quietStart: s.quietStart,
    quietEnd: s.quietEnd,
    scanIntervalMinutes: s.scanIntervalMinutes,
  };
}

export function SettingsForm({ settings }: { settings: ScanSettings }) {
  const [isPending, startTransition] = useTransition();
  const [saveStatus, setSaveStatus] = useState<"idle" | "saved" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [updatedAt, setUpdatedAt] = useState(settings.updatedAt);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: toFormValues(settings),
  });

  function onSubmit(data: FormValues) {
    setSaveStatus("idle");
    startTransition(async () => {
      const res = await saveScanSettingsAction({
        priceMin: data.priceMin,
        priceMax: data.priceMax,
        roomsMin: data.roomsMin,
        roomsMax: data.roomsMax,
        area: data.area,
        requireBalcony: data.requireBalcony,
        requireShelter: data.requireShelter,
        requireWarehouse: data.requireWarehouse,
        requiredFeatures: data.requiredFeatures
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        quietStart: data.quietStart,
        quietEnd: data.quietEnd,
        scanIntervalMinutes: data.scanIntervalMinutes,
      });
      if (res.ok) {
        reset(toFormValues(res.settings));
        setUpdatedAt(res.settings.updatedAt);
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
    <form className="space-y-8" onSubmit={handleSubmit(onSubmit)}>
      {/* ── Search params ── */}
      <section className="space-y-5">
        <h2 className={SECTION_HEADING}>{HE.settings.searchSection}</h2>

        {/* Price range */}
        <div className={LABEL}>
          <span>{HE.settings.priceRange}</span>
          <div className="flex items-center gap-2">
            <div className="flex flex-col">
              <input
                className={CONTROL_NARROW}
                dir="ltr"
                min={0}
                type="number"
                {...register("priceMin", { valueAsNumber: true })}
              />
              {errors.priceMin && (
                <span className={FIELD_ERROR}>{errors.priceMin.message}</span>
              )}
            </div>
            <span className="text-muted">–</span>
            <div className="flex flex-col">
              <input
                className={CONTROL_NARROW}
                dir="ltr"
                min={0}
                type="number"
                {...register("priceMax", { valueAsNumber: true })}
              />
              {errors.priceMax && (
                <span className={FIELD_ERROR}>{errors.priceMax.message}</span>
              )}
            </div>
            <span className="text-muted text-sm">₪</span>
          </div>
        </div>

        {/* Rooms range */}
        <div className={LABEL}>
          <span>{HE.settings.rooms}</span>
          <div className="flex items-center gap-2">
            <div className="flex flex-col">
              <input
                className={CONTROL_NARROW}
                dir="ltr"
                min={0}
                step={0.5}
                type="number"
                {...register("roomsMin", { valueAsNumber: true })}
              />
              {errors.roomsMin && (
                <span className={FIELD_ERROR}>{errors.roomsMin.message}</span>
              )}
            </div>
            <span className="text-muted">–</span>
            <div className="flex flex-col">
              <input
                className={CONTROL_NARROW}
                dir="ltr"
                min={0}
                step={0.5}
                type="number"
                {...register("roomsMax", { valueAsNumber: true })}
              />
              {errors.roomsMax && (
                <span className={FIELD_ERROR}>{errors.roomsMax.message}</span>
              )}
            </div>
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
            type="number"
            {...register("area", { valueAsNumber: true })}
          />
          {errors.area && <span className={FIELD_ERROR}>{errors.area.message}</span>}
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
                className="h-4 w-4 rounded border-border accent-accent"
                type="checkbox"
                {...register(key)}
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
            placeholder={HE.settings.requiredFeaturesPlaceholder}
            type="text"
            {...register("requiredFeatures")}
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
            <div className="flex flex-col">
              <input
                className={CONTROL_NARROW}
                dir="ltr"
                type="time"
                {...register("quietStart")}
              />
              {errors.quietStart && (
                <span className={FIELD_ERROR}>{errors.quietStart.message}</span>
              )}
            </div>
            <span className="text-muted">–</span>
            <div className="flex flex-col">
              <input
                className={CONTROL_NARROW}
                dir="ltr"
                type="time"
                {...register("quietEnd")}
              />
              {errors.quietEnd && (
                <span className={FIELD_ERROR}>{errors.quietEnd.message}</span>
              )}
            </div>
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
              type="number"
              {...register("scanIntervalMinutes", { valueAsNumber: true })}
            />
            <span className="text-muted text-sm">{HE.settings.minutes}</span>
          </div>
          {errors.scanIntervalMinutes && (
            <span className={FIELD_ERROR}>{errors.scanIntervalMinutes.message}</span>
          )}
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
        {updatedAt && saveStatus !== "error" && (
          <span className="text-xs text-muted">
            {HE.settings.updatedAt(new Date(updatedAt).toLocaleString("he-IL"))}
          </span>
        )}
      </div>
    </form>
  );
}
