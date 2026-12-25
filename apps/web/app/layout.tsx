import "@fontsource-variable/commissioner";
import "@fontsource/marcellus";
import "@lifeweave/ui/styles.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: "Lifeweave",
  description: "Twelve thousand years of humanity, woven into one rope. Find your own strand.",
  manifest: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/manifest.webmanifest`,
  openGraph: { title: "Lifeweave", description: "Twelve thousand years of humanity, woven into one rope. Find your own strand.", images: ["/preview.jpg"] },
  twitter: { card: "summary_large_image" },
};
export const viewport: Viewport = { themeColor: "#080c18", viewportFit: "cover", width: "device-width", initialScale: 1 };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" style={{ background: "#080c18" }}>
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
