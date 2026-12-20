import { summary } from './model.js';

export const keys = {
  NumpadDecimal(state, ev) {
    if (ev?.repeat) return false;
    return summary(state);
  },
};
