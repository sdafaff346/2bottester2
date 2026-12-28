// v4.27.0: 사실표는 화면에 한국어, AI에는 영어
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const NAMES = ['INPUT_LINES', 'INPUT_KEEP', 'INPUT_HEADS', 'INPUT_MARK', 'toInput', 'inputHead', 'inputKey', 'parseInputLines', 'inputQueue', 'englishInput', 'englishInputNow', 'hashText', 'pickTag', 'koreanLines', 'truncate', 'FACT_SRC', 'factsForWriter', 'caehGuide'];
const get = (say) => {
    globalThis.__in = { db: {}, asks: [], say };
    return load(NAMES, `const arr = (v) => (Array.isArray(v) ? v : []); let stopRequested = false;
        const getCurrentCharacter = () => ({ avatar: 'a' }); const getSettings = () => ({}); const stripReasoning = (t) => t; const withTimer = (l, p) => p; const englishTextRule = () => ''; const sourceOrigin = (cd) => cd?.sourceLang || 'ko';
        const loadCharData = async () => structuredClone(globalThis.__in.db); const saveCharData = async (c, d) => { globalThis.__in.db = structuredClone(d); };
        const callLLM = async (o) => { globalThis.__in.asks.push(o.prompt); return globalThis.__in.say(o.prompt); };`);
};
const echo = (p) => `<lines>\n${p.split('\n').map(l => l.replace(/\|.*/, (m) => `| EN${m.length}`)).join('\n')}\n</lines>`;
const rows = (...t) => t.map((text, i) => ({ id: i, sec: '말투', src: 'canon', on: true, text }));

test('사실표: 한 번에 묶어서 영어로 바꾸고, 다음엔 고친 줄만 바꿈', async () => {
    const f = await get(echo);
    const [one] = await f.englishInput([f.factsForWriter(rows('짧게 말한다', '비 오는 날엔 먼저 걷는다', 'Already English'))]);
    assert.ok(one.startsWith('## Speech (말투)\n- EN') && one.includes('- Already English') && !/짧게|비 오는|[\x02\x03]/.test(one));
    assert.deepStrictEqual([globalThis.__in.asks.length, globalThis.__in.asks[0].split('\n').length], [1, 2]);
    await f.englishInput([f.factsForWriter(rows('짧게 말한다', '비 오는 날엔 뛰어간다'))]);
    assert.deepStrictEqual(globalThis.__in.asks.slice(1), ['1| 비 오는 날엔 뛰어간다']);
    await Promise.all([f.englishInput([f.toInput('새 줄이다')]), f.englishInput([f.toInput('새 줄이다')])]);
    assert.strictEqual(globalThis.__in.asks.length, 3, '동시에 불러도 한 번만');
});

test('사실표: 빠뜨린 줄은 한국어로라도 보내고, 잘린 줄도 표시가 안 남음', async () => {
    const f = await get(() => '<lines>\n2| Second.\n</lines>');
    const [t] = await f.englishInput([f.toInput('첫째 줄\n둘째 줄')]);
    assert.strictEqual(t, '첫째 줄\nSecond.');
    const [cut] = await f.englishInput([f.toInput('아주 긴 줄이다').slice(0, 4) + '\n…(truncated)…\nnext']);
    assert.ok(!/[\x02\x03]/.test(cut) && cut.endsWith('next'));
});

test('표시는 저장 열쇠를 안 바꾸고, 직접 적은 메모·캐해 기준은 적은 그대로', async () => {
    const f = await get(echo);
    assert.strictEqual(f.hashText(f.toInput('짧게 말한다')), f.hashText('짧게 말한다'));
    const g = f.caehGuide({ caehBase: '무뚝뚝하게', caehCaution: '존댓말 금지' });
    assert.ok(g.includes('무뚝뚝하게') && g.includes('존댓말 금지') && !g.includes('\x02'));
});
