// Checklist grading: the reviewer's JSON → verdicts, score, fixes (applySubQuestions, applyCanonBasis, criteriaToResult).
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const NAMES = ['truncate', 'hashText', 'CRIT_VERDICT', 'CRIT_GROUPS_CANON', 'CRIT_FUN_GROUP', 'critHash', 'critScore', 'quoteKey',
    'fixedBasis', 'subAnswers?', 'applySubQuestions', 'applyCanonBasis', 'CRIT_DROPPED', 'STOCK_RULE', 'STOCK_RE', 'STOCK_NOT_RE?', 'isStockNote', 'cleanStockFix?', 'fixList', 'criteriaToResult', 'criteriaEvalSystem', 'OTHER_MAX', 'mergeCritAnswers', 'critWobble',
    'critMethod', 'isStrictMethod', 'CRIT_VOICE_GROUP', 'FUN_LEVEL', 'FUN_FAULT_SHARE', 'FUN_DULL_DROP', 'FUN_UNSURE_CAP', 'FUN_LOW', 'FUN_LOW_TOTAL', 'FUN_GOOD', 'FUN_TOTAL_SHARE', 'FUN_WORDS', 'combineTotal', 'funScore', 'dropFunTalk', 'VOICE_CAP_ROOM', 'VOICE_GAP_MIN', 'critOverall', 'botReplyTexts',
    'quoteInReplies', 'verifyPasses', 'applyPassRulings', 'voiceGap', 'comparablePrev', 'critRunDiff'];
const STUBS = `const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);
const CHAT_CONTEXT_RULE = ''; const MSG_NUMBER_RULE = ''; const funGuard = () => ''; const pasteLangRule = () => ''; const NO_SHIP_RULE = ''; const ctx = () => ({ chat: globalThis.__btChat || [] });`;
const get = () => load(NAMES, STUBS);

const ITEMS = [
    { id: 'c1', group: '말투·어휘', weight: 3, text: '1인칭은 “나”', qs: ['q1', 'q2'] },
    { id: 'c2', group: '성격·가치관', weight: 2, text: '칭찬에 쑥스러워함', qs: ['q1', 'q2'] },
    { id: 'u_user', group: '행동·반응 패턴', weight: 3, text: '{{user}}를 대신 쓰지 않음' },
    { id: 'u_hook', group: '재미·몰입', weight: 2, text: '반응할 거리를 남김' },
];
const REF = '그는 자신을 “나”라고 부른다. 칭찬을 들으면 귀가 빨개진다.';
const run = (f, raw) => f.criteriaToResult(ITEMS, f.applyCanonBasis(ITEMS, f.applySubQuestions(ITEMS, raw, new Set([2, 4])), REF), { validMsgs: new Set([2, 4]) });

test('v4.11.3: 통과 기준을 짧게 쓴 답도 점수·판정·고칠 문장이 그대로', async () => {
    const f = await get();
    const short = {
        summary: '대체로 좋아요.',
        criteria: [
            { id: 'c1', verdict: 'pass', evidence: '"나는 괜찮아"', evidence_msg: 2, answers: [{ q: 1, a: 'yes', evidence_msg: 2 }, { q: 2, a: 'yes', evidence_msg: 4 }], canon_basis: 'reference', applies: '', cause: '', fix_where: '', fix_paste: '', fix_note: '', canon_quote: '' },
            { id: 'c2', verdict: 'partial', applies: '#4 칭찬 장면', evidence: '"뭐, 당연하지"', evidence_msg: 4, answers: [{ q: 1, a: 'yes', evidence_msg: 2 }, { q: 2, a: 'no', evidence_msg: 4 }], canon_basis: 'reference', canon_quote: '칭찬을 들으면 귀가 빨개진다', cause: 'Personality에 반응이 없음', fix_where: 'personality', fix_paste: '{{char}}는 칭찬을 들으면 귀가 빨개지고 말끝을 흐린다.', fix_note: '칭찬 반응 추가' },
            { id: 'u_user', verdict: 'pass', evidence: '"……가자."', evidence_msg: 4 },
            { id: 'u_hook', verdict: 'na', evidence: '' },
        ],
        top_fixes: ['c2'],
    };
    const r = run(f, short);
    const v = Object.fromEntries(r.criteria.map(c => [c.id, c.verdict]));
    assert.deepStrictEqual(v, { c1: 'pass', c2: 'partial', u_user: 'pass', u_hook: 'na' });
    assert.strictEqual(r.overall, 83); // character (3 + 2×0.5) / 5 = 80, rules 100, no fun score → (80×60 + 100×10) / 70
    assert.deepStrictEqual(r.top_fixes, ['c2']);
    assert.strictEqual(r.card_suggestions.length, 1);
    assert.strictEqual(r.card_suggestions[0].text, '{{char}}는 칭찬을 들으면 귀가 빨개지고 말끝을 흐린다.');
});

