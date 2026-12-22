# M02 aligned dependency and regression evidence

23 December 2026 IST · Windows x64 · base `09027d9845395be7c34f7ddf1a525f87d71c4fb3` · **ACTIVE / HOLD**. This is a separate local candidate. M01 remains verified and closed. No production deployment, hosted test or M03 work. The [previous candidate](LOCAL_QUALIFICATION.md#dependency-dispositions) and exact cloud qualification manifests and locks are preserved.

## Decision

The [new lock delta](aligned-lock-delta.json) covers Prisma, adapters, frontend build tooling and the semver dependency used by node-abi. It changes runtime inputs and must receive its own release inventory and acceptance. No release authority changed. The [machine-readable evidence](ALIGNED_RESULTS.json) binds this review to the original ledger, response and lock digests and four CycloneDX 1.5 SBOMs. The local build and runtime graphs are distinct. The frontend runtime graph is a dependency inventory, not an observed deployment.

### Advisory reconciliation

- The [original 78 IDs](DEPENDENCY_REVIEW.csv) accounted for 80 application matches. The first isolated candidate left 57 IDs. Checking all installed paths represented in the aligned locks against the original ranges with semver 7.8.6 found 47 IDs with no remaining package, 30 outside range and **one original match** for Effect.
- A separate [npm bulk advisory lookup](https://docs.npmjs.com/cli/v10/commands/npm-audit/#bulk-advisory-endpoint) used only public npm registry names and versions, without project metadata or a fallback upload. The intermediate pairing of Prisma 7.10.1 with the first frontend candidate returned six IDs across 745 names. The aligned union of 740 names returned two high-severity matches on 22 December at 20:28:45 UTC. This snapshot does not cover future publications or establish exploitability.
- The [critical Vite advisory](https://github.com/advisories/GHSA-p4f5-76q4-ffq7) applies to the retained 7.3.7 development server. Do not expose it to a network. The aligned Vite 7.3.8 passed a synthetic in-memory build with no listener. No claim is made that the historical build or active checkout was updated. [Semver](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) was aligned to 6.3.2 and 7.8.6 as appropriate to its parents.
- The remaining [Effect advisory](https://github.com/advisories/GHSA-7589-6fvf-x4pw) covers 3.20.0 pinned by @prisma/config 7.10.1. The [new mysql2 advisory](https://github.com/advisories/GHSA-f763-mv98-7rv9) covers 3.24.4 pinned by Prisma CLI 7.10.1. Both build-tool findings remain open. Require a compatible stable parent graph outside both ranges, fresh advisory and inventory review, regeneration and affected regression checks. No forced transitive override or prerelease was used.
- TypeScript ESLint 8.77.0 admits minimatch 11.0.21. The backend candidate uses the built-in Node watcher instead of nodemon. The old minimatch paths disappear. An isolated two-line synthetic program started and reloaded after an edit. TypeScript parsing and linting, nested glob matching and semver checks passed. The initial virtual Vite input needed absolute path handling. The corrected build passed. No full website build, dev server or browser run was performed.

### Installation and runtime separation

Node 22.18.0 and npm 10.9.3 installed packages serially with lifecycle scripts off and strict peer checks enabled. The first two Prisma Studio resolutions failed over the optional React DOM types peer. The accepted candidate pins @types/react 19.3.4 and @types/react-dom 19.3.0 with React and React DOM 19.2.3. Its Prisma CLI, client, SQLite and PostgreSQL adapters are all 7.10.1. No Hono or @hono/node-server package remains.

| Graph | Lock/SBOM components | Windows installed | Fresh matched IDs |
| --- | ---: | ---: | ---: |
| Backend including tools | 263 | 263 | 2 |
| Frontend including tools | 583 | 534 | 0 |
| Backend separate runtime | 132 | 132 | 0 |
| Frontend separate runtime | 200 | 200 | 0 |

**Installation defect in the candidate.** An ordinary `npm ci --omit=dev` on the aligned backend installed 262 packages. The optional peer from @prisma/client pulled in the CLI and its tree, including both flagged packages. There were 130 entries classified `devOptional`. The frontend also installed two development type packages through optional peers, for 202 total. These are observed fresh installs. Earlier counts apply only to their earlier locks.

The [runtime preparation helper](../../../scripts/m02-runtime-snapshot.mjs) writes a separate manifest and lock without development or development-optional entries. It preserves nondevelopment optional dependencies. It checks exact install versions, integrity metadata, physical absence of excluded paths and presence of required entries. Both projected installs passed those checks and `npm ls --all`. All four locks passed repository policy. The helper is local only. Preserve the release hold until the reviewed packaging path uses proven isolation. A package inventory does not prove what is bundled or deployed.

## Database compatibility

The fresh runtime snapshot loaded both generated 7.10.1 clients. The application adapters were tested with the original 7.4.2 generated clients on the same new synthetic database for each engine. The SQLite native binding was reused from the exact local better-sqlite3 12.6.2 package with matching integrity and Node ABI. Its SHA-256 was `f83faac0db0c2737b259073402d83e05eafdde7ff046582ecee280a66056586e`.

Generation-only Prisma configuration initially returned an empty diff or no file despite exit 0. The [comparison fixture](../../../scripts/verify-m02-prisma.cjs) requires explicit local datasource configuration, nonempty output and equal normalized SQL digests before applying schema to a disposable fixture. The comparisons use the unchanged 46-model schema from empty, ignoring CRLF and surrounding whitespace.

| Engine | SHA-256 from both versions | Actual execution |
| --- | --- | --- |
| SQLite | `c2c15580e75623d77245d967fb9ae333fc4fe2be72adbad3f307f9b4584574b3` | Attested temporary file, old client write, exact new client read, forced two-table rollback, successful new update and old client readback |
| PostgreSQL 16.12 | `e33e5832ab5472ce583437d8455e7bab1076e2f046298ef735ca3d97614272d4` | Fresh loopback-only cluster with SCRAM and no filesystem sockets. Same assertions. Stopped and cleaned up after execution. |

No existing database was used. There is no application schema migration in this candidate. This checks schema generation and transaction compatibility. It does not qualify migration of a populated owner database, deployment or restore.

## New regression scope

- [Organization groups](../../../backend/tests/api-m02-roles.js) ran once on the current checkout using `node backend/scripts/run-disposable-sqlite.js api-m02-roles`. All 15 loopback HTTP checks and six expected mutation records passed. Manager create, update, assignment, removal and delete were checked against readback and stored state. Member denials, foreign group and member references, duplicate removal, cascade deletion and untouched second-tenant state were verified. This adds depth to existing route observations. It does not increase the 270-route denominator.
- [Historical backup edges](../../../frontend/scripts/verify-m02-historical-edge.mjs) ran with Node 24.23.0. The current V1 writer produced synthetic authenticated records. The reader accepted line-wrapped and unpadded Base64, preserved escaped surrogates, combining marks, optional fields and a false favorite flag. It rejected changed passphrase normalization or trailing whitespace, mixed valid and invalid items, incorrect counts and unknown inner versions. No owner archive was used.
- No new application defect was reproduced in these cases. No security controls or production infrastructure were modified. Earlier failed install attempts are recorded above. Exact browser release tracks, independent archive and build-tool reviews, native Linux sanitizers, devices, provenance, operational acceptance and owner verification remain open.

## Reproduce only when inputs change

Use a new local directory, the established Node 22.18.0 SQLite binding and existing 7.4.2 generated clients in the checkout. Keep test workloads serial. Stop at the first nonzero exit. Use the local npm cache if populated. The Prisma CLI needs the matching official checksum-verified schema engine. Never reuse a populated installation directory.

```powershell
$ErrorActionPreference = 'Stop'
$env:NODE_OPTIONS = '--max-old-space-size=224'
$env:CHECKPOINT_DISABLE = '1'
$env:PRISMA_GENERATE_SKIP_AUTOINSTALL = 'true'
$env:npm_config_cache = (Resolve-Path 'runtime/npm-cache').Path
$lines = node scripts/prepare-m02-dev-candidate.mjs --aligned
if ($LASTEXITCODE) { throw 'materialization' }
$work = $lines[-1]
foreach ($app in @('backend','frontend')) {
    Push-Location "$work/$app"
    try {
        npm.cmd ci --include=dev --strict-peer-deps --legacy-peer-deps=false --ignore-scripts --no-audit --no-fund --prefer-offline --maxsockets=3
        if ($LASTEXITCODE) { throw 'tool install' }
    } finally { Pop-Location }
    node scripts/m02-runtime-snapshot.mjs $work $app prepare
    if ($LASTEXITCODE) { throw 'projection' }
    Push-Location "$work/runtime-$app"
    try {
        npm.cmd ci --omit=dev --offline --strict-peer-deps --legacy-peer-deps=false --ignore-scripts --no-audit --no-fund
        if ($LASTEXITCODE) { throw 'runtime install' }
        npm.cmd ls --all --offline --ignore-scripts --legacy-peer-deps=false --json > "$work/runtime-$app-ls.json"
        if ($LASTEXITCODE) { throw 'dependency graph' }
    } finally { Pop-Location }
    node scripts/m02-runtime-snapshot.mjs $work $app verify
    if ($LASTEXITCODE) { throw 'runtime verification' }
}
foreach ($name in @('backend','frontend','runtime-backend','runtime-frontend')) {
    node scripts/verify-lockfile-policy.cjs --project "$work/$name"
    if ($LASTEXITCODE) { throw 'policy' }
    Push-Location "$work/$name"
    try {
        npm.cmd sbom --package-lock-only --offline --ignore-scripts --include=dev --legacy-peer-deps=false --sbom-format cyclonedx > "$work/$name.cdx.json"
        if ($LASTEXITCODE) { throw 'SBOM' }
    } finally { Pop-Location }
}
node scripts/verify-m02-aligned-tools.mjs $work build
if ($LASTEXITCODE) { throw 'build' }
node scripts/verify-m02-aligned-tools.mjs $work lint
if ($LASTEXITCODE) { throw 'lint' }
node scripts/prepare-m02-prisma.mjs $work inputs
if ($LASTEXITCODE) { throw 'staging' }
Push-Location "$work/backend"
try {
    node node_modules/prisma/build/index.js generate --config prisma.generate.config.ts
    if ($LASTEXITCODE) { throw 'generate SQLite' }
    node scripts/generate-postgresql-client.js
    if ($LASTEXITCODE) { throw 'generate PostgreSQL' }
} finally { Pop-Location }
node scripts/prepare-m02-prisma.mjs $work clients
if ($LASTEXITCODE) { throw 'client staging' }
node scripts/verify-m02-prisma.cjs $work sqlite
if ($LASTEXITCODE) { throw 'SQLite' }
$env:ZEROKEY_TEST_PG_BIN = 'C:/Program Files/PostgreSQL/16/bin'
node scripts/verify-m02-prisma.cjs $work postgresql
if ($LASTEXITCODE) { throw 'PostgreSQL' }
```

The source lookup used the npm public advisory endpoint with deduplicated public registry package names and versions only. Reassess those ranges against the exact new lock inputs before a release decision. SBOM hashes identify the saved files. Timestamps and serial numbers may differ on regeneration.
