-- Run only after 001, 002 and 003 on a disposable PostgreSQL database.
BEGIN;
SET LOCAL plpgsql.check_asserts = on;
SET LOCAL TIME ZONE 'Asia/Kolkata';

INSERT INTO public."User" ("id", "emailLookupHash", "emailEncrypted", "passwordHash", "recoveryHash", "updatedAt")
SELECT id, 'lookup-' || id, 'fixture-email-envelope', 'fixture-auth-verifier', 'fixture-recovery-verifier', timestamp '2026-01-01'
FROM unnest(ARRAY['fixture-owner', 'fixture-member', 'fixture-other', 'fixture-auditor', 'fixture-suspended']) AS fixture(id);

INSERT INTO public."VaultPassword"
    ("id", "userId", "siteEncrypted", "siteNonce", "usernameEncrypted", "usernameNonce",
     "passwordEncrypted", "passwordNonce", "createdAt", "updatedAt", "deletedAt")
VALUES
    ('fixture-item-3', 'fixture-owner', 'ciphertext', 'nonce', 'ciphertext', 'nonce', 'opaque-v3', 'nonce', '2026-01-02', '2026-01-02', NULL),
    ('fixture-item-2', 'fixture-owner', 'ciphertext', 'nonce', 'ciphertext', 'nonce', 'opaque-v2', 'nonce', '2026-01-02', '2026-01-02', NULL),
    ('fixture-item-1', 'fixture-owner', 'ciphertext', 'nonce', 'ciphertext', 'nonce', 'opaque-v1', 'nonce', '2026-01-01', '2026-01-01', NULL),
    ('fixture-trash', 'fixture-owner', 'ciphertext', 'nonce', 'ciphertext', 'nonce', 'opaque-trash', 'nonce', '2026-01-04', '2026-01-04', '2026-01-05'),
    ('fixture-other-item', 'fixture-other', 'ciphertext', 'nonce', 'ciphertext', 'nonce', 'opaque-other', 'nonce', '2026-01-05', '2026-01-05', NULL);

INSERT INTO public."VaultItemKeyEnvelope" ("vaultItemId", "wrappedItemKey", "itemKeyWrapNonce", "updatedAt")
VALUES ('fixture-item-3', 'opaque-wrapped-key', 'opaque-nonce', '2026-01-02');

INSERT INTO public."UserSession"
    ("id", "userId", "sessionTokenHash", "csrfTokenHash", "lastSeenAt", "expiresAt", "revokedAt")
VALUES
    ('fixture-session', 'fixture-owner', 'fixture-live-digest', 'fixture-csrf-digest', '2026-01-01', '2099-01-01', NULL),
    ('fixture-revoked-session', 'fixture-owner', 'fixture-revoked-digest', 'fixture-csrf-digest', '2026-01-01', '2099-01-01', '2026-01-01'),
    ('fixture-expired-session', 'fixture-owner', 'fixture-expired-digest', 'fixture-csrf-digest', '2026-01-01', '2020-01-01', NULL);

INSERT INTO public."Organization" ("id", "name", "slug", "createdByUserId", "updatedAt")
VALUES
    ('fixture-org-a', 'Fixture A', 'fixture-org-a', 'fixture-owner', '2026-01-01'),
    ('fixture-org-b', 'Fixture B', 'fixture-org-b', 'fixture-other', '2026-01-01');

INSERT INTO public."OrganizationMember" ("id", "organizationId", "userId", "role", "status", "updatedAt")
VALUES
    ('fixture-member-owner', 'fixture-org-a', 'fixture-owner', 'owner', 'active', '2026-01-01'),
    ('fixture-member-direct', 'fixture-org-a', 'fixture-member', 'member', 'active', '2026-01-01'),
    ('fixture-member-auditor', 'fixture-org-a', 'fixture-auditor', 'auditor', 'active', '2026-01-01'),
    ('fixture-member-suspended', 'fixture-org-a', 'fixture-suspended', 'admin', 'suspended', '2026-01-01'),
    ('fixture-member-other', 'fixture-org-b', 'fixture-other', 'owner', 'active', '2026-01-01');

INSERT INTO public."OrganizationGroup" ("id", "organizationId", "name", "updatedAt")
VALUES ('fixture-group', 'fixture-org-a', 'Fixture group', '2026-01-01');
INSERT INTO public."OrganizationGroupMember" ("id", "groupId", "organizationMemberId")
VALUES ('fixture-group-row', 'fixture-group', 'fixture-member-direct');

INSERT INTO public."OrganizationVault"
    ("id", "organizationId", "nameEncrypted", "status", "createdByMemberId", "updatedAt", "deletedAt")
