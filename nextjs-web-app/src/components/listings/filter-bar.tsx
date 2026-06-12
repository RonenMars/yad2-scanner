"use client";

import { useState } from "react";

import { FEATURE_COLUMNS, type AmenityKey } from "@/lib/features";
import { STATUS_OPTIONS, type ListingStatus } from "@/lib/listing-status";
import type { FilterFacets, ListingFilters } from "@/lib/types";
import { HE } from "@/locales/he";

const AMENITY_CHIPS = FEATURE_COLUMNS.filter((c) => c.key !== "mamad");

export const FilterBar = ({
  filters,
  facets,
  onChange,
  total,
  hasMore,
  loading,
}: {
  filters: ListingFilters;
  facets: FilterFacets;
  onChange: (next: ListingFilters) => void;
  total: number;
  hasMore: boolean;
  loading: boolean;
}) => {
  const patch = (p: Partial<ListingFilters>) => onChange({ ...filters, ...p });

  const toggleAmenity = (key: AmenityKey) => {
    const set = new Set(filters.amenities ?? []);
    if (set.has(key)) set.delete(key);
    else set.add(key);
    patch({ amenities: set.size ? [...set] : undefined });
  };

  const toggleStatus = (value: ListingStatus) => {
    const set = new Set(filters.status ?? []);
    if (set.has(value)) set.delete(value);
    else set.add(value);
    patch({ status: set.size ? [...set] : undefined });
  };

  // Clearing resets filters but stays on the current active/removed tab —
  // the view mode is navigation, not a filter.
  const clear = () => onChange(filters.removed ? { removed: true } : {});
  const activeCount =
    [
      filters.city,
      filters.neighborhood,
      filters.propertyType,
      filters.minPrice,
      filters.maxPrice,
      filters.minRooms,
      filters.maxRooms,
      filters.minSqm,
      filters.maxSqm,
      filters.mamad || undefined,
    ].filter((v) => v != null).length +
    (filters.amenities?.length ?? 0) +
    (filters.status?.length ?? 0);
  const active = activeCount > 0;

  const [open, setOpen] = useState(false);

  return (
    <section className="rounded-lg border border-border bg-surface shadow-sm">
      <button
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-start"
        onClick={() => setOpen((o) => !o)}
        type="button"
      >
        <span className="flex items-center gap-2 text-sm font-medium text-muted">
          <span className="flex items-center gap-1">
            <svg
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 translate-y-px"
              viewBox="0 0 16 16"
            >
              <line
                stroke="currentColor"
                strokeLinecap="round"
                strokeWidth="2"
                x1="3"
                x2="13"
                y1="8"
                y2="8"
              />
              {!open ? <line
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeWidth="2"
                  x1="8"
                  x2="8"
                  y1="3"
                  y2="13"
                /> : null}
            </svg>
            {HE.filter.heading}
          </span>
          {activeCount > 0 ? <span className="relative">
              <span className="rounded-full bg-accent px-2 py-0.5 text-xs text-accent-fg">
                {activeCount}
              </span>
              {active ? <span
                  aria-label={HE.filter.clearFilter}
                  className="absolute top-1/2 -translate-y-[42%] right-full -translate-x-1 me-1 cursor-pointer rounded-full p-0.5 text-muted transition-colors hover:text-foreground"
                  onClick={(e) => { e.stopPropagation(); clear(); }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.stopPropagation();
                      e.preventDefault();
                      clear();
                    }
                  }}
                  role="button"
                  tabIndex={0}
                >
                  <svg aria-hidden="true" className="h-3 w-3" viewBox="0 0 16 16">
                    <line stroke="currentColor" strokeLinecap="round" strokeWidth="2" x1="4" x2="12" y1="4" y2="12" />
                    <line stroke="currentColor" strokeLinecap="round" strokeWidth="2" x1="12" x2="4" y1="4" y2="12" />
                  </svg>
                </span> : null}
            </span> : null}
        </span>
        <span className="text-xs text-muted">
          {loading ? HE.filter.loading : HE.filter.results(total, hasMore)}
        </span>
      </button>

      {open ? <div className="border-t border-border p-4">
          <div className="flex flex-wrap items-end gap-3">
        <Select
          label={HE.columns.city}
          onChange={(v) => patch({ city: v || undefined })}
          options={facets.cities}
          value={filters.city ?? ""}
        />
        <Select
          label={HE.columns.neighborhood}
          onChange={(v) => patch({ neighborhood: v || undefined })}
          options={facets.neighborhoods}
          value={filters.neighborhood ?? ""}
        />
        <Select
          label={HE.filter.propertyType}
          onChange={(v) => patch({ propertyType: v || undefined })}
          options={facets.propertyTypes}
          value={filters.propertyType ?? ""}
        />
        <Range
          label={HE.columns.price}
          max={filters.maxPrice}
          min={filters.minPrice}
          onMax={(v) => patch({ maxPrice: v })}
          onMin={(v) => patch({ minPrice: v })}
        />
        <Range
          label={HE.columns.rooms}
          max={filters.maxRooms}
          min={filters.minRooms}
          onMax={(v) => patch({ maxRooms: v })}
          onMin={(v) => patch({ minRooms: v })}
          step={0.5}
        />
        <Range
          label={HE.columns.sqm}
          max={filters.maxSqm}
          min={filters.minSqm}
          onMax={(v) => patch({ maxSqm: v })}
          onMin={(v) => patch({ minSqm: v })}
        />

        <label className="flex cursor-pointer items-center gap-2 rounded-md border border-emerald-800 bg-emerald-950/50 px-3 py-2 text-sm font-medium text-emerald-400">
          <input
            checked={Boolean(filters.mamad)}
            className="h-4 w-4 accent-emerald-500"
            onChange={(e) => patch({ mamad: e.target.checked || undefined })}
            type="checkbox"
          />
          {HE.columns.mamad}
        </label>

        {active ? <button
            className="ms-auto rounded-md border border-border px-3 py-2 text-sm text-muted hover:bg-surface-raised transition-colors"
            onClick={clear}
            type="button"
          >
            {HE.filter.clearFilter}
          </button> : null}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {AMENITY_CHIPS.map((c) => {
          const on = filters.amenities?.includes(c.key) ?? false;
          return (
            <button
              className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                on
                  ? "border-accent bg-accent text-accent-fg"
                  : "border-border bg-surface text-muted hover:border-border-strong"
              }`}
              key={c.key}
              onClick={() => toggleAmenity(c.key)}
              type="button"
            >
              {c.label}
            </button>
          );
        })}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted">{HE.filter.trackingStatus}</span>
            {STATUS_OPTIONS.map((o) => {
              const on = filters.status?.includes(o.value) ?? false;
              return (
                <button
                  className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                    on
                      ? `${o.chipClass} ring-1 ring-border-strong`
                      : "border-border bg-surface text-muted hover:border-border-strong"
                  }`}
                  key={o.value}
                  onClick={() => toggleStatus(o.value)}
                  type="button"
                >
                  {o.label}
                </button>
              );
            })}
          </div>
        </div> : null}
    </section>
  );
}

