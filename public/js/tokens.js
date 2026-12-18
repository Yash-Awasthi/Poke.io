// Visual tokens for the "Daylight Field Guide" art direction: the single source for the CSS :root
// block, type and status cards, contrast pairs and canvas role colours. DOM-free ESM (Node 20 + browser).
import { TYPE_COLORS } from '../../shared/rules.js';

const FONT = "'Press Start 2P', 'Courier New', monospace";

/**
 * Recursively freeze a value and every nested object or array.
 * @template T
 * @param {T} value value to freeze
 * @returns {T} the same value, frozen
 */
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

/**
 * Convert a camelCase colour role to its kebab-case CSS custom-property suffix.
 * @param {string} key camelCase role name
 * @returns {string} kebab-case name
 */
function kebab(key) {
  return key.replace(/[A-Z]/g, ch => '-' + ch.toLowerCase());
}

/**
 * Canonical `:root` custom properties (`--pk-*`): 81 entries whose values equal the canonical block
 * in docs/loop/designs/v1-art-direction.md §3.1 string-for-string (46 colour roles, --pk-world-void,
 * 7 shadow/glow, 9 spacing, 3 radius, 4 border, 4 type and 7 motion vars).
 * @type {Readonly<Record<string, string>>}
 * @example
 * CSS_VARS['--pk-ink']; // '#2b2338'
 * Object.keys(CSS_VARS).length; // 81
 */
export const CSS_VARS = deepFreeze({
  '--pk-ink': '#2b2338',
  '--pk-ink-soft': '#4a4159',
  '--pk-muted': '#6a6078',
  '--pk-paper': '#fbf6e4',
  '--pk-surface': '#fffdf6',
  '--pk-sunken': '#e7dcc0',
  '--pk-trim': '#b5810c',
  '--pk-scrim': 'rgba(28, 22, 44, 0.72)',
  '--pk-scrim-top': 'rgba(28, 22, 44, 0.34)',
  '--pk-scrim-bottom': 'rgba(28, 22, 44, 0.84)',
  '--pk-red': '#c4302f',
  '--pk-red-hover': '#cf3837',
  '--pk-blue': '#3060b0',
  '--pk-blue-deep': '#203878',
  '--pk-gold': '#f8d030',
  '--pk-gold-tint': '#fdf1b5',
  '--pk-amber': '#f8b030',
  '--pk-amber-ink': '#8a5200',
  '--pk-green': '#4fc46a',
  '--pk-green-ink': '#1f6b38',
  '--pk-info': '#40c8f8',
  '--pk-info-ink': '#0b5c78',
  '--pk-purple': '#7838c8',
  '--pk-purple-hover': '#8848d8',
  '--pk-purple-deep': '#56268a',
  '--pk-slate': '#565e7a',
  '--pk-hp-high': '#4fc46a',
  '--pk-hp-mid': '#f8d030',
  '--pk-hp-low': '#f0564a',
  '--pk-xp': '#40c8f8',
  '--pk-quest': '#f8b030',
  '--pk-stat-low': '#f08a3c',
  '--pk-track': '#3d3348',
  '--pk-on-dark': '#fffdf6',
  '--pk-disabled-fg': '#5a5168',
  '--pk-overlay-danger': '#a32240',
  '--pk-overlay-feed': '#4a3f60',
  '--pk-rule': 'rgba(43, 35, 56, 0.26)',
  '--pk-cd-mask': 'rgba(43, 35, 56, 0.62)',
  '--pk-cd-mask-deep': 'rgba(255, 253, 246, 0.55)',
  '--pk-toast-bg': 'rgba(43, 35, 56, 0.94)',
  '--pk-feed-bg': 'rgba(43, 35, 56, 0.88)',
  '--pk-chat-plate': 'rgba(43, 35, 56, 0.78)',
  '--pk-focus': '#f8d030',
  '--pk-stamp-mid': '#cfc8de',
  '--pk-stamp-low': '#a79fba',
  '--pk-world-void': '#54806c',
  '--pk-shadow-dom': '2px 3px 0 rgba(43, 35, 56, 0.42)',
  '--pk-shadow-lip': '2px 3px 0 #2b2338',
  '--pk-shadow-pressed': '1px 1px 0 #2b2338',
  '--pk-shadow-ground': 'rgba(24, 16, 40, 0.3)',
  '--pk-shadow-ground-soft': 'rgba(24, 16, 40, 0.22)',
  '--pk-shadow-chat': '1px 1px 0 #2b2338',
  '--pk-glow-gold': '0 0 12px #f8d030',
  '--pk-sp-1': '2px',
  '--pk-sp-2': '4px',
  '--pk-sp-3': '6px',
  '--pk-sp-4': '8px',
  '--pk-sp-5': '10px',
  '--pk-sp-6': '12px',
  '--pk-sp-8': '16px',
  '--pk-sp-10': '20px',
  '--pk-sp-12': '24px',
  '--pk-r-xs': '2px',
  '--pk-r-sm': '4px',
  '--pk-r-md': '6px',
  '--pk-bw-1': '1px',
  '--pk-bw-2': '2px',
  '--pk-bw-3': '3px',
  '--pk-bw-4': '4px',
  '--pk-font': "'Press Start 2P', 'Courier New', monospace",
  '--pk-text': '8px',
  '--pk-text-lg': '16px',
  '--pk-leading': '1.5',
  '--pk-dur-fast': '100ms',
  '--pk-dur-press': '80ms',
  '--pk-dur-bar': '150ms',
  '--pk-dur-feed': '500ms',
  '--pk-dur-sign': '350ms',
  '--pk-ease-out': 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  '--pk-ease-step': 'steps(2, end)',
});

/**
 * 46 colour roles keyed in camelCase; `--pk-` + kebab-case(key) is the matching CSS custom property.
 * @type {Readonly<Record<string, string>>}
 * @example
 * COLORS.hpHigh; // '#4fc46a'
 * COLORS.scrim; // 'rgba(28, 22, 44, 0.72)'
 */
