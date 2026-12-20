import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DAILY_SIZE, CONTRACT, dayKey, dailySeed, dailyStarters, tableLine, parseContract, defaultContract, contractFor, contractAt } from '../shared/daily.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DAY = '2026-12-20';
const UTC_MIDNIGHT = new Date(`${DAY}T00:00:00Z`);

const valid = () => ({
  day: DAY,
  title: '  Midwinter   Clash  ',
  rules: [
    { id: 'ban-fire', kind: 'ban-type', value: 'fire', extra: 'drop' },
    { id: 'cap-20', kind: 'level-cap', value: 20 },
    { id: 'goal-x3', kind: 'goal-mult', value: 3 },
  ],
  starters: ['bulbasaur', 'charmander', 'squirtle'],
  junk: true,
});

const normalized = () => ({
  day: DAY,
  seed: dailySeed(UTC_MIDNIGHT),
  title: 'Midwinter Clash',
  rules: [
    { id: 'ban-fire', kind: 'ban-type', value: 'fire' },
    { id: 'cap-20', kind: 'level-cap', value: 20 },
    { id: 'goal-x3', kind: 'goal-mult', value: 3 },
  ],
  starters: ['bulbasaur', 'charmander', 'squirtle'],
});

test('parseContract accepts an object or JSON string and normalizes it', () => {
  const fromObj = parseContract(valid());
  assert.deepEqual(fromObj, normalized());
  assert.deepEqual(parseContract(JSON.stringify(valid())), normalized());
  assert.deepEqual(Object.keys(fromObj.rules[0]), ['id', 'kind', 'value']);
  assert.deepEqual(Object.keys(fromObj), ['day', 'seed', 'title', 'rules', 'starters']);

  const noStarters = valid();
  delete noStarters.starters;
  assert.equal('starters' in parseContract(noStarters), false);
  assert.deepEqual(
    parseContract(noStarters).rules.map(r => r.id),
    ['ban-fire', 'cap-20', 'goal-x3'],
  );

  for (const seed of [0, 1, 1234567, 0xffffffff]) {
    assert.equal(parseContract({ day: DAY, seed, title: 'x', rules: [{ id: 'r1', kind: 'goal-mult', value: 2 }] }).seed, seed);
  }
  assert.equal(parseContract({ day: DAY, title: 'x', rules: [{ id: 'r1', kind: 'ban-type', value: 1 }] }).rules[0].value, 1);
});

