"use client";

import { useState } from "react";

import { ReminderProposalDialog } from "@/components/listings/reminder-proposal-dialog";
import { useMetaSaver } from "@/components/listings/use-meta-saver";
import { toDateTimeLocal } from "@/lib/format";
import { HE } from "@/locales/he";
import {
	DATE_SENSITIVE,
	REMINDER_PROPOSAL_STATUSES,
	STATUS_OPTIONS,
	statusOption,
	type ListingStatus,
} from "@/lib/listing-status";
import type { Listing } from "@/lib/types";

/**
 * Inline status editor for a table row: a colored status dropdown (saves on
 * change) and, for date-sensitive statuses, the follow-up date. Comments live in
 * their own column (see the הערות column / MetaPopover). The row is wrapped in a
 * navigating <Link>, so the root stops click propagation / default to keep the
 * dropdown from opening the drawer.
 */
export const StatusCell = ({ listing }: { listing: Listing }) => {
	const { save, addNotification, pending } = useMetaSaver();
	const [showProposal, setShowProposal] = useState(false);

	// Local status draft, re-seeded when the row is recycled onto a different
	// listing. Comment/follow-up state lives inside MetaPopover.
	const [status, setStatus] = useState<ListingStatus>(listing.status);
	const [lastId, setLastId] = useState(listing.listingId);
	if (listing.listingId !== lastId) {
		setLastId(listing.listingId);
		setStatus(listing.status);
		setShowProposal(false);
	}

	const listingId = listing.listingId;
	if (!listingId) return <span className="text-faint">—</span>;

	const opt = statusOption(status);

	const onStatusChange = async (value: ListingStatus) => {
		setStatus(value);
		const result = await save({
			listingId,
			status: value,
			followUpAt: DATE_SENSITIVE.has(value)
				? toDateTimeLocal(listing.followUpAt) || null
				: null,
		});
		if (result && REMINDER_PROPOSAL_STATUSES.has(value)) {
			setShowProposal(true);
		}
	};

	// Stop the row's <Link> from navigating when interacting with the controls.
	const swallow = (e: React.SyntheticEvent) => {
		e.stopPropagation();
		e.preventDefault();
	};

	return (
		<div
			className="flex h-full w-full items-center gap-1 px-3"
			onClick={swallow}
			onMouseDown={(e) => e.stopPropagation()}
		>
			<select
				aria-label={HE.meta.statusLabel}
				className={`appearance-[base-select] picker-icon:ml-2 max-w-full rounded-full border pr-2 pl-4 py-0.5 text-xs font-medium ${opt.chipClass}`}
				disabled={pending}
				id={`status-selector-${listingId}`}
				name="status"
				onChange={(e) => onStatusChange(e.target.value as ListingStatus)}
				value={status}
			>
				{STATUS_OPTIONS.map((o) => (
					<option className={o.chipClass} key={o.value} value={o.value}>
						{o.label}
					</option>
				))}
			</select>

			{showProposal ? <ReminderProposalDialog
					listing={listing}
					onSkip={() => setShowProposal(false)}
					onSubmit={async (data) => {
						await addNotification(listingId, {
							...data,
							listingUrl: listing.listingUrl,
						});
						setShowProposal(false);
					}}
				/> : null}
		</div>
	);
}
