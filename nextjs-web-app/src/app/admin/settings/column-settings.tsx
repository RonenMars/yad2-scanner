"use client";

import { useState } from "react";

import { ColumnManager } from "@/components/listings/column-manager";
import { DESKTOP_COLS, MOBILE_FIELDS, useColumnPrefs, type ColPref } from "@/hooks/use-column-prefs";
import { HE } from "@/locales/he";

const SECTION_HEADING =
  "text-xs font-semibold uppercase tracking-wide text-muted border-b border-border pb-1";

function useSavedIndicator() {
  const [saved, setSaved] = useState(false);
  const flash = () => {
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };
  return { saved, flash };
}

export function ColumnSettings() {
  const { prefs, setDesktop, setMobile } = useColumnPrefs();
  const { saved: deskSaved, flash: flashDesk } = useSavedIndicator();
  const { saved: mobSaved, flash: flashMob } = useSavedIndicator();

  function handleDesktop(next: ColPref[]) {
    setDesktop(next);
    flashDesk();
  }

  function handleMobile(next: ColPref[]) {
    setMobile(next);
    flashMob();
  }

  return (
    <div className="space-y-10">
      {/* Desktop columns */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className={SECTION_HEADING}>{HE.columnManager.desktopSection}</h2>
          {deskSaved ? (
            <span className="text-xs text-muted">{HE.columnManager.saved}</span>
          ) : null}
        </div>
        <p className="text-xs text-faint">{HE.columnManager.desktopHint}</p>
        <ColumnManager defs={DESKTOP_COLS} onChange={handleDesktop} prefs={prefs.desktop} />
      </section>

      {/* Mobile accordion fields */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className={SECTION_HEADING}>{HE.columnManager.mobileSection}</h2>
          {mobSaved ? (
            <span className="text-xs text-muted">{HE.columnManager.saved}</span>
          ) : null}
        </div>
        <p className="text-xs text-faint">{HE.columnManager.mobileHint}</p>
        <ColumnManager defs={MOBILE_FIELDS} onChange={handleMobile} prefs={prefs.mobile} />
      </section>
    </div>
  );
}
