"use client";

import {
	createColumnHelper,
	flexRender,
	getCoreRowModel,
	useReactTable,
	type ColumnDef,
	type ColumnOrderState,
	type SortingState,
	type VisibilityState,
} from "@tanstack/react-table";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type RefObject } from "react";

import { ListingActionLinks } from "@/components/listings/listing-action-links";
import { MetaPopover } from "@/components/listings/meta-popover";
import { NotificationPopover } from "@/components/listings/notification-popover";
import { StatusCell } from "@/components/listings/status-cell";
import { ListingGallery } from "@/components/listing-detail/listing-gallery";
import {
	formatNumber,
	formatPrice,
	formatRooms,
	formatSqm,
} from "@/lib/format";
import { HE } from "@/locales/he";
import type { ColPref, MobileFieldId } from "@/hooks/use-column-prefs";
import type { Listing, ListingSort, SortField } from "@/lib/types";

// ─── Sort/filter progress bar ────────────────────────────────────────────────
const FILL_MS = 0;

const SortProgressBar = ({ active }: { active: boolean }) => {
	// Initialize from current prop so an in-progress fetch on mount is visible.
	const [show, setShow] = useState(active);
	const [filled, setFilled] = useState(false);
	const startRef = useRef(0);
	const rafRef = useRef(0);

	useEffect(() => {
		if (active) {
			startRef.current = Date.now();
			// eslint-disable-next-line react-hooks/set-state-in-effect
			setShow(true);
			 
			setFilled(false);
			// Double RAF: let the browser paint scaleX(0) before the transition
			// to scaleX(1) begins — avoids Chrome skipping straight to the end state.
			rafRef.current = requestAnimationFrame(() =>
				requestAnimationFrame(() => setFilled(true))
			);
			return () => cancelAnimationFrame(rafRef.current);
		}
		// Fetch done — snap to full in case the RAF hadn't fired yet.
		cancelAnimationFrame(rafRef.current);
		setFilled(true);
		const elapsed = Date.now() - startRef.current;
		const remaining = Math.max(0, FILL_MS - elapsed);
		const t = setTimeout(() => {
			setShow(false);
			setFilled(false);
		}, remaining);
		return () => clearTimeout(t);
	}, [active]);

	if (!show) return null;

	return (
		<div className="absolute inset-x-0 top-0 z-10 h-0.5">
			<div
				className="h-full w-full origin-right bg-cyan-300"
				style={{
					transform: filled ? "scaleX(1)" : "scaleX(0)",
					transition: filled ? `transform ${FILL_MS}ms ease-out` : "none",
				}}
			/>
		</div>
	);
}

// ─── TanStack Table column meta augmentation ─────────────────────────────────
declare module "@tanstack/react-table" {
	// eslint-disable-next-line @typescript-eslint/no-unused-vars
	interface ColumnMeta<TData, TValue> {
		align?: "start" | "end" | "center";
	}
}

const ROW_HEIGHT = 56;
const col = createColumnHelper<Listing>();

function galleryThumb(images: string[]): string | null {
	const url = images[0];
	if (!url) return null;
	const sep = url.includes("?") ? "&" : "?";
	return `${url}${sep}w=120&h=90&fit=crop&auto=format`;
}

// Columns defined right-to-left (first = rightmost under dir="rtl").
// enableSorting: true only for columns that match a server SortField.

