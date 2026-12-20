import { ID, UI, hasOwn, emptyEntry, sanitizeEntry, hasPayload, entryChanged, mergeEntry, getPrevApplied, setPrevApplied, setLastState, setLastCur } from './model.js';
import { readFrag, countOf, nameFor, keyFor, reloadStore, curFor, writeEntry, saveOngoing } from './store.js';

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  setLastState(state);
  try {
    const frag = readFrag(state, f);
    const seed = frag && Number.isInteger(frag.sd) ? frag.sd >>> 0 : 0;
    const id = state.id;
    const snap = state.snap;
    const me = state.me;
    const now = typeof state.now === 'number' && Number.isFinite(state.now) ? state.now : 0;
    const name = nameFor(snap, id);

    let applied = false;
    const counts = [0, 0, 0];
    if (frag && Array.isArray(frag.r) && id != null) {
      for (const row of frag.r) {
        if (Array.isArray(row) && row[0] === id) {
          applied = row[1] === 1;
          counts[0] = countOf(row[2]);
          counts[1] = countOf(row[3]);
          counts[2] = countOf(row[4]);
          break;
        }
      }
    }
    UI.seed = seed;
    UI.name = name;
    UI.myId = id == null ? null : id;
    UI.applied = applied;
    UI.counts = counts;
    if (UI.applied && !getPrevApplied()) UI.restoredFlashAt = now;
    setPrevApplied(UI.applied);

    if (id == null || !me || !snap || me.spec) {
      UI.key = '';
      UI.sentFor = null;
      UI.sentKey = '';
      return;
    }

    const key = keyFor(seed, name);
    if (UI.key !== key) {
      UI.key = key;
      UI.lastSig = '';
      reloadStore(key);
    }

    const cur = curFor(state);
    setLastCur(cur);

    const savedRaw = hasOwn(UI.entries, key) ? UI.entries[key] : null;
    const saved = savedRaw ? sanitizeEntry(savedRaw) : emptyEntry();

    if (id !== UI.sentFor) {
      UI.sentFor = id;
      UI.sentKey = key;
      const canSend = typeof state.send === 'function' && me.mode !== 'br' && !me.dead;
      if (savedRaw && hasPayload(saved) && entryChanged(saved, cur) && canSend) {
        try {
          state.send({
            f: ID,
            op: 'restore',
            disc: saved.d.slice(),
            relics: saved.r.slice(),
            myst: saved.m.slice(),
          });
        } catch {}
      } else {
        writeEntry(key, mergeEntry(saved, cur));
      }
    }

    saveOngoing(key, cur);
  } catch {}
}
