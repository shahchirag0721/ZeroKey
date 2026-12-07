import { useState } from 'react';
import VaultItemIcon from './VaultItemIcon';
import { getVaultWebsiteUrl, vaultWebsiteIconUrl } from '@/lib/vaultWebsites';
import githubIcon from './website-icons/github.png';
import protonIcon from './website-icons/proton.ico';
import protonDriveIcon from './website-icons/proton-drive.ico';
import robloxIcon from './website-icons/roblox.ico';
import rockstarIcon from './website-icons/rockstar.ico';
import shoonyaIcon from './website-icons/shoonya.ico';
import steamIcon from './website-icons/steam.ico';
import tradingViewIcon from './website-icons/tradingview.ico';
import upworkIcon from './website-icons/upwork.ico';
import vercelIcon from './website-icons/vercel.ico';

const websiteIcons = [
  { name: 'proton-drive', hosts: ['drive.proton.me'], src: protonDriveIcon },
  { name: 'proton', hosts: ['proton.me', 'protonmail.com'], src: protonIcon },
  { name: 'shoonya', hosts: ['shoonya.com'], src: shoonyaIcon },
  { name: 'rockstar', hosts: ['rockstargames.com'], src: rockstarIcon },
  { name: 'upwork', hosts: ['upwork.com'], src: upworkIcon },
  { name: 'tradingview', hosts: ['tradingview.com'], src: tradingViewIcon },
  { name: 'steam', hosts: ['steampowered.com', 'steamcommunity.com'], src: steamIcon },
  { name: 'roblox', hosts: ['roblox.com'], src: robloxIcon },
  { name: 'vercel', hosts: ['vercel.com'], src: vercelIcon },
  { name: 'github', hosts: ['github.com'], src: githubIcon },
  { name: 'zerokey', hosts: ['zerokey.local', 'zerokey.app'], src: '/brand/favicon-32.png' },
];

function WebsiteIconImage({ source, className, name }: { source: string; className: string; name: string }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  if (status === 'failed') return <VaultItemIcon className={className} />;
  return <span className={className} data-site-mark={name} aria-hidden="true">
    {status === 'loading' && <VaultItemIcon className="zk-vault-site-placeholder" />}
    <img src={source} alt="" width={22} height={22} decoding="async" loading="lazy" referrerPolicy="no-referrer"
      style={{ visibility: status === 'ready' ? 'visible' : 'hidden' }}
      onLoad={() => setStatus('ready')} onError={() => setStatus('failed')} />
  </span>;
}

export default function VaultWebsiteIcon({ website = '', className = '', allowRemote = false }: {
  website?: string; className?: string; allowRemote?: boolean;
}) {
  const url = getVaultWebsiteUrl(website);
  const host = url ? new URL(url).hostname.replace(/\.$/, '') : '';
  // Bundled icons avoid repeat lookups. Other saved public sites use the icon service.
  const icon = websiteIcons.find(({ hosts }) => hosts.some(domain => host === domain || host.endsWith('.' + domain)));
  const classes = `zk-vault-site-icon ${className}`.trim();

  const source = icon?.src || (allowRemote ? vaultWebsiteIconUrl(website) : '');
  if (!source) return <VaultItemIcon className={classes} />;
  return <WebsiteIconImage key={source} source={source} name={icon?.name || 'website'} className={classes} />;
}