export const COLORS = deepFreeze({
  ink: '#2b2338',
  inkSoft: '#4a4159',
  muted: '#6a6078',
  paper: '#fbf6e4',
  surface: '#fffdf6',
  sunken: '#e7dcc0',
  trim: '#b5810c',
  scrim: 'rgba(28, 22, 44, 0.72)',
  scrimTop: 'rgba(28, 22, 44, 0.34)',
  scrimBottom: 'rgba(28, 22, 44, 0.84)',
  red: '#c4302f',
  redHover: '#cf3837',
  blue: '#3060b0',
  blueDeep: '#203878',
  gold: '#f8d030',
  goldTint: '#fdf1b5',
  amber: '#f8b030',
  amberInk: '#8a5200',
  green: '#4fc46a',
  greenInk: '#1f6b38',
  info: '#40c8f8',
  infoInk: '#0b5c78',
  purple: '#7838c8',
  purpleHover: '#8848d8',
  purpleDeep: '#56268a',
  slate: '#565e7a',
  hpHigh: '#4fc46a',
  hpMid: '#f8d030',
  hpLow: '#f0564a',
  xp: '#40c8f8',
  quest: '#f8b030',
  statLow: '#f08a3c',
  track: '#3d3348',
  onDark: '#fffdf6',
  disabledFg: '#5a5168',
  overlayDanger: '#a32240',
  overlayFeed: '#4a3f60',
  rule: 'rgba(43, 35, 56, 0.26)',
  cdMask: 'rgba(43, 35, 56, 0.62)',
  cdMaskDeep: 'rgba(255, 253, 246, 0.55)',
  toastBg: 'rgba(43, 35, 56, 0.94)',
  feedBg: 'rgba(43, 35, 56, 0.88)',
  chatPlate: 'rgba(43, 35, 56, 0.78)',
  focus: '#f8d030',
  stampMid: '#cfc8de',
  stampLow: '#a79fba',
});

/**
 * Spacing scale in px (2 px half step, 4 px base): step name -> px.
 * @type {Readonly<Record<string, number>>}
 * @example
 * SPACE[6]; // 12
 */
export const SPACE = deepFreeze({ 1: 2, 2: 4, 3: 6, 4: 8, 5: 10, 6: 12, 8: 16, 10: 20, 12: 24 });

/**
 * DOM type scale: 8 px floor, 16 px display tier and unitless 1.5 leading.
 * @type {Readonly<{ text: number, textLg: number, leading: number }>}
 * @example
 * TYPE_SCALE.text; // 8
 */
export const TYPE_SCALE = deepFreeze({ text: 8, textLg: 16, leading: 1.5 });

/**
 * Corner radii in px: xs 2, sm 4, md 6.
 * @type {Readonly<Record<string, number>>}
 * @example
 * RADIUS.md; // 6
 */
export const RADIUS = deepFreeze({ xs: 2, sm: 4, md: 6 });

/**
 * Border widths in px: 1 separator, 2 trim/cells, 3 default ink outline, 4 heavy frame.
 * @type {Readonly<Record<string, number>>}
 * @example
 * BORDER[3]; // 3
 */
export const BORDER = deepFreeze({ 1: 1, 2: 2, 3: 3, 4: 4 });

/**
 * Outline grammar in screen px: master ink, pale ink for dark ground, and per-surface keyline widths.
 * @type {Readonly<{ color: string, tilePx: number, spritePx: number, fxPx: number, hudPx: number, textPx: number, darkColor: string }>}
 * @example
 * OUTLINE.color; // '#2b2338'
 * OUTLINE.darkColor; // '#cfc7e8'
 */
export const OUTLINE = deepFreeze({ color: '#2b2338', tilePx: 1, spritePx: 1, fxPx: 2, hudPx: 3, textPx: 3, darkColor: '#cfc7e8' });

/**
 * One top-left light source: cast shadows fall down-right (`dy > 0`, `dx > 0`). Top-level values cover
 * monster shadows; `ground`, `dom`, `lip`, `pressed` and `light` are the per-surface contracts.
 * @type {Readonly<Record<string, any>>}
 * @example
 * SHADOW.dy > 0; // true
 * SHADOW.ground.rgb; // [24, 16, 40]
 * SHADOW.dom.dx; // 2
 */
export const SHADOW = deepFreeze({
  dx: 0.18,
  dy: 1.1,
  alpha: 0.34,
  color: '#181028',
  ground: {
    rgb: [24, 16, 40],
    alpha: 0.3,
    dx: 0.18,
    dy: 1.1,
    rx: 0.9,
    ry: 0.3,
    stepRx: 0.1,
    stepRy: 0.06,
    stepAlpha: 0.08,
    bossAlpha: 0.34,
    tailAlpha: 0.3,
    faintAlpha: 0.2,
    rollAlpha: 0.26,
    softAlpha: 0.22,
  },
  dom: { dx: 2, dy: 3, alpha: 0.42, color: '#2b2338' },
  lip: { dx: 2, dy: 3, color: '#2b2338' },
  pressed: { dx: 1, dy: 1, color: '#2b2338' },
  light: [-1, -1],
});

/**
 * Motion timings (ms), easing curves and JS-only timer durations. Cooldown bars use no CSS transition.
 * @type {Readonly<{ fastMs: number, pressMs: number, barMs: number, feedFadeMs: number, signMs: number, signHoldMs: number, toastMs: number, feedMs: number, easeOut: string, easeStep: string }>}
 * @example
 * MOTION.pressMs; // 80
 * MOTION.easeStep; // 'steps(2, end)'
 */
export const MOTION = deepFreeze({
  fastMs: 100,
  pressMs: 80,
  barMs: 150,
  feedFadeMs: 500,
  signMs: 350,
  signHoldMs: 2800,
  toastMs: 1500,
  feedMs: 6000,
  easeOut: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  easeStep: 'steps(2, end)',
});

/**
 * @typedef {object} TypeUi
 * @property {string} bg card/badge background (#rrggbb)
 * @property {string} fg name text on bg (>= 4.5:1 with bg)
 * @property {string} sub type/kind line, hotkey and 4 px bottom edge (>= 4.5:1 with bg)
 * @property {string} deep deepest type colour, safe as text on paper/surface (>= 4.5:1)
 * @property {string} code 3-letter mnemonic fallback
 * @property {'light'|'deep'} polarity card polarity
 * @property {string} mask cooldown wash rgba() for this polarity
 */

/**
 * DOM type cards for the 18 types in TYPE_COLORS order. Light cards use ink text; the six deep cards
 * (fighting, poison, rock, ghost, dragon, dark) use paper text and the deep cooldown mask.
 * @type {Readonly<Record<string, TypeUi>>}
 * @example
 * TYPE_UI.electric.bg; // '#fdf0bb'
 * TYPE_UI.rock.fg; // '#fffdf6'
 */