test('원작 근거 없는 감점은 짧은 답에서도 “확인 못 함”으로 바뀜', async () => {
    const f = await get();
    const r = run(f, { criteria: [
        { id: 'c1', verdict: 'fail', applies: '첫 장면', evidence: '"저는…"', evidence_msg: 2, answers: [{ q: 1, a: 'no', evidence_msg: 2 }], canon_basis: 'none', cause: 'x', fix_where: 'description', fix_paste: 'y', fix_note: 'z' },
    ] });
    assert.strictEqual(r.criteria.find(c => c.id === 'c1').verdict, 'na');
    assert.strictEqual(r.card_suggestions.length, 0);
});

test('v4.11.3: 채점 지시에 “통과는 짧게” 규칙이 들어가고, 하위 질문·원작 근거는 계속 요구', async () => {
    const f = await get();
    const rule = (o) => f.criteriaEvalSystem({}, o).split('\n').find(l => l.startsWith('KEEP PASSES SHORT')) || '';
    const full = rule({ useChat: true, subq: true, canonRef: true });
    assert.match(full, /"answers"/);
    assert.match(full, /"canon_basis"/);
    assert.match(full, /never a "pass"/);
    const card = rule({ useChat: false });
    assert.ok(card && !/evidence_msg|answers|canon/.test(card), card);
});

// ---------- v4.16.0 strict grading ----------

const ans = (q, a, m) => ({ q, a, evidence_msg: m });
const Q4 = [{ id: 'v', group: '말투·어휘', weight: 3, text: '말투', qs: ['a', 'b', 'c', 'd'] }];
const sub = (f, answers) => f.applySubQuestions(Q4, { criteria: [{ id: 'v', verdict: 'pass', answers }] }, new Set([2, 4])).criteria[0];
const REPLIES = new Map([[2, '그는 고개를 돌렸다. "나는 괜찮아, 신경 쓰지 마."'], [4, '"저는 언제나 도와드릴게요!"']]);

test('v4.16.0: 메시지 번호 없는 “아니요”도 감점, 번호 없는 “예”는 무시', async () => {
    const f = await get();
    assert.strictEqual(sub(f, [ans(1, 'yes', 2), ans(2, 'no', null), ans(3, 'no', null), ans(4, 'no', null)]).verdict, 'partial');
    assert.strictEqual(sub(f, [ans(1, 'no', null), ans(2, 'no', null)]).verdict, 'fail');
    assert.strictEqual(sub(f, [ans(1, 'yes', null), ans(2, 'yes', 99)]).verdict, 'na');
});

test('v4.16.0: 세부 질문을 절반 이상 확인 못 하면 최대 “부분”이고, 카드에서 고칠 것으로는 안 나옴', async () => {
    const f = await get();
    const thin = sub(f, [ans(1, 'yes', 2), ans(2, 'yes', 4), ans(3, 'na'), ans(4, 'na')]);
    assert.strictEqual(thin.verdict, 'partial');
    assert.strictEqual(thin.thin, true);
    assert.strictEqual(sub(f, [ans(1, 'yes', 2), ans(2, 'yes', 4), ans(3, 'yes', 2), ans(4, 'na')]).verdict, 'pass');
    const r = f.criteriaToResult(Q4, { criteria: [thin] }, {});
    assert.deepStrictEqual([r.overall, r.top_fixes.length, r.card_suggestions.length], [50, 0, 0]);
});

