// v4.31.0: 고칠 것 한꺼번에 넣기, 긴 답장 채점
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const BASE = 'const arr = x => Array.isArray(x) ? x.filter(y => y !== null && y !== undefined) : [];';

test('v4.31.0: 긴 답장도 끝까지 채점하고, 자리가 모자랄 때만 가운데를 줄임', async () => {
    const f = await load(['CHAT_LOG_CHARS', 'CHAT_MSG_MIN', 'msgCap', 'clipMiddle', 'evalLine'], '');
    const line = (n, cap) => f.evalLine({ idx: 3, m: { is_user: false, name: '가람', mes: `${'가'.repeat(n)}끝말` } }, cap);
    assert.strictEqual(f.msgCap([2600, 100, 4000]), Infinity);
    assert.ok(line(2600, f.msgCap([2602])).endsWith('끝말') && !line(2600, Infinity).includes('left out'));
    const cap = f.msgCap([100, 40000, 50000]); // the short one leaves its room to the long ones
    assert.strictEqual(cap, 29950);
    assert.ok(line(50000, cap).endsWith('끝말') && line(50000, cap).includes('left out'));
    assert.strictEqual(f.msgCap(Array(200).fill(3000)), f.CHAT_MSG_MIN);
});

test('v4.31.0: 카드 문장 찾기는 이름과 매크로, 줄바꿈, 따옴표 차이를 넘김', async () => {
    const f = await load(['cardSpot'], BASE);
    const at = (t, q) => { const h = f.cardSpot(t, q, { char: '한 가람', user: '유나' }); return h && t.slice(h.at, h.at + h.len); };
    assert.strictEqual(at('A. {{char}} talks  to {{user}}.\nB', '한 가람 talks to 유나.'), '{{char}} talks  to {{user}}.');
    assert.strictEqual(at('그는 “싫어 (진짜)”라고 해요', '"싫어 (진짜)"'), '“싫어 (진짜)”');
    assert.strictEqual(at('없는 글', '다른 글'), null);
});

test('v4.31.0: 고치기는 정한 문장만 바꾸고 나머지는 한 글자도 안 바꿈', async () => {
    const f = await load(['cardSpot', 'applyEdits'], BASE);
    const text = '# 말투\n- 존댓말을 쓴다\n- 짧게 말한다\n\n# 성격\n조용하다. 화를 잘 낸다.';
    const r = f.applyEdits(text, [
        { how: 'replace', before: '- 존댓말을 쓴다', after: '- 선배에게만 존댓말을 쓴다 ($& $1)' },
        { how: 'insert', before: '- 짧게 말한다', after: '- 칭찬받으면 딴청을 부린다' },
        { how: 'replace', before: '화를 잘 낸다.', after: '' },
        { how: 'replace', before: '없는 문장', after: 'x' },
        { how: 'append', before: '', after: '끝 문장' },
    ]);
    assert.strictEqual(r.text, '# 말투\n- 선배에게만 존댓말을 쓴다 ($& $1)\n- 짧게 말한다\n- 칭찬받으면 딴청을 부린다\n\n# 성격\n조용하다.\n끝 문장');
    assert.deepStrictEqual(r.missed.map(x => x.before), ['없는 문장']);
    assert.strictEqual(f.applyEdits('가\n나\n다', [{ how: 'replace', before: '나', after: '' }]).text, '가\n다');
});

