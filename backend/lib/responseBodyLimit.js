async function readLimitedResponseText(response, maxBytes) {
    if (!response.body) return '';
    const reader = response.body.getReader();
    const chunks = [];
    let length = 0;
    try {
        const contentLength = response.headers.get('content-length');
        if (contentLength && Number(contentLength) > maxBytes) throw new Error('Upstream response exceeds the size limit.');
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            length += value.byteLength;
            if (length > maxBytes) throw new Error('Upstream response exceeds the size limit.');
            chunks.push(value);
        }
        return Buffer.concat(chunks, length).toString('utf8');
    } catch (error) {
        await reader.cancel().catch(() => {});
        throw error;
    } finally {
        reader.releaseLock();
    }
}

async function discardResponseBody(response) {
    await response.body?.cancel().catch(() => {});
}

module.exports = { readLimitedResponseText, discardResponseBody };
