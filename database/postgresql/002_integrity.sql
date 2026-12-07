-- Apply after the baseline on a new PostgreSQL database.
-- Reconcile old mixed-tenant rows on a restored copy before importing live data.
BEGIN;

ALTER TABLE public."UserSession"
    ADD CONSTRAINT "UserSession_userId_id_key" UNIQUE ("userId", "id");
ALTER TABLE public."VaultPassword"
    ADD CONSTRAINT "VaultPassword_userId_id_key" UNIQUE ("userId", "id");
ALTER TABLE public."OrganizationMember"
    ADD CONSTRAINT "OrganizationMember_organizationId_id_key" UNIQUE ("organizationId", "id");
ALTER TABLE public."OrganizationVault"
    ADD CONSTRAINT "OrganizationVault_organizationId_id_key" UNIQUE ("organizationId", "id");
ALTER TABLE public."OrganizationItem"
    ADD CONSTRAINT "OrganizationItem_organizationId_id_key" UNIQUE ("organizationId", "id");

ALTER TABLE public."StepUpChallenge"
    ADD CONSTRAINT "StepUpChallenge_user_session_fkey"
    FOREIGN KEY ("userId", "sessionId") REFERENCES public."UserSession" ("userId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE public."SecretShareLink"
    ADD CONSTRAINT "SecretShareLink_owner_item_fkey"
    FOREIGN KEY ("userId", "vaultItemId") REFERENCES public."VaultPassword" ("userId", "id")
    ON DELETE SET NULL ("vaultItemId") ON UPDATE NO ACTION;

ALTER TABLE public."OrganizationVault"
    ADD CONSTRAINT "OrganizationVault_tenant_creator_fkey"
    FOREIGN KEY ("organizationId", "createdByMemberId") REFERENCES public."OrganizationMember" ("organizationId", "id")
    ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE public."OrganizationItem"
    ADD CONSTRAINT "OrganizationItem_tenant_vault_fkey"
    FOREIGN KEY ("organizationId", "vaultId") REFERENCES public."OrganizationVault" ("organizationId", "id")
    ON DELETE CASCADE ON UPDATE NO ACTION,
    ADD CONSTRAINT "OrganizationItem_tenant_creator_fkey"
    FOREIGN KEY ("organizationId", "createdByMemberId") REFERENCES public."OrganizationMember" ("organizationId", "id")
    ON DELETE NO ACTION ON UPDATE NO ACTION,
    ADD CONSTRAINT "OrganizationItem_tenant_updater_fkey"
    FOREIGN KEY ("organizationId", "updatedByMemberId") REFERENCES public."OrganizationMember" ("organizationId", "id")
    ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE public."OrganizationItemVersion"
    ADD CONSTRAINT "OrganizationItemVersion_tenant_item_fkey"
    FOREIGN KEY ("organizationId", "itemId") REFERENCES public."OrganizationItem" ("organizationId", "id")
    ON DELETE CASCADE ON UPDATE NO ACTION,
    ADD CONSTRAINT "OrganizationItemVersion_tenant_creator_fkey"
    FOREIGN KEY ("organizationId", "createdByMemberId") REFERENCES public."OrganizationMember" ("organizationId", "id")
    ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE public."OrganizationInvite"
    ADD CONSTRAINT "OrganizationInvite_tenant_creator_fkey"
    FOREIGN KEY ("organizationId", "createdByMemberId") REFERENCES public."OrganizationMember" ("organizationId", "id")
    ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE public."OrganizationAccessGrant"
    ADD CONSTRAINT "OrganizationAccessGrant_tenant_vault_fkey"
    FOREIGN KEY ("organizationId", "vaultId") REFERENCES public."OrganizationVault" ("organizationId", "id")
    ON DELETE CASCADE ON UPDATE NO ACTION,
    ADD CONSTRAINT "OrganizationAccessGrant_tenant_member_fkey"
    FOREIGN KEY ("organizationId", "organizationMemberId") REFERENCES public."OrganizationMember" ("organizationId", "id")
    ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE public."OrganizationSession"
    ADD CONSTRAINT "OrganizationSession_tenant_member_fkey"
    FOREIGN KEY ("organizationId", "organizationMemberId") REFERENCES public."OrganizationMember" ("organizationId", "id")
    ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE public."OrganizationActivityLog"
    ADD CONSTRAINT "OrganizationActivityLog_tenant_actor_fkey"
    FOREIGN KEY ("organizationId", "actorMemberId") REFERENCES public."OrganizationMember" ("organizationId", "id")
    ON DELETE SET NULL ("actorMemberId") ON UPDATE NO ACTION;

ALTER TABLE public."OrganizationPolicy"
    ADD CONSTRAINT "OrganizationPolicy_tenant_updater_fkey"
    FOREIGN KEY ("organizationId", "updatedByMemberId") REFERENCES public."OrganizationMember" ("organizationId", "id")
    ON DELETE SET NULL ("updatedByMemberId") ON UPDATE NO ACTION;

CREATE INDEX "VaultPassword_active_page_idx"
    ON public."VaultPassword" ("userId", "createdAt" DESC, "id" DESC)
    WHERE "deletedAt" IS NULL;
CREATE INDEX "VaultPassword_trash_page_idx"
    ON public."VaultPassword" ("userId", "createdAt" DESC, "id" DESC)
    WHERE "deletedAt" IS NOT NULL;
CREATE INDEX "OrganizationActivityLog_tenant_page_idx"
    ON public."OrganizationActivityLog" ("organizationId", "createdAt" DESC, "id" DESC);
CREATE INDEX "OrganizationVault_active_directory_idx"
    ON public."OrganizationVault" ("organizationId", "createdAt" DESC, "id" DESC)
    WHERE "deletedAt" IS NULL AND "status" = 'active';

COMMIT;
