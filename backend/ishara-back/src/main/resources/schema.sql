-- Idempotent schema tweaks applied on startup (spring.sql.init.mode=always).
-- Hibernate ddl-auto=update owns table/column creation; this file holds the
-- constraints/indexes Hibernate cannot express via JPA annotations.

-- Prevent duplicate *active* participant rows for the same (meeting, user).
-- Partial unique index: historical rows (left_at IS NOT NULL) are exempt, so
-- re-joins across a meeting's lifetime still work. Backs the concurrent-knock
-- guard in MeetingParticipantService.joinMeeting / ActiveParticipantRegistrar.
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_participant
    ON meeting_participants (meeting_id, user_id)
    WHERE left_at IS NULL;
