import { parentPort } from 'node:worker_threads';
import { createRustReadbackWorkerHandler } from '../../src/workers/vaultReadbackWorker.ts';

const handle = createRustReadbackWorkerHandler();
parentPort.on('message', message => { void handle(message); });
