import type { ReactNode } from 'react';
import { ArrowUpRight, CircleHelp, ListChecks } from 'lucide-react';
import ProductPictogram, { type ProductPictogramKind } from './ProductPictogram';
import '@/styles/security-review.css';

type Counts=Record<string,number>;
const signals=[{id:'old',title:'Password age',detail:'180+ days unchanged',art:'history'},{id:'2fa',title:'2FA to review',detail:'Account + stored factors',art:'passkey'},{id:'inactive',title:'Inactive accounts',detail:'Older activity signals',art:'activity'},{id:'duplicate_domain',title:'Repeated domains',detail:'Login groups to review',art:'autofill'},{id:'http_url',title:'HTTP addresses',detail:'Unencrypted URL scheme',art:'connection'}] as const;
const issueArt:Record<string,ProductPictogramKind>={weak:'weak',reused:'reuse',pwned:'breach',old:'history','2fa':'passkey',inactive:'activity',duplicate_domain:'autofill',http_url:'connection'};
const issueTitles:Record<string,string>={weak:'Password strength',reused:'One password, one account',pwned:'Known breach matches',old:'Time for a password review?','2fa':'Your second-factor coverage',inactive:'Accounts you may no longer use',duplicate_domain:'More than one login per website',http_url:'Check the address before signing in'};

export function SecurityAdditionalSignals({counts,available}:{counts:Counts;available:boolean}){
  return <section className="zk-security-signals" aria-label="Additional security signals"><header><div><p>THE SMALLER DETAILS</p><h3>Five more things worth a look.</h3></div><span>Available vault signals</span></header><div>{signals.map(s=><article key={s.id} data-flagged={available&&counts[s.id]>0}><ProductPictogram kind={s.art}/><strong>{available?counts[s.id]:'—'}</strong><h4>{s.title}</h4><p>{s.detail}</p></article>)}</div><footer><CircleHelp size={13}/>Stored 2FA metadata does not tell us whether every website has 2FA enabled.</footer></section>;
}
export function SecurityReviewHeading({counts,available,breachUnavailable}:{counts:Counts;available:boolean;breachUnavailable:boolean}){
  const flagged=Object.entries(counts).filter(([key,value])=>value>0&&!(key==='pwned'&&breachUnavailable)).length;
  return <header className="zk-security-review-heading"><div><p>YOUR NEXT STEPS</p><h3>A little attention, in the right places.</h3><span>Review the available findings, one category at a time.</span></div><span className="zk-security-review-count"><ListChecks size={17}/>{available?`${flagged} areas to review`:'Waiting for analysis'}</span></header>;
}
export function SecurityReviewItem({issue,count,available,unavailable,children}:{issue:{type:string;title:string;description:string};count:number;available:boolean;unavailable:boolean;children:ReactNode}){
  const pending=!available||unavailable;
  return <article className="zk-security-review-row" data-state={pending?'unknown':count>0?'review':'quiet'}><ProductPictogram kind={issueArt[issue.type]||'risk'}/><div className="zk-security-review-copy"><div><h4>{issueTitles[issue.type]||issue.title}</h4><span>{pending?'Not available':count>0?`${count} to review`:'No items flagged'}</span></div><p>{!available?'Load your unlocked vault to review this signal.':issue.description}</p></div><div className="zk-security-review-action">{children}</div></article>;
}
export function SecurityPracticeArtwork({index}:{index:number}){
  return <div className="zk-security-practice-art"><ProductPictogram kind={index===0?'platform':'device'}/><span>0{index+1}</span><ArrowUpRight size={17}/></div>;
}
