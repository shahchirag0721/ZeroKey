import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import ProductPictogram, { type ProductPictogramKind } from './ProductPictogram';
import '@/styles/workspace-cards.css';

type Props = { weak: number; reused: number; compromised: number; available: boolean; breachAvailable: boolean };

export default function SecurityStatusCards({ weak, reused, compromised, available, breachAvailable }: Props) {
  const cards: { label: string; count: number | null; description: string; filter: string; art: ProductPictogramKind }[] = [
    { label: 'Weak passwords', count: available ? weak : null, description: 'Review short or predictable passwords and replace them with a unique phrase.', filter: 'weak', art: 'weak' },
    { label: 'Reused passwords', count: available ? reused : null, description: 'Use a different password for each login to limit the impact of a breach.', filter: 'reused', art: 'reuse' },
    { label: 'Breach matches', count: available && breachAvailable ? compromised : null, description: 'Passwords matched by the latest available breach check. No match is not a safety guarantee.', filter: 'pwned', art: 'breach' },
  ];
  return (
    <section className="zk-security-status-cards" aria-label="Password issues to review">
      {cards.map(card => <article className="zk-status-card" key={card.filter} data-state={card.count === null ? 'unknown' : card.count > 0 ? 'attention' : 'clear'}>
        <div className="zk-status-card-top"><div><span className="zk-status-label">{card.count === null ? 'No result available' : card.count > 0 ? 'Review suggested' : 'No matches detected'}</span><strong className="zk-status-number">{card.count ?? '—'}</strong></div><ProductPictogram kind={card.art} /></div>
        <h3>{card.label}</h3><p>{card.description}</p>
        <Link to={`/dashboard/vault?security=${card.filter}`}>Review items<ArrowRight size={16} /></Link>
      </article>)}
    </section>
  );
}
