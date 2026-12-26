// v4.22.0 적용 기록: 하나만 되돌리기, 다시 적용, 여기까지 되돌리기
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const STUBS = `var field, store, cur, worlds, answers, asked, verifying = null, running = false, fail = false;
const LOG = '', arr = x => Array.isArray(x) ? x : [], none = () => {};
const getCurrentCharacter = () => cur, loadCharData = async () => structuredClone(store), saveCharData = async (c, d) => { store = structuredClone(d); };
const editorProblem = () => '편집 화면', editorBelongsTo = () => true, readField = () => field, writeField = (k, v) => { field = v; }, flushCardSaves = async () => !fail;
const loadWorld = async () => structuredClone(worlds), saveWorld = async (n, d) => { worlds = structuredClone(d); };
const addLoreEntry = async (w, o) => { const uid = Math.max(-1, ...Object.keys(worlds.entries).map(Number)) + 1; worlds.entries[uid] = { ...(o.restore || { key: o.keys, content: o.content }), uid }; return uid; };
const removeLoreEntry = async (w, uid) => { const had = !!worlds.entries[uid]; delete worlds.entries[uid]; return had; };
const ctx = () => ({ POPUP_TYPE: { CONFIRM: 1 }, POPUP_RESULT: { AFFIRMATIVE: 1 }, callGenericPopup: async (h) => { asked.push(h); return answers.shift() ? 1 : 0; } });
const said = [], toastr = { success: x => said.push(x), warning: x => said.push(x), info: x => said.push(x), error: none }, btError = x => said.push(x);
const renderApplyLog = none, renderActiveStrip = none, renderFixReview = none, renderRescue = none, runDoctorLocal = none, recordCardVersion = async () => {}, escapeHtml = x => String(x), console = { error: none, warn: none };
const logApply = async (c, x) => { store.applyLog.unshift({ id: 99, time: 9, ...x }); };
globalThis.UT = { set(text, log, o = {}) { field = text; fail = false; cur = { avatar: 'a' }; store = { applyLog: log.map(x => ({ time: x.id, label: 'D' + x.id, kind: 'field', field: 'description', ...x })) }; worlds = o.worlds || null; answers = o.answers || []; asked = []; said.length = 0; },
  type: v => { field = v; }, field: () => field, fail: v => { fail = v; }, log: () => store.applyLog, get: id => store.applyLog.find(x => x.id === id), worlds: () => worlds, asked: () => asked, said: () => said };`;
const NAMES = ['sameText', 'mergeTokens?', 'tokenHunks?', 'mergeThree?', 'flipText?', 'flipKeys?', 'sameTarget?', 'isApplied?', 'laterChanges?', 'canRedo?', 'writeLoreEntry?', 'flipChange?', 'placeNow?', 'placeWrite?', 'placeFlip?', 'LORE_AT_DEPTH?', 'saveApplyLog?', 'refreshAfterFlip?', 'saidYes?', 'shortTime?', 'flipListHtml?', 'flipBusy?', 'flipOne?', 'flipApply?', 'undoApply', 'undoMany?', 'undoUpTo?', 'trimApplyLog?', 'reapplyItem?'];
const get = async (...a) => { const f = await load(NAMES, STUBS); globalThis.UT.set(...a); return [f, globalThis.UT]; };

const T0 = '키가 크다. 단 것을 좋아한다.\n느긋하다.';
const T1 = '키가 아주 크다. 단 것을 좋아한다.\n느긋하다.';
const T2 = `${T1}\n\n화나면 말이 짧아진다.`;
const two = () => [{ id: 2, before: T1, after: T2 }, { id: 1, before: T0, after: T1 }];

test('v4.22.0: 앞 수정만 되돌려도 뒤 수정과 직접 고친 문장은 남음', async () => {
    const [f, T] = await get(`${T2}\n직접 쓴 줄.`, two());
    assert.strictEqual(await f.undoApply(1), true);
    assert.strictEqual(T.field(), `${T0}\n\n화나면 말이 짧아진다.\n직접 쓴 줄.`);
    assert.deepStrictEqual([!!T.get(1).undone, !!T.get(2).undone, T.asked().length], [true, false, 0]);
    await f.undoApply(2);
    assert.strictEqual(T.field().trim(), `${T0}\n직접 쓴 줄.`);
});