export const TYPE_UI = deepFreeze({
  normal: { bg: '#e5e4d0', fg: '#2b2338', sub: '#635f55', deep: '#635f55', code: 'NRM', polarity: 'light', mask: COLORS.cdMask },
  fire: { bg: '#fbd8bb', fg: '#2b2338', sub: '#8e5234', deep: '#8e5234', code: 'FIR', polarity: 'light', mask: COLORS.cdMask },
  water: { bg: '#d2dcf4', fg: '#2b2338', sub: '#4a5a94', deep: '#4a5a94', code: 'WAT', polarity: 'light', mask: COLORS.cdMask },
  electric: { bg: '#fdf0bb', fg: '#2b2338', sub: '#7d6835', deep: '#7d6835', code: 'ELC', polarity: 'light', mask: COLORS.cdMask },
  grass: { bg: '#d7edc4', fg: '#2b2338', sub: '#4e6d43', deep: '#4e6d43', code: 'GRS', polarity: 'light', mask: COLORS.cdMask },
  ice: { bg: '#e0f2ed', fg: '#2b2338', sub: '#576b78', deep: '#576b78', code: 'ICE', polarity: 'light', mask: COLORS.cdMask },
  fighting: { bg: '#9a241e', fg: '#fffdf6', sub: '#ecc0b8', deep: '#9a241e', code: 'FGT', polarity: 'deep', mask: COLORS.cdMaskDeep },
  poison: { bg: '#7c2a78', fg: '#fffdf6', sub: '#d9b1d4', deep: '#7c2a78', code: 'PSN', polarity: 'deep', mask: COLORS.cdMaskDeep },
  ground: { bg: '#f6ebcb', fg: '#2b2338', sub: '#73624b', deep: '#73624b', code: 'GND', polarity: 'light', mask: COLORS.cdMask },
  flying: { bg: '#e5dcf4', fg: '#2b2338', sub: '#6a5a94', deep: '#6a5a94', code: 'FLY', polarity: 'light', mask: COLORS.cdMask },
  psychic: { bg: '#fdccd5', fg: '#2b2338', sub: '#923e60', deep: '#923e60', code: 'PSY', polarity: 'light', mask: COLORS.cdMask },
  bug: { bg: '#e5e8b6', fg: '#2b2338', sub: '#63662d', deep: '#63662d', code: 'BUG', polarity: 'light', mask: COLORS.cdMask },
  rock: { bg: '#6f5a12', fg: '#fffdf6', sub: '#e3d8aa', deep: '#6f5a12', code: 'ROC', polarity: 'deep', mask: COLORS.cdMaskDeep },
  ghost: { bg: '#52407a', fg: '#fffdf6', sub: '#c6bbd0', deep: '#52407a', code: 'GHO', polarity: 'deep', mask: COLORS.cdMaskDeep },
  dragon: { bg: '#4a24c0', fg: '#fffdf6', sub: '#c6aef7', deep: '#4a24c0', code: 'DRA', polarity: 'deep', mask: COLORS.cdMaskDeep },
  dark: { bg: '#4a3a30', fg: '#fffdf6', sub: '#b8ab9f', deep: '#4a3a30', code: 'DRK', polarity: 'deep', mask: COLORS.cdMaskDeep },
  steel: { bg: '#eae8eb', fg: '#2b2338', sub: '#6a667c', deep: '#6a667c', code: 'STL', polarity: 'light', mask: COLORS.cdMask },
  fairy: { bg: '#fadfe0', fg: '#2b2338', sub: '#83586c', deep: '#83586c', code: 'FRY', polarity: 'light', mask: COLORS.cdMask },
});

/**
 * @typedef {object} StatusUi
 * @property {string} bg chip background
 * @property {string} fg chip text (ink)
 * @property {string} dot canvas marker / deep accent (>= 4.5:1 on bg)
 * @property {string} label 3-letter code (BRN, PSN, ...)
 */

/**
 * Status chips for the 8 status keys; the badge is the primary cue and canvas rings repeat the
 * 3-letter code and dash pattern so state is never colour-only.
 * @type {Readonly<Record<string, StatusUi>>}
 * @example
 * STATUS_UI.burn.label; // 'BRN'
 * STATUS_UI['leech-seed'].dot; // '#4e6d43'
 */
export const STATUS_UI = deepFreeze({
  burn: { bg: '#fbdabf', fg: '#2b2338', dot: '#8e5234', label: 'BRN' },
  poison: { bg: '#e4c8de', fg: '#2b2338', dot: '#7d3781', label: 'PSN' },
  paralysis: { bg: '#f4eab1', fg: '#2b2338', dot: '#79661f', label: 'PAR' },
  sleep: { bg: '#dee1e0', fg: '#2b2338', dot: '#5e6376', label: 'SLP' },
  freeze: { bg: '#d5eef2', fg: '#2b2338', dot: '#466d87', label: 'FRZ' },
  confusion: { bg: '#fdcfd7', fg: '#2b2338', dot: '#9c4064', label: 'CNF' },
  trap: { bg: '#e7e5d3', fg: '#2b2338', dot: '#6a6658', label: 'TRP' },
  'leech-seed': { bg: '#d9eec8', fg: '#2b2338', dot: '#4e6d43', label: 'SED' },
});

/**
 * @typedef {object} TypeStyle
 * @property {string} color raw world/canvas type hue from TYPE_COLORS
 * @property {'#000000'|'#ffffff'} ink readable ink for raw fills (min 5.62)
 * @property {string} mark 3-letter mnemonic mark
 */

/**
 * Raw-fill compatibility view of the 18 types (TYPE_COLORS order): raw hue, the black/white ink that
 * clears 4.5:1 on that fill, and the 3-letter mark. DOM move cards and badges use TYPE_UI instead.
 * @type {Readonly<Record<string, TypeStyle>>}
 * @example
 * TYPE_STYLE.rock.ink; // '#ffffff'
 * TYPE_STYLE.fire.color; // TYPE_COLORS.fire
 */
