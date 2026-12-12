import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        pv: {
          cream: "#F0EAD2",
          sage: "#DDE5B6",
          olive: "#ADC178",
          taupe: "#A98467",
          espresso: "#6C584C",
        },
      },
    },
  },
  plugins: [],
};

export default config;
