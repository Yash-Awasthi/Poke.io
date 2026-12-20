// Ability Link: a benched partner complements the active Pokemon's ability while
// a wild foe is nearby. Relays flare on a fixed cadence and briefly overlay p.A.
import { FIELD_WEATHER, weatherKind } from '../../../fieldWeather.js';

export const LINK = {
  cadence: 18,
  flare: 6,
  range: 420,
  power: 1.12,
  guard: 1.15,
  fieldPower: 1,
};

export const THORNS = ['contact', 'spiky', 'gooey', 'poisonTouch', 'aftermath', 'stench'];
export const POWER_SELF = ['atk', 'spa', 'power', 'pinchAll', 'parentalBond'];
export const POWER_AMP = [
  'technician',
  'ironFist',
  'strongJaw',
  'sharpness',
  'toughClaws',
  'megaLauncher',
  'reckless',
  'sniper',
  'superLuck',
  'tintedLens',
  'sheerForce',
];
export const GUARD_A = ['resist', 'filter', 'multiscale', 'furCoat', 'iceScales', 'fluffy'];
export const GUARD_B = ['sturdy', 'noCrit', 'magicGuard', 'shortStatus'];

function hasAny(flags, keys) {
  if (!flags) return false;
  for (const key of keys) {
    if (flags[key]) return true;
  }
  return false;
}

function hasEitherWay(a, b, listA, listB) {
  return (hasAny(a, listA) && hasAny(b, listB)) || (hasAny(b, listA) && hasAny(a, listB));
}

function weatherRelay(weatherSide, other) {
  const t = weatherSide?.weather;
  if (typeof t !== 'string' || !t) return null;
  if (other?.wSpeed === t) return t;
  if (t === 'water' && (other?.rainDish || other?.drySkin)) return t;
  if (t === 'ice' && other?.iceBody) return t;
  if (t === 'fire' && other?.solarPower) return t;
  return null;
}

/** Pure lookup: which relay, if any, a pair of ABIL flag sets forms. */
export function linkFor(aFlags, bFlags) {
  const a = aFlags || {};
  const b = bFlags || {};

  const weather = weatherRelay(a, b) || weatherRelay(b, a);
  if (weather) {
    const def = FIELD_WEATHER.kinds[weatherKind(weather)];
    return { kind: 'field', w: weather, label: (def?.label || weather) + ' Relay' };
  }

  if (hasEitherWay(a, b, POWER_SELF, POWER_AMP)) {
    return { kind: 'power', label: 'Power Relay' };
  }

  if (hasEitherWay(a, b, GUARD_A, GUARD_B)) {
    return { kind: 'guard', label: 'Guard Relay' };
  }

  if (hasAny(a, THORNS) && hasAny(b, THORNS)) {
    return { kind: 'spiky', label: 'Thorns Relay' };
  }

  return null;
}

export function overlayFor(link, base) {
  if (!link) return {};
  if (link.kind === 'power') return { power: (base.power || 1) * LINK.power };
  if (link.kind === 'guard') return { def: (base.def || 1) * LINK.guard };
  if (link.kind === 'spiky') return { spiky: 1 };
  return {};
}

export function applyOverlay(p, base, link) {
  p.A = { ...base, ...overlayFor(link, base) };
}
