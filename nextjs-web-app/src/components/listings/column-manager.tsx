"use client";

import { useRef, useState } from "react";

import type { ColPref } from "@/hooks/use-column-prefs";
import { HE } from "@/locales/he";

interface ColDef {
  readonly id: string;
  readonly label: string;
  readonly pinned?: boolean;
}

interface Props {
  defs: readonly ColDef[];
  prefs: ColPref[];
  onChange: (next: ColPref[]) => void;
}

function buildList(defs: readonly ColDef[], prefs: ColPref[]) {
  const knownIds = new Set(defs.map((d) => d.id));
  const prefMap = new Map(prefs.map((p) => [p.id, p.visible]));
  // prefs order first (filtered to known), then any defs not yet in prefs
  const ordered = [
    ...prefs.filter((p) => knownIds.has(p.id)),
    ...defs.filter((d) => !prefMap.has(d.id)).map((d) => ({ id: d.id, visible: true })),
  ];
  return ordered.map((p) => ({
    ...(defs.find((d) => d.id === p.id) ?? { id: p.id, label: p.id }),
    visible: prefMap.get(p.id) ?? true,
  }));
}

export function ColumnManager({ defs, prefs, onChange }: Props) {
  const dragIndex = useRef<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  const items = buildList(defs, prefs);

  function toPrefs(list: typeof items): ColPref[] {
    return list.map((i) => ({ id: i.id, visible: i.visible }));
  }

  function toggle(id: string) {
    onChange(toPrefs(items.map((i) => (i.id === id ? { ...i, visible: !i.visible } : i))));
  }

  function onDragStart(e: React.DragEvent, index: number) {
    dragIndex.current = index;
    e.dataTransfer.effectAllowed = "move";
  }

  function onDragOver(e: React.DragEvent, index: number) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setOverIndex(index);
  }

  function onDrop(e: React.DragEvent, dropIndex: number) {
    e.preventDefault();
    const from = dragIndex.current;
    dragIndex.current = null;
    setOverIndex(null);
    if (from === null || from === dropIndex) return;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(dropIndex, 0, moved);
    onChange(toPrefs(next));
  }

  function onDragEnd() {
    dragIndex.current = null;
    setOverIndex(null);
  }

  return (
    <div className="space-y-0.5" role="list">
      {items.map((item, index) => (
        <div
          className={`flex items-center gap-2 rounded px-2 py-1.5 text-sm transition-colors select-none ${
            item.pinned ? "opacity-60" : "hover:bg-surface-raised"
          } ${overIndex === index ? "border-t-2 border-accent" : "border-t-2 border-transparent"}`}
          draggable={!item.pinned}
          key={item.id}
          onDragEnd={onDragEnd}
          onDragOver={(e) => {
            if (!item.pinned) onDragOver(e, index);
          }}
          onDragStart={(e) => {
            if (!item.pinned) onDragStart(e, index);
          }}
          onDrop={(e) => {
            if (!item.pinned) onDrop(e, index);
          }}
          role="listitem"
        >
          <span
            aria-hidden="true"
            className={`w-4 shrink-0 text-base leading-none text-muted ${
              item.pinned ? "invisible" : "cursor-grab"
            }`}
          >
            ⠿
          </span>
          <input
            checked={item.visible}
            className="h-4 w-4 shrink-0 cursor-pointer rounded border-border accent-accent"
            disabled={Boolean(item.pinned)}
            id={`cm-${item.id}`}
            onChange={() => {
              if (!item.pinned) toggle(item.id);
            }}
            type="checkbox"
          />
          <label
            className={`flex-1 ${item.pinned ? "cursor-default" : "cursor-pointer"}`}
            htmlFor={`cm-${item.id}`}
          >
            {item.label}
          </label>
          {item.pinned ? (
            <span className="text-xs text-faint">{HE.columnManager.alwaysVisible}</span>
          ) : null}
        </div>
      ))}
    </div>
  );
}
