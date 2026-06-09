"use client";

import { useEffect } from "react";

import { HE } from "@/locales/he";

/** Slide-over panel driven by the parent's onClose callback. */
export const Drawer = ({
  children,
  onClose,
}: {
  children: React.ReactNode;
  onClose: () => void;
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50">
      <div
        aria-hidden
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
      />
      <div
        aria-modal="true"
        className="absolute inset-y-0 start-0 flex w-full max-w-lg flex-col bg-surface shadow-2xl"
        role="dialog"
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <span className="text-sm font-medium text-muted">
            {HE.drawer.title}
          </span>
          <button
            aria-label={HE.meta.close}
            className="rounded-md p-1 text-muted hover:bg-surface-raised hover:text-foreground transition-colors"
            onClick={onClose}
            type="button"
          >
            ✕
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}
