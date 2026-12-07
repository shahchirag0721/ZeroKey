import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import '@/styles/vault-workspace.css';
import VaultItemIcon from '@/components/vault/VaultItemIcon';
import VaultWebsiteIcon from '@/components/vault/VaultWebsiteIcon';
import { primaryVaultWebsite } from '@/lib/vaultWebsites';
import {
  Copy,
  CopyPlus,
  Edit2,
  ExternalLink,
  MoreVertical,
  Paperclip,
  RotateCcw,
  Star,
  Trash2,
} from 'lucide-react';

const SECURITY_LABELS = { strong: 'Strong', medium: 'Moderate', weak: 'Weak', reused: 'Reused' };
const ITEM_TYPES = { login: 'Login', card: 'Card', identity: 'Identity', note: 'Note', sshkey: 'SSH key' };

function VaultRow({
    item,
    allowRemoteIcons,
    securityStatus,
    isSelected,
    onToggleSelection,
    onCopyUsername,
    onCopyPassword,
    onCopyValue,
    onEdit,
    onView,
    onDelete,
    onToggleFavorite,
    favoritePending,
    onShowAttachments,
    onClone,
    onRotateItemKey,
    isTrashView = false,
    onRestore,
    onPermanentDelete,
}) {
    const [menuOpen, setMenuOpen] = useState(false);
    const [menuPos, setMenuPos] = useState({ top: 0, left: 0 });
    const [menuAnchor, setMenuAnchor] = useState(null);
    const btnRef = useRef(null);
    const dropdownRef = useRef(null);

    useEffect(() => {
        if (!menuOpen) return;
        const handler = (e) => {
            if (dropdownRef.current && !dropdownRef.current.contains(e.target) &&
                btnRef.current && !btnRef.current.contains(e.target)) {
                setMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [menuOpen]);

    useEffect(() => {
        if (!menuOpen) return;
        const handler = () => setMenuOpen(false);
        window.addEventListener('scroll', handler, true);
        return () => window.removeEventListener('scroll', handler, true);
    }, [menuOpen]);

    const toggleMenu = useCallback((e) => {
        e.stopPropagation();
        if (!menuOpen && btnRef.current) {
            const rect = btnRef.current.getBoundingClientRect();
            setMenuAnchor({
                top: rect.top,
                bottom: rect.bottom,
                left: rect.left,
                right: rect.right,
                width: rect.width,
                height: rect.height,
            });
            setMenuPos({ top: rect.bottom + 4, left: rect.right - 200 });
        }
        setMenuOpen(!menuOpen);
    }, [menuOpen]);

    const itemType = item.itemType || 'login';
    const cardNumberValue = itemType === 'card' ? (item.cardNumber || item.password || '') : '';
    const cardLast4 = cardNumberValue.replace(/\s+/g, '').slice(-4);
    const identityFullName = [item.identityFirstName, item.identityMiddleName, item.identityLastName].filter(Boolean).join(' ').trim();
    const isFavoriteItem = Boolean(item.favorite) || (item.itemType === 'sshkey' && Boolean(item.sshFavorite));
    const subtitle = item.itemType === 'card'
        ? `${item.cardBrand || 'Card'}${cardLast4 ? ' •••• ' + cardLast4 : ''}`
        : item.itemType === 'identity'
            ? (identityFullName || 'Identity profile')
            : item.itemType === 'note'
                ? 'Secure note'
                : item.itemType === 'sshkey'
                    ? (item.sshFingerprint || 'SSH key pair')
                    : (item.username || (item.url ? 'Website login' : 'No username'));

    const hasValue = (value) => Boolean(value && String(value).trim() && value !== 'Unable to decrypt');
    const websites = item.websites?.length ? item.websites : [item.url || ''];
    const launchUrl = itemType === 'login' ? primaryVaultWebsite(websites) : '';
    const canLaunch = itemType === 'login' && Boolean(launchUrl);

    const addressValue = [
        item.identityAddress1,
        item.identityAddress2,
        item.identityAddress3,
        item.identityCity,
        item.identityState,
        item.identityPostalCode,
        item.identityCountry,
    ].filter(Boolean).join(', ').trim();

    const copyItems = [];
    if (itemType === 'login') {
        if (hasValue(item.username)) {
            copyItems.push({
                label: 'Copy username',
                icon: Copy,
                action: () => { onCopyUsername?.(); setMenuOpen(false); },
                color: 'text-slate-700',
            });
        }
        if (hasValue(item.password)) {
            copyItems.push({
                label: 'Copy password',
                icon: Copy,
                action: () => { onCopyPassword?.(); setMenuOpen(false); },
                color: 'text-slate-700',
            });
        }
        if (hasValue(item.authenticatorKey)) {
            copyItems.push({
                label: 'Copy authenticator key',
                icon: Copy,
                action: () => { onCopyValue?.(item.authenticatorKey, `authenticator_${item.id}`); setMenuOpen(false); },
                color: 'text-slate-700',
            });
        }
    } else if (itemType === 'card') {
        if (hasValue(cardNumberValue)) {
            copyItems.push({
                label: 'Copy number',
                icon: Copy,
                action: () => { onCopyValue?.(cardNumberValue, `card_number_${item.id}`); setMenuOpen(false); },
                color: 'text-slate-700',
            });
        }
        if (hasValue(item.cardCvv)) {
            copyItems.push({
                label: 'Copy security code',
                icon: Copy,
                action: () => { onCopyValue?.(item.cardCvv, `card_cvv_${item.id}`); setMenuOpen(false); },
                color: 'text-slate-700',
            });
        }
    } else if (itemType === 'identity') {
        if (hasValue(item.identityUsername)) {
            copyItems.push({
                label: 'Copy username',
                icon: Copy,
                action: () => { onCopyValue?.(item.identityUsername, `identity_username_${item.id}`); setMenuOpen(false); },
                color: 'text-slate-700',
            });
        }
        if (hasValue(item.identityEmail)) {
            copyItems.push({
                label: 'Copy email',
                icon: Copy,
                action: () => { onCopyValue?.(item.identityEmail, `identity_email_${item.id}`); setMenuOpen(false); },
                color: 'text-slate-700',
            });
        }
        if (hasValue(item.identityPhone)) {
            copyItems.push({
                label: 'Copy phone',
                icon: Copy,
                action: () => { onCopyValue?.(item.identityPhone, `identity_phone_${item.id}`); setMenuOpen(false); },
                color: 'text-slate-700',
            });
        }
        if (hasValue(addressValue)) {
            copyItems.push({
                label: 'Copy address',
                icon: Copy,
                action: () => { onCopyValue?.(addressValue, `identity_address_${item.id}`); setMenuOpen(false); },
                color: 'text-slate-700',
            });
        }
    } else if (itemType === 'note') {
        if (hasValue(item.notes)) {
            copyItems.push({
                label: 'Copy note',
                icon: Copy,
                action: () => { onCopyValue?.(item.notes, `note_${item.id}`); setMenuOpen(false); },
                color: 'text-slate-700',
            });
        }
    }

    const topMenuItems = [
        ...copyItems,
        ...(canLaunch
            ? [{ label: 'Launch', icon: ExternalLink, action: () => { window.open(launchUrl, '_blank', 'noopener,noreferrer'); setMenuOpen(false); }, color: 'text-slate-700' }]
            : []),
    ];

    const menuItems = isTrashView
        ? [
            { label: 'Restore', icon: RotateCcw, action: () => { onRestore?.(); setMenuOpen(false); }, color: 'text-emerald-700' },
            { label: 'Permanently delete', icon: Trash2, action: () => { onPermanentDelete?.(); setMenuOpen(false); }, color: 'text-rose-700' },
        ]
        : [
            ...topMenuItems,
            ...(topMenuItems.length ? [{ separator: true }] : []),
            {
                label: isFavoriteItem ? 'Unfavorite' : 'Favorite',
                icon: Star,
                iconClassName: isFavoriteItem ? 'fill-amber-300' : '',
                disabled: favoritePending,
                action: () => { onToggleFavorite?.(); setMenuOpen(false); },
                color: isFavoriteItem ? 'text-amber-700' : 'text-slate-700'
            },
            { label: 'Edit', icon: Edit2, action: () => { onEdit(); setMenuOpen(false); }, color: 'text-slate-700' },
            { label: 'Attachments', icon: Paperclip, action: () => { onShowAttachments?.(); setMenuOpen(false); }, color: 'text-slate-700' },
            { label: 'Clone', icon: CopyPlus, action: () => { onClone?.(); setMenuOpen(false); }, color: 'text-slate-700' },
            { label: 'Rotate item key', icon: RotateCcw, action: () => { onRotateItemKey?.(); setMenuOpen(false); }, color: 'text-cyan-700' },
            { separator: true },
            { label: 'Delete', icon: Trash2, action: () => { onDelete(); setMenuOpen(false); }, color: 'text-rose-700' },
        ];

    useLayoutEffect(() => {
        if (!menuOpen || !menuAnchor || !dropdownRef.current) return;
        const menuHeight = dropdownRef.current.offsetHeight || 0;
        const menuWidth = dropdownRef.current.offsetWidth || 200;
        const spaceBelow = window.innerHeight - menuAnchor.bottom;
        const nextTop = spaceBelow >= menuHeight + 8
            ? menuAnchor.bottom + 4
            : Math.max(8, menuAnchor.top - menuHeight - 4);
        let nextLeft = menuAnchor.right - menuWidth;
        const minLeft = 8;
        const maxLeft = window.innerWidth - menuWidth - 8;
        if (nextLeft < minLeft) nextLeft = minLeft;
        if (nextLeft > maxLeft) nextLeft = maxLeft;
        setMenuPos({ top: nextTop, left: nextLeft });
    }, [menuOpen, menuAnchor, menuItems.length]);

    const dropdownMenu = menuOpen
        ? createPortal(
            <div
                ref={dropdownRef}
                className="zk-vault-row-menu fixed w-[200px] py-2"
                style={{ top: menuPos.top, left: menuPos.left, zIndex: 9999 }}
            >
                {menuItems.map((mi, i) =>
                    mi.separator ? (
                        <div key={`sep-${i}`} className="h-px bg-border my-2 mx-3" />
                    ) : (
                        <button
                            key={mi.label}
                            type="button"
                            disabled={mi.disabled}
                            onClick={(e) => { e.stopPropagation(); mi.action(); }}
                            className={`w-full flex items-center gap-3 px-4 py-2.5 text-[13px] ${mi.color} hover:bg-muted transition-colors`}
                        >
                            <mi.icon className={`w-[16px] h-[16px] ${mi.iconClassName || ''}`} />
                            {mi.label}
                        </button>
                    )
                )}
            </div>,
            document.body
        )
        : null;

    const securityLabel = SECURITY_LABELS[securityStatus];
    const favoriteLabel = isFavoriteItem ? 'Remove from Favorites' : 'Add to Favorites';

    return (
        <div className="zk-vault-row group" role="row" data-selected={isSelected || undefined}>
            <div className="zk-vault-select-cell" role="cell">
                <input type="checkbox" className="zk-vault-select" aria-label={`Select ${item.title || 'vault item'}`}
                    checked={isSelected} onChange={onToggleSelection} />
            </div>

            <div className="zk-vault-item-cell" role="cell">
                <button type="button" className="zk-vault-row-open" onClick={onView} aria-haspopup="dialog">
                    {launchUrl ? <VaultWebsiteIcon website={launchUrl} allowRemote={allowRemoteIcons} /> : <VaultItemIcon itemType={itemType} />}
                    <span className="zk-vault-item-text">
                        <span className="zk-vault-row-title">{item.title || 'Untitled item'}</span>
                        <span className="zk-vault-row-subtitle">{subtitle}</span>
                        <span className="zk-vault-item-mobile-meta">{ITEM_TYPES[itemType] || 'Vault item'}{securityLabel && ` · ${securityLabel}`}</span>
                    </span>
                </button>
            </div>

            <div className="zk-vault-type-cell" role="cell">
                <span className="zk-vault-type-label" data-kind={itemType}>{ITEM_TYPES[itemType] || 'Vault item'}</span>
            </div>

            <div className="zk-vault-security-cell" role="cell">
                {securityLabel ? <span className="zk-vault-status" data-security={securityStatus}>{securityLabel}</span>
                    : <span className="zk-vault-status-empty" aria-label="Not assessed">—</span>}
            </div>

            <div className="zk-vault-action-cell" role="cell">
                {!isTrashView && <button type="button" className="zk-vault-row-actions zk-vault-row-favorite" aria-label={favoriteLabel}
                    disabled={favoritePending} aria-pressed={isFavoriteItem} title={favoriteLabel} onClick={() => onToggleFavorite?.()}>
                    <Star size={17} aria-hidden="true" />
                </button>}
                <button type="button" ref={btnRef} onClick={toggleMenu} className="zk-vault-row-actions"
                    aria-label={`Actions for ${item.title || 'vault item'}`} aria-expanded={menuOpen}>
                    <MoreVertical size={18} aria-hidden="true" />
                </button>
            </div>
            {dropdownMenu}
        </div>
    );
}

export default VaultRow;
