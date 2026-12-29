// v4.36.0: 결과 화면의 고칠 것 묶기, 시간 표시
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const BASE = "const arr = x => Array.isArray(x) ? x : []; const normalizeField = x => String(x || 'description').toLowerCase();";
const row = (id, text, paste, extra = {}) => ({ id, text, verdict: 'fail', weight: 2, fix_where: 'description', fix_before: '', fix_paste: paste, ...extra });

test('v4.36.0: 같은 문장으로 고쳐지는 문제만 묶고, 하나도 빠뜨리지 않음', async () => {
    const f = await load(['dedupNorm', 'bigrams', 'dice', 'sameFix', 'groupFixes'], BASE);
    const list = [
        row('a', '선배에게는 존댓말을 씀', 'To seniors {{char}} speaks in short, stiff polite speech.'),
        row('b', '칭찬받으면 딴청을 부림', 'When praised, {{char}} looks away and changes the subject.'),
        row('c', '윗사람 앞에서 말투가 풀리지 않음', 'To seniors {{char}} speaks in short and stiff polite speech.'),
        row('d', '선배에게는 존댓말을 쓴다', ''),
        row('e', '비 오는 날을 싫어함', 'To seniors {{char}} speaks in short, stiff polite speech.', { fix_where: 'scenario' }),
        row('f', '모르는 문제', ''),
    ];
    const g = f.groupFixes(list).map(x => x.map(y => y.id));
    assert.deepStrictEqual(g, [['a', 'c', 'd'], ['b'], ['e'], ['f']]);
});

test('v4.36.0: 같은 줄을 고치는 문제는 새 문장이 달라도 한 묶음', async () => {
    const f = await load(['dedupNorm', 'bigrams', 'dice', 'sameFix'], BASE);
    const a = row('a', '화를 잘 냄', 'He snaps first.', { fix_before: 'He is always calm and kind.' });
    assert.ok(f.sameFix(a, row('b', '부탁을 거절함', 'Turns requests down twice.', { fix_before: '“He is always calm and kind.”' })));
    assert.ok(!f.sameFix(a, row('c', '부탁을 거절함', 'Turns requests down twice.', { fix_before: 'She likes rain and tea.' })));
});

test('v4.36.0: 거르기 단추는 실제로 갈리는 것만 나오고 개수가 맞음', async () => {
    const f = await load(['FIX_FILTERS', 'fixKinds', 'groupKinds', 'fixBarHtml'], BASE);
    const html = f.fixBarHtml([[row('a', 'x', '', { weight: 3 }), row('b', 'y', '')], [row('c', 'z', '', { verdict: 'partial' })], [{ id: 'o', other: true }]]);
    assert.deepStrictEqual([...html.matchAll(/data-fixfilter="(\w+)"[^>]*>([^<]+)</g)].map(m => m[2]), ['전체 4', '중요한 것 2', '실패 2', '부분 1', '기준표 밖 1']);
    assert.ok(!f.fixBarHtml([[row('a', 'x', '')], [row('b', 'y', '')]]).includes('data-fixfilter'));
    assert.strictEqual(f.fixBarHtml([[row('a', 'x', '')]]), '');
});

test('v4.36.0: 시간은 초 없이 오늘·어제·날짜로, 자정을 넘으면 어제', async () => {
    const f = await load(['whenText'], '');
    const now = new Date(2026, 2, 2, 0, 5).getTime();
    assert.strictEqual(f.whenText(new Date(2026, 2, 2, 0, 1).getTime(), now), '오늘 오전 12:01');
    assert.strictEqual(f.whenText(new Date(2026, 2, 1, 23, 59, 59).getTime(), now), '어제 오후 11:59');
    assert.strictEqual(f.whenText(new Date(2026, 0, 5, 12, 0).getTime(), now), '1월 5일 오후 12:00');
    assert.strictEqual(f.whenText(new Date(2025, 11, 31, 9, 7).getTime(), now), '2025년 12월 31일 오전 9:07');
    assert.strictEqual(f.whenText('없음', now), '');
});

test('v4.36.0: 끝난 문구는 화면에서 본 뒤에만 사라지고, 실패 문구와 진행 중 문구는 남음', async () => {
    const f = await load(['STATUS_ICONS', 'STATUS_KEEP_MS', 'statusTimer', 'statusRaw', 'lastStatus', 'fadeStatus', 'setStatus'], `
        const T = globalThis.__btT = { fn: null, min: true, text: '' }; let running = false;
        const setTimeout = (fn) => { T.fn = fn; return 1; }; const clearTimeout = () => { T.fn = null; };
        const document = { hidden: false };
        const status = { set textContent(v) { T.text = v; }, closest: () => null };
        const $id = (id) => (id === 'status' ? status : id === 'panel' ? { style: {}, classList: { contains: () => T.min } } : null);`);
    const T = globalThis.__btT;
    f.setStatus('✅ 다 했어요');
    T.fn(); // still folded away: not seen yet
    assert.strictEqual(T.text, '다 했어요');
    T.min = false; T.fn();
    assert.strictEqual(T.text, '대기 중');
    T.fn = null;
    f.setStatus('❌ 실패: 연결');
    assert.ok(T.fn === null && T.text.includes('실패'));
    f.setStatus('✅ 하나'); const old = T.fn;
    f.setStatus('📊 평가 중'); old();
    assert.ok(T.text.includes('평가 중'));
});