test('v4.31.0: AI 계획은 카드에 진짜 있는 문장만 믿고, 못 찾은 것은 체크를 풀어 둠', async () => {
    const f = await load(['truncate', 'cardSpot', 'APPLY_FIELDS', 'normalizeField', 'splitLoreKeys', 'aiKeyList?', 'readFixPlan'], BASE);
    const o = { rows: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }, { id: 'c', text: 'C' }], texts: { description: '존댓말을 쓴다', mes_example: '' }, lore: [{ id: 2, book: 'w', uid: 7, name: '학교', before: '모두 친하다' }], canAdd: true };
    const r = f.readFixPlan({ edits: [
        { ids: ['a', 'zz'], where: 'description', how: 'replace', before: '존댓말을 쓴다', after: '반말을 쓴다' },
        { ids: ['a'], where: 'mes_example', how: 'replace', before: '지어낸 문장', after: '새 대사' },
        { ids: ['b'], where: 'lore#2', how: 'replace', before: '모두 친하다', after: '서먹하다' },
        { ids: ['b'], where: 'lore#9', how: 'append', before: '', after: '없는 항목' },
        { ids: ['zz'], where: 'description', how: 'append', before: '', after: '모르는 기준' },
        { ids: ['b'], where: 'lore_new', after: '매점', name: '매점', keys: ['매점', ''] },
    ], skipped: [{ id: 'c', why: '모델 문제' }] }, o);
    assert.deepStrictEqual(r.edits.map(e => [e.kind, e.how, e.on, e.uid ?? e.field ?? e.keys.join()]), [['field', 'replace', true, 'description'], ['field', 'append', false, 'mes_example'], ['lore-edit', 'replace', true, 7], ['lore', 'new', true, '매점']]);
    assert.deepStrictEqual(r.skipped, [{ id: 'c', text: 'C', why: '모델 문제' }]);
    assert.strictEqual(f.readFixPlan({ edits: [{ ids: ['a'], where: 'lore_new', after: 'x', keys: ['x'] }] }, { ...o, canAdd: false }).edits.length, 0);
});

test('v4.31.0: 짧은 문장이 빠져도 알림', async () => {
    const f = await load(['dedupNorm', 'droppedLines'], BASE);
    assert.deepStrictEqual(f.droppedLines('- 반말을 쓴다\n- 고양이 셋\n---', '- 고양이 셋\n- 동생에게도 반말을 쓴다고 한다'), ['- 반말을 쓴다']);
    assert.deepStrictEqual(f.droppedLines('- 반말을 쓴다', '- 존댓말을 쓴다', [{ before: '- 반말을 쓴다', after: '- 존댓말을 쓴다' }]), []);
});

test('v4.31.0: 부분 → 통과가 두 번 다 나오면 나아진 것, 여러 개는 하나씩 셈', async () => {
    const f = await load(['critSide', 'sideMove', 'judgeFix'], `${BASE} const CRIT_VERDICT = { pass: { v: 1 }, partial: { v: .5 }, fail: { v: 0 } };`);
    const run = (c) => ({ overall: 80, fun: 70, crit: c });
    const items = ['x', 'y', 'z'].map(id => ({ id, text: id, weight: 1 }));
    const judge = (targets, a, b) => { const r = f.judgeFix({ targets, items, a: a.map(run), b: b.map(run) }); return [r.rec, r.code]; };
    assert.deepStrictEqual(judge(['x'], [{ x: 'partial' }, { x: 'partial' }], [{ x: 'pass' }, { x: 'pass' }]), ['keep', 'fixed']);
    assert.deepStrictEqual(judge(['x'], [{ x: 'partial' }, { x: 'partial' }], [{ x: 'pass' }, { x: 'partial' }]), ['more', 'unclear']);
    // a criterion nobody tried to fix still needs a bigger change
    assert.deepStrictEqual(f.judgeFix({ targets: ['x'], items, a: [run({ x: 'fail', y: 'pass' }), run({ x: 'fail', y: 'pass' })], b: [run({ x: 'pass', y: 'partial' }), run({ x: 'pass', y: 'partial' })] }).down, []);
    const bad = { x: 'fail', y: 'fail', z: 'fail' };
    assert.deepStrictEqual(judge(['x', 'y', 'z'], [bad, bad], [{ ...bad, x: 'pass' }, { ...bad, x: 'pass' }]), ['keep', 'some-fixed']);
    assert.deepStrictEqual(judge(['x', 'y', 'z'], [bad, bad], [bad, bad]), ['revert', 'not-fixed']);
    assert.deepStrictEqual(judge(['x', 'y'], [{ x: 'na', y: 'na' }, {}], [{}, {}]), ['look', 'untested']);
    assert.deepStrictEqual(judge(['x', 'y'], [{ x: 'pass', y: 'fail' }, { x: 'pass', y: 'fail' }], [{ x: 'fail', y: 'fail' }, { x: 'fail', y: 'fail' }]), ['revert', 'target-worse']);
});

