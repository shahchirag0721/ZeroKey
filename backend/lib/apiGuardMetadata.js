const metadata = new WeakMap();

function describeApiGuard(handler, kind, action = '') {
    metadata.set(handler, { kind, action });
    return handler;
}

function getApiGuard(handler) {
    return metadata.get(handler);
}

module.exports = { describeApiGuard, getApiGuard };
