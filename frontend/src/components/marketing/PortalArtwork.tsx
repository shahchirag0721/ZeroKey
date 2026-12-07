import { CreditCard, FileText, KeyRound } from 'lucide-react';
import './portal-artwork.css';

/** Original geometric portal motif from the audit's illustration direction. */
export default function PortalArtwork() {
  return (
    <div className="zk-portal-art" aria-hidden="true">
      <div className="zk-portal-arch zk-portal-arch-outer" />
      <div className="zk-portal-arch zk-portal-arch-inner" />
      <span className="zk-portal-disc" />
      <span className="zk-portal-square" />
      <div className="zk-portal-sheet">
        <p>Your everyday essentials</p>
        <div><KeyRound size={18} /><span>Passwords</span><i /></div>
        <div><FileText size={18} /><span>Private notes</span><i /></div>
        <div><CreditCard size={18} /><span>Payment cards</span><i /></div>
      </div>
      <span className="zk-portal-baseline" />
    </div>
  );
}
