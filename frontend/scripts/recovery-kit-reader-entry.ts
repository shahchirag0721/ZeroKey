import { KIT_PASSPHRASE_MAX, openRecoveryKit } from '../src/lib/recoveryKit.ts';

const file = document.querySelector<HTMLInputElement>('#kit-file')!;
const passphrase = document.querySelector<HTMLInputElement>('#protection-passphrase')!;
const open = document.querySelector<HTMLButtonElement>('#open-kit')!;
const clear = document.querySelector<HTMLButtonElement>('#clear-kit')!;
const status = document.querySelector<HTMLOutputElement>('#status')!;
const results = document.querySelector<HTMLElement>('#kit-keys')!;
const account = document.querySelector<HTMLInputElement>('#account-key')!;
const recovery = document.querySelector<HTMLInputElement>('#recovery-key')!;
let running = false;
let generation = 0;
const available = window.top === window && location.protocol === 'file:' && Boolean(globalThis.crypto?.subtle);
passphrase.maxLength = KIT_PASSPHRASE_MAX;

function hideKeys() {
  results.hidden = true;
  account.value = '';
  recovery.value = '';
}

function clearAll() {
  generation += 1;
  hideKeys();
  file.value = '';
  passphrase.value = '';
  open.disabled = running || !available;
  status.textContent = available ? '' : 'Open this local HTML file in a browser that supports offline Web Crypto.';
}

clearAll();
clear.addEventListener('click', clearAll);
window.addEventListener('pagehide', clearAll);
for (const input of [file, passphrase]) {
  input.addEventListener('input', () => {
    generation += 1;
    hideKeys();
    open.disabled = running || !available;
    status.textContent = '';
  });
}

open.addEventListener('click', async () => {
  if (running || !available) return;
  hideKeys();
  const selected = file.files?.[0];
  if (!selected) {
    status.textContent = 'Choose a saved .zkr file.';
    return;
  }
  const password = passphrase.value;
  passphrase.value = '';
  const id = ++generation;
  running = true;
  open.disabled = true;
  status.textContent = 'Opening the Recovery Kit on this device…';
  try {
    const keys = await openRecoveryKit(selected, password);
    if (generation !== id) return;
    account.value = keys.accountKey;
    recovery.value = keys.recoveryKey;
    results.hidden = false;
    status.textContent = 'Recovery Kit opened.';
  } catch {
    if (generation === id) status.textContent = 'Could not open the Recovery Kit. Check the saved file and its passphrase.';
  } finally {
    running = false;
    open.disabled = !available;
  }
});
