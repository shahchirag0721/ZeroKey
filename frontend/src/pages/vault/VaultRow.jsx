import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Copy,
  CopyPlus,
  CreditCard,
  Edit2,
  ExternalLink,
  FileText,
  Globe,
  Key,
  MoreVertical,
  Paperclip,
  RotateCcw,
  Star,
  Trash2,
  User,
} from 'lucide-react';

const extractDomain = (rawUrl = '') => {
  try {
    const normalized = rawUrl.match(/^https?:\/\//i) ? rawUrl : `https://${rawUrl}`;
    return new URL(normalized).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
};

const SECURITY_STATUS_STYLE = {
  strong: {
    container: 'bg-emerald-500/10 border border-emerald-500/20',
    dot: 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.6)]',
    text: 'text-emerald-300',
    label: 'STRONG',
  },
  medium: {
    container: 'bg-amber-500/10 border border-amber-500/20',
    dot: 'bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.6)]',
    text: 'text-amber-300',
    label: 'MEDIUM',
  },
  weak: {
    container: 'bg-rose-500/10 border border-rose-500/20',
    dot: 'bg-rose-400 shadow-[0_0_10px_rgba(244,63,94,0.6)] animate-pulse',
    text: 'text-rose-300',
    label: 'WEAK',
  },
  reused: {
    container: 'bg-orange-500/10 border border-orange-500/20',
    dot: 'bg-orange-400 shadow-[0_0_10px_rgba(251,146,60,0.6)]',
    text: 'text-orange-300',
    label: 'REUSED',
  },
  na: {
    container: 'bg-slate-500/10 border border-slate-500/20',
    dot: 'bg-slate-400',
    text: 'text-slate-300',
    label: 'N/A',
  },
};

