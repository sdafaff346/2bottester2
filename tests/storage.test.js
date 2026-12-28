// v4.11.1: a long job saving an old copy must not undo hand edits made meanwhile (saveCharData hand keys).
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const STUBS = `const sleep = () => {}; const charNames = new Map(); const STORE_PREFIX = 'bot_tester::'; const LOG = ''; const mem = new Map(); globalThis.__btMem = mem;
const SillyTavern = { libs: { localforage: {
    getItem: async k => (mem.has(k) ? structuredClone(mem.get(k)) : null),
    setItem: async (k, v) => { await new Promise(r => setTimeout(r, 2)); mem.set(k, structuredClone(v)); },
} } };
const getSettings = () => ({ backupOn: false }); const restoreOnce = async () => {}; const scheduleBackup = () => {};
const btError = (e) => { throw new Error(e); };`;
const get = () => load(['emptyCharData', 'charKey', 'loadCharData', 'HAND_KEYS?', 'handSaved?', 'rememberFields?', 'saveQueues?', 'writeCharData?', 'saveCharData'], STUBS);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const CH = { avatar: 'a.png' };
const stored = () => globalThis.__btMem.get('bot_tester::a.png');

test('작업 결과와 작업 중에 직접 고친 원작 자료·표시가 둘 다 남음', async () => {
    const f = await get();
    await f.saveCharData(CH, Object.assign(f.emptyCharData(), { refText: 'old' }));
    const job = await f.loadCharData(CH); await sleep(5);
    const u = await f.loadCharData(CH); u.refText = 'new'; u.caehBase = '방향';
    await f.saveCharData(CH, u, { hand: ['refText', 'caehBase'] });
    const m = await f.loadCharData(CH); m.marks = { c1: { 3: { kind: 'bad' } } };
    await f.saveCharData(CH, m, { hand: ['marks'] });
    await sleep(5); job.history = [{ score: 80 }]; await f.saveCharData(CH, job);
    const s = stored();
    assert.strictEqual(s.refText, 'new');
    assert.strictEqual(s.caehBase, '방향');
    assert.strictEqual(s.marks.c1[3].kind, 'bad');
    assert.strictEqual(s.history[0].score, 80);
    assert.ok(!('_loadedAt' in s));
});

test('일부러 바꾼 칸(요약한 원작 자료)은 더 오래된 작업이 되돌리지 않음', async () => {
    const f = await get();
    await f.saveCharData(CH, Object.assign(f.emptyCharData(), { refText: '원문' }));
    const job = await f.loadCharData(CH); await sleep(5);
    const d = await f.loadCharData(CH); d.refBackup = d.refText; d.refText = '요약본';
    await f.saveCharData(CH, d, { hand: ['refText', 'refBackup'] });
    await sleep(5); job.doctor = { x: 1 }; await f.saveCharData(CH, job);
    assert.strictEqual(stored().refText, '요약본');
    assert.strictEqual(stored().refBackup, '원문');
    assert.deepStrictEqual(stored().doctor, { x: 1 });
});

test('지운 표시는 오래된 작업이 되살리지 않음, 나중에 불러온 작업은 그대로 저장', async () => {
    const f = await get();
    await f.saveCharData(CH, Object.assign(f.emptyCharData(), { marks: { c1: { 1: { kind: 'good' } } } }));
    const job = await f.loadCharData(CH); await sleep(5);
    const c = await f.loadCharData(CH); delete c.marks.c1; await f.saveCharData(CH, c, { hand: ['marks'] });
    await sleep(5); await f.saveCharData(CH, job);
    assert.ok(!stored().marks.c1);
    const fresh = await f.loadCharData(CH); fresh.history = [{ score: 1 }]; await f.saveCharData(CH, fresh);
    assert.strictEqual(stored().history.length, 1);
});

test('v4.35.1: 저장소를 못 읽었을 때 빈 자료로 덮어쓰지 않음', async () => {
    const f = await load(['emptyCharData', 'charKey', 'loadCharData', 'HAND_KEYS?', 'handSaved?', 'rememberFields?', 'saveQueues?', 'writeCharData?', 'saveCharData'],
        STUBS.replace('getItem: async k => (', 'getItem: async k => (globalThis.__btBroken-- > 0 ? Promise.reject(new Error("busy")) : ')
            .replace('throw new Error(e);', 'globalThis.__btErr = e;'));
    globalThis.__btBroken = 0;
    await f.saveCharData(CH, Object.assign(f.emptyCharData(), { refText: '소중한 자료' }));
    globalThis.__btBroken = 1;
    assert.strictEqual((await f.loadCharData(CH)).refText, '소중한 자료', '한 번 실패하면 다시 읽음');
    globalThis.__btBroken = 2;
    const d = await f.loadCharData(CH); d.history = [{ score: 1 }];
    globalThis.__btErr = '';
    await f.saveCharData(CH, d);
    assert.strictEqual(stored().refText, '소중한 자료');
    assert.ok(/저장하지 않았어요/.test(globalThis.__btErr));
});

test('v4.35.1: 작업하는 동안 바꾼 다른 칸(기준표 체크·원작 비교)도 남고, 작업 결과도 남음', async () => {
    const f = await get();
    await f.saveCharData(CH, Object.assign(f.emptyCharData(), { criteria: { items: [{ id: 1, on: true }] }, canonCompare: { n: 1 } }));
    const job = await f.loadCharData(CH);
    const u = await f.loadCharData(CH); u.criteria.items[0].on = false; u.canonCompare.n = 2; await f.saveCharData(CH, u);
    job.history = [{ score: 80 }]; await f.saveCharData(CH, job);
    assert.strictEqual(stored().criteria.items[0].on, false);
    assert.strictEqual(stored().canonCompare.n, 2);
    assert.strictEqual(stored().history[0].score, 80);
    job.criteria = { items: [{ id: 2, on: true }] }; await f.saveCharData(CH, job); // the same copy again, changed on purpose
    assert.strictEqual(stored().criteria.items[0].id, 2);
    assert.ok(!('_was' in stored()));
});

test('v4.35.1: 동시에 저장해도 서로의 칸을 지우지 않음', async () => {
    const f = await get();
    await f.saveCharData(CH, f.emptyCharData());
    const [a, b] = [await f.loadCharData(CH), await f.loadCharData(CH)];
    a.workTitle = 'A'; b.voiceMember = 'B';
    await Promise.all([f.saveCharData(CH, a), f.saveCharData(CH, b)]);
    assert.deepStrictEqual([stored().workTitle, stored().voiceMember], ['A', 'B']);
});