export const TYPE_STYLE = deepFreeze({
  normal: { color: TYPE_COLORS.normal, ink: '#000000', mark: TYPE_UI.normal.code },
  fire: { color: TYPE_COLORS.fire, ink: '#000000', mark: TYPE_UI.fire.code },
  water: { color: TYPE_COLORS.water, ink: '#000000', mark: TYPE_UI.water.code },
  electric: { color: TYPE_COLORS.electric, ink: '#000000', mark: TYPE_UI.electric.code },
  grass: { color: TYPE_COLORS.grass, ink: '#000000', mark: TYPE_UI.grass.code },
  ice: { color: TYPE_COLORS.ice, ink: '#000000', mark: TYPE_UI.ice.code },
  fighting: { color: TYPE_COLORS.fighting, ink: '#ffffff', mark: TYPE_UI.fighting.code },
  poison: { color: TYPE_COLORS.poison, ink: '#ffffff', mark: TYPE_UI.poison.code },
  ground: { color: TYPE_COLORS.ground, ink: '#000000', mark: TYPE_UI.ground.code },
  flying: { color: TYPE_COLORS.flying, ink: '#000000', mark: TYPE_UI.flying.code },
  psychic: { color: TYPE_COLORS.psychic, ink: '#000000', mark: TYPE_UI.psychic.code },
  bug: { color: TYPE_COLORS.bug, ink: '#000000', mark: TYPE_UI.bug.code },
  rock: { color: TYPE_COLORS.rock, ink: '#000000', mark: TYPE_UI.rock.code },
  ghost: { color: TYPE_COLORS.ghost, ink: '#ffffff', mark: TYPE_UI.ghost.code },
  dragon: { color: TYPE_COLORS.dragon, ink: '#ffffff', mark: TYPE_UI.dragon.code },
  dark: { color: TYPE_COLORS.dark, ink: '#ffffff', mark: TYPE_UI.dark.code },
  steel: { color: TYPE_COLORS.steel, ink: '#000000', mark: TYPE_UI.steel.code },
  fairy: { color: TYPE_COLORS.fairy, ink: '#000000', mark: TYPE_UI.fairy.code },
});

/**
 * The four type custom properties written by `paintType` and removed by `clearType`.
 * @type {Readonly<Array<'--pk-type-bg'|'--pk-type-fg'|'--pk-type-sub'|'--pk-type-mask'>>}
 * @example
 * TYPE_VARS[0]; // '--pk-type-bg'
 */
export const TYPE_VARS = deepFreeze(['--pk-type-bg', '--pk-type-fg', '--pk-type-sub', '--pk-type-mask']);

/**
 * @typedef {object} ContrastPair
 * @property {string} name unique pair description
 * @property {string} fg foreground colour (composited hex for translucent rows)
 * @property {string} bg background colour (composited hex for translucent rows)
 * @property {number} min required ratio (4.5 for text, 3 for non-text UI)
 * @property {'text'|'ui'} kind requirement class
 */

/**
 * Checked WCAG 2.x contrast pairs (69 rows, every row passes `contrastRatio(fg, bg) >= min`):
 * 44 text rows and 9 UI rows from leaf-3 §3.1, 7 bar-vs-track UI rows from §3.2 and 9 extra
 * trim/goldTint/text rows. `min` is 4.5 for kind `'text'` and 3 for kind `'ui'`.
 * @type {Readonly<Array<ContrastPair>>}
 * @example
 * CONTRAST.every(p => contrastRatio(p.fg, p.bg) >= p.min); // true
 * CONTRAST.length; // 69
 */
