#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

const DISALLOWED_SPEC_PREFIXES = ['file:', 'git:', 'git+', 'http:', 'https:', 'link:', 'workspace:'];
const ALLOWED_RESOLVED_PREFIXES = ['https://registry.npmjs.org/'];

function resolveProjectDir(argv) {
  const projectFlagIndex = argv.findIndex((value) => value === '--project');
  if (projectFlagIndex !== -1) {
    const target = argv[projectFlagIndex + 1];
    if (typeof target === 'string' && target.trim()) {
      return path.resolve(process.cwd(), target);
    }
  }
  return process.cwd();
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function getDeclaredDependencies(packageJson) {
  return {
    ...(packageJson.dependencies || {}),
    ...(packageJson.optionalDependencies || {}),
    ...(packageJson.devDependencies || {}),
  };
}

function validateDependencySpecs(packageJson, errors) {
  const declared = getDeclaredDependencies(packageJson);
  for (const [name, spec] of Object.entries(declared)) {
    if (typeof spec !== 'string') {
      errors.push(`Dependency "${name}" has a non-string spec.`);
      continue;
    }
    const normalized = spec.trim().toLowerCase();
    if (DISALLOWED_SPEC_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
      errors.push(`Dependency "${name}" uses disallowed spec "${spec}".`);
    }
  }
}

function hasAllowedResolvedPrefix(resolved) {
  return ALLOWED_RESOLVED_PREFIXES.some((prefix) => resolved.startsWith(prefix));
}

function validateLockfilePackages(lockfile, errors) {
  if (!lockfile || typeof lockfile !== 'object' || typeof lockfile.packages !== 'object') {
    errors.push('package-lock.json is missing the "packages" map.');
    return;
  }

  for (const [pkgPath, metadata] of Object.entries(lockfile.packages)) {
    if (!pkgPath || !metadata || typeof metadata !== 'object') {
      continue;
    }

    if (metadata.link === true) {
      continue;
    }

    const resolved = metadata.resolved;
    if (typeof resolved !== 'string' || !resolved) {
      continue;
    }

    if (!hasAllowedResolvedPrefix(resolved)) {
      errors.push(`Package "${pkgPath}" resolved from non-registry source: ${resolved}`);
    }

    if (typeof metadata.integrity !== 'string' || !metadata.integrity.trim()) {
      errors.push(`Package "${pkgPath}" is missing integrity hash.`);
    }
  }
}

function main() {
  const projectDir = resolveProjectDir(process.argv.slice(2));
  const packageJsonPath = path.join(projectDir, 'package.json');
  const lockfilePath = path.join(projectDir, 'package-lock.json');
  const errors = [];

  if (!fs.existsSync(packageJsonPath)) {
    console.error(`[lockfile-policy] Missing package.json at ${packageJsonPath}`);
    process.exit(1);
  }

  if (!fs.existsSync(lockfilePath)) {
    console.error(`[lockfile-policy] Missing package-lock.json at ${lockfilePath}`);
    process.exit(1);
  }

  const packageJson = readJson(packageJsonPath);
  const lockfile = readJson(lockfilePath);

  const lockfileVersion = Number(lockfile.lockfileVersion || 0);
  if (!Number.isFinite(lockfileVersion) || lockfileVersion < 3) {
    errors.push(`lockfileVersion must be >= 3 (found ${lockfile.lockfileVersion ?? 'missing'}).`);
  }

  validateDependencySpecs(packageJson, errors);
  validateLockfilePackages(lockfile, errors);

  if (errors.length > 0) {
    console.error(`[lockfile-policy] ${errors.length} issue(s) found in ${projectDir}`);
    for (const error of errors) {
      console.error(` - ${error}`);
    }
    process.exit(1);
  }

  console.log(`[lockfile-policy] PASS for ${projectDir}`);
  console.log('[lockfile-policy] lockfileVersion>=3, registry-only sources, integrity hashes present, and dependency specs are policy-compliant.');
}

main();
