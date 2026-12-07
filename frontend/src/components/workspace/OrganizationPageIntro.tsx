import '@/styles/organization-section-headers.css';

export function OrganizationPageIntro({ label, title, accent, description, tone }: {
  label: string;
  title: string;
  accent?: string;
  description: string;
  tone: 'blue' | 'mint' | 'amber' | 'violet' | 'slate';
}) {
  return (
    <div className="zk-org-page-intro" data-tone={tone}>
      <p className="zk-org-page-label">{label}</p>
      <h1 className="zk-org-page-title">{title}{accent && <><br /><span>{accent}</span></>}</h1>
      <p className="zk-org-page-description">{description}</p>
    </div>
  );
}
