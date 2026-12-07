import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function verifiedReleaseDirectory(root, stage, expected) {
    if (!stage || !expected) throw new Error('Provide the release directory and its independently recorded inventory SHA-256.');
    if (!/^[a-f0-9]{64}$/.test(expected)) throw new Error('The inventory SHA-256 must be 64 lowercase hexadecimal digits.');
    if (/[\r\n]/.test(stage)) throw new Error('The release directory must be a single path on one line.');
    const runtime = path.join(realpathSync(root), 'runtime');
    if (!lstatSync(runtime, { throwIfNoEntry: false })?.isDirectory()) {
        throw new Error('The checkout must have a real runtime directory. Stage the release first.');
    }
    let directory;
    try { directory = realpathSync(path.resolve(root, stage)); }
    catch { throw new Error('The release directory does not exist. Use the stage path printed by the package build.'); }
    const relative = path.relative(runtime, directory);
    if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
        throw new Error('The resolved stage must be a descendant of this checkout’s runtime directory.');
    }
    if (/[\r\n]/.test(directory) || !lstatSync(directory).isDirectory()) throw new Error('The resolved stage must be a directory on one line.');
    const inventory = path.join(directory, 'crypto-release-inventory.json');
    if (!lstatSync(inventory, { throwIfNoEntry: false })?.isFile()) {
        throw new Error('The stage must contain a regular crypto-release-inventory.json file.');
    }
    const actual = createHash('sha256').update(readFileSync(inventory)).digest('hex');
    if (actual !== expected) throw new Error('The stage inventory SHA-256 does not match the independently recorded digest.');
    return directory;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    try {
        const root = fileURLToPath(new URL('../..', import.meta.url));
        console.log(verifiedReleaseDirectory(root, ...process.argv.slice(2)));
    } catch (error) {
        console.error(error.code ? 'The release stage or inventory could not be read.' : error.message);
        process.exitCode = 2;
    }
}