test('v4.22.0: 되돌린 수정은 검증 안 한 것도 다시 적용되고, 그사이 쓴 글은 남음', async () => {
    const [f, T] = await get(T2, two());
    await f.undoApply(1);
    T.type(`${T.field()}\n새 줄.`);
    assert.strictEqual(await f.flipApply(1, { redo: true }), true);
    assert.strictEqual(T.field(), `${T2}\n새 줄.`);
    assert.ok(!T.get(1).undone);
});

test('v4.22.0: 같은 문장을 또 고쳤으면 묻고 뒤 수정까지 같이, 그만두면 그대로', async () => {
    const log = () => [{ id: 2, before: 'A 둘. B.', after: 'A 셋. B.' }, { id: 1, before: 'A 하나. B.', after: 'A 둘. B.' }];
    let [f, T] = await get('A 셋. B.', log(), { answers: [0] });
    assert.strictEqual(await f.undoApply(1), false);
    assert.deepStrictEqual([T.field(), !!T.get(1).undone, T.asked().length], ['A 셋. B.', false, 1]);
    [f, T] = await get('A 셋. B.', log(), { answers: [1] });
    assert.strictEqual(await f.undoApply(1), true);
    assert.deepStrictEqual([T.field(), !!T.get(1).undone, !!T.get(2).undone], ['A 하나. B.', true, true]);
});

test('v4.22.0: 직접 고친 문장과 섞이면 묻고, 통째로 바꿀 때 지금 글을 보관', async () => {
    const [f, T] = await get('A 손으로. B.', [{ id: 1, before: 'A 하나. B.', after: 'A 둘. B.' }], { answers: [1] });
    await f.undoApply(1);
    assert.strictEqual(T.field(), 'A 하나. B.');
    assert.deepStrictEqual([T.get(99).before, T.get(99).keepsake], ['A 손으로. B.', true]);
    assert.deepStrictEqual(f.laterChanges(T.log(), T.get(1)), []); // 보관한 글은 되돌릴 수정이 아님
    await f.undoApply(99);
    assert.strictEqual(T.field(), 'A 손으로. B.');
});

test('v4.22.0: 저장이 안 됐으면 되돌렸다고 하지 않고, 다시 누르면 됨', async () => {
    const [f, T] = await get(T1, [{ id: 1, before: T0, after: T1 }]);
    T.fail(true);
    assert.strictEqual(await f.undoApply(1), false);
    assert.ok(!T.get(1).undone);
    T.fail(false);
    assert.strictEqual(await f.undoApply(1), true);
    assert.deepStrictEqual([T.field(), !!T.get(1).undone], [T0, true]);
});

test('v4.22.0: 로어북 내용·키워드도 그 수정만 빠짐', async () => {
    const worlds = { entries: { 0: { uid: 0, key: ['검', '칼', '손으로'], content: '새 설명. 직접 쓴 말.' } } };
    const [f, T] = await get('', [{ id: 2, kind: 'lore-keys', world: 'w', uid: 0, before: ['검'], after: ['검', '칼'] }, { id: 1, kind: 'lore-edit', world: 'w', uid: 0, before: '옛 설명.', after: '새 설명.' }], { worlds });
    await f.undoApply(2); await f.undoApply(1);
    assert.deepStrictEqual([T.worlds().entries[0].key, T.worlds().entries[0].content], [['검', '손으로'], '옛 설명. 직접 쓴 말.']);
});

