// Tourney board: timed registration window, bond entry fee and shared purse.
// Feature module for the shared registry. Pure world state lives in a WeakMap keyed by world.
// No world.rand(), Math.random, Date or DOM access; all randomness is hash based and pure.

export const WINDOW = 30;
export const RANGE = 320;
export const COOLDOWN = 60;
export const MIN_ENTRANTS = 4;
export const MAX_ENTRANTS = 8;
export const FEES = Object.freeze([1, 2]);
export const HIST_MAX = 3;
export const EXP_MUL = 2;

export const MSG = Object.freeze({
  open(host, fee, secs) {
    return `${host} opened a tournament board: ${secs} s to enter (${fee} bond entry).`;
  },
  joined(name, fee, count) {
    return `${name} entered the tournament (${fee} bond, ${count}/${MAX_ENTRANTS} entrants).`;
  },
  full() {
    return 'The tournament board is full.';
  },
  closed() {
    return 'No tournament board is open.';
  },
  far() {
    return `Move within ${RANGE} px of the tournament board to enter.`;
  },
  cool(left) {
    return `Tournament board cooldown: ${left}s left.`;
  },
  already() {
    return 'You are already entered in this tournament.';
  },
  poor() {
    return 'You need enough bond to enter this tournament.';
  },
  cancel(need) {
    return `Tournament cancelled: fewer than ${need} entrants; entry bonds refunded.`;
  },
  champ(name, purse, count) {
    return `${name} won the tournament, beating ${count} entrants and claiming the ${purse} bond purse!`;
  },
  refund(fee) {
    return `Tournament cancelled: refunded ${fee} bond.`;
  },
  feedOpen(host, fee) {
    return `${host} opened a tournament board: ${WINDOW} s to enter (${fee} bond entry).`;
  },
  feedChamp(name, purse) {
    return `${name} won the tournament and the ${purse} bond purse!`;
  },
  feedCancel() {
    return MSG.cancel(MIN_ENTRANTS);
  },
});
