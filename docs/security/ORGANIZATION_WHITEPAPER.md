# ZeroKey Organization Whitepaper

## Secure Shared Vault Infrastructure for Teams, Governance, and Enterprise-Grade Access Control

---

## 1. Executive Summary

ZeroKey Organization is the business and team security layer of the ZeroKey platform. It is designed for companies, internal teams, startups, operations groups, technical departments, founders, and growing organizations that need a secure way to manage shared credentials, internal secrets, administrative access, recovery workflows, and organizational governance without turning the server into a plaintext secret holder.

Where ZeroKey Personal Vault protects the individual, ZeroKey Organization protects the shared operational security layer of the business.

Modern organizations rarely fail because encryption is impossible. They fail because secret handling becomes operationally weak as soon as more than one person needs access. Passwords get shared through chat, teams receive broader access than needed, contractors remain active after work ends, shared OTPs are handled casually, no one knows who revealed or copied a credential, and offboarding becomes incomplete or delayed.

ZeroKey Organization is built to solve those problems through:

* encrypted shared vaults
* role-based and group-based access control
* scoped permissions
* security policy enforcement
* organizational activity logging
* approval-aware sensitive actions
* lifecycle-aware onboarding and offboarding
* recovery and continuity controls
* SSO, SCIM, reporting, and SIEM readiness
* compliance-oriented governance foundations

This whitepaper defines the product scope, architecture, cryptographic direction, governance model, and most importantly the actual product surfaces that make the organization layer practical and enterprise-ready.

---

## 2. Product Positioning

ZeroKey Organization is not a larger version of the personal vault.

That distinction is critical.

The Personal Vault is centered around one user, one trust boundary, one recovery model, and one security posture. The Organization product deals with multiple people, multiple roles, multiple vaults, shared access, delegated control, approvals, lifecycle changes, and compliance expectations.

### Personal Vault focuses on:

* private secrets
* personal recovery
* individual device and session trust
* personal breach awareness
* single-user ownership

### ZeroKey Organization focuses on:

* shared vaults
* business-owned credentials
* role and permission governance
* member lifecycle management
* shared access traceability
* team and group models
* auditability
* operational continuity
* enterprise identity integration
* organizational security posture

ZeroKey Organization should therefore be positioned as a secure business access platform, not merely a team password sharing folder.

---

## 3. Core Problems ZeroKey Organization Solves

Organizations usually suffer from the same secret-handling failures:

* passwords are sent in chat, mail, or notes
* multiple users receive broad access when they need only partial access
* critical credentials are never rotated after exits
* no clear record exists of who revealed or copied a secret
* business secrets are stored in spreadsheets
* contractors retain access longer than intended
* sensitive credentials lack step-up protections
* admins cannot enforce secure defaults
* identity lifecycle is handled manually
* governance becomes reactive instead of designed

ZeroKey Organization replaces this with a structured system where:

* shared secrets remain encrypted
* access is deliberate, not accidental
* permissions are scoped by role, group, vault, and action
* privileged actions can require stronger verification
* activity becomes traceable
* lifecycle transitions are manageable
* recovery remains governed
* compliance-facing reporting becomes possible

---

## 4. Organization Model

An organization in ZeroKey is an encrypted business workspace and administrative trust boundary.

Each organization contains:

* organization identity
* owners and admins
* members
* groups and teams
* shared vaults
* vault policies
* organization-wide policies
* activity history
* security center data
* recovery and continuity settings
* SSO and SCIM configuration
* reporting and integration settings

The organization acts as a scoped control boundary.
That means:

* one organization cannot access another
* access and policy decisions remain organization-specific
* shared vaults remain isolated
* reporting stays within organization scope
* risk posture is calculated at organization level

This model allows small teams to start simple while still giving the product room to grow into a business-grade security system.

---

## 5. Shared Vault Architecture

The core object in ZeroKey Organization is the **Shared Vault**.

A shared vault is an encrypted container for organization-managed secrets.
It should represent a clear business trust domain rather than a generic folder.

Examples:

* Finance Vault
* Production Access Vault
* HR Systems Vault
* DevOps Vault
* Customer Support Tools Vault
* Vendor and Procurement Vault
* Emergency Operations Vault
* Founder Continuity Vault

A shared vault should support:

