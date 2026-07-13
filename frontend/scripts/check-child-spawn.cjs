const { exec } = require('node:child_process');

try {
  exec('echo zerokey_spawn_check', (error, stdout, stderr) => {
    if (error) {
      console.error('[spawn-check] FAIL');
      console.error(`[spawn-check] code=${error.code || 'unknown'} message=${error.message}`);
      if (stderr) console.error(`[spawn-check] stderr=${stderr.trim()}`);
      process.exit(1);
    }

    const output = String(stdout || '').trim();
    console.log('[spawn-check] OK');
    console.log(`[spawn-check] output=${output}`);
    process.exit(0);
  });
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown';
  console.error('[spawn-check] FAIL');
  console.error(`[spawn-check] code=${code} message=${message}`);
  process.exit(1);
}
