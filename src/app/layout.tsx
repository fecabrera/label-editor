import type { Metadata } from "next";
import "@fontsource-variable/outfit";
import { GeistMono } from "geist/font/mono";
import "./globals.css";

export const metadata: Metadata = {
  title: "Etiquetador de imágenes",
  description: "Espacio de trabajo local para etiquetar puntos en imágenes PNG",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es-CL"
      className={`${GeistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
