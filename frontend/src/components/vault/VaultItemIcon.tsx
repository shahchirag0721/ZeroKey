import { CreditCard, FileText, Globe, Key, User } from 'lucide-react';
import '@/styles/vault-item-icon.css';

type Props = { itemType?: string; className?: string };

/** Vault and Travel use the same local item-type artwork. */
export default function VaultItemIcon({ itemType = 'login', className = '' }: Props) {
  const kind = itemType || 'login';
  const TypeIcon = kind === 'card' ? CreditCard : kind === 'identity' ? User : kind === 'note' ? FileText : kind === 'sshkey' ? Key : Globe;
  return <span className={`zk-vault-item-icon ${className}`.trim()} data-kind={kind} aria-hidden="true">
    <TypeIcon size={20} />
  </span>;
}
