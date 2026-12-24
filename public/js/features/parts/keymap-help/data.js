// Documented key map overlay (requirement U2).
// F1, ? (Shift+Slash) or the KEYS buttons open a modal key map grouped into
// Movement, Combat, Catching, Panels and Activities. Plain letters, '/' and
// Escape outside the open map are never intercepted.

export const ID = 'keymap-help';
export const BOUND = new WeakSet();
export const TEXT_TAGS = { INPUT: true, SELECT: true, TEXTAREA: true };
export const UI = { open: false, opener: null, lastState: null };

export const KEY_SECTIONS = Object.freeze([
  {
    title: 'Movement',
    rows: [
      ['Mouse / WASD / Gamepad / Touch', 'Move'],
      ['F', 'Toggle mouse steering and WASD movement'],
      ['Space', 'Respawn when knocked out'],
      ['Alt', 'Free the mouse and pause; Alt again to play'],
    ],
  },
  {
    title: 'Combat',
    rows: [
      ['1 – 4', 'Use move 1 to 4'],
      ['Click / Right-click / Space / E', 'Attack'],
      ['Q', 'Dodge'],
      ['R', 'Swap party member'],
      ['5 – 0', 'Upgrade stats'],
      ['V', 'Swap your held item for the one beside you'],
      ['Shift + 1 – 4', 'Learn a move (when prompted)'],
      ['X', 'Skip learning a move'],
    ],
  },
  {
    title: 'Catching',
    rows: [
      ['Hold C + Attack', 'Duel a wild Pokémon; win the duel to catch it'],
      ['Gamepad LB / Touch CATCH + Attack', 'Hold with an attack to duel and catch'],
    ],
  },
  {
    title: 'Panels',
    rows: [
      ['I', 'Info panel'],
      ['G', 'Challenge a gym leader or the Pokémon League'],
      ['J', 'Journey'],
      ['O', 'World map (click a visited town to Fly)'],
      ['P', 'Photo with seed and score stamp'],
      ['M', 'Mute or unmute sound'],
      ['Esc', 'Close dialogs and options'],
      ['F1 / ?', 'Open or close this key map'],
    ],
  },
  {
    title: 'Activities',
    rows: [
      ['Context keys', 'Only act when their activity, station or NPC is nearby'],
      ['T / Shift + T', 'Race / circuit race'],
      ['L', 'Fishing / relic trade / defend base'],
      ['K', 'Contest / relic hint / travel'],
      ['Z', 'Bracket / base play / invite'],
      ['Shift + E', 'Co-op expedition'],
      ['Shift + Q', 'Raid'],
      ['U', 'Social duel'],
      ['Y', 'Team'],
      ['H', 'Host a tournament'],
      ['N', 'Host a survey'],
      ['B', 'Base auto'],
      ['G', 'Gift an egg (when no gym prompt)'],
    ],
  },
]);

export const CSS_TEXT = [
  '#feat-keymap{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:var(--pk-sp-4,8px);background:var(--pk-scrim);}',
  '#feat-keymap[hidden]{display:none;}',
  '#feat-keymap .feat-keymap-box{box-sizing:border-box;width:100%;max-width:min(680px,92vw);max-height:min(80vh,640px);overflow:auto;display:flex;flex-direction:column;gap:var(--pk-sp-6,12px);padding:var(--pk-sp-8,16px);background:var(--pk-paper);color:var(--pk-ink);border:var(--pk-bw-2) solid var(--pk-ink);border-radius:var(--pk-r-md);box-shadow:var(--pk-shadow-lip);}',
  '#feat-keymap .feat-keymap-top{display:flex;align-items:center;justify-content:space-between;gap:var(--pk-sp-6,12px);flex-wrap:wrap;}',
  '#feat-keymap #feat-keymap-title{margin:0;font-size:1.15rem;line-height:1.2;}',
  '#feat-keymap #feat-keymap-body{columns:2;column-gap:var(--pk-sp-10,20px);}',
  '#feat-keymap section{break-inside:avoid;margin:0 0 var(--pk-sp-6,12px);}',
  '#feat-keymap section h3{margin:0 0 var(--pk-sp-2,4px);font-size:.85rem;letter-spacing:.06em;text-transform:uppercase;color:var(--pk-muted);}',
  '#feat-keymap section dl{display:grid;grid-template-columns:minmax(0,auto) minmax(0,1fr);gap:var(--pk-sp-2,4px) var(--pk-sp-4,8px);margin:0;align-items:baseline;}',
  '#feat-keymap section dt{margin:0;} #feat-keymap section dd{margin:0;color:var(--pk-ink);}',
  '#feat-keymap .feat-keymap-kbd{display:inline-block;padding:1px var(--pk-sp-2,4px);background:var(--pk-surface);border:1px solid var(--pk-trim);border-radius:var(--pk-r-md);font-weight:700;color:var(--pk-ink);white-space:nowrap;}',
  '#feat-keymap .feat-keymap-foot{color:var(--pk-muted);font-size:.8rem;line-height:1.35;}',
  '#feat-keymap button:focus-visible,#feat-keymap-open-menu:focus-visible,#feat-keymap-open-hud:focus-visible{outline:var(--pk-bw-2) solid var(--pk-ink);outline-offset:2px;}',
  '@media (max-width:560px),(max-height:480px){#feat-keymap #feat-keymap-body{columns:1;}#feat-keymap .feat-keymap-box{padding:var(--pk-sp-6,12px);}}',
].join('\n');
