"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useMetaSaver } from "@/components/listings/use-meta-saver";
import {
	dateTimeLocalToIso,
	formatReminderTime,
	isoToDateTimeLocal,
} from "@/lib/format";
import { HE } from "@/locales/he";
import type { Listing, Notification } from "@/lib/types";

const CONTROL =
	"rounded-md border border-border bg-surface px-2 py-1.5 text-sm text-foreground placeholder:text-faint focus:outline-none focus:ring-2 focus:ring-accent";

/** Local datetime-local value for "now + 24h" — the default reminder slot. */
const defaultScheduledAt = () =>
	isoToDateTimeLocal(new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString());

/**
 * Shared add/edit form for a reminder: schedule (datetime-local, kept in the
 * browser's local time and converted to UTC ISO on submit), message, and — for
 * new reminders only — an "include link" checkbox baking the listing URL into
 * the message server-side.
 */
const NotificationForm = ({
	initialMessage,
	initialScheduledAt,
	showIncludeLink,
	submitLabel,
	pending,
	error,
	autoFocus,
	onSubmit,
	onCancel,
}: {
	initialMessage: string;
	initialScheduledAt: string;
	showIncludeLink: boolean;
	submitLabel: string;
	pending: boolean;
	error: string | null;
	autoFocus?: boolean;
	onSubmit: (data: {
		message: string;
		scheduledAt: string;
		includeLink: boolean;
	}) => void;
	onCancel?: () => void;
}) => {
	const [message, setMessage] = useState(initialMessage);
	const [scheduledAt, setScheduledAt] = useState(initialScheduledAt);
	const [includeLink, setIncludeLink] = useState(true);
	// While the native date-time picker popup is open, a full-screen overlay
	// (below) absorbs the dismissing click so it can't also hit the popover's
	// close-backdrop — otherwise picking a date and clicking away would close
	// the whole reminders popover.
	const [pickerOpen, setPickerOpen] = useState(false);
	const textareaRef = useRef<HTMLTextAreaElement>(null);

	useEffect(() => {
		if (autoFocus) textareaRef.current?.focus();
	}, [autoFocus]);

	const openPicker = (e: React.MouseEvent<HTMLInputElement>) => {
		try {
			e.currentTarget.showPicker();
		} catch {
			// already open / not supported — the native click behavior still applies
		}
		setPickerOpen(true);
	};

	const valid = message.trim() && dateTimeLocalToIso(scheduledAt);

	return (
		<div className="flex flex-col gap-1.5">
			<input
				aria-label={HE.meta.dateAndTime}
				className={CONTROL}
				onChange={(e) => setScheduledAt(e.target.value)}
				onClick={openPicker}
				onKeyDown={(e) => {
					if (e.key === "Escape" || e.key === "Enter") setPickerOpen(false);
				}}
				type="datetime-local"
				value={scheduledAt}
			/>
			{pickerOpen && typeof document !== "undefined"
				? createPortal(
						<div
							aria-hidden
							className="fixed inset-0 z-[55]"
							onClick={(e) => {
								e.stopPropagation();
								e.preventDefault();
								setPickerOpen(false);
							}}
							onMouseDown={(e) => e.stopPropagation()}
						/>,
						document.body,
					)
				: null}
			<textarea
				className={`resize-y ${CONTROL}`}
				onChange={(e) => setMessage(e.target.value)}
				placeholder={HE.reminder.messagePlaceholder}
				ref={textareaRef}
				rows={2}
				value={message}
			/>
			{showIncludeLink ? <label className="flex items-center gap-1.5 text-xs text-muted">
					<input
						checked={includeLink}
						onChange={(e) => setIncludeLink(e.target.checked)}
						type="checkbox"
					/>
					{HE.reminder.includeLink}
				</label> : null}
			<div className="flex items-center justify-between gap-2">
				{error ? (
					<span className="text-xs text-danger">{error}</span>
				) : (
					<span />
				)}
				<div className="flex items-center gap-2">
					{onCancel ? <button
							className="rounded-md px-2 py-1 text-xs text-muted hover:text-foreground transition-colors"
							onClick={onCancel}
							type="button"
						>
							{HE.meta.cancel}
						</button> : null}
					<button
						className="rounded-md bg-accent px-2 py-1 text-xs font-medium text-accent-fg hover:bg-accent-hover transition-colors disabled:opacity-40"
						disabled={pending || !valid}
						onClick={() =>
							onSubmit({
								message: message.trim(),
								scheduledAt: dateTimeLocalToIso(scheduledAt),
								includeLink,
							})
						}
						type="button"
					>
						{submitLabel}
					</button>
				</div>
			</div>
		</div>
	);
}