export const CONTRAST = deepFreeze([
  { name: 'ink on paper', fg: '#2b2338', bg: '#fbf6e4', min: 4.5, kind: 'text' },
  { name: 'ink on surface', fg: '#2b2338', bg: '#fffdf6', min: 4.5, kind: 'text' },
  { name: 'ink on sunken', fg: '#2b2338', bg: '#e7dcc0', min: 4.5, kind: 'text' },
  { name: 'ink on gold', fg: '#2b2338', bg: '#f8d030', min: 4.5, kind: 'text' },
  { name: 'ink on goldTint', fg: '#2b2338', bg: '#fdf1b5', min: 4.5, kind: 'text' },
  { name: 'ink on amber', fg: '#2b2338', bg: '#f8b030', min: 4.5, kind: 'text' },
  { name: 'ink on green', fg: '#2b2338', bg: '#4fc46a', min: 4.5, kind: 'text' },
  { name: 'ink on info', fg: '#2b2338', bg: '#40c8f8', min: 4.5, kind: 'text' },
  { name: 'inkSoft on paper', fg: '#4a4159', bg: '#fbf6e4', min: 4.5, kind: 'text' },
  { name: 'muted on paper', fg: '#6a6078', bg: '#fbf6e4', min: 4.5, kind: 'text' },
  { name: 'muted on surface', fg: '#6a6078', bg: '#fffdf6', min: 4.5, kind: 'text' },
  { name: 'disabledFg on sunken', fg: '#5a5168', bg: '#e7dcc0', min: 4.5, kind: 'text' },
  { name: 'disabledFg on paper', fg: '#5a5168', bg: '#fbf6e4', min: 4.5, kind: 'text' },
  { name: 'red on paper', fg: '#c4302f', bg: '#fbf6e4', min: 4.5, kind: 'text' },
  { name: 'red on surface', fg: '#c4302f', bg: '#fffdf6', min: 4.5, kind: 'text' },
  { name: 'redHover on paper', fg: '#cf3837', bg: '#fbf6e4', min: 4.5, kind: 'text' },
  { name: 'blue on paper', fg: '#3060b0', bg: '#fbf6e4', min: 4.5, kind: 'text' },
  { name: 'blue on surface', fg: '#3060b0', bg: '#fffdf6', min: 4.5, kind: 'text' },
  { name: 'amberInk on paper', fg: '#8a5200', bg: '#fbf6e4', min: 4.5, kind: 'text' },
  { name: 'amberInk on surface', fg: '#8a5200', bg: '#fffdf6', min: 4.5, kind: 'text' },
  { name: 'greenInk on paper', fg: '#1f6b38', bg: '#fbf6e4', min: 4.5, kind: 'text' },
  { name: 'infoInk on paper', fg: '#0b5c78', bg: '#fbf6e4', min: 4.5, kind: 'text' },
  { name: 'onDark on ink', fg: '#fffdf6', bg: '#2b2338', min: 4.5, kind: 'text' },
  { name: 'onDark on red', fg: '#fffdf6', bg: '#c4302f', min: 4.5, kind: 'text' },
  { name: 'onDark on redHover', fg: '#fffdf6', bg: '#cf3837', min: 4.5, kind: 'text' },
  { name: 'onDark on blue', fg: '#fffdf6', bg: '#3060b0', min: 4.5, kind: 'text' },
  { name: 'onDark on purple', fg: '#fffdf6', bg: '#7838c8', min: 4.5, kind: 'text' },
  { name: 'onDark on purpleHover', fg: '#fffdf6', bg: '#8848d8', min: 4.5, kind: 'text' },
  { name: 'onDark on purpleDeep', fg: '#fffdf6', bg: '#56268a', min: 4.5, kind: 'text' },
  { name: 'onDark on slate', fg: '#fffdf6', bg: '#565e7a', min: 4.5, kind: 'text' },
  { name: 'onDark on overlayDanger', fg: '#fffdf6', bg: '#a32240', min: 4.5, kind: 'text' },
  { name: 'onDark on overlayFeed', fg: '#fffdf6', bg: '#4a3f60', min: 4.5, kind: 'text' },
  { name: 'gold on ink', fg: '#f8d030', bg: '#2b2338', min: 4.5, kind: 'text' },
  { name: 'paper on chatPlate over surface', fg: '#fffdf6', bg: '#5a5362', min: 4.5, kind: 'text' },
  { name: 'gold on chatPlate over surface', fg: '#f8d030', bg: '#5a5362', min: 4.5, kind: 'text' },
  { name: 'paper on toastBg over surface', fg: '#fffdf6', bg: '#383043', min: 4.5, kind: 'text' },
  { name: 'paper on feedBg over surface', fg: '#fffdf6', bg: '#443d4f', min: 4.5, kind: 'text' },
  { name: 'paper on toastBg over sand', fg: '#fffdf6', bg: '#372e3e', min: 4.5, kind: 'text' },
  { name: 'paper on chatPlate over sand', fg: '#fffdf6', bg: '#564c4f', min: 4.5, kind: 'text' },
  { name: 'paper on overlayDanger over surface', fg: '#fffdf6', bg: '#a92f4b', min: 4.5, kind: 'text' },
  { name: 'paper on overlayFeed over surface', fg: '#fffdf6', bg: '#554a69', min: 4.5, kind: 'text' },
  { name: 'surface on ink (stamp row 1)', fg: '#fffdf6', bg: '#2b2338', min: 4.5, kind: 'text' },
  { name: 'stampMid on ink (stamp row 2)', fg: '#cfc8de', bg: '#2b2338', min: 4.5, kind: 'text' },
  { name: 'stampLow on ink (stamp row 3)', fg: '#a79fba', bg: '#2b2338', min: 4.5, kind: 'text' },
  { name: 'gold on ink (stamp rule)', fg: '#f8d030', bg: '#2b2338', min: 3, kind: 'ui' },
  { name: 'ink on paper (focus inner)', fg: '#2b2338', bg: '#fbf6e4', min: 3, kind: 'ui' },
  { name: 'gold on ink (focus outer)', fg: '#f8d030', bg: '#2b2338', min: 3, kind: 'ui' },
  { name: 'gold on red', fg: '#f8d030', bg: '#c4302f', min: 3, kind: 'ui' },
  { name: 'gold on redHover', fg: '#f8d030', bg: '#cf3837', min: 3, kind: 'ui' },
  { name: 'gold on purple', fg: '#f8d030', bg: '#7838c8', min: 3, kind: 'ui' },
  { name: 'gold on purpleHover', fg: '#f8d030', bg: '#8848d8', min: 3, kind: 'ui' },
  { name: 'gold on slate', fg: '#f8d030', bg: '#565e7a', min: 3, kind: 'ui' },
  { name: 'gold on blue', fg: '#f8d030', bg: '#3060b0', min: 3, kind: 'ui' },
  { name: 'hp-high on track', fg: '#4fc46a', bg: '#3d3348', min: 3, kind: 'ui' },
  { name: 'hp-mid on track', fg: '#f8d030', bg: '#3d3348', min: 3, kind: 'ui' },
  { name: 'hp-low on track', fg: '#f0564a', bg: '#3d3348', min: 3, kind: 'ui' },
  { name: 'xp on track', fg: '#40c8f8', bg: '#3d3348', min: 3, kind: 'ui' },
  { name: 'quest on track', fg: '#f8b030', bg: '#3d3348', min: 3, kind: 'ui' },
  { name: 'stat-low on track', fg: '#f08a3c', bg: '#3d3348', min: 3, kind: 'ui' },
  { name: 'pips-on on track', fg: '#40c8f8', bg: '#3d3348', min: 3, kind: 'ui' },
  { name: 'trim on paper', fg: '#b5810c', bg: '#fbf6e4', min: 3, kind: 'ui' },
  { name: 'trim on surface', fg: '#b5810c', bg: '#fffdf6', min: 3, kind: 'ui' },
  { name: 'trim on ink', fg: '#b5810c', bg: '#2b2338', min: 3, kind: 'ui' },
  { name: 'trim on goldTint', fg: '#b5810c', bg: '#fdf1b5', min: 3, kind: 'ui' },
  { name: 'goldTint on slate', fg: '#fdf1b5', bg: '#565e7a', min: 4.5, kind: 'text' },
  { name: 'red on goldTint', fg: '#c4302f', bg: '#fdf1b5', min: 4.5, kind: 'text' },
  { name: 'blue on goldTint', fg: '#3060b0', bg: '#fdf1b5', min: 4.5, kind: 'text' },
  { name: 'inkSoft on sunken', fg: '#4a4159', bg: '#e7dcc0', min: 4.5, kind: 'text' },
  { name: 'disabledFg on surface', fg: '#5a5168', bg: '#fffdf6', min: 4.5, kind: 'text' },
]);

/**
 * Canvas/terrain role tokens: world void clear colour (TREE shade), daylight grade wash and halo.
 * @type {Readonly<{ void: string, grade: string, halo: string }>}
 * @example
 * THEME.terrain.void; // '#54806c'
 */
const TERRAIN = deepFreeze({ void: '#54806c', grade: 'rgba(255, 243, 214, 0.05)', halo: '#f8d030' });

/**
 * Canvas space roles: screen-space label/HP/status/reticle sizes and name-tag fills.
 * @type {Readonly<Record<string, any>>}
 */
const CANVAS = deepFreeze({
  tagFont: 8,
  bigFont: 16,
  strokeTag: 3,
  hpHeight: 6,
  hpFrame: 1,
  hpMinWidth: 44,
  chipW: 28,
  chipH: 12,
  chipFont: 8,
  chipStroke: 1,
  aimCore: 2,
  aimUnder: 2,
  aimLock: 2.5,
  ringUnder: 3,
  ringCore: 1.5,
  townLabel: '#f8f8a0',
  names: { self: '#fffdf6', wild: '#d9f2c8', trainer: '#f8d8a0', other: '#f8a0a0', boss: '#d8a8ff', legend: '#f8d030', streak: '#f8b030' },
});

/**
 * FX colour aliases: canonical §7.1 tokens, legacy compatibility aliases and the 18-entry `light` core
 * map from the renderer. Every colour value is lowercase `#rrggbb` or `rgba(r, g, b, a)`.
 * @type {Readonly<Record<string, any>>}
 */
