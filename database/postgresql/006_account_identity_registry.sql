BEGIN;

CREATE TABLE public."AccountIdentityClaim" (
    "userId" TEXT PRIMARY KEY REFERENCES public."User" (id) ON DELETE CASCADE,
    "fingerprint" TEXT NOT NULL UNIQUE CHECK ("fingerprint" ~ '^[a-f0-9]{64}$')
);

CREATE TABLE public."AccountIdentityRegistry" (
    "active" BOOLEAN PRIMARY KEY CHECK ("active"),
    "keyCheck" TEXT NOT NULL CHECK ("keyCheck" ~ '^[a-f0-9]{64}$')
);

CREATE FUNCTION public.require_account_identity_claim() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
    IF EXISTS (SELECT FROM public."AccountIdentityRegistry" WHERE "active")
        AND EXISTS (SELECT FROM public."User" WHERE id = NEW.id)
        AND NOT EXISTS (SELECT FROM public."AccountIdentityClaim" WHERE "userId" = NEW.id) THEN
        RAISE EXCEPTION 'Account identity claim is required' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER require_account_identity_claim
AFTER INSERT ON public."User" DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.require_account_identity_claim();

COMMIT;
