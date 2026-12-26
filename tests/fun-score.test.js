// v4.21.0: a dull chat must not score well, and the creator's own score wins.
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const NAMES = ['truncate', 'CRIT_DROPPED', 'STOCK_RE', 'STOCK_NOT_RE?', 'isStockNote', 'cleanStockFix?', 'fixList', 'hashText', 'CRIT_VERDICT', 'CRIT_GROUPS_CANON', 'CRIT_FUN_GROUP', 'CRIT_VOICE_GROUP', 'VOICE_CAP_ROOM', 'MARK_KIND', 'universalCriteria',
    'critHash', 'critScore', 'critOverall', 'criteriaToResult', 'applyCreatorMarks', 'quoteKey', 'quoteInReplies'];
const NEW = ['FUN_LEVEL', 'FUN_FAULT_SHARE', 'FUN_DULL_DROP', 'FUN_UNSURE_CAP', 'FUN_LOW', 'FUN_LOW_TOTAL', 'FUN_GOOD', 'FUN_READ_MAX', 'FUN_TOTAL_SHARE', 'FUN_WORDS',
    'combineTotal', 'funScore', 'checkFunRows', 'funReadPick', 'funTasteBlock', 'dropFunTalk', 'funWord', 'verdictLine', 'applyMyFun', 'fairPair'];
const STUBS = 'const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);';
const get = () => load([...NAMES, ...NEW.map(x => x + '?'), 'CRIT_CHAR_SHARE?'], STUBS);

const sheet = (f) => [...[['말투·어휘', 3], ['성격·가치관', 3], ['인간관계', 2]].map(([group, weight], i) => ({ id: 'c' + i, group, weight, text: 't' })), ...f.universalCriteria('single')];
const grade = (f, { over = {}, marks = [], levels = null, n = 5 } = {}) => {
    const items = sheet(f);
    const raw = { criteria: items.map(x => ({ id: x.id, verdict: over[x.id] || 'pass', evidence: 'q' })) };
    const funRead = levels ? { rows: levels.map((level, i) => ({ n: i * 2 + 1, level })), weak: '', strong: '' } : null;
    return f.criteriaToResult(items, f.applyCreatorMarks(items, raw, marks), { funRead, marks, replyCount: n });
};
const dull = (n) => Array.from({ length: n }, (_, i) => ({ idx: i * 2 + 1, kind: 'dull', note: '' }));
const five = (l) => Array(5).fill(l);

test('v4.21.0: 답장이 전부 노잼이면 재미 20점 이하, 총점 60점 이하', async () => {
    const f = await get();
    for (const levels of [null, five('flat'), five('great')]) {
        const r = grade(f, { marks: dull(5), levels });
        assert.ok(r.fun <= 20 && r.overall <= 60, r.fun + ' / ' + r.overall);
    }
});

test('v4.21.0: 노잼이 많을수록 최고점이 내려감', async () => {
    const f = await get();
    const s = [0, 1, 3, 5].map(n => grade(f, { marks: dull(n), levels: five('great') }).fun);
    assert.ok(s[0] > s[1] && s[1] > s[2] && s[2] > s[3], s.join());
});

test('v4.21.0: 틀린 데 없이 무난하기만 하면 재미 50점', async () => {
    const f = await get();
    assert.strictEqual(grade(f, { levels: five('plain') }).fun, 50);
    assert.strictEqual(grade(f, { levels: five('great') }).fun, 100);
    const fails = Object.fromEntries(sheet(f).filter(x => x.group === '재미·몰입').map(x => [x.id, 'fail']));
    const r = grade(f, { over: fails, levels: five('plain') });
    assert.deepStrictEqual([r.fun, r.overall], [20, 60]);
});

test('v4.21.0: 재미 기준을 절반도 못 봤거나 답장을 못 읽었으면 60점까지', async () => {
    const f = await get();
    const na = Object.fromEntries(['u_pushback', 'u_tension', 'u_slowburn', 'u_drive', 'u_choice', 'u_yesand'].map(k => [k, 'na']));
    const r = grade(f, { over: na, levels: five('great') });
    assert.deepStrictEqual([r.fun, r.fun_info.unsure, r.fun_info.cap], [60, true, 'unsure']);
    assert.strictEqual(grade(f).fun, 60);
    assert.strictEqual(grade(f, { levels: five('great') }).fun_info.unsure, false);
});

test('v4.21.0: 재밌다는 판정은 그 답장에 실제로 있는 대사가 있어야 함', async () => {
    const f = await get();
    const replies = new Map([[1, '그는 우산을 접어 네 가방에 꽂았다.'], [3, '"배고프면 말을 하지."'], [5, '응.']]);
    const rows = f.checkFunRows([
        { n: 1, level: 'great', quote: '우산을 접어 네 가방에', why: 'a' },
        { n: '#3', level: 'lively', quote: '우산을 접어 네 가방에', why: 'b' }, // a line of another reply
        { n: 5, level: 'flat' }, { n: 5, level: 'great', quote: '응.' }, { n: 9, level: 'great', quote: 'x' }, { n: 3, level: 'nope' }], replies);
    assert.deepStrictEqual(rows.map(x => [x.n, x.level, !!x.unproven]), [[1, 'great', false], [3, 'plain', true], [5, 'flat', false]]);
    const marked = f.checkFunRows([{ n: 1, level: 'great', quote: '없는 대사예요' }, { n: 5, level: 'flat' }], replies, [{ idx: 1, kind: 'dull' }, { idx: 5, kind: 'good' }]);
    assert.deepStrictEqual(marked.map(x => [x.level, !!x.unproven]), [['flat', false], ['plain', false]]);
});

