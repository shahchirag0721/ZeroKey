import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = new URL('./', import.meta.url);
const hash = (value, encoding) => createHash('sha256').update(value).digest(encoding);

export async function buildRecoveryPreflight(profilePath, outputPath, fixtureScript = '') {
  const profile = readFileSync(profilePath);
  if (!profile.length || profile.length > 8192) throw new Error('The recovery snapshot size is invalid.');
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('recovery-preflight-entry.ts', here))],
    alias: { '@': fileURLToPath(new URL('../src', here)) },
    bundle: true, write: false, format: 'iife', platform: 'browser', minify: true, legalComments: 'none',
    define: { PROFILE_SHA256: JSON.stringify(hash(profile, 'hex')), 'import.meta.url': '""' },
  });
  const scripts = [outputFiles[0].text, fixtureScript].filter(Boolean).map(code => code.replace(/<\/script/gi, '<\\/script'));
  const style = 'body{font:16px system-ui,sans-serif;color:#182d45;background:#eef4f9;margin:0;padding:3rem 1rem}main{max-width:34rem;margin:auto;background:#fff;border:1px solid #cbdbe8;border-radius:1rem;padding:1.6rem}label,output{display:block;margin-top:1rem}input{box-sizing:border-box;width:100%;padding:.65rem;border:1px solid #7894ad;border-radius:.4rem}button{margin-top:1rem;padding:.65rem 1rem;color:#fff;background:#12539c;border:0;border-radius:.4rem}button:disabled{opacity:.65}output[data-result=failed]{color:#9c2929}output[data-result=verified]{color:#176245}';
  const scriptPolicy = scripts.map(code => "'sha256-" + hash(code, 'base64') + "'").join(' ');
  const policy = `default-src 'none'; script-src ${scriptPolicy}; style-src 'sha256-${hash(style, 'base64')}'; connect-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'`;
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>ZeroKey local recovery preflight</title><style>${style}</style>
<main><h1>Verify your original Recovery Key</h1><p>Select the matching protected profile snapshot and enter your credentials here. This page works offline and checks both vault envelopes locally.</p>
<label>Protected profile snapshot <input id="snapshot" type="file" accept=".json,application/json"></label>
<label>Master passphrase <input id="master" type="password" autocomplete="off"></label>
<label>Account Secret Key <input id="account" type="password" autocomplete="off"></label>
<label>Original Recovery Key <input id="recovery" type="password" autocomplete="off"></label>
<button id="verify" type="button">Verify locally</button>
<button id="verify-recovery" type="button">Check Recovery Key only</button>
<output id="status" aria-live="polite"></output></main>
${scripts.map(code => `<script>${code}</script>`).join('')}</html>`;
  writeFileSync(outputPath, html, { flag: 'wx', mode: 0o600 });
}

if (process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === process.argv[1].toLowerCase()) {
  const [, , profilePath, outputPath] = process.argv;
  if (!profilePath || !outputPath) throw new Error('Supply the protected profile and verifier output paths.');
  await buildRecoveryPreflight(profilePath, outputPath);
  console.log('Offline verifier built for the selected opaque snapshot.');
}
