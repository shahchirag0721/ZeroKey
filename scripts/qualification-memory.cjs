const { freemem, totalmem } = require('node:os');

function availableMemoryBytes() {
    if (process.platform !== 'linux') return freemem();
    // Node's libuv accounts for memory already used within the Linux cgroup.
    // The host may have less free RAM than the cgroup currently permits.
    return Math.min(freemem(), process.availableMemory());
}

function totalMemoryBytes() {
    if (process.platform !== 'linux') return totalmem();
    const limit = process.constrainedMemory();
    return limit ? Math.min(totalmem(), limit) : totalmem();
}

module.exports = { availableMemoryBytes, totalMemoryBytes };
