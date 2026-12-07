"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/admin/mcqs", label: "MCQ Bank", exact: true },
  { href: "/admin/mcqs/reports", label: "Reports Queue" },
  { href: "/admin/mcqs/psychometrics", label: "Item Psychometrics" },
];

export function AdminMcqSubnav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="MCQ moderation sections"
      className="flex items-center gap-1 border-b border-rule"
    >
      {TABS.map((t) => {
        const active = t.exact
          ? pathname === t.href
          : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={`px-4 py-2 text-ui font-ui font-semibold border-b-2 transition-colors ${
              active
                ? "border-turmeric text-ink"
                : "border-transparent text-ink-soft hover:text-ink"
            }`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
