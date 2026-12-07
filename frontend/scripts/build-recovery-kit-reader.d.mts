import type { build } from 'esbuild';

export function buildRecoveryKitReader(bundle?: typeof build): Promise<string>;