* vault title
* description
* department or team tag
* direct member assignment
* group assignment
* permission scopes
* reveal/copy/export controls
* approval rules
* rotation signals
* activity history
* versioning references
* security health contribution

This prevents the organization from becoming one flat environment where everyone sees everything.

---

## 6. Teams, Groups, and Assignment Model

Real organizations cannot scale access management by editing each user manually.

ZeroKey Organization should support:

* teams
* departments
* role-based groups
* project groups
* temporary access groups
* contractor groups
* environment-based groups such as staging or production

This allows access to be managed in bulk and reviewed logically.

Example outcomes:

* Infrastructure group gets Production Access Vault
* Finance group gets billing systems
* HR group gets HR Systems Vault
* Support gets only support tools
* contractors get one temporary scoped vault
* incident-response team gets emergency limited-time access

This model reduces permission sprawl, improves onboarding, and makes offboarding less error-prone.

---

## 7. Roles and Permission Model

ZeroKey Organization should use a layered access model.

### 7.1 Organization-Level Roles

**Owner**  
Highest authority for organization-critical settings, identity controls, continuity model, and top-level administration.

**Admin**  
Operational organization administrator who can manage members, groups, vault access, policy controls, and governance surfaces.

**Manager**  
Scoped administrator who manages assigned teams, assigned vaults, or department-level workflows without inheriting full organization control.

**Member**  
Standard organization participant who sees only assigned resources and acts only within granted permissions.

**Auditor / Read-Only**  
Governance-facing role that can review logs, reports, and posture data without broad editing rights.

### 7.2 Permission Granularity

Permissions should be assignable at multiple layers:

* organization level
* vault level
* item level
* action level

Examples include:

* view item
* create item
* edit item
* archive item
* delete item
* reveal secret
* copy secret
* export secret
* access TOTP
* access attachments
* manage members
* manage groups
* manage vault policies
* manage org policies
* view audit logs
* approve requests
* rotate credentials
* run offboarding flows
* modify recovery settings

This granularity is essential for business-grade control.

---

## 8. Organization Security Levels

ZeroKey Organization should expose a dedicated organization security maturity model.

### Level 1 - Core Shared Security

Foundational secure shared vault collaboration:

* encrypted shared vaults
* members and roles
* group-based assignment
* scoped permissions
* basic audit visibility
* session awareness

### Level 2 - Managed Organization Security

Operational control layer:

* MFA enforcement
* passkey support
* device awareness
* policy engine
* session control
* offboarding support
* basic export governance

### Level 3 - Hardened Organization Security

Strong internal protection:

* per-vault key separation
* per-item keys
* encrypted attachments and TOTP
* sensitive action step-up
* reveal restrictions
* approval-based access to high-risk resources

### Level 4 - Organization Security Center

Security intelligence layer:

* weak shared credential detection
* reused password detection
* exposed credential checks
* stale vault detection
* excessive privilege alerts
* missing MFA alerts
* abnormal reveal/copy/export patterns

### Level 5 - Enterprise Governance Readiness

Enterprise adoption maturity:

* SSO compatibility
* SCIM lifecycle support
* SIEM export path
* structured reporting
* policy inheritance
* contractor lifecycle controls
* continuity governance
* evidence-friendly administrative traceability

---

## 9. Organization Security Center

The Security Center should be a dedicated organization-wide risk surface.

It should monitor organization-owned operational risk, not become a personal secret dashboard.

It should track:

* weak shared credentials
* reused shared credentials
* known exposed shared credentials
* vaults without backup owners
* privileged users without MFA
* stale or dormant members with access
* old contractor accounts
* unrotated critical credentials
* policy exceptions
* suspicious reveal/copy/export activity
* over-privileged vault membership
* emergency access risk

The Security Center should be measurable, actionable, and organization-scoped.

---

## 10. Cryptographic Security Architecture

The organization product must follow a strong client-side encryption model where the service stores encrypted data and required authentication materials, but does not casually hold usable plaintext shared secrets.

### 10.1 Design Objectives

The crypto model should ensure:

* the server cannot casually decrypt organization secrets
* one vault compromise does not expose all vaults
* user authentication and secret decryption remain logically separated
* access can be granted or revoked through wrapped authorization
* encryption boundaries remain compartmentalized
* the system remains upgradable over time

### 10.2 Recommended Primitive Set

