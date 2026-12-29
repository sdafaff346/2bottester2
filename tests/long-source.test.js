// v4.38.0 긴 원작 자료: the passages a grading reads. 겹치는 진단: each check keeps to its own job.
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const NAMES = ['truncate', 'quoteKey', 'hashText', 'READ_PART', 'READ_PARTS_MAX', 'READ_REV', 'SCENES_KEEP', 'splitSource', 'readKey', 'unreadParts', 'sceneText', 'mergeReadings',
    'thinLines', 'spreadText', 'refLimit', 'tessWords', 'PASSAGE_CHARS', 'PASSAGE_SHARE', 'sourcePassages', 'CRIT_DROPPED', 'critItems', 'gradingFocus', 'refUseOf', 'gradingRef', 'MODEL_FAMILIES', 'modelFitResult', 'gradedAlready'];
const get = () => load(NAMES, "const arr = (x) => (Array.isArray(x) ? x : []); const getSettings = () => ({ refMaxChars: 15000 });");

const filler = (n) => Array.from({ length: n }, (_, i) => '도윤은 ' + i + '번째 날에도 평소처럼 하루를 보냈다. ' + '별일은 없었다. '.repeat(20)).join('\n');
const QUOTE = '"문은 내가 닫는다. 너는 뒤돌아보지 마."';
const LONG = [filler(120), '등대에서 도윤이 말했다. ' + QUOTE, filler(120), '도윤은 우산을 두 개 들고 온천 앞에서 기다렸다.', filler(120)].join('\n');
const crit = { items: [{ id: 'c1', src: 'canon', text: '위험하면 앞에 선다', quote: QUOTE }, { id: 'u1', src: 'play', text: '공통' }] };
const readAll = (f, refText) => Object.fromEntries(f.splitSource(refText).map((p, i) => [f.readKey('도윤', p), { scenes: [], notes: Array.from({ length: 200 }, (_, n) => '정리 ' + i + '-' + n + ' ' + '글'.repeat(40)) }]));

test('긴 자료: 기준의 근거 문장과 대화에 나온 드문 말이 있는 원문이 들어가고, 한도를 안 넘음', async () => {
    const f = await get();
    const cd = { refText: LONG, criteria: crit, sourceRead: readAll(f, LONG) };
    const focus = f.gradingFocus(cd, '비가 오네. 온천에 우산 가져왔어?');
    assert.ok(!f.gradingRef(cd, '도윤').includes(QUOTE), '전에는 원문이 빠졌음');
    const t = f.gradingRef(cd, '도윤', 15000, focus);
    assert.ok(t.includes(QUOTE) && t.includes('우산을 두 개 들고 온천 앞에서'));
    assert.ok(t.includes('정리 0-') && t.includes('Passages copied word for word'));
    assert.ok(t.length <= 15000, String(t.length));
    const u = f.refUseOf(cd, '도윤', focus);
    assert.deepStrictEqual([u.chars, u.quotes, u.unread], [LONG.trim().length, 1, 0]);
    assert.ok(u.passages >= 2);
});

test('긴 자료: 짧으면 원문 전부, 안 읽은 자료도 근거 문장은 들어감, 관련 구절이 없으면 정리만', async () => {
    const f = await get();
    assert.strictEqual(f.gradingRef({ refText: '짧다', criteria: crit }, '도윤', 15000, { quotes: ['짧다'], text: '짧다' }), '짧다');
    assert.strictEqual(f.refUseOf({ refText: '짧다' }, '도윤', { quotes: [], text: '' }), null);
    const cd = { refText: LONG, criteria: crit };
    assert.ok(f.gradingRef(cd, '도윤', 15000, f.gradingFocus(cd, '')).includes(QUOTE));
    assert.ok(f.refUseOf(cd, '도윤', f.gradingFocus(cd, '')).unread > 0);
    const read = { refText: LONG, sourceRead: readAll(f, LONG) };
    assert.strictEqual(f.gradingRef(read, '도윤', 15000, { quotes: ['없는 문장이에요'], text: 'qqq zzz' }), f.gradingRef(read, '도윤'));
});

test('긴 자료: 두 구절에 걸친 근거도 찾고, 20만 자도 금방 끝남', async () => {
    const f = await get();
    const a = '가'.repeat(690) + ' 그는 조용히';
    const p = f.sourcePassages(a + '\n' + '문을 닫고 웃었다. ' + '나'.repeat(690), { quotes: ['그는 조용히 문을 닫고 웃었다'] }, 6000);
    assert.strictEqual(p.quotes, 1);
    assert.ok(p.count >= 2);
    const big = filler(1200);
    const t0 = Date.now();
    f.sourcePassages(big, { quotes: Array(10).fill(QUOTE), text: LONG }, 6750);
    assert.ok(big.length > 200000 && Date.now() - t0 < 1500, String(Date.now() - t0));
});

test('모델별 적합도: 평균은 확장이 계산하고, 카드에 없는 인용은 버림', async () => {
    const f = await get();
    const r = f.modelFitResult({ overall: 99, fun: 99, model_fit: [{ model: 'GPT', score: 60 }, { model: 'claude', score: '80' }, { model: 'other', score: 0 }],
        issues: [{ problem: '있음', evidence: '절대 웃지 마라' }, { problem: '없음', evidence: '지어낸 문장' }, { problem: '인용 없음' }, { evidence: '절대' }] }, '그는 절대 웃지 마라.');
    assert.strictEqual(r.overall, 70);
    assert.strictEqual(r.fun, undefined);
    assert.deepStrictEqual(r.issues.map(x => x.problem), ['있음', '인용 없음']);
    assert.throws(() => f.modelFitResult({ issues: [] }, ''), /모델별 점수/);
});

test('롤플 채팅: 같은 채팅·같은 카드로 한 최근 평가의 지적만 넘김', async () => {
    const f = await get();
    const h = (o) => ({ mode: 'chat', chatId: 'A', cardHash: 'k', result: { criteria: [{ verdict: 'fail', text: '반말' }, { verdict: 'pass', text: '통과' }], other: [{ text: '그 밖' }] }, ...o });
    assert.deepStrictEqual(f.gradedAlready({ history: [h({ mode: 'card' }), h()] }, 'A', 'k'), ['반말', '그 밖']);
    assert.deepStrictEqual(f.gradedAlready({ history: [h()] }, 'A', '바뀜'), []);
    assert.deepStrictEqual(f.gradedAlready({ history: [h()] }, 'B', 'k'), []);
    assert.deepStrictEqual(f.gradedAlready({}, '', ''), []);
});
