// v4.26.0: 키워드 형식, 고른 언어 전부, 기존 로어북 맞추기, 영어로 쓰기
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const KEYS = ['stripReasoning', 'truncate', 'pickTag', 'tagLines', 'escapeHtml', 'parseRegexKey', 'keyMatches', 'LORE_LANGS', 'LORE_LANG_EN', 'LORE_KEYS_PER_LANG', 'LORE_SCRIPT', 'LORE_COMMON',
    'splitLoreKeys', 'checkLoreKey', 'loreKeyFires', 'loreScripts', 'testLoreKeys', 'readLangKeys', 'loreKeywordRules'];
const FIT = ['LORE_FIT_BATCH', 'LORE_FIT_CHARS', 'fitBatches', 'fitKeys', 'lostMacros', 'parseLoreFit', 'fitChanged', 'fillLoreKeys', 'fitWrite'];
const STUBS = `const charNameToMacro = (t) => t; const getCurrentCharacter = () => null; const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);
const LOG = ''; let stopRequested = false; const loreNames = () => ({}); const console = { warn() {} };
const requestTagged = async (o) => { globalThis.__fitAsk.push(o); if (globalThis.__fitSay instanceof Error) throw globalThis.__fitSay; return globalThis.__fitSay; };`;
const get = () => { globalThis.__fitAsk = []; globalThis.__fitSay = ''; return load([...KEYS, ...FIT], STUBS); };
const RX = '/\\b(romance|romantic|dating|date night|love[ds]?|loving|confess(ed|es|ion)?|crush on|kiss(ed|es|ing)?|blush(ed|es|ing)?|embrac(e|ed|es|ing)|holding hands|held (my|your|her|his) hand|heartbeat|jealous(y)?)\\b/i';
const LIST = '연애, 데이트, 사랑, 고백, 짝사랑, 좋아해, 좋아한다, 좋아하는 사람, 설레, 설렘, 설렜, 두근, 키스, 입맞춤, 입술, 포옹, 껴안, 끌어안, 품에, 손을 잡, 손잡, 깍지, 얼굴이 붉, 얼굴이 빨개, 귀가 빨개, 질투, 보고 싶, 보고싶';
const old = (o = {}) => ({ id: 1, book: 'w', uid: 5, name: '온실', constant: false, before: 'The greenhouse is locked. {{char}} hates it.', beforeKeys: ['온실'], ...o });

test('키워드: 낱말 여러 개와 영어 정규식 하나가 하나도 안 빠지고 통과', async () => {
    const f = await get();
    const all = f.splitLoreKeys(`${LIST}, ${RX}`);
    assert.strictEqual(all.length, 29);
    const r = f.readLangKeys(`<keys_ko>${LIST}</keys_ko><keys_en>${RX}</keys_en>`, ['ko', 'en'], { fire: ['나 너 좋아해', 'He kissed me'] });
    assert.deepStrictEqual([r.dropped, r.missing, r.keys.length], [[], [], 29]);
    assert.ok(f.loreKeyFires(RX, 'she blushed') && !f.loreKeyFires(RX, 'a glove'));
});

test('키워드: 고른 언어마다 규칙이 있고, 빠진 언어를 알아냄 (한자만으로 일본어·중국어를 헷갈리지 않음)', async () => {
    const f = await get();
    const rule = f.loreKeywordRules(['ko', 'ja', 'zh'], '봇');
    assert.ok(/- Korean/.test(rule) && /- Japanese/.test(rule) && /- Chinese/.test(rule) && !/- English/.test(rule));
    assert.deepStrictEqual(f.readLangKeys('<keys_ko>온실</keys_ko><keys_ja>温室</keys_ja><keys_zh></keys_zh><keys_en>/(/</keys_en>', ['ko', 'ja', 'zh', 'en'], {}).missing, ['zh', 'en']);
});

test('맞추기 읽기: 원래 키워드는 남기고 더함, 뺄 것만 빼고, 같은 글이면 그대로', async () => {
    const f = await get();
    const batch = [old(), old({ id: 2, uid: 6, beforeKeys: ['창고', '헛간'] }), old({ id: 3, uid: 7 })];
    const raw = `<fit><item><id>#1</id><verdict>fix</verdict><why>이유</why><keys_ko>유리 온실</keys_ko><content>The greenhouse is open.</content></item>
<item><id>2</id><verdict>keep</verdict><keys_ko>곳간</keys_ko><drop_keys>헛간</drop_keys><content>무시</content></item><item><id>3</id><verdict>off</verdict></item><item><id>9</id><verdict>fix</verdict></item></fit>`;
    const [a, b, c] = f.parseLoreFit(raw, batch, ['ko', 'en']);
    assert.deepStrictEqual([a.verdict, a.keys, a.missing, a.on], ['fix', ['온실', '유리 온실'], ['en'], true]);
    assert.deepStrictEqual([b.verdict, b.text === b.before, b.keys], ['keep', true, ['창고', '곳간']]);
    assert.deepStrictEqual([c.verdict, c.on], ['off', false], '끄기는 저절로 체크되지 않음');
    assert.deepStrictEqual(f.fitKeys(['가나'], [], ['가나']), ['가나'], '키워드가 하나도 없게 만들지 않음');
    assert.deepStrictEqual(f.lostMacros(a.before, a.text), ['{{char}}']);
});

