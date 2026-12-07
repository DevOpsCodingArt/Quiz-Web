"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavItem } from "@/components/layout/NavLinks";

interface JobSidebarNavProps {
  primaryItems: readonly NavItem[];
  secondaryItems: readonly NavItem[];
}

function isActive(pathname: string, item: NavItem): boolean {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function JobSidebarNav({
  primaryItems,
  secondaryItems,
}: JobSidebarNavProps) {
  const pathname = usePathname();

  return (
    <nav aria-label="Job workspace navigation" className="space-y-4">
      <div className="space-y-1">
        {primaryItems.map((item) => {
          const active = isActive(pathname, item);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={[
                "flex items-center justify-between px-3 py-2.5 rounded-sm text-ui font-ui transition-colors border-l-3",
                active
                  ? "border-turmeric bg-lapis-tint text-lapis font-semibold"
                  : "border-transparent text-ink-soft hover:text-ink hover:bg-paper-hover",
              ].join(" ")}
            >
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>

      <div className="pt-3 border-t border-rule space-y-1">
        {secondaryItems.map((item) => {
          const active = isActive(pathname, item);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={[
                "flex items-center px-3 py-2 rounded-sm text-caption font-ui transition-colors",
                active
                  ? "bg-lapis-tint text-lapis font-semibold"
                  : "text-ink-soft hover:text-ink hover:bg-paper-hover",
              ].join(" ")}
            >
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