const Select = ({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
}) => {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted">
      {label}
      <select
        className="min-w-36 rounded-md border border-border bg-surface-raised px-2 py-1.5 text-sm text-foreground"
        onChange={(e) => onChange(e.target.value)}
        value={value}
      >
        <option value="">{HE.filter.all}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

const Range = ({
  label,
  min,
  max,
  step,
  onMin,
  onMax,
}: {
  label: string;
  min?: number;
  max?: number;
  step?: number;
  onMin: (v: number | undefined) => void;
  onMax: (v: number | undefined) => void;
}) => {
  return (
    <div className="flex flex-col gap-1 text-xs text-muted">
      {label}
      <div className="flex items-center gap-1">
        <NumberInput onCommit={onMin} placeholder={HE.filter.rangeFrom} step={step} value={min} />
        <span className="text-faint">–</span>
        <NumberInput onCommit={onMax} placeholder={HE.filter.rangeTo} step={step} value={max} />
      </div>
    </div>
  );
}

/** Number field that commits on blur / Enter to avoid refetch-per-keystroke. */
const NumberInput = ({
  value,
  step,
  placeholder,
  onCommit,
}: {
  value?: number;
  step?: number;
  placeholder?: string;
  onCommit: (v: number | undefined) => void;
}) => {
  const [draft, setDraft] = useState(value?.toString() ?? "");
  // Re-sync the draft when the committed value changes externally (e.g. clear),
  // adjusting state during render rather than in an effect (no cascading render).
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    setDraft(value?.toString() ?? "");
  }

  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed === "") return onCommit(undefined);
    const n = Number(trimmed);
    onCommit(Number.isFinite(n) ? n : undefined);
  };

  return (
    <input
      className="w-20 rounded-md border border-border bg-surface-raised px-2 py-1.5 text-sm text-foreground placeholder:text-faint"
      inputMode="numeric"
      onBlur={commit}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      placeholder={placeholder}
      step={step}
      type="number"
      value={draft}
    />
  );
}
