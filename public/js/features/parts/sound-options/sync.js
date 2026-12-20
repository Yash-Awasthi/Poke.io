// Sound options sync: slider enhancement, music pause/restore and status updates.
import { channelGains } from '../../../sound.js';
import { UI, STATUS_THROTTLE_MS, MSG_MUTED, MSG_ON, MIX_STATUS, MASTER_STATUS } from './state.js';
import { getAudio, clamp01, pctText, valueFor, ensureStatus, ensureOutput } from './dom.js';

export function enhanceSlider(doc, a, desc) {
  try {
    const el = doc.getElementById(desc.id);
    if (!el) return;
    if (!UI.enhanced.has(el)) {
      let existing = null;
      try {
        existing = el.getAttribute('aria-label');
      } catch {
        existing = null;
      }
      if (!existing) {
        try {
          el.setAttribute('aria-label', desc.label);
        } catch {
          // Keep going; the visible label still names the control.
        }
      }
      UI.enhanced.add(el);
    }
    const value = valueFor(a, desc.key, el);
    const pct = pctText(value);
    UI.values[desc.key] = pct;
    const current = el.getAttribute('aria-valuetext');
    if (current !== pct) el.setAttribute('aria-valuetext', pct);
    const out = ensureOutput(doc, el, desc.id);
    if (out && out.textContent !== pct) out.textContent = pct;
  } catch {
    // One malformed slider must not block the others.
  }
}

export function musicGainOf(a) {
  try {
    if (!a || !a.music) return null;
    const gain = a.music.gain;
    if (!gain || typeof gain.value !== 'number' || !Number.isFinite(gain.value)) return null;
    return gain;
  } catch {
    return null;
  }
}

export function restoreMusicTarget(a) {
  try {
    if (typeof channelGains === 'function') {
      const gains = channelGains(a && a.mix);
      if (gains && typeof gains.music === 'number' && Number.isFinite(gains.music)) {
        return gains.music;
      }
    }
  } catch {
    // Fall through to the saved gain.
  }
  if (typeof UI.savedMusicGain === 'number' && Number.isFinite(UI.savedMusicGain)) {
    return UI.savedMusicGain;
  }
  return 1;
}

export function syncMusicPause(doc) {
  try {
    if (!doc) return;
    const settingsEl = doc.getElementById('settings');
    const isOpen = !!settingsEl && !settingsEl.hidden;
    const a = getAudio();
    if (isOpen) {
      const gain = musicGainOf(a);
      if (!gain) return;
      if (!UI.musicPaused) {
        UI.savedMusicGain = gain.value;
        UI.musicPaused = true;
      }
      // applySettings() can rewrite the gain from a slider input while open; keep it silent.
      if (gain.value !== 0) gain.value = 0;
      return;
    }
    if (!UI.musicPaused) return;
    const gain = musicGainOf(a);
    if (gain) {
      const target = restoreMusicTarget(a);
      gain.value = target;
    }
    UI.musicPaused = false;
    UI.savedMusicGain = null;
  } catch {
    // Audio nodes may be torn down mid-frame; nothing to restore.
  }
}

export function audioSnapshot(a) {
  try {
    if (!a) return null;
    const mix = a.mix;
    if (!mix || typeof mix !== 'object') return null;
    if (typeof a.on !== 'boolean') return null;
    return {
      on: a.on,
      music: clamp01(mix.music, 0),
      sfx: clamp01(mix.sfx, 0),
      cries: clamp01(mix.cries, 0),
      master: clamp01(a.volume, 0),
    };
  } catch {
    return null;
  }
}

export function primeStatus(cur) {
  UI.prevOn = cur.on;
  UI.prev.music = cur.music;
  UI.prev.sfx = cur.sfx;
  UI.prev.cries = cur.cries;
  UI.prev.master = cur.master;
}

export function commitStatus(cur) {
  UI.prevOn = cur.on;
  UI.prev.music = cur.music;
  UI.prev.sfx = cur.sfx;
  UI.prev.cries = cur.cries;
  UI.prev.master = cur.master;
}

export function changedText(cur) {
  const parts = [];
  if (cur.on !== UI.prevOn) {
    parts.push(cur.on ? MSG_ON : MSG_MUTED);
  }
  for (const desc of MIX_STATUS) {
    const before = UI.prev[desc.key];
    if (before !== cur[desc.key] && Math.abs(cur[desc.key] - before) > 1e-9) {
      parts.push(desc.label + ' ' + pctText(cur[desc.key]));
    }
  }
  const masterBefore = UI.prev[MASTER_STATUS.key];
  if (masterBefore !== cur.master && Math.abs(cur.master - masterBefore) > 1e-9) {
    parts.push(MASTER_STATUS.label + ' ' + pctText(cur.master));
  }
  return parts.join(', ');
}

export function updateStatus(doc, a, now) {
  try {
    const cur = audioSnapshot(a);
    if (!cur) return;
    if (UI.prevOn === null) {
      primeStatus(cur);
      return;
    }
    const text = changedText(cur);
    if (!text) return;
    const clock = Number.isFinite(now) && now > 0 ? now : 0;
    if (clock - UI.lastStatusAt < STATUS_THROTTLE_MS) return;
    const statusEl = ensureStatus(doc);
    if (!statusEl) return;
    const currentText = statusEl.textContent || UI.statusText || '';
    if (text !== currentText) {
      statusEl.textContent = text;
      UI.statusText = text;
      // With a real monotonic clock, throttle the next announcement; with a missing
      // clock (now === 0) keep accepting distinct messages on later frames.
      UI.lastStatusAt = clock > 0 ? clock : -1e9;
    }
    commitStatus(cur);
  } catch {
    // Never let status updates break the frame.
  }
}
