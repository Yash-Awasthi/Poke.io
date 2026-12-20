import { BOND, clampBond, bondTier } from '../../../friendship.js';
import {
  GIFT_BOND,
  GIFT_CD,
  SEPARATE_OFFSET_X,
  SEPARATE_ORB,
  TXT_BOND_GAIN,
  TXT_EMPTY,
  TXT_INSPECT,
  TXT_LOVED,
  TXT_NO_GIFT,
  TXT_PEAK,
  TXT_SEPARATE,
  itemName,
  monName,
  nowOf,
  pushFeed,
  pushTxt,
  pxOf,
  pyOf,
  spawnTracked,
  trainerName,
} from './shared.js';

export function gift(world, p, row) {
  const now = nowOf(world);
  const mon = monName(world, p);
  if (now < row.cd) {
    pushTxt(world, p, `${mon} ${TXT_NO_GIFT}`);
    return;
  }
  if (typeof p.item !== 'string' || !p.item) {
    pushTxt(world, p, `${TXT_EMPTY} ${mon}.`);
    return;
  }
  const before = clampBond(p.bd);
  if (before >= BOND.max) {
    pushTxt(world, p, `${mon} ${TXT_PEAK}`);
    return;
  }
  const gave = p.item;
  p.item = null;
  row.gT = now;
  row.gifts++;
  row.cd = now + GIFT_CD;
  world.gainBond(p, GIFT_BOND);
  pushTxt(world, p, `${mon} ${TXT_LOVED} ${itemName(gave)}! ${TXT_BOND_GAIN}`);
  if (clampBond(p.bd) >= BOND.max && !row.ribbon) {
    row.ribbon = true;
    pushFeed(world, `${trainerName(p)} and ${mon} ${TXT_SEPARATE}`);
    spawnTracked(world, SEPARATE_ORB, Math.round(pxOf(p)) + SEPARATE_OFFSET_X, Math.round(pyOf(p)));
  }
}

export function inspect(world, p, row) {
  const bd = clampBond(p.bd);
  const tier = bondTier(bd);
  pushTxt(world, p, `${TXT_INSPECT} ${monName(world, p)}: ${bd}/${BOND.max} (${tier.n}). Gifts: ${row.gifts}. Keepsakes: ${row.drops}.`);
}
