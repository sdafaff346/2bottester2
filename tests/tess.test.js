// v4.34.0 테스: language of the answer, which material is picked, how an answer is drawn.
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const NAMES = ['truncate', 'escapeHtml', 'LORE_AT_DEPTH', 'LORE_KINDS', 'placeNow', 'TESS_TALK', 'TESS_ROOM', 'TESS_CHAT_RE', 'TESS_PERSONA', 'TESS_RULES', 'TESS_LORE', 'TESS_CARD', 'TESS_MAP',
    'tessKinds', 'tessLang', 'TESS_LANGS', 'tessWords', 'tessScore', 'tessPassages', 'tessLoreText', 'tessPrompt', 'tessHtml', 'tessResultText', 'scoreText'];
const STUBS = 'const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []); const withCustom = (s, slot) => `${s}[${slot}]`; const ico = () => ""; const properNounRule = () => "NAME-RULE";';
const get = () => load(NAMES, STUBS);

test('테스: 질문한 언어를 알아봄', async () => {
    const f = await get();
    assert.strictEqual(f.tessLang('로어북 depth는 몇이 좋아?'), 'ko');
    assert.strictEqual(f.tessLang('Description token budget이 뭐야?'), 'ko');
    assert.strictEqual(f.tessLang('Where should I put this entry in the lorebook?'), 'en');
    assert.strictEqual(f.tessLang('ロアブックの順序はどう決めますか？'), 'ja');
    assert.strictEqual(f.tessLang('世界书的顺序怎么设置？'), 'zh');
    assert.strictEqual(f.tessLang('Is this line good? "안녕, 오랜만이야"'), 'en');
    assert.strictEqual(f.tessLang('???', 'ja'), 'ja');
});

test('테스: 질문과 관련된 로어북 내용부터 보내고, 설정은 전부 보여 줌', async () => {
    const f = await get();
    const long = 'x'.repeat(f.TESS_ROOM.lore - 20);
    const out = f.tessLoreText([
        { key: ['항구'], comment: '항구', content: long, position: 0, order: 90 },
        { key: ['등대'], comment: '등대', content: 'The lighthouse was closed years ago.', position: 4, depth: 2, order: 120, constant: true },
    ], f.tessWords('등대는 언제 켜져?'));
    assert.match(out, /\[등대\] constant, in chat, depth 2, order 120; keys: 등대\nThe lighthouse/);
    assert.match(out, /\[항구\] keyword, before character, order 90; keys: 항구\n\(text not included here\)/);
});

test('테스: 원작 자료는 질문과 겹치는 부분만', async () => {
    const f = await get();
    const ref = '등대지기는 혼자 산다.\n\n시장은 아침에 연다.\n\n등대는 태풍 때 무너졌다.';
    assert.strictEqual(f.tessPassages(ref, f.tessWords('등대가 왜 무너졌어?')), '등대지기는 혼자 산다.\n…\n등대는 태풍 때 무너졌다.');
    assert.strictEqual(f.tessPassages(ref, f.tessWords('날씨')), '');
});

test('테스: 보내는 글에 추천 표, 지난 대화, 답할 언어가 들어감', async () => {
    const f = await get();
    const p = f.tessPrompt({ material: 'M', talk: [{ who: 'me', text: '첫 질문' }, { who: 'tess', text: '첫 답' }], question: 'Q?', lang: 'zh' });
    assert.match(p.system, /말투·호칭: in chat at depth 4, order 110/);
    assert.match(p.system, /\[ask\]$/);
    assert.ok(!p.system.includes('{{KINDS}}') && p.system.includes('{{char}}'));
    assert.match(p.prompt, /Creator: 첫 질문\n\nTess: 첫 답/);
    assert.match(p.prompt, /Simplified Chinese/);
});

test('테스: 답은 안전하게 바꿔서 그림', async () => {
    const f = await get();
    const h = f.tessHtml('**먼저** `order`를 봐요 <img src=x onerror=1>\n- 하나\n- 둘\n\n1. 가\n\n2. 나\n```text\n{{char}} looks <b>away</b>.\n```\n끝');
    assert.ok(!h.includes('<img') && h.includes('&lt;img'));
    assert.match(h, /<b>먼저<\/b> <code>order<\/code>/);
    assert.match(h, /<ul><li>하나<\/li><li>둘<\/li><\/ul><ol start="1"><li>가<\/li><li>나<\/li><\/ol>/);
    assert.match(h, /<pre>\{\{char\}\} looks &lt;b&gt;away&lt;\/b&gt;\.<\/pre>/);
    assert.match(f.tessHtml('```\ncut off'), /<pre>cut off<\/pre>/);
    assert.match(f.tessHtml('넣을 문장: ```{{char}} hums.```'), /<pre>\{\{char\}\} hums\.<\/pre>/); // one line: the text is not a language name
    assert.match(f.tessHtml('**`depth` 먼저** `a**b**`'), /<b><code>depth<\/code> 먼저<\/b> <code>a\*\*b\*\*<\/code>/);
});

test('v4.35.1: 저장된 대화를 못 읽었으면 빈 대화로 여기지 않고 다음에 다시 읽음', async () => {
    globalThis.__btFail = 1;
    const f = await load(['tessLoad', 'tessLog'], `const arr = v => (Array.isArray(v) ? v : []); const LOG = ''; let tessSeq = 0; let tessView = { key: null, log: [], wiped: null };
        const console = { warn() {} }; const getCurrentCharacter = () => ({ avatar: 'a.png' }); const tessKeyOf = c => 'k:' + c.avatar; const renderTess = () => {};
        const SillyTavern = { libs: { localforage: { getItem: async () => { if (globalThis.__btFail-- > 0) throw new Error('busy'); return [{ who: 'me', text: '예전 질문' }]; } } } };`);
    await f.tessLoad();
    assert.strictEqual((await f.tessLog('k:a.png')).length, 1);
});
