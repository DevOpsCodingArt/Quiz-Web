import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";

type ButtonVariant = "lapis" | "turmeric" | "outline" | "ghost";
type ButtonSize = "sm" | "md" | "lg";

interface SharedProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  children: ReactNode;
}

type LinkButtonProps = SharedProps & {
  href: string;
};

type NativeButtonProps = SharedProps &
  ButtonHTMLAttributes<HTMLButtonElement> & {
    href?: undefined;
  };

export type ButtonProps = LinkButtonProps | NativeButtonProps;

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  lapis: "btn-lapis font-semibold",
  turmeric: "btn-turmeric font-semibold",
  outline:
    "bg-transparent text-ink border border-rule-strong rounded-sheet font-medium hover:bg-paper-hover hover:border-ink transition-colors",
  ghost:
    "bg-transparent text-ink-soft rounded-sheet font-medium hover:text-ink hover:bg-paper-hover transition-colors",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "min-h-10 px-3.5 text-ui gap-2",
  md: "min-h-tap px-5 text-ui gap-2",
  lg: "min-h-13 px-6 text-option gap-2.5",
};

function isLinkProps(props: ButtonProps): props is LinkButtonProps {
  return typeof props.href === "string";
}

export function Button(props: ButtonProps) {
  const { variant = "lapis", size = "md", className = "", children } = props;

  const classes = [
    "inline-flex items-center justify-center whitespace-nowrap select-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed",
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    className,
  ]
    .filter(Boolean)
    .join(" ");

  if (isLinkProps(props)) {
    return (
      <Link href={props.href} className={classes}>
        {children}
      </Link>
    );
  }

  const { type = "button", ...buttonAttrs } = props;
  delete buttonAttrs.variant;
  delete buttonAttrs.size;
  delete buttonAttrs.className;
  delete buttonAttrs.children;

  return (
    <button type={type} className={classes} {...buttonAttrs}>
      {children}
    </button>
  );
}
