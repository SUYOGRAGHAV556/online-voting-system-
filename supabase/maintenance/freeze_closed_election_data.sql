-- Run as the database owner after elections close, outside an explicit transaction.
-- This freezes old tuple XIDs in the live tables; it does not erase WAL, logs, or backups.
VACUUM (FREEZE, ANALYZE) public.voter_registrations;
VACUUM (FREEZE, ANALYZE) public.candidate_totals;
