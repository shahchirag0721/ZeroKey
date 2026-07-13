# Organization + Admin Console UI Design Audit

Date: 2026-04-11
Scope:
- Current Organization workspace UI
- Current Admin Console UI
- Desired user-friendly target design aligned to both PDFs

## Purpose

This document answers four questions:

1. How the current Organization and Admin UI behaves today
2. Where the current experience is strong
3. Where the current experience is overloaded, confusing, or visually inconsistent
4. What the target UI should look like so the product feels cleaner, more enterprise-ready, and easier to use

## Current State Summary

### Organization workspace

Current state:
- feature coverage is strong
- navigation breadth is high
- many workflows are real and useful
- but the page is overloaded because too many panels, filters, shortcuts, cards, and actions live in one mega-surface

What is already good:
- section grouping is mostly aligned with the whitepaper
- organization roles and audit/governance framing are strong
- security, identity, approvals, reports, continuity, and integrations all exist
- users can do real work from the workspace

What feels heavy:
- too many tabs are packed into one component
- repeated shortcut bars and repeated `Copy view link` / `Open Security Center` actions add noise
- security pages mix KPIs, filters, exports, recommendations, and navigation links together
- dense gradient cards reduce hierarchy because everything tries to look important at once

### Admin Console

Current state:
- the console looks real and polished
- it has strong summary cards and a good control-plane concept
- but several tabs are still read-only mirrors of Organization data

What is already good:
- separate route/workspace exists
- tab naming is close to the Admin whitepaper domains
- dashboard, audit, recovery, integrations, and billing all have real surfaces

What breaks trust or flow:
- users see "Admin Console" but then get sent back to Organization to actually edit key settings
- delegated roles are still org-role based, not persona based
- billing looks more finished than it really is
- summary cards are strong, but operational depth is inconsistent across tabs

## Current UX Problems

### Shared problems

1. Too much information competes at the same visual weight.
2. Header cards, action bars, filters, and content tables often all start at the same priority level.
3. Color usage is inconsistent: many cards use accent colors even when they are not alerts.
4. Several pages combine "navigation shortcuts" and "actual actions", which makes buttons feel ambiguous.
5. Large monolithic page files make UX drift more likely over time.

### Organization-specific problems

1. Security Center is useful, but it behaves like a mixed dashboard plus shortcut launcher rather than a clean risk triage center.
2. Reports, Policies, Policy Engine, Audit Logs, and Security Center overlap visually, so the user has to re-understand context on each panel.
3. Many sections repeat helper buttons like `Copy view link` and `Open Security Center`, which creates visual fatigue.
4. Some pages mix strategic review and operational editing in the same block.
5. Mobile readability is likely strained because of wide grids, many filters, and dense card rows.

### Admin-specific problems

1. Admin Console is not yet a true operational console end-to-end.
2. Policy and Identity tabs explicitly say edits happen somewhere else.
3. Persona-based navigation is missing, so the console does not yet feel aligned with the PDF's delegated-admin model.
4. Billing does not yet justify a full tab visually because the workflow depth is still shallow.
5. Monitoring & SIEM is better than fake-placeholder UI, but it still reads as a readiness dashboard more than an operator console.

## Design Direction

Keep the current ZeroKey visual language, but make it calmer and more intentional.

Recommended direction:
- keep the dark enterprise shell
- keep cyan, emerald, amber, and slate as the main palette
- reduce unnecessary gradient intensity
- reserve strong accent colors for state, priority, or action hierarchy
- make one primary action per page obvious
- move secondary utilities into a compact page toolbar or overflow menu

Design principles:
- one screen, one main job
- summary first, detail second, admin actions third
- navigation should explain scope
- destructive actions must always be visually separate
- read-only mirrors should not pretend to be edit consoles

## Target Information Architecture

### Organization workspace

Recommended left navigation:

1. Overview
2. Access
3. Vaults
4. Security
5. Identity & Lifecycle
6. Settings

Recommended second-level structure:

#### Overview

Should contain:
- organization health summary
- urgent risks
- pending approvals
- quick actions
- recent activity

Primary actions:
- invite member
- create vault
- review approvals

#### Access

Should contain:
- Members
- Roles
- Groups
- Invites
- Approvals
- Offboarding

Design expectation:
- tables first
- filters in a compact sticky toolbar
- row-level actions in drawers or side panels
- avoid showing unrelated KPI cards above every list

#### Vaults

Should contain:
- vault inventory
- vault permissions
- item inventory
- key-state/rotation posture

Design expectation:
- vault list on left, vault details on right on desktop
- on mobile, vault detail opens as full-screen panel
- actions like archive, rotate, permission edit should stay inside the vault context

#### Security

Should contain:
- Security Center
- Policies
- Policy Engine
- Reports
- Audit Logs

Design expectation:
- Security Center should become a triage board, not a shortcut board
- Policies should be a clean settings page
- Policy Engine should be a rule-builder page
- Reports should be a report workspace
- Audit Logs should be an investigation timeline

#### Identity & Lifecycle

Should contain:
- Identity
- Device Sessions
- Continuity
- Integrations

Design expectation:
- identity setup should focus on SSO, SCIM, domain trust, provisioning health
- session control should focus on active devices/sessions and revoke actions
- continuity should focus on owner coverage, packages, and recovery exposure
- integrations should focus on connector setup, delivery health, and replay/test controls

#### Settings