VALUES
    ('fixture-vault-active', 'fixture-org-a', 'opaque-vault-a', 'active', 'fixture-member-owner', '2026-01-01', NULL),
    ('fixture-vault-archived', 'fixture-org-a', 'opaque-vault-archive', 'archived', 'fixture-member-owner', '2026-01-01', NULL),
    ('fixture-vault-deleted', 'fixture-org-a', 'opaque-vault-deleted', 'active', 'fixture-member-owner', '2026-01-01', '2026-01-02'),
    ('fixture-vault-other', 'fixture-org-b', 'opaque-vault-b', 'active', 'fixture-member-other', '2026-01-01', NULL);

INSERT INTO public."OrganizationVaultPermission"
    ("id", "vaultId", "subjectType", "subjectId", "canRead", "canWrite", "canExport", "updatedAt")
VALUES
    ('fixture-direct-read', 'fixture-vault-active', 'member', 'fixture-member-direct', true, false, false, '2026-01-01'),
    ('fixture-group-write', 'fixture-vault-active', 'group', 'fixture-group', false, true, true, '2026-01-01'),
    ('fixture-direct-archive', 'fixture-vault-archived', 'member', 'fixture-member-direct', true, false, false, '2026-01-01');

INSERT INTO public."OrganizationActivityLog" ("id", "organizationId", "actorMemberId", "actionType", "createdAt")
VALUES
    ('fixture-log-before', 'fixture-org-a', 'fixture-member-owner', 'test', '2026-03-01 04:59:59.999'),
    ('fixture-log-first', 'fixture-org-a', 'fixture-member-owner', 'test', '2026-03-01 05:00:00'),
    ('fixture-log-same-1', 'fixture-org-a', 'fixture-member-owner', 'test', '2026-03-08 07:00:00'),
    ('fixture-log-same-2', 'fixture-org-a', 'fixture-member-owner', 'test', '2026-03-08 07:00:00'),
    ('fixture-log-last', 'fixture-org-a', 'fixture-member-owner', 'test', '2026-04-01 03:59:59.999'),
    ('fixture-log-after', 'fixture-org-a', 'fixture-member-owner', 'test', '2026-04-01 04:00:00'),
    ('fixture-log-other', 'fixture-org-b', 'fixture-member-other', 'test', '2026-03-08 07:00:00');

DO $verify$
DECLARE
    ids text[];
    chosen record;
    total bigint;
