interface Props {
	size?: number;
	className?: string;
}

export function BoubikBaitLogo({ size = 28, className }: Props) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 32 32"
			fill="none"
			xmlns="http://www.w3.org/2000/svg"
			aria-label="Boubik-Bait"
			className={className}
		>
			<title>Boubik-Bait</title>

			{/* Boubik — the little star floating above the roof */}
			<circle cx="16" cy="1.5" r="1.3" fill="#f59e0b" opacity="0.9" />

			{/* Roof */}
			<path d="M16 5 L30 16 L2 16 Z" fill="#3b82f6" />

			{/* House body */}
			<rect
				x="4" y="16" width="24" height="16"
				rx="1.5"
				fill="#162032"
				stroke="#253550"
				strokeWidth="1"
			/>

			{/* Womb window — the oval that frames Boubik's nest */}
			<ellipse
				cx="16" cy="21"
				rx="5" ry="3.8"
				fill="#0f1623"
				stroke="#7f92ab"
				strokeWidth="0.8"
			/>

			{/* Baby head */}
			<circle cx="14.8" cy="19.4" r="1.3" fill="#e2e8f0" />

			{/* Baby body — curled C-shape (fetal position) */}
			<path
				d="M15 20.7 Q18 22 15.5 23.8"
				stroke="#e2e8f0"
				strokeWidth="0.95"
				strokeLinecap="round"
				fill="none"
			/>

			{/* Door */}
			<rect
				x="12" y="25" width="8" height="7"
				rx="0.75"
				fill="#1e2d40"
				stroke="#3b82f6"
				strokeWidth="0.75"
			/>

			{/* Door knob */}
			<circle cx="19" cy="28.5" r="0.7" fill="#3b82f6" />
		</svg>
	);
}
