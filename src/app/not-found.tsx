import type { Metadata } from "next";
import { BRAND } from "@/lib/brand";
import { GazetteHeader } from "@/components/layout/GazetteHeader";
import { GazetteFooter } from "@/components/layout/GazetteFooter";
import { ErrorStateView } from "@/components/ui/ErrorStateView";

export const metadata: Metadata = {
  title: `Page Not Found · ${BRAND.name}`,
  description: "The requested page or job track could not be found.",
};

export default function NotFound() {
  return (
    <div className="min-h-dvh flex flex-col bg-kashi grain">
      <GazetteHeader />
      <main className="flex-1 flex items-center justify-center">
        <ErrorStateView
          code="404"
          eyebrow="Page Not Found"
          title="This page or exam track does not exist"
          description="The link may be mistyped, expired, or restricted to an authorized account. Choose a destination below to continue."
          links={[
            { href: "/my-jobs", label: "Open My Jobs →", variant: "primary" },
            { href: "/jobs", label: "Browse Open Jobs", variant: "outline" },
            { href: "/", label: "Return Home", variant: "outline" },
          ]}
        />
      </main>
      <GazetteFooter />
    </div>
  );
}
