import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { readFile } from 'node:fs/promises';

const rssBytes = text => {
    const match = /^VmRSS:[\t ]+(\d+) kB$/m.exec(text);
    return match ? Number(match[1]) * 1024 : null;
};

export async function readLinuxBrowserMemory(processInfo, { byType = false } = {}) {
    const processes = new Map(processInfo.filter(({ id }) => Number.isSafeInteger(id) && id > 0).map(({ id, type }) => [id, type]));
    const samples = await Promise.all([...processes].map(async ([id, type]) => {
        try { return { type, bytes: rssBytes(await readFile(`/proc/${id}/status`, 'utf8')) }; }
        catch (error) {
            if (!['ENOENT', 'ESRCH', 'EACCES', 'EPERM'].includes(error.code)) throw error;
            return { type, bytes: null };
        }
    }));
    const present = samples.filter(({ bytes }) => bytes !== null);
    if (!present.some(({ type, bytes }) => type === 'browser' && bytes > 0)) return null;
    const result = { processCount: present.length, discoveredProcessCount: processes.size,
        browserWorkingSetBytes: present.reduce((sum, { bytes }) => sum + bytes, 0),
        browserMemoryMetric: 'sum-linux-process-rss' };
    if (byType) {
        const aggregate = new Map();
        for (const { type, bytes } of present) {
            const group = aggregate.get(type) ?? { count: 0, workingSetBytes: 0 };
            group.count++;
            group.workingSetBytes += bytes;
            aggregate.set(type, group);
        }
        result.byType = Object.fromEntries(aggregate);
    }
    return result;
}

export function createBrowserMemoryReader({ byType = false } = {}) {
    if (process.platform === 'linux') return { read: processInfo => readLinuxBrowserMemory(processInfo, { byType }), close() {} };
    if (process.platform !== 'win32') return { read: async () => null, close: () => {} };
    const output = byType
        ? "$details = @($p | ForEach-Object { @($_.Id, $_.WorkingSet64, $_.PrivateMemorySize64) -join ',' }); [Console]::WriteLine(($totals -join ',') + ';' + ($details -join ';'));"
        : "[Console]::WriteLine(($totals -join ','));";
    const command = `while ($line = [Console]::ReadLine()) {
        $ids = $line.Split(',') | ForEach-Object { [int]$_ };
        $p = @(Get-Process -Id $ids -ErrorAction SilentlyContinue);
        $node = Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue;
        $totals = @($p.Count, ($p | Measure-Object WorkingSet64 -Sum).Sum,
            ($p | Measure-Object PrivateMemorySize64 -Sum).Sum, $node.PrivateMemorySize64);
        ${output}
    }`;
    const probe = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command],
        { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const lines = createInterface({ input: probe.stdout });
    let failed = false;
    probe.on('error', () => { failed = true; });
    probe.stdin.on('error', () => { failed = true; });
    probe.on('close', () => { failed = true; });
    return {
        async read(processInfo) {
            if (failed) throw new Error('Browser memory sampler unavailable');
            const ids = processInfo.map(({ id }) => id).filter(id => Number.isSafeInteger(id) && id > 0);
            if (!ids.length) return null;
            const nextLine = once(lines, 'line', { signal: AbortSignal.timeout(15_000) });
            probe.stdin.write(ids.join(',') + '\n');
            try {
                const [line] = await nextLine;
                const [totals, ...entries] = line.trim().split(';');
                const amounts = totals.split(',').map(Number);
                if (amounts.length !== 4 || amounts.some(number => !Number.isSafeInteger(number) || number <= 0)) return null;
                const [processCount, browserWorkingSetBytes, browserPrivateCommitBytes, nodePrivateCommitBytes] = amounts;
                const result = { processCount, browserWorkingSetBytes, browserPrivateCommitBytes, nodePrivateCommitBytes,
                    browserMemoryMetric: 'windows-working-set-and-private-commit' };
                if (byType) {
                    const types = new Map(processInfo.map(({ id, type }) => [id, type]));
                    const aggregate = new Map();
                    for (const entry of entries) {
                        const [id, workingSet, privateCommit] = entry.split(',').map(Number);
                        if (!types.has(id) || !Number.isSafeInteger(workingSet) || !Number.isSafeInteger(privateCommit)) continue;
                        const type = types.get(id);
                        const group = aggregate.get(type) ?? { count: 0, workingSetBytes: 0, privateCommitBytes: 0 };
                        group.count++;
                        group.workingSetBytes += workingSet;
                        group.privateCommitBytes += privateCommit;
                        aggregate.set(type, group);
                    }
                    if ([...aggregate.values()].reduce((sum, { count }) => sum + count, 0) !== processCount) return null;
                    result.byType = Object.fromEntries(aggregate);
                }
                return result;
            } catch (error) {
                failed = true;
                throw error;
            }
        },
        close() { probe.stdin.end(); lines.close(); probe.kill(); },
    };
}