* Argon2id for passphrase-based derivation
* HKDF for subkey derivation and key separation
* AES-256-GCM for authenticated encryption
* X25519 or equivalent for access packaging where asymmetric exchange is needed
* Ed25519 or equivalent for trusted-signature workflows where required
* CSPRNG-generated random 256-bit keys for organization, vault, and item layers

### 10.3 Key Hierarchy

ZeroKey Organization should avoid one flat encryption key.

Recommended hierarchy:

* Account Root Key
* Organization Root Key
* Vault Key
* Item Key

**Account Root Key** protects user-scoped cryptographic identity and access materials.  
**Organization Root Key** protects selected organization-level encrypted state.  
**Vault Key** isolates each shared vault.  
**Item Key** isolates each credential or secure object.

### 10.4 Encryption Path

Recommended model:

* item fields encrypted using Item Key
* Item Key wrapped by Vault Key
* Vault Key delivered to authorized members through encrypted access packages
* organization-level sensitive state wrapped by organization-scoped keying material
* client unwraps only what the user is authorized to use

### 10.5 Encrypted Material

Encrypted fields should include:

* titles
* usernames
* passwords
* notes
* custom fields
* TOTP seeds
* attachments
* attachment keys
* sensitive labels where appropriate

Minimal operational metadata may remain separately handled where needed for function, such as object IDs, version markers, timestamps, and event type codes.

---

## 11. Authentication Model

ZeroKey Organization should not rely on weak shared-login assumptions.

### Core layers should include:

* passphrase-first login
* optional account secret model
* passkeys / WebAuthn
* TOTP fallback
* recovery codes
* device trust
* step-up for sensitive actions

Authentication and decryption should remain logically separate:

* server verifies authentication state
* client unwraps decryption capability locally
* shared secrets should not be delivered as plaintext from backend systems

### Step-up should be required for:

* adding/removing owners
* admin elevation
* export of sensitive data
* reveal of highly sensitive secrets
* disabling MFA
* changing recovery model
* approving risky devices
* changing SSO/SCIM settings
* emergency continuity actions

---

## 12. SSO and Enterprise Identity

Single Sign-On should be supported as an enterprise identity option, not treated as the only security layer.

SSO improves:

* centralized identity management
* onboarding efficiency
* access lifecycle control
* organization-wide login policy consistency

Recommended support:

* SAML-based SSO
* OIDC where applicable
* organization-bound IdP configuration
* controlled fallback paths
* stronger rules for privileged accounts

Even with SSO enabled:

* decryption boundaries should remain intact
* sensitive actions may still require step-up
* break-glass and continuity rules must stay carefully governed

---

## 13. SCIM and Identity Lifecycle Management

For serious business use, lifecycle cannot remain manual.

SCIM support should enable:

* automatic provisioning
* suspension
* deprovisioning
* group synchronization
* role alignment
* reduced manual overhead

Without it:

* employees remain active too long
* contractors keep access after need ends
* permissions drift
* offboarding quality drops
* audit posture weakens

SCIM is therefore not just convenience; it is part of governance maturity.

---

## 14. Governance and Policy Architecture

Governance is one of the strongest differentiators of the organization product.

ZeroKey Organization should include enforceable policy controls rather than optional recommendations.

### Example policy controls:

* MFA mandatory for all members
* passkey mandatory for admins
* export disabled for non-privileged members
* reveal requires step-up
* copy blocked in selected vaults
* attachment download blocked for contractors
* session timeout controls
* new device approval required
* temporary access expiration
* policy inheritance for sensitive vaults
* forced re-authentication on critical actions

The governance layer should make it possible to answer:

* who has access
* why they have access
* who approved it
* what policies apply
* whether an exception exists
* what happens when that person leaves

That is the difference between casual sharing and organization-grade control.

---

## 15. Audit Architecture

Auditability must be a first-class requirement.

Events that should be captured include:

* organization created
* role changes
* member invited/joined/suspended/removed
* group created/updated/deleted
* vault created/updated/deleted
* item created/edited/archived
* item revealed
* item copied
* export attempted/completed
* approval requested/granted/denied
* device approved/revoked
* SSO settings changed
* SCIM settings changed
* policy changed
* recovery settings changed
* offboarding started/completed

Audit logs should store:

* actor
* timestamp
* resource
* action
* result
* device/client context where relevant
* policy context
* approval references where applicable

Audit logs should not store plaintext secret values.

---