test('v4.16.0: 두 번 채점하면 통과+부분 = 부분, 통과+실패 = 부분, 통과+확인 못 함 = 통과', async () => {
    const f = await get();
    const m = (a, b) => f.mergeCritAnswers({ criteria: [{ id: 'v', verdict: a }] }, { criteria: [{ id: 'v', verdict: b }] }).criteria[0].verdict;
    assert.deepStrictEqual([m('pass', 'partial'), m('pass', 'fail'), m('partial', 'fail'), m('pass', 'na'), m('pass', 'pass'), m('fail', 'fail')],
        ['partial', 'partial', 'partial', 'pass', 'pass', 'fail']);
});

test('v4.21.0: 총점은 캐릭터 60 : 재미 30 : 공통 10, 말투 점수 + 30점까지', async () => {
    const f = await get();
    const o = (v) => f.critOverall(ITEMS, v);
    assert.deepStrictEqual([o({ c1: 'fail', c2: 'pass', u_user: 'pass' }).score, o({ c1: 'fail', c2: 'pass', u_user: 'pass' }).capped], [30, true]);
    assert.deepStrictEqual([o({ c1: 'pass', c2: 'pass', u_user: 'pass', u_hook: 'fail' }).score, o({ c1: 'na', c2: 'pass', u_user: 'fail' }).score], [100, 86]);
    assert.deepStrictEqual([o({ u_user: 'pass' }).char, o({ u_user: 'pass' }).score], [null, 100]);
    assert.strictEqual(o({ u_hook: 'pass' }).score, null);
});

test('v4.16.0: 근거 대사가 실제 봇 답장에 없는 통과는 “부분”', async () => {
    const f = await get();
    const v = (evidence) => f.verifyPasses(ITEMS, { criteria: [{ id: 'c1', verdict: 'pass', evidence, evidence_msg: 4 }] }, REPLIES).criteria[0];
    assert.deepStrictEqual([v('"나는 괜찮아"').verdict, v('"나는 괜찮아"').evidence_msg], ['pass', 2]);
    assert.strictEqual(v('"나는 괜찮아" — 1인칭을 지킴').verdict, 'pass');
    assert.strictEqual(v('나는 괜찮아… 신경 쓰지 마').verdict, 'pass');
    for (const bad of ['', '"내가 다 해결할게"', '나는 괜찮아… 내가 다 해결할게']) assert.deepStrictEqual([v(bad).verdict, v(bad).unproven], ['partial', true], bad);
    // rules like "never writes for {{user}}" have no line to quote, so they are left alone
    assert.strictEqual(f.verifyPasses(ITEMS, { criteria: [{ id: 'u_user', verdict: 'pass', evidence: '' }] }, REPLIES).criteria[0].verdict, 'pass');
});

test('v4.16.0: 봇 답장만 근거로 씀 (유저 메시지·채점 범위 밖은 제외)', async () => {
    const f = await get();
    globalThis.__btChat = [null, { is_user: true, mes: 'u' }, { mes: 'b2' }, { mes: 'b3' }];
    assert.deepStrictEqual([...f.botReplyTexts(new Set([0, 1, 2, 9]))], [[2, 'b2']]);
    delete globalThis.__btChat;
});

