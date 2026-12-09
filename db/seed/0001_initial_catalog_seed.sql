-- ============================================================================
-- db/seed/0001_initial_catalog_seed.sql
-- Purpose: Idempotent reference seed for Pakistani Testing Agencies ONLY.
--          No dummy exams, subjects, MCQs, or demo users are seeded here.
-- ============================================================================

begin;

-- Testing Agencies (`theme_accent` maps to Kashi & Kaghaz design tokens in UI_UX_DESIGN_LANGUAGE.md §6.4)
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

commit;
