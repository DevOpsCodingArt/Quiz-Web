import type { Metadata } from "next";
import { Agentation } from "agentation";
import { BRAND } from "@/lib/brand";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: `${BRAND.name} — ${BRAND.tagline}`,
    template: `%s · ${BRAND.name}`,
  },
  description: BRAND.description,
};

// Runs synchronously before first paint to prevent Kaghaz <-> Lalten flash
const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("tayyari-theme");if(t==="kaghaz"||t==="lalten"){var r=document.documentElement;r.setAttribute("data-theme",t);r.style.colorScheme=t==="lalten"?"dark":"light";}}catch(e){}})();`;

const GOOGLE_FONTS_HREF =
  "https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400..700&family=Gulzar&family=Literata:opsz,wght@7..72,400..600&family=Martian+Mono:wdth,wght@87.5..112.5,500..700&family=Rozha+One&display=swap";

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning className="h-full antialiased">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link rel="stylesheet" href={GOOGLE_FONTS_HREF} />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col bg-paper text-ink font-ui">
        {children}
        {process.env.NODE_ENV === "development" && <Agentation />}
      </body>
    </html>
  );
}
