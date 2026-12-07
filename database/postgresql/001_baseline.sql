-- PostgreSQL baseline derived from backend/prisma/schema.prisma with Prisma 7.4.2.
-- IDs and ciphertext retain their existing representation.
-- DateTime columns with database defaults write UTC, independent of the connection's time zone.
-- Apply once to an empty PostgreSQL database.

BEGIN;
SET LOCAL search_path TO public;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "emailLookupHash" TEXT NOT NULL,
    "emailEncrypted" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "recoveryHash" TEXT NOT NULL,
    "fingerprintPhrase" TEXT,
    "vaultCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "lastLoginAt" TIMESTAMP(3),

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserKdfMaterial" (
    "userId" TEXT NOT NULL,
    "kdfAlgorithm" TEXT NOT NULL DEFAULT 'argon2id',
    "kdfSalt" TEXT NOT NULL,
    "argon2MemoryKib" INTEGER NOT NULL,
    "argon2Iterations" INTEGER NOT NULL,
    "argon2Parallelism" INTEGER NOT NULL,
    "vaultKeyWrappedByMaster" TEXT NOT NULL,
    "masterWrapNonce" TEXT NOT NULL,
    "vaultKeyWrappedByRecovery" TEXT NOT NULL,
    "recoveryWrapNonce" TEXT NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserKdfMaterial_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "VaultPassword" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "siteEncrypted" TEXT NOT NULL,
    "siteNonce" TEXT NOT NULL,
    "usernameEncrypted" TEXT NOT NULL,
    "usernameNonce" TEXT NOT NULL,
    "passwordEncrypted" TEXT NOT NULL,
    "passwordNonce" TEXT NOT NULL,
    "totpSecretEncrypted" TEXT,
    "totpSecretNonce" TEXT,
    "urlEncrypted" TEXT,
    "urlNonce" TEXT,
    "notesEncrypted" TEXT,
    "notesNonce" TEXT,
    "itemType" TEXT NOT NULL DEFAULT 'login',
    "fingerprint" TEXT,
    "favorite" BOOLEAN NOT NULL DEFAULT false,
    "folder" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "VaultPassword_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "deviceId" TEXT,
    "sessionTokenHash" TEXT NOT NULL,
    "csrfTokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "stepUpAt" TIMESTAMP(3),
    "stepUpMethod" TEXT,
    "ipHash" TEXT,
    "uaHash" TEXT,

    CONSTRAINT "UserSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StepUpChallenge" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),

    CONSTRAINT "StepUpChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserKeyEnvelope" (
    "userId" TEXT NOT NULL,
    "kdfVersion" INTEGER NOT NULL DEFAULT 2,
    "argonProfileVersion" INTEGER NOT NULL DEFAULT 1,
    "wrapVersion" INTEGER NOT NULL DEFAULT 1,
    "migrationState" TEXT NOT NULL DEFAULT 'legacy',
    "wrappedRootKeyByUnlock" TEXT,
    "unlockWrapNonce" TEXT,
    "wrappedRootKeyByRecovery" TEXT,
    "recoveryWrapNonce" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserKeyEnvelope_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "VaultItemKeyEnvelope" (
    "vaultItemId" TEXT NOT NULL,
    "itemEncVersion" INTEGER NOT NULL DEFAULT 1,
    "wrappedItemKey" TEXT NOT NULL,
    "itemKeyWrapNonce" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VaultItemKeyEnvelope_pkey" PRIMARY KEY ("vaultItemId")
);

-- CreateTable
CREATE TABLE "RecoveryAuditLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),

    CONSTRAINT "RecoveryAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserDevice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "deviceNumber" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "userAgent" TEXT,
    "ipAddress" TEXT,
    "devicePublicKey" TEXT,
    "devicePublicKeyAlgorithm" TEXT,
    "devicePublicKeyFingerprint" TEXT,
    "keyRegisteredAt" TIMESTAMP(3),
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "lastSeenAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BreachMonitoredEmail" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailLookupHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'safe',
    "breachesCount" INTEGER NOT NULL DEFAULT 0,
    "lastCheckedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BreachMonitoredEmail_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BreachIncident" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "monitoredEmailId" TEXT NOT NULL,
    "emailLookupHash" TEXT NOT NULL,
    "sourceName" TEXT NOT NULL,
    "sourceDomain" TEXT,
    "sourceDate" TEXT,
    "severity" TEXT NOT NULL DEFAULT 'medium',
    "leakedFieldsJson" TEXT NOT NULL,
    "action" TEXT NOT NULL DEFAULT 'monitor',
    "isResolved" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BreachIncident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserTwoFactor" (
    "userId" TEXT NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT false,
    "secretEncrypted" TEXT,
    "lastUsedStep" INTEGER,
    "recoveryCodesHashJson" TEXT,
    "pendingSecretEncrypted" TEXT,
    "pendingExpiresAt" TIMESTAMP(3),
    "enabledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserTwoFactor_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "LoginTwoFactorChallenge" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT 'login',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "deviceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),

    CONSTRAINT "LoginTwoFactorChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'success',
    "targetType" TEXT,
    "targetId" TEXT,
    "targetLabel" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "deviceId" TEXT,
    "metadataJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),

    CONSTRAINT "ActivityEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SecretShareLink" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "vaultItemId" TEXT,
    "token" TEXT NOT NULL,
    "itemType" TEXT NOT NULL DEFAULT 'login',
    "itemLabel" TEXT NOT NULL,
    "shareMode" TEXT NOT NULL DEFAULT 'recipient_key',
    "shareCryptoVersion" INTEGER NOT NULL DEFAULT 1,
    "encryptedPayload" TEXT NOT NULL,
    "payloadNonce" TEXT NOT NULL,
    "sealedShareKey" TEXT,
    "sealedShareKeyNonce" TEXT,
    "recipientPublicKey" TEXT,
    "senderEphemeralPublicKey" TEXT,
    "accessCodeHash" TEXT,
    "maxViews" INTEGER NOT NULL DEFAULT 1,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "lastViewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SecretShareLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserSecurityPreference" (
    "userId" TEXT NOT NULL,
    "darkMode" BOOLEAN NOT NULL DEFAULT true,
    "autoLock" BOOLEAN NOT NULL DEFAULT true,
    "autoLockMinutes" INTEGER NOT NULL DEFAULT 15,
    "clipboardClear" BOOLEAN NOT NULL DEFAULT true,
    "sessionExpiryEnabled" BOOLEAN NOT NULL DEFAULT true,
    "sessionExpiryMinutes" INTEGER NOT NULL DEFAULT 30,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserSecurityPreference_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "UserNotificationPreference" (
    "userId" TEXT NOT NULL,
    "securityIncidents" BOOLEAN NOT NULL DEFAULT true,
    "breachRadar" BOOLEAN NOT NULL DEFAULT true,
    "systemUpgrades" BOOLEAN NOT NULL DEFAULT true,
    "emergencyAccess" BOOLEAN NOT NULL DEFAULT true,
    "shareActivity" BOOLEAN NOT NULL DEFAULT true,
    "deviceSessions" BOOLEAN NOT NULL DEFAULT true,
    "vaultActivity" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserNotificationPreference_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'info',
    "entityType" TEXT,
    "entityId" TEXT,
    "payloadJson" TEXT,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmergencyAccessRequest" (
    "id" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "granteeUserId" TEXT,
    "granteeEmailEncrypted" TEXT NOT NULL,
    "granteeEmailLookupHash" TEXT NOT NULL,
    "waitHours" INTEGER NOT NULL DEFAULT 24,
    "note" TEXT,
    "ownerFingerprintPhrase" TEXT,
    "packageVersion" INTEGER NOT NULL DEFAULT 1,
    "emergencyPackageCiphertext" TEXT,
    "emergencyPackageNonce" TEXT,
    "ownerEphemeralPublicKey" TEXT,
    "granteePublicKey" TEXT,
    "emergencyPackagePreparedAt" TIMESTAMP(3),
    "emergencyPackageReleasedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'pending',
    "approvedAt" TIMESTAMP(3),
    "declinedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmergencyAccessRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserPasskey" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "credentialId" TEXT NOT NULL,
    "credentialPublicKey" TEXT NOT NULL,
    "counter" INTEGER NOT NULL DEFAULT 0,
    "transportsJson" TEXT,
    "nickname" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "UserPasskey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PasskeyChallenge" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "challengeHash" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "rpId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),

    CONSTRAINT "PasskeyChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Organization" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdByUserId" TEXT NOT NULL,
    "encryptedPrivateMetadata" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationMember" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "joinedAt" TIMESTAMP(3),
    "lastActiveAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganizationMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationGroup" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganizationGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationGroupMember" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "organizationMemberId" TEXT NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),

    CONSTRAINT "OrganizationGroupMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationVault" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "nameEncrypted" TEXT NOT NULL,
    "descriptionEncrypted" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdByMemberId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "OrganizationVault_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationVaultPermission" (
    "id" TEXT NOT NULL,
    "vaultId" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "canRead" BOOLEAN NOT NULL DEFAULT true,
    "canWrite" BOOLEAN NOT NULL DEFAULT false,
    "canManage" BOOLEAN NOT NULL DEFAULT false,
    "canExport" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganizationVaultPermission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vaultId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "ciphertextVersion" INTEGER NOT NULL DEFAULT 2,
    "ciphertextKind" TEXT NOT NULL DEFAULT 'organization-item-envelope-v2',
    "wrappedItemKey" TEXT NOT NULL,
    "wrapHintVersion" INTEGER NOT NULL DEFAULT 2,
    "wrapHintKind" TEXT NOT NULL DEFAULT 'organization-item-wrap-hint',
    "itemVersion" INTEGER NOT NULL DEFAULT 1,
    "createdByMemberId" TEXT NOT NULL,
    "updatedByMemberId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "OrganizationItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationItemVersion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "ciphertextVersion" INTEGER NOT NULL DEFAULT 2,
    "ciphertextKind" TEXT NOT NULL DEFAULT 'organization-item-envelope-v2',
    "wrappedItemKey" TEXT NOT NULL,
    "wrapHintVersion" INTEGER NOT NULL DEFAULT 2,
    "wrapHintKind" TEXT NOT NULL DEFAULT 'organization-item-wrap-hint',
    "versionNumber" INTEGER NOT NULL,
    "createdByMemberId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),

    CONSTRAINT "OrganizationItemVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationInvite" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailLookupHash" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "inviteTokenHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "scopeJson" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "acceptedByUserId" TEXT,
    "createdByMemberId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganizationInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationAccessGrant" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vaultId" TEXT NOT NULL,
    "organizationMemberId" TEXT NOT NULL,
    "grantVersion" INTEGER NOT NULL DEFAULT 1,
    "grantCiphertext" TEXT NOT NULL,
    "grantEnvelopeVersion" INTEGER NOT NULL DEFAULT 2,
    "grantEnvelopeKind" TEXT NOT NULL DEFAULT 'organization-member-grant-envelope-v2',
    "grantEnvelopeScope" TEXT NOT NULL DEFAULT 'organization-vault-grant',
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "OrganizationAccessGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationPolicy" (
    "organizationId" TEXT NOT NULL,
    "requireMfa" BOOLEAN NOT NULL DEFAULT true,
    "requireAdminPasskey" BOOLEAN NOT NULL DEFAULT false,
    "requireStepUpForExport" BOOLEAN NOT NULL DEFAULT true,
    "restrictExternalSharing" BOOLEAN NOT NULL DEFAULT false,
    "restrictQuickUnlock" BOOLEAN NOT NULL DEFAULT true,
    "sessionTimeoutMinutes" INTEGER NOT NULL DEFAULT 30,
    "requireDeviceApproval" BOOLEAN NOT NULL DEFAULT false,
    "updatedByMemberId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganizationPolicy_pkey" PRIMARY KEY ("organizationId")
);

-- CreateTable
CREATE TABLE "OrganizationActivityLog" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "actorMemberId" TEXT,
    "actionType" TEXT NOT NULL,
    "targetType" TEXT,
    "targetId" TEXT,
    "metadataJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),

    CONSTRAINT "OrganizationActivityLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationSession" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "organizationMemberId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "deviceId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "OrganizationSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationContinuityPackage" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "packageCiphertext" TEXT NOT NULL,
    "policyType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganizationContinuityPackage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminSecretReference" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "encryptedSecret" TEXT NOT NULL,
    "secretDigest" TEXT,
    "maskedPreview" TEXT,
    "createdByMemberId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "rotatedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "keyId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "AdminSecretReference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminDualControlApproval" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "targetType" TEXT,
    "targetId" TEXT,
    "requestedByMemberId" TEXT,
    "requestedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "expiresAt" TIMESTAMP(3),
    "approvedByMemberId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "deniedByMemberId" TEXT,
    "deniedAt" TIMESTAMP(3),
    "deniedReason" TEXT,
    "consumedByMemberId" TEXT,
    "consumedAt" TIMESTAMP(3),
    "subjectDigest" TEXT,

    CONSTRAINT "AdminDualControlApproval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminDelegatedPersonaAssignment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "personasJson" TEXT NOT NULL,
    "reason" TEXT,
    "assignedAt" TIMESTAMP(3) NOT NULL,
    "assignedByMemberId" TEXT,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminDelegatedPersonaAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminDelegatedPersonaTemplate" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "personasJson" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminDelegatedPersonaTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminIncidentCase" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "correlationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "severity" TEXT NOT NULL DEFAULT 'medium',
    "category" TEXT NOT NULL DEFAULT 'unknown',
    "openedByMemberId" TEXT,
    "ownerMemberId" TEXT,
    "responderMemberIdsJson" TEXT,
    "affectedScopesJson" TEXT,
    "tagsJson" TEXT,
    "timelineJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "AdminIncidentCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminAccessReview" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "scopeJson" TEXT,
    "reviewerMemberIdsJson" TEXT,
    "createdByMemberId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "dueAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "snapshotJson" TEXT,
    "decisionsJson" TEXT,
    "summaryJson" TEXT,

    CONSTRAINT "AdminAccessReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminBillingSubscription" (
    "organizationId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "billingCycle" TEXT NOT NULL DEFAULT 'monthly',
    "seatLimit" INTEGER NOT NULL DEFAULT 25,
    "unitAmountCents" INTEGER NOT NULL DEFAULT 999,
    "currencyCode" TEXT NOT NULL DEFAULT 'USD',
    "autoRenew" BOOLEAN NOT NULL DEFAULT true,
    "currentPeriodStart" TIMESTAMP(3),
    "currentPeriodEnd" TIMESTAMP(3),
    "trialEndsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminBillingSubscription_pkey" PRIMARY KEY ("organizationId")
);

-- CreateTable
CREATE TABLE "AdminBillingInvoice" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "amountDueCents" INTEGER NOT NULL DEFAULT 0,
    "amountPaidCents" INTEGER NOT NULL DEFAULT 0,
    "currencyCode" TEXT NOT NULL DEFAULT 'USD',
    "issuedAt" TIMESTAMP(3),
    "dueAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "periodStart" TIMESTAMP(3),
    "periodEnd" TIMESTAMP(3),
    "notes" TEXT,
    "lineItemsJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminBillingInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminBillingWebhookEvent" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "invoiceId" TEXT,
    "processedAt" TIMESTAMP(3),
    "result" TEXT NOT NULL DEFAULT 'applied',
    "provider" TEXT,
    "payloadDigest" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),

    CONSTRAINT "AdminBillingWebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminBillingReconciliationRun" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'preview',
    "status" TEXT NOT NULL DEFAULT 'healthy',
    "generatedAt" TIMESTAMP(3),
    "seatLimit" INTEGER NOT NULL DEFAULT 25,
    "occupiedSeats" INTEGER NOT NULL DEFAULT 0,
    "overdueInvoices" INTEGER NOT NULL DEFAULT 0,
    "staleWebhook" BOOLEAN NOT NULL DEFAULT false,
    "autoActionsJson" TEXT,
    "findingsJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),

    CONSTRAINT "AdminBillingReconciliationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminBillingProviderSync" (
    "organizationId" TEXT NOT NULL,
    "provider" TEXT,
    "lastWebhookAt" TIMESTAMP(3),
    "lastEventId" TEXT,
    "lastEventType" TEXT,
    "lastResult" TEXT,
    "importedAt" TIMESTAMP(3),
    "lastReconciliationAt" TIMESTAMP(3),
    "lastReconciliationStatus" TEXT,
    "lastReconciliationRunId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),

    CONSTRAINT "AdminBillingProviderSync_pkey" PRIMARY KEY ("organizationId")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_emailLookupHash_key" ON "User"("emailLookupHash");

-- CreateIndex
CREATE INDEX "VaultPassword_userId_idx" ON "VaultPassword"("userId");

-- CreateIndex
CREATE INDEX "VaultPassword_userId_createdAt_idx" ON "VaultPassword"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "VaultPassword_userId_deletedAt_idx" ON "VaultPassword"("userId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "UserSession_sessionTokenHash_key" ON "UserSession"("sessionTokenHash");

-- CreateIndex
CREATE INDEX "UserSession_userId_expiresAt_idx" ON "UserSession"("userId", "expiresAt");

-- CreateIndex
CREATE INDEX "UserSession_userId_revokedAt_expiresAt_idx" ON "UserSession"("userId", "revokedAt", "expiresAt");

-- CreateIndex
CREATE INDEX "StepUpChallenge_userId_action_expiresAt_idx" ON "StepUpChallenge"("userId", "action", "expiresAt");

-- CreateIndex
CREATE INDEX "StepUpChallenge_sessionId_expiresAt_idx" ON "StepUpChallenge"("sessionId", "expiresAt");

-- CreateIndex
CREATE INDEX "RecoveryAuditLog_userId_createdAt_idx" ON "RecoveryAuditLog"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "UserDevice_userId_lastSeenAt_idx" ON "UserDevice"("userId", "lastSeenAt");

-- CreateIndex
CREATE UNIQUE INDEX "UserDevice_userId_deviceId_key" ON "UserDevice"("userId", "deviceId");

-- CreateIndex
CREATE UNIQUE INDEX "UserDevice_userId_deviceNumber_key" ON "UserDevice"("userId", "deviceNumber");

-- CreateIndex
CREATE INDEX "BreachMonitoredEmail_userId_status_idx" ON "BreachMonitoredEmail"("userId", "status");

-- CreateIndex
CREATE INDEX "BreachMonitoredEmail_userId_createdAt_idx" ON "BreachMonitoredEmail"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "BreachMonitoredEmail_userId_emailLookupHash_key" ON "BreachMonitoredEmail"("userId", "emailLookupHash");

-- CreateIndex
CREATE INDEX "BreachIncident_userId_isResolved_severity_idx" ON "BreachIncident"("userId", "isResolved", "severity");

-- CreateIndex
CREATE INDEX "BreachIncident_monitoredEmailId_createdAt_idx" ON "BreachIncident"("monitoredEmailId", "createdAt");

-- CreateIndex
CREATE INDEX "UserTwoFactor_isEnabled_enabledAt_idx" ON "UserTwoFactor"("isEnabled", "enabledAt");

-- CreateIndex
CREATE INDEX "LoginTwoFactorChallenge_userId_expiresAt_idx" ON "LoginTwoFactorChallenge"("userId", "expiresAt");

-- CreateIndex
CREATE INDEX "LoginTwoFactorChallenge_consumedAt_idx" ON "LoginTwoFactorChallenge"("consumedAt");

-- CreateIndex
CREATE INDEX "ActivityEvent_userId_createdAt_idx" ON "ActivityEvent"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "ActivityEvent_userId_category_createdAt_idx" ON "ActivityEvent"("userId", "category", "createdAt");

-- CreateIndex
CREATE INDEX "ActivityEvent_userId_action_createdAt_idx" ON "ActivityEvent"("userId", "action", "createdAt");

-- CreateIndex
CREATE INDEX "ActivityEvent_userId_status_createdAt_idx" ON "ActivityEvent"("userId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SecretShareLink_token_key" ON "SecretShareLink"("token");

-- CreateIndex
CREATE INDEX "SecretShareLink_userId_createdAt_idx" ON "SecretShareLink"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "SecretShareLink_userId_revokedAt_expiresAt_idx" ON "SecretShareLink"("userId", "revokedAt", "expiresAt");

-- CreateIndex
CREATE INDEX "SecretShareLink_token_revokedAt_expiresAt_idx" ON "SecretShareLink"("token", "revokedAt", "expiresAt");

-- CreateIndex
CREATE INDEX "Notification_userId_isRead_createdAt_idx" ON "Notification"("userId", "isRead", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_userId_category_createdAt_idx" ON "Notification"("userId", "category", "createdAt");

-- CreateIndex
CREATE INDEX "EmergencyAccessRequest_ownerUserId_createdAt_idx" ON "EmergencyAccessRequest"("ownerUserId", "createdAt");

-- CreateIndex
CREATE INDEX "EmergencyAccessRequest_granteeEmailLookupHash_status_create_idx" ON "EmergencyAccessRequest"("granteeEmailLookupHash", "status", "createdAt");

-- CreateIndex
CREATE INDEX "EmergencyAccessRequest_granteeUserId_status_createdAt_idx" ON "EmergencyAccessRequest"("granteeUserId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "UserPasskey_credentialId_key" ON "UserPasskey"("credentialId");

-- CreateIndex
CREATE INDEX "UserPasskey_userId_createdAt_idx" ON "UserPasskey"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PasskeyChallenge_challengeHash_key" ON "PasskeyChallenge"("challengeHash");

-- CreateIndex
CREATE INDEX "PasskeyChallenge_userId_purpose_expiresAt_idx" ON "PasskeyChallenge"("userId", "purpose", "expiresAt");

-- CreateIndex
CREATE INDEX "PasskeyChallenge_userId_consumedAt_idx" ON "PasskeyChallenge"("userId", "consumedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Organization_slug_key" ON "Organization"("slug");

-- CreateIndex
CREATE INDEX "Organization_status_createdAt_idx" ON "Organization"("status", "createdAt");

-- CreateIndex
CREATE INDEX "OrganizationMember_organizationId_role_status_idx" ON "OrganizationMember"("organizationId", "role", "status");

-- CreateIndex
CREATE INDEX "OrganizationMember_userId_status_idx" ON "OrganizationMember"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationMember_organizationId_userId_key" ON "OrganizationMember"("organizationId", "userId");

-- CreateIndex
CREATE INDEX "OrganizationGroup_organizationId_createdAt_idx" ON "OrganizationGroup"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationGroup_organizationId_name_key" ON "OrganizationGroup"("organizationId", "name");

-- CreateIndex
CREATE INDEX "OrganizationGroupMember_organizationMemberId_idx" ON "OrganizationGroupMember"("organizationMemberId");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationGroupMember_groupId_organizationMemberId_key" ON "OrganizationGroupMember"("groupId", "organizationMemberId");

-- CreateIndex
CREATE INDEX "OrganizationVault_organizationId_status_createdAt_idx" ON "OrganizationVault"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "OrganizationVaultPermission_subjectType_subjectId_idx" ON "OrganizationVaultPermission"("subjectType", "subjectId");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationVaultPermission_vaultId_subjectType_subjectId_key" ON "OrganizationVaultPermission"("vaultId", "subjectType", "subjectId");

-- CreateIndex
CREATE INDEX "OrganizationItem_organizationId_vaultId_deletedAt_idx" ON "OrganizationItem"("organizationId", "vaultId", "deletedAt");

-- CreateIndex
CREATE INDEX "OrganizationItem_vaultId_updatedAt_idx" ON "OrganizationItem"("vaultId", "updatedAt");

-- CreateIndex
CREATE INDEX "OrganizationItemVersion_itemId_versionNumber_idx" ON "OrganizationItemVersion"("itemId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationItemVersion_itemId_versionNumber_key" ON "OrganizationItemVersion"("itemId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationInvite_inviteTokenHash_key" ON "OrganizationInvite"("inviteTokenHash");

-- CreateIndex
CREATE INDEX "OrganizationInvite_organizationId_status_createdAt_idx" ON "OrganizationInvite"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "OrganizationInvite_organizationId_emailLookupHash_status_idx" ON "OrganizationInvite"("organizationId", "emailLookupHash", "status");

-- CreateIndex
CREATE INDEX "OrganizationAccessGrant_organizationMemberId_status_created_idx" ON "OrganizationAccessGrant"("organizationMemberId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "OrganizationAccessGrant_vaultId_status_createdAt_idx" ON "OrganizationAccessGrant"("vaultId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationAccessGrant_organizationId_vaultId_organization_key" ON "OrganizationAccessGrant"("organizationId", "vaultId", "organizationMemberId", "grantVersion");

-- CreateIndex
CREATE INDEX "OrganizationActivityLog_organizationId_createdAt_idx" ON "OrganizationActivityLog"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "OrganizationActivityLog_organizationId_actionType_createdAt_idx" ON "OrganizationActivityLog"("organizationId", "actionType", "createdAt");

-- CreateIndex
CREATE INDEX "OrganizationSession_organizationMemberId_status_createdAt_idx" ON "OrganizationSession"("organizationMemberId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "OrganizationSession_organizationId_sessionId_status_idx" ON "OrganizationSession"("organizationId", "sessionId", "status");

-- CreateIndex
CREATE INDEX "OrganizationContinuityPackage_organizationId_status_created_idx" ON "OrganizationContinuityPackage"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "AdminSecretReference_organizationId_createdAt_idx" ON "AdminSecretReference"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "AdminSecretReference_organizationId_purpose_revokedAt_idx" ON "AdminSecretReference"("organizationId", "purpose", "revokedAt");

-- CreateIndex
CREATE INDEX "AdminDualControlApproval_organizationId_createdAt_idx" ON "AdminDualControlApproval"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "AdminDualControlApproval_organizationId_status_createdAt_idx" ON "AdminDualControlApproval"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "AdminDualControlApproval_organizationId_action_createdAt_idx" ON "AdminDualControlApproval"("organizationId", "action", "createdAt");

-- CreateIndex
CREATE INDEX "AdminDelegatedPersonaAssignment_organizationId_expiresAt_as_idx" ON "AdminDelegatedPersonaAssignment"("organizationId", "expiresAt", "assignedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AdminDelegatedPersonaAssignment_organizationId_memberId_key" ON "AdminDelegatedPersonaAssignment"("organizationId", "memberId");

-- CreateIndex
CREATE INDEX "AdminDelegatedPersonaTemplate_organizationId_updatedAt_idx" ON "AdminDelegatedPersonaTemplate"("organizationId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AdminDelegatedPersonaTemplate_organizationId_templateId_key" ON "AdminDelegatedPersonaTemplate"("organizationId", "templateId");

-- CreateIndex
CREATE INDEX "AdminIncidentCase_organizationId_status_updatedAt_idx" ON "AdminIncidentCase"("organizationId", "status", "updatedAt");

-- CreateIndex
CREATE INDEX "AdminIncidentCase_organizationId_severity_updatedAt_idx" ON "AdminIncidentCase"("organizationId", "severity", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AdminIncidentCase_organizationId_correlationId_key" ON "AdminIncidentCase"("organizationId", "correlationId");

-- CreateIndex
CREATE INDEX "AdminAccessReview_organizationId_status_updatedAt_idx" ON "AdminAccessReview"("organizationId", "status", "updatedAt");

-- CreateIndex
CREATE INDEX "AdminAccessReview_organizationId_dueAt_idx" ON "AdminAccessReview"("organizationId", "dueAt");

-- CreateIndex
CREATE INDEX "AdminBillingInvoice_organizationId_status_dueAt_idx" ON "AdminBillingInvoice"("organizationId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "AdminBillingInvoice_organizationId_issuedAt_idx" ON "AdminBillingInvoice"("organizationId", "issuedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AdminBillingInvoice_organizationId_number_key" ON "AdminBillingInvoice"("organizationId", "number");

-- CreateIndex
CREATE INDEX "AdminBillingWebhookEvent_organizationId_processedAt_idx" ON "AdminBillingWebhookEvent"("organizationId", "processedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AdminBillingWebhookEvent_organizationId_eventId_key" ON "AdminBillingWebhookEvent"("organizationId", "eventId");

-- CreateIndex
CREATE INDEX "AdminBillingReconciliationRun_organizationId_generatedAt_idx" ON "AdminBillingReconciliationRun"("organizationId", "generatedAt");

-- CreateIndex
CREATE INDEX "AdminBillingReconciliationRun_organizationId_status_generat_idx" ON "AdminBillingReconciliationRun"("organizationId", "status", "generatedAt");

-- AddForeignKey
ALTER TABLE "UserKdfMaterial" ADD CONSTRAINT "UserKdfMaterial_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VaultPassword" ADD CONSTRAINT "VaultPassword_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserSession" ADD CONSTRAINT "UserSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StepUpChallenge" ADD CONSTRAINT "StepUpChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StepUpChallenge" ADD CONSTRAINT "StepUpChallenge_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "UserSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserKeyEnvelope" ADD CONSTRAINT "UserKeyEnvelope_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VaultItemKeyEnvelope" ADD CONSTRAINT "VaultItemKeyEnvelope_vaultItemId_fkey" FOREIGN KEY ("vaultItemId") REFERENCES "VaultPassword"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecoveryAuditLog" ADD CONSTRAINT "RecoveryAuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserDevice" ADD CONSTRAINT "UserDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BreachMonitoredEmail" ADD CONSTRAINT "BreachMonitoredEmail_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BreachIncident" ADD CONSTRAINT "BreachIncident_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BreachIncident" ADD CONSTRAINT "BreachIncident_monitoredEmailId_fkey" FOREIGN KEY ("monitoredEmailId") REFERENCES "BreachMonitoredEmail"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserTwoFactor" ADD CONSTRAINT "UserTwoFactor_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoginTwoFactorChallenge" ADD CONSTRAINT "LoginTwoFactorChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityEvent" ADD CONSTRAINT "ActivityEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SecretShareLink" ADD CONSTRAINT "SecretShareLink_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SecretShareLink" ADD CONSTRAINT "SecretShareLink_vaultItemId_fkey" FOREIGN KEY ("vaultItemId") REFERENCES "VaultPassword"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserSecurityPreference" ADD CONSTRAINT "UserSecurityPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserNotificationPreference" ADD CONSTRAINT "UserNotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmergencyAccessRequest" ADD CONSTRAINT "EmergencyAccessRequest_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmergencyAccessRequest" ADD CONSTRAINT "EmergencyAccessRequest_granteeUserId_fkey" FOREIGN KEY ("granteeUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserPasskey" ADD CONSTRAINT "UserPasskey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PasskeyChallenge" ADD CONSTRAINT "PasskeyChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Organization" ADD CONSTRAINT "Organization_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationMember" ADD CONSTRAINT "OrganizationMember_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationMember" ADD CONSTRAINT "OrganizationMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationGroup" ADD CONSTRAINT "OrganizationGroup_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationGroupMember" ADD CONSTRAINT "OrganizationGroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "OrganizationGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationGroupMember" ADD CONSTRAINT "OrganizationGroupMember_organizationMemberId_fkey" FOREIGN KEY ("organizationMemberId") REFERENCES "OrganizationMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationVault" ADD CONSTRAINT "OrganizationVault_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationVault" ADD CONSTRAINT "OrganizationVault_createdByMemberId_fkey" FOREIGN KEY ("createdByMemberId") REFERENCES "OrganizationMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationVaultPermission" ADD CONSTRAINT "OrganizationVaultPermission_vaultId_fkey" FOREIGN KEY ("vaultId") REFERENCES "OrganizationVault"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationItem" ADD CONSTRAINT "OrganizationItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationItem" ADD CONSTRAINT "OrganizationItem_vaultId_fkey" FOREIGN KEY ("vaultId") REFERENCES "OrganizationVault"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationItem" ADD CONSTRAINT "OrganizationItem_createdByMemberId_fkey" FOREIGN KEY ("createdByMemberId") REFERENCES "OrganizationMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationItem" ADD CONSTRAINT "OrganizationItem_updatedByMemberId_fkey" FOREIGN KEY ("updatedByMemberId") REFERENCES "OrganizationMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationItemVersion" ADD CONSTRAINT "OrganizationItemVersion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationItemVersion" ADD CONSTRAINT "OrganizationItemVersion_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "OrganizationItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationItemVersion" ADD CONSTRAINT "OrganizationItemVersion_createdByMemberId_fkey" FOREIGN KEY ("createdByMemberId") REFERENCES "OrganizationMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationInvite" ADD CONSTRAINT "OrganizationInvite_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationInvite" ADD CONSTRAINT "OrganizationInvite_createdByMemberId_fkey" FOREIGN KEY ("createdByMemberId") REFERENCES "OrganizationMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationAccessGrant" ADD CONSTRAINT "OrganizationAccessGrant_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationAccessGrant" ADD CONSTRAINT "OrganizationAccessGrant_vaultId_fkey" FOREIGN KEY ("vaultId") REFERENCES "OrganizationVault"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationAccessGrant" ADD CONSTRAINT "OrganizationAccessGrant_organizationMemberId_fkey" FOREIGN KEY ("organizationMemberId") REFERENCES "OrganizationMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationPolicy" ADD CONSTRAINT "OrganizationPolicy_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationPolicy" ADD CONSTRAINT "OrganizationPolicy_updatedByMemberId_fkey" FOREIGN KEY ("updatedByMemberId") REFERENCES "OrganizationMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationActivityLog" ADD CONSTRAINT "OrganizationActivityLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationActivityLog" ADD CONSTRAINT "OrganizationActivityLog_actorMemberId_fkey" FOREIGN KEY ("actorMemberId") REFERENCES "OrganizationMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationSession" ADD CONSTRAINT "OrganizationSession_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationSession" ADD CONSTRAINT "OrganizationSession_organizationMemberId_fkey" FOREIGN KEY ("organizationMemberId") REFERENCES "OrganizationMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationContinuityPackage" ADD CONSTRAINT "OrganizationContinuityPackage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminSecretReference" ADD CONSTRAINT "AdminSecretReference_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminDualControlApproval" ADD CONSTRAINT "AdminDualControlApproval_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminDelegatedPersonaAssignment" ADD CONSTRAINT "AdminDelegatedPersonaAssignment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminDelegatedPersonaTemplate" ADD CONSTRAINT "AdminDelegatedPersonaTemplate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminIncidentCase" ADD CONSTRAINT "AdminIncidentCase_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminAccessReview" ADD CONSTRAINT "AdminAccessReview_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminBillingSubscription" ADD CONSTRAINT "AdminBillingSubscription_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminBillingInvoice" ADD CONSTRAINT "AdminBillingInvoice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminBillingWebhookEvent" ADD CONSTRAINT "AdminBillingWebhookEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminBillingReconciliationRun" ADD CONSTRAINT "AdminBillingReconciliationRun_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminBillingProviderSync" ADD CONSTRAINT "AdminBillingProviderSync_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