test('v4.22.0: 새 로어북 항목을 되돌렸다 다시 넣으면 번호가 바뀌어도 뒤 수정이 따라감', async () => {
    const worlds = { entries: { 3: { uid: 3, key: ['검'], content: '고친 설명', constant: true }, 4: { uid: 4, key: ['x'], content: 'x' } } };
    const [f, T] = await get('', [{ id: 2, kind: 'lore-edit', world: 'w', uid: 3, before: '설명', after: '고친 설명' }, { id: 1, kind: 'lore', world: 'w', uid: 3, after: '설명' }], { worlds });
    await f.undoApply(1);
    assert.deepStrictEqual([T.worlds().entries[3], T.get(2).undoneWith], [undefined, 1]);
    await f.flipApply(1, { redo: true });
    const uid = T.get(1).uid;
    assert.deepStrictEqual([uid, T.get(2).uid, !!T.get(2).undone, T.worlds().entries[uid].constant], [5, 5, false, true]);
    await f.undoApply(2);
    assert.strictEqual(T.worlds().entries[5].content, '설명');
});

test('v4.22.0: 여기까지 되돌리기는 그 수정과 뒤의 것만', async () => {
    const [f, T] = await get(`${T2}\n끝.`, [{ id: 3, before: T2, after: `${T2}\n끝.` }, ...two()], { answers: [1] });
    await f.undoUpTo(2);
    assert.deepStrictEqual([T.field(), !!T.get(3).undone, !!T.get(2).undone, !!T.get(1).undone], [T1, true, true, false]);
});

test('v4.22.0: 합치기는 글자를 잃지 않고, 기록은 되돌린 것부터 정리', async () => {
    const [f] = await get('', []);
    for (const t of ['', 'a. b.\n\n- c "d." e', '1.5배! 그래…?\n', '끝에 빈칸 ']) assert.strictEqual(f.mergeTokens(t).join(''), t);
    assert.strictEqual(f.mergeThree('a. b. c.', 'x. b. c.', 'a. b. y.'), 'x. b. y.');
    assert.strictEqual(f.mergeThree('a. b.', 'x. b.', 'y. b.'), null);
    const log = [1, 2, 3, 4].map(id => ({ id, undone: id === 3 }));
    assert.deepStrictEqual(f.trimApplyLog(log, 3).map(x => x.id), [1, 2, 4]);
    assert.deepStrictEqual(f.trimApplyLog(log, 2).map(x => x.id), [1, 2]);
});

test('v4.22.0: 저장을 기다리는 동안 또 눌러도 겹치지 않음', async () => {
    const [f, T] = await get(T2, two());
    const r = await Promise.all([f.undoApply(1), f.undoApply(2)]);
    assert.deepStrictEqual([r, !!T.get(1).undone, !!T.get(2).undone], [[true, false], true, false]);
    assert.strictEqual(await f.undoApply(2), true);
    assert.strictEqual(T.field().trim(), T0);
});

test('v4.26.0: 로어북 항목 끄기도 되돌리고 다시 적용', async () => {
    const [f, T] = await get('', [{ id: 1, kind: 'lore-off', world: 'w', uid: 3 }], { worlds: { entries: { 3: { uid: 3, key: ['온실'], content: 'a', disable: true } } } });
    assert.strictEqual(await f.undoApply(1), true);
    assert.strictEqual(T.worlds().entries[3].disable, false);
    assert.strictEqual(await f.flipApply(1, { redo: true }), true);
    assert.deepStrictEqual([T.worlds().entries[3].disable, T.worlds().entries[3].content], [true, 'a']);
});

test('v4.33.0: 로어북 설정을 되돌려도 그 뒤 손으로 바꾼 값은 남음', async () => {
    const before = { constant: true, position: 0, order: 100, depth: 4, whole: null }; const after = { constant: false, position: 1, order: 90, depth: 4, whole: null };
    const [f, T] = await get('', [{ id: 1, kind: 'lore-place', world: 'w', uid: 3, before, after }], { worlds: { entries: { 3: { uid: 3, key: ['온실'], content: 'a', constant: false, position: 1, order: 250, depth: 4, matchWholeWords: null } } } });
    assert.strictEqual(await f.undoApply(1), true);
    const e = T.worlds().entries[3];
    assert.deepStrictEqual([e.constant, e.position, e.order], [true, 0, 250]);
    assert.strictEqual(await f.flipApply(1, { redo: true }), true);
    assert.deepStrictEqual([T.worlds().entries[3].constant, T.worlds().entries[3].position, T.worlds().entries[3].order], [false, 1, 250]);
});
