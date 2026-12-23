// v4.18.0: 장면 시험, edits that must stay with their own character, language detection.
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const ARR = 'const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);';
// two characters; opening "b" while a save for "a" waits is simulated inside loadCharData
const SWITCH = `${ARR}
let open = 'a.png'; const db = { 'a.png': {}, 'b.png': {} }; globalThis.__btSw = { db, onLoad: null };
const getCurrentCharacter = () => ({ avatar: open });
const loadCharData = async (c) => { const d = structuredClone(db[c.avatar]); globalThis.__btSw.onLoad?.(); return d; };
const saveCharData = async (c, d) => { db[c.avatar] = structuredClone(d); };
globalThis.__btSw.open = (x) => { open = x; };
let factSaveTimer = 0;`;

test('카드 언어: 한글 이름이나 일본어 원문이 섞인 영어 카드는 영어, 가나 없는 한자는 중국어', async () => {
    const f = await load(['textLanguage?', 'hangulRatio', 'describeFormat'], '');
    const lang = (t) => f.describeFormat(t).lang;
    assert.strictEqual(lang('{{char}} ducks through every doorway and eats candy while pretending not to listen. Calls people by surname + 칭. 아츠시(紫原敦, むらさきばら)'), '영어');
    assert.strictEqual(lang('그는 늘 과자를 먹는다. Calls: 칭'), '한국어');
    assert.strictEqual(lang('彼はいつもお菓子を食べている。'), '일본어');
    assert.strictEqual(lang('他总是在吃零食，不太喜欢说话。'), '중국어');
});

test('캐해 방향: 저장하는 사이 캐릭터를 바꿔도 원래 캐릭터에 저장되고 다른 캐릭터에는 안 섞임', async () => {
    const f = await load(['saveDirection'], `${SWITCH}\nlet dirView = { avatar: 'a.png', dir: { list: [{ title: '가' }], pick: 0 } };
globalThis.__btSw.other = () => { open = 'b.png'; dirView = { avatar: 'b.png', dir: { list: [{ title: '나' }], pick: 0 } }; };`);
    const w = globalThis.__btSw;
    w.onLoad = w.other;
    await f.saveDirection();
    assert.strictEqual(w.db['a.png'].caehDir?.list[0].title, '가');
    assert.strictEqual(w.db['b.png'].caehDir, undefined);
});

test('사실표: 고친 직후 캐릭터를 바꿔도 고친 내용이 남음', async () => {
    const f = await load(['saveFactsNow'], `${SWITCH}\nlet buildFactsView = null;`);
    const w = globalThis.__btSw;
    w.open('b.png');
    await f.saveFactsNow({ avatar: 'a.png', facts: { v: 2, rows: [{ id: 1, text: ' 고친 줄 ' }, { id: 2, text: ' ' }] } });
    assert.deepStrictEqual(w.db['a.png'].buildFacts?.rows.map(r => r.text), ['고친 줄']);
    assert.strictEqual(w.db['b.png'].buildFacts, undefined);
});

test('사실표: AI가 태그를 [AI 지식]·[ 원작 ]처럼 써도 출처를 읽음', async () => {
    const f = await load(['FACT_SRC', 'parseFactRows'], '');
    assert.deepStrictEqual(f.parseFactRows('- [AI 지식][앎] 가\n- [ 원작 ] 나\n- [공식 설정] 다').map(r => [r.src, r.known, r.text]), [['ai', true, '가'], ['canon', false, '나'], ['official', false, '다']]);
});

test('고친 판: 다시 검수해서 고칠 게 없어도 전에 고친 판이 사라지지 않음', async () => {
    const f = await load(['takeFixed'], 'const countTokens = async () => 5; const buildChecks = () => []; const ctx = () => ({ name1: "" });');
    const r = { text: '처음', view: 'orig', review: null, checkOpts: {} };
    await f.takeFixed(r, { issues: ['가'], fixed: '고침', from: 'trial' });
    assert.deepStrictEqual([r.view, r.review.fixed, r.review.issues.length], ['fixed', '고침', 1]);
    await f.takeFixed(r, { issues: [], fixed: '', from: 'review' });
    assert.deepStrictEqual([r.view, r.review.fixed, r.review.issues.length], ['fixed', '고침', 0]);
});

test('장면 시험: 매크로를 채우고, 장면마다 따로 묻고, 중단하면 멈춤', async () => {
    const f = await load(['stripReasoning', 'truncate', 'TRIAL_LINES', 'trialLines', 'trialSystem', 'playScenes'], `${ARR}
const st = { trialLines: '', testProfile: 'p' }; let stopRequested = false; const calls = [];
globalThis.__btTr = { st, calls, stop: (v) => { stopRequested = v; } };
const getSettings = () => st; const callLLM = async (o) => { calls.push(o); return '<think>x</think>답'; };`);
    const t = globalThis.__btTr;
    assert.strictEqual(f.trialLines().length, 3);
    t.st.trialLines = '가\n\n나\n다\n라';
    assert.deepStrictEqual(f.trialLines(), ['가', '나', '다']);
    assert.deepStrictEqual(await f.playScenes('{{char}}는 {{user}}를 피한다', '미루', ['가', '나']), ['답', '답']);
    assert.match(t.calls[0].system, /미루는 유저를 피한다/);
    assert.ok(!/\{\{/.test(t.calls[0].system));
    assert.deepStrictEqual(t.calls.map(c => [c.prompt, c.profileId]), [['유저: 가', 'p'], ['유저: 나', 'p']]);
    t.stop(true);
    await assert.rejects(f.playScenes('x', '미루', ['가']), /중단됨/);
});

test('로어북: 가나가 든 키워드만 있으면 중국어 키워드가 없다고 알려 줌', async () => {
    const f = await load(['LORE_SCRIPT', 'loreScripts'], '');
    assert.deepStrictEqual(f.loreScripts('図書館の鍵'), ['ja']);
    assert.ok(f.loreScripts('圖書館').includes('zh'));
});
