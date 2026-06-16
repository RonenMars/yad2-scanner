"use client";

import { useCallback, useEffect, useState } from "react";

export interface ColPref {
  id: string;
  visible: boolean;
}

export interface ColumnPrefs {
  desktop: ColPref[];
  mobile: ColPref[];
}

export const DESKTOP_COLS = [
  { id: "thumbnail", label: "תמונה", pinned: true },
  { id: "propertyType", label: "סוג" },
  { id: "rooms", label: "חדרים" },
  { id: "neighborhood", label: "שכונה" },
  { id: "addressShort", label: "כתובת" },
  { id: "address", label: "כתובת מלאה" },
  { id: "floor", label: "קומה" },
  { id: "sqm", label: 'מ"ר' },
  { id: "mamad", label: 'ממ"ד' },
  { id: "price", label: "מחיר", pinned: true },
  { id: "status", label: "סטטוס", pinned: true },
  { id: "comment", label: "הערות" },
  { id: "notifications", label: "תזכורות" },
  { id: "city", label: "עיר" },
] as const;

export const MOBILE_FIELDS = [
  { id: "propertyType", label: "סוג נכס" },
  { id: "floor", label: "קומה" },
  { id: "sqm", label: 'מ"ר' },
  { id: "mamad", label: 'ממ"ד' },
  { id: "comment", label: "הערה" },
  { id: "followUpAt", label: "תאריך מעקב" },
] as const;

export type MobileFieldId = (typeof MOBILE_FIELDS)[number]["id"];

const STORAGE_KEY = "yad2:column-prefs";
const DEFAULT_HIDDEN_DESKTOP = new Set(["address", "city"]);

function defaultPrefs(): ColumnPrefs {
  return {
    desktop: DESKTOP_COLS.map((c) => ({
      id: c.id,
      visible: !DEFAULT_HIDDEN_DESKTOP.has(c.id),
    })),
    mobile: MOBILE_FIELDS.map((f) => ({ id: f.id, visible: true })),
  };
}

function loadPrefs(): ColumnPrefs {
  if (typeof window === "undefined") return defaultPrefs();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as unknown;
      if (
        p &&
        typeof p === "object" &&
        Array.isArray((p as ColumnPrefs).desktop) &&
        Array.isArray((p as ColumnPrefs).mobile)
      ) {
        return p as ColumnPrefs;
      }
    }
  } catch {}
  return defaultPrefs();
}

export function useColumnPrefs() {
  const [prefs, setPrefs] = useState<ColumnPrefs>(defaultPrefs);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPrefs(loadPrefs());
  }, []);

  const setDesktop = useCallback((desktop: ColPref[]) => {
    setPrefs((prev) => {
      const next = { ...prev, desktop };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const setMobile = useCallback((mobile: ColPref[]) => {
    setPrefs((prev) => {
      const next = { ...prev, mobile };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  return { prefs, setDesktop, setMobile };
}
