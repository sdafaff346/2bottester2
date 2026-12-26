// v4.20.0: 수정 전·후 비교와 확정
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const STUBS = `const CRIT_FUN_GROUP = '재미·몰입'; 
var field, store, cur, plan, settings, during, seen, worlds, answer, asked;
var verifying = null, running = false, stopRequested = false;
const LOG = '', VERIFY_LABEL = {}, arr = x => Array.isArray(x) ? x : [];
const getCurrentCharacter = () => cur, getSettings = () => settings;
const loadCharData = async () => structuredClone(store), saveCharData = async (c, d) => { store = structuredClone(d); };
const editorProblem = () => '편집 화면', readField = () => field, writeField = (k, v) => { field = v; }, flushCardSaves = async () => true;
const loadWorld = async () => worlds, saveWorld = async (n, d) => { worlds = d; };
const ctx = () => ({ getCurrentChatId: () => 'c', POPUP_TYPE: { CONFIRM: 1 }, POPUP_RESULT: { AFFIRMATIVE: 1 }, callGenericPopup: async () => { asked++; return answer; } });
const none = () => {}, toastr = { success: none, warning: none, info: none, error: none }, btError = none;
const renderApplyLog = none, renderActiveStrip = none, renderAbCompare = none, renderFixReview = none, renderAbPanel = none, openFixReview = none, notifyFinish = none, updateRunState = none, renderRescue = none, setStatus = none, showVerifyResult = none, switchTab = none, scrollPanelTo = none, setMinimized = none;
var fixReviewId = null;
const CRIT_VERDICT = { pass: { v: 1 }, partial: { v: .5 }, fail: { v: 0 }, na: { v: null } };
const critHash = () => 's', critItems = cd => cd.criteria.items, critMethod = () => 'm', cardHashNow = () => field, cardFieldsNow = () => ({}), fieldsHash = () => 'h';
const withTimer = (t, p) => p, generateTestBatch = async (n, cd, o) => { seen.push('scene:' + o.criteria[0].id); return ['장면']; };
const quoteInReplies = () => null;
const runTest = async (n, o) => { seen.push(field + '|' + (o.script || ['x']).join(',')); if (during) during(); const crit = plan(field, o.script || ['x']); return crit && { id: seen.length, script: o.script || ['x'], replies: [field], eval: { overall: 80, fun: 70, crit, sheet: 's', method: 'm' } }; };
globalThis.VT = { set(o) { field = '새 글'; worlds = null; answer = 0; asked = 0; seen = []; during = null; cur = { avatar: 'a' }; settings = { evalMode: 'criteria', verifyRuns: 2, verifyRule: 'strict' }; plan = o.plan; if (o.during) during = o.during; if (o.worlds) worlds = o.worlds;
  store = { cardEpoch: 1, criteria: { items: [1, 2, 3, 4, 5, 6].map(i => ({ id: 'c' + i, text: '기준' + i, weight: i === 1 ? 3 : 1 })) }, runs: o.runs || [], applyLog: [{ id: 9, time: 5, kind: 'field', field: 'description', label: 'D', epochBefore: 0, before: '옛 글', after: '새 글', ...(o.item || {}), verify: { state: 'pending', target: { id: 'c5', text: '기준5' }, ...(o.verify || {}) } }] }; },
  field: v => { if (v !== undefined) field = v; return field; }, item: () => store.applyLog[0], log: () => store.applyLog, seen: () => seen, worlds: () => worlds, asked: () => asked };`;
const NAMES = ['VERIFY_MAX?', 'verifyCount?', 'verifyStateOf?', 'sameText?', 'cardSideNow?', 'setCardSide?', 'groupOf?', 'restoreAfterSide?', 'verifyTargets?', 'verifySide?', 'runVerifyTest', 'reopenChat?', 'decideFix?', 'critSide?', 'sideMove?', 'judgeFix?', 'FIX_REC_TEXT?', 'FIX_REC_LABEL?', 'pickCompareTurn?', 'changedSentences?', 'critRunDiff', 'baselineRunsFor', 'setVerifyState', 'verifySummaryText', 'openUnverified', 'mergeTokens?', 'tokenHunks?', 'mergeThree?', 'flipText?', 'flipKeys?', 'sameTarget?', 'isApplied?', 'laterChanges?', 'canRedo?', 'writeLoreEntry?', 'flipChange?', 'saveApplyLog?', 'refreshAfterFlip?', 'saidYes?', 'shortTime?', 'flipListHtml?', 'flipBusy?', 'flipOne?', 'flipApply?', 'undoApply', 'verifyApply', 'trimApplyLog?'];
const get = async (o) => { const f = await load(NAMES, STUBS); globalThis.VT.set(o); return [f, globalThis.VT]; };
const P = { c1: 'pass', c2: 'pass', c3: 'pass', c4: 'pass', c5: 'pass', c6: 'pass' };
const base = (crit) => [{ id: 1, time: 1, epoch: 0, script: ['x'], replies: ['옛'], eval: { overall: 80, fun: 70, crit, sheet: 's', method: 'm' } }];