## 16. SIEM and External Monitoring Readiness

For enterprise use, audit data often needs to flow into external monitoring systems.

ZeroKey Organization should support:

* structured audit export
* webhook or event stream options
* API access for log retrieval
* event filtering
* actor/resource correlation
* export governance
* timestamp integrity
* admin-change visibility

This supports:

* centralized monitoring
* faster detection of abnormal behavior
* stronger incident response
* better security team workflows
* readiness for enterprise expectations

---

## 17. Offboarding and Revocation

Offboarding is one of the most critical security moments in any organization.

ZeroKey Organization should support:

* suspension
* session revocation
* device trust revocation
* group removal
* vault access removal
* approval right removal
* ownership reassignment
* recovery scope removal
* post-exit rotation tracking

Important security truth:  
If a user already saw a secret before leaving, revocation alone is not enough.  
Sensitive secrets may need rotation.

The product should reflect this directly.

---

## 18. Recovery and Continuity

Organizations cannot depend on one person forever.

ZeroKey Organization should support continuity without creating a hidden universal bypass.

Continuity principles:

* no silent server-side master bypass
* no invisible universal admin decrypt path
* recovery must be policy-governed
* step-up and approvals should protect sensitive recovery events
* recovery actions must be logged
* continuity remains organization-controlled

Practical continuity features may include:

* multiple owners
* designated recovery administrators
* break-glass emergency vaults
* approval-based emergency access
* time-delayed continuity actions
* organization-owned recovery packages
* reassignment workflows after departure

---

## 19. SOC 2 Readiness and Compliance Positioning

SOC 2 should not be claimed as a product feature.
It is an assurance outcome supported by operational controls, documentation, and evidence.

ZeroKey Organization should honestly position itself as:

* designed for governance-oriented organizations
* structured for auditability
* aligned for compliance readiness
* built with controlled access principles
* capable of supporting future assurance efforts

Features that strengthen readiness include:

* RBAC
* policy enforcement
* audit logging
* lifecycle management
* export governance
* recovery governance
* identity integration
* reporting
* evidence-friendly administrative history

---

## Part II - Product Surface Design

This section defines what should exist inside each screen and what users should see.

---

## 20. Organization Dashboard

Organization Dashboard should be the first landing screen.

Its purpose is immediate organization health visibility, not only navigation.

### Dashboard should show:

* organization name
* current plan
* total members
* active vaults
* pending invites
* unresolved approvals
* privileged users count
* security score
* alerts count
* recent activity summary

### Top summary cards:

* Total Members
* Shared Vaults
* Security Score
* Pending Approvals
* High-Risk Alerts
* Offboarding Required

### Main center area:

* Recent Activity timeline
* sensitive actions in last 24h
* newest role changes
* vault changes
* policy changes

### Right panel:

* security alerts
* pending approvals
* recommended actions

### Quick actions:

* Create Vault
* Invite Member
* Create Group
* Enforce MFA
* Open Audit Logs
* Start Offboarding

### Design style:

Upper summary card strip, center timeline, right action rail.
Dashboard should feel clean, enterprise, card-based, and security-first.

---

## 21. Organization Overview Page

Overview page should be separate from Dashboard.
Dashboard is live operations; Overview is administrative identity and posture.

### It should include:

* organization display name
* verified domains
* org owner list
* security baseline summary
* default session timeout
* default member restrictions
* recovery model summary
* SSO/SCIM status
* compliance readiness note
* plan/capability overview

### Special block:

**Organization Health Banner** should directly show issues:

* MFA not enforced
* 2 privileged users missing passkey
* 1 stale contractor group
* SCIM not configured
* no backup owner on one sensitive vault

---

## 22. Members Section

Members section is a core operational page.

### Members table columns:

* Name
* Email
* Status
* Role
* Groups
* Vault Access Count
* MFA Status
* Passkey Status
* Last Active
* Device Trust State
* Risk Label
* Actions

### Filters:

* Active / Suspended / Pending
* Owner / Admin / Manager / Member / Auditor
* MFA enabled / disabled
* High-risk only
* Contractors only
* Never logged in
* Inactive members
* Offboarding pending

### Member detail page / side drawer:

* profile
* current role
* role history
* groups
* vault access
* direct vs inherited permissions
* login history
* devices
* reveal/copy/export activity
* recovery eligibility
* policy exceptions

### Actions:

