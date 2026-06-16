"use client";

import Image from "next/image";
import { useRef, useState } from "react";

import { HE } from "@/locales/he";

interface ListingGalleryProps {
  images: string[];
  address?: string | null;
  thumbnailUrl?: string | null;
}

export function ListingGallery({ images, address, thumbnailUrl }: ListingGalleryProps) {
  const allImages = images.length > 0 ? images : thumbnailUrl ? [thumbnailUrl] : [];
  const [active, setActive] = useState(0);
  const touchStartX = useRef<number | null>(null);

  if (allImages.length === 0) return null;

  const current = allImages[active];

  return (
    <div className="space-y-2">
      <div
        className="relative h-56 w-full overflow-hidden rounded-lg bg-surface-raised"
        onTouchEnd={(e) => {
          if (touchStartX.current === null || allImages.length <= 1) return;
          const dx = e.changedTouches[0].clientX - touchStartX.current;
          if (Math.abs(dx) < 40) return;
          // RTL: swipe right = next, swipe left = previous
          setActive((p) => dx > 0 ? (p + 1) % allImages.length : (p - 1 + allImages.length) % allImages.length);
          touchStartX.current = null;
        }}
        onTouchStart={(e) => { touchStartX.current = e.touches[0].clientX; }}
      >
        <Image
          key={current}
          alt={address ?? HE.detail.propertyPhoto}
          className="object-cover"
          fill
          referrerPolicy="no-referrer"
          sizes="(max-width: 640px) 100vw, 672px"
          src={current}
          unoptimized
        />
        {allImages.length > 1 ? (
          <>
            <button
              aria-label="תמונה הבאה"
              className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 px-2 py-1 text-white hover:bg-black/70"
              onClick={() => setActive((p) => (p + 1) % allImages.length)}
            >
              ›
            </button>
            <button
              aria-label="תמונה קודמת"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 px-2 py-1 text-white hover:bg-black/70"
              onClick={() => setActive((p) => (p - 1 + allImages.length) % allImages.length)}
            >
              ‹
            </button>
            <span className="absolute bottom-2 right-2 rounded bg-black/50 px-1.5 py-0.5 text-xs text-white">
              {active + 1} / {allImages.length}
            </span>
          </>
        ) : null}
      </div>

      {allImages.length > 1 ? (
        <div className="flex gap-1.5 overflow-x-auto [&::-webkit-scrollbar]:hidden" style={{ scrollbarWidth: "none" }}>
          {allImages.map((url, i) => (
            <button
              className={`relative h-14 w-20 flex-none overflow-hidden rounded border-2 transition-colors ${
                i === active ? "border-accent" : "border-transparent opacity-60 hover:opacity-90"
              }`}
              key={url}
              onClick={() => setActive(i)}
            >
              <Image
                alt=""
                className="object-cover"
                fill
                referrerPolicy="no-referrer"
                sizes="80px"
                src={url}
                unoptimized
              />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
