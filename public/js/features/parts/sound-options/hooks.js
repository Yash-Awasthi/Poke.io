// Sound options panel hook: runs each frame and returns quietly on all failures.
import { UI, SLIDERS } from './state.js';
import { getAudio, getDoc, ensureCss, ensureStatus } from './dom.js';
import { enhanceSlider, syncMusicPause, updateStatus } from './sync.js';

export function panel(state) {
  try {
    UI.lastState = state || null;
    const doc = getDoc();
    if (!doc) return;
    let now = 0;
    try {
      now = Number.isFinite(state && state.now) ? state.now : 0;
    } catch {
      now = 0;
    }
    try {
      ensureCss(doc);
    } catch {
      // ignore
    }
    try {
      ensureStatus(doc);
    } catch {
      // ignore
    }
    try {
      syncMusicPause(doc);
    } catch {
      // ignore
    }
    try {
      if (doc.getElementById('settings')) {
        const a = getAudio();
        for (const desc of SLIDERS) {
          try {
            enhanceSlider(doc, a, desc);
          } catch {
            // ignore this descriptor
          }
        }
      }
    } catch {
      // ignore slider pass
    }
    try {
      updateStatus(doc, getAudio(), now);
    } catch {
      // ignore status pass
    }
  } catch {
    // hooks must return quietly
  }
}