* change role
* suspend member
* revoke sessions
* revoke devices
* remove from groups
* remove access
* start offboarding

---

## 23. Groups / Teams Section

Groups section should support scale and delegation.

### Group list:

* Group Name
* Type
* Members Count
* Vaults Assigned
* Permission Level
* Linked Directory Source
* Last Updated
* Risk Label

### Group types:

* Department
* Team
* Project
* Contractor
* Temporary
* Environment-based
* Incident-response

### Group detail page tabs:

* Overview
* Members
* Vault Access
* Permissions
* Temporary Access Rules
* Sync Mapping
* Activity

### Visual element:

**Access Graph**  
Group -> Vaults -> Permission Level

This should make control relationships immediately understandable.

---

## 24. Shared Vaults Section

Shared Vaults is the heart of the organization product.

### Vault table columns:

* Vault Name
* Department
* Owner / Steward
* Members Count
* Groups Count
* Items Count
* Sensitive Items Count
* Reveal Policy
* Export Policy
* Approval Requirement
* Health Score
* Last Rotation Activity

### Filters:

* Department
* Sensitive only
* Production only
* High risk
* No backup owner
* Export blocked
* Stale vault
* Too many members

### Actions:

* open vault
* assign members
* assign groups
* edit policies
* rotate secrets
* archive vault
* transfer ownership

---

## 25. Vault Detail Page

Vault detail page should be strong and not only an item list.

### Top header:

* Vault Name
* Description
* Sensitivity Label
* Owner
* Last Activity
* Health Score
* Quick Actions

### Tabs:

* Items
* Members
* Groups
* Permissions
* Activity
* Policies
* Security
* Version History

### Items tab:

* searchable item list
* item type filters
* risk badges
* last rotated
* approval required badge
* stale secret marker

### Members tab:

* direct access members
* inherited via groups
* permission source
* reveal/copy/export rights
* last access timestamp

### Security tab:

* weak passwords
* reused passwords
* exposed credentials
* missing TOTP
* no backup owner
* excessive reveal rights
* stale critical secrets

### Policy tab:

* can reveal?
* can copy?
* can export?
* approval needed?
* step-up required?
* attachment restriction?
* contractor restrictions?

---

## 26. Item Detail Page

Item detail page should include enterprise context.

### Header:

* Item Title
* Item Type
* Vault
* Owner / Steward
* Sensitivity
* Rotation Status

### Main content:

* username
* password
* URL / service
* TOTP
* notes
* tags
* attachments
* custom fields

### Governance panel:

* who can access
* last revealed by
* last copied by
* last edited by
* version history
* approval status
* applied restrictions

### Actions:

* reveal
* copy
* edit
* rotate
* archive
* request elevated access
* download attachment
* view history

Sensitive items should be masked by default.

---

## 27. Security Center Page

Security Center should be actionable, not only score-based.

### Top cards:

* Organization Score
* Members at Risk
* Vaults at Risk
* Credentials Needing Rotation
* Privileged Users Missing MFA
* Alerts in Last 7 Days

### Tabs:

* Risks
* Trends
* Members
* Vaults
* Credentials
* Privilege Exposure
* Recommendations

### Recommendation examples:

* Enforce MFA for all admins
* Rotate 8 stale production secrets
* Reduce reveal rights in Production Vault
* Remove 3 inactive contractors
* Add backup owner to Finance Vault

---

## 28. Policies Section

Policies should be explicit and separate.

### Policy categories:

* Authentication
* Session
* Devices
* Sharing
* Reveal / Copy / Export
* Attachments
* Approval Rules
* Temporary Access
* Recovery
* Identity
* Contractors
* Sensitive Vault Controls

### Policy row fields:

* Policy Name
* Current State
* Scope
* Exception Count
* Last Changed By
* Last Changed At
* Actions

### Scope selector:

* Organization-wide
* Selected Roles
* Selected Groups
* Selected Vaults

---

## 29. Reports Section

Reports should support both administration and compliance use.

### Report types:

* Member Access Report
* Vault Access Report
* Sensitive Action Report
* Password Health Report
* MFA Compliance Report
* Exposed Credential Report
* Offboarding Impact Report
* Admin Activity Report
* Export Activity Report
* Contractor Exposure Report

### Filters:

* date range
* member
* vault
* group
* role
* severity
* action type

### Output modes:

