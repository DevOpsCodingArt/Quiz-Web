import Link from "next/link";
import { BRAND } from "@/lib/brand";

interface BrandLogoProps {
  href?: string;
  badge?: string;
}

export function BrandLogo({ href = "/", badge }: BrandLogoProps) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-2.5 text-ink hover:opacity-90 transition-opacity shrink-0"
    >
      <svg
        width="24"
        height="24"
        viewBox="0 0 28 28"
        fill="none"
        aria-hidden="true"
        className="text-lapis shrink-0"
      >
        <rect
          x="6"
          y="6"
          width="16"
          height="16"
          stroke="currentColor"
          strokeWidth="1.75"
        />
        <rect
          x="6"
          y="6"
          width="16"
          height="16"
          transform="rotate(45 14 14)"
          stroke="currentColor"
          strokeWidth="1.75"
        />
        <circle cx="14" cy="14" r="2.75" className="fill-turmeric" />
      </svg>
      <span className="font-display text-display-m leading-none tracking-tight">
        {BRAND.name}
      </span>
      {badge && (
        <span className="px-2 py-0.5 rounded-sm bg-sunk border border-rule text-caption font-mono uppercase text-ink-soft">
          {badge}
        </span>
      )}
    </Link>
  );
}
