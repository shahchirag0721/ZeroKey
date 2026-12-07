import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import WorkspaceIllustration, { type WorkspaceArtwork } from './WorkspaceIllustration';
import '@/styles/workspace-cards.css';

const features: { title: string; description: string; href: string; action: string; art: WorkspaceArtwork }[] = [
  { title: 'A simpler sign-in', description: 'Use a registered passkey to sign in to ZeroKey. Your master passphrase still unlocks the vault.', href: '/dashboard/passkeys', action: 'Manage passkeys', art: 'keys' },
  { title: 'Know your devices', description: 'Review the browsers and devices connected to your account, and end sessions you no longer need.', href: '/dashboard/devices', action: 'Review devices', art: 'devices' },
  { title: 'Share with boundaries', description: 'Create encrypted sharing links with an expiry and access limits you control.', href: '/dashboard/secret-sharing', action: 'Open secret sharing', art: 'sharing' },
];

export default function WorkspaceFeatureCards() {
  return (
    <section className="zk-feature-section" aria-labelledby="zk-toolkit-title">
      <header><p>Your ZeroKey toolkit</p><h2 id="zk-toolkit-title">A little more control. Every day.</h2></header>
      <div className="zk-feature-cards">{features.map(feature => (
        <Link className="zk-feature-card" key={feature.href} to={feature.href}>
          <WorkspaceIllustration kind={feature.art} />
          <h3>{feature.title}</h3><p>{feature.description}</p>
          <span>{feature.action}<ArrowUpRight size={17} /></span>
        </Link>
      ))}</div>
    </section>
  );
}
