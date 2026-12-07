-- Actor identifiers and token digests must come from authenticated server code.
-- These functions run with the caller's privileges and confer no table access.
BEGIN;
CREATE SCHEMA zerokey_queries;

CREATE FUNCTION zerokey_queries.personal_vault_page(
    p_user_id text,
    p_trash_only boolean DEFAULT false,
    p_before_created_at timestamp without time zone DEFAULT NULL,
    p_before_id text DEFAULT NULL,
    p_page_size integer DEFAULT 50
)
RETURNS TABLE (item public."VaultPassword", item_key_envelope public."VaultItemKeyEnvelope")
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path TO pg_catalog
AS $function$
BEGIN
    IF p_trash_only IS NULL OR p_page_size IS NULL OR p_page_size NOT BETWEEN 1 AND 200
        OR (p_before_created_at IS NULL) <> (p_before_id IS NULL) THEN
        RAISE EXCEPTION 'Invalid vault page arguments' USING ERRCODE = '22023';
    END IF;

    RETURN QUERY
    SELECT v, e
    FROM public."VaultPassword" AS v
    LEFT JOIN public."VaultItemKeyEnvelope" AS e ON e."vaultItemId" = v."id"
    WHERE v."userId" = p_user_id
      AND ((v."deletedAt" IS NOT NULL) = p_trash_only)
      AND (p_before_created_at IS NULL
           OR (v."createdAt", v."id") < (p_before_created_at, p_before_id))
    ORDER BY v."createdAt" DESC, v."id" DESC
    LIMIT p_page_size;
END;
$function$;

