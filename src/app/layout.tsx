import type { Metadata } from "next";
import { Hanken_Grotesk, Libre_Caslon_Condensed } from "next/font/google";
import { MotionRoot } from "@/components/motion";
import "./globals.css";

const sans = Hanken_Grotesk({ variable: "--font-hanken", subsets: ["latin"] });
const serif = Libre_Caslon_Condensed({ adjustFontFallback: false, fallback: ["Georgia", "serif"], variable: "--font-caslon", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "HKBK NOC", template: "%s | HKBK NOC" },
  description: "Online No Objection Certificates for HKBK College of Engineering",
  robots: { index: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable} antialiased`}>
      <body className="font-sans">
        <MotionRoot>{children}</MotionRoot>
      </body>
    </html>
  );
}
