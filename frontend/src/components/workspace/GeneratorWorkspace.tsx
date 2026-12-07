import WorkspaceContextBadge from '@/components/workspace/WorkspaceContextBadge';
import { useState } from 'react';
import { AtSign, Check, Copy, Eye, EyeOff, History, KeyRound, RefreshCw, Settings2, ShieldCheck, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import WorkspaceIllustration from './WorkspaceIllustration';
import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import type { GeneratedItemType, GeneratorHistoryItem } from '@/lib/generatorHistory';
import '@/styles/generator-workspace.css';

type Kind = GeneratedItemType;
type Options = { uppercase: boolean; lowercase: boolean; numbers: boolean; symbols: boolean };
type PhraseOptions = { capitalize: boolean; includeNumber: boolean };
type UsernameOptions = PhraseOptions & { type: 'random-word' | 'two-words' | 'name-number' };
type Props = {
  password: string; passphrase: string; username: string; length: number; wordCount: number;
  options: Options; passphraseOptions: PhraseOptions; usernameOptions: UsernameOptions;
  onLength: (value: number) => void; onWordCount: (value: number) => void;
  onOptions: (options: Options) => void; onPhraseOptions: (options: PhraseOptions) => void; onUsernameOptions: (options: UsernameOptions) => void;
  onGenerate: (kind: Kind) => void; onCopy: (value: string, kind: Kind) => void;
  isGenerating: boolean; copied: boolean;
  strength: { label: string; color: string; width: number };
  pwnedStatus: { status: 'idle' | 'checking' | 'safe' | 'pwned' | 'unavailable'; count: number };
  history: GeneratorHistoryItem[];
  historyStatus: 'loading' | 'ready' | 'error';
};
const choices = [
  { key: 'uppercase', label: 'Uppercase', example: 'A–Z' },
  { key: 'lowercase', label: 'Lowercase', example: 'a–z' },
  { key: 'numbers', label: 'Numbers', example: '0–9' },
  { key: 'symbols', label: 'Symbols', example: '!@#' },
] as const;

export default function GeneratorWorkspace(props: Props) {
  const [tab, setTab] = useState<Kind | 'history'>('password');
  const [revealedHistoryId, setRevealedHistoryId] = useState<string | null>(null);
  const isHistory = tab === 'history';
  const kind = isHistory ? 'password' : tab;
  const output = props[kind];
  const outputCount = [...output].length;
  const title = { password: 'Make it hard to guess.', passphrase: 'Give your words a little space.', username: 'Start with a different name.', history: 'Recently generated' }[tab];
  return (
    <div className="zk-generator">
      <header className="zk-generator-heading"><div><p>YOUR CREATION STUDIO</p><h1>Generator</h1><span>Fresh credentials. A little less guesswork.</span></div><WorkspaceContextBadge kind="local" label="Generated on this device" ready/></header>
      <Tabs value={tab} onValueChange={value => {
        setRevealedHistoryId(null);
        setTab(value as Kind | 'history');
      }}>
        <TabsList className="zk-generator-tabs" aria-label="What would you like to generate?">
          <TabsTrigger value="password"><KeyRound />Password</TabsTrigger><TabsTrigger value="passphrase"><Settings2 />Passphrase</TabsTrigger><TabsTrigger value="username"><AtSign />Username</TabsTrigger><TabsTrigger value="history"><History />History</TabsTrigger>
        </TabsList>
        <TabsContent value={tab} className="zk-generator-content">
          <div className="zk-generator-grid">
            <section className="zk-generator-workbench">
              <header><span className="zk-generator-kicker">{isHistory ? 'TODAY’S ACTIVITY' : 'MAKE SOMETHING NEW'}</span><h2>{title}</h2><p>{isHistory ? 'Show or copy values you generated today.' : 'Choose your settings, generate a value, then copy it when you are ready.'}</p></header>
              {isHistory ? <div className="zk-generator-history">
                {props.historyStatus === 'loading' ? <p role="status">Opening encrypted history…</p>
                  : props.historyStatus === 'error' ? <p role="status">Unable to open Generator History. Check that browser storage is available and reload.</p>
                  : props.history.length ? props.history.map(item => {
                  const { value } = item;
                  const isRevealed = revealedHistoryId === item.id;
                  const valueId = `generator-history-value-${item.id}`;
                  return (
                    <article key={item.id}>
                      <span className="zk-generator-history-icon" aria-hidden="true"><History /></span>
                      <div className="zk-generator-history-entry">
                        <strong>{item.itemType} generated</strong>
                        <div id={valueId} className="zk-generator-history-value">
                          {isRevealed ? <code dir="ltr">{value}</code> : <>
                            <span aria-hidden="true">••••••••</span><span className="sr-only">Value hidden</span>
                          </>}
                        </div>
                        <div className="zk-generator-history-actions">
                          <Button type="button" variant="outline" size="sm" aria-expanded={isRevealed} aria-controls={valueId}
                            aria-label={`${isRevealed ? 'Hide' : 'Show'} ${item.itemType}`}
                            onClick={() => setRevealedHistoryId(isRevealed ? null : item.id)}>
                            {isRevealed ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}{isRevealed ? 'Hide' : 'Show'}
                          </Button>
                          <Button type="button" variant="outline" size="sm" aria-label={`Copy ${item.itemType}`} onClick={() => props.onCopy(value, item.itemType)}>
                            <Copy aria-hidden="true" />Copy
                          </Button>
                        </div>
                      </div>
                      <time dateTime={item.createdAt}>
                        {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                      </time>
                    </article>
                  );
                }) : <div className="zk-generator-history-empty"><WorkspaceIllustration kind="shield" /><h3>A clean slate for today.</h3><p>Use Generate to add your first entry.</p></div>}
              </div> : <>
                <div className="zk-generator-output" data-kind={kind} aria-busy={props.isGenerating}>
                  <div className="zk-generator-output-label"><span>YOUR {kind.toUpperCase()}</span><span>{outputCount} characters</span></div>
                  <div key={props.isGenerating ? 'working' : output} className="zk-generator-value" dir="ltr">{output || 'Preparing your value…'}</div>
                  {kind === 'password' && <div className="zk-generator-strength"><div><span>Local strength estimate</span><strong>{props.isGenerating ? 'Generating…' : props.strength.label || 'Not available'}</strong></div><div className="zk-generator-strength-track" role="meter" aria-label="Estimated password strength" aria-valuemin={0} aria-valuemax={100} aria-valuenow={props.strength.width} aria-valuetext={props.strength.label || 'Not available'}><span className={props.strength.color} style={{ width: `${props.strength.width}%` }} /></div></div>}
                </div>
                <div className="zk-generator-actions"><Button onClick={() => props.onGenerate(kind)} disabled={props.isGenerating} className="zk-generator-primary">{props.isGenerating ? <ZeroKeyMark /> : <RefreshCw />}Generate {kind}</Button><Button variant="outline" onClick={() => props.onCopy(output, kind)} disabled={!output || props.isGenerating} className="zk-generator-copy">{props.copied ? <Check /> : <Copy />}{props.copied ? 'Copied' : 'Copy value'}</Button></div>
                <section className="zk-generator-settings" aria-label={`${kind} options`}>
                  <div className="zk-generator-settings-heading"><h3><Settings2 /> Fine-tune your {kind}</h3><span>Applied on next generation</span></div>
                  {kind === 'password' && <>
                    <div className="zk-generator-range"><label id="generator-length-label">Password length<strong>{props.length}<small>characters</small></strong></label><Slider aria-labelledby="generator-length-label" value={[props.length]} min={8} max={64} step={1} onValueChange={values => props.onLength(values[0])} /><div><span>8</span><span>64</span></div></div>
                    <div className="zk-generator-options">{choices.map(choice => <label key={choice.key} data-enabled={props.options[choice.key]}><span><strong>{choice.example}</strong><small>{choice.label}</small></span><Switch aria-label={`Include ${choice.label.toLowerCase()}`} checked={props.options[choice.key]} onCheckedChange={value => props.onOptions({ ...props.options, [choice.key]: value })} /></label>)}</div>
                    {!Object.values(props.options).some(Boolean) && <p className="zk-generator-notice">With no options selected, the generator uses lowercase letters.</p>}
                  </>}
                  {kind === 'passphrase' && <>
                    <div className="zk-generator-range"><label id="generator-words-label">Number of words<strong>{props.wordCount}<small>words</small></strong></label><Slider aria-labelledby="generator-words-label" value={[props.wordCount]} min={3} max={10} step={1} onValueChange={values => props.onWordCount(values[0])} /><div><span>3</span><span>10</span></div></div>
                    <div className="zk-generator-options">{(['capitalize', 'includeNumber'] as const).map(key => <label key={key} data-enabled={props.passphraseOptions[key]}><span>{key === 'capitalize' ? 'Capitalize words' : 'Append a number'}</span><Switch aria-label={key === 'capitalize' ? 'Capitalize words' : 'Append a number'} checked={props.passphraseOptions[key]} onCheckedChange={value => props.onPhraseOptions({ ...props.passphraseOptions, [key]: value })} /></label>)}</div>
                    <p className="zk-generator-notice">This generator currently uses a small word list. Do not use these phrases as your master passphrase.</p>
                  </>}
                  {kind === 'username' && <>
                    <label className="zk-generator-select-label" htmlFor="generator-username-style">Username style</label><select id="generator-username-style" value={props.usernameOptions.type} onChange={event => props.onUsernameOptions({ ...props.usernameOptions, type: event.target.value as UsernameOptions['type'] })}><option value="random-word">Random word</option><option value="two-words">Two words</option><option value="name-number">Name + number</option></select>
                    <div className="zk-generator-options">{(['capitalize', 'includeNumber'] as const).map(key => <label key={key} data-enabled={props.usernameOptions[key]}><span>{key === 'capitalize' ? 'Capitalize' : 'Include a number'}</span><Switch aria-label={key === 'capitalize' ? 'Capitalize username' : 'Include a number'} checked={props.usernameOptions[key]} onCheckedChange={value => props.onUsernameOptions({ ...props.usernameOptions, [key]: value })} /></label>)}</div>
                  </>}
                </section>
              </>}
            </section>
            <aside className="zk-generator-aside">
              <div className="zk-generator-art-card"><WorkspaceIllustration kind={tab === 'username' ? 'devices' : tab === 'history' ? 'shield' : 'keys'} /><span>THE ZEROKey WAY</span><h2>{isHistory ? 'Encrypted until midnight' : 'A fresh key for every door.'}</h2><p>{isHistory ? 'History is encrypted in this browser. Unlock your vault to open today’s values after a refresh. History resets at midnight in your local time.' : 'Use a different password for every account. Keep the result in your vault when you are ready.'}</p></div>
              {tab === 'password' && <div className="zk-generator-check" data-status={props.pwnedStatus.status} role="status"><ShieldCheck /><div><h3>Breach check</h3><strong>{props.pwnedStatus.status === 'safe' ? 'No known match' : props.pwnedStatus.status === 'pwned' ? 'A match was found' : props.pwnedStatus.status === 'unavailable' ? 'Check unavailable' : props.pwnedStatus.status === 'checking' ? 'Checking the dataset…' : 'Waiting for a value'}</strong><p>{props.pwnedStatus.status === 'pwned' ? `Seen ${props.pwnedStatus.count.toLocaleString()} time(s). Generate another password.` : 'A partial password hash is checked against the breach service. No match is not a safety guarantee.'}</p></div></div>}
              <div className="zk-generator-principles"><h3><Sparkles /> A few good habits</h3><p><Check /> Use unique credentials for each account.</p><p><Check /> Keep generated values out of messages.</p><p><Check /> Copy only when you are ready to use it.</p></div>
            </aside>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