CREATE FUNCTION zerokey_queries.active_session(p_session_token_hash text)
RETURNS TABLE (
    session_id text, user_id text, device_id text, csrf_token_hash text,
    expires_at timestamp without time zone, last_seen_at timestamp without time zone,
    step_up_at timestamp without time zone, step_up_method text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO pg_catalog
AS $function$
    SELECT s."id", s."userId", s."deviceId", s."csrfTokenHash",
           s."expiresAt", s."lastSeenAt", s."stepUpAt", s."stepUpMethod"
    FROM public."UserSession" AS s
    WHERE s."sessionTokenHash" = p_session_token_hash
      AND s."revokedAt" IS NULL
      AND s."expiresAt" > (statement_timestamp() AT TIME ZONE 'UTC');
$function$;

CREATE FUNCTION zerokey_queries.organization_vault_permissions(
    p_organization_id text,
    p_user_id text,
    p_include_archived boolean DEFAULT false
)
RETURNS TABLE (vault_id text, can_read boolean, can_write boolean, can_manage boolean, can_export boolean)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO pg_catalog
AS $function$
    WITH actor AS (
        SELECT m."id", lower(m."role") IN ('owner', 'admin') AS privileged
        FROM public."OrganizationMember" AS m
        WHERE m."organizationId" = p_organization_id
          AND m."userId" = p_user_id
          AND m."status" = 'active'
    ), subjects AS (
        SELECT 'member'::text AS subject_type, a."id" AS subject_id
        FROM actor AS a
        WHERE NOT a.privileged

        UNION ALL

        SELECT 'group', gm."groupId"
        FROM actor AS a
        JOIN public."OrganizationGroupMember" AS gm ON gm."organizationMemberId" = a."id"
        JOIN public."OrganizationGroup" AS g ON g."id" = gm."groupId"
        WHERE NOT a.privileged AND g."organizationId" = p_organization_id
    ), assigned AS (
        SELECT p."vaultId", bool_or(p."canRead") AS can_read, bool_or(p."canWrite") AS can_write,
               bool_or(p."canManage") AS can_manage, bool_or(p."canExport") AS can_export
        FROM subjects AS s
        JOIN public."OrganizationVaultPermission" AS p
          ON p."subjectType" = s.subject_type AND p."subjectId" = s.subject_id
        JOIN public."OrganizationVault" AS v
          ON v."id" = p."vaultId" AND v."organizationId" = p_organization_id
        GROUP BY p."vaultId"
    )
    SELECT v."id",
           a.privileged OR coalesce(p.can_read, false),
           a.privileged OR coalesce(p.can_write, false),
           a.privileged OR coalesce(p.can_manage, false),
           a.privileged OR coalesce(p.can_export, false)
    FROM actor AS a
    JOIN public."OrganizationVault" AS v ON v."organizationId" = p_organization_id
    LEFT JOIN assigned AS p ON p."vaultId" = v."id"
    WHERE v."deletedAt" IS NULL
      AND (v."status" = 'active' OR (p_include_archived AND v."status" = 'archived'))
      AND (a.privileged OR p.can_read OR p.can_write OR p.can_manage OR p.can_export)
    ORDER BY v."createdAt" DESC, v."id" DESC;
$function$;

CREATE FUNCTION zerokey_queries.organization_audit_page(
    p_organization_id text,
    p_user_id text,
    p_from timestamp without time zone DEFAULT NULL,
    p_until timestamp without time zone DEFAULT NULL,
    p_before_created_at timestamp without time zone DEFAULT NULL,
    p_before_id text DEFAULT NULL,
    p_page_size integer DEFAULT 50
)
RETURNS TABLE (
    event_id text, actor_member_id text, action_type text,
    target_type text, target_id text, created_at timestamp without time zone
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path TO pg_catalog
AS $function$
BEGIN
    IF p_page_size IS NULL OR p_page_size NOT BETWEEN 1 AND 200
        OR (p_before_created_at IS NULL) <> (p_before_id IS NULL)
        OR (p_from IS NOT NULL AND p_until IS NOT NULL AND p_from >= p_until) THEN
        RAISE EXCEPTION 'Invalid audit page arguments' USING ERRCODE = '22023';
    END IF;

    RETURN QUERY
    SELECT l."id", l."actorMemberId", l."actionType", l."targetType", l."targetId", l."createdAt"
    FROM public."OrganizationActivityLog" AS l
    WHERE l."organizationId" = p_organization_id
      AND EXISTS (
          SELECT 1
          FROM public."OrganizationMember" AS m
          WHERE m."organizationId" = p_organization_id AND m."userId" = p_user_id
            AND m."status" = 'active' AND lower(m."role") IN ('owner', 'admin', 'manager', 'auditor')
      )
      AND (p_from IS NULL OR l."createdAt" >= p_from)
      AND (p_until IS NULL OR l."createdAt" < p_until)
      AND (p_before_created_at IS NULL
           OR (l."createdAt", l."id") < (p_before_created_at, p_before_id))
    ORDER BY l."createdAt" DESC, l."id" DESC
    LIMIT p_page_size;
END;
$function$;

CREATE FUNCTION zerokey_queries.organization_activity_month(
    p_organization_id text,
    p_user_id text,
    p_month date,
    p_time_zone text DEFAULT 'UTC'
)
RETURNS TABLE (activity_date date, event_count bigint)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path TO pg_catalog
AS $function$
DECLARE
    next_month date;
    begin_utc timestamp without time zone;
    end_utc timestamp without time zone;
BEGIN
    IF p_month IS NULL OR NOT isfinite(p_month) OR extract(day FROM p_month) <> 1
        OR NOT EXISTS (SELECT 1 FROM pg_timezone_names AS tz WHERE tz.name = p_time_zone) THEN
        RAISE EXCEPTION 'Expected the first day of a month and a named time zone' USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public."OrganizationMember" AS m
        WHERE m."organizationId" = p_organization_id AND m."userId" = p_user_id
          AND m."status" = 'active' AND lower(m."role") IN ('owner', 'admin', 'manager', 'auditor')
    ) THEN
        RETURN;
    END IF;

    next_month := (p_month + interval '1 month')::date;
    -- Prisma DateTime in this baseline uses a timestamp without time zone containing UTC.
    begin_utc := (p_month::timestamp AT TIME ZONE p_time_zone) AT TIME ZONE 'UTC';
    end_utc := (next_month::timestamp AT TIME ZONE p_time_zone) AT TIME ZONE 'UTC';

    RETURN QUERY
    WITH totals AS (
        SELECT ((l."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE p_time_zone)::date AS local_date,
               count(*) AS event_total
        FROM public."OrganizationActivityLog" AS l
        WHERE l."organizationId" = p_organization_id
          AND l."createdAt" >= begin_utc
          AND l."createdAt" < end_utc
        GROUP BY 1
    )
    SELECT p_month + days.day_offset, coalesce(t.event_total, 0::bigint)
    FROM generate_series(0, next_month - p_month - 1) AS days(day_offset)
    LEFT JOIN totals AS t ON t.local_date = p_month + days.day_offset
    ORDER BY days.day_offset;
END;
$function$;

REVOKE ALL ON SCHEMA zerokey_queries FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA zerokey_queries FROM PUBLIC;
COMMIT;
