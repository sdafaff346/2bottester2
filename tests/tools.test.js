// v4.31.0: settings that were ignored, wrong API keys, and the tools (duplicates, long chats, old chats, whole card, token diet)
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const ARR = 'const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);';

test('v4.31.0: API 키가 틀리면 한 번만 묻고, 답 길이 문제는 전처럼 줄여서 다시 물음', async () => {
    const f = await load(['tokenCeilings?', 'EMPTY_ANSWER_MSG', 'stripReasoning', 'truncate', 'accessProblem', 'callLLM'], `
        const LOG = ''; let stopRequested = false; const RATE_LIMIT_RE = /429/; const RATE_LIMIT_MSG = ''; const waitWithSkip = async () => {};
        const TOKEN_STEPS = [64000, 32000, 16000, 8192, 4096]; const console = { warn() {}, log() {} };
        const callLLMOnce = async ({ maxTokens }) => { globalThis.__btN++; throw new Error(globalThis.__btErr); };`);
    const ask = async (err) => { globalThis.__btN = 0; globalThis.__btErr = err; const e = await f.callLLM({ system: '', prompt: '', profileId: err, maxTokens: 16000 }).catch(x => x); return [globalThis.__btN, e.message]; };
    for (const err of ['400 API key not valid', '401 Unauthorized', '403 Forbidden']) {
        const [n, msg] = await ask(err);
        assert.strictEqual(n, 1, err);
        assert.match(msg, /API 키가 틀렸거나/);
    }
    assert.match((await ask('402 Payment Required'))[1], /크레딧/);
    assert.match((await ask('model foo not found'))[1], /모델을 찾을 수 없어요/);
    assert.strictEqual((await ask('400 invalid max_tokens'))[0], 3, '답 길이는 줄여서 다시');
    assert.strictEqual(f.accessProblem('429 quota for this api key'), '', '요청 한도는 키 문제가 아님');
});

test('v4.31.0: 매 턴 작성을 고르면 대본을 안 쓰고, 테스트 유형을 바꾸면 대본을 새로 만듦', async () => {
    const f = await load(['usesBench', 'benchFits'], "const getSettings = () => globalThis.__btS; const currentSheetKey = () => 'k'; const botKind = () => 'single'; const benchInstrSame = () => true;");
    const on = { benchScript: true, scenario: 'mix', genMode: 'batch' };
    assert.deepStrictEqual([on, { ...on, genMode: 'adaptive' }, { ...on, scenario: 'drive' }, { ...on, benchScript: false }].map(f.usesBench), [true, false, false, false]);
    const b = { script: ['x'], sheet: 'k', kind: 'single' };
    globalThis.__btS = { scenario: 'mix' };
    assert.ok(f.benchFits(b, {}), '예전 대본은 골고루');
    globalThis.__btS = { scenario: 'daily' };
    assert.ok(!f.benchFits(b, {}) && f.benchFits({ ...b, scenario: 'daily' }, {}));
});

const DUP = ['truncate', 'quoteKey', 'saysOtherwise', 'dupTicked', 'removeSpans', 'loreBatches', 'DIET_MACROS?', 'mergeTokens?', 'cleanedChecks'];

test('v4.31.0: 중복 정리는 지운 줄만 다듬고 다른 줄은 그대로 둠', async () => {
    const f = await load(DUP, ARR);
    const text = '{\n    "a": 1,\n    "b": 2,\n}\n- 키가 크다, 목소리가 낮다\n\n지울 문장이다.\n\n끝 줄,';
    const span = (q) => ({ start: text.indexOf(q), end: text.indexOf(q) + q.length });
    assert.strictEqual(f.removeSpans(text, [span('지울 문장이다.')]), text.replace('지울 문장이다.\n\n', ''));
    assert.strictEqual(f.removeSpans(text, [span('목소리가 낮다')]), text.replace(', 목소리가 낮다', ''));
    assert.strictEqual(f.removeSpans('- 하나\n- 둘\n- 셋', [{ start: 2, end: 4 }, { start: 7, end: 8 }]), '- 셋');
});

