-- Run as a separate psql file. Concurrent index builds cannot run in a transaction.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "Notification_user_recent_idx"
    ON public."Notification" ("userId", "createdAt" DESC, "id" DESC);
CREATE INDEX CONCURRENTLY IF NOT EXISTS "Notification_user_type_recent_idx"
    ON public."Notification" ("userId", "type", "createdAt" DESC, "id" DESC);
CREATE INDEX CONCURRENTLY IF NOT EXISTS "VaultPassword_user_folder_present_idx"
    ON public."VaultPassword" ("userId") WHERE "folder" IS NOT NULL;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_index
        WHERE indexrelid IN (
            'public."Notification_user_recent_idx"'::regclass,
            'public."Notification_user_type_recent_idx"'::regclass,
            'public."VaultPassword_user_folder_present_idx"'::regclass
        ) AND NOT indisvalid
    ) THEN
        RAISE EXCEPTION 'An index is invalid. Repair it before using this migration.';
    END IF;
END
$$;