const FX = deepFreeze({
  ink: '#2b2338',
  paper: '#fbf6e4',
  white: '#ffffff',
  ballRed: '#e83030',
  super: '#f86030',
  resist: '#c8c8c8',
  level: '#f8d030',
  capture: '#f8e030',
  captureRed: '#f85858',
  heal: '#4fc46a',
  healCore: '#d8f8e0',
  buff: '#f8b030',
  debuff: '#6090f8',
  shield: '#78f8c8',
  danger: '#c4302f',
  br: '#c060ff',
  brFill: 'rgba(110, 30, 160, 0.30)',
  focus: '#5890f8',
  magic: '#d8a8ff',
  orbExp: '#f8f0a0',
  orbXp: '#c0e8ff',
  orbMega: '#e060e8',
  orbDmax: '#f84060',
  reticle: 'rgba(255, 253, 246, 0.85)',
  core: '#ffffff',
  crit: '#f86030',
  weak: '#c8c8c8',
  lvl: '#f8e030',
  statUp: '#f86040',
  statDown: '#6090f8',
  spark: '#fff8a0',
  earth: '#584020',
  brRing: '#c060ff',
  orbEnergy: '#f8f0a0',
  boom: '#806040',
  light: {
    fire: '#f8f8a0',
    water: '#c8e8ff',
    electric: '#ffffff',
    grass: '#c8f8a0',
    ice: '#ffffff',
    psychic: '#ffd0e8',
    ghost: '#c8a8f8',
    dragon: '#c8b0ff',
    fairy: '#fff0f8',
    poison: '#e0a0e0',
    dark: '#a89888',
    steel: '#ffffff',
    rock: '#e8d8a0',
    ground: '#f8e8b0',
    fighting: '#f8c0a0',
    flying: '#ffffff',
    bug: '#e0f080',
    normal: '#ffffff',
  },
});

/**
 * Typography group: font stack identical to `--pk-font`, 8 px floor, 16 px display tier, 1.5 leading.
 * @type {Readonly<{ font: string, text: number, textLg: number, leading: number }>}
 */
const TYPE_THEME = deepFreeze({ font: FONT, text: 8, textLg: 16, leading: 1.5 });

/**
 * Grouped theme consumed by DOM and canvas code: colours, terrain, fx aliases, shadow contract,
 * canvas roles, typography, spacing, radius, border and motion. All nested objects and arrays are frozen.
 * @type {Readonly<{ colors: typeof COLORS, terrain: typeof TERRAIN, fx: typeof FX, shadow: typeof SHADOW, canvas: typeof CANVAS, type: typeof TYPE_THEME, space: typeof SPACE, radius: typeof RADIUS, border: typeof BORDER, motion: typeof MOTION }>}
 * @example
 * THEME.type.font === CSS_VARS['--pk-font']; // true
 * THEME.colors === COLORS; // true
 * THEME.fx.light.fire; // '#f8f8a0'
 */
export const THEME = deepFreeze({
  colors: COLORS,
  terrain: TERRAIN,
  fx: FX,
  shadow: SHADOW,
  canvas: CANVAS,
  type: TYPE_THEME,
  space: SPACE,
  radius: RADIUS,
  border: BORDER,
  motion: MOTION,
});

/**
 * Derive the 81-entry `--pk-*` custom-property map from a theme object, in canonical `:root` order.
 * With the default THEME the result string-equals CSS_VARS key-for-key and value-for-value.
 * @param {typeof THEME} [theme=THEME] theme to derive values from
 * @returns {Record<string, string>} map of `--pk-*` names to CSS values
 * @example
 * const vars = cssVars();
 * vars['--pk-world-void']; // '#54806c'
 * vars['--pk-shadow-ground']; // 'rgba(24, 16, 40, 0.3)'
 */
export function cssVars(theme = THEME) {
  const vars = {};
  for (const [key, value] of Object.entries(theme.colors)) vars['--pk-' + kebab(key)] = value;
  vars['--pk-world-void'] = theme.terrain.void;
  const s = theme.shadow;
  vars['--pk-shadow-dom'] = s.dom.dx + 'px ' + s.dom.dy + 'px 0 ' + rgba(s.dom.color, s.dom.alpha);
  vars['--pk-shadow-lip'] = s.lip.dx + 'px ' + s.lip.dy + 'px 0 ' + s.lip.color;
  vars['--pk-shadow-pressed'] = s.pressed.dx + 'px ' + s.pressed.dy + 'px 0 ' + s.pressed.color;
  const ground = 'rgba(' + s.ground.rgb.join(', ') + ', ';
  vars['--pk-shadow-ground'] = ground + String(s.ground.alpha) + ')';
  vars['--pk-shadow-ground-soft'] = ground + String(s.ground.softAlpha) + ')';
  vars['--pk-shadow-chat'] = s.pressed.dx + 'px ' + s.pressed.dy + 'px 0 ' + s.pressed.color;
  vars['--pk-glow-gold'] = '0 0 12px ' + theme.colors.gold;
  for (const [step, px] of Object.entries(theme.space)) vars['--pk-sp-' + step] = px + 'px';
  for (const [size, px] of Object.entries(theme.radius)) vars['--pk-r-' + size] = px + 'px';
  for (const [width, px] of Object.entries(theme.border)) vars['--pk-bw-' + width] = px + 'px';
  vars['--pk-font'] = theme.type.font;
  vars['--pk-text'] = theme.type.text + 'px';
  vars['--pk-text-lg'] = theme.type.textLg + 'px';
  vars['--pk-leading'] = String(theme.type.leading);
  const m = theme.motion;
  vars['--pk-dur-fast'] = m.fastMs + 'ms';
  vars['--pk-dur-press'] = m.pressMs + 'ms';
  vars['--pk-dur-bar'] = m.barMs + 'ms';
  vars['--pk-dur-feed'] = m.feedFadeMs + 'ms';
  vars['--pk-dur-sign'] = m.signMs + 'ms';
  vars['--pk-ease-out'] = m.easeOut;
  vars['--pk-ease-step'] = m.easeStep;
  return vars;
}

/**
 * Render the canonical `:root` CSS block (no trailing newline) from CSS_VARS.
 * @param {string} [selector=':root'] selector to wrap the declarations in
 * @returns {string} CSS text `selector {\n  --pk-…: value;\n…}`
 * @example
 * cssTokens().startsWith(':root {\n  --pk-ink: #2b2338;'); // true
 * cssTokens('.theme').endsWith('--pk-ease-step: steps(2, end);\n}'); // true
 */