test('v4.21.0: 첫 메시지는 재미 채점에서 빠지고 표시한 답장은 꼭 들어감', async () => {
    const f = await get();
    const chat = Array.from({ length: 81 }, (_, i) => ({ is_user: i % 2 === 1, mes: 'm' + i }));
    const replies = new Map(chat.map((m, i) => [i, m]).filter(([, m]) => !m.is_user).map(([i, m]) => [i, m.mes]));
    const { ids, pool } = f.funReadPick(replies, [{ idx: 2, kind: 'dull' }], chat);
    assert.deepStrictEqual([pool.includes(0), pool.length, ids.length, ids[0], ids.at(-1)], [false, 40, 30, 2, 80]);
});

test('v4.21.0: 내 재미 점수가 재미와 총점에 들어가고, 지우면 AI 점수로 돌아옴', async () => {
    const f = await get();
    const ai = grade(f, { levels: five('great') });
    const mine = f.applyMyFun(ai, { score: 2, note: '심심함' });
    assert.deepStrictEqual([mine.fun, mine.overall, mine.ai.fun, mine.ai.overall], [20, 60, 100, 100]);
    assert.strictEqual(f.applyMyFun(mine, { score: 9 }).ai.fun, 100);
    const back = f.applyMyFun(mine, null);
    assert.deepStrictEqual([back.fun, back.overall, back.ai, back.my_fun], [100, 100, undefined, undefined]);
    assert.deepStrictEqual(f.fairPair(mine, ai, 'fun'), [100, 100]); // never my score against the AI's
    const old = f.applyMyFun({ overall: 70, fun: 80 }, { score: 0 });
    assert.deepStrictEqual([old.fun, old.overall], [0, 70]);
});

test('v4.21.0: 지난 내 점수와 이유가 다음 채점 지시문에 들어감', async () => {
    const f = await get();
    const t = f.funTasteBlock({ funRatings: [{ key: 'a', score: 2, ai: 80, note: '너무 다정함', samples: ['응, 괜찮아.'] }] });
    assert.ok(t.includes('creator 2/10') && t.includes('too generous') && t.includes('너무 다정함') && t.includes('응, 괜찮아.'));
    assert.strictEqual(f.funTasteBlock({ funRatings: [{ key: 'a', score: 2 }] }, 'a'), '');
    assert.strictEqual(f.funTasteBlock({}), '');
});

test('v4.21.0: 총평은 점수와 같은 말만 함', async () => {
    const f = await get();
    assert.strictEqual(f.dropFunTalk('말투를 잘 지켜요. 대화가 정말 재밌어요! 호칭이 한 번 틀렸어요.'), '말투를 잘 지켜요. 호칭이 한 번 틀렸어요.');
    assert.match(f.verdictLine({ char: 90, fun: 20 }), /잘 지켜요\. 재미없어요\./);
    assert.match(f.verdictLine({ char: 60, fun: 50 }), /평범/);
    assert.match(f.verdictLine({ char: 60, fun: 60, unsure: true }), /아직 몰라요/);
    assert.match(f.verdictLine({ char: 60, fun: 80 }), /재밌어요/);
});

test('v4.23.0: 재미 분석은 긴 채팅을 처음부터 끝까지 고르게 읽고 표시한 답장을 넣음', async () => {
    const f = await load(['FUN_READ_MAX', 'funSpreadPick'], STUBS);
    const idx = Array.from({ length: 200 }, (_, i) => i * 2 + 1);
    const got = f.funSpreadPick(idx, [51], 24);
    assert.strictEqual(got.length, 24);
    assert.strictEqual(new Set(got).size, 24);
    assert.ok(got.includes(51) && got.includes(399));
    assert.ok(got.filter(n => n < 133).length >= 4 && got.filter(n => n >= 133 && n < 266).length >= 4, got.join());
    assert.deepStrictEqual(f.funSpreadPick([1, 3], [], 24), [1, 3]);
});

test('v4.23.0: 앞·중간·뒤 재미 점수는 답장이 충분할 때만', async () => {
    const f = await load(['FUN_LEVEL', 'funByPart'], STUBS);
    const idx = Array.from({ length: 30 }, (_, i) => i);
    const rows = idx.map(n => ({ n, level: n < 10 ? 'great' : 'flat' }));
    const p = f.funByPart(rows, idx);
    assert.ok(p[0] > p[2], String(p));
    assert.strictEqual(f.funByPart(rows.slice(0, 5), idx), null);
    assert.strictEqual(f.funByPart(rows, idx.slice(0, 10)), null);
});
