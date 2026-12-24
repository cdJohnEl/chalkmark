import type { Metadata, Viewport } from "next";
import "@fontsource-variable/schibsted-grotesk";
import "@fontsource/gaegu/700.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Chalkmark: see the alteration before the scissors",
  description: "Photograph something you own, chalk where you'd cut it, pick a dye, and see it on yourself before anything is cut.",
};
export const viewport: Viewport = { themeColor: "#23523f" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
