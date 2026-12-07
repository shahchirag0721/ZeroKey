// Render the real Settings JSX slots with explicit fictional bindings only.
// Account controllers, effects, storage, authentication and network code never run.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const React = require('react');
const icons = require('lucide-react');

module.exports = function settingsFixture(outputDir, loadSource, overrides = {}) {
  const source = fs.readFileSync('src/pages/dashboard/SettingsPage.tsx', 'utf8');
  const ast = parser.parse(source, { sourceType: 'module', plugins: ['typescript', 'jsx'] });
  const values = {
    ...icons, Date, Boolean,
    Button: loadSource('src/components/ui/button.tsx').Button,
    Input: loadSource('src/components/ui/input.tsx').Input,
    Switch: loadSource('src/components/ui/switch.tsx').Switch,
    TwoFactorSetupPanel: loadSource('src/components/auth/TwoFactorSetupPanel.tsx').default,
    profile: { name: 'Example User', email: 'example@example.invalid', fingerprintPhrase: 'example cedar / example paper / example harbor' },
    deriveInitials: () => 'EU', isPrimaryEmailEditable: false, isSavingProfile: false,
    accountDeletionStatus: { pending: false, waitDays: 7, confirmText: 'DELETE MY ACCOUNT', scheduledFor: null },
    accountDeletionConfirmText: '', accountDeletionReason: '', isSchedulingAccountDeletion: false,
    isKdfProfileLoading: false, kdfProfileStatus: null, profileUpgradePassphrase: '', isUpgradingKdfProfile: false, stepUpChallenge: null,
    DUAL_SECRET_KDF_ALGORITHM: 'argon2id+account-key',
    readAccountKeyForEmail: () => '',
    isValidNormalizedAccountKey: loadSource('src/lib/accountKey.ts').isValidNormalizedAccountKey,
    launchStepUpFlow() {},
    formatArgonProfile: () => 'Example profile', formatKdfDateTime: value => value || 'Not reported', formatDeletionDateTime: value => value || 'Not scheduled',
    showCurrentPassword: false, showNewPassword: false, showConfirmPassword: false, showAccountSecretKey: false, showRootRotationRecoveryKey: false,
    currentMasterKey: '', newMasterKey: '', verifyMasterKey: '', accountSecretKey: '', rootRotationRecoveryKey: '',
    isRotatingMasterKey: false, isRotatingVaultRootKey: false, MIN_MASTER_PASSPHRASE_LENGTH: 14, MAX_MASTER_PASSPHRASE_LENGTH: 128,
    twoFactorSectionRef: { current: null }, twoFactorPulse: false, isTwoFactorLoading: false,
    twoFactorLoaded: true, twoFactorStatusError: '', loadTwoFactorStatus() {},
    twoFactorState: { enabled: true, enabledAt: null, recoveryCodesRemaining: 6 }, twoFactorSetup: null, twoFactorQrImageUrl: '',
    twoFactorSetupCode: '', twoFactorDisableCode: '', twoFactorRecoveryCode: '', latestRecoveryCodes: [], isCancellingRecoveryFlow: false,
    preferences: { autoLock: true, autoLockTime: '15', sessionExpiryEnabled: true, sessionExpiryTime: '1440', pinUnlock: false, clipboardClear: true, clipboardClearSeconds: '30' },
    updateSyncedSecurityPreferences() {},
    quickUnlockAllowed: false, quickUnlockPinControlsAllowed: false, quickUnlockBlockedByHighSecurity: false, quickUnlockPin: '', hasQuickUnlockPin: false,
    getWebQuickUnlockPolicyMessage: () => 'Quick PIN unlock is disabled in this browser configuration.', normalizeQuickUnlockPin: value => value,
    clearQuickUnlockPin() {}, toast: { success() {} },
    notifications: { securityIncidents: true, breachRadar: true, emergencyAccess: true, shareActivity: true, deviceSessions: true, vaultActivity: false, systemUpgrades: true },
    ...overrides,
  };
  const slots = {};
  traverse(ast, { JSXOpeningElement(p) {
    if (p.node.name.name !== 'SettingsWorkspace') return;
    for (const attr of p.node.attributes) {
      if (!['profile', 'privacy', 'notifications', 'authentication', 'encryption', 'preferences', 'account'].includes(attr.name?.name)) continue;
      const jsx = source.slice(attr.value.expression.start, attr.value.expression.end);
      const fragment = parser.parse(`const Preview = () => (${jsx});`, { sourceType: 'module', plugins: ['jsx'] });
      const free = new Set();
      traverse(fragment, { ReferencedIdentifier(p) { if (!p.scope.hasBinding(p.node.name) && p.node.name !== 'undefined') free.add(p.node.name); } });
      for (const name of free) {
        if (/^(set|handle)/.test(name) && !Object.hasOwn(values, name)) values[name] = () => {};
        assert.ok(Object.hasOwn(values, name), 'Missing explicit Settings fixture: ' + name);
      }
      const file = path.join(outputDir, `settings-${attr.name.name}-slot.tsx`);
      fs.writeFileSync(file, `export default function Preview({ values }) { const { ${[...free].join(',')} } = values; return (${jsx}); }`);
      slots[attr.name.name] = React.createElement(loadSource(file).default, { values });
    }
  } });
  assert.equal(Object.keys(slots).length, 7, 'Every Settings section must be included.');
  return { activeSection: 'profile', onSectionChange() {}, unlocked: true, autoLock: true, clipboardClear: true, ...slots };
};
