# ZeroKey Bug Bounty Rollout Plan (Phase 10 #34)

Version: 2026-05-20  
Status: Rollout plan finalized. Program launch execution pending.

## Objective

Launch a trust-centered vulnerability intake program in three stages:

1. Private bug bounty
2. Public responsible disclosure
3. Paid public bug bounty

This staged rollout reduces launch risk, improves triage quality, and creates auditable market trust.

## Program Principles

- No overclaim: payout or public-launch claims are made only after real execution.
- Researcher respect: fast acknowledgement, clear scope, clear legal safe harbor.
- User safety first: critical findings can trigger emergency mitigation paths.
- Evidence quality: all accepted findings require reproducible proof.

## Phase 1 - Private Bug Bounty (Invite Only)

### Goal

Stress-test high-risk security paths with selected researchers before open intake.

### Initial Scope

- Web application and backend API
- Auth/session/step-up controls
- Vault encryption boundary misuse opportunities
- Share and emergency access abuse paths

### Entry Criteria

1. `docs/security/EXTERNAL_AUDIT_SCOPE.md` approved internally
2. `backend npm test` and `backend npm run test:performance:vault` passing baseline
3. Security response owner and on-call triage owner assigned

### Exit Criteria

1. Critical and high findings triaged with SLA
2. First remediation cycle completed
3. Duplicate handling and severity calibration stabilized

## Phase 2 - Public Responsible Disclosure (No Guaranteed Payout)

### Goal

Open vulnerability reporting to all researchers with a published policy and safe harbor.

### Required Public Artifacts

1. `docs/security/VULNERABILITY_DISCLOSURE_POLICY.md`
2. `frontend/public/.well-known/security.txt`
3. Security contact and triage workflow live

### Response SLAs

- Acknowledgement: within 24 hours
- First triage response: within 72 hours
- Severity decision target: within 7 calendar days
- Researcher status updates: at least every 7 calendar days until closure

### Exit Criteria

1. Intake stability validated for at least 30 days
2. SLA adherence >= 95 percent
3. No unresolved critical report aging beyond policy threshold

## Phase 3 - Paid Public Bug Bounty

### Goal

Introduce transparent payouts based on validated impact and exploitability.

### Severity and Payout Bands (USD)

| Severity | Typical Impact | Target Payout Range |
|---|---|---|
| Critical | Account takeover at scale, vault confidentiality break, remote code execution | $5,000 - $20,000 |
| High | Reliable auth bypass, serious privilege escalation, strong data exposure | $1,500 - $5,000 |
| Medium | Material security control bypass with limited blast radius | $300 - $1,500 |
| Low | Low-impact security weakness, best-practice gaps | $100 - $300 |

Final payout remains case-based and depends on quality, novelty, and exploit reliability.

### Launch Gate

1. Successful private phase and public disclosure phase
2. Budget owner and payout operations process approved
3. Legal terms and tax/payment flow approved

## Rules of Engagement

Allowed:

- Non-destructive, good-faith testing within published scope
- Proof-of-concept evidence needed for reproducibility
- Coordinated disclosure after fix or approved timeline

Not allowed:

- Denial of service or resource exhaustion attacks
- Social engineering, phishing, or physical attacks
- Accessing, modifying, or destroying non-test user data
- Testing third-party services outside ZeroKey ownership

## Safe Harbor Statement

ZeroKey will not initiate legal action against good-faith security research that follows this policy and remains within scope and rules of engagement.

## Non-Qualifying Findings

- Missing best-practice headers with no exploitable path and already tracked
- Self-XSS requiring unrealistic user self-compromise
- Known or duplicate issues without new exploitability evidence
- Findings on unsupported or end-of-life browsers
- Reports based only on outdated scans without reproducible impact

## Internal Operating Model

### Roles

- Security Program Owner: overall policy and trust posture owner
- Triage Lead: validation, severity assignment, duplicate decisions
- Engineering Owner: remediation planning and fix delivery
- Communications Owner: researcher updates and disclosure coordination

### Triage Flow

1. Intake received
2. Scope and quality check
3. Reproduction and impact validation
4. Severity assignment
5. Fix owner assignment
6. Patch and verification
7. Researcher closure update
8. Optional coordinated public advisory

## Success Metrics

- Mean time to acknowledge (MTTA)
- Mean time to triage (MTTT)
- Mean time to remediate by severity
- Reopen rate after closure
- Duplicate ratio and useful report ratio
- Critical/high unresolved aging

## Current Phase 10 #34 Status

- Rollout framework: complete
- Public policy draft: complete
- `security.txt` publication artifact: complete
- External platform launch (private/public/paid): pending execution