const COLUMNS: ColumnDef<Listing, any>[] = [
	col.accessor("images", {
		id: "thumbnail",
		header: "",
		size: 52,
		enableSorting: false,
		meta: { align: "center" },
		cell: (info) => {
			const thumb = galleryThumb(info.getValue() as string[]);
			if (!thumb) return null;
			return (
				<img
					alt=""
					className="h-9 w-11 rounded object-cover"
					src={thumb}
				/>
			);
		},
	}),
	col.accessor("propertyType", {
		id: "propertyType",
		header: HE.columns.type,
		size: 70,
		enableSorting: false,
		cell: (info) => info.getValue() ?? "—",
	}),
	col.accessor("rooms", {
		id: "rooms",
		header: HE.columns.rooms,
		size: 70,
		enableSorting: true,
		meta: { align: "center" },
		cell: (info) => formatRooms(info.getValue() as number | null),
	}),
	col.accessor("neighborhood", {
		id: "neighborhood",
		header: HE.columns.neighborhood,
		size: 120,
		enableSorting: false,
		cell: (info) => info.getValue() ?? "—",
	}),
	col.accessor("address", {
		id: "addressShort",
		header: HE.columns.address,
		size: 110,
		enableSorting: false,
		cell: (info) => info.getValue() ?? "—",
	}),
	col.accessor("address", {
		id: "address",
		header: HE.columns.address,
		size: 160,
		enableSorting: false,
		cell: (info) => info.getValue() ?? "—",
	}),
	col.accessor("floor", {
		id: "floor",
		header: HE.columns.floor,
		size: 70,
		enableSorting: false,
		meta: { align: "center" },
		cell: (info) => info.getValue() ?? "—",
	}),
	col.accessor("sqm", {
		id: "sqm",
		header: HE.columns.sqm,
		size: 70,
		enableSorting: true,
		meta: { align: "center" },
		cell: (info) => formatNumber(info.getValue() as number | null),
	}),
	col.accessor("hasMamad", {
		id: "mamad",
		header: HE.columns.mamad,
		size: 60,
		enableSorting: false,
		meta: { align: "center" },
		cell: (info) => (info.getValue() ? "✅" : "❌"),
	}),
	col.accessor("price", {
		id: "price",
		header: HE.columns.price,
		size: 75,
		enableSorting: true,
		meta: { align: "end" },
		cell: (info) => (
			<span className="font-semibold tabular-nums">
				{formatPrice(info.getValue() as number | null)}
			</span>
		),
	}),
	col.display({
		id: "status",
		header: HE.columns.status,
		size: 120,
		enableSorting: false,
		cell: (info) => <StatusCell listing={info.row.original} />,
	}),
	col.display({
		id: "comment",
		header: HE.columns.notes,
		size: 150,
		enableSorting: false,
		cell: (info) => {
			const l = info.row.original;
			const hasComments = l.comments.length > 0;
			const preview = l.comments.at(-1)?.body;
			return (
				<MetaPopover
					ariaLabel={HE.meta.editNote}
					autoFocusInput={!hasComments}
					className={
						hasComments
							? "h-full w-full cursor-pointer truncate px-3 text-start hover:text-foreground"
							: "flex h-full w-full cursor-pointer items-center gap-1 px-3 text-start text-muted hover:text-foreground"
					}
					listing={l}
				>
					{hasComments ? <>💬 {preview}</> : <>+ {HE.meta.addComment}</>}
				</MetaPopover>
			);
		},
	}),
	col.display({
		id: "notifications",
		header: HE.columns.reminders,
		size: 110,
		enableSorting: false,
		cell: (info) => {
			const l = info.row.original;
			const pendingCount = l.notifications.filter((n) => !n.sentAt).length;
			const total = l.notifications.length;
			return (
				<NotificationPopover
					ariaLabel={HE.reminder.heading}
					autoFocusInput={total === 0}
					className={
						pendingCount > 0
							? "h-full w-full cursor-pointer truncate px-3 text-start hover:text-foreground"
							: "flex h-full w-full cursor-pointer items-center gap-1 truncate px-3 text-start text-muted hover:text-foreground"
					}
					listing={l}
				>
					{pendingCount > 0
						? HE.reminder.pendingCount(pendingCount)
						: total > 0
							? HE.reminder.sentCount(total)
							: HE.reminder.addLabel}
				</NotificationPopover>
			);
		},
	}),
	col.accessor("city", {
		id: "city",
		header: HE.columns.city,
		size: 90,
		enableSorting: false,
		cell: (info) => info.getValue() ?? "—",
	}),
];