/**
 * The reminder thread for a listing: existing reminders newest-first (pending
 * ones editable/deletable, sent ones muted with their dispatch time) plus an
 * add form pre-filled to "tomorrow, same time". Saves immediately and patches
 * the React Query cache, so `listing.notifications` reflects the latest on the
 * next render. Shared by the table's inline popover and the drawer editor.
 */
export const NotificationThread = ({
	listing,
	autoFocus,
}: {
	listing: Listing;
	autoFocus?: boolean;
}) => {
	const { addNotification, updateNotification, removeNotification, pending, error } =
		useMetaSaver();
	const [editingId, setEditingId] = useState<string | null>(null);
	// Remounts the add form after a successful save to reset its fields.
	const [formKey, setFormKey] = useState(0);

	const listingId = listing.listingId;
	if (!listingId) return null;

	// Newest first for display; the stored array is oldest → newest.
	const notifications = [...listing.notifications].reverse();

	const onAdd = async (data: {
		message: string;
		scheduledAt: string;
		includeLink: boolean;
	}) => {
		const result = await addNotification(listingId, {
			...data,
			listingUrl: listing.listingUrl,
		});
		if (result) setFormKey((k) => k + 1);
	};

	const onEdit = async (
		n: Notification,
		data: { message: string; scheduledAt: string },
	) => {
		const result = await updateNotification(listingId, n.id, {
			message: data.message,
			scheduledAt: data.scheduledAt,
		});
		if (result) setEditingId(null);
	};

	const onDelete = (n: Notification) => {
		if (window.confirm(HE.reminder.confirmDelete)) {
			removeNotification(listingId, n.id);
		}
	};

	return (
		<div className="space-y-2">
			{notifications.length > 0 ? <ul className="max-h-60 space-y-1.5 overflow-y-auto">
					{notifications.map((n) =>
						editingId === n.id ? (
							<li
								className="rounded-md bg-surface px-2 py-1.5 border border-border"
								key={n.id}
							>
								<NotificationForm
									error={error}
									initialMessage={n.message}
									initialScheduledAt={isoToDateTimeLocal(n.scheduledAt)}
									onCancel={() => setEditingId(null)}
									onSubmit={(data) => onEdit(n, data)}
									pending={pending}
									showIncludeLink={false}
									submitLabel={HE.meta.save}
								/>
							</li>
						) : (
							<li
								className={`group rounded-md bg-surface px-2 py-1.5 text-sm border border-border ${
									n.sentAt ? "text-faint" : "text-foreground"
								}`}
								key={n.id}
							>
								<div className="flex items-start justify-between gap-2">
									<p className="whitespace-pre-wrap break-words">{n.message}</p>
									{!n.sentAt ? <span className="flex shrink-0 items-center">
											<button
												aria-label={HE.reminder.edit}
												className="rounded p-0.5 text-faint hover:bg-border hover:text-muted transition-colors disabled:opacity-40"
												disabled={pending}
												onClick={() => setEditingId(n.id)}
												type="button"
											>
												✎
											</button>
											<button
												aria-label={HE.reminder.delete}
												className="rounded p-0.5 text-faint hover:bg-border hover:text-muted transition-colors disabled:opacity-40"
												disabled={pending}
												onClick={() => onDelete(n)}
												type="button"
											>
												✕
											</button>
										</span> : null}
								</div>
								<time className="text-[10px] text-faint">
									{n.sentAt
										? `${HE.reminder.sent} · ${formatReminderTime(n.sentAt)}`
										: `🔔 ${formatReminderTime(n.scheduledAt)}`}
								</time>
							</li>
						),
					)}
				</ul> : null}

			<NotificationForm
				autoFocus={autoFocus}
				error={editingId === null ? error : null}
				initialMessage=""
				initialScheduledAt={defaultScheduledAt()}
				key={formKey}
				onSubmit={onAdd}
				pending={pending}
				showIncludeLink
				submitLabel={HE.reminder.add}
			/>
		</div>
	);
}
