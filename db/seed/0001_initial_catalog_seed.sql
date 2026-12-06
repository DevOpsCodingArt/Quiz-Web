-- ============================================================================
-- db/seed/0001_initial_catalog_seed.sql
-- Purpose: Idempotent initial catalog seed for Pakistani Testing Agencies and
--          the first two flagship Job Tracks:
--            1) PPSC Intelligence Officer (BS-16) — 100 MCQs, 90 min, -0.25
--            2) PSCA Police Communication Officer (PCO 2026) — 100 MCQs, 90 min, 0.00
-- ============================================================================

begin;

-- 1. Testing Agencies (`theme_accent` maps to Kashi & Kaghaz design tokens in UI_UX_DESIGN_LANGUAGE.md §6.4)
insert into public.agencies (slug, name, short_name, theme_accent, website_url, display_order)
values
  ('ppsc', 'Punjab Public Service Commission',     'PPSC', 'lapis',    'https://www.ppsc.gop.pk', 1),
  ('psca', 'Punjab Safe Cities Authority',         'PSCA', 'firoza',   'https://psca.gop.pk',     2),
  ('fpsc', 'Federal Public Service Commission',    'FPSC', 'sabz',     'https://www.fpsc.gov.pk', 3),
  ('nts',  'National Testing Service — Pakistan',  'NTS',  'turmeric', 'https://www.nts.org.pk',  4)
on conflict (slug) do update
  set name          = excluded.name,
      short_name    = excluded.short_name,
      theme_accent  = excluded.theme_accent,
      website_url   = excluded.website_url,
      display_order = excluded.display_order;

-- 2. Flagship Job Track #1: PPSC Intelligence Officer (BS-16)
insert into public.exams (
  agency_id, slug, roll_prefix, title, short_title, bps_scale, department, category,
  description, mock_total_questions, mock_duration_minutes,
  marks_per_correct, negative_marking_penalty, passing_percentage,
  free_daily_mcq_limit, free_mock_limit, has_urdu, is_published, display_order
)
values (
  (select id from public.agencies where slug = 'ppsc'),
  'ppsc-intelligence-officer-bs16',
  'PPSC-IO',
  'PPSC Intelligence Officer (BS-16)',
  'PPSC Intelligence Officer',
  'BS-16',
  'Special Branch, Punjab Police',
  'Law Enforcement & General Ability',
  'One-Paper 100-MCQ competitive screening test across 10 general ability subjects with 0.25 negative marking.',
  100,
  90,
  1.00,
  0.25,
  40.00,
  30,
  1,
  true,
  true,
  1
)
on conflict (slug) do update
  set title                    = excluded.title,
      short_title              = excluded.short_title,
      bps_scale                = excluded.bps_scale,
      department               = excluded.department,
      mock_total_questions     = excluded.mock_total_questions,
      mock_duration_minutes    = excluded.mock_duration_minutes,
      negative_marking_penalty = excluded.negative_marking_penalty,
      has_urdu                 = excluded.has_urdu;

-- PPSC Intelligence Officer (BS-16) — 10 Syllabus Subjects
with ppsc_exam as (
  select id as exam_id from public.exams where slug = 'ppsc-intelligence-officer-bs16'
)
insert into public.subjects (exam_id, name, slug, syllabus_weight_label, weight_pct, mock_allocation, display_order)
select
  ppsc_exam.exam_id, v.name, v.slug, v.w_label, v.w_pct, v.alloc, v.ord
from ppsc_exam
cross join (
  values
    ('Pakistan Studies',           'pakistan-studies',           '15%', 15.00, 15, 1),
    ('Current Affairs',            'current-affairs',            '15%', 15.00, 15, 2),
    ('General Knowledge',          'general-knowledge',          '15%', 15.00, 15, 3),
    ('Islamic Studies',            'islamic-studies',            '10%', 10.00, 10, 4),
    ('English',                    'english',                    '10%', 10.00, 10, 5),
    ('Everyday Science',           'everyday-science',           '10%', 10.00, 10, 6),
    ('Basic Computer Studies',     'basic-computer-studies',     '10%', 10.00, 10, 7),
    ('Basic Mathematics',          'basic-mathematics',          '5%',   5.00,  5, 8),
    ('Geography',                  'geography',                  '5%',   5.00,  5, 9),
    ('Urdu',                       'urdu',                       '5%',   5.00,  5, 10)
) as v(name, slug, w_label, w_pct, alloc, ord)
on conflict (exam_id, slug) do update
  set name                  = excluded.name,
      syllabus_weight_label = excluded.syllabus_weight_label,
      weight_pct            = excluded.weight_pct,
      mock_allocation       = excluded.mock_allocation,
      display_order         = excluded.display_order;

-- 3. Flagship Job Track #2: PSCA Police Communication Officer (PCO 2026)
insert into public.exams (
  agency_id, slug, roll_prefix, title, short_title, bps_scale, department, category,
  description, mock_total_questions, mock_duration_minutes,
  marks_per_correct, negative_marking_penalty, passing_percentage,
  free_daily_mcq_limit, free_mock_limit, has_urdu, is_published, display_order
)
values (
  (select id from public.agencies where slug = 'psca'),
  'psca-pco-2026',
  'PSCA-PCO',
  'PSCA Safe City Police Communication Officer (PCO)',
  'PSCA Safe City PCO',
  'Contract / Equivalent BS-14+',
  'Punjab Safe Cities Authority',
  'IT, Telecom & Operations',
  'Technical & analytical 100-MCQ screening test covering IT & Networking, Computer/MS Office, AI, Data Science, English, IQ, and Pakistan Affairs with zero negative marking.',
  100,
  90,
  1.00,
  0.00,
  50.00,
  30,
  1,
  true,
  true,
  2
)
on conflict (slug) do update
  set title                    = excluded.title,
      short_title              = excluded.short_title,
      bps_scale                = excluded.bps_scale,
      department               = excluded.department,
      mock_total_questions     = excluded.mock_total_questions,
      mock_duration_minutes    = excluded.mock_duration_minutes,
      negative_marking_penalty = excluded.negative_marking_penalty,
      has_urdu                 = excluded.has_urdu;

-- PSCA Safe City PCO — 7 Syllabus Subjects
with psca_exam as (
  select id as exam_id from public.exams where slug = 'psca-pco-2026'
)
insert into public.subjects (exam_id, name, slug, syllabus_weight_label, weight_pct, mock_allocation, display_order)
select
  psca_exam.exam_id, v.name, v.slug, v.w_label, v.w_pct, v.alloc, v.ord
from psca_exam
cross join (
  values
    ('Basic Computer & MS Office', 'basic-computer-ms-office', '30%', 30.00, 30, 1),
    ('IT & Networking',            'it-and-networking',        '25%', 25.00, 25, 2),
    ('English',                    'english',                  '12%', 12.00, 12, 3),
    ('Pakistan & Current Affairs', 'pakistan-current-affairs', '10%', 10.00, 10, 4),
    ('Data Sciences',              'data-sciences',            '8%',   8.00,  8, 5),
    ('Artificial Intelligence',    'artificial-intelligence',  '8%',   8.00,  8, 6),
    ('IQ & Analytical Reasoning',  'iq-analytical-reasoning',  '7%',   7.00,  7, 7)
) as v(name, slug, w_label, w_pct, alloc, ord)
on conflict (exam_id, slug) do update
  set name                  = excluded.name,
      syllabus_weight_label = excluded.syllabus_weight_label,
      weight_pct            = excluded.weight_pct,
      mock_allocation       = excluded.mock_allocation,
      display_order         = excluded.display_order;

commit;
