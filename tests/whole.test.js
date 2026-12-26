// v4.12.0 카드 전체 검사: verdicts → scores (computed by the extension, not the model), quote checks, bundles.
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const NAMES = ['truncate', 'STOCK_RE', 'STOCK_NOT_RE?', 'isStockNote', 'cleanStockFix?', 'quoteKey', 'WHOLE_CHECKS', 'WHOLE_VERDICT', 'WHOLE_CROSS_LABEL', 'WHOLE_FUN_DEFAULT', 'WHOLE_LORE_CHARS', 'WHOLE_LORE_ENTRY',
    'WHOLE_BUNDLE_CHARS', 'wholePartScore', 'wholeResult', 'wholeBundles', 'wholeLoreSplit', 'wholeFunRules'];
const STUBS = `const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);
const getSettings = () => globalThis.__btWholeSettings || {};`;
const setSettings = (v) => { globalThis.__btWholeSettings = v; };
const get = () => load(NAMES, STUBS);

const PARTS = [
    { id: 'f:description', kind: 'field', label: 'Description', cost: 'perm', editable: true, text: '그는 칭찬을 들으면 귀가 빨개진다. 키가 크다. 키가 크다.' },
    { id: 'f:first_mes', kind: 'field', label: '첫 메시지', cost: 'once', editable: true, text: '"늦었네." 그가 문을 열었다.' },
    { id: 'l:book:3', kind: 'lore', label: '로어북: 학교', cost: 'lorek', editable: true, keys: ['학교'], text: '체육관은 2층에 있다.' },
];
const FUN = { own: false, rules: ['연출 지시가 있다', '첫 메시지가 상황 한가운데서 시작한다'] };

test('v4.12.0: 칸 점수는 판정으로 계산 (통과 1, 부분 0.5, 실패 0, 가중치)', async () => {
    const f = await get();
    // weights: role 2, canon 3, play 2, fun 2, clean 2 = 11
    assert.strictEqual(f.wholePartScore({ role: 'pass', canon: 'pass', play: 'pass', fun: 'pass', clean: 'pass' }), 100);
    assert.strictEqual(f.wholePartScore({ role: 'pass', canon: 'fail', play: 'pass', fun: 'pass', clean: 'pass' }), Math.round(8 / 11 * 100));
    assert.strictEqual(f.wholePartScore({ role: 'pass', canon: 'partial', play: 'na', fun: 'na', clean: 'na' }), Math.round(3.5 / 5 * 100));
    assert.strictEqual(f.wholePartScore({ role: 'na' }), null);
});