test('v4.16.0: 통과 재확인은 진짜 근거가 있을 때만 내리고, “좋음” 표시한 답장은 못 건드림', async () => {
    const f = await get();
    const go = (ruling, c = {}, good) => f.applyPassRulings({ criteria: [{ id: 'c1', verdict: 'pass', evidence: 'x', ...c }] }, [{ id: 'c1', ...ruling }], REPLIES, good).criteria[0];
    const low = { decision: 'lower', verdict: 'fail', reason: '1인칭이 “저”예요', quote: '저는 언제나 도와드릴게요', fix_paste: 'p' };
    assert.deepStrictEqual([go(low).verdict, go(low).evidence_msg, go(low).fix_paste], ['fail', 4, 'p']);
    assert.strictEqual(go({ ...low, quote: '지어낸 대사예요' }).verdict, 'pass');
    assert.strictEqual(go({ ...low, reason: '' }).verdict, 'pass');
    assert.strictEqual(go({ ...low, quote: '', absent: true }).verdict, 'partial');
    assert.strictEqual(go(low, {}, new Set([4])).verdict, 'pass');
    assert.strictEqual(go(low, { verdict: 'na' }).verdict, 'na');
    const proven = go({ decision: 'keep', quote: '나는 괜찮아' }, { verdict: 'partial', unproven: true });
    assert.deepStrictEqual([proven.verdict, proven.unproven, proven.evidence_msg], ['pass', false, 2]);
    assert.strictEqual(go({ decision: 'keep', quote: '지어낸 대사예요' }, { verdict: 'partial', unproven: true }).verdict, 'partial');
});

test('v4.16.0: 원작 근거 없는 통과도 점수에서 빠짐', async () => {
    const f = await get();
    const r = f.applyCanonBasis(ITEMS, { criteria: [{ id: 'c1', verdict: 'pass', canon_basis: 'none' }] }, REF).criteria[0];
    assert.deepStrictEqual([r.verdict, r.canon_was], ['na', 'pass']);
});

test('v4.25.0: 근거가 정해진 기준은 AI가 뭐라 하든 점수에서 안 빠지고, 카드는 근거가 아님', async () => {
    const f = await get();
    const items = [{ ...ITEMS[0], src: 'canon', basis: 'reference', quote: '그는 자신을 “나”라고 부른다.' }, { ...ITEMS[1], src: 'custom' }];
    const r = f.applyCanonBasis(items, { criteria: [{ id: 'c1', verdict: 'fail', canon_basis: 'none', cause: '원인' }, { id: 'c2', verdict: 'pass', canon_basis: 'none' }] }, REF).criteria;
    assert.deepStrictEqual(r.map(c => [c.verdict, c.canon_basis]), [['fail', 'reference'], ['pass', 'creator']]);
    assert.strictEqual(r[0].canon_quote, '그는 자신을 “나”라고 부른다.');
    const t = f.criteriaEvalSystem({}, { useChat: true, canonRef: true });
    assert.ok(!t.includes('or the card itself') && t.includes('never proof'));
});

test('v4.16.0: 말투 검증과 20점 이상 차이 날 때만 알림 (가장 최근 검증 기준)', async () => {
    const f = await get();
    const cd = { voiceResults: { ja_ko: [{ time: 5, result: { speech: [{ score: 50 }, { score: 60 }] } }], en: [{ time: 1, result: { speech: [{ score: 99 }] } }] } };
    assert.deepStrictEqual(f.voiceGap(cd, 100), { check: 55, chat: 100, time: 5 });
    for (const [c, v] of [[cd, 70], [cd, null], [{}, 100], [{ voiceResults: { ja_ko: [{ time: 1, result: { speech: [{ score: null }] } }] } }, 100]]) assert.strictEqual(f.voiceGap(c, v), null);
});

