// Sound options state: constants, slider descriptors, CSS and UI bookkeeping.
export const ID = 'sound-options';

export const STATUS_THROTTLE_MS = 250;
export const CSS_ID = 'feat-sound-options-css';
export const STATUS_ID = 'feat-sound-status';
export const OUT_CLASS = 'feat-sound-value';
export const MSG_MUTED = 'Muted';
export const MSG_ON = 'Sound on';

export const SLIDERS = Object.freeze([
  Object.freeze({ id: 'setMusic', key: 'music', label: 'Music' }),
  Object.freeze({ id: 'setSfx', key: 'sfx', label: 'Sound effects' }),
  Object.freeze({ id: 'setCries', key: 'cries', label: 'Cries' }),
  Object.freeze({ id: 'feat-master-volume', key: 'volume', label: 'Master volume' }),
]);

export const MIX_STATUS = Object.freeze([Object.freeze({ key: 'music', label: 'Music' }), Object.freeze({ key: 'sfx', label: 'Sound effects' }), Object.freeze({ key: 'cries', label: 'Cries' })]);

export const MASTER_STATUS = Object.freeze({ key: 'master', label: 'Master volume' });

export const CSS_TEXT = [
  '.feat-sound-value{display:inline-block;margin-left:var(--pk-sp-1, 6px);min-width:3.5ch;color:var(--pk-muted);font-size:0.9em;font-variant-numeric:tabular-nums}',
  '#feat-sound-status{position:fixed;left:-9999px;top:auto;width:1px;height:1px;margin:0;padding:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;border:0}',
].join('\n');

export const UI = {
  audio: null,
  prevOn: null,
  musicPaused: false,
  savedMusicGain: null,
  prev: { music: null, sfx: null, cries: null, master: null },
  values: {},
  statusEl: null,
  statusText: '',
  lastStatusAt: -1e9,
  cssDone: false,
  enhanced: new WeakSet(),
  outMap: new WeakMap(),
  lastState: null,
  lastSig: '',
};