function VaultRow({
    item,
    securityStatus,
    isSelected,
    onToggleSelection,
    isLast,
    showPassword,
    onTogglePassword,
    onCopyUsername,
    onCopyPassword,
    onCopyValue,
    copiedUser,
    copiedPass,
    onEdit,
    onDelete,
    onToggleFavorite,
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
    const [faviconBroken, setFaviconBroken] = useState(false);
    const [favoritePulse, setFavoritePulse] = useState(false);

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

    const faviconDomain = extractDomain(item.url);
    const cardLast4 = (item.cardNumber || item.password || '').replace(/\s+/g, '').slice(-4);
    const identityFullName = [item.identityFirstName, item.identityMiddleName, item.identityLastName].filter(Boolean).join(' ').trim();
    const isFavoriteItem = Boolean(item.favorite) || (item.itemType === 'sshkey' && Boolean(item.sshFavorite));
    const subtitle = item.itemType === 'card'
        ? `${item.cardBrand || 'Card'} **** ${cardLast4 || '0000'}`
        : item.itemType === 'identity'
            ? (identityFullName || item.identityEmail || item.username || 'Identity profile')
            : item.itemType === 'note'
                ? ((item.notes || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Secure note')
                : item.itemType === 'sshkey'
                    ? (item.sshFingerprint || 'SSH key pair')
                    : (item.username || 'No username');

    useEffect(() => {
        setFaviconBroken(false);
    }, [faviconDomain]);

    const itemType = item.itemType || 'login';
    const hasValue = (value) => Boolean(value && String(value).trim() && value !== 'Unable to decrypt');
    const normalizeLaunchUrl = (rawUrl) => {
        const trimmed = (rawUrl || '').trim();
        if (!trimmed) return '';
        if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return trimmed;
        return `https://${trimmed}`;
    };
    const launchUrl = normalizeLaunchUrl(item.url);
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
    const cardNumberValue = item.cardNumber || item.password || '';

    const copyItems = [];
    if (itemType === 'login') {
        if (hasValue(item.username)) {
            copyItems.push({
                label: 'Copy username',
                icon: Copy,
                action: () => { onCopyUsername?.(); setMenuOpen(false); },
                color: 'text-gray-300',
            });
        }
        if (hasValue(item.password)) {
            copyItems.push({
                label: 'Copy password',
                icon: Copy,
                action: () => { onCopyPassword?.(); setMenuOpen(false); },
                color: 'text-gray-300',
            });
        }
        if (hasValue(item.authenticatorKey)) {
            copyItems.push({
                label: 'Copy authenticator key',
                icon: Copy,
                action: () => { onCopyValue?.(item.authenticatorKey, `authenticator_${item.id}`); setMenuOpen(false); },
                color: 'text-gray-300',
            });
        }
    } else if (itemType === 'card') {
        if (hasValue(cardNumberValue)) {
            copyItems.push({
                label: 'Copy number',
                icon: Copy,
                action: () => { onCopyValue?.(cardNumberValue, `card_number_${item.id}`); setMenuOpen(false); },
                color: 'text-gray-300',
            });
        }
        if (hasValue(item.cardCvv)) {
            copyItems.push({
                label: 'Copy security code',
                icon: Copy,
                action: () => { onCopyValue?.(item.cardCvv, `card_cvv_${item.id}`); setMenuOpen(false); },
                color: 'text-gray-300',
            });
        }
    } else if (itemType === 'identity') {
        if (hasValue(item.identityUsername)) {
            copyItems.push({
                label: 'Copy username',
                icon: Copy,
                action: () => { onCopyValue?.(item.identityUsername, `identity_username_${item.id}`); setMenuOpen(false); },
                color: 'text-gray-300',
            });
        }
        if (hasValue(item.identityEmail)) {
            copyItems.push({
                label: 'Copy email',
                icon: Copy,
                action: () => { onCopyValue?.(item.identityEmail, `identity_email_${item.id}`); setMenuOpen(false); },
                color: 'text-gray-300',
            });
        }
        if (hasValue(item.identityPhone)) {
            copyItems.push({
                label: 'Copy phone',
                icon: Copy,
                action: () => { onCopyValue?.(item.identityPhone, `identity_phone_${item.id}`); setMenuOpen(false); },
                color: 'text-gray-300',
            });
        }
        if (hasValue(addressValue)) {
            copyItems.push({
                label: 'Copy address',
                icon: Copy,
                action: () => { onCopyValue?.(addressValue, `identity_address_${item.id}`); setMenuOpen(false); },
                color: 'text-gray-300',
            });
        }
    } else if (itemType === 'note') {
        if (hasValue(item.notes)) {
            copyItems.push({
                label: 'Copy note',
                icon: Copy,
                action: () => { onCopyValue?.(item.notes, `note_${item.id}`); setMenuOpen(false); },
                color: 'text-gray-300',
            });
        }
    }

    const topMenuItems = [
        ...copyItems,
        ...(canLaunch
            ? [{ label: 'Launch', icon: ExternalLink, action: () => { window.open(launchUrl, '_blank', 'noopener,noreferrer'); setMenuOpen(false); }, color: 'text-gray-300' }]
            : []),
    ];

    const favoriteIconClassName = [
        isFavoriteItem ? 'fill-amber-300' : '',
        favoritePulse ? 'animate-pulse' : '',
    ].filter(Boolean).join(' ');

    const menuItems = isTrashView
        ? [
            { label: 'Restore', icon: RotateCcw, action: () => { onRestore?.(); setMenuOpen(false); }, color: 'text-emerald-300' },
            { label: 'Permanently delete', icon: Trash2, action: () => { onPermanentDelete?.(); setMenuOpen(false); }, color: 'text-rose-400' },
        ]
        : [
            ...topMenuItems,
            ...(topMenuItems.length ? [{ separator: true }] : []),
            {
                label: isFavoriteItem ? 'Unfavorite' : 'Favorite',
                icon: Star,
                iconClassName: favoriteIconClassName,
                action: () => {
                    setFavoritePulse(true);
                    window.setTimeout(() => setFavoritePulse(false), 600);
                    onToggleFavorite?.();
                },
                color: isFavoriteItem ? 'text-amber-300' : 'text-gray-300'
            },
            { label: 'Edit', icon: Edit2, action: () => { onEdit(); setMenuOpen(false); }, color: 'text-gray-300' },
            { label: 'Attachments', icon: Paperclip, action: () => { onShowAttachments?.(); setMenuOpen(false); }, color: 'text-gray-300' },
            { label: 'Clone', icon: CopyPlus, action: () => { onClone?.(); setMenuOpen(false); }, color: 'text-gray-300' },
            { label: 'Rotate item key', icon: RotateCcw, action: () => { onRotateItemKey?.(); setMenuOpen(false); }, color: 'text-cyan-300' },
            { separator: true },
            { label: 'Delete', icon: Trash2, action: () => { onDelete(); setMenuOpen(false); }, color: 'text-rose-400' },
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
                className="fixed w-[200px] bg-background/90 backdrop-blur-3xl border border-white/10 rounded-2xl shadow-glass py-2"
                style={{ top: menuPos.top, left: menuPos.left, zIndex: 9999 }}
            >
                {menuItems.map((mi, i) =>
                    mi.separator ? (
                        <div key={`sep-${i}`} className="h-px bg-gray-700/40 my-2 mx-3" />
                    ) : (
                        <button
                            key={mi.label}
                            onClick={(e) => { e.stopPropagation(); mi.action(); }}
                            className={`w-full flex items-center gap-3 px-4 py-2.5 text-[13px] ${mi.color} hover:bg-white/10 hover:shadow-glass transition-all`}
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

    const securityUi = SECURITY_STATUS_STYLE[securityStatus] || SECURITY_STATUS_STYLE.weak;

    return (
        <div className="group flex items-center px-5 py-3.5 rounded-2xl border border-transparent hover:border-slate-700/50 hover:bg-slate-800/45 transition-all duration-300 cursor-pointer mx-2 my-1">
            {/* Checkbox */}
            <div className="w-12 shrink-0 flex items-center justify-center">
                <input
                    type="checkbox"
                    className="appearance-none w-4 h-4 rounded-md cursor-pointer border border-white/30 bg-transparent checked:bg-cyan-500/20 checked:border-cyan-400 transition-all flex items-center justify-center after:content-['âœ“'] after:text-white after:text-[10px] after:hidden checked:after:block"
                    checked={isSelected}
                    onChange={onToggleSelection}
                    onClick={(e) => e.stopPropagation()}
                />
            </div>

            {/* Icon & Info group */}
            <div className="flex-1 flex items-center min-w-0 pl-1">
                <div className="w-10 h-10 rounded-full flex items-center justify-center bg-slate-900/55 mr-5 transition-all duration-300">
                    {item.itemType === 'card' ? (
                        <CreditCard className="w-5 h-5 shrink-0 text-pink-300 opacity-90 group-hover:opacity-100 transition-opacity" />
                    ) : item.itemType === 'identity' ? (
                        <User className="w-5 h-5 shrink-0 text-violet-300 opacity-90 group-hover:opacity-100 transition-opacity" />
                    ) : item.itemType === 'note' ? (
                        <FileText className="w-5 h-5 shrink-0 text-amber-300 opacity-90 group-hover:opacity-100 transition-opacity" />
                    ) : item.itemType === 'sshkey' ? (
                        <Key className="w-5 h-5 shrink-0 text-emerald-300 opacity-90 group-hover:opacity-100 transition-opacity" />
                    ) : faviconDomain && !faviconBroken ? (
                        <img
                            src={`https://www.google.com/s2/favicons?domain=${faviconDomain}&sz=64`}
                            alt=""
                            className="w-8 h-8 shrink-0 rounded-full object-cover opacity-95 group-hover:opacity-100 transition-opacity"
                            onError={() => setFaviconBroken(true)}
                        />
                    ) : (
                        <Globe className="w-5 h-5 shrink-0 text-blue-400 opacity-90 group-hover:opacity-100 transition-opacity" />
                    )}
                </div>
                <div className="truncate">
                    <div className="flex items-center gap-2">
                        <p className="text-[15px] font-semibold text-slate-100 truncate leading-snug group-hover:text-violet-300 transition-all duration-300">
                            {item.title}
                        </p>
                    </div>
                    <p className="text-[13px] text-slate-400 truncate mt-1 leading-snug font-medium">
                        {subtitle}
                    </p>
                </div>
            </div>

            {/* Security Column */}
            <div className="flex-1 hidden md:flex items-center justify-center">
                <div className={`flex items-center gap-2 px-3 py-1.5 rounded-full ${securityUi.container} shadow-sm`}>
                    <div className={`w-1.5 h-1.5 rounded-full ${securityUi.dot}`} />
                    <span className={`text-[10px] font-semibold ${securityUi.text} tracking-[0.1em] uppercase`}>
                        {securityUi.label}
                    </span>
                </div>
            </div>

            {/* Owner Column (Me) */}
            <div className="flex-1 hidden md:flex items-center justify-center">
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-primary/10 border border-primary/20 shadow-sm">
                    <div className="w-1.5 h-1.5 rounded-full bg-primary shadow-neon" />
                    <span className="text-[10px] font-semibold text-primary/90 tracking-[0.1em] uppercase">ME</span>
                </div>
            </div>

            {/* 3-dot Menu */}
            <div className="w-14 shrink-0 flex items-center justify-end">
                <button
                    ref={btnRef}
                    onClick={toggleMenu}
                    className="p-2 rounded-xl text-slate-500 hover:text-white hover:bg-white/5 transition-all duration-300 group-hover:scale-110"
                >
                    <MoreVertical className="w-5 h-5" />
                </button>
            </div>

            {dropdownMenu}
        </div>
    );
}

export default VaultRow;
