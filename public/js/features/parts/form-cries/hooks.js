import { evolutionStage } from '../../../sound.js';
import { UI, getData, getAudio, findRow, readTemp, getLastId, setLastId } from './state.js';

function playFormCry(kind, sp, form, state) {
  const now = state && typeof state.now === 'number' && Number.isFinite(state.now) ? state.now : 0;
  const data = getData();
  const audio = getAudio();
  UI.data = data;
  UI.audio = audio;
  if (!data || !audio) {
    UI.last = { kind, sp, form, stage: 0, cryId: 0, ok: false, at: now };
    return false;
  }
  const speciesTable = data.species && typeof data.species === 'object' ? data.species : null;
  const species = speciesTable && sp ? speciesTable[sp] : null;
  const base = species && typeof species === 'object' ? species.base : null;
  const pokemon = data.pokemon && typeof data.pokemon === 'object' ? data.pokemon : null;
  const mon = base != null && pokemon ? pokemon[base] : null;
  const rawId = mon && typeof mon === 'object' ? mon.id : null;
  const cryId = typeof rawId === 'number' && Number.isFinite(rawId) && Number.isInteger(rawId) && rawId > 0 ? rawId : 0;
  if (!cryId) {
    UI.last = { kind, sp, form, stage: 0, cryId: 0, ok: false, at: now };
    return false;
  }
  let stage = 0;
  try {
    stage = evolutionStage(sp, speciesTable, 2);
  } catch {
    stage = 0;
  }
  if (typeof stage !== 'number' || !Number.isFinite(stage) || stage < 0) stage = 0;
  try {
    audio.cry(cryId, stage);
  } catch {
    // A muted or absent audio context must not break snapshot handling.
  }
  UI.last = { kind, sp, form, stage, cryId, ok: true, at: now };
  UI.flashAt = now;
  UI.seen++;
  return true;
}

function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  const id = state.id;
  if (id == null || !state.me || !state.snap) {
    UI.prevKind = null;
    UI.prevSp = '';
    UI.prevForm = '';
    return;
  }
  if (getLastId() !== id) {
    setLastId(id);
    UI.prevKind = null;
    UI.prevSp = '';
    UI.prevForm = '';
    UI.lastKey = '';
  }
  const row = findRow(state);
  const kind = readTemp(state);
  const sp = row && typeof row.sp === 'string' ? row.sp : '';
  const form = row && row.f != null ? String(row.f) : '';
  if (kind === null) {
    if (UI.prevKind !== null) {
      UI.prevKind = null;
      UI.lastKey = '';
    }
    UI.prevSp = sp;
    UI.prevForm = form;
    return;
  }
  const entered = UI.prevKind !== kind || UI.prevSp !== sp || UI.prevForm !== form;
  if (!entered) {
    UI.prevSp = sp;
    UI.prevForm = form;
    return;
  }
  const key = kind + '|' + sp + '|' + form;
  if (key !== UI.lastKey) {
    UI.lastKey = key;
    playFormCry(kind, sp, form, state);
  }
  UI.prevKind = kind;
  UI.prevSp = sp;
  UI.prevForm = form;
}

export { playFormCry, onSnapshot };
