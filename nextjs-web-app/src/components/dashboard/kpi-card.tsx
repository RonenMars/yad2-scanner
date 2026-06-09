export const KpiCard = ({
	label,
	value,
	sub,
	tone = "default",
}: {
	label: string;
	value: string;
	sub?: string;
	tone?: "default" | "up" | "down";
}) => {
	const valueColor =
		tone === "up"
			? "text-danger"
			: tone === "down"
				? "text-success"
				: "text-foreground";

	return (
		<div className="rounded-lg border border-border bg-surface p-4 shadow-sm">
			<div className="text-xs font-medium text-muted">{label}</div>
			<div className={`mt-1 text-2xl font-bold tabular-nums ${valueColor}`}>
				{value}
			</div>
			{sub ? <div className="mt-0.5 text-xs text-faint">{sub}</div> : null}
		</div>
	);
}
