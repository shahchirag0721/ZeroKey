export type PublicFeatureDoc = {
  slug: string;
  eyebrow: string;
  title: string;
  intro: string;
  highlights: string[];
  whereInProduct: string[];
  appRoute?: string;
};

export const PUBLIC_FEATURE_CONTENT: Record<string, PublicFeatureDoc> = {
  'zero-knowledge': {
    slug: 'zero-knowledge',
    eyebrow: 'Architecture',
    title: 'Zero-Knowledge Security Model',
    intro: 'ZeroKey is designed so encrypted vault data is stored on the server while unlock/decrypt material remains on your side.',
    highlights: [
      'Vault decryption flows run on client side after unlock.',
      'Server stores encrypted records and verifier material, not plaintext vault secrets.',
      'Lock action clears active runtime unlock state before protected reads continue.',
    ],
    whereInProduct: ['Landing: Security section', 'Landing: ZeroKey Architecture section', 'Dashboard: Security + Settings'],
  },
  'password-vault': {
    slug: 'password-vault',
    eyebrow: 'Core Feature',
    title: 'Encrypted Password Vault',
    intro: 'Store credentials and sensitive items in one vault workflow with encryption-aware CRUD handling.',
    highlights: [
      'Login items, notes, card-style and identity-style data are supported.',
      'Vault list/search and item management are available in dashboard vault experience.',
      'Security views can flag weak/reused/compromised credentials from vault data.',
    ],
    whereInProduct: ['Dashboard: Vault', 'Dashboard: Security report', 'Dashboard: Password history'],
    appRoute: '/dashboard/vault',
  },
  'password-generator': {
    slug: 'password-generator',
    eyebrow: 'Core Feature',
    title: 'Password Generator',
    intro: 'Generate strong credentials with customizable length and composition controls.',
    highlights: [
      'Uppercase/lowercase/number/symbol switches are included.',
      'Generated output can be copied via secure clipboard helper.',
      'Generator is available on landing and in dashboard workflow.',
    ],
    whereInProduct: ['Landing: Generator section', 'Dashboard: Generator tool'],
    appRoute: '/dashboard/generator',
  },
  passkeys: {
    slug: 'passkeys',
    eyebrow: 'Authentication',
    title: 'Passkey Sign-In Support',
    intro: 'ZeroKey supports passkey-based login and step-up-compatible auth flows for stronger sign-in posture.',
    highlights: [
      'Passkey login options are integrated into auth routes.',
      'Device/browser credential APIs are used for challenge/verify flow.',
      'Passkeys reduce phishing exposure compared to password-only sign-in.',
    ],
    whereInProduct: ['Login page', 'Dashboard: Passkeys page', 'Auth + step-up security flow'],
    appRoute: '/dashboard/passkeys',
  },
  'secure-sharing': {
    slug: 'secure-sharing',
    eyebrow: 'Collaboration',
    title: 'Secure Secret Sharing',
    intro: 'Share selected vault data through controlled encrypted sharing flow with replay and policy protections.',
    highlights: [
      'Share flow supports challenge-gated open and protected access patterns.',
      'Sensitive actions are guarded by step-up rules.',
      'Sharing experience is integrated with vault item context.',
    ],
    whereInProduct: ['Dashboard: Secret sharing', 'Public share view path', 'Security hardening checks'],
    appRoute: '/dashboard/secret-sharing',
  },
  'emergency-access': {
    slug: 'emergency-access',
    eyebrow: 'Recovery & Continuity',
    title: 'Emergency Access Workflow',
    intro: 'Emergency access is built as a controlled workflow with approval, wait window, and encrypted package path.',
    highlights: [
      'Incoming/outgoing request lifecycle is available in dashboard UI.',
      'Approval/revoke decisions are protected for account safety.',
      'Emergency package handling follows ciphertext-first design.',
    ],
    whereInProduct: ['Dashboard: Emergency access', 'Security checks: emergency package flow'],
    appRoute: '/dashboard/emergency-access',
  },
  'device-security': {
    slug: 'device-security',
    eyebrow: 'Session Protection',
    title: 'Device-Bound Security Controls',
    intro: 'ZeroKey tracks session/device context and protects sensitive actions with stronger device trust behavior.',
    highlights: [
      'Device list, trust, and revoke flows are available in dashboard.',
      'Protected operations use additional verification patterns.',
      'Session hygiene and activity visibility support operational security.',
    ],
    whereInProduct: ['Dashboard: Devices', 'Dashboard: Activity', 'Settings device controls'],
    appRoute: '/dashboard/devices',
  },
  'onboarding-flow': {
    slug: 'onboarding-flow',
    eyebrow: 'Getting Started',
    title: 'How ZeroKey Works End-to-End',
    intro: 'From signup to unlock and daily use, ZeroKey focuses on secure defaults with practical UX.',
    highlights: [
      'Signup/login include strong auth and optional advanced methods.',
      'Vault unlock and lock are separated from generic account session state.',
      'Security modules surface actionable risk and remediation paths.',
    ],
    whereInProduct: ['Landing: How it works section', 'Auth pages', 'Dashboard sections'],
  },
  watchtower: {
    slug: 'watchtower',
    eyebrow: 'Security Analytics',
    title: 'Watchtower Security Report',
    intro: 'Watchtower analyzes vault posture and highlights weak, reused, and compromised credential patterns.',
    highlights: [
      'Security score and category counters update from vault context.',
      'Deep scan and action-item navigation are built into the report.',
      'Locked PDF export is available in security report flow.',
    ],
    whereInProduct: ['Dashboard: Security report'],
    appRoute: '/dashboard/security',
  },
  'breach-monitor': {
    slug: 'breach-monitor',
    eyebrow: 'Threat Signals',
    title: 'Breach Monitoring',
    intro: 'Breach monitor surfaces exposure signals and helps move into remediation from security context.',
    highlights: [
      'Breach views include status, indicators, and next-step handling.',
      'Security page and vault updates are connected for remediation.',
      'Fallback and unavailable-state handling keeps UX resilient.',
    ],
    whereInProduct: ['Dashboard: Breach monitor', 'Dashboard: Security report'],
    appRoute: '/dashboard/breach-monitor',
  },
  'cross-device-access': {
    slug: 'cross-device-access',
    eyebrow: 'Platform Experience',
    title: 'Cross-Device Access',
    intro: 'ZeroKey is structured for multi-device workflows with centralized account auth and local security behavior.',
    highlights: [
      'Device session visibility is exposed in dashboard controls.',
      'Auth/session checks are enforced before protected routes.',
      'Vault unlock state remains explicit even after login state exists.',
    ],
    whereInProduct: ['Dashboard: Devices', 'Dashboard: Activity', 'Auth and vault flows'],
  },
  'personal-plans': {
    slug: 'personal-plans',
    eyebrow: 'Plans',
    title: 'Personal Plans',
    intro: 'ZeroKey offers Free, Premium, and Family-style plan positioning with clear billing paths.',
    highlights: [
      'Plan cards support monthly/yearly switching.',
      'Premium and Family align with advanced sharing/security narratives.',
      'Checkout routing uses auth-aware transition path.',
    ],
    whereInProduct: ['Landing: Pricing section', 'Pricing auth page', 'Pricing checkout page'],
  },
  'premium-plan': {
    slug: 'premium-plan',
    eyebrow: 'Plan Detail',
    title: 'Premium Plan Focus',
    intro: 'Premium plan centers on stronger protection workflows and advanced personal security features.',
    highlights: [
      'Security report and breach-aware behaviors are emphasized.',
      'Emergency-style capabilities are part of premium positioning.',
      'Advanced value is presented during pricing and checkout.',
    ],
    whereInProduct: ['Landing: Pricing cards', 'Pricing checkout path'],
  },
  'family-plan': {
    slug: 'family-plan',
    eyebrow: 'Plan Detail',
    title: 'Family Plan Focus',
    intro: 'Family plan is positioned for multi-user sharing and coordinated secure access patterns.',
    highlights: [
      'Seat-aware flow appears in checkout experience.',
      'Shared usage and control messaging is present in plan cards.',
      'Family-focused configuration supports secure collaboration.',
    ],
    whereInProduct: ['Landing: Pricing cards', 'Pricing checkout seat controls'],
  },
  'security-overview': {
    slug: 'security-overview',
    eyebrow: 'Security',
    title: 'Security Layer Overview',
    intro: 'Security in ZeroKey is layered across auth, vault encryption, sharing, emergency, and device/session controls.',
    highlights: [
      'Strong auth and optional passkey paths improve account safety.',
      'Vault encryption and lock lifecycle reduce plaintext exposure risk.',
      'Operational pages help detect and act on credential risk quickly.',
    ],
    whereInProduct: ['Landing: Security + architecture', 'Dashboard: Security, breach, devices'],
  },
  'encryption-standards': {
    slug: 'encryption-standards',
    eyebrow: 'Cryptography',
    title: 'Vault Encryption Standards',
    intro: 'ZeroKey security model uses modern cryptographic patterns for vault confidentiality and safe unlock behavior.',
    highlights: [
      'Encrypted storage model protects credential records at rest.',
      'Runtime unlock material is controlled and lockable by user action.',
      'Security reports align with encrypted vault analysis paths.',
    ],
    whereInProduct: ['Security section', 'ZeroKey architecture section'],
  },
  'argon2id-kdf': {
    slug: 'argon2id-kdf',
    eyebrow: 'Cryptography',
    title: 'Argon2id Derivation Path',
    intro: 'Argon2id-derived secrets harden unlock/auth behavior with memory-hard resistance characteristics.',
    highlights: [
      'Auth and unlock material derivation follows hardened profile handling.',
      'Calibration and verifier-style logic supports secure auth flow.',
      'Used as foundational layer in account security lifecycle.',
    ],
    whereInProduct: ['Auth flow', 'Security architecture', 'Backend + frontend security checks'],
  },
  'recovery-controls': {
    slug: 'recovery-controls',
    eyebrow: 'Account Safety',
    title: 'Recovery and Continuity Controls',
    intro: 'Recovery and emergency controls are designed to balance account continuity with strict security checks.',
    highlights: [
      'Emergency requests include decision and policy gating behaviors.',
      'Recovery flow integrates with guarded unlock/reset paths.',
      'Sensitive changes are protected by additional verification controls.',
    ],
    whereInProduct: ['Dashboard: Emergency access', 'Auth recovery routes'],
  },
  'pricing-overview': {
    slug: 'pricing-overview',
    eyebrow: 'Commercial',
    title: 'Pricing Overview',
    intro: 'Pricing UI is aligned to tier selection, billing preference, and secure checkout transition.',
    highlights: [
      'Free/Premium/Family plan differentiation is visible at landing level.',
      'Monthly and yearly toggle is integrated in pricing cards.',
      'Authenticated and unauthenticated checkout paths are handled separately.',
    ],
    whereInProduct: ['Landing: Pricing section', 'Pricing access + checkout pages'],
  },
  'monthly-billing': {
    slug: 'monthly-billing',
    eyebrow: 'Billing',
    title: 'Monthly Billing Mode',
    intro: 'Monthly mode is exposed directly in pricing cards and checkout summary flow.',
    highlights: [
      'Users can switch billing mode before checkout.',
      'Plan price preview adjusts with billing selection.',
      'Checkout summary reflects chosen cadence and totals.',
    ],
    whereInProduct: ['Landing: Pricing toggle', 'Pricing checkout summary'],
  },
  'yearly-billing': {
    slug: 'yearly-billing',
    eyebrow: 'Billing',
    title: 'Yearly Billing Mode',
    intro: 'Yearly mode surfaces long-term billing preference with pricing card-level value messaging.',
    highlights: [
      'Yearly selection updates card and summary values.',
      'Value messaging appears when annual mode is selected.',
      'Checkout path preserves selected billing cycle.',
    ],
    whereInProduct: ['Landing: Pricing toggle', 'Pricing checkout route state'],
  },
  'secure-checkout': {
    slug: 'secure-checkout',
    eyebrow: 'Checkout',
    title: 'Secure Checkout Flow',
    intro: 'Checkout flow separates plan review and payment screens while keeping auth-aware routing.',
    highlights: [
      'Plan and billing route params are parsed and validated.',
      'Auth-aware redirect logic protects paid plan flow.',
      'Billing profile and payment options are resolved in checkout UI.',
    ],
    whereInProduct: ['Pricing access page', 'Pricing checkout page'],
    appRoute: '/pricing/checkout',
  },
  'faq-guide': {
    slug: 'faq-guide',
    eyebrow: 'Help',
    title: 'FAQ and Public Help Guidance',
    intro: 'Yes, major products publish public marketing pages plus public docs/help centers for each major feature and flow.',
    highlights: [
      'Marketing pages explain feature value at high level.',
      'Docs/help center pages explain exact usage and troubleshooting.',
      'Feature-specific public pages improve trust and user onboarding.',
    ],
    whereInProduct: ['Landing: FAQ section', 'Public feature guide pages like this one'],
  },
};

