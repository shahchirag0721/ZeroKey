export type DocsCategory = {
  id: string;
  title: string;
  description: string;
};

export type DocsSection = {
  id: string;
  title: string;
  paragraphs: string[];
  bullets?: string[];
};

export type DocsArticle = {
  slug: string;
  title: string;
  categoryId: string;
  summary: string;
  audience: string;
  updatedAt: string;
  sections: DocsSection[];
};

export const DOCS_DEFAULT_SLUG = 'welcome-and-platform-overview';

export const DOCS_CATEGORIES: DocsCategory[] = [
  {
    id: 'getting-started',
    title: 'Getting Started',
    description: 'Account setup, first login, and onboarding path.',
  },
  {
    id: 'security-architecture',
    title: 'Security Architecture',
    description: 'Core cryptography, session model, and protection layers.',
  },
  {
    id: 'vault-operations',
    title: 'Vault Operations',
    description: 'Daily usage: items, sharing, emergency, and monitoring.',
  },
  {
    id: 'account-protection',
    title: 'Account Protection',
    description: 'Passkeys, 2FA, recovery, devices, and deletion controls.',
  },
  {
    id: 'commercial-and-rollout',
    title: 'Plans and Rollout',
    description: 'Pricing behavior, checkout path, and production readiness.',
  },
];

