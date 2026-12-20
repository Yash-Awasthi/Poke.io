import { state as touchState, getDoc, coarseNow, injectStyle, clearMarked, pruneMarked } from './dom.js';
import { bindWindow, bindMedia, bindObserver, queueAudit } from './audit.js';

export function initTouch() {
  try {
    const doc = getDoc();
    if (!doc || !doc.head) return false;
    injectStyle(doc);
    bindWindow();
    bindMedia();
    bindObserver();
    return true;
  } catch (e) {
    return false;
  }
}

export function panel(state) {
  try {
    initTouch();
    if (!coarseNow()) {
      if (touchState.marked.size) clearMarked(getDoc());
      return;
    }
    if (touchState.marked.size) pruneMarked();
    queueAudit();
  } catch (e) {}
}