test('v4.31.0: 거의 같아도 부정이나 숫자가 다르면 자동으로 체크하지 않음', async () => {
    const f = await load(DUP, ARR);
    assert.ok(f.saysOtherwise('He drinks coffee every day', 'He never drinks coffee every day'));
    assert.ok(f.saysOtherwise('키는 180이다', '키는 170이다') && f.saysOtherwise('단것을 먹는다', '단것을 먹지 않는다'));
    assert.ok(!f.saysOtherwise('그는 안경을 쓴다', '그는 늘 안경을 쓴다'));
    assert.deepStrictEqual([{ how: 'similar', score: 0.95, differs: true }, { how: 'similar', score: 0.95 }, { how: 'similar', score: 0.7 }, { how: 'same' }].map(f.dupTicked), [false, true, false, true]);
});

test('v4.31.0: 로어북 중복 정리는 긴 항목을 자르지 않고 나눠 보냄', async () => {
    const f = await load(DUP, ARR);
    const list = [12000, 12000, 12000, 50000, 100].map((n, i) => ({ uid: i, content: 'x'.repeat(n) }));
    const got = f.loreBatches(list);
    assert.deepStrictEqual(got.map(b => b.map(e => e.uid)), [[0, 1], [2], [3], [4]]);
});

test('v4.31.0: 긴 채팅은 나눠서 전부 읽고, 묶음마다 한도를 지킴', async () => {
    const f = await load(['MEM_LOG_CHARS', 'MEM_PARTS', 'MEM_PER', 'clipMiddle', 'evalLine', 'memLogs']);
    const chat = (n, len) => Array.from({ length: n }, (_, idx) => ({ idx, m: { is_user: idx % 2 === 1, name: '봇', mes: '글'.repeat(len) } }));
    for (const [n, len] of [[20, 500], [300, 800], [600, 900], [2000, 1500]]) {
        const { logs } = f.memLogs(chat(n, len));
        assert.ok(logs.length <= f.MEM_PARTS && logs.every(x => x.length <= f.MEM_LOG_CHARS), `${n}개`);
        assert.strictEqual(logs.join('\n\n').match(/^\[#\d+\]/gm).length, n, '빠진 메시지 없음');
    }
    assert.strictEqual(f.memLogs(chat(20, 500)).logs.length, 1, '짧으면 한 번');
    assert.ok(f.memLogs(chat(300, 800)).per >= 800, '300개도 메시지를 거의 다 봄');
});

test('v4.31.0: 기준표에 없는 문제는 인용이 진짜일 때만 보여 주고, 뻔한 지적은 뺌', async () => {
    const f = await load(['truncate', 'hashText', 'quoteKey', 'STOCK_RE', 'STOCK_NOT_RE', 'isStockNote', 'OTHER_MAX', 'otherProblems'], `${ARR} const normalizeField = (x) => x || 'description';`);
    const replies = new Map([[2, '"어제 산 우산을 잃어버렸어."'], [4, '그는 새 우산을 편다.']]);
    const got = f.otherProblems([
        { problem: '잃어버린 우산을 다시 들고 있어요', evidence: '그는 새 우산을 편다', evidence_msg: '#4', fix_paste: 'x' },
        { problem: '번호만 틀린 인용', evidence: '우산을 잃어버렸어', evidence_msg: 9 },
        { problem: '지어낸 인용이에요', evidence: '그는 모자를 벗는다', evidence_msg: 4 },
        { problem: '유저의 행동을 대신 써요', evidence: '그는 새 우산을 편다', evidence_msg: 4 },
    ], { replies });
    assert.deepStrictEqual(got.map(x => [x.text, x.msg, x.other]), [['잃어버린 우산을 다시 들고 있어요', 4, true], ['번호만 틀린 인용', 2, true]]);
    assert.strictEqual(f.otherProblems([{ problem: '카드 안에서 나이가 달라요', evidence: '스무 살이다' }], { card: '그는 스무 살이다.' }).length, 1);
    assert.deepStrictEqual(f.otherProblems(undefined, { replies }), []);
});

test('v4.31.0: 카드가 바뀌면 전체 검사 결과의 지문이 달라짐', async () => {
    const f = await load(['hashText', 'wholeHash'], ARR);
    const p = [{ id: 'f:description', text: '가' }, { id: 'l:b:1', text: '나', keys: ['학교'] }];
    assert.strictEqual(f.wholeHash(p), f.wholeHash(structuredClone(p)));
    assert.notStrictEqual(f.wholeHash(p), f.wholeHash([{ ...p[0], text: '가나' }, p[1]]));
    assert.notStrictEqual(f.wholeHash(p), f.wholeHash([p[0], { ...p[1], keys: [] }]));
});

const REPLACE = `${ARR}
let verifying = null, running = false; const LOG = '';
const st = globalThis.__btR = { field: '원래 글', logs: [], warned: [], html: '', answer: 1, verified: [] };
const getCurrentCharacter = () => ({ avatar: 'a' }), getSettings = () => ({ verifyAfterApply: true }), escapeHtml = x => String(x), ico = () => '';
const ctx = () => ({ POPUP_TYPE: {}, POPUP_RESULT: { AFFIRMATIVE: 1 }, callGenericPopup: globalThis.__btPop });
const toastr = { success() {}, warning(t) { st.warned.push(t); } }, btError = (t) => st.warned.push(t), editorProblem = () => '';
const sameText = (a, b) => a === b, readField = () => st.field, writeField = (k, v) => { st.field = v; }, flushCardSaves = async () => true;
const loadWorld = async () => ({ entries: { 1: { content: st.field } } }), saveWorld = async (n, d) => { st.field = d.entries[1].content; };
const changeBase = async () => ({ epochBefore: 3 }), setVerifyState = async () => {}, verifyApply = (id) => st.verified.push(id);
const logApply = async (c, x) => { st.logs.push(x); return st.logs.length; };`;

test('v4.31.0: 결과를 만든 뒤에 고친 글은 덮어쓰지 않음', async () => {
    const f = await load(['SAME_GOAL_TAGS', 'writeLogged', 'applyReplace'], REPLACE);
    const st = globalThis.__btR;
    const item = { kind: 'field', field: 'description', label: 'Description' };
    st.field = '그사이 내가 고친 글';
    assert.strictEqual(await f.applyReplace(item, '줄인 글', { ask: false, expect: '원래 글' }), false);
    assert.deepStrictEqual([st.field, st.logs.length], ['그사이 내가 고친 글', 0]);
    assert.match(st.warned[0], /건너뛰었어요/);
    st.field = '원래 글';
    const ok = await f.applyReplace(item, '줄인 글', { ask: false, expect: '원래 글', group: 7 });
    assert.deepStrictEqual([ok, st.field, st.logs[0].group, st.logs[0].verify], [{ id: 1, verify: false }, '줄인 글', 7, undefined]);
    await f.applyReplace({ kind: 'lore', world: 'w', uid: 1, label: '항목' }, '새 항목 글', { ask: false });
    assert.deepStrictEqual([st.logs[1].kind, st.logs[1].before, st.logs[1].verify.state, st.logs[1].epochBefore], ['lore-edit', '줄인 글', 'unverified', 3]);
});

test('v4.31.0: 도구 결과는 그 도구 화면에 나옴', async () => {
    const f = await load(['DOCTOR_PARTS', 'DOCTOR_PART_OF', 'doctorPartOf']);
    assert.deepStrictEqual(['bt_whole_fixes', 'bt_dedup_result', 'bt_doc_mem', 'bt_diet_card', 'bt_doc_greet', ''].map(f.doctorPartOf), ['bt_whole_card', 'bt_dedup_card', 'bt_longchat_card', 'bt_diet_card', 'bt_doc_main', 'bt_doc_main']);
    assert.ok(Object.values(f.DOCTOR_PART_OF).every(x => f.DOCTOR_PARTS.includes(x)));
});
