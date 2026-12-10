-- Allow `request_job_access` telemetry events in `private.user_activity_log`
ALTER TABLE private.user_activity_log
  DROP CONSTRAINT IF EXISTS user_activity_log_event_type_check;

ALTER TABLE private.user_activity_log
  ADD CONSTRAINT user_activity_log_event_type_check
  CHECK (
    event_type IN (
      'login',
      'logout',
      'enroll_job',
      'request_job_access',
      'prepare_start',
      'prepare_finish',
      'mock_start',
      'mock_submit',
      'bookmark',
      'save_note',
      'report_mcq',
      'bank_search',
      'data_export',
      'job_reset',
      'profile_update',
      'page_visit'
    )
  );