* table
* downloadable CSV
* PDF summary
* scheduled report
* API export

---

## 30. Audit Logs Section

Audit Logs should provide dedicated visibility.

### Audit log columns:

* Timestamp
* Actor
* Role
* Action
* Resource Type
* Resource Name
* Result
* IP / Client
* Device
* Policy Context
* Approval Reference

### Filters:

* member
* role
* vault
* action type
* success/failure
* sensitive only
* admin changes only
* export events only
* device events only

### Event detail drawer:

* full metadata
* related object
* before/after summary
* policy triggered
* approval chain
* linked workflow

---

## 31. Approvals Section

Approvals can be a strong differentiator in ZeroKey Organization.

### Approval use cases:

* reveal sensitive secret
* export from secure vault
* add new owner/admin
* change org-wide policy
* emergency vault access
* contractor extension
* recovery action
* SSO bypass event

### Approval queue tabs:

* Pending
* Approved
* Denied
* Expired
* Escalated

### Request card:

* request type
* requested by
* target resource
* reason
* risk level
* submitted at
* approver chain
* current status

---

## 32. Identity Section (SSO / SCIM / Domains)

Identity page should be a center for organizational maturity.

### Blocks:

* Identity Provider Status
* SSO Configuration
* SCIM Status
* Group Sync Mapping
* Domain Verification
* Fallback / Break-glass Accounts
* Provisioning Logs

### Tabs:

* SSO
* SCIM
* Directory Sync
* Domains
* Provisioning Logs
* Break-glass

### Identity health card:

* SSO active?
* SCIM active?
* sync last successful?
* failed provisioning count
* unsynced groups
* orphaned users

---

## 33. Devices & Sessions Section

This section operationalizes organization trust.

### Device table:

* User
* Device Type
* OS
* App Version
* Trust Status
* Last Seen
* Risk Label
* Actions

### Session features:

* revoke session
* revoke all sessions for user
* mark suspicious
* require re-auth
* device approval required
* view login history

### Risk indicators:

* stale device
* unknown browser
* old app version
* repeated failed attempts
* location anomaly flag

---

## 34. Offboarding Section

Offboarding should be a guided workflow.

### Steps:

1. Select user
2. Review access impact
3. Revoke sessions/devices
4. Remove from groups/vaults
5. Reassign ownership
6. Mark secrets for rotation
7. Finish and log result

### Access impact panel:

* vaults affected
* sensitive items count
* privileged access held
* emergency relationships
* secrets to rotate
* approvals owned

---

## 35. Recovery & Continuity Section

Recovery and continuity should have a separate organization page.

### Main blocks:

* Recovery Administrators
* Eligible Members
* Break-glass Accounts
* Emergency Vaults
* Continuity Policies
* Recovery Action History

### Important settings:

* multi-approver recovery
* time delay
* step-up required
* logging mandatory
* continuity contact structure

---

## 36. Integrations / SIEM / API Section

This page is important for enterprise adoption.

### Main modules:

* SIEM connectors
* webhooks
* reporting API
* audit export API
* service accounts
* integration health
* key rotation status

### Logical integrations:

* Splunk
* Microsoft Sentinel
* Elastic
* Datadog
* custom webhook
* internal SOC tooling

### Health cards:

* last successful export
* failed delivery count
* active integrations
* key expiry status

---

## 37. Settings Section

Settings should not be generic.

### Split structure:

* General
* Security Defaults
* Branding
* Domains
* Notifications
* Data Retention
* Export Settings
* Legal / Compliance Text
* API & Integration Settings
* Administrative Controls

---

## 38. Recommended Navigation Structure

Best organization sidebar structure:

* Dashboard
* Overview
* Members
* Groups
* Shared Vaults
* Security Center
* Policies
* Reports
* Audit Logs
* Approvals
* Identity
* Devices & Sessions
* Offboarding
* Recovery & Continuity
* Integrations / SIEM / API
* Settings

---

## 39. Final Positioning Statement

ZeroKey Organization should be positioned as a secure shared-secret operating layer for teams and businesses.

It is not just a company password folder.

It is a structured platform for:

* encrypted collaboration
* controlled shared access
* identity-aware operations
* lifecycle management
* governance
* auditability
* continuity planning
* compliance-oriented growth

Where Personal Vault protects the individual,  
**ZeroKey Organization protects the business access layer.**