test('v4.20.0: 고치려던 문제가 나아지면 확정을 추천하고, 저절로 정하지 않음', async () => {
    const [f, T] = await get({ runs: base({ ...P, c5: 'fail' }), plan: (t) => ({ ...P, c5: t === '새 글' ? 'pass' : 'fail' }) });
    await f.verifyApply(9);
    const v = T.item().verify;
    assert.deepStrictEqual([v.state, v.result?.rec, v.result?.code, T.field()], ['review', 'keep', 'fixed', '새 글']);
    assert.deepStrictEqual(T.seen(), ['옛 글|x', '새 글|x', '새 글|x']); // the earlier test is reused, one more on the old card
    await f.decideFix(9, true);
    assert.strictEqual(T.item().verify.state, 'confirmed');
});

test('v4.20.0: 상관없는 기준만 우연히 통과하면 효과 있다고 하지 않음', async () => {
    const [f, T] = await get({ runs: base({ ...P, c5: 'fail', c6: 'fail' }), plan: (t) => ({ ...P, c5: 'fail', c6: t === '새 글' ? 'pass' : 'fail' }) });
    await f.verifyApply(9);
    assert.deepStrictEqual([T.item().verify.state, T.item().verify.result?.code, T.field()], ['review', 'not-fixed', '새 글']);
    await f.decideFix(9, false);
    assert.deepStrictEqual([T.item().verify.state, !!T.item().undone, T.field()], ['undone', true, '옛 글']);
});

test('v4.20.0: 장면이 없으면 한 턴 넣고, 그래도 안 나오면 확인 못 함', async () => {
    const none = { ...P, c5: 'na' };
    let [f, T] = await get({ runs: base(none), plan: (t, s) => (s.includes('장면') ? { ...P, c5: t === '새 글' ? 'pass' : 'fail' } : none) });
    await f.verifyApply(9);
    assert.deepStrictEqual(T.seen(), ['scene:c5', '옛 글|x,장면', '옛 글|x,장면', '새 글|x,장면', '새 글|x,장면']);
    assert.strictEqual(T.item().verify.result?.code, 'fixed');
    [f, T] = await get({ runs: base(none), plan: () => none });
    await f.verifyApply(9);
    assert.deepStrictEqual([T.item().verify.result?.rec, T.item().verify.result?.code], ['look', 'untested']);
});

test('v4.20.0: 비교하는 동안 직접 고친 글을 지우지 않음', async () => {
    const [f, T] = await get({ runs: [...base(P), ...base(P)], plan: () => P, during: () => globalThis.VT.field('새 글과 내가 고친 글') });
    await f.verifyApply(9);
    assert.strictEqual(T.field(), '새 글과 내가 고친 글');
    const [g, U] = await get({ runs: base(P), plan: () => P, during: () => globalThis.VT.field('내가 고친 글') });
    await g.verifyApply(9);
    assert.deepStrictEqual([U.field(), U.item().verify.state], ['내가 고친 글', 'aborted']);
    await g.decideFix(9, false); // asks first; "no" changes nothing
    assert.deepStrictEqual([U.field(), U.asked(), U.item().undone], ['내가 고친 글', 1, undefined]);
});

test('v4.20.0: 다이어트는 나빠지지 않으면 확정 추천, 다른 중요 기준이 깨지면 되돌리기 추천', async () => {
    const [f, T] = await get({ runs: base(P), plan: () => P, verify: { target: undefined, goal: 'same' } });
    await f.verifyApply(9);
    assert.deepStrictEqual([T.item().verify.state, T.item().verify.result?.code], ['review', 'kept-same']);
    const [g, U] = await get({ runs: base({ ...P, c5: 'fail' }), plan: (t) => (t === '새 글' ? { ...P, c1: 'fail' } : { ...P, c5: 'fail' }) });
    await g.verifyApply(9);
    assert.deepStrictEqual([U.item().verify.result?.code, U.item().verify.result?.down.map(x => x.id)], ['key-broke', ['c1']]);
});

