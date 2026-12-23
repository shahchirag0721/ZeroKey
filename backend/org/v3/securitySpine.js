class OrgSecuritySpineError extends Error {
    constructor(message, options = {}) {
        super(message || 'Organization security spine validation failed.');
        this.name = 'OrgSecuritySpineError';
        this.code = String(options.code || 'ORG_SECURITY_SPINE_FAILED').trim() || 'ORG_SECURITY_SPINE_FAILED';
        this.status = Number(options.status || 400);
    }
}

function assertSpine(condition, message, options = {}) {
    if (condition) return;
    throw new OrgSecuritySpineError(message, options);
}

async function runOrgSecuritySpine({ context = {}, steps = [] } = {}) {
    const safeContext = { ...context };
    for (const step of steps) {
        if (typeof step !== 'function') continue;
        // Each check receives the context updated by the previous step.
        await step(safeContext, { assert: assertSpine });
    }
    return safeContext;
}

module.exports = {
    OrgSecuritySpineError,
    assertSpine,
    runOrgSecuritySpine,
};