export function cssTokens(selector = ':root') {
  const body = Object.entries(CSS_VARS)
    .map(([name, value]) => '  ' + name + ': ' + value + ';')
    .join('\n');
  return selector + ' {\n' + body + '\n}';
}

/**
 * Format a `var(--pk-…)` reference for inline styles. A leading `--pk-` prefix is accepted and kept
 * as-is; any other bare name is prefixed. Type vars such as `type-bg` are valid here.
 * @param {string} name token name with or without the leading `--pk-`
 * @returns {string} `'var(--pk-' + name + ')'`
 * @throws {Error} when the name is empty or not a string
 * @example
 * cssVar('hp-high'); // 'var(--pk-hp-high)'
 * cssVar('--pk-type-bg'); // 'var(--pk-type-bg)'
 */
export function cssVar(name) {
  if (typeof name !== 'string') throw new Error('cssVar: name must be a string');
  const trimmed = name.trim();
  const bare = trimmed.startsWith('--pk-') ? trimmed.slice(5) : trimmed;
  if (!bare) throw new Error('cssVar: name must not be empty');
  return 'var(--pk-' + bare + ')';
}

/**
 * Resolve a token name (`'ink'` or `'--pk-ink'`) to its exact CSS value from `cssVars(THEME)`.
 * @param {string} name token name with or without the leading `--pk-`
 * @returns {string} exact CSS value string
 * @throws {Error} when the token is unknown (including type vars such as `type-bg`)
 * @example
 * token('ink'); // '#2b2338'
 * token('--pk-world-void'); // '#54806c'
 */
export function token(name) {
  if (typeof name !== 'string') throw new Error('token: name must be a string');
  const trimmed = name.trim();
  const bare = trimmed.startsWith('--pk-') ? trimmed.slice(5) : trimmed;
  const vars = cssVars(THEME);
  const key = '--pk-' + bare;
  if (!Object.prototype.hasOwnProperty.call(vars, key)) throw new Error('token: unknown token "' + name + '"');
  return vars[key];
}

/**
 * Parse a CSS colour string into `{ r, g, b, a }` (integer channels 0..255, alpha 0..1).
 * Accepts `#rgb`, `#rrggbb`, `rgb(r, g, b)` and `rgba(r, g, b, a)`; case-insensitive with optional
 * surrounding and inner whitespace. Alpha may be `0..1` or a leading-dot form such as `.5`.
 * @param {string} str colour string
 * @returns {{ r: number, g: number, b: number, a: number }} parsed colour
 * @throws {Error} when the input is not a supported colour string
 * @example
 * parseColor('rgba(43, 35, 56, 0.62)'); // { r: 43, g: 35, b: 56, a: 0.62 }
 * parseColor('#fff'); // { r: 255, g: 255, b: 255, a: 1 }
 */
export function parseColor(str) {
  if (typeof str !== 'string') throw new Error('parseColor: expected a colour string');
  const s = str.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(s);
  if (m) {
    const h = m[1];
    return { r: parseInt(h[0] + h[0], 16), g: parseInt(h[1] + h[1], 16), b: parseInt(h[2] + h[2], 16), a: 1 };
  }
  m = /^#([0-9a-f]{6})$/.exec(s);
  if (m) {
    const h = m[1];
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 };
  }
  m = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(\d*\.?\d+)\s*)?\)$/.exec(s);
  if (m) {
    const r = Number(m[1]);
    const g = Number(m[2]);
    const b = Number(m[3]);
    const a = m[4] === undefined ? 1 : Number(m[4]);
    if (r > 255 || g > 255 || b > 255 || a < 0 || a > 1) throw new Error('parseColor: colour out of range "' + str + '"');
    return { r, g, b, a };
  }
  throw new Error('parseColor: unsupported colour "' + str + '"');
}

/**
 * Coerce a colour string or an already-parsed `{ r, g, b, a }` object into a parsed colour.
 * @param {string|{ r: number, g: number, b: number, a?: number }} color colour input
 * @returns {{ r: number, g: number, b: number, a: number }} parsed colour
 */
function asColor(color) {
  if (color && typeof color === 'object') {
    if (typeof color.r !== 'number' || typeof color.g !== 'number' || typeof color.b !== 'number') throw new Error('asColor: invalid colour object');
    return { r: color.r, g: color.g, b: color.b, a: typeof color.a === 'number' ? color.a : 1 };
  }
  if (typeof color !== 'string') throw new Error('parseColor: expected a colour string');
  return parseColor(color);
}

/**
 * Format one channel as two lowercase hex digits, clamped to 0..255 and rounded.
 * @param {number} value channel value
 * @returns {string} two hex digits
 */
function hex2(value) {
  const n = Math.max(0, Math.min(255, Math.round(value)));
  return n.toString(16).padStart(2, '0');
}

/**
 * Format a colour as lowercase `#rrggbb`; alpha is discarded. Accepts a string or parsed colour.
 * @param {string|{ r: number, g: number, b: number, a?: number }} color colour string or parsed colour
 * @returns {string} lowercase 6-digit hex colour
 * @example
 * toHex('rgb(255, 253, 246)'); // '#fffdf6'
 * toHex(parseColor('rgba(43, 35, 56, 0.5)')); // '#2b2338'
 */
export function toHex(color) {
  const c = asColor(color);
  return '#' + hex2(c.r) + hex2(c.g) + hex2(c.b);
}

/**
 * WCAG 2.x relative luminance of a colour's sRGB channels (alpha ignored).
 * @param {string|{ r: number, g: number, b: number, a?: number }} color colour string or parsed colour
 * @returns {number} relative luminance 0..1
 * @example
 * luminance('#ffffff'); // 1
 * luminance('#000000'); // 0
 */
