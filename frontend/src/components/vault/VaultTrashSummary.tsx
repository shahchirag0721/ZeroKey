import VaultActionArtwork from './VaultActionArtwork';
import '@/styles/vault-editor.css';
export default function VaultTrashSummary({ count, available }: { count:number; available:boolean }) {
  return <section className="zk-trash-summary" aria-label="Trash overview"><VaultActionArtwork kind="restore"/><div><h2>A second chance, before goodbye.</h2><p>Restore an item to put it back in your vault. Items in Trash are scheduled for permanent removal after <strong>30 days</strong>. Deleting permanently cannot be undone.</p></div><div><b>{available?count:'—'}</b>in Trash</div></section>;
}
