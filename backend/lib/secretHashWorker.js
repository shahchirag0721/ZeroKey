const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const { channel } = require('node:diagnostics_channel');
const timing = channel('zerokey.secret-hash.timing');

const MAX_ACTIVE_WORKERS = 2;
const MAX_QUEUED_JOBS = 16;
const RESERVED_INTERACTIVE_QUEUE_SLOTS = 4;
const MAX_ACTIVE_RECOVERY_WORKERS = MAX_ACTIVE_WORKERS - 1;
let activeWorkers = 0;
let activeRecoveryWorkers = 0;
let lastStartedClass;
const queue = [];

function nextJobIndex() {
    const canStart = job => job.workload !== 'recovery' || activeRecoveryWorkers < MAX_ACTIVE_RECOVERY_WORKERS;
    const otherClass = queue.findIndex(job => job.workload !== lastStartedClass && canStart(job));
    return otherClass < 0 ? queue.findIndex(canStart) : otherClass;
}

function startNextJob() {
    while (activeWorkers < MAX_ACTIVE_WORKERS && queue.length > 0) {
        const index = nextJobIndex();
        if (index === -1) return;
        const [{ operation, args, resolve, reject, enqueuedAt, workload }] = queue.splice(index, 1);
        const startedAt = performance.now();
        let worker;
        try {
            worker = new Worker(__filename, { workerData: { operation, args } });
        } catch (error) {
            reject(error);
            continue;
        }

        activeWorkers += 1;
        if (workload === 'recovery') activeRecoveryWorkers += 1;
        lastStartedClass = workload;
        worker.once('message', ({ result, error, computeMs }) => {
            if (timing.hasSubscribers) {
                timing.publish({
                    operation, queueMs: startedAt - enqueuedAt, computeMs,
                    executionMs: performance.now() - startedAt,
                    activeWorkers, activeRecoveryWorkers, queuedJobs: queue.length, workload, succeeded: !error,
                });
            }
            if (error) reject(new Error(error));
            else resolve(result);
        });
        worker.once('error', reject);
        worker.once('exit', () => {
            reject(new Error('Secret hashing worker exited before returning a result.'));
            activeWorkers -= 1;
            if (workload === 'recovery') activeRecoveryWorkers -= 1;
            startNextJob();
        });
    }
}

function run(operation, args, workload = 'interactive') {
    const recoveryQueueFull = workload === 'recovery' && queue.filter(job => job.workload === 'recovery').length
        >= MAX_QUEUED_JOBS - RESERVED_INTERACTIVE_QUEUE_SLOTS;
    if (queue.length >= MAX_QUEUED_JOBS || recoveryQueueFull) {
        const error = new Error('Secret hashing capacity is temporarily unavailable.');
        error.code = 'SECRET_HASH_BUSY';
        return Promise.reject(error);
    }

    return new Promise((resolve, reject) => {
        queue.push({ operation, args, resolve, reject, enqueuedAt: performance.now(), workload });
        startNextJob();
    });
}

function respondToSecretHashBusy(res, error) {
    if (error?.code !== 'SECRET_HASH_BUSY') return false;
    res.set('Retry-After', '1').status(503).json({
        code: 'SECRET_HASH_BUSY',
        error: 'Authentication is temporarily busy. Please try again.',
    });
    return true;
}

if (!isMainThread && require.main === module) {
    const operations = {
        ...require('./secretHash'),
        ...require('./twoFactor'),
    };
    const startedAt = performance.now();
    Promise.resolve()
        .then(() => operations[workerData.operation](...workerData.args))
        .then((result) => parentPort.postMessage({ result, computeMs: performance.now() - startedAt }))
        .catch(() => parentPort.postMessage({
            error: 'Secret hashing operation failed.', computeMs: performance.now() - startedAt,
        }));
}

module.exports = {
    respondToSecretHashBusy,
    hashAuthVerifier: (...args) => run('hashAuthVerifier', args),
    verifyAuthVerifier: (...args) => run('verifyAuthVerifier', args),
    hashRecoveryVerifier: (...args) => run('hashRecoveryVerifier', args),
    recoveryHashing: {
        hashAuthVerifier: (...args) => run('hashAuthVerifier', args, 'recovery'),
        hashRecoveryVerifier: (...args) => run('hashRecoveryVerifier', args, 'recovery'),
        verifyRecoveryVerifier: (...args) => run('verifyRecoveryVerifier', args, 'recovery'),
    },
    hashHumanCode: (...args) => run('hashHumanCode', args),
    verifyHumanCode: (...args) => run('verifyHumanCode', args),
    hashRecoveryCodes: (...args) => run('hashRecoveryCodes', args),
    consumeRecoveryCode: (...args) => run('consumeRecoveryCode', args),
};
