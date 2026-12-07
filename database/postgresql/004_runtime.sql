BEGIN;

CREATE TABLE public.auth_attempts (
    bucket TEXT PRIMARY KEY,
    count INTEGER NOT NULL CHECK (count >= 0),
    tier INTEGER NOT NULL CHECK (tier BETWEEN 0 AND 30),
    until_ms BIGINT NOT NULL CHECK (until_ms >= 0),
    expires_ms BIGINT NOT NULL CHECK (expires_ms >= until_ms),
    revision TEXT NOT NULL
);
CREATE INDEX auth_attempts_expiry ON public.auth_attempts (expires_ms, bucket);

ALTER TABLE public."AdminBillingSubscription" ADD COLUMN "paymentMethodsJson" TEXT;
ALTER TABLE public."AdminBillingInvoice" ADD COLUMN "externalId" TEXT;
ALTER TABLE public."AdminBillingReconciliationRun" ADD COLUMN "externalId" TEXT;
CREATE UNIQUE INDEX "AdminBillingInvoice_organizationId_externalId_key"
    ON public."AdminBillingInvoice" ("organizationId", "externalId");
CREATE UNIQUE INDEX "AdminBillingReconciliationRun_organizationId_externalId_key"
    ON public."AdminBillingReconciliationRun" ("organizationId", "externalId");

COMMIT;