test('맞추기 묶음: 빠지는 항목이 없고 한 번에 10개까지', async () => {
    const f = await get();
    const items = Array.from({ length: 23 }, (_, i) => old({ id: i + 1, before: i === 3 ? 'x'.repeat(20000) : 'x' }));
    const b = f.fitBatches(items);
    assert.deepStrictEqual(b.flat().map(x => x.id), items.map(x => x.id));
    assert.ok(b.every(x => x.length <= 10));
    assert.strictEqual(f.fitBatches(items.filter(x => x.id !== 4)).length, 3);
});

test('빠진 언어 채우기: 빠졌을 때만 한 번 부르고, 실패해도 결과는 남음', async () => {
    const f = await get();
    const e = { name: '온실', keys: ['온실'], missing: [], constant: false, text: 't' };
    await f.fillLoreKeys([e], ['ko', 'ja'], { name: '봇' });
    assert.strictEqual(globalThis.__fitAsk.length, 0);
    e.missing = ['ja'];
    globalThis.__fitSay = new Error('network');
    await f.fillLoreKeys([e], ['ko', 'ja'], { name: '봇' });
    assert.deepStrictEqual(e.keys, ['온실']);
    globalThis.__fitSay = '<more><item><id>1</id><keys_ja>温室\nビニールハウス</keys_ja></item></more>';
    await f.fillLoreKeys([e], ['ko', 'ja'], { name: '봇' });
    assert.deepStrictEqual([e.keys, e.missing, globalThis.__fitAsk.length], [['온실', '温室', 'ビニールハウス'], [], 2]);
});

test('맞추기 적용: 비교한 뒤 바뀐 항목은 안 건드리고, 끄기는 내용을 남김', async () => {
    const f = await get();
    const x = { ...old(), verdict: 'fix', text: 'New.', keys: ['온실', '유리'] };
    const e = { uid: 5, content: x.before, key: ['온실'], order: 77 };
    assert.deepStrictEqual(f.fitWrite(e, x).map(l => l.kind), ['lore-edit', 'lore-keys']);
    assert.deepStrictEqual([e.content, e.key, e.order], ['New.', ['온실', '유리'], 77]);
    assert.strictEqual(f.fitWrite(e, x), null);
    assert.strictEqual(f.fitWrite(undefined, x), null);
    const off = { uid: 5, content: x.before, key: ['온실'] };
    assert.deepStrictEqual(f.fitWrite(off, { ...x, verdict: 'off' }).map(l => l.kind), ['lore-off']);
    assert.deepStrictEqual([off.disable, off.content], [true, x.before]);
});

test('영어로 쓰기: 이름·대사·괄호는 괜찮고 한국어 설명만 잡아서, 많이 남았을 때만 한 번 더 바꿈', async () => {
    const stub = `${STUBS} const getSettings = () => ({ pasteKeepLines: true }); const sourceOrigin = () => 'ko'; const macroNameRule = () => '';`;
    globalThis.__fitAsk = [];
    const f = await load(['pickTag', 'koreanLines', 'englishTextRule', 'toEnglishText'], stub);
    const good = '- 한가람 (Han Garam), second-year at 달빛 고등학교.\n- Says "나는 그런 거 정말 몰라요." when cornered.\n- Friends: 이도윤, 박서진, 최은호, 정하늘.';
    assert.deepStrictEqual(f.koreanLines(good), []);
    assert.strictEqual(await f.toEnglishText(good, {}), good);
    assert.strictEqual(globalThis.__fitAsk.length, 0);
    const bad = '- 말이 적고 무뚝뚝하다.\n- 비가 오면 먼저 우산을 내민다.\n- 칭찬을 들으면 화제를 돌린다.';
    assert.strictEqual(f.koreanLines(bad).length, 3);
    globalThis.__fitSay = '<english>- Quiet and blunt.</english>';
    assert.strictEqual(await f.toEnglishText(bad, {}), '- Quiet and blunt.');
    assert.match(f.englishTextRule({}, 'x'), /ENGLISH/);
});
