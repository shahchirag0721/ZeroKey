#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

const DISALLOWED_SPEC_PREFIXES = ['file:', 'git:', 'git+', 'http:', 'https:', 'link:', 'workspace:'];
const ALLOWED_REGISTRY_ORIGIN = 'https://registry.npmjs.org';
const SHA512_INTEGRITY = /^sha512-[A-Za-z0-9+/]{86}==$/;
const DEPENDENCY_SECTIONS = ['dependencies', 'optionalDependencies', 'devDependencies', 'peerDependencies'];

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
  return JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
}

function getDeclaredDependencies(packageJson) {
  return {
    ...(packageJson.dependencies || {}),
    ...(packageJson.optionalDependencies || {}),
    ...(packageJson.devDependencies || {}),
    ...(packageJson.peerDependencies || {}),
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

function isAllowedRegistryUrl(resolved) {
  try {
    const url = new URL(resolved);
    return url.origin === ALLOWED_REGISTRY_ORIGIN && !url.username && !url.password && url.pathname !== '/';
  } catch {
    return false;
  }
}

function validateRootDependencies(packageJson, lockfile, errors) {
  const root = lockfile.packages?.[''];
  if (!root || typeof root !== 'object') {
    errors.push('package-lock.json is missing its root package entry.');
    return;
  }

  for (const section of DEPENDENCY_SECTIONS) {
    const declared = packageJson[section] || {};
    const locked = root[section] || {};
    for (const name of new Set([...Object.keys(declared), ...Object.keys(locked)])) {
      if (declared[name] !== locked[name]) {
        errors.push(`Root package ${section} entry "${name}" differs between package.json and package-lock.json.`);
      }
    }
  }
}

function validateLockfilePackages(lockfile, errors) {
  if (!lockfile?.packages || typeof lockfile.packages !== 'object' || Array.isArray(lockfile.packages)) {
    errors.push('package-lock.json is missing the "packages" map.');
    return;
  }

  for (const [pkgPath, metadata] of Object.entries(lockfile.packages)) {
    if (!pkgPath) {
      continue;
    }
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
      errors.push(`Package "${pkgPath}" has invalid lockfile metadata.`);
      continue;
    }

    if (metadata.link === true) {
      continue;
    }

    const resolved = metadata.resolved;
    if (typeof resolved !== 'string' || !resolved) {
      errors.push(`Package "${pkgPath}" is missing its resolved registry URL.`);
    } else if (!isAllowedRegistryUrl(resolved)) {
      errors.push(`Package "${pkgPath}" resolved from a disallowed registry URL.`);
    }

    if (typeof metadata.integrity !== 'string' || !SHA512_INTEGRITY.test(metadata.integrity)) {
      errors.push(`Package "${pkgPath}" must have a SHA-512 integrity hash.`);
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
  validateRootDependencies(packageJson, lockfile, errors);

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