Should contain:
- branding
- notifications
- retention
- default controls
- organization preferences

### Admin Console

Recommended left navigation:

1. Overview
2. People & Roles
3. Identity
4. Policy
5. Evidence
6. Monitoring
7. Continuity
8. Billing
9. Platform Settings

Recommended persona model:

1. Owner
2. Security Admin
3. Identity Admin
4. Helpdesk Admin
5. Auditor

Recommended visibility by persona:
- Owner: all sections
- Security Admin: Policy, Evidence, Monitoring, Continuity
- Identity Admin: People & Roles, Identity, selected Monitoring
- Helpdesk Admin: People & Roles, device/session reset, limited continuity support
- Auditor: Overview, Evidence, selected Monitoring read-only

This is the biggest IA gap between the PDF and the current system.

## Page Blueprint

Every major page should use the same shell:

1. Page header
   - title
   - one-line scope summary
   - one primary action
   - one secondary action cluster
2. Status strip
   - 3 to 5 small metrics only
   - no more than one alert-colored metric unless there is a real issue
3. Main content
   - list/table or form or triage board
4. Supporting rail
   - guidance, readiness checklist, recent related events

This will make both Organization and Admin feel simpler without reducing capability.

## Specific UI Changes Needed

### Organization changes

1. Turn Security Center into a risk inbox.
   - Show risk cards with severity, owner, due state, and direct remediation CTA.
   - Remove repeated "open another panel" buttons from the center of the page.

2. Reduce repeated utility actions.
   - Move `Copy view link` into a single overflow action in the page header.
   - Keep contextual deep links, but do not repeat them in every panel.

3. Separate summary from workflow.
   - Example: Reports page should not feel like dashboard + filters + template manager + schedule manager all at once.
   - Use tabs inside Reports: `Run`, `Templates`, `Schedules`, `Exports`.

4. Simplify card language.
   - Replace mixed descriptive copy with short enterprise labels.
   - Keep one explanatory paragraph per page, not per card block.

5. Make tables the main work surface.
   - Members, Groups, Vaults, Audit, Sessions, and Integrations should use strong tables with filters and row actions.

### Admin changes

1. Stop positioning read-only mirrors as full admin ownership.
   - If a tab is read-only, label it as `Mirror` or `Inherited from Organization`.
   - Better: move real edit controls into Admin where the PDF says they belong.

2. Introduce persona-aware navigation.
   - The console should look different for Security Admin vs Identity Admin vs Auditor.

3. Restructure Overview.
   - Current dashboard is strong visually, but it should lead with:
     - urgent admin risks
     - pending approvals
     - identity incidents
     - monitoring failures
     - continuity concerns

4. Upgrade Billing only when real workflows exist.
   - Until invoices/subscriptions/renewals exist, keep Billing visually smaller and clearly labeled as seat governance.

5. Make Monitoring operational.
   - Add delivery history table
   - retry/replay controls
   - connector-specific health details
   - last success / last failure / next retry / owner

## Visual Design Guidance

### Keep

- dark shell
- premium enterprise feel
- rounded cards
- subtle glass style
- cyan/emerald/amber accents

### Change

1. Reduce accent overload.
   - Use accent color only for one of:
     - page theme
     - alert
     - primary action

2. Normalize card hierarchy.
   - top summary cards should be smaller and quieter
   - the main work panel should dominate the page

3. Improve typography hierarchy.
   - page title large
   - section title medium
   - metric label small uppercase
   - helper text lighter and shorter

4. Clean button hierarchy.
   - solid button: primary action
   - outline button: secondary action
   - text/ghost button: navigation utility
   - destructive button: only inside confirmation flows

5. Improve mobile behavior.
   - summary cards should stack into 1 or 2 columns
   - filters should collapse into a sheet
   - detail panels should open full-screen on small screens

## Current-to-Target Change Matrix

| Current issue | Target change | Priority |
| --- | --- | --- |
| Organization page is too dense | Break each major section into cleaner work-focused panels with compact headers | High |
| Security Center acts like dashboard + navigation hub | Convert to a true risk triage center | High |
| Repeated deep-link utility buttons create noise | Move utilities into page-level toolbar/overflow | High |
| Admin Console often mirrors Organization instead of owning workflows | Move real edit authority into Admin or label inherited mirrors clearly | High |
| Admin roles do not match PDF personas | Introduce persona-aware visibility and permission model | High |
| Billing tab looks fuller than backend reality | Resize scope until real billing lifecycle exists | Medium |
| Color intensity competes with content hierarchy | Reduce gradient/accent density and standardize state colors | Medium |
| Mega-components are hard to maintain | Split large pages into route-level or section-level modules | Medium |

## Recommended Implementation Order

1. Redesign Organization page shell and reduce repeated utility controls.
2. Rebuild Security Center into a triage-first experience.
3. Split Reports and Integrations into clearer sub-workflows.
4. Introduce Admin persona model in navigation and access rules.
5. Move true policy/identity/admin edits into Admin Console where appropriate.
6. Rework Billing only after backend lifecycle support exists.

## Final Recommendation

The current UI is not bad. It is feature-rich and already stronger than a mock dashboard.

But for it to feel truly enterprise-grade and user-friendly:
- Organization should become cleaner and more task-focused
- Admin should become more role-aware and operational
- both surfaces should reduce visual noise and stop making every panel compete for attention

That combination will make the product look better, feel easier, and align much more closely with what the PDFs promise.
