BEGIN IMMEDIATE;
CREATE INDEX IF NOT EXISTS "Notification_user_recent_idx"
    ON "Notification" ("userId", "createdAt" DESC, "id" DESC);
CREATE INDEX IF NOT EXISTS "Notification_user_type_recent_idx"
    ON "Notification" ("userId", "type", "createdAt" DESC, "id" DESC);
CREATE INDEX IF NOT EXISTS "VaultPassword_user_folder_present_idx"
    ON "VaultPassword" ("userId") WHERE "folder" IS NOT NULL;
COMMIT;
