// BR-EGGS-b: client-side wrapper around the deterministic daily research ledger stored in profile.p.research.
import { researchDefaults, researchEnsure, researchOn, researchRows, RESEARCH_FEED, researchTitle } from '../../shared/research.js';

export class Research {
  constructor(profile) {
    this.profile = profile;
  }
  // Keep the ledger on the current UTC day, sanitizing malformed/rollover state; returns the live state object.
  ensure(date = new Date()) {
    if (!this.profile.p.research) {
      this.profile.p.research = researchDefaults(null, date);
      this.profile.dirty = true;
      return this.profile.p.research;
    }
    const cur = this.profile.p.research;
    const beforeDay = cur.day;
    const st = researchEnsure(cur, date);
    this.profile.p.research = st;
    if (st !== cur || beforeDay !== st.day) this.profile.dirty = true;
    return this.profile.p.research;
  }
  // Fresh sanitized rows for UI (never exposes the saved arrays to callers).
  rows(date = new Date()) {
    return researchRows(this.ensure(date), date);
  }
  // Feed an event ({k:'hatch'} | {k:'walk',d} | {k:'duel'}); returns newly completed tasks and marks profile dirty on progress.
  on(ev, date = new Date()) {
    const st = this.ensure(date);
    const before = st.tasks.map(t => `${t.have}:${t.claimed}`).join('|');
    const done = researchOn(st, ev, date);
    const after = st.tasks.map(t => `${t.have}:${t.claimed}`).join('|');
    if (before !== after) this.profile.dirty = true;
    return done;
  }
  label(task) {
    return RESEARCH_FEED.label(task);
  }
  title(task) {
    return researchTitle(task);
  }
}