export const DOCS_ARTICLES: DocsArticle[] = [
  {
    slug: 'welcome-and-platform-overview',
    title: 'Welcome to ZeroKey Docs',
    categoryId: 'getting-started',
    summary:
      'A complete overview of what ZeroKey includes today and how the platform is organized across landing, auth, dashboard, and security modules.',
    audience: 'All users, product reviewers, and technical evaluators',
    updatedAt: '2026-03-22',
    sections: [
      {
        id: 'what-zerokey-is',
        title: 'What ZeroKey Is',
        paragraphs: [
          'ZeroKey is a password-management platform focused on encrypted vault storage, strong authentication, and security-first operational workflows.',
          'The system includes onboarding, vault CRUD, password generation, secure sharing, emergency-access flow, breach visibility, watchtower-style reporting, passkey support, device trust controls, and security settings.',
        ],
      },
      {
        id: 'high-level-modules',
        title: 'High-Level Product Modules',
        paragraphs: [
          'The product is split into a marketing surface and an authenticated application surface.',
          'Marketing includes landing, feature explainers, and public docs. The app includes login/unlock and dashboard modules for real secure operations.',
        ],
        bullets: [
          'Public: landing, feature pages, docs center',
          'Auth: signup, login, 2FA verify, passkey sign-in',
          'Dashboard: vault, generator, passkeys, security report, breach monitor, emergency access, secret sharing, settings, devices, activity',
          'Billing path: pricing access + checkout flow',
        ],
      },
      {
        id: 'security-posture',
        title: 'Security Posture Summary',
        paragraphs: [
          'ZeroKey enforces protection at multiple layers: cryptographic vault model, protected auth/session behavior, and operation-specific controls for sensitive actions.',
          'Watchtower and breach workflows provide remediation visibility so users can rotate weak, reused, and potentially compromised credentials quickly.',
        ],
      },
    ],
  },
  {
    slug: 'create-account-and-first-vault',
    title: 'Create Account and Set Up First Vault',
    categoryId: 'getting-started',
    summary:
      'Step-by-step onboarding for new users: signup, authentication setup, and initial vault population.',
    audience: 'New users and onboarding support teams',
    updatedAt: '2026-03-22',
    sections: [
      {
        id: 'signup-flow',
        title: 'Signup Flow',
        paragraphs: [
          'User starts from the signup page and provides account credentials and required setup data.',
          'On successful registration, session-ready login path is enabled so the user can continue to protected dashboard routes.',
        ],
        bullets: [
          'Create account with email + credential setup',
          'Follow auth checks and optional post-signup verification steps',
          'Continue into secure login/unlock flow',
        ],
      },
      {
        id: 'first-vault-items',
        title: 'Add First Vault Items',
        paragraphs: [
          'After unlock, users can add login and secure item records directly in vault view.',
          'Generator and vault form workflows are integrated so strong credentials can be created and saved immediately.',
        ],
      },
      {
        id: 'import-path',
        title: 'Import Existing Data',
        paragraphs: [
          'ZeroKey supports import/export workflows in dashboard for migration from previous managers.',
          'Imported rows are normalized and validated before they appear in vault data views.',
        ],
      },
    ],
  },
  {
    slug: 'login-unlock-and-session-model',
    title: 'Login, Unlock, and Session Model',
    categoryId: 'getting-started',
    summary:
      'Understand account login versus vault unlock, and how ZeroKey handles active session checks.',
    audience: 'Users, QA, security reviewers',
    updatedAt: '2026-03-22',
    sections: [
      {
        id: 'login-vs-unlock',
        title: 'Login vs Vault Unlock',
        paragraphs: [
          'Login authenticates account access and establishes session state.',
          'Vault unlock is a separate security state: logged-in users can still be locked until unlock path is completed.',
        ],
        bullets: [
          'Logged in does not always mean vault is readable',
          'Lock action removes active unlock context',
          'Protected pages continue to enforce auth/session rules',
        ],
      },
      {
        id: 'session-monitoring',
        title: 'Session Monitoring',
        paragraphs: [
          'The app runs periodic authenticated checks and responds to unauthorized responses by clearing local auth state.',
          'This keeps stale or invalid sessions from silently continuing into protected operations.',
        ],
      },
      {
        id: '2fa-and-passkey-branch',
        title: '2FA and Passkey Branches',
        paragraphs: [
          'If policy or account state requires additional verification, login can branch into 2FA verification.',
          'Passkey login options are available as stronger auth path on compatible devices.',
        ],
      },
    ],
  },
  {
    slug: 'zero-knowledge-and-encryption',
    title: 'Zero-Knowledge and Encryption Architecture',
    categoryId: 'security-architecture',
    summary:
      'Detailed technical explanation of encrypted storage, derived secrets, and controlled unlock behavior.',
    audience: 'Security auditors, technical users, architecture reviewers',
    updatedAt: '2026-03-22',
    sections: [
      {
        id: 'vault-storage-model',
        title: 'Vault Storage Model',
        paragraphs: [
          'Vault records are stored as encrypted material with associated metadata; plaintext credential secrets are not intended to be server-readable.',
          'Security reports and breach analysis derive findings from vault context after secure access logic, not from open plaintext dumps.',
        ],
      },
      {
        id: 'derivation-model',
        title: 'Derivation and Unlock Model',
        paragraphs: [
          'Argon2id-based derivation is used in authentication/unlock context for hardened secret handling.',
          'Unlock lifecycle is explicit: active unlock state is required for sensitive vault read operations.',
        ],
        bullets: [
          'Memory-hard derivation characteristics',
          'Lock/unlock state transition in dashboard context',
          'Protected path behavior for sensitive operations',
        ],
      },
      {
        id: 'operational-guarantees',
        title: 'Operational Guarantees',
        paragraphs: [
          'Lock and logout flows are designed to clear active state and reduce accidental overexposure.',
          'Security and activity modules provide visibility into operational events tied to account and device usage.',
        ],
      },
    ],
  },
  {
    slug: 'technical-whitepaper-code-verified',
    title: 'Technical Security Whitepaper (Code-Verified)',
    categoryId: 'security-architecture',
    summary:
      'Deep technical whitepaper view of ZeroKey architecture, threat boundaries, crypto model, flow controls, and current production closeout status.',
    audience: 'Auditors, engineering reviewers, enterprise evaluators',
    updatedAt: '2026-03-22',
    sections: [
      {
        id: 'scope-and-method',
        title: 'Scope and Verification Method',
        paragraphs: [
          'This whitepaper describes implemented behavior from code-backed reports and test/build verification, not only conceptual architecture claims.',
          'Controls are separated into implemented code controls and rollout-dependent production evidence controls so readiness is clear and measurable.',
        ],
        bullets: [
          'Evidence base: current system detailed report + flow status matrix',
          'Runtime areas: auth, vault, share, emergency, devices, session, CSRF, activity, and security alerting',
          'Validation snapshots include backend tests, frontend build, and security header template checks',
        ],
      },
      {
        id: 'boundary-and-topology',
        title: 'System Boundary and Topology',
        paragraphs: [
          'ZeroKey follows a client-side protection design where vault confidentiality relies on local derivation and local decrypt path after explicit unlock.',
          'Backend responsibility is orchestration, policy enforcement, encrypted storage, security events, and access controls across authenticated API flows.',
        ],
        bullets: [
          'Frontend: derivation, unlock lifecycle, vault encryption/decryption, share/emergency package crypto',
          'Backend: auth/session/device policy, step-up, replay defenses, and ciphertext metadata persistence',
          'Database: wrapped key material, encrypted payload rows, verifier and policy metadata',
        ],
      },
      {
        id: 'crypto-and-key-model',
        title: 'Cryptography and Key Model',
        paragraphs: [
          'Current architecture uses Argon2id for hardened derivation, AES-256-GCM for authenticated encryption, and HKDF domain-separated derivation for key compartmentalization.',
          'Auth and recovery verifier paths are Argon2id-first with legacy compatibility checks used for controlled migration where historical rows exist.',
        ],
        bullets: [
          'No raw passphrase storage path is intended in normal operation',
          'Wrapped root key + per-item envelope model protects compartment boundaries',
          'Human-entered security codes are stored as hashed values',
        ],
      },
      {
        id: 'sensitive-flow-controls',
        title: 'Sensitive Flow Controls',
        paragraphs: [
          'High-risk actions are guarded by layered controls: authenticated session checks, CSRF validation, step-up requirements, and in sensitive device routes signed assertion challenges.',
          'Share and emergency flows include guarded policy transitions so access is not a simple open-read path from one API call.',
        ],
        bullets: [
          'Challenge-gated public share open path with anti-replay checks',
          'Emergency flow approval and wait-window release policy',
          'Master-key rotation and critical account operations require stronger verification posture',
        ],
      },
      {
        id: 'data-handling-classification',
        title: 'Data Handling Classification',
        paragraphs: [
          'Secret-bearing fields are encrypted; verifier-like and code-like secrets are hashed; non-sensitive operational state remains metadata for workflow coordination.',
          'This split keeps operational capabilities available while limiting blast radius in case of database exposure.',
        ],
      },
      {
        id: 'status-and-open-items',
        title: 'Status and Open Production Items',
        paragraphs: [
          'Core security and product flows are implemented. Remaining closeout items are primarily deployment-evidence and external integration completion tasks.',
          'Template-level checks can pass locally while real public-domain proofs and destination webhook receiver validation still need production execution.',
        ],
        bullets: [
          'Pending: live public domain header enforcement evidence',
          'Pending: production SECURITY_ALERT_WEBHOOK_URL and SECURITY_ALERT_WEBHOOK_SECRET',
          'Pending: receiver-side signature validation rollout in destination service',
        ],
      },
      {
        id: 'how-to-read-next',
        title: 'How to Continue Technical Review',
        paragraphs: [
          'For full depth, read the technical whitepaper markdown in docs/security and the date-stamped flow status reports together.',
          'When deployment changes, keep evidence and whitepaper dates synchronized so external trust claims match real environment truth.',
        ],
      },
    ],
  },
  {
    slug: 'watchtower-and-breach-monitor',
    title: 'Watchtower and Breach Monitoring',
    categoryId: 'vault-operations',
    summary:
      'How ZeroKey detects weak/reused/compromised password patterns and routes users toward remediation.',
    audience: 'Security-conscious users and support teams',
    updatedAt: '2026-03-22',
    sections: [
      {
        id: 'watchtower-score',
        title: 'Watchtower Score and Action Items',
        paragraphs: [
          'Security report computes posture metrics and displays actionable categories for weak, reused, and compromised signals.',
          'Action buttons route users directly into targeted vault views to fix risky entries.',
        ],
      },
      {
        id: 'deep-scan',
        title: 'Deep Scan Behavior',
        paragraphs: [
          'Deep scan runs full refresh sequence and updates live security stats after completion.',
          'If network or service dependencies are unavailable, UI surfaces clear unavailable-state messaging.',
        ],
      },
      {
        id: 'breach-integration',
        title: 'Breach Monitor Integration',
        paragraphs: [
          'Breach monitor and security report complement each other: monitor surfaces exposure signals while watchtower drives specific credential remediation.',
          'Users can move from breach context to security/vault update path quickly from dashboard actions.',
        ],
      },
    ],
  },
  {
    slug: 'vault-item-types-and-management',
    title: 'Vault Item Types: Login, Card, Identity, Note, SSH',
    categoryId: 'vault-operations',
    summary:
      'Deep breakdown of every major vault item type and how ZeroKey manages them in one unified encrypted vault workflow.',
    audience: 'Vault-heavy users, migration teams, and support operators',
    updatedAt: '2026-03-22',
    sections: [
      {
        id: 'item-type-overview',
        title: 'Supported Item Types in Vault',
        paragraphs: [
          'Vault supports multiple secure record types in one interface: Login, Card, Identity, Secure Note, and SSH Key.',
          'Each type has its own metadata model but follows the same encrypted storage approach and searchable organization pattern in the vault workspace.',
        ],
        bullets: [
          'Login: website credentials and URLs',
          'Card: cardholder, number, expiry, and protected extra fields',
          'Identity: personal profile fields and address information',
          'Secure Note: free-form confidential text records',
          'SSH Key: key material and SSH-focused metadata path',
        ],
      },
      {
        id: 'vault-ui-organization',
        title: 'Vault UI Organization and Filtering',
        paragraphs: [
          'Vault sidebar separates favorites, item-type filters, and folder groups so users can quickly move between secure record classes.',
          'Search, sorting, and item actions are built for day-to-day management, including edit, view, copy, and delete operations.',
        ],
      },
      {
        id: 'operational-notes',
        title: 'Operational Notes for Large Vaults',
        paragraphs: [
          'For large datasets, keep folder naming consistent and use item types intentionally to avoid mixing identity and login data into one record.',
          'Run security report scans regularly after imports or bulk edits so weak/reused credentials are detected quickly.',
        ],
      },
    ],
  },
  {
    slug: 'password-generator-and-history-workflow',
    title: 'Password Generator, Username Builder, and History',
    categoryId: 'vault-operations',
    summary:
      'Detailed generator workflow covering random passwords, passphrases, username generation, copy safety, and generation history.',
    audience: 'Users who rotate credentials frequently',
    updatedAt: '2026-03-22',
    sections: [
      {
        id: 'generator-modes',
        title: 'Generator Modes',
        paragraphs: [
          'Generator supports random password mode, passphrase mode, and username generation mode with dedicated controls.',
          'Character-set toggles and length controls let users balance compatibility and strength according to target site requirements.',
        ],
        bullets: [
          'Password mode: uppercase/lowercase/number/symbol toggles',
          'Passphrase mode: word count and formatting controls',
          'Username mode: multiple style patterns with optional number suffix',
        ],
      },
      {
        id: 'history-and-copy-safety',
        title: 'History and Copy Safety',
        paragraphs: [
          'Generator keeps recent local history for quick reuse and review within the same device context.',
          'Copy actions use secure clipboard helper logic so generated secrets are handled with better hygiene compared to plain copy flows.',
        ],
      },
      {
        id: 'quality-and-breach-checks',
        title: 'Quality and Breach-Awareness',
        paragraphs: [
          'Generated password quality can be reviewed alongside security report outcomes after items are saved into vault.',
          'Users should still rotate credentials that appear in compromised/reused categories, even if they were generated previously.',
        ],
      },
    ],
  },
  {
    slug: 'secure-sharing-flow',
    title: 'Secure Sharing Flow',
    categoryId: 'vault-operations',
    summary:
      'Technical and product behavior for creating and consuming secure shares with guarded access patterns.',
    audience: 'Users who share credentials and internal security reviewers',
    updatedAt: '2026-03-22',
    sections: [
      {
        id: 'share-creation',
        title: 'Create and Manage Shares',
        paragraphs: [
          'Secret sharing page allows selecting vault item context and preparing secure share payloads.',
          'Share lifecycle includes policy constraints such as expiration, challenge-gated opening, and revoke controls.',
        ],
      },
      {
        id: 'share-consumption',
        title: 'Public/Open Consumption Path',
        paragraphs: [
          'Recipients use share view routes with enforced checks before content reveal.',
          'Replay and context protections are included in hardened sharing behavior tested by backend integration checks.',
        ],
      },
      {
        id: 'security-notes',
        title: 'Security Notes for Sharing',
        paragraphs: [
          'Sharing is a high-sensitivity feature and should be treated as temporary access whenever possible.',
          'Use shortest practical expiration and revoke stale shares to reduce long-tail exposure.',
        ],
      },
    ],
  },
  {
    slug: 'emergency-access-flow',
    title: 'Emergency Access Flow',
    categoryId: 'vault-operations',
    summary:
      'End-to-end emergency access behavior including request lifecycle, wait windows, and controlled release.',
    audience: 'Power users, family administrators, compliance reviewers',
    updatedAt: '2026-03-22',
    sections: [
      {
        id: 'request-lifecycle',
        title: 'Request Lifecycle',
        paragraphs: [
          'Emergency access supports outgoing requests, incoming requests, and status transitions with clear timestamps.',
          'Users can approve, decline, or revoke requests depending on state and policy.',
        ],
      },
      {
        id: 'wait-window-and-policy',
        title: 'Wait Window and Policy Controls',
        paragraphs: [
          'Wait window logic adds safety time before sensitive emergency release operations.',
          'Policy model is designed to keep user control while enabling continuity in legitimate emergency scenarios.',
        ],
      },
      {
        id: 'package-security',
        title: 'Emergency Package Security',
        paragraphs: [
          'Emergency package path is integrated into secured flow with dedicated checks and tested behavior in backend security suite.',
          'Approval actions are sensitive and should be protected by strong authentication posture.',
        ],
      },
    ],
  },
  {
    slug: 'passkeys-2fa-recovery-and-deletion',
    title: 'Passkeys, 2FA, Recovery, and Deletion Controls',
    categoryId: 'account-protection',
    summary:
      'Detailed guide for account hardening controls and lifecycle safety operations.',
    audience: 'Security-focused users and support operators',
    updatedAt: '2026-03-22',
    sections: [
      {
        id: 'passkeys-and-2fa',
        title: 'Passkeys and Two-Factor Authentication',
        paragraphs: [
          'ZeroKey supports passkeys and 2FA paths as layered authentication controls.',
          'For best posture, use passkeys on trusted devices and keep recovery methods updated.',
        ],
      },
      {
        id: 'recovery-flow',
        title: 'Recovery Flow',
        paragraphs: [
          'Recovery unlock/reset paths are available with guarded verification steps.',
          'Recovery should be treated as critical security action and executed only on trusted devices.',
        ],
      },
      {
        id: 'account-deletion-guardrails',
        title: 'Account Deletion Guardrails',
        paragraphs: [
          'Deletion flow includes deliberate confirmation and scheduled behavior to prevent accidental irreversible loss.',
          'Pending deletion state applies protective restrictions to avoid bypasses.',
        ],
      },
    ],
  },
  {
    slug: 'devices-activity-and-policy-controls',
    title: 'Devices, Activity, and Policy Controls',
    categoryId: 'account-protection',
    summary:
      'How to monitor account usage, manage trusted devices, and enforce safer operational policy.',
    audience: 'All users, administrators, and incident-response operators',
    updatedAt: '2026-03-22',
    sections: [
      {
        id: 'devices-management',
        title: 'Devices Management',
        paragraphs: [
          'Devices page shows session/device context and lets users handle trust/revoke style operations.',
          'Regularly review unknown devices and revoke anything not recognized immediately.',
        ],
      },
      {
        id: 'activity-visibility',
        title: 'Activity Visibility',
        paragraphs: [
          'Activity timeline surfaces account and security events for auditability and operational awareness.',
          'Combine activity review with security report findings for faster threat response.',
        ],
      },
      {
        id: 'policy-in-settings',
        title: 'Security Policy in Settings',
        paragraphs: [
          'Settings include lock/session-oriented controls that affect local and account security behavior.',
          'Tune policy according to your risk model: stronger lock rules for higher-risk environments.',
        ],
      },
    ],
  },
  {
    slug: 'operations-console-ai-history-travel-import',
    title: 'Operations Console: AI Advisor, History, Travel, Import/Export',
    categoryId: 'account-protection',
    summary:
      'Advanced operations modules and how they fit into account maintenance, migration workflows, and security posture operations.',
    audience: 'Power users, migration operators, and security admins',
    updatedAt: '2026-03-22',
    sections: [
      {
        id: 'ai-advisor',
        title: 'AI Security Advisor',
        paragraphs: [
          'AI Advisor module provides guided recommendations and context-driven actions to improve password hygiene and account posture.',
          'Use it as decision support, then execute concrete changes in vault, security report, devices, and settings modules.',
        ],
      },
      {
        id: 'history-and-audit-view',
        title: 'Password History and Activity Correlation',
        paragraphs: [
          'Password history and activity timeline together help trace when changes happened and what security actions were taken.',
          'This is useful for incident review, policy audits, and confirming that remediation tasks were actually completed.',
        ],
      },
      {
        id: 'travel-and-migration',
        title: 'Travel Mode and Import/Export Operations',
        paragraphs: [
          'Travel mode is intended for reduced-risk scenarios where temporary exposure minimization is needed for on-the-go usage.',
          'Import/export workflows support migration and backup operations; always verify item integrity and rerun security checks after bulk movement.',
        ],
      },
    ],
  },
  {
    slug: 'pricing-checkout-and-production-readiness',
    title: 'Pricing, Checkout, and Production Readiness',
    categoryId: 'commercial-and-rollout',
    summary:
      'Understand plan tiers, billing route behavior, and what is required before production-grade rollout claims.',
    audience: 'Founders, product leads, and go-to-market teams',
    updatedAt: '2026-03-22',
    sections: [
      {
        id: 'pricing-behavior',
        title: 'Pricing Behavior',
        paragraphs: [
          'Landing pricing supports Free, Premium, and Family narratives with monthly/yearly controls.',
          'Authenticated users can continue into checkout route; unauthenticated users are routed through pricing access auth step.',
        ],
      },
      {
        id: 'checkout-notes',
        title: 'Checkout Notes',
        paragraphs: [
          'Checkout UI includes billing profile handling, payment method pathing, and seat-aware behavior for family tier.',
          'Validation and route state keep plan context stable throughout checkout steps.',
        ],
      },
      {
        id: 'production-readiness-checklist',
        title: 'Production Readiness Checklist',
        paragraphs: [
          'Template checks and local validations can pass while some production evidence still requires real deployment context.',
          'Before claiming full closure, confirm live domain headers, webhook environment variables, and receiver-side signature verification on destination service.',
        ],
        bullets: [
          'Live domain + HTTPS header evidence',
          'SECURITY_ALERT_WEBHOOK_URL and SECURITY_ALERT_WEBHOOK_SECRET set in production',
          'Receiver endpoint actually validating signature/timestamp headers',
        ],
      },
    ],
  },
  {
    slug: 'frequently-asked-questions',
    title: 'Frequently Asked Questions (Detailed)',
    categoryId: 'getting-started',
    summary:
      'Extended FAQ covering the most common product, security, and workflow questions across ZeroKey.',
    audience: 'All users',
    updatedAt: '2026-03-22',
    sections: [
      {
        id: 'account-and-auth-faq',
        title: 'Account and Authentication FAQ',
        paragraphs: [
          'Q: Is login the same as vault unlock?',
          'A: No. Login creates account session state, while unlock controls vault readability for sensitive data.',
          'Q: Can I use passkeys?',
          'A: Yes. Passkey login path is available in supported environments and integrated with auth verification flow.',
          'Q: What if 2FA is required during login?',
          'A: The app routes into 2FA verification step and then returns to protected routes once validated.',
        ],
      },
      {
        id: 'vault-and-security-faq',
        title: 'Vault and Security FAQ',
        paragraphs: [
          'Q: How do I identify weak or reused credentials?',
          'A: Use Watchtower security report and action-item links to jump directly to affected vault records.',
          'Q: What does breach monitor do?',
          'A: It surfaces exposure signals and helps route you into remediation steps via security/vault pages.',
          'Q: Can I export security results?',
          'A: Yes. Security module supports export behavior for audit-style reporting.',
        ],
      },
      {
        id: 'sharing-and-emergency-faq',
        title: 'Sharing and Emergency FAQ',
        paragraphs: [
          'Q: Is secure sharing temporary?',
          'A: It should be treated as controlled access; prefer expiry and revoke stale shares.',
          'Q: How does emergency access work?',
          'A: Emergency access includes request lifecycle, approval decisions, wait-window behavior, and protected release handling.',
          'Q: Does ZeroKey include device safety controls?',
          'A: Yes. Devices and activity modules provide trust/revoke and timeline visibility for account safety.',
        ],
      },
    ],
  },
];

export function getDocsArticle(slug: string) {
  return DOCS_ARTICLES.find((article) => article.slug === slug);
}

export function getDocsArticlesByCategory(categoryId: string) {
  return DOCS_ARTICLES.filter((article) => article.categoryId === categoryId);
}

export function searchDocsArticles(rawQuery: string) {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return DOCS_ARTICLES;

  return DOCS_ARTICLES.filter((article) => {
    const inTitle = article.title.toLowerCase().includes(query);
    const inSummary = article.summary.toLowerCase().includes(query);
    const inSections = article.sections.some((section) => {
      const inHeading = section.title.toLowerCase().includes(query);
      const inParagraph = section.paragraphs.some((paragraph) =>
        paragraph.toLowerCase().includes(query),
      );
      const inBullets = (section.bullets || []).some((bullet) =>
        bullet.toLowerCase().includes(query),
      );
      return inHeading || inParagraph || inBullets;
    });
    return inTitle || inSummary || inSections;
  });
}