// ─── Container width tracking ────────────────────────────────────────────────
function useContainerWidth(ref: RefObject<HTMLElement | null>): number {
	const [width, setWidth] = useState(0);
	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		setWidth(el.getBoundingClientRect().width);
		const ro = new ResizeObserver((entries) => {
			setWidth(entries[0]?.contentRect.width ?? 0);
		});
		ro.observe(el);
		return () => ro.disconnect();
	}, [ref]);
	return width;
}

// ─── Responsive column visibility ────────────────────────────────────────────
// Columns are added greedily in priority order as container width grows.
// Base always-visible: thumbnail(52) + addressShort(80) + price(100) + status(160) = 392px.
// propertyType replaces addressShort on wider screens; address replaces addressShort on wide screens.
// When "comment" fits, row click navigates to the listing page; otherwise accordion like mobile.
const PRIORITY_COLS = [
	{ id: "propertyType", size: 70 },
	{ id: "rooms", size: 70 },
	{ id: "neighborhood", size: 120 },
	{ id: "mamad", size: 60 },
	{ id: "comment", size: 150 },
	{ id: "notifications", size: 110 },
	{ id: "city", size: 90 },
	{ id: "floor", size: 70 },
	{ id: "sqm", size: 70 },
	{ id: "address", size: 160 },
] as const;
const BASE_WIDTH = 327; // thumbnail + addressShort(min) + price + status

function computeVisibility(containerWidth: number): VisibilityState {
	let used = BASE_WIDTH;
	const visible = new Set<string>();
	for (const col of PRIORITY_COLS) {
		if (used + col.size <= containerWidth) {
			visible.add(col.id);
			used += col.size;
		}
	}
	const vis: VisibilityState = {};
	for (const col of PRIORITY_COLS) {
		if (!visible.has(col.id)) vis[col.id] = false;
	}
	// Hide the short address column once the full address priority column is visible
	if (visible.has("address")) vis["addressShort"] = false;
	return vis;
}

// ─── Desktop prefs → TanStack visibility + order ─────────────────────────────
const MOBILE_THRESHOLD = 500; // px — below this width always use accordion layout

function visibilityFromPrefs(prefs: ColPref[]): VisibilityState {
	const vis: VisibilityState = {};
	for (const p of prefs) {
		if (!p.visible) vis[p.id] = false;
	}
	return vis;
}

const ALL_COLUMN_IDS = COLUMNS.map((c) => c.id as string);

function columnOrderFromPrefs(prefs: ColPref[]): ColumnOrderState {
	const prefIds = prefs.map((p) => p.id);
	const rest = ALL_COLUMN_IDS.filter((id) => !prefIds.includes(id));
	return [...prefIds, ...rest];
}

// ─── Sort state converters ────────────────────────────────────────────────────
function toSortingState(sort: ListingSort | undefined): SortingState {
	return sort ? [{ id: sort.field, desc: sort.dir === "desc" }] : [];
}

function fromSortingState(s: SortingState): ListingSort | undefined {
	const [first] = s;
	if (!first) return undefined;
	return { field: first.id as SortField, dir: first.desc ? "desc" : "asc" };
}

// ─── Expanded row detail panel ────────────────────────────────────────────────
const DEFAULT_MOBILE_FIELDS: MobileFieldId[] = [
	"propertyType",
	"floor",
	"sqm",
	"mamad",
	"comment",
	"followUpAt",
];

