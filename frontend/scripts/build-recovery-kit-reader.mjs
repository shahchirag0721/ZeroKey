import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const hash = (bytes, encoding) => createHash('sha256').update(bytes).digest(encoding);

export async function buildRecoveryKitReader(bundle = build) {
  const { outputFiles } = await bundle({
    entryPoints: [fileURLToPath(new URL('./recovery-kit-reader-entry.ts', import.meta.url))],
    bundle: true, write: false, format: 'iife', platform: 'browser', minify: true,
    define: { 'import.meta.url': '""' },
  });
  const script = outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const style = 'body{background:#eef4f9;color:#182d45;font:16px system-ui;margin:0;padding:2rem 1rem}main{max-width:34rem;margin:auto;background:white;border:1px solid #cbdbe8;border-radius:1rem;padding:1.5rem}label,output{display:block;margin-block:1rem}input{box-sizing:border-box;display:block;width:100%;margin-top:.4rem;padding:.65rem;border:1px solid #7894ad;border-radius:.4rem}button{padding:.65rem 1rem;color:white;background:#12539c;border:0;border-radius:.4rem;margin:.2rem}button:disabled{opacity:.65}input[readonly]{font-family:monospace}';
  const policy = `default-src 'none'; script-src 'sha256-${hash(script, 'base64')}'; style-src 'sha256-${hash(style, 'base64')}'; connect-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>ZeroKey Offline Recovery Kit</title><style>${style}</style></head>
<body><main><h1>Open your Recovery Kit</h1><p>Open this reader while offline. Choose your encrypted .zkr file and enter its separate protection passphrase.</p>
<label>Recovery Kit <input id="kit-file" type="file" accept=".zkr"></label>
<label>Protection passphrase <input id="protection-passphrase" type="password" autocomplete="off" spellcheck="false"></label>
<button type="button" id="open-kit">Open kit</button><button type="button" id="clear-kit">Clear</button>
<output id="status" role="status"></output>
<section id="kit-keys" hidden><label>Account Secret Key <input id="account-key" readonly autocomplete="off" spellcheck="false"></label>
<label>Recovery Key <input id="recovery-key" readonly autocomplete="off" spellcheck="false"></label></section></main><script>${script}</script></body></html>`;
}

if (process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === process.argv[1].toLowerCase()) {
  const output = process.argv[2];
  if (!output) throw new Error('Supply the standalone reader output path.');
  const html = await buildRecoveryKitReader();
  await writeFile(output, html, { flag: 'wx', mode: 0o600 });
  console.log(`Recovery reader SHA-256 ${hash(html, 'hex')}`);
}
