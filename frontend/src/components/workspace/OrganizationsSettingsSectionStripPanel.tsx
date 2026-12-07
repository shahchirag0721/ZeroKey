import { Building2 } from 'lucide-react';
import '@/styles/organization-section-headers.css';

export function OrganizationsSettingsSectionStripPanel() {
  return (
    <div className="zk-org-settings-scope">
      <Building2 aria-hidden="true" size={18} />
      <p>These settings apply to the selected organization.</p>
    </div>
  );
}