test('parseContract rejects malformed, oversized and hostile input without throwing', () => {
  const base = { day: DAY, title: 'x', rules: [{ id: 'r1', kind: 'goal-mult', value: 2 }] };
  const bad = [
    null,
    undefined,
    42,
    true,
    [],
    {},
    'not json',
    '[]',
    '"str"',
    '{"day":',
    { ...base, day: '2026-13-01' },
    { ...base, day: '2026-02-30' },
    { ...base, day: '2026-02-29' },
    { ...base, day: '26-12-20' },
    { ...base, day: '2026/12/20' },
    { ...base, seed: -1 },
    { ...base, seed: 1.5 },
    { ...base, seed: 2 ** 32 },
    { ...base, seed: '1' },
    { ...base, seed: NaN },
    { ...base, seed: Infinity },
    { ...base, title: '' },
    { ...base, title: '   ' },
    { ...base, title: 7 },
    { ...base, title: null },
    { ...base, rules: 'x' },
    { ...base, rules: [] },
    { ...base, rules: null },
    { ...base, rules: Array.from({ length: CONTRACT.maxRules + 1 }, (_, i) => ({ id: 'r' + i, kind: 'goal-mult', value: 2 })) },
    { ...base, rules: [{ id: 'Bad Id', kind: 'goal-mult', value: 2 }] },
    {
      ...base,
      rules: [
        { id: 'r1', kind: 'goal-mult', value: 2 },
        { id: 'r1', kind: 'level-cap', value: 5 },
      ],
    },
    { ...base, rules: [{ id: 'r1', kind: 'nope', value: 2 }] },
    { ...base, rules: [{ id: 'r1', kind: 'goal-mult', value: 11 }] },
    { ...base, rules: [{ id: 'r1', kind: 'goal-mult', value: -11 }] },
    { ...base, rules: [{ id: 'r1', kind: 'goal-mult', value: 'two' }] },
    { ...base, rules: [{ id: 'r1', kind: 'level-cap', value: 'five' }] },
    { ...base, rules: [{ id: 'r1', kind: 'ban-type', value: 'Fire!' }] },
    { ...base, rules: [{ id: 'r1', kind: 'goal-mult', value: NaN }] },
    { ...base, rules: [{ id: 'r1', kind: 'goal-mult', value: Infinity }] },
    { ...base, starters: 'bulbasaur' },
    { ...base, starters: ['a', 'b', 'c', 'd'] },
    { ...base, starters: ['Bad Species'] },
    { ...base, pad: 'x'.repeat(5000) },
    JSON.stringify({ ...base, pad: 'x'.repeat(5000) }),
    JSON.parse(`{"day":"${DAY}","title":"x","rules":[{"id":"r1","kind":"goal-mult","value":2}],"__proto__":{"polluted":true}}`),
    JSON.parse(`{"day":"${DAY}","title":"x","rules":[{"id":"r1","kind":"goal-mult","value":2}],"constructor":{"x":1}}`),
    JSON.parse(`{"day":"${DAY}","title":"x","rules":[{"id":"r1","kind":"goal-mult","value":2}],"prototype":{"x":1}}`),
    JSON.parse(`{"day":"${DAY}","title":"x","rules":[{"id":"r1","kind":"goal-mult","value":2,"__proto__":{"x":1}}]}`),
    JSON.parse(`{"day":"${DAY}","title":"x","rules":[{"id":"r1","kind":"goal-mult","value":2,"constructor":"x"}]}`),
  ];
  for (const raw of bad) {
    assert.equal(parseContract(raw), null, `expected null for ${typeof raw === 'string' ? raw.slice(0, 48) : String(raw)}`);
  }
  assert.equal({}.polluted, undefined);
  const cyc = { ...base };
  cyc.self = cyc;
  assert.equal(parseContract(cyc), null);
  assert.equal(parseContract(Symbol('x')), null);
  assert.equal(
    parseContract(() => {}),
    null,
  );
  assert.equal(parseContract({ ...base, seed: 1n }), null);
});

test('parseContract sanitizes title, caps its length and keeps rule order', () => {
  const c = parseContract({ day: DAY, title: 'A\u0000B\nC\u007f', rules: [{ id: 'r1', kind: 'goal-mult', value: 2 }] });
  assert.equal(c.title, 'A B C');
  const long = parseContract({ day: DAY, title: 'T'.repeat(100), rules: [{ id: 'r1', kind: 'goal-mult', value: 2 }] });
  assert.equal(long.title.length, CONTRACT.titleMax);
  const order = parseContract({
    day: '2024-02-29',
    title: 'leap',
    rules: [
      { id: 'z', kind: 'goal-mult', value: 2 },
      { id: 'a', kind: 'level-cap', value: 5 },
    ],
  });
  assert.deepEqual(
    order.rules.map(r => r.id),
    ['z', 'a'],
  );
  assert.equal(order.seed, dailySeed(new Date('2024-02-29T00:00:00Z')));
});

test('defaultContract is deterministic per UTC day, valid and rolls over at UTC midnight', () => {
  const d1 = new Date(`${DAY}T03:00:00Z`),
    d2 = new Date(`${DAY}T23:59:59Z`);
  const c1 = defaultContract(d1);
  assert.deepEqual(defaultContract(d2), c1);
  assert.equal(c1.day, DAY);
  assert.equal(c1.title, `Daily ${DAY}`);
  assert.equal(c1.seed, dailySeed(d1));
  assert.ok(c1.rules.length >= 2 && c1.rules.length <= 3);
  assert.equal(new Set(c1.rules.map(r => r.kind)).size, c1.rules.length);
  assert.deepEqual(parseContract(c1), c1);
  assert.equal(
    Object.values(CONTRACT.ruleKinds).some(k => k === c1.rules[0].kind),
    true,
  );

  const before = contractAt(Date.UTC(2026, 11, 20, 23, 59, 59, 999)),
    after = contractAt(Date.UTC(2026, 11, 21, 0, 0, 0));
  assert.equal(before.day, '2026-12-20');
  assert.equal(after.day, '2026-12-21');
  assert.notEqual(before.title, after.title);
  assert.notEqual(before.seed, after.seed);
  assert.notDeepEqual(before.rules, after.rules);

  for (let d = 1; d <= 31; d++) {
    const date = new Date(Date.UTC(2026, 11, d, 12));
    const c = defaultContract(date);
    assert.deepEqual(parseContract(c), c);
    assert.ok(c.rules.length >= 2 && c.rules.length <= 3);
  }
});