const ExpandedRow = ({
	listing,
	onViewFull,
	onOpenGallery,
	mobilePrefs,
}: {
	listing: Listing;
	onViewFull?: () => void;
	onOpenGallery?: () => void;
	mobilePrefs?: ColPref[];
}) => {
	const visibleFields: MobileFieldId[] = mobilePrefs
		? mobilePrefs.filter((p) => p.visible).map((p) => p.id as MobileFieldId)
		: DEFAULT_MOBILE_FIELDS;

	const latestComment = listing.comments.at(-1)?.body;
	const hasComments = listing.comments.length > 0;

	const firstImage = listing.images[0] ?? null;
	const expandedThumb = firstImage
		? `${firstImage}${firstImage.includes("?") ? "&" : "?"}w=640&h=360&fit=crop&auto=format`
		: null;

	const showComment = visibleFields.includes("comment");
	const showFollowUp = visibleFields.includes("followUpAt");

	const textFields = visibleFields
		.filter((f) => f !== "comment" && f !== "followUpAt")
		.map((f): string | null => {
			switch (f) {
				case "propertyType":
					return listing.propertyType ?? null;
				case "floor":
					return listing.floor ? `${HE.columns.floor} ${listing.floor}` : null;
				case "sqm":
					return listing.sqm ? formatSqm(listing.sqm) : null;
				case "mamad":
					return listing.hasMamad ? HE.columns.mamad : null;
				default:
					return null;
			}
		})
		.filter(Boolean) as string[];

	return (
		<div
			className="border-t border-border bg-surface-raised/70 px-3 py-2.5"
			// Prevent the row-level click from toggling collapse when interacting here
			onClick={(e) => e.stopPropagation()}
			onKeyDown={(e) => e.stopPropagation()}
		>
			{/* Thumbnail */}
			{expandedThumb ? (
				<button
					className="mb-2 block h-28 w-full overflow-hidden rounded p-0"
					onClick={onOpenGallery}
					type="button"
				>
					<img
						alt=""
						className="h-full w-full object-cover"
						src={expandedThumb}
					/>
				</button>
			) : null}
			{/* Facts row */}
			<div className="flex items-center gap-x-3 text-xs text-muted">
				{textFields.map((f) => (
					<span className="shrink-0" key={f}>
						{f}
					</span>
				))}
				{showComment ? (
					<MetaPopover
						ariaLabel={HE.meta.editNote}
						autoFocusInput={!hasComments}
						className={
							hasComments
								? "flex-1 truncate text-start sm:text-end italic hover:text-foreground"
								: "flex flex-1 cursor-pointer items-center justify-start sm:justify-end gap-1 text-muted hover:text-foreground"
						}
						listing={listing}
					>
						{hasComments ? <>💬 {latestComment}</> : <>+ {HE.meta.addComment}</>}
					</MetaPopover>
				) : null}
				{showFollowUp && listing.followUpAt ? (
					<span className="shrink-0">📅 {listing.followUpAt}</span>
				) : null}
			</div>

			{/* Action row */}
			<div className="mt-2 flex flex-wrap items-center gap-2">
				{listing.phone ? (
					<a
						className="rounded border border-border bg-surface px-2 py-1 text-xs text-muted transition-colors hover:bg-surface-raised"
						href={`tel:${listing.phone}`}
					>
						📞 {listing.phone}
					</a>
				) : null}
				<ListingActionLinks listing={listing} size="sm" />
				{onViewFull ? (
					<button
						className="rounded bg-accent/50 px-2 py-1 text-xs font-medium text-accent-fg transition-colors hover:bg-accent/70"
						onClick={onViewFull}
						type="button"
					>
						{HE.detail.viewFull}
					</button>
				) : null}
			</div>
		</div>
	);
}

// ─── Table skeleton overlay ──────────────────────────────────────────────────
const SKELETON_ROWS = [
	[40, 24, 56, 24, 80, 80],
	[32, 24, 44, 24, 96, 80],
	[48, 20, 36, 36, 72, 80],
	[36, 24, 60, 28, 88, 80],
	[44, 24, 28, 40, 80, 80],
	[40, 28, 52, 24, 96, 80],
	[32, 24, 40, 36, 76, 80],
	[48, 20, 48, 28, 84, 80],
] as const;

const SkeletonRows = () => {
	return (
		<div className="absolute inset-0 overflow-hidden bg-surface/85 backdrop-blur-[1px]">
			{SKELETON_ROWS.map((widths, i) => (
				<div
					className="flex items-center gap-3 border-b border-border px-4"
					key={i}
					style={{ height: ROW_HEIGHT }}
				>
					{widths.map((w, j) => (
						<div
							className="h-2.5 animate-pulse rounded-full bg-surface-raised"
							key={j}
							style={{ width: w }}
						/>
					))}
				</div>
			))}
		</div>
	);
}