BEGIN
    ASSERT (SELECT abs(extract(epoch FROM "createdAt" - (current_timestamp AT TIME ZONE 'UTC'))) < 1
            FROM public."User" WHERE "id" = 'fixture-owner'),
        'Timestamp defaults write UTC even on a non-UTC connection';

    SELECT array_agg((p.item)."id" ORDER BY (p.item)."createdAt" DESC, (p.item)."id" DESC)
    INTO ids FROM zerokey_queries.personal_vault_page('fixture-owner', p_page_size => 2) AS p;
    ASSERT ids = ARRAY['fixture-item-3', 'fixture-item-2'], 'Owner sees only their active vault items';

    SELECT array_agg((p.item)."id" ORDER BY (p.item)."createdAt" DESC, (p.item)."id" DESC)
    INTO ids FROM zerokey_queries.personal_vault_page('fixture-owner', false, timestamp '2026-01-02', 'fixture-item-3', 2) AS p;
    ASSERT ids = ARRAY['fixture-item-2', 'fixture-item-1'], 'Equal timestamps stay reachable across pages';

    SELECT (p.item)."passwordEncrypted" AS encrypted, (p.item_key_envelope)."wrappedItemKey" AS wrapped
    INTO chosen FROM zerokey_queries.personal_vault_page('fixture-owner', p_page_size => 1) AS p;
    ASSERT chosen.encrypted = 'opaque-v3' AND chosen.wrapped = 'opaque-wrapped-key', 'Stored envelopes pass through unchanged';

    SELECT array_agg((p.item)."id") INTO ids FROM zerokey_queries.personal_vault_page('fixture-owner', true) AS p;
    ASSERT ids = ARRAY['fixture-trash'], 'Trash page excludes active records';
    ASSERT NOT EXISTS (SELECT 1 FROM zerokey_queries.personal_vault_page('fixture-none')), 'Unknown user returns no rows';
    BEGIN
        PERFORM 1 FROM zerokey_queries.personal_vault_page('fixture-owner', p_before_id => 'missing-date');
        RAISE EXCEPTION 'Expected invalid cursor';
    EXCEPTION WHEN invalid_parameter_value THEN
        NULL;
    END;

    ASSERT (SELECT session_id FROM zerokey_queries.active_session('fixture-live-digest')) = 'fixture-session', 'Current session resolves';
    ASSERT NOT EXISTS (SELECT 1 FROM zerokey_queries.active_session('fixture-revoked-digest')), 'Revocation is authoritative';
    ASSERT NOT EXISTS (SELECT 1 FROM zerokey_queries.active_session('fixture-expired-digest')), 'Expired sessions are excluded';

    SELECT * INTO chosen FROM zerokey_queries.organization_vault_permissions('fixture-org-a', 'fixture-member');
    ASSERT chosen.vault_id = 'fixture-vault-active' AND chosen.can_read AND chosen.can_write AND chosen.can_export
        AND NOT chosen.can_manage, 'Group and direct grants merge without escalating management';
    ASSERT (SELECT count(*) FROM zerokey_queries.organization_vault_permissions('fixture-org-a', 'fixture-owner', true)) = 2,
        'Privileged actor can include archived vaults but never deleted vaults';
    ASSERT NOT EXISTS (SELECT 1 FROM zerokey_queries.organization_vault_permissions('fixture-org-a', 'fixture-suspended', true)),
        'A suspended admin has no permission';
    ASSERT NOT EXISTS (SELECT 1 FROM zerokey_queries.organization_vault_permissions('fixture-org-a', 'fixture-other', true)),
        'A different organization owner has no permission';

    SELECT array_agg(p.event_id ORDER BY p.created_at DESC, p.event_id DESC) INTO ids
    FROM zerokey_queries.organization_audit_page(
        'fixture-org-a', 'fixture-auditor', timestamp '2026-03-01 05:00', timestamp '2026-04-01 04:00',
        timestamp '2026-03-08 07:00', 'fixture-log-same-2', 10
    ) AS p;
    ASSERT ids = ARRAY['fixture-log-same-1', 'fixture-log-first'], 'Authorized audit pages use bounded windows and stable cursors';
    ASSERT NOT EXISTS (SELECT 1 FROM zerokey_queries.organization_audit_page('fixture-org-a', 'fixture-member')), 'Audit is role-gated';

    SELECT sum(event_count), count(*) INTO chosen
    FROM zerokey_queries.organization_activity_month('fixture-org-a', 'fixture-auditor', date '2026-03-01', 'America/New_York');
    ASSERT chosen.sum = 4 AND chosen.count = 31, 'Full local month includes real DST boundaries and excludes other tenants';
    SELECT event_count INTO total
    FROM zerokey_queries.organization_activity_month('fixture-org-a', 'fixture-auditor', date '2026-03-01', 'America/New_York')
    WHERE activity_date = date '2026-03-31';
    ASSERT total = 1, 'End of local month is exclusive';
    ASSERT (SELECT count(*) FROM zerokey_queries.organization_activity_month('fixture-org-a', 'fixture-owner', date '2024-02-01')) = 29,
        'Leap month emits 29 dates even with no events';
    ASSERT NOT EXISTS (SELECT 1 FROM zerokey_queries.organization_activity_month('fixture-org-a', 'fixture-other', date '2026-03-01')),
        'Unauthorized aggregate returns no rows';

    BEGIN
        PERFORM 1 FROM zerokey_queries.organization_audit_page('fixture-org-a', 'fixture-auditor', p_page_size => 201);
        RAISE EXCEPTION 'Expected a bounded page size';
    EXCEPTION WHEN invalid_parameter_value THEN
        NULL;
    END;

    BEGIN
        PERFORM 1 FROM zerokey_queries.organization_activity_month('fixture-org-a', 'fixture-auditor', date '2026-03-01', 'invalid zone');
        RAISE EXCEPTION 'Expected an invalid named time zone';
    EXCEPTION WHEN invalid_parameter_value THEN
        NULL;
    END;

    BEGIN
        INSERT INTO public."OrganizationAccessGrant"
            ("id", "organizationId", "vaultId", "organizationMemberId", "grantCiphertext")
        VALUES ('fixture-mismatch', 'fixture-org-a', 'fixture-vault-active', 'fixture-member-other', 'opaque-fixture');
        RAISE EXCEPTION 'Expected a same-tenant constraint';
    EXCEPTION WHEN foreign_key_violation THEN
        NULL;
    END;

    INSERT INTO public."SecretShareLink"
        ("id", "userId", "vaultItemId", "token", "itemLabel", "encryptedPayload", "payloadNonce", "expiresAt", "updatedAt")
    VALUES ('fixture-share', 'fixture-owner', 'fixture-item-1', 'fixture-lookup', 'Fixture share', 'opaque-fixture', 'nonce', '2099-01-01', '2026-01-01');
    DELETE FROM public."VaultPassword" WHERE "id" = 'fixture-item-1';
    ASSERT (SELECT "vaultItemId" IS NULL AND "userId" = 'fixture-owner' FROM public."SecretShareLink" WHERE "id" = 'fixture-share'),
        'Deleting an item clears only the share reference';

    ASSERT NOT EXISTS (
        SELECT 1 FROM pg_proc AS p
        JOIN pg_namespace AS n ON n.oid = p.pronamespace
        CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) AS privileges
        WHERE n.nspname = 'zerokey_queries' AND privileges.grantee = 0 AND privileges.privilege_type = 'EXECUTE'
    ), 'Query functions are not executable by PUBLIC';
END;
$verify$;

ROLLBACK;
