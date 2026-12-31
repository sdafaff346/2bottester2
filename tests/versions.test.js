// v4.37.0: 로어북이 들어간 카드 버전, 여러 번씩 하는 직접 비교
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const BASE = `
    const LOG = '', arr = x => Array.isArray(x) ? x : [], console = { warn() {} };
    const sameText = (a, b) => String(a ?? '') === String(b ?? '');
    const T = globalThis.__btT = { book: { entries: {} }, saves: 0, world: '책', fields: { description: '하나' } };
    const ctx = () => ({}), charWorldName = () => T.world, loadWorld = async () => T.book, saveWorld = async () => { T.saves++; };
    const saveCharData = async () => {}, looksLikeOtherCharacter = () => false, cardFieldsNow = () => T.fields;`;
const LORE = ['LORE_DEFAULTS', 'LORE_TRISTATE', 'LORE_MAX_CHARS', 'loreEntryKey', 'loreStateOf', 'setVersionLore', 'trimLoreEntries', 'loreRowsTo', 'loreRowWord', 'writeLoreRows', 'loreRowsSide', 'hashText'];
const entry = (uid, content, more = {}) => ({ uid, comment: '항목' + uid, key: ['키' + uid], content, order: 100, disable: false, ...more });

test('v4.37.0: 로어북 항목은 실제로 달라졌을 때만 다르다고 봄', async () => {
    const f = await load(LORE, BASE);
    const k = f.loreEntryKey;
    assert.strictEqual(k(entry(1, '가')), k({ ...entry(1, '가'), displayIndex: 7, probability: 100, useProbability: true, sticky: null, depth: 4, characterFilter: { isExclude: false, names: [], tags: [] } }));
    for (const x of [{ content: '나' }, { depth: 0 }, { order: 0 }, { useProbability: false }, { disable: true }, { matchWholeWords: false }, { constant: true }]) assert.notStrictEqual(k(entry(1, '가')), k(entry(1, '가', x)), JSON.stringify(x));
});

test('v4.37.0: 로어북만 바뀌어도 새 버전이 생기고, 같은 항목은 한 번만 저장하고, 안 쓰는 항목은 지움', async () => {
    const f = await load([...LORE, 'LEGACY_FIELDS', 'fieldsHash', 'recordCardVersion'], BASE);
    const T = globalThis.__btT; const char = {}; const cd = {};
    T.book.entries = { 1: entry(1, '가'), 2: entry(2, '나') };
    await f.recordCardVersion(char, cd, { time: 1 });
    await f.recordCardVersion(char, cd, { time: 2 });
    assert.strictEqual(cd.cardVersions.length, 1);
    T.book.entries[2].content = '다';
    await f.recordCardVersion(char, cd, { time: 3 });
    assert.strictEqual(cd.cardVersions.length, 2);
    assert.strictEqual(Object.keys(cd.loreEntries).length, 3);
    cd.cardVersions.shift(); f.trimLoreEntries(cd);
    assert.strictEqual(Object.keys(cd.loreEntries).length, 2);
});

test('v4.37.0: 예전 버전에는 지금 로어북을 붙이고, 로어북을 못 읽으면 버전을 늘리지 않음', async () => {
    const f = await load([...LORE, 'LEGACY_FIELDS', 'fieldsHash', 'recordCardVersion'], BASE);
    const T = globalThis.__btT;
    const cd = { cardVersions: [{ id: 'v', time: 1, fields: T.fields, hash: f.fieldsHash(T.fields) }] };
    T.book.entries = { 1: entry(1, '가') };
    await f.recordCardVersion({}, cd);
    assert.ok(cd.cardVersions.length === 1 && cd.cardVersions[0].loreHash);
    T.book = null;
    await f.recordCardVersion({}, cd);
    assert.strictEqual(cd.cardVersions.length, 1);
});

test('v4.37.0: 비교에 쓰는 버전은 오래돼도 안 지우고 덮어쓰지 않음', async () => {
    const f = await load([...LORE, 'LEGACY_FIELDS', 'fieldsHash', 'recordCardVersion'], BASE);
    const T = globalThis.__btT; const cd = { abBaselineId: 5 };
    await f.recordCardVersion({}, cd, { time: 1 });
    T.fields = { description: '테스트한 카드' };
    await f.recordCardVersion({}, cd, { time: 2, label: '수정 후' });
    cd.runs = [{ id: 5, cardHash: f.fieldsHash(T.fields) }];
    for (let i = 0; i < 20; i++) { T.fields = { description: '고침' + i }; await f.recordCardVersion({}, cd, { time: 3 + i, label: i % 2 ? '수정 후' : '' }); }
    assert.ok(cd.cardVersions.some(v => v.fields.description === '테스트한 카드'));
    assert.ok(cd.cardVersions.length <= 13);
});