test('v4.20.0: 중간에 멈추면 수정 후 글로 돌아오고, 끝난 테스트부터 이어서 함', async () => {
    let left = 1;
    const [f, T] = await get({ runs: base({ ...P, c5: 'fail' }), plan: (t) => (left-- > 0 ? { ...P, c5: t === '새 글' ? 'pass' : 'fail' } : null) });
    await f.verifyApply(9);
    assert.deepStrictEqual([T.item().verify.state, T.field(), T.item().verify.a?.length], ['aborted', '새 글', 2]);
    left = 9;
    T.seen().length = 0;
    await f.verifyApply(9);
    assert.deepStrictEqual([T.seen(), T.item().verify.state], [['새 글|x', '새 글|x'], 'review']);
    await f.verifyApply(9, { more: true });
    assert.deepStrictEqual([T.item().verify.a.length, T.item().verify.b.length], [3, 3]);
});

test('v4.20.0: 새로고침으로 끊긴 비교는 멈춤으로 보고, 수정 전 글이 남아 있어도 확정하면 돌아옴', async () => {
    const [f, T] = await get({ plan: () => P });
    assert.strictEqual(f.verifyStateOf?.(T.item()), 'aborted');
    T.field('옛 글');
    await f.decideFix(9, true);
    assert.deepStrictEqual([T.field(), T.item().verify.state], ['새 글', 'accepted']);
});

test('v4.20.0: 새 로어북 항목은 잠깐 끄고 비교한 뒤 다시 켬', async () => {
    const on = [];
    const [f, T] = await get({ item: { kind: 'lore', world: 'w', uid: 0, before: undefined }, worlds: { entries: { 0: { uid: 0, content: '새 글', disable: false } } }, plan: () => { on.push(!globalThis.VT.worlds().entries[0].disable); return { ...P, c5: on.at(-1) ? 'pass' : 'fail' }; } });
    await f.verifyApply(9);
    assert.deepStrictEqual([on, T.worlds().entries[0].disable, T.item().verify.result?.rec], [[false, false, true, true], false, 'keep']);
});

test('v4.20.0: 고치려던 건 나아졌지만 ★★★ 기준이 흔들리면 한 번 더 테스트 추천', async () => {
    const f = await load(['critSide', 'sideMove', 'judgeFix'], 'const arr = x => Array.isArray(x) ? x : [], CRIT_VERDICT = { pass: { v: 1 }, partial: { v: .5 }, fail: { v: 0 } };');
    const run = (c1, c5) => ({ overall: 80, fun: 70, crit: { c1, c5 } });
    const items = [{ id: 'c1', text: '1', weight: 3 }, { id: 'c5', text: '5', weight: 1 }];
    const r = f.judgeFix({ target: 'c5', items, a: [run('pass', 'fail'), run('pass', 'fail')], b: [run('fail', 'pass'), run('pass', 'pass')] });
    assert.deepStrictEqual([r.rec, r.code, r.shaky.map(x => x.id)], ['more', 'shaky', ['c1']]);
});

test('v4.31.0: 한꺼번에 넣은 수정은 같이 바꿔 가며 비교하고, 같이 되돌림', async () => {
    const [f, T] = await get({ runs: [], item: { group: 1 }, verify: { targets: [{ id: 'c5', text: '기준5' }, { id: 'c6', text: '기준6' }], target: undefined },
        worlds: { entries: { 3: { content: '새 항목 글' } } }, plan: (t) => { const old = t === '옛 글'; seenLore.push([t, globalThis.VT.worlds().entries[3].content]); return { ...P, c5: old ? 'partial' : 'pass', c6: 'fail' }; } });
    const seenLore = [];
    T.log().push({ id: 8, time: 5, kind: 'lore-edit', world: 'w', uid: 3, label: 'L', before: '옛 항목 글', after: '새 항목 글', group: 1 });
    await f.verifyApply(9);
    assert.deepStrictEqual(seenLore, [['옛 글', '옛 항목 글'], ['옛 글', '옛 항목 글'], ['새 글', '새 항목 글'], ['새 글', '새 항목 글']]);
    assert.deepStrictEqual([T.item().verify.result?.code, T.item().verify.result?.targets.map(x => x.move)], ['some-fixed', [1, 0]]);
    await f.decideFix(9, false);
    assert.deepStrictEqual([T.field(), T.worlds().entries[3].content, T.log().every(x => x.undone), T.item().verify.state], ['옛 글', '옛 항목 글', true, 'undone']);
});