test('v4.12.0: 근거 인용이 카드에 없는 감점은 버림, 있는 감점은 반영', async () => {
    const f = await get();
    const raw = {
        summary: '요약',
        parts: [
            { id: 'f:description', checks: [
                { c: 'role', v: 'pass' },
                { c: 'canon', v: 'fail', quote: '그는 원래 키가 작다', why: '지어낸 인용' },
                { c: 'play', v: 'pass' }, { c: 'fun', v: 'pass' },
                { c: 'clean', v: 'partial', quote: '키가 크다. 키가 크다', why: '같은 말 반복' },
            ] },
            { id: 'f:first_mes', checks: [{ c: 'role', v: 'pass' }, { c: 'canon', v: 'na' }, { c: 'play', v: 'pass' }, { c: 'fun', v: 'fail', missing: true, why: '훅 없음' }, { c: 'clean', v: 'pass' }] },
            { id: 'nope', checks: [{ c: 'role', v: 'fail', quote: 'x' }] },
        ],
        fun_rules: [{ n: 1, v: 'pass', quote: '귀가 빨개진다' }, { n: 2, v: 'pass', quote: '지어낸 문장입니다' }],
        cross: [{ type: 'overlap', parts: ['f:description', 'zz'], detail: '키 설명이 겹쳐요' }, { type: 'weird', detail: 'x' }],
        plan: [{ id: 'f:first_mes', priority: 'low', what: '훅 넣기' }, { id: 'ghost', priority: 'high', what: '새 항목' }],
    };
    const r = f.wholeResult(PARTS, raw, FUN);
    assert.strictEqual(r.parts.length, 2, '모르는 칸 id는 빠짐');
    const desc = r.parts.find(p => p.id === 'f:description');
    const canon = desc.checks.find(c => c.id === 'canon');
    assert.strictEqual(canon.v, 'na'); assert.ok(canon.dropped);
    assert.strictEqual(desc.checks.find(c => c.id === 'clean').v, 'partial');
    assert.strictEqual(desc.score, Math.round((2 + 2 + 2 + 1) / 8 * 100)); // canon dropped → weight 8
    const fm = r.parts.find(p => p.id === 'f:first_mes');
    assert.strictEqual(fm.checks.find(c => c.id === 'fun').v, 'fail', '빠진 내용(missing) 감점은 인용 없이도 남음');
    assert.strictEqual(fm.score, Math.round(6 / 8 * 100));
    // overall: Description(perm, ×2) + 첫 메시지(once, ×1)
    assert.strictEqual(r.overall, Math.round((desc.score * 2 + fm.score) / 3));
    // fun: rule 1 pass with real quote, rule 2 "pass" with a made-up quote → na
    assert.deepStrictEqual(r.fun.map(x => x.v), ['pass', 'na']);
    assert.strictEqual(r.funScore, 100);
    assert.strictEqual(r.cross.length, 1); assert.deepStrictEqual(r.cross[0].parts, ['f:description']);
    assert.strictEqual(r.plan[0].id, 'new_lore', 'high가 먼저, 모르는 id는 새 로어북');
    const passWithNote = f.wholeResult(PARTS, { parts: [{ id: 'f:first_mes', checks: [{ c: 'role', v: 'pass', why: '불평', quote: '늦었네', missing: true }] }] }, FUN).parts[0].checks[0];
    assert.deepStrictEqual([passWithNote.why, passWithNote.quote, passWithNote.missing], ['', '', false], '통과에는 이유·인용을 안 보여 줌');
});

test('v4.12.0: 고칠 칸은 글자 수로 묶음을 나눔', async () => {
    const f = await get();
    const big = (id, n) => ({ id, text: 'a'.repeat(n) });
    const b = f.wholeBundles([big('a', 5000), big('b', 3000), big('c', 2000), big('d', 100)]);
    assert.deepStrictEqual(b.map(x => x.map(p => p.id)), [['a', 'b'], ['c', 'd']]);
    assert.strictEqual(f.wholeBundles([big('x', 30000)]).length, 1, '큰 칸 하나는 그대로 한 묶음');
});

test('v4.12.0: 로어북은 상시 항목부터 보내고 넘치면 이름만', async () => {
    const f = await get();
    const lore = (id, cost, n) => ({ id, kind: 'lore', cost, label: `로어북: ${id}`, text: 'x'.repeat(n) });
    const parts = [...Array.from({ length: 12 }, (_, i) => lore(`k${i}`, 'lorek', 3500)), lore('c1', 'lorec', 3500)];
    const { sent, skipped } = f.wholeLoreSplit(parts);
    assert.strictEqual(sent[0].id, 'c1');
    assert.ok(skipped.length && sent.length * 3500 <= f.WHOLE_LORE_CHARS);
    assert.strictEqual(sent.length + skipped.length, 13);
});

test('v4.12.0: 재미 규칙은 저장한 기준 스타일, 없으면 공통 원칙', async () => {
    const f = await get();
    setSettings({ funReference: '' });
    assert.strictEqual(f.wholeFunRules().own, false);
    setSettings({ funReference: '(가나 기준)\n- 성격을 몸짓으로 보여 준다\n- 모드가 바뀌면 머리를 묶는다\n2. 별명은 친해져야 부른다' });
    const r = f.wholeFunRules();
    assert.strictEqual(r.own, true);
    assert.deepStrictEqual(r.rules, ['성격을 몸짓으로 보여 준다', '모드가 바뀌면 머리를 묶는다', '별명은 친해져야 부른다']);
});