test('v4.37.0: 로어북을 되돌리면 바뀐·지운·새 항목이 돌아오고, 그사이 직접 고친 항목은 그대로 둠', async () => {
    const f = await load(LORE, BASE);
    const T = globalThis.__btT; const cd = {}; const v = {};
    T.book.entries = { 1: entry(1, '가'), 2: entry(2, '나'), 3: entry(3, '다') };
    f.setVersionLore(cd, v, await f.loreStateOf({}));
    T.book.entries[1].content = '바뀜'; delete T.book.entries[2]; T.book.entries[4] = entry(4, '새것');
    const { rows } = f.loreRowsTo(cd, v, await f.loreStateOf({}));
    assert.deepStrictEqual(rows.map(f.loreRowWord), ['내용이 바뀜', '그 뒤에 지워짐', '그 뒤에 새로 생김']);
    assert.deepStrictEqual(await f.writeLoreRows('책', rows, 'after'), []);
    assert.deepStrictEqual(Object.values(T.book.entries).map(e => e.content), ['가', '나', '다']);
    assert.strictEqual(await f.loreRowsSide('책', rows), 'after');
    T.book.entries[1].content = '직접 고침';
    assert.deepStrictEqual(await f.writeLoreRows('책', rows, 'before'), ['항목1']);
    assert.ok(T.book.entries[1].content === '직접 고침' && !T.book.entries[2] && T.book.entries[4].content === '새것');
    T.world = '다른 책';
    assert.strictEqual(f.loreRowsTo(cd, v, await f.loreStateOf({})).otherWorld, '책');
});

const AB = `
    const T = globalThis.__btT = { card: '새', tests: [], stopAt: 99, cd: null, chat: '원래' }; let running = false, verifying = null, stopRequested = false;
    const LOG = '', arr = x => Array.isArray(x) ? x : [], none = () => {}, console = { error: none, warn: none }, toastr = { info: none, warning: none, success: none };
    const char = { avatar: 'a' }, getCurrentCharacter = () => char, isOpenChar = () => true, btError = none, setStatus = none, notifyFinish = none, updateRunState = none, renderActiveStrip = none, renderAbPanel = none;
    const ctx = () => ({ getCurrentChatId: () => T.chat }), reopenChat = async () => {}, flushCardSaves = async () => true, recordCardVersion = async (c, cd) => cd;
    const loadCharData = async () => T.cd, saveCharData = async () => {}, VERIFY_MAX = 4, verifyCount = () => 2;
    const abChanges = async () => ({ items: T.why ? [] : [{ kind: 'field', label: '설명' }], now: { hash: '새' }, why: T.why || '' });
    const abRunsOn = (cd, s, st) => cd.runs.filter(r => r.eval && r.cardHash === st.hash);
    const setCardSide = async (i, side) => { T.card = side === 'before' ? '옛' : '새'; }, restoreAfterSide = async () => { T.card = '새'; return { put: 1, unknown: [] }; }, cardSideNow = async () => (T.card === '새' ? 'after' : 'before');
    const runVerifyTest = async (label) => { if (T.tests.length >= T.stopAt) return null; T.tests.push(T.card); const r = { id: 100 + T.tests.length, eval: { overall: 50 }, cardHash: T.card }; T.cd.runs.unshift(r); return r; };
    const publishAb = async (c, a, b, d, why) => { T.out = [b.length, d.length]; };`;

test('v4.37.0: 직접 비교는 모자란 만큼만 테스트하고, 끝나면 고친 카드가 들어 있음', async () => {
    const f = await load(['recoverAbSwap', 'runAbB'], AB);
    const T = globalThis.__btT;
    T.cd = { abBaselineId: 1, runs: [{ id: 1, script: ['안녕'], eval: { overall: 60 }, cardHash: '옛' }] };
    await f.runAbB();
    assert.deepStrictEqual([T.tests, T.out, T.card, T.cd.abSwap], [['옛', '새', '새'], [2, 2], '새', null]);
    await f.runAbB({ more: true });
    assert.deepStrictEqual([T.tests.slice(3), T.out], [['옛', '새'], [3, 3]]);
});

test('v4.37.0: 직접 비교가 중간에 끊겨도 고친 카드로 돌아오고, 다시 누르면 이어서 함', async () => {
    const f = await load(['recoverAbSwap', 'runAbB'], AB);
    const T = globalThis.__btT;
    T.cd = { abBaselineId: 1, runs: [{ id: 1, script: ['안녕'], eval: { overall: 60 }, cardHash: '옛' }] };
    T.stopAt = 0;
    await f.runAbB();
    assert.ok(T.card === '새' && T.cd.abSwap === null && !T.out);
    T.stopAt = 2;
    await f.runAbB();
    T.stopAt = 99;
    await f.runAbB();
    assert.deepStrictEqual([T.tests, T.out], [['옛', '새', '새'], [2, 2]]);
    T.why = '수정 전 카드를 몰라서'; T.cd.runs = [{ id: 1, script: ['안녕'], eval: null, cardHash: '옛' }]; T.tests = [];
    await f.runAbB();
    assert.deepStrictEqual([T.tests, T.out], [['새'], [0, 1]]); // no score to compare with: replies only
});
