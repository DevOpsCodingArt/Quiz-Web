import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getGuideBySlug } from "@/lib/data/guides";
import { GazetteHeader } from "@/components/layout/GazetteHeader";
import { GazetteFooter } from "@/components/layout/GazetteFooter";

interface GuideArticlePageProps {
  params: Promise<{ slug: string }>;
}

async function GuideArticleContent({ params }: GuideArticlePageProps) {
  const { slug } = await params;
  const guide = getGuideBySlug(slug);
  if (!guide) notFound();

  return (
    <main className="flex-1 mx-auto w-full max-w-reading px-4 sm:px-6 py-10 sm:py-14 space-y-8">
      <Link
        href="/guides"
        className="inline-block text-caption font-ui font-semibold text-lapis hover:underline"
      >
        ← All Study Guides
      </Link>

      <article className="sheet-card p-6 sm:p-9 space-y-6">
        <header className="space-y-3 border-b border-dashed border-rule-strong pb-5">
          <div className="flex items-center gap-3 text-caption font-mono">
            <span className="px-2 py-0.5 rounded-xs border border-lapis-border bg-lapis-tint text-lapis font-semibold uppercase">
              {guide.agencyTag}
            </span>
            <span className="text-ink-muted">
              {guide.readTimeMinutes} min read
            </span>
          </div>

          <h1 className="font-display text-display-l text-ink leading-tight">
            {guide.title}
          </h1>
          <p className="font-read text-body text-ink-soft">{guide.summary}</p>
        </header>

        <div className="space-y-6">
          {guide.sections.map((sec) => (
            <section key={sec.heading} className="space-y-2.5">
              <h2 className="font-ui text-section font-semibold text-ink">
                {sec.heading}
              </h2>
              {sec.paragraphs.map((p, idx) => (
                <p
                  key={idx}
                  className="font-read text-read text-ink-soft leading-relaxed"
                >
                  {p}
                </p>
              ))}
            </section>
          ))}
        </div>

        {/* Related Job CTA */}
        <div className="mt-8 pt-6 border-t border-rule flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-caption font-mono uppercase text-turmeric-ink font-semibold">
              Put This Into Practice
            </p>
            <p className="font-ui text-ui font-semibold text-ink">
              {guide.relatedJobLabel}
            </p>
          </div>

          <Link
            href={guide.relatedJobSlug ? `/jobs/${guide.relatedJobSlug}` : "/jobs"}
            className="btn-turmeric inline-flex items-center justify-center min-h-11 px-5 text-ui font-ui font-semibold whitespace-nowrap"
          >
            {guide.relatedJobSlug
              ? "View Syllabus & Sample MCQs →"
              : "Browse Open Job Tracks →"}
          </Link>
        </div>
      </article>
    </main>
  );
}

export default function GuideArticlePage({ params }: GuideArticlePageProps) {
  return (
    <div className="min-h-dvh flex flex-col bg-kashi grain">
      <GazetteHeader />
      <Suspense
        fallback={
          <div className="mx-auto w-full max-w-reading px-4 py-12">
            <div className="h-96 rounded-md bg-sheet border border-rule animate-pulse" />
          </div>
        }
      >
        <GuideArticleContent params={params} />
      </Suspense>
      <GazetteFooter />
    </div>
  );
}