test('contractAt and defaultContract use UTC only, independent of local timezone', () => {
  const sameInstantA = new Date('2026-12-20T23:30:00-05:00');
  const sameInstantB = new Date('2026-12-21T04:30:00Z');
  assert.equal(sameInstantA.getTime(), sameInstantB.getTime());
  assert.deepEqual(defaultContract(sameInstantA), defaultContract(sameInstantB));
  assert.equal(defaultContract(sameInstantA).day, '2026-12-21');
  assert.deepEqual(contractAt(sameInstantA.getTime()), defaultContract(sameInstantB));
  assert.equal(contractAt(sameInstantA.getTime()).day, dayKey(sameInstantB));
  const other = new Date('2026-12-20T18:00:00Z');
  assert.notDeepEqual(defaultContract(other), defaultContract(sameInstantA));
  assert.equal(contractAt(Date.UTC(2026, 11, 21, 0), null).day, '2026-12-21');
});

test('contractFor and contractAt prefer a valid raw contract and fall back cleanly', () => {
  const raw = JSON.stringify({ day: '2026-01-05', title: 'From File', rules: [{ id: 'r1', kind: 'move-ban', value: 'tackle' }] });
  const date = new Date(`${DAY}T10:00:00Z`);
  assert.equal(contractFor(date, raw).day, '2026-01-05');
  assert.equal(contractFor(date, raw).title, 'From File');
  assert.equal(contractFor(date, '{bad json').day, DAY);
  assert.deepEqual(contractFor(date, '{bad json'), defaultContract(date));
  assert.deepEqual(contractFor(date), defaultContract(date));
  assert.equal(contractAt(date.getTime(), raw).title, 'From File');
  assert.deepEqual(contractAt(date.getTime(), 'null'), defaultContract(date));
});

test('existing daily helpers keep their parity', () => {
  assert.equal(dayKey(new Date('2026-12-20T23:59:59Z')), '2026-12-20');
  assert.equal(dayKey(new Date('2026-12-21T00:00:00Z')), '2026-12-21');
  const a = new Date('2026-12-20T01:00:00Z'),
    b = new Date('2026-12-20T23:00:00Z');
  assert.equal(dailySeed(a), dailySeed(b));
  assert.notEqual(dailySeed(a), dailySeed(new Date('2026-12-21T01:00:00Z')));
  assert.ok(Number.isInteger(dailySeed(a)) && dailySeed(a) >= 0 && dailySeed(a) <= 0xffffffff);
  const pool = ['charmander', 'bulbasaur', 'squirtle', 'pikachu', 'eevee'];
  const s1 = dailyStarters(pool, a),
    s2 = dailyStarters(pool, b);
  assert.equal(s1.length, DAILY_SIZE);
  assert.deepEqual(s1, s2);
  assert.equal(new Set(s1).size, DAILY_SIZE);
  for (const sp of s1) assert.ok(pool.includes(sp));
  assert.deepEqual(dailyStarters(['c', 'a', 'b'], a), ['a', 'b', 'c']);
  assert.equal(tableLine([], a), `Daily 2026-12-20: nobody has scored yet`);
  const rows = [
    { id: 1, name: 'Ash', l: 5, e: 2 },
    { id: 2, name: 'Misty', l: 7, e: 1 },
  ];
  assert.equal(tableLine(rows, a), 'Daily 2026-12-20: 1. Misty Lv7 · 2. Ash Lv5');
});

test('shared/daily.js pure functions use no Date.now or Math.random', () => {
  const src = readFileSync(join(ROOT, 'shared', 'daily.js'), 'utf8');
  assert.equal(/Date\.now\s*\(/.test(src), false);
  assert.equal(/Math\.random\s*\(/.test(src), false);
});

function waitReady(child, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    let out = '',
      err = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('server did not become ready: ' + err.slice(-500)));
    }, timeoutMs);
    child.stdout.on('data', d => {
      out += d;
      const m = out.match(/READY (\d+)/);
      if (m) {
        clearTimeout(timer);
        resolve(+m[1]);
      }
    });
    child.stderr.on('data', d => {
      err += d;
    });
    child.on('exit', code => {
      clearTimeout(timer);
      reject(new Error(`server exited (${code}) before READY: ${err.slice(-500)}`));
    });
  });
}