const MobileSkeletonRows = ({ count }: { count: number }) => {
	return (
		<>
			{Array.from({ length: count }).map((_, i) => (
				<div
					className="flex items-center gap-3 border-b border-border px-4"
					key={i}
					style={{ height: ROW_HEIGHT }}
				>
					<div className="h-9 w-11 animate-pulse rounded bg-surface-raised" />
					<div className="flex flex-1 flex-col gap-1.5">
						<div className="h-2.5 w-20 animate-pulse rounded-full bg-surface-raised" />
						<div className="h-2 w-14 animate-pulse rounded-full bg-surface-raised/60" />
					</div>
					<div className="h-2.5 w-10 animate-pulse rounded-full bg-surface-raised" />
					<div className="h-2.5 w-8 animate-pulse rounded-full bg-surface-raised" />
				</div>
			))}
		</>
	);
}

// ─── Gallery modal ───────────────────────────────────────────────────────────
const GalleryModal = ({
	images,
	onClose,
}: {
	images: string[];
	onClose: () => void;
}) => {
	useEffect(() => {
		const handler = (e: KeyboardEvent) => {
			if (e.key === "Escape") onClose();
		};
		document.addEventListener("keydown", handler);
		return () => document.removeEventListener("keydown", handler);
	}, [onClose]);

	return (
		<div
			className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
			onClick={onClose}
		>
			<div
				className="w-full max-w-lg rounded-xl bg-surface p-3 shadow-xl"
				onClick={(e) => e.stopPropagation()}
			>
				<ListingGallery images={images} />
			</div>
		</div>
	);
};

const PAGE_SIZE_DESKTOP = 10;
const PAGE_SIZE_MOBILE = 8;

// ─── Pagination controls ─────────────────────────────────────────────────────
const Pagination = ({
	page,
	pageSize,
	totalPages,
	totalItems,
	isFetchingMore,
	onPrev,
	onNext,
}: {
	page: number;
	pageSize: number;
	totalPages: number;
	totalItems: number;
	isFetchingMore: boolean;
	onPrev: () => void;
	onNext: () => void;
}) => {
	const start = page * pageSize + 1;
	const end = Math.min((page + 1) * pageSize, totalItems);
	return (
		<div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-sm text-muted">
			<span className="tabular-nums">
				{start}–{end} מתוך {totalItems}
				{isFetchingMore ? " …" : ""}
			</span>
			<div className="flex gap-1">
				<button
					className="rounded px-2.5 py-1 text-xs transition-colors hover:bg-surface-raised disabled:opacity-40"
					disabled={page === 0}
					onClick={onPrev}
					type="button"
				>
					{"‹"}
				</button>
				<button
					className="rounded px-2.5 py-1 text-xs transition-colors hover:bg-surface-raised disabled:opacity-40"
					disabled={page >= totalPages - 1}
					onClick={onNext}
					type="button"
				>
					{"›"}
				</button>
			</div>
		</div>
	);
};

