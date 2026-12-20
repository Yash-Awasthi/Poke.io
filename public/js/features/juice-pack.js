import { ID, ensureDom, applyDataset } from './parts/juice-pack/options.js';
import { onSnapshot, panel } from './parts/juice-pack/hooks.js';

export { onSnapshot, panel };

if (typeof document !== 'undefined') {
  try {
    ensureDom();
    applyDataset();
  } catch {}
}

export default { id: ID, on: true, onSnapshot, panel };
