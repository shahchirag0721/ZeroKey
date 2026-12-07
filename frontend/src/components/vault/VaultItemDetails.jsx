import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { getVaultWebsiteUrl } from '@/lib/vaultWebsites';
import { ArrowUpRight } from 'lucide-react';
import VaultItemIcon from './VaultItemIcon';

export default function VaultItemDetails({ item, onClose, onEdit, onCopyPassword }) {
    const { itemType, title } = item;
    const websites = item.websites?.length ? item.websites : item.url ? [item.url] : [];
    const fieldsByType = {
        login: [
            ['Username', item.username],
            ['Password', item.password ? '••••••••' : '', onCopyPassword],
            ['Authenticator', item.authenticatorKey ? 'Set up' : ''],
            ...websites.map((website, index) => [
                index === 0 ? 'Primary website' : 'Website ' + (index + 1),
                website,
                null,
                getVaultWebsiteUrl(website),
            ]),
        ],
        card: [
            ['Cardholder', item.cardholderName],
            ['Card number', item.cardNumber ? '•••• ' + item.cardNumber.replace(/\s+/g, '').slice(-4) : ''],
            ['Brand', item.cardBrand],
            ['Expiry', [item.cardExpMonth, item.cardExpYear].filter(Boolean).join('/')],
        ],
        identity: [
            ['Name', [item.identityFirstName, item.identityMiddleName, item.identityLastName].filter(Boolean).join(' ')],
            ['Username', item.identityUsername],
            ['Email', item.identityEmail],
            ['Phone', item.identityPhone],
            ['Company', item.identityCompany],
        ],
        sshkey: [['Fingerprint', item.sshFingerprint], ['Private key', item.sshPrivateKey ? 'Stored' : '']],
        note: [],
    };
    const fields = [
        ...(fieldsByType[itemType] || []),
        ['Folder', item.folder],
        ['Notes', item.notes],
    ].filter(([, value]) => value);

    return (
        <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
            <DialogContent className="zk-vault-item-details">
                <header className="zk-vault-item-details-heading">
                    <VaultItemIcon itemType={itemType} className="zk-vault-row-icon" />
                    <div>
                        <DialogTitle>{title || 'Vault item'}</DialogTitle>
                        <DialogDescription>Vault item details</DialogDescription>
                    </div>
                </header>
                {item.decryptError ? <p>This item couldn’t be decrypted.</p> : fields.length ? (
                    <dl>
                        {fields.map(([label, value, copy, href]) => (
                            <div key={label}>
                                <dt>{label}</dt>
                                <dd>{href ? (
                                    <a className="zk-vault-detail-website" href={href} target="_blank" rel="noopener noreferrer"
                                        aria-label={value + ' (opens in a new tab)'}>
                                        <span>{value}</span><ArrowUpRight size={14} aria-hidden="true" />
                                    </a>
                                ) : value}</dd>
                                {copy && <Button type="button" variant="outline" onClick={copy}>Copy password</Button>}
                            </div>
                        ))}
                    </dl>
                ) : <p>No additional details.</p>}
                {onEdit && !item.decryptError && <Button type="button" onClick={onEdit}>Edit item</Button>}
            </DialogContent>
        </Dialog>
    );
}
