/** @type {import('tailwindcss').Config} */
module.exports = {
	plugins: [
		function ({ addVariant }) {
			addVariant("picker-icon", "&::picker-icon");
		},
	],
};
