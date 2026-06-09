"use client";

import { useState } from "react";

import { FEATURE_COLUMNS, type AmenityKey } from "@/lib/features";
import { STATUS_OPTIONS, type ListingStatus } from "@/lib/listing-status";
import type { FilterFacets, ListingFilters } from "@/lib/types";
import { HE } from "@/locales/he";

const AMENITY_CHIPS = FEATURE_COLUMNS.filter((c) => c.key !== "mamad");

export function FilterBar({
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
}) {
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

  const clear = () => onChange({});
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
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-start"
      >
        <span className="flex items-center gap-2 text-sm font-medium text-muted">
          <span className="flex items-center gap-1">
            <svg
              viewBox="0 0 16 16"
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 translate-y-px"
            >
              <line
                x1="3"
                y1="8"
                x2="13"
                y2="8"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
              {!open && (
                <line
                  x1="8"
                  y1="3"
                  x2="8"
                  y2="13"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              )}
            </svg>
            {HE.filter.heading}
          </span>
          {activeCount > 0 && (
            <span className="relative">
              <span className="rounded-full bg-accent px-2 py-0.5 text-xs text-accent-fg">
                {activeCount}
              </span>
              {active && (
                <span
                  role="button"
                  tabIndex={0}
                  aria-label={HE.filter.clearFilter}
                  onClick={(e) => { e.stopPropagation(); clear(); }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.stopPropagation();
                      e.preventDefault();
                      clear();
                    }
                  }}
                  className="absolute top-1/2 -translate-y-[42%] right-full -translate-x-1 me-1 cursor-pointer rounded-full p-0.5 text-muted transition-colors hover:text-foreground"
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true" className="h-3 w-3">
                    <line x1="4" y1="4" x2="12" y2="12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    <line x1="12" y1="4" x2="4" y2="12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </span>
              )}
            </span>
          )}
        </span>
        <span className="text-xs text-muted">
          {loading ? HE.filter.loading : HE.filter.results(total, hasMore)}
        </span>
      </button>

      {open && (
        <div className="border-t border-border p-4">
          <div className="flex flex-wrap items-end gap-3">
        <Select
          label={HE.columns.city}
          value={filters.city ?? ""}
          options={facets.cities}
          onChange={(v) => patch({ city: v || undefined })}
        />
        <Select
          label={HE.columns.neighborhood}
          value={filters.neighborhood ?? ""}
          options={facets.neighborhoods}
          onChange={(v) => patch({ neighborhood: v || undefined })}
        />
        <Select
          label={HE.filter.propertyType}
          value={filters.propertyType ?? ""}
          options={facets.propertyTypes}
          onChange={(v) => patch({ propertyType: v || undefined })}
        />
        <Range
          label={HE.columns.price}
          min={filters.minPrice}
          max={filters.maxPrice}
          onMin={(v) => patch({ minPrice: v })}
          onMax={(v) => patch({ maxPrice: v })}
        />
        <Range
          label={HE.columns.rooms}
          step={0.5}
          min={filters.minRooms}
          max={filters.maxRooms}
          onMin={(v) => patch({ minRooms: v })}
          onMax={(v) => patch({ maxRooms: v })}
        />
        <Range
          label={HE.columns.sqm}
          min={filters.minSqm}
          max={filters.maxSqm}
          onMin={(v) => patch({ minSqm: v })}
          onMax={(v) => patch({ maxSqm: v })}
        />

        <label className="flex cursor-pointer items-center gap-2 rounded-md border border-emerald-800 bg-emerald-950/50 px-3 py-2 text-sm font-medium text-emerald-400">
          <input
            type="checkbox"
            className="h-4 w-4 accent-emerald-500"
            checked={Boolean(filters.mamad)}
            onChange={(e) => patch({ mamad: e.target.checked || undefined })}
          />
          {HE.columns.mamad}
        </label>

        {active && (
          <button
            type="button"
            onClick={clear}
            className="ms-auto rounded-md border border-border px-3 py-2 text-sm text-muted hover:bg-surface-raised transition-colors"
          >
            {HE.filter.clearFilter}
          </button>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {AMENITY_CHIPS.map((c) => {
          const on = filters.amenities?.includes(c.key) ?? false;
          return (
            <button
              key={c.key}
              type="button"
              onClick={() => toggleAmenity(c.key)}
              className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                on
                  ? "border-accent bg-accent text-accent-fg"
                  : "border-border bg-surface text-muted hover:border-border-strong"
              }`}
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
                  key={o.value}
                  type="button"
                  onClick={() => toggleStatus(o.value)}
                  className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                    on
                      ? `${o.chipClass} ring-1 ring-border-strong`
                      : "border-border bg-surface text-muted hover:border-border-strong"
                  }`}
                >
                  {o.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

function Select({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-w-36 rounded-md border border-border bg-surface-raised px-2 py-1.5 text-sm text-foreground"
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

function Range({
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
}) {
  return (
    <div className="flex flex-col gap-1 text-xs text-muted">
      {label}
      <div className="flex items-center gap-1">
        <NumberInput value={min} step={step} placeholder={HE.filter.rangeFrom} onCommit={onMin} />
        <span className="text-faint">–</span>
        <NumberInput value={max} step={step} placeholder={HE.filter.rangeTo} onCommit={onMax} />
      </div>
    </div>
  );
}

/** Number field that commits on blur / Enter to avoid refetch-per-keystroke. */
function NumberInput({
  value,
  step,
  placeholder,
  onCommit,
}: {
  value?: number;
  step?: number;
  placeholder?: string;
  onCommit: (v: number | undefined) => void;
}) {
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
      type="number"
      inputMode="numeric"
      step={step}
      value={draft}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      className="w-20 rounded-md border border-border bg-surface-raised px-2 py-1.5 text-sm text-foreground placeholder:text-faint"
    />
  );
}
