-- ============================================================================
-- 0013_fix_export_my_data_volatile.sql
-- Purpose: Mark `public.export_my_data()` as VOLATILE because it calls
--          `private.check_rate_limit(...)` which inserts/updates rate buckets.
-- ============================================================================

alter function public.export_my_data() volatile;
