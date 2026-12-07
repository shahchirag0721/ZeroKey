const { spawnSync } = require('node:child_process');
const { mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');

function createPrivateDirectory(location) {
    const destination = path.resolve(location);
    mkdirSync(destination, { mode: 0o700 });
    if (process.platform === 'win32') {
        const identity = spawnSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true });
        const sid = identity.status === 0 ? identity.stdout.match(/"(S-1-[\d-]+)"/)?.[1] : null;
        if (!sid) throw new Error('Could not verify current Windows identity.');
        const acl = spawnSync('icacls.exe', [
            destination, '/inheritance:r', '/grant:r', '*' + sid + ':(OI)(CI)F', '*S-1-5-18:(OI)(CI)F',
        ], { stdio: 'ignore', windowsHide: true });
        if (acl.status !== 0) throw new Error('Could not set private Windows directory permissions.');
    }
    return destination;
}

function writeExclusiveSecretFile(directory, filename, contents) {
    writeFileSync(path.join(directory, filename), contents, { flag: 'wx', mode: 0o600 });
}

module.exports = { createPrivateDirectory, writeExclusiveSecretFile };