test('v4.31.0: 넣은 것만 “넣었어요”, 되돌리면 풀림', async () => {
    const f = await load(['isApplied', 'fixedCrits'], BASE);
    const log = [{ time: 9, crits: [{ id: 'a' }] }, { time: 9, undone: 1, crits: [{ id: 'b' }] }, { time: 1, crits: [{ id: 'c' }] }, { time: 9, verify: { target: { id: 'd' } } }, { time: 9 }];
    assert.deepStrictEqual([...f.fixedCrits({ applyLog: log }, 5)], ['a', 'd']);
});

test('v4.31.0: 여러 칸과 로어북에 넣고, 기록은 한 묶음, 비교 정보는 하나에만', async () => {
    const f = await load(['cardSpot', 'applyEdits', 'commitEdits'], `${BASE}
        const LOG = '', APPLY_FIELDS = { description: { label: 'D' }, scenario: { label: 'S' } };
        var fields = { description: '존댓말', scenario: '학교' }, worlds = { entries: { 7: { content: '모두 친하다' } } }, logs = [], verified = 0, fail = false;
        globalThis.FP = { get fields() { return fields; }, get worlds() { return worlds; }, get logs() { return logs; }, get verified() { return verified; }, fail() { fail = true; } };
        const none = () => {}, toastr = { success: none, warning: none }, setStatus = none, ctx = () => ({});
        const quoteNames = () => ({}), loadCharData = async () => ({ cardEpoch: 3 }), cardHashNow = () => 'h', cardFieldsNow = () => ({ ...fields }), editorProblem = () => '';
        const readField = k => fields[k], writeField = (k, v) => { fields[k] = v; }, flushCardSaves = async () => true, sameText = (a, b) => a === b;
        const loadWorld = async () => { if (fail) throw new Error('로어북 오류'); return structuredClone(worlds); }, saveWorld = async (n, d) => { worlds = d; };
        const logApply = async (c, x) => { logs.push(x); return logs.length; }, recordCardVersion = none, loreStateOf = async () => null, legacyOnChatChanged = none, verifyApply = async (id) => { verified = id; };`);
    const rows = [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }];
    const edits = [
        { ids: ['a'], kind: 'field', field: 'description', how: 'replace', before: '존댓말', after: '반말' },
        { ids: ['b'], kind: 'field', field: 'scenario', how: 'append', before: '', after: '비 온다' },
        { ids: ['b'], kind: 'lore-edit', world: 'w', uid: 7, name: '친구', how: 'replace', before: '모두 친하다', after: '서먹하다' },
    ];
    await f.commitEdits({}, edits, rows, true);
    const T = globalThis.FP;
    assert.deepStrictEqual([T.fields.description, T.fields.scenario, T.worlds.entries[7].content], ['반말', '학교\n비 온다', '서먹하다']);
    assert.deepStrictEqual([T.logs.length, new Set(T.logs.map(x => x.group)).size, T.logs.filter(x => x.verify).length, T.verified], [3, 1, 1, 3]);
    assert.deepStrictEqual([T.logs[2].kind, T.logs[2].verify.state, T.logs[2].verify.targets.map(x => x.id)], ['field', 'pending', ['a', 'b']]);
    // a lorebook that fails halfway: what is already in the card is in the log, and no comparison starts
    T.logs.length = 0; T.fail();
    await assert.rejects(f.commitEdits({}, [{ ...edits[0], before: '반말', after: '사투리' }, edits[2]], rows, true), /1군데만 넣고 멈췄어요/);
    assert.deepStrictEqual([T.logs.length, T.logs[0].verify.state, T.verified], [1, 'unverified', 3]);
});