export function luminance(color) {
  const c = asColor(color);
  const lin = v => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/**
 * WCAG 2.x contrast ratio between two colours (order-independent; alpha ignored).
 * @param {string|{ r: number, g: number, b: number, a?: number }} fg foreground colour
 * @param {string|{ r: number, g: number, b: number, a?: number }} bg background colour
 * @returns {number} contrast ratio 1..21
 * @example
 * contrastRatio('#2b2338', '#fbf6e4'); // 13.86...
 * contrastRatio('#ffffff', '#000000'); // 21
 */
export function contrastRatio(fg, bg) {
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/**
 * Composite a foreground colour with its alpha over an opaque background:
 * `Math.round(fg * a + bg * (1 - a))` per channel. Returns `toHex(fg)` when `fg.a >= 1`.
 * @param {string|{ r: number, g: number, b: number, a?: number }} fg foreground colour (may be translucent)
 * @param {string|{ r: number, g: number, b: number, a?: number }} bg opaque background colour
 * @returns {string} lowercase `#rrggbb` composite
 * @example
 * composite('rgba(43, 35, 56, 0.78)', '#fffdf6'); // '#5a5362'
 * composite('rgba(0, 0, 0, 0.5)', '#ffffff'); // '#808080'
 */
export function composite(fg, bg) {
  const f = asColor(fg);
  if (f.a >= 1) return toHex(f);
  const b = asColor(bg);
  const t = Math.min(1, Math.max(0, f.a));
  return '#' + hex2(f.r * t + b.r * (1 - t)) + hex2(f.g * t + b.g * (1 - t)) + hex2(f.b * t + b.b * (1 - t));
}

/**
 * Format a colour as `rgba(r, g, b, a)` with `String(alpha)` as the final field.
 * @param {string|{ r: number, g: number, b: number, a?: number }} color base colour
 * @param {number} alpha alpha 0..1
 * @returns {string} `rgba(...)` string
 * @throws {Error} when `alpha` is not a finite number
 * @example
 * rgba('#2b2338', 0.62); // 'rgba(43, 35, 56, 0.62)'
 * rgba('#181028', 0.3); // 'rgba(24, 16, 40, 0.3)'
 */
export function rgba(color, alpha) {
  if (typeof alpha !== 'number' || !Number.isFinite(alpha)) throw new Error('rgba: alpha must be a finite number');
  const c = asColor(color);
  return 'rgba(' + Math.round(c.r) + ', ' + Math.round(c.g) + ', ' + Math.round(c.b) + ', ' + String(alpha) + ')';
}

/**
 * Mix two colours per sRGB channel: `Math.round(a * (1 - t) + b * t)`, with `t` clamped to [0, 1].
 * @param {string|{ r: number, g: number, b: number, a?: number }} a colour at `t = 0`
 * @param {string|{ r: number, g: number, b: number, a?: number }} b colour at `t = 1`
 * @param {number} t mix amount (clamped to 0..1)
 * @returns {string} lowercase `#rrggbb`
 * @example
 * mix('#000000', '#ffffff', 0.5); // '#808080'
 * mix('#2b2338', '#fffdf6', 1); // '#fffdf6'
 */
export function mix(a, b, t) {
  const ca = asColor(a);
  const cb = asColor(b);
  const raw = Number(t);
  const k = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0;
  return '#' + hex2(ca.r * (1 - k) + cb.r * k) + hex2(ca.g * (1 - k) + cb.g * k) + hex2(ca.b * (1 - k) + cb.b * k);
}

/**
 * Look up the DOM type card for a type name, falling back to `normal` for unknown, null or undefined.
 * @param {string|null|undefined} type type name
 * @returns {TypeUi} type card (never undefined, never throws)
 * @example
 * typeUi('electric').bg; // '#fdf0bb'
 * typeUi('nope').code; // 'NRM'
 */
export function typeUi(type) {
  return typeof type === 'string' && Object.prototype.hasOwnProperty.call(TYPE_UI, type) ? TYPE_UI[type] : TYPE_UI.normal;
}

/**
 * Look up the status chip for a status key, or `null` when unknown, null or undefined.
 * @param {string|null|undefined} status status key (e.g. 'burn', 'leech-seed')
 * @returns {StatusUi|null} status chip or null
 * @example
 * statusUi('burn').label; // 'BRN'
 * statusUi('nope'); // null
 */
export function statusUi(status) {
  return typeof status === 'string' && Object.prototype.hasOwnProperty.call(STATUS_UI, status) ? STATUS_UI[status] : null;
}

/**
 * Look up the raw-fill compatibility style for a type; throws for unknown, null or undefined.
 * @param {string} type type name
 * @returns {TypeStyle} raw fill, readable ink and 3-letter mark
 * @throws {Error} when `type` is not a known type name
 * @example
 * typeStyle('rock').ink; // '#ffffff'
 * typeStyle('nope'); // throws Error
 */
export function typeStyle(type) {
  if (typeof type === 'string' && Object.prototype.hasOwnProperty.call(TYPE_STYLE, type)) return TYPE_STYLE[type];
  throw new Error('typeStyle: unknown type "' + String(type) + '"');
}

/**
 * Look up the raw world/canvas type hue from TYPE_COLORS, falling back to `normal`; never throws.
 * @param {string|null|undefined} type type name
 * @returns {string} `#rrggbb` type hue
 * @example
 * typeColor('water'); // '#6890f0'
 * typeColor(undefined); // '#a8a878'
 */
export function typeColor(type) {
  return typeof type === 'string' && Object.prototype.hasOwnProperty.call(TYPE_COLORS, type) ? TYPE_COLORS[type] : TYPE_COLORS.normal;
}

/**
 * Set the four `--pk-type-*` custom properties on an element's inline style from `typeUi(type)`.
 * Returns `false` without throwing when the element or style API is missing; unknown types use the
 * `normal` card. Importing this module touches no globals.
 * @param {{ style?: { setProperty?: (name: string, value: string) => void } }|null|undefined} el target element
 * @param {string|null|undefined} type type name (unknown falls back to `normal`)
 * @returns {boolean} true when the properties were set
 * @example
 * paintType(card, 'electric'); // card.style gets --pk-type-bg: #fdf0bb, --pk-type-fg: #2b2338 ...
 */
export function paintType(el, type) {
  if (!el || !el.style || typeof el.style.setProperty !== 'function') return false;
  const ui = typeUi(type);
  el.style.setProperty(TYPE_VARS[0], ui.bg);
  el.style.setProperty(TYPE_VARS[1], ui.fg);
  el.style.setProperty(TYPE_VARS[2], ui.sub);
  el.style.setProperty(TYPE_VARS[3], ui.mask);
  return true;
}

/**
 * Remove the four `--pk-type-*` custom properties from an element's inline style.
 * Returns `false` without throwing when the element or style API is missing.
 * @param {{ style?: { removeProperty?: (name: string) => void } }|null|undefined} el target element
 * @returns {boolean} true when the properties were removed
 * @example
 * clearType(card); // removes --pk-type-bg, --pk-type-fg, --pk-type-sub and --pk-type-mask
 */
export function clearType(el) {
  if (!el || !el.style || typeof el.style.removeProperty !== 'function') return false;
  for (const name of TYPE_VARS) el.style.removeProperty(name);
  return true;
}
