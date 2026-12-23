import type { Metadata } from "next";
import { Instrument_Sans, Instrument_Serif } from "next/font/google";
// MAP PAUSED: import "mapbox-gl/dist/mapbox-gl.css";
import "./globals.css";
import { Sidebar } from "@/components/Sidebar";

const instrumentSans = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-instrument-sans",
  display: "swap",
});

const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: ["400"],
  style: ["italic"],
  variable: "--font-instrument-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: "VibePlan - Weekend Planner for Singapore",
  description: "Mock weekend activity planner for Singapore",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${instrumentSans.variable} ${instrumentSerif.variable} font-sans antialiased`}
      >
        <Sidebar />
        <div className="pt-16">{children}</div>
      </body>
    </html>
  );
}
