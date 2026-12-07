"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export interface NavItem {
  href: string;
  label: string;
  exact?: boolean;
}

interface NavLinksProps {
  items: readonly NavItem[];
  variant?: "top" | "bottom";
}

function isItemActive(pathname: string, item: NavItem): boolean {
  if (item.exact) {
    return pathname === item.href;
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function NavLinks({ items, variant = "top" }: NavLinksProps) {
  const pathname = usePathname();

  if (variant === "bottom") {
    return (
      <nav
        aria-label="Mobile dashboard navigation"
        className="flex items-stretch justify-around h-full px-2"
      >
        {items.map((item) => {
          const active = isItemActive(pathname, item);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={[
                "flex-1 inline-flex items-center justify-center text-caption font-ui transition-colors border-t-2",
                active
                  ? "border-turmeric text-ink font-semibold"
                  : "border-transparent text-ink-soft hover:text-ink",
              ].join(" ")}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    );
  }

  return (
    <nav
      aria-label="Dashboard navigation"
      className="hidden md:flex items-center gap-1 h-full"
    >
      {items.map((item) => {
        const active = isItemActive(pathname, item);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={[
              "inline-flex items-center px-3 py-1.5 rounded-sm text-ui font-ui transition-colors",
              active
                ? "bg-lapis-tint text-lapis font-semibold border border-lapis-border"
                : "text-ink-soft hover:text-ink hover:bg-paper-hover border border-transparent",
            ].join(" ")}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
