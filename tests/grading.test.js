// Checklist grading: the reviewer's JSON → verdicts, score, fixes (applySubQuestions, applyCanonBasis, criteriaToResult).
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const NAMES = ['truncate', 'hashText', 'CRIT_VERDICT', 'CRIT_GROUPS_CANON', 'CRIT_FUN_GROUP', 'critHash', 'critScore', 'quoteKey',
    'applySubQuestions', 'applyCanonBasis', 'criteriaToResult', 'criteriaEvalSystem'];
const STUBS = `const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);
const CHAT_CONTEXT_RULE = ''; const MSG_NUMBER_RULE = ''; const funGuard = () => ''; const pasteLangRule = () => ''; const NO_SHIP_RULE = '';`;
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
    assert.strictEqual(r.overall, 88); // (3 + 2×0.5 + 3) / (3 + 2 + 3) = 87.5% — partial counts half, fun criteria not included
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
