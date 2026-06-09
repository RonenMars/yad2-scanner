"use client";

import {
	createColumnHelper,
	flexRender,
	getCoreRowModel,
	useReactTable,
	type ColumnDef,
	type SortingState,
	type VisibilityState,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type RefObject } from "react";

import { MetaPopover } from "@/components/listings/meta-popover";
import { StatusCell } from "@/components/listings/status-cell";
import {
	formatNumber,
	formatPrice,
	formatRooms,
	formatSqm,
} from "@/lib/format";
import { HE } from "@/locales/he";
import type { Listing, ListingSort, SortField } from "@/lib/types";

// ─── Sort/filter progress bar ────────────────────────────────────────────────
const FILL_MS = 0;

function SortProgressBar({ active }: { active: boolean }) {
	// Initialize from current prop so an in-progress fetch on mount is visible.
	const [show, setShow] = useState(active);
	const [filled, setFilled] = useState(false);
	const startRef = useRef(active ? Date.now() : 0);
	const rafRef = useRef(0);

	useEffect(() => {
		if (active) {
			startRef.current = Date.now();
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

const ROW_HEIGHT = 52;
const col = createColumnHelper<Listing>();

// Columns defined right-to-left (first = rightmost under dir="rtl").
// enableSorting: true only for columns that match a server SortField.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const COLUMNS: ColumnDef<Listing, any>[] = [
	col.accessor("propertyType", {
		id: "propertyType",
		header: HE.columns.type,
		size: 80,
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
		size: 100,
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
		size: 160,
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
					listing={l}
					ariaLabel={HE.meta.editNote}
					autoFocusInput={!hasComments}
					className={
						hasComments
							? "h-full w-full cursor-pointer truncate px-3 text-start hover:text-foreground"
							: "flex h-full w-full cursor-pointer items-center gap-1 px-3 text-start text-muted hover:text-foreground"
					}
				>
					{hasComments ? <>💬 {preview}</> : <>+ {HE.meta.addComment}</>}
				</MetaPopover>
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
// Base always-visible: status(160) + price(100) + propertyType(80) = 340px.
// When "comment" fits (~740px+), row click navigates to the listing page;
// otherwise it expands an accordion like on mobile.
const PRIORITY_COLS = [
	{ id: "rooms", size: 70 },
	{ id: "neighborhood", size: 120 },
	{ id: "mamad", size: 60 },
	{ id: "comment", size: 150 },
	{ id: "city", size: 90 },
	{ id: "floor", size: 70 },
	{ id: "sqm", size: 70 },
	{ id: "address", size: 160 },
] as const;
const BASE_WIDTH = 340; // status + price + propertyType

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
	return vis;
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
function ExpandedRow({
	listing,
	fullHref,
}: {
	listing: Listing;
	fullHref?: string;
}) {
	const facts = [
		listing.address,
		listing.floor ? `${HE.columns.floor} ${listing.floor}` : null,
		listing.sqm ? formatSqm(listing.sqm) : null,
		listing.hasMamad ? HE.columns.mamad : null,
	].filter(Boolean) as string[];

	const latestComment = listing.comments.at(-1)?.body;
	const hasComments = listing.comments.length > 0;
	const followUp = listing.followUpAt;

	return (
		<div
			className="border-t border-border bg-surface-raised/70 px-3 py-2.5"
			// Prevent the row-level click from toggling collapse when interacting here
			onClick={(e) => e.stopPropagation()}
			onKeyDown={(e) => e.stopPropagation()}
		>
			{/* Facts row */}
			<div className="flex items-center gap-x-3 text-xs text-muted">
				{facts.map((f) => (
					<span key={f} className="shrink-0">
						{f}
					</span>
				))}
				<MetaPopover
					listing={listing}
					ariaLabel={HE.meta.editNote}
					autoFocusInput={!hasComments}
					className={
						hasComments
							? "flex-1 truncate text-start sm:text-end italic hover:text-foreground"
							: "flex flex-1 cursor-pointer items-center justify-start sm:justify-end gap-1 text-muted hover:text-foreground"
					}
				>
					{hasComments ? <>💬 {latestComment}</> : <>+ {HE.meta.addComment}</>}
				</MetaPopover>
				{followUp && <span className="shrink-0">📅 {followUp}</span>}
			</div>

			{/* Action row */}
			<div className="mt-2 flex flex-wrap items-center gap-2">
				{listing.phone && (
					<a
						href={`tel:${listing.phone}`}
						className="rounded border border-border bg-surface px-2 py-1 text-xs text-muted hover:bg-surface-raised transition-colors"
					>
						📞 {listing.phone}
					</a>
				)}
				{listing.listingUrl && (
					<a
						href={listing.listingUrl}
						target="_blank"
						rel="noopener noreferrer"
						className="rounded border border-border bg-surface px-2 py-1 text-xs text-muted hover:bg-surface-raised transition-colors"
					>
						{HE.detail.viewOnYad2}
					</a>
				)}
				{listing.mapUrl && (
					<a
						href={listing.mapUrl}
						target="_blank"
						rel="noopener noreferrer"
						className="rounded border border-border bg-surface px-2 py-1 text-xs text-muted hover:bg-surface-raised transition-colors"
					>
						{HE.detail.viewMap}
					</a>
				)}
				{fullHref && (
					<Link
						href={fullHref}
						scroll={false}
						className="rounded bg-accent px-2 py-1 text-xs font-medium text-accent-fg hover:bg-accent-hover transition-colors"
					>
						{HE.detail.viewFull}
					</Link>
				)}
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

function SkeletonRows() {
	return (
		<div className="absolute inset-0 overflow-hidden bg-surface/85 backdrop-blur-[1px]">
			{SKELETON_ROWS.map((widths, i) => (
				<div
					key={i}
					className="flex items-center gap-3 border-b border-border px-4"
					style={{ height: ROW_HEIGHT }}
				>
					{widths.map((w, j) => (
						<div
							key={j}
							className="h-2.5 animate-pulse rounded-full bg-surface-raised"
							style={{ width: w }}
						/>
					))}
				</div>
			))}
		</div>
	);
}

// ─── Component ───────────────────────────────────────────────────────────────
export function VirtualTable({
	items,
	sort,
	onSortChange,
	hasNextPage,
	isFetching,
	isFetchingNextPage,
	fetchNextPage,
	isError,
}: {
	items: Listing[];
	sort?: ListingSort;
	onSortChange: (s: ListingSort) => void;
	hasNextPage: boolean;
	isFetching: boolean;
	isFetchingNextPage: boolean;
	fetchNextPage: () => void;
	isError: boolean;
}) {
	const router = useRouter();
	const parentRef = useRef<HTMLDivElement>(null);
	const containerRef = useRef<HTMLDivElement>(null);
	const containerWidth = useContainerWidth(containerRef);
	const columnVisibility = computeVisibility(containerWidth);
	const isCommentVisible = columnVisibility.comment !== false;
	const sortingState = toSortingState(sort);
	const [expandedId, setExpandedId] = useState<string | null>(null);

	// Show the progress bar for FILL_MS on every mount (covers page-reload case
	// where isFetching is false on first render because initialData is already set).
	const [mountLoading, setMountLoading] = useState(true);
	useEffect(() => {
		const t = setTimeout(() => setMountLoading(false), FILL_MS);
		return () => clearTimeout(t);
	}, []);

	// Collapse any open accordion when the dataset changes (sort / filter).
	// Without this, the virtualizer retains the old row's measured height at
	// the new position, causing rows to visually overlap.
	const prevItemsRef = useRef(items);
	if (prevItemsRef.current !== items) {
		prevItemsRef.current = items;
		if (expandedId !== null) setExpandedId(null);
	}

	const openModal = (listingId: string) => {
		const sp = new URLSearchParams(window.location.search);
		sp.set("modal", listingId);
		router.push(`/listings?${sp.toString()}`, { scroll: false });
	};

	const table = useReactTable({
		data: items,
		columns: COLUMNS,
		getCoreRowModel: getCoreRowModel(),
		manualSorting: true,
		enableSortingRemoval: false,
		state: { sorting: sortingState, columnVisibility },
		onSortingChange: (updater) => {
			const next =
				typeof updater === "function" ? updater(sortingState) : updater;
			const ls = fromSortingState(next);
			if (ls) onSortChange(ls);
		},
	});

	const rows = table.getRowModel().rows;

	// measureElement lets the virtualizer handle rows that expand beyond ROW_HEIGHT.
	const virtualizer = useVirtualizer({
		count: rows.length,
		getScrollElement: () => parentRef.current,
		estimateSize: () => ROW_HEIGHT,
		measureElement: (el) => el.getBoundingClientRect().height,
		overscan: 10,
	});

	const virtualItems = virtualizer.getVirtualItems();
	const lastVirtualItem = virtualItems.at(-1);

	useEffect(() => {
		if (!lastVirtualItem) return;
		if (
			lastVirtualItem.index >= rows.length - 8 &&
			hasNextPage &&
			!isFetchingNextPage
		) {
			fetchNextPage();
		}
	}, [
		lastVirtualItem,
		rows.length,
		hasNextPage,
		isFetchingNextPage,
		fetchNextPage,
	]);

	const visibleColumns = table.getVisibleLeafColumns();
	const gridTemplateColumns = visibleColumns
		.map((c) => `${c.getSize()}px`)
		.join(" ");
	const minWidth = visibleColumns.reduce((s, c) => s + c.getSize(), 0);

	return (
		<div
			ref={containerRef}
			className="relative overflow-hidden rounded-lg border border-border bg-surface shadow-sm"
		>
			<SortProgressBar active={mountLoading || (isFetching && !isFetchingNextPage)} />

			<div className="overflow-x-auto">
				<div style={{ minWidth }}>
					{/* Header */}
					{table.getHeaderGroups().map((hg) => (
						<div
							key={hg.id}
							className="grid border-b border-border bg-surface-raised text-xs font-medium text-muted"
							style={{ gridTemplateColumns }}
						>
							{hg.headers.map((header) => {
								const canSort = header.column.getCanSort();
								const sorted = header.column.getIsSorted();
								const align = header.column.columnDef.meta?.align;
								return (
									<button
										key={header.id}
										type="button"
										disabled={!canSort}
										onClick={header.column.getToggleSortingHandler()}
										className={`flex items-center gap-1 px-3 py-2 ${alignClass(align)} ${
											canSort
												? "cursor-pointer hover:text-foreground"
												: "cursor-default"
										} ${sorted ? "text-foreground" : ""}`}
									>
										{flexRender(
											header.column.columnDef.header,
											header.getContext(),
										)}
										{sorted && <span>{sorted === "asc" ? "▲" : "▼"}</span>}
									</button>
								);
							})}
						</div>
					))}

					{/* Body */}
					<div className="relative">
						<div ref={parentRef} className="h-[68vh] overflow-y-auto">
						{rows.length === 0 ? (
							<div className="flex h-40 items-center justify-center text-sm text-muted">
								{isError ? HE.table.loadError : HE.table.noResults}
							</div>
						) : (
							<div
								style={{
									height: virtualizer.getTotalSize(),
									position: "relative",
								}}
							>
								{virtualItems.map((vi) => {
									const row = rows[vi.index];
									const l = row.original;
									const listingId = l.listingId ?? String(l.id);
									const isExpanded = expandedId === listingId;
									const href = l.listingId
										? `/listings/${encodeURIComponent(l.listingId)}`
										: undefined;

									const toggle = () =>
										setExpandedId((prev) =>
											prev === listingId ? null : listingId,
										);

									const style = {
										position: "absolute" as const,
										top: 0,
										insetInlineStart: 0,
										width: "100%",
										transform: `translateY(${vi.start}px)`,
									};

									const cells = (
										<div
											className="grid items-center text-sm text-foreground"
											style={{ gridTemplateColumns, height: ROW_HEIGHT }}
										>
											{row.getVisibleCells().map((cell) => (
												<div
													key={cell.id}
													className={
														cell.column.id === "comment" || cell.column.id === "status"
															? "flex items-stretch"
															: `truncate px-3 ${alignClass(cell.column.columnDef.meta?.align)}`
													}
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
											key={l.id}
											data-index={vi.index}
											ref={virtualizer.measureElement}
											role="button"
											tabIndex={0}
											onClick={toggle}
											onKeyDown={(e) => {
												if (e.key === "Enter" || e.key === " ") {
													e.preventDefault();
													toggle();
												}
											}}
											style={style}
											className={`cursor-pointer border-b border-border outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${
												isExpanded ? "bg-surface-raised" : "hover:bg-surface-raised"
											}`}
										>
											{cells}
											{isExpanded && (
												<ExpandedRow listing={l} fullHref={href} />
											)}
										</div>
									) : (
										<div
											key={l.id}
											data-index={vi.index}
											ref={virtualizer.measureElement}
											role="button"
											tabIndex={0}
											onClick={() => listingId && openModal(listingId)}
											onKeyDown={(e) => {
												if (e.key === "Enter" || e.key === " ") {
													e.preventDefault();
													if (listingId) openModal(listingId);
												}
											}}
											style={style}
											className="cursor-pointer border-b border-border outline-none hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
										>
											{cells}
										</div>
									);
								})}
							</div>
						)}
						</div>
						{isFetching && !isFetchingNextPage && <SkeletonRows />}
					</div>
				</div>
			</div>

			{isFetchingNextPage && (
				<div className="border-t border-border py-2 text-center text-xs text-muted">
					{HE.table.loadingMore}
				</div>
			)}
		</div>
	);
}

function alignClass(align?: "start" | "end" | "center"): string {
	// "end" columns (price, sqm) are numeric and should be physically right-aligned.
	// In RTL, flex justify-start = physical right; text-right is direction-independent.
	if (align === "end") return "justify-start text-right";
	if (align === "center") return "justify-center text-center";
	return "justify-start text-start";
}
