const STEPS = [
  {
    num: "01",
    label: "Pick Your Job",
    title: "Select a track, keep progress separate",
    body: "Enroll in PPSC Intelligence Officer, PSCA Safe City PCO, or upcoming posts. Each job tracks its own coverage, accuracy, and readiness independently.",
  },
  {
    num: "02",
    label: "Prepare Mode",
    title: "Unseen, Wrong, or Mix — on your timer",
    body: "Choose exact MCQ count and pace (No limit, Relaxed, Exam pace, Speed, or Custom minutes). See the correct option plus Why & Extra Info right after every answer.",
  },
  {
    num: "03",
    label: "Mock Simulation",
    title: "Real exam rules, forensic post-submit review",
    body: "Run timed 100-MCQ full mocks or mini mocks with official negative marking. Answers stay hidden until submit, then unlock with full explanations filtered by Wrong and Skipped.",
  },
] as const;

export function HowItWorksStrip() {
  return (
    <section
      id="how-it-works"
      className="border-t border-rule bg-paper py-14 lg:py-18"
    >
      <div className="mx-auto max-w-app px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="space-y-1.5">
          <p className="text-caption font-mono uppercase text-ink-muted">
            Study Loop
          </p>
          <h2 className="font-display text-display-l text-ink">
            Built around retrieval, not endless scrolling.
          </h2>
        </div>

        <ol className="grid grid-cols-1 md:grid-cols-3 border-t border-b border-rule divide-y md:divide-y-0 md:divide-x divide-rule">
          {STEPS.map((step) => (
            <li
              key={step.num}
              className="py-6 md:py-8 md:px-6 first:md:pl-0 last:md:pr-0 space-y-3"
            >
              <div className="flex items-center gap-3">
                <span className="omr-bubble" data-filled="true" aria-hidden="true">
                  <span>{step.num}</span>
                </span>
                <span className="text-caption font-mono uppercase text-turmeric-ink font-semibold">
                  {step.label}
                </span>
              </div>
              <h3 className="text-heading font-ui font-bold text-ink">
                {step.title}
              </h3>
              <p className="text-read font-read text-ink-soft">{step.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