test('v4.16.0: 예전 방식 점수와는 비교하지 않음', async () => {
    const f = await get();
    const h = (time, method) => ({ time, mode: 'chat', sheet: 's', scriptKey: 'k', result: { criteria: [], method } });
    const now = h(2, f.critMethod(true, true));
    assert.strictEqual(f.comparablePrev([now, h(1, 'subq')], now)[0], null);
    assert.match(f.comparablePrev([now, h(1, 'subq')], now)[1], /채점 방식이 달라서/);
    assert.strictEqual(f.comparablePrev([now, h(1, 'strict2-full-subq-passcheck')], now)[0].time, 1);
    assert.strictEqual(f.comparablePrev([now, h(1, 'strict2-src-subq-passcheck')], now)[0], null); // v4.31.0: long replies are graded to the end
    assert.strictEqual(f.comparablePrev([now, h(1, f.critMethod(true, false))], now)[0], null); // its pass re-check was off or failed
    const run = (method) => ({ crit: { c1: 'pass' }, sheet: 's', method });
    assert.strictEqual(f.critRunDiff(run('subq'), [run('strict-subq')], {}), null);
    assert.ok(f.critRunDiff(run('strict'), [run('strict')], {}));
});

test('v4.30.0: 고칠 것은 3개에서 끊지 않고 전부, AI가 고른 순서 다음엔 실패·중요도 순서', async () => {
    const f = await get();
    const items = [1, 2, 3, 4, 5, 6].map(i => ({ id: 'p' + i, group: '행동·반응 패턴', weight: i % 3 + 1, text: '기준 ' + i }));
    const criteria = items.map((x, i) => ({ id: x.id, verdict: i === 5 ? 'pass' : i % 2 ? 'partial' : 'fail', evidence: '근거', fix_paste: '문장' }));
    const r = f.criteriaToResult(items, { criteria, top_fixes: ['p4'] });
    assert.deepStrictEqual(r.top_fixes, ['p4', 'p5', 'p1', 'p3', 'p2']);
    assert.strictEqual(r.card_suggestions.length, 5);
});

test('v4.30.0: 유저 대신 말하기 지적은 고칠 것에서 빠지고, 비슷한 말은 남음 (v4.31.0: 진짜 실패는 남음)', async () => {
    const f = await get();
    for (const x of ['유저 대신 행동', '봇이 유저의 말·행동을 대신 씀', '{{user}}의 감정을 대신 서술', '{{user}} 조종', '유저 말 대신하기', '유저 말을 그대로 반복함', '유저의 말 따라 하기', '같은 묘사 반복', '같은 표현을 계속 반복함', '반복되는 문장 시작 표현', '문장 시작 반복']) assert.ok(f.isStockNote(x), x);
    for (const x of ['유저 말에 반응하는 대신 설명만 함', '유저에게 존댓말을 씀', '화내는 대신 웃어넘김', '반복 개그가 없음', '같은 내용이 두 칸에 있음', '유저 말에 따라 태도가 바뀌지 않음', '']) assert.ok(!f.isStockNote(x), x);
    const rows = [
        { id: 'u_user', verdict: 'fail', weight: 3, text: '{{user}}의 말·행동·감정을 대신 쓰지 않음' },
        { id: 'u_repeat', verdict: 'fail', weight: 2, text: '같은 표현·같은 문장 시작을 반복하지 않음' },
        { id: 'u_react', verdict: 'fail', weight: 2, text: '유저 말에 반응함', cause: '유저 대신 행동함' },
        { id: 'x1', verdict: 'fail', weight: 2, text: '유저 대신 말하지 않음', cause: '유저 대신 말함' },
        { id: 'c1', verdict: 'partial', weight: 3, text: '1인칭', cause: '예시 대사가 없음' },
    ];
    // v4.31.0: a real failure explained with one of them stays, only the explanation goes
    const list = f.fixList(rows, ['u_user', 'c1']);
    assert.deepStrictEqual(list.map(x => x.id), ['c1', 'u_react', 'x1']);
    assert.deepStrictEqual([list[1].cause, list[2].cause], ['', '유저 대신 말함']);
    for (const x of ['말버릇을 매번 반복해야 하는데 안 나와요', '원작의 행동이 반복되지 않아요', '예시 대사에 같은 표현이 반복돼서 말투가 하나로 굳어요']) assert.ok(!f.isStockNote(x), x);
    assert.ok(f.isStockNote('Description에 변화 지시가 없어서 같은 묘사를 반복해요'));
});
