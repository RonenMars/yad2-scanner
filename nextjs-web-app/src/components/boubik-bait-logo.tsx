interface Props {
	size?: number;
	className?: string;
}

export const BoubikBaitLogo = ({ size = 28, className }: Props) => {
	return (
		<svg
			aria-label="Boubik-Bait"
			className={className}
			fill="none"
			height={size}
			viewBox="0 0 32 32"
			width={size}
			xmlns="http://www.w3.org/2000/svg"
		>
			<title>Boubik-Bait</title>

			{/* Boubik — the little star floating above the roof */}
			<circle cx="16" cy="1.5" fill="#f59e0b" opacity="0.9" r="1.3" />

			{/* Roof */}
			<path d="M16 5 L30 16 L2 16 Z" fill="#3b82f6" />

			{/* House body */}
			<rect
				fill="#162032" height="16" rx="1.5" stroke="#253550"
				strokeWidth="1"
				width="24"
				x="4"
				y="16"
			/>

			{/* Womb window — the oval that frames Boubik's nest */}
			<ellipse
				cx="16" cy="21"
				fill="#0f1623" rx="5"
				ry="3.8"
				stroke="#7f92ab"
				strokeWidth="0.8"
			/>

			{/* Baby head */}
			<circle cx="14.8" cy="19.4" fill="#e2e8f0" r="1.3" />

			{/* Baby body — curled C-shape (fetal position) */}
			<path
				d="M15 20.7 Q18 22 15.5 23.8"
				fill="none"
				stroke="#e2e8f0"
				strokeLinecap="round"
				strokeWidth="0.95"
			/>

			{/* Door */}
			<rect
				fill="#1e2d40" height="7" rx="0.75" stroke="#3b82f6"
				strokeWidth="0.75"
				width="8"
				x="12"
				y="25"
			/>

			{/* Door knob */}
			<circle cx="19" cy="28.5" fill="#3b82f6" r="0.7" />
		</svg>
	);
}
