// Fictional, non-secret values for isolated component tests only.
const noop = () => {};
const generatorProps = {
  password: 'Preview-only-NOT-a-secret!', passphrase: 'Example-Preview-Words-Only', username: 'preview.user',
  length: 24, wordCount: 4, options: { uppercase: true, lowercase: true, numbers: true, symbols: true },
  passphraseOptions: { capitalize: true, includeNumber: true }, usernameOptions: { type: 'two-words', capitalize: false, includeNumber: true },
  onLength: noop, onWordCount: noop, onOptions: noop, onPhraseOptions: noop, onUsernameOptions: noop, onGenerate: noop, onCopy: noop,
  isGenerating: false, copied: false, strength: { label: 'Good', color: 'bg-blue-500', width: 75 },
  pwnedStatus: { status: 'unavailable', count: 0 }, history: [], historyStatus: 'ready',
};
const collectionItems = [
  { id: 'example-1', title: 'Example login', itemType: 'login', username: 'preview@example.invalid', password: 'Preview-only-NOT-a-secret!', favorite: true },
  { id: 'example-2', title: 'Example note', itemType: 'note', notes: 'Fictional preview, no customer information' },
  { id: 'example-3', title: 'Example card', itemType: 'card' },
];
const passkeyProps = {
  support: { hasPublicKeyCredential: true, isPlatformAuthenticatorAvailable: true, isConditionalMediationAvailable: false },
  secureContext: true, isCheckingSupport: false, isLoading: false, hasLoaded: true, loadError: null,
  nickname: '', onNicknameChange: noop, isRegistering: false, busyCredentialId: null,
  onRegister: noop, onRefresh: noop, onVerify: noop, onRemove: noop,
  passkeys: [
    { id: 'preview-1', nickname: 'Personal laptop', credentialId: 'fictional-preview-credential-one', transports: ['internal'], createdAt: '2026-09-01T10:00:00Z', lastUsedAt: '2026-09-08T10:00:00Z' },
    { id: 'preview-2', nickname: 'Backup security key', credentialId: 'fictional-preview-credential-two', transports: ['usb'], createdAt: '2026-09-02T10:00:00Z', lastUsedAt: null },
  ],
};
const advisorProps = {
  isUnlocked: true, isLoading: false, isAnalyzing: false, hasData: true, loadError: null,
  lastAnalyzedAt: '2026-09-11T10:00:00Z', passwordStats: { total: 12, strong: 7, medium: 2, weak: 1, reused: 2 },
  compromisedCount: 1, pwnedUnavailable: false, pwnedMessage: '', twoFactorEnabled: true,
  breachStats: { monitoredIds: 2, activeLeaks: 1, atRisk: 1 }, onAnalyze: noop, onAction: noop,
  insights: [
    { id: 'example-pwned', severity: 'critical', title: 'Review a compromised password', description: 'One example login matched a breach dataset. Review this item first.', affected: ['Example login'], action: 'pwned', actionLabel: 'Review affected item' },
    { id: 'example-reused', severity: 'warning', title: 'Give each account its own password', description: 'Two example logins share the same password. Replace reused credentials with unique values.', affected: ['Example mail', 'Example community'], action: 'reused', actionLabel: 'Review reused passwords' },
    { id: 'example-weak', severity: 'warning', title: 'Strengthen one weak password', description: 'Choose a long, unique password for this example login.', affected: ['Example login'], action: 'weak', actionLabel: 'Review weak password' },
    { id: 'example-info', severity: 'info', title: 'Keep a regular review routine', description: 'Revisit your account protection when your devices or credentials change.', affected: [], action: 'scan', actionLabel: 'Refresh checks' },
  ],
  recommendations: [
    { id: 'guide-1', title: 'Replace exposed credentials', description: 'Start with passwords reported in known breach datasets.', difficulty: 'High', time: '15 min', action: 'pwned' },
    { id: 'guide-2', title: 'Break the reuse chain', description: 'Keep the impact of a stolen password to a single account.', difficulty: 'Medium', time: '10 min', action: 'reused' },
    { id: 'guide-3', title: 'Build a stronger password', description: 'Use a unique generated value for each login.', difficulty: 'Medium', time: '8 min', action: 'weak' },
    { id: 'guide-4', title: 'Review monitored emails', description: 'Check incidents from the breach monitor.', difficulty: 'Easy', time: '4 min', action: 'breach' },
  ],
};
const travelProps = {
  isUnlocked: true, isLoading: false, isSaving: false, hasLoaded: true, loadError: null,
  selectedPreset: 'custom', hiddenIds: ['travel-2', 'travel-4'],
  storedState: { enabled: false, preset: null, hiddenItemIds: [], updatedAt: '2026-09-11T10:00:00Z' },
  hasPendingChanges: false, onPreset: noop, onToggleItem: noop, onToggle: noop, onRefresh: noop,
  items: [
    { id: 'travel-1', title: 'Example mail', username: 'preview@example.invalid', itemType: 'login', category: 'personal' },
    { id: 'travel-2', title: 'Example payment card', username: '', itemType: 'card', category: 'finance' },
    { id: 'travel-3', title: 'Example work account', username: 'preview@example.invalid', itemType: 'login', category: 'work' },
    { id: 'travel-4', title: 'Example private note', username: '', itemType: 'note', category: 'personal' },
    { id: 'travel-5', title: 'Example travel login', username: 'preview@example.invalid', itemType: 'login', category: 'personal' },
  ].map(item => ({ ...item, url: '', updatedAt: '2026-09-11T10:00:00Z', decryptError: false })),
};
const shareBase = { token: 'fictional-preview-token', vaultItemId: null, shareMode: 'recipient_key', shareCryptoVersion: 2, maxViews: 5, viewCount: 2, remainingViews: 3, expiresAt: '2026-09-12T12:00:00Z', revokedAt: null, lastViewedAt: '2026-09-11T08:30:00Z', createdAt: '2026-09-10T12:00:00Z', updatedAt: '2026-09-11T08:30:00Z', status: 'active', active: true, hasAccessCode: true, hasRecipientEnvelope: true };
const sharingProps = {
  loaded: true, loading: false, error: '', unlocked: true, onRefresh: noop, onCopy: noop, onRevoke: async () => {}, composer: null,
  links: [
    { ...shareBase, id: 'share-1', itemLabel: 'Example project login', itemType: 'login' },
    { ...shareBase, id: 'share-2', itemLabel: 'Example travel note', itemType: 'note', viewCount: 0, remainingViews: 5, hasAccessCode: false, lastViewedAt: null },
    { ...shareBase, id: 'share-3', itemLabel: 'Example delivery details', itemType: 'note', status: 'exhausted', active: false, viewCount: 5, remainingViews: 0 },
    { ...shareBase, id: 'share-4', itemLabel: 'Example expired login', itemType: 'login', status: 'expired', active: false, expiresAt: '2026-09-10T12:00:00Z' },
  ],
};
const emergencyBase = { waitHours: 24, note: 'Example instructions for a fictional recovery plan.', status: 'approved', approvedAt: '2026-09-11T02:00:00Z', declinedAt: null, revokedAt: null, packageVersion: 1, hasEmergencyPackage: true, emergencyPackagePreparedAt: '2026-09-11T01:00:00Z', emergencyPackageReleasedAt: null, unlockAt: '2026-09-12T00:00:00Z', expiresAt: '2026-10-11T00:00:00Z', createdAt: '2026-09-11T00:00:00Z', updatedAt: '2026-09-11T02:00:00Z', eligibleNow: false, ownerFingerprintPhrase: 'fictional preview phrase' };
const emergencyProps = {
  snapshot: {
    outgoing: [
      { ...emergencyBase, id: 'out-1', granteeUserId: 'fictional-contact-1', granteeLinked: true, granteeEmail: 'fictional-person@example.invalid', granteeEmailMasked: 'al***@example.invalid', canRevoke: true },
      { ...emergencyBase, id: 'out-2', granteeUserId: 'fictional-contact-2', granteeLinked: true, granteeEmail: 'fictional-other@example.invalid', granteeEmailMasked: 'sa***@example.invalid', canRevoke: true, status: 'pending', approvedAt: null, hasEmergencyPackage: false },
    ],
    incoming: [{ ...emergencyBase, id: 'in-1', ownerUserId: 'fictional-owner', ownerEmailMasked: 'jo***@example.invalid', status: 'pending', approvedAt: null, canApprove: true, canDecline: true, canFetchEmergencyPackage: false }],
    stats: { outgoingPending: 1, incomingPending: 1, approved: 1, eligibleNow: 0 }, serverTime: '2026-09-11T12:00:00Z',
  }, loading: false, refreshing: false, loaded: true, error: '', busyRequestId: null, selectedOutgoingId: 'out-1', selectedIncomingId: 'in-1',
  onRefresh: noop, onSelectOutgoing: noop, onSelectIncoming: noop, onApprove: noop, onDecline: noop, onRevoke: noop,
  requestForm: null, ownerPackage: null, incomingPackage: null,
};
const historyProps = {
  loading:false, refreshing:false, loaded:true, error:'', sourceNotice:'Fictional preview: activity records combined with local records. Inferred updates do not prove a password changed.', asOf:'2026-09-11T12:00:00Z', status:'all', onStatus:noop, onRefresh:noop,
  records:[
    {id:'history-1',action:'vault_password_changed',title:'Vault password changed',target:'Example mail',reason:'Credential rotation recorded',status:'success',createdAt:'2026-09-11T09:10:00Z',ipAddress:null,source:'activity',previous:'Redacted (12 chars)',current:'Redacted (24 chars)'},
    {id:'history-2',action:'vault_item_created',title:'Vault item created',target:'Example project',reason:'New credential added',status:'success',createdAt:'2026-09-11T08:30:00Z',ipAddress:null,source:'activity',previous:'New item · no previous value',current:'Redacted (20 chars)'},
    {id:'history-3',action:'vault_password_changed',title:'Item updated · inferred',target:'Example login item',reason:'Detected from item timestamp only',status:'info',createdAt:'2026-09-10T10:00:00Z',ipAddress:null,source:'inferred',previous:'Unavailable for this record',current:'Unavailable for this record'},
    {id:'history-4',action:'vault_password_changed',title:'Vault password changed',target:'Example community',reason:'Review the recorded warning',status:'warning',createdAt:'2026-09-09T12:00:00Z',ipAddress:null,source:'local',previous:'Redacted for end-to-end mode',current:'Redacted for end-to-end mode'},
    {id:'history-5',action:'vault_password_changed',title:'Vault password changed',target:'Example work login',reason:'This change attempt failed',status:'failed',createdAt:'2026-09-07T12:00:00Z',ipAddress:null,source:'activity',previous:'Redacted for end-to-end mode',current:'Unavailable for this record'},
    {id:'history-6',action:'recovery_reset_success',title:'Recovery reset success',target:'Example account',reason:'Recovery reset recorded',status:'success',createdAt:'2026-08-25T12:00:00Z',ipAddress:null,source:'activity',previous:'Redacted for end-to-end mode',current:'Redacted for end-to-end mode'},
  ],
};
const importProps = {
  sources:[['bitwarden','Bitwarden',['json','csv']],['chrome','Chrome',['csv']],['dashlane','Dashlane',['csv','json']],['firefox','Firefox',['csv']],['lastpass','LastPass',['csv']],['safari_macos','Safari and macOS',['csv']],['onepassword','1Password',['1pux','json']],['generic','Generic CSV',['csv']]].map(([id,label,formats])=>({id,label,description:label+' export',formats})),
  sourceId:'bitwarden',fileFormat:'json',selectedFile:{name:'fictional-vault-export.json',size:12400},accept:'.json',
  onSource:noop,onFileFormat:noop,onFile:noop,onClear:noop,unlocked:true,parsing:false,importing:false,exporting:false,pendingVerification:false,
  analyzed:true,analysisError:'',rowCount:12,flaggedRows:2,progress:0,
  composition:[{label:'Logins',count:8},{label:'Cards',count:1},{label:'Identities',count:1},{label:'Notes',count:2},{label:'SSH keys',count:0}],
  preview:[{sourceIndex:1,title:'Example mail',username:'preview@example.invalid',itemType:'login',warnings:[]},{sourceIndex:2,title:'Example project',username:'preview@example.invalid',itemType:'login',warnings:['Weak password detected']},{sourceIndex:3,title:'Example private note',username:'',itemType:'note',warnings:[]}],
  warnings:['2 example items have password warnings. Review them before importing.'],result:null,onAnalyze:noop,onImport:noop,
  exportFormat:'encrypted',onExportFormat:noop,includeNotes:true,onIncludeNotes:noop,passphrase:'',onPassphrase:noop,acknowledged:false,onAcknowledge:noop,onExport:noop,lastExportCount:null,
  log:[{id:'example-transfer-1',message:'Import analysis complete: 12 example rows ready.',status:'success',createdAt:'10:30 AM'},{id:'example-transfer-2',message:'Analyzing fictional-vault-export.json in the browser.',status:'info',createdAt:'10:29 AM'}],
};
const devicesProps = {
  loaded:true,loading:false,refreshing:false,managementAvailable:true,error:'',busyKey:null,asOf:'2026-09-12T12:00:00Z',
  fingerprint:'sample river / sample cedar / sample lantern',onCopyFingerprint:noop,onRefresh:noop,onTrust:noop,onRevoke:noop,onRevokeRemote:noop,
  healthMode:'balanced',onHealthMode:noop,health:{score:65,staleRemoteCount:1,unverifiedCount:1,unknownIpCount:0,hasCurrent:true},
  devices:[
    {id:'fictional-current',deviceId:'fictional-browser-1',deviceNumber:1,label:'Example work browser',userAgent:'Example Windows browser',ipAddress:'192.0.2.10',firstSeenAt:'2026-08-20T10:00:00Z',lastSeenAt:'2026-09-12T11:50:00Z',current:true,trusted:true,status:'current',keyBound:true},
    {id:'fictional-phone',deviceId:'fictional-browser-2',deviceNumber:2,label:'Example phone',userAgent:'Example Android browser',ipAddress:'192.0.2.20',firstSeenAt:'2026-09-01T10:00:00Z',lastSeenAt:'2026-09-12T09:00:00Z',current:false,trusted:true,status:'trusted'},
    {id:'fictional-old',deviceId:'fictional-browser-3',deviceNumber:3,label:'Example older laptop',userAgent:'Example macOS browser',ipAddress:'192.0.2.30',firstSeenAt:'2026-08-12T10:00:00Z',lastSeenAt:'2026-09-01T10:00:00Z',current:false,trusted:false,status:'unverified'},
  ],
};
const activityRecords=[
  {id:'fictional-act-1',category:'auth',action:'login_success',title:'Login success',detail:'Example work browser',status:'success',createdAt:'2026-09-12T11:50:00Z',ipAddress:'192.0.2.10',device:'Windows device',source:'Activity record'},
  {id:'fictional-act-2',category:'security',action:'session_review_warning',title:'Session review warning',detail:'Example older laptop',status:'warning',createdAt:'2026-09-12T11:00:00Z',ipAddress:'192.0.2.30',device:'macOS device',source:'Activity record'},
  {id:'fictional-act-3',category:'vault',action:'vault_item_created',title:'Vault item created',detail:'Example private note',status:'success',createdAt:'2026-09-12T10:00:00Z',ipAddress:'192.0.2.10',device:'Windows device',source:'Activity record'},
  {id:'fictional-act-4',category:'security',action:'devices_page_opened',title:'Devices page opened',detail:'Example browser',status:'info',createdAt:'2026-09-12T09:00:00Z',ipAddress:null,device:'Web device',source:'Local browser record'},
  {id:'fictional-act-5',category:'auth',action:'login_failed',title:'Login failed',detail:'Example sign-in attempt',status:'failed',createdAt:'2026-09-11T08:00:00Z',ipAddress:'192.0.2.40',device:'Unknown device',source:'Activity record'},
  {id:'fictional-act-6',category:'vault',action:'vault_password_changed',title:'Item updated · inferred',detail:'Example login item',status:'info',createdAt:'2026-09-10T08:00:00Z',ipAddress:null,device:'Unknown device',source:'Inferred item update'},
];
const activityProps={records:activityRecords,filtered:activityRecords,loaded:true,loading:false,refreshing:false,error:'',sourceNotice:'Fictional preview: server and local records.',asOf:'2026-09-12T12:00:00Z',windowDays:30,category:'all',query:'',status:'all',onCategory:noop,onQuery:noop,onStatus:noop,onRefresh:noop,onExport:noop};
module.exports = { generatorProps, collectionItems, passkeyProps, advisorProps, travelProps, sharingProps, emergencyProps, historyProps, importProps, devicesProps, activityProps };
