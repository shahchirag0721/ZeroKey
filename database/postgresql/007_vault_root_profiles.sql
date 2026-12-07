BEGIN;

ALTER TABLE public."UserKdfMaterial"
    ADD COLUMN IF NOT EXISTS "rootGeneration" INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS "masterWrapProfile" TEXT,
    ADD COLUMN IF NOT EXISTS "recoveryWrapProfile" TEXT;

COMMIT;
