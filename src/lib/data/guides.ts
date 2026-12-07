export interface StudyGuide {
  slug: string;
  agencyTag: string;
  readTimeMinutes: number;
  title: string;
  summary: string;
  relatedJobSlug: string;
  relatedJobLabel: string;
  sections: Array<{
    heading: string;
    paragraphs: string[];
  }>;
}

export const STUDY_GUIDES: StudyGuide[] = [
  {
    slug: "ppsc-negative-marking-strategy",
    agencyTag: "PPSC · Strategy",
    readTimeMinutes: 5,
    title: "Mastering PPSC -0.25 Negative Marking Without Leaving Marks Behind",
    summary:
      "When to guess, when to leave an OMR bubble blank, and how the 50/50 elimination rule protects your final merit score.",
    relatedJobSlug: "ppsc-intelligence-officer-bs16",
    relatedJobLabel: "PPSC Intelligence Officer (BS-16)",
    sections: [
      {
        heading: "1. Understand the Expected Value Math",
        paragraphs: [
          "In a standard 100-MCQ PPSC paper (+1.00 right, -0.25 wrong, 0.00 skipped), pure blind guessing across 4 options has an expected value of exactly zero: (1/4 × +1) + (3/4 × -0.25) = +0.0625, which barely offsets anxiety and time loss.",
          "The moment you can eliminate even ONE clearly false distractor (leaving 3 choices), expected value climbs to +0.167 per question. Eliminating TWO distractors (50/50) yields +0.375 per question — statistically worth attempting every single time.",
        ],
      },
      {
        heading: "2. The Three-Pass OMR Sweep",
        paragraphs: [
          "Pass 1 (first 40 minutes): Answer every question you know within 30 seconds. Do not stall on long Math or Geography puzzles — hit Mark for Review and move forward.",
          "Pass 2 (minutes 40–75): Return strictly to 50/50 marked questions. Use logical elimination and commit cleanly without second-guessing your first strong recall.",
          "Pass 3 (final 15 minutes): Audit your blank bubbles. Leave pure blind guesses blank (0.00 penalty) rather than donating -0.25 marks.",
        ],
      },
      {
        heading: "3. Watch Your Answer-Change Habit",
        paragraphs: [
          "Forensic mock data shows candidates frequently erase a correct initial pick under late-clock panic. Track your 'Changed Answer' losses on your Gazette Result Card after every timed mock.",
        ],
      },
    ],
  },
  {
    slug: "ppsc-intelligence-officer-syllabus-guide",
    agencyTag: "PPSC · Syllabus",
    readTimeMinutes: 6,
    title: "PPSC Intelligence Officer (BS-16): Complete 10-Subject Study Blueprint",
    summary:
      "How to allocate daily Prepare drills across General Knowledge, Pakistan Studies, Everyday Science, English, Computer, and Basic Math.",
    relatedJobSlug: "ppsc-intelligence-officer-bs16",
    relatedJobLabel: "PPSC Intelligence Officer (BS-16)",
    sections: [
      {
        heading: "1. High-Weight Subjects Drive Merit",
        paragraphs: [
          "PPSC's one-paper syllabus spreads 100 MCQs across 10 core areas, with General Knowledge, Pakistan Studies, Current Affairs, English, and Everyday Science forming the heaviest scoring backbone.",
          "Instead of reading static 800-page books passively, measure subject-level mastery weekly and direct 60% of your Prepare drills to your lowest-mastery high-weight subjects.",
        ],
      },
      {
        heading: "2. Daily 30-MCQ Mix Formula",
        paragraphs: [
          "Use the 70% Unseen / 30% Wrong Recovery mix every day. Fresh MCQs push syllabus coverage steadily toward 100%, while spaced review forces missed facts into long-term memory.",
        ],
      },
    ],
  },
  {
    slug: "psca-pco-exam-pattern-checklist",
    agencyTag: "PSCA · Pattern",
    readTimeMinutes: 4,
    title: "PSCA Police Communication Officer (PCO) 2026: Exam Pattern & Preparation Checklist",
    summary:
      "Key focus areas for Punjab Safe Cities Authority PCO written screening — communication skills, IT fundamentals, and situational awareness.",
    relatedJobSlug: "psca-pco-2026",
    relatedJobLabel: "PSCA Police Communication Officer (PCO)",
    sections: [
      {
        heading: "1. Balanced Domain Coverage",
        paragraphs: [
          "Unlike generic clerical tests, PSCA PCO tests blend English Comprehension, Computer & IT Networking basics, Logical Reasoning, and Punjab/Pakistan general awareness.",
          "Because there is no negative marking penalty on standard PCO patterns, time discipline matters even more — aim to leave zero blanks on the OMR sheet.",
        ],
      },
      {
        heading: "2. Timed Mini Mocks Before Full Sittings",
        paragraphs: [
          "Start with 25-MCQ Quick Sprint mocks during weeknights to build a sub-50-second pace per question, then graduate to full 90-minute simulations two weeks before test day.",
        ],
      },
    ],
  },
  {
    slug: "spaced-repetition-for-one-paper-mcqs",
    agencyTag: "Study Science",
    readTimeMinutes: 4,
    title: "Why Retrieval Practice & 2x Mastery Beats Reading Solved PDF Guides",
    summary:
      "How active recall, immediate 'Why' margin notes, and requiring two consecutive confident solves eliminate false familiarity.",
    relatedJobSlug: "ppsc-intelligence-officer-bs16",
    relatedJobLabel: "Explore PPSC Intelligence Officer Track",
    sections: [
      {
        heading: "1. The Illusion of Competence",
        paragraphs: [
          "Scrolling through highlighted PDFs feels fast because recognizing an answer is effortless. In an examination hall, you must retrieve the fact under pressure with plausible distractors competing for your attention.",
        ],
      },
      {
        heading: "2. The 2x Confident Mastery Rule",
        paragraphs: [
          "Getting an MCQ right once can be a lucky guess. Requiring two separate confident solves — separated by spaced intervals — guarantees genuine retention before an item leaves your active practice queue.",
        ],
      },
    ],
  },
];

export function getGuideBySlug(slug: string): StudyGuide | undefined {
  return STUDY_GUIDES.find((g) => g.slug === slug);
}