// ─── Component ───────────────────────────────────────────────────────────────
export const VirtualTable = ({
	items,
	sort,
	onSortChange,
	isFetching,
	isFetchingMore,
	isError,
	desktopPrefs,
	mobilePrefs,
}: {
	items: Listing[];
	sort?: ListingSort;
	onSortChange: (s: ListingSort) => void;
	isFetching: boolean;
	isFetchingMore: boolean;
	isError: boolean;
	desktopPrefs?: ColPref[];
	mobilePrefs?: ColPref[];
}) => {
	const router = useRouter();
	const queryClient = useQueryClient();
	const containerRef = useRef<HTMLDivElement>(null);
	const containerWidth = useContainerWidth(containerRef);

	// Below MOBILE_THRESHOLD, always use the responsive accordion layout
	// regardless of user prefs (table with many columns doesn't fit on phones).
	const isMobile = containerWidth > 0 && containerWidth < MOBILE_THRESHOLD;

	const columnVisibility: VisibilityState =
		!isMobile && desktopPrefs
			? visibilityFromPrefs(desktopPrefs)
			: computeVisibility(containerWidth);

	const columnOrder: ColumnOrderState | undefined =
		!isMobile && desktopPrefs ? columnOrderFromPrefs(desktopPrefs) : undefined;

	const isCommentVisible =
		!isMobile &&
		(desktopPrefs
			? (desktopPrefs.find((p) => p.id === "comment")?.visible ?? true)
			: columnVisibility.comment !== false);

	const sortingState = toSortingState(sort);
	const [expandedId, setExpandedId] = useState<string | null>(null);
	const [galleryImages, setGalleryImages] = useState<string[] | null>(null);
	const [page, setPage] = useState(0);

	// Show the progress bar for FILL_MS on every mount (covers page-reload case
	// where isFetching is false on first render because initialData is already set).
	const [mountLoading, setMountLoading] = useState(true);
	useEffect(() => {
		const t = setTimeout(() => setMountLoading(false), FILL_MS);
		return () => clearTimeout(t);
	}, []);

	// Reset page and collapse accordion when the dataset changes (sort / filter).
	useEffect(() => {
		setPage(0);
		setExpandedId(null);
	}, [items]);

	const openModal = (listingId: string, listing?: Listing) => {
		if (listing) queryClient.setQueryData(["listing", listingId], listing);
		const sp = new URLSearchParams(window.location.search);
		sp.set("modal", listingId);
		router.push(`/listings?${sp.toString()}`, { scroll: false });
	};

	// eslint-disable-next-line react-hooks/incompatible-library
	const table = useReactTable({
		data: items,
		columns: COLUMNS,
		getCoreRowModel: getCoreRowModel(),
		manualSorting: true,
		enableSortingRemoval: false,
		state: {
			sorting: sortingState,
			columnVisibility,
			...(columnOrder ? { columnOrder } : {}),
		},
		onSortingChange: (updater) => {
			const next =
				typeof updater === "function" ? updater(sortingState) : updater;
			const ls = fromSortingState(next);
			if (ls) onSortChange(ls);
		},
	});

	const notMeasured = containerWidth === 0;
	const pageSize = isMobile ? PAGE_SIZE_MOBILE : PAGE_SIZE_DESKTOP;
	const allRows = table.getRowModel().rows;
	const totalPages = Math.max(1, Math.ceil(allRows.length / pageSize));
	const clampedPage = Math.min(page, totalPages - 1);
	const rows = allRows.slice(clampedPage * pageSize, (clampedPage + 1) * pageSize);

	const visibleColumns = table.getVisibleLeafColumns();
	// address/neighborhood/comment expand to fill available space; all others are fixed.
	const FLEX_COLS = new Set(["addressShort", "address", "neighborhood", "comment"]);
	const gridTemplateColumns = visibleColumns
		.map((c) => (FLEX_COLS.has(c.id) ? "1fr" : `${c.getSize()}px`))
		.join(" ");
	const minWidth = visibleColumns.reduce(
		(s, c) => s + (FLEX_COLS.has(c.id) ? 0 : c.getSize()),
		0,
	);

	return (
		<>
		<div
			className="relative overflow-hidden rounded-lg border border-border bg-surface shadow-sm"
			ref={containerRef}
		>
			<SortProgressBar active={mountLoading || isFetching} />

			<div className="overflow-x-auto">
				<div style={{ minWidth }}>
					{/* Header — hidden until container width is measured to avoid desktop layout flash on mobile */}
					{!notMeasured && table.getHeaderGroups().map((hg) => (
						<div
							className="grid border-b border-border bg-surface-raised text-xs font-medium text-muted"
							key={hg.id}
							style={{ gridTemplateColumns }}
						>
							{hg.headers.map((header) => {
								const canSort = header.column.getCanSort();
								const sorted = header.column.getIsSorted();
								const align = header.column.columnDef.meta?.align;
								return (
									<button
										className={`flex items-center gap-1 px-3 py-2 ${alignClass(align)} ${
											canSort
												? "cursor-pointer hover:text-foreground"
												: "cursor-default"
										} ${sorted ? "text-foreground" : ""}`}
										disabled={!canSort}
										key={header.id}
										onClick={header.column.getToggleSortingHandler()}
										type="button"
									>
										{flexRender(
											header.column.columnDef.header,
											header.getContext(),
										)}
										{sorted ? <span>{sorted === "asc" ? "▲" : "▼"}</span> : null}
									</button>
								);
							})}
						</div>
					))}

					{/* Body */}
					<div className="relative">
						{notMeasured || (isFetching && isMobile) ? (
							<MobileSkeletonRows count={PAGE_SIZE_MOBILE} />
						) : allRows.length === 0 ? (
							<div className="flex h-40 items-center justify-center text-sm text-muted">
								{isError ? HE.table.loadError : HE.table.noResults}
							</div>
						) : (
							rows.map((row, i) => {
								const l = row.original;
								const listingId = l.listingId ?? String(l.id);
								const isExpanded = expandedId === listingId;
								const onViewFull = listingId
									? () => openModal(listingId, l)
									: undefined;

								const toggle = () =>
									setExpandedId((prev) =>
										prev === listingId ? null : listingId,
									);

								const cells = (
									<div
										className="grid items-center text-sm text-foreground"
										style={{ gridTemplateColumns, height: ROW_HEIGHT }}
									>
										{row.getVisibleCells().map((cell) => (
											<div
												className={
													cell.column.id === "comment"
														? "flex items-stretch overflow-hidden"
														: cell.column.id === "status" ||
																cell.column.id === "notifications"
															? "flex items-stretch"
															: `truncate px-3 ${alignClass(cell.column.columnDef.meta?.align)}`
												}
												key={cell.id}
											>
												{flexRender(
													cell.column.columnDef.cell,
													cell.getContext(),
												)}
											</div>
										))}
									</div>
								);

								// Comment visible → navigate to listing page on row click.
								// Comment hidden → expand/collapse accordion (like mobile).
								return !isCommentVisible ? (
									<div
										className={`cursor-pointer border-b border-border outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${
											isExpanded ? "bg-surface-raised" : "hover:bg-surface-raised"
										}`}
										key={l.id ?? i}
										onClick={toggle}
										onKeyDown={(e) => {
											if (e.key === "Enter" || e.key === " ") {
												e.preventDefault();
												toggle();
											}
										}}
										role="button"
										tabIndex={0}
									>
										{cells}
										{isExpanded ? <ExpandedRow listing={l} mobilePrefs={mobilePrefs} onOpenGallery={l.images.length > 0 ? () => setGalleryImages(l.images) : undefined} onViewFull={onViewFull} /> : null}
									</div>
								) : (
									<div
										className="cursor-pointer border-b border-border outline-none hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
										key={l.id ?? i}
										onClick={() => listingId && openModal(listingId, l)}
										onKeyDown={(e) => {
											if (e.key === "Enter" || e.key === " ") {
												e.preventDefault();
												if (listingId) openModal(listingId, l);
											}
										}}
										role="button"
										tabIndex={0}
									>
										{cells}
									</div>
								);
							})
						)}
						{isFetching && !isMobile ? <SkeletonRows /> : null}
					</div>
				</div>
			</div>

			{allRows.length > 0 ? (
				<Pagination
					isFetchingMore={isFetchingMore}
					onNext={() => setPage((p) => Math.min(p + 1, totalPages - 1))}
					onPrev={() => setPage((p) => Math.max(p - 1, 0))}
					page={clampedPage}
					pageSize={pageSize}
					totalItems={allRows.length}
					totalPages={totalPages}
				/>
			) : null}
		</div>
		{galleryImages ? (
			<GalleryModal images={galleryImages} onClose={() => setGalleryImages(null)} />
		) : null}
		</>
	);
}

function alignClass(align?: "start" | "end" | "center"): string {
	// "end" columns (price, sqm) are numeric and should be physically right-aligned.
	// In RTL, flex justify-start = physical right; text-right is direction-independent.
	if (align === "end") return "justify-start text-right";
	if (align === "center") return "justify-center text-center";
	return "justify-start text-start";
}
