// Field Safari key handlers: F2 start/snap, Shift+F2 cancel.
import { FRAG, UI, myActive } from './state.js';

export const keys = {
  F2(state, ev) {
    if (!state?.send || !state?.me || state.me.dead) return false;
    const my = Array.isArray(UI.my) ? UI.my : null;
    if (my && myActive()) {
      if (ev?.shiftKey) {
        state.send({ f: FRAG, op: 'cancel' });
        return true;
      }
      state.send({ f: FRAG, op: 'snap' });
      return true;
    }
    if (!my && !(state.me.actCd > 0)) {
      state.send({ f: FRAG, op: 'start' });
      return true;
    }
    return false;
  },
};
