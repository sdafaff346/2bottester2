// v4.39.0 첫 메시지 원작 비교, 로어북 AI 검사의 60개 한도
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const STUBS = `const arr = (x) => (Array.isArray(x) ? x : []);
const together = async (label, jobs) => Promise.all(jobs.map(async j => { try { return { v: await j() }; } catch (e) { return { e }; } }));`;
const get = () => load(['quoteKey', 'GREET_ASPECTS', 'checkGreetCanon', 'LORE_ASK_COUNT', 'LORE_ASK_CHARS', 'LORE_ASK_CALLS', 'LORE_ASK_EACH', 'loreAskId', 'loreAskGroups', 'loreAskText', 'loreAskTodo',
    'askLoreGroups', 'loreAskScore', 'joinLoreAsk', 'loreForChat'], STUBS);
const entries = (n, len = 100) => Array.from({ length: n }, (_, i) => ({ book: 'b', uid: i, name: 'e' + i, content: '글'.repeat(len) }));

test('첫 메시지: 원작 감점은 자료에 진짜 있는 문장이 있을 때만 남고, 그 때문에만 쓴 고친 글도 뺌', async () => {
    const f = await get();
    const g = (source, scene = 'ok') => ({ idx: 0, paste: '고친 글', fix_note: '고치기', aspects: { scene: { r: scene }, canon: { r: 'bad', note: '반말', quote: '안녕', source } } });
    const ref = '도윤은 선배에게 존댓말을 쓴다.';
    const [a, b, c] = f.checkGreetCanon([g('선배에게 존댓말을 쓴다'), g('지어낸 근거 문장'), g('', 'bad')], ref);
    assert.deepStrictEqual([a.aspects.canon.r, a.paste], ['bad', '고친 글']);
    assert.deepStrictEqual([b.aspects.canon.r, b.paste, b.fix_note], ['na', '', '']);
    assert.deepStrictEqual([c.aspects.canon.r, c.paste], ['na', '고친 글']);
    assert.deepStrictEqual(f.checkGreetCanon([{ idx: 0, aspects: { canon: { r: 'ok' } } }, { idx: 1 }], ref).length, 2);
});

test('로어북 점검: 항목을 빠짐없이 고르게 나누고, 한 묶음은 60개·3만 자를 안 넘음', async () => {
    const f = await get();
    assert.strictEqual(f.loreAskGroups(entries(60)).length, 1);
    const g = f.loreAskGroups(entries(130));
    assert.deepStrictEqual(g.map(x => x.length), [44, 44, 42]);
    assert.strictEqual(new Set(g.flat()).size, 130);
    const long = f.loreAskGroups(entries(25, 9000));
    assert.ok(long.length >= 3 && long.every(x => x.length * 3080 <= 30000) && long.flat().length === 25);
    assert.ok(f.loreAskText({ content: '글'.repeat(3001) }).includes('leave "paste" empty') && !f.loreAskText({ content: '글' }).includes('paste'));
});

test('로어북 점검: 실패한 묶음과 넘친 항목은 남고, 이어서 하면 합쳐짐', async () => {
    const f = await get();
    const all = entries(300);
    let n = 0;
    const got = await f.askLoreGroups(f.loreAskTodo(all, null), { label: '', ask: async (g) => { if (++n === 2) throw new Error('끊김'); return { score: 80, summary: '요약' + n, issues: [g[0].name] }; } });
    assert.deepStrictEqual([n, got.parts.length, got.left.length, got.failed], [4, 3, 120, 1]);
    const one = f.joinLoreAsk(null, got, ['issues']);
    assert.deepStrictEqual([one.n, one.result.score, one.result.issues.length], [180, 80, 3]);
    const todo = f.loreAskTodo(all, one);
    assert.strictEqual(todo.length, 120);
    const two = f.joinLoreAsk(one, await f.askLoreGroups(todo, { label: '', ask: async () => ({ score: 30, issues: ['x'] }) }), ['issues']);
    assert.deepStrictEqual([two.n, two.left.length, two.result.score, two.result.issues.length], [300, 0, 60, 5]);
    await assert.rejects(f.askLoreGroups(all, { label: '', ask: async () => { throw new Error('끊김'); } }), /끊김/);
    assert.strictEqual(f.loreAskScore([{ n: 3, score: null }]), null);
});

test('로어북 기준 채팅 검사: 이 대화에서 켜진 항목부터 넣고, 빠진 개수를 셈', async () => {
    const f = await get();
    const all = entries(100);
    const r = f.loreForChat(all, all.map((_, i) => (i >= 90 ? 3 : 0)));
    assert.strictEqual(r.list.length, 60);
    assert.ok(all.slice(90).every(e => r.list.includes(e)));
    assert.deepStrictEqual([r.firedLeft, r.quietLeft], [0, 40]);
    assert.strictEqual(f.loreForChat(all, all.map(() => 1)).firedLeft, 40);
});
