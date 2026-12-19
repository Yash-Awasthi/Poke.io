// Shared feature-file filter used by gen-features, smoke-features and api-map.
import fs from 'node:fs';

export const FEATURE_DIRS = ['shared/features', 'public/js/features'];

const RESERVED = new Set(['registry.js', 'index.js']);

export function isHelperName(name) {
  if (typeof name !== 'string') return false;
  if (name.startsWith('_') && name.endsWith('.js')) return true;
  return name === 'part.js' || name.endsWith('.part.js');
}

export function isFeatureName(name) {
  if (typeof name !== 'string' || !name.endsWith('.js')) return false;
  if (name.includes('/') || name.includes('\\')) return false;
  if (RESERVED.has(name)) return false;
  if (isHelperName(name)) return false;
  return true;
}

export function listFeatureFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isFile() && isFeatureName(e.name))
    .map(e => e.name)
    .sort();
}

export function isPartPath(rel) {
  const norm = String(rel).replace(/\\/g, '/');
  return norm.includes('/features/parts/');
}
