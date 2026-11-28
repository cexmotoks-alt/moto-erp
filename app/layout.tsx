import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Moto ERP", description: "Stok, satış, bayi ve pazarlama yönetimi" };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