test('GET /api/daily-contract serves a validated contract and falls back safely', { timeout: 40000 }, async () => {
  const fixtureData = join(ROOT, 'test', 'fixtures', 'game.fixture.json');
  const env = { ...process.env, PORT: '0', SHUTDOWN_ON_STDIN: '1', QUIET: '1', BOTS: '0', TRAINERS: '0', ...(existsSync(join(ROOT, 'data', 'game.json')) ? {} : { DATA: fixtureData }) };
  delete env.DAILY;
  const child = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env, stdio: ['pipe', 'pipe', 'pipe'] });
  let port;
  try {
    port = await waitReady(child);
    const base = `http://127.0.0.1:${port}`;
    const day = dayKey();
    const monthFile = join(ROOT, 'data', 'events', day.slice(0, 7) + '.json');

    const res = await fetch(`${base}/api/daily-contract`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /application\/json/);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const body = await res.json();
    assert.deepEqual(Object.keys(body).sort(), ['contract', 'day', 'source']);
    assert.equal(body.day, day);
    assert.ok(['events', 'default'].includes(body.source));
    assert.deepEqual(parseContract(body.contract), body.contract);
    assert.equal(body.contract.day, day);

    let expected = null;
    if (existsSync(monthFile)) {
      try {
        const list = JSON.parse(readFileSync(monthFile, 'utf8'));
        const entry = Array.isArray(list) ? list.find(e => e && e.day === day) : null;
        expected = entry ? parseContract(entry) : null;
      } catch {
        expected = null;
      }
    }
    if (expected) {
      assert.equal(body.source, 'events');
      assert.deepEqual(body.contract, expected);
    } else {
      assert.equal(body.source, 'default');
      assert.deepEqual(body.contract, defaultContract());
    }

    const query = await fetch(`${base}/api/daily-contract?x=1&day=evil`);
    assert.equal(query.status, 200);
    assert.deepEqual(await query.json(), body);

    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    assert.ok((await page.text()).length > 0);

    const backup = existsSync(monthFile) ? readFileSync(monthFile) : null;
    try {
      mkdirSync(dirname(monthFile), { recursive: true });
      writeFileSync(monthFile, '{not valid json');
      const broken = await fetch(`${base}/api/daily-contract`);
      assert.equal(broken.status, 200);
      const brokenBody = await broken.json();
      assert.equal(brokenBody.day, day);
      assert.equal(brokenBody.source, 'default');
      assert.deepEqual(parseContract(brokenBody.contract), brokenBody.contract);

      unlinkSync(monthFile);
      const missing = await fetch(`${base}/api/daily-contract`);
      assert.equal(missing.status, 200);
      const missingBody = await missing.json();
      assert.equal(missingBody.source, 'default');
      assert.deepEqual(parseContract(missingBody.contract), missingBody.contract);

      writeFileSync(
        monthFile,
        JSON.stringify([{ day, title: 'Evil', rules: [{ id: 'r1', kind: 'goal-mult', value: 2 }], __proto__: { polluted: true } }]).replace(
          '"title":"Evil"',
          '"title":"Evil","__proto__":{"polluted":true}',
        ),
      );
      const hostile = await (await fetch(`${base}/api/daily-contract`)).json();
      assert.equal(hostile.source, 'default');
      assert.deepEqual(parseContract(hostile.contract), hostile.contract);
    } finally {
      if (backup) writeFileSync(monthFile, backup);
      else {
        try {
          unlinkSync(monthFile);
        } catch {
          /* already removed */
        }
      }
    }
  } finally {
    if (child.exitCode === null) {
      await new Promise(resolve => {
        const done = () => {
          clearTimeout(t);
          resolve();
        };
        const t = setTimeout(() => {
          child.kill();
          resolve();
        }, 5000);
        child.once('exit', done);
        try {
          child.stdin.write('quit\n');
        } catch {
          child.kill();
          resolve();
        }
      });
    }
  }
});
