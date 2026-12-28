// v4.35.0: 캐릭터 언어 네 가지, {{user}} 이야기는 시킨 것만, 원작 비교. Names and settings here are made up.
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const ARR = 'const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);';

test('캐릭터 언어: 고른 언어로 이름을 쓰고, 자동은 섣불리 정하지 않음', async () => {
    const f = await load(['SOURCE_LANG', 'sourceOrigin', 'properNounRule', 'englishTextRule'], `${ARR} const getSettings = () => ({}); const macroNameRule = () => '';`);
    assert.deepStrictEqual(Object.keys(f.SOURCE_LANG).sort(), ['auto', 'en', 'ja', 'ko', 'other', 'zh']);
    const rule = (l) => f.properNounRule({ sourceLang: l });
    assert.match(rule('en'), /written in ENGLISH.*John Smith\(존 스미스\).*after that ENGLISH only/);
    assert.match(rule('ja'), /written in JAPANESE.*山田花子/);
    assert.match(rule('zh'), /written in SIMPLIFIED CHINESE.*李明/);
    assert.match(rule('ko'), /Korean only/);
    for (const strict of [true, false]) assert.match(f.englishTextRule({ sourceLang: 'en' }, 'x', { strict }), /written in ENGLISH in their official spelling/);
    assert.strictEqual(f.sourceOrigin({ urls: ['https://a.fandom.com/wiki/x'] }), 'unknown', '팬덤 위키만으로 영어권이라고 하지 않음');
    assert.strictEqual(f.sourceOrigin({ names: { ja: 'ジョン・スミス', seriesJa: 'ジョンのいえ' } }), 'unknown');
    assert.strictEqual(f.sourceOrigin({ names: { ja: '山田花子', seriesJa: 'はなのうた' } }), 'ja');
    assert.strictEqual(f.sourceOrigin({ names: { ja: '李明', origin: 'zh' } }), 'zh');
    assert.strictEqual(f.sourceOrigin({ sourceLang: 'ko', names: { origin: 'zh' } }), 'ko');
});

test('캐릭터 언어: 이름(한국어)도 {{char}}로 바뀌고 남의 이름은 그대로', async () => {
    const f = await load(['NAME_PARTICLE', 'NAME_WORDS', 'NAME_LEAD', 'NAME_LINE', 'NICK_LINE', 'charNameToMacro'], `${ARR} const charNames = new Map();`);
    const go = (name, t, whole = false) => f.charNameToMacro(t, { avatar: 'a', name }, { whole });
    assert.strictEqual(go('존 스미스', 'When John Smith(존 스미스) is tired, John Smith naps. Mary Brown(메리 브라운) waits.'), 'When {{char}} is tired, {{char}} naps. Mary Brown(메리 브라운) waits.');
    assert.strictEqual(go('John Smith', 'John Smith(존 스미스) naps near the river. 존 스미스 waits.'), '{{char}} naps near the river. {{char}} waits.');
    assert.strictEqual(go('리밍', '李明(리밍) drinks tea alone every night. 李明 leaves early.'), '{{char}} drinks tea alone every night. {{char}} leaves early.');
    assert.strictEqual(go('존 스미스', 'Name: John Smith(존 스미스)\nJohn Smith walks slowly.', true), 'Name: John Smith(존 스미스)\n{{char}} walks slowly.');
});

const USER = ['USER_WORD', 'userAsked', 'USER_OFF_RULE', 'USER_ON_RULE', 'withoutUser', 'userRules', 'userOutOfText', 'editUserOut'];

test('{{user}}: 직접 적은 곳만 지시로 치고, AI가 쓴 것은 아님', async () => {
    const f = await load(USER, ARR);
    assert.strictEqual(f.userAsked({}, ''), false);
    assert.strictEqual(f.userAsked({ caehDir: { list: [{ core: '{{user}}를 아낀다' }] }, buildFacts: { rows: [{ src: 'canon', on: true, text: '{{user}}' }] } }), false);
    for (const [cd, req] of [[{}, '유저랑 소꿉친구로'], [{ caehBase: '{{user}}한테는 반말' }], [{ caehCaution: '{{user}} 부르지 말 것' }], [{ authorNote: '유저는 이웃' }], [{ buildFacts: { rows: [{ src: 'mine', on: true, text: '{{user}}와 같은 반' }] } }]]) assert.strictEqual(f.userAsked(cd, req), true);
    assert.ok(!/\{\{user\}\}/.test(f.userRules(true, 'what {{user}} has to earn').split('\n')[0]));
});

test('{{user}}: 그래도 쓴 문장은 행동만 남기고, 관계를 정한 문장과 빈 제목은 뺌', async () => {
    const f = await load(USER, ARR);
    const { text, n } = f.userOutOfText([
        '### SPEECH', '- Talks bluntly. When {{user}} cries, {{char}} hands over a towel.', '- "Sit down, {{user}}." is the usual greeting.',
        '### WITH {{user}}', '- {{user}} is {{char}}\'s childhood friend.', '- {{char}} and {{user}} live next door.',
        '### HABITS', '- Eats alone.'].join('\n'));
    assert.strictEqual(text, '### SPEECH\n- Talks bluntly. When the other person cries, {{char}} hands over a towel.\n- "Sit down." is the usual greeting.\n### HABITS\n- Eats alone.');
    assert.ok(n >= 5);
    assert.strictEqual(f.userOutOfText('No mention.\n\n\nStays.').text, 'No mention.\n\n\nStays.');
    assert.strictEqual(f.editUserOut('Teases {{user}}.', '', false), 'Teases the other person.');
    assert.strictEqual(f.editUserOut('Teases {{user}}.', 'Ignores {{user}}.', false), 'Teases {{user}}.');
    assert.strictEqual(f.editUserOut('Teases {{user}}.', '', true), 'Teases {{user}}.');
});

const CMP = [...USER, 'truncate', 'pickTag', 'tagLines', 'quoteKey', 'sameText', 'cardSpot', 'applyEdits', 'CMP_KINDS', 'CMP_NONE', 'CMP_MISSING_MAX', 'readCompare', 'readLoreCompare', 'cmpIsIn', 'CMP_LORE_CHARS', 'loreCmpBatches', 'mergeCompare'];
const DESC = '- {{char}} is 19 years old.\n- Loves strawberry cake.\n- Shouts at everyone.\n- Keeps a pet turtle named Bori.';
const item = (kind, now, canon, after) => `<item><kind>${kind}</kind><now>${now}</now><canon>${canon}</canon><why>달라요</why><after>${after}</after></item>`;

test('원작 비교: 근거를 자료에서 찾은 것만 체크하고, 자리가 없는 지적은 버림', async () => {
    const f = await load(CMP, ARR);
    const source = '그는 올해 열일곱 살이다. 큰 소리를 내는 일은 거의 없다. 비가 오면 옥상에 올라간다.';
    const r = f.readCompare(`<found>${[
        item('틀림', '- {{char}} is 19 years old.', '그는 올해 열일곱 살이다.', '- {{char}} is 17 years old.'),
        item('과장', '- Shouts at everyone.', '그는 아무에게도 소리치지 않는다.', '- Rarely raises his voice.'),
        item('틀림', '- Plays the violin.', '비가 오면 옥상에 올라간다.', '- Plays nothing.'),
        item('빠짐', '- Shouts at everyone.', '비가 오면 옥상에 올라간다.', '- When it rains, goes up to the roof with {{user}}.'),
    ].join('')}</found><none>- Keeps a pet turtle named Bori.</none>`, { desc: DESC, source });
    assert.deepStrictEqual(r.items.map(x => [x.kind, x.on]), [['틀림', true], ['과장', false], ['빠짐', true]]);
    assert.strictEqual(r.lost, 1);
    assert.ok(!r.items[2].after.includes('{{user}}'));
    const all = f.mergeCompare([r], DESC);
    assert.deepStrictEqual(all.map(x => [x.kind, x.how, x.on]), [['틀림', 'replace', true], ['과장', 'replace', false], ['빠짐', 'append', true], ['자료에 없음', 'replace', false]]);
    const out = f.applyEdits(DESC, all.filter(x => x.on));
    assert.strictEqual(out.missed.length, 0);
    assert.strictEqual(out.text, '- {{char}} is 17 years old.\n- Loves strawberry cake.\n- Shouts at everyone.\n- Keeps a pet turtle named Bori.\n- When it rains, goes up to the roof with the other person.');
});

test('원작 비교: 자료를 나눠 읽으면 모든 부분에 없을 때만 “자료에 없음”, 같은 문장은 한 번만', async () => {
    const f = await load(CMP, ARR);
    const none = (...x) => `<found></found><none>${x.map(t => `- ${t}`).join('\n')}</none>`;
    const a = f.readCompare(none('Loves strawberry cake.', 'Keeps a pet turtle named Bori.'), { desc: DESC, source: 'x' });
    const b = f.readCompare(none('Keeps a pet turtle named Bori.'), { desc: DESC, source: 'y' });
    assert.deepStrictEqual(f.mergeCompare([a, b], DESC).map(x => x.before), ['Keeps a pet turtle named Bori.']);
    const src = '그는 올해 열일곱 살이다.';
    const one = f.readCompare(`<found>${item('틀림', 'is 19 years old', '없는 근거 문장입니다', 'is 20 years old')}</found>`, { desc: DESC, source: src });
    const two = f.readCompare(`<found>${item('틀림', '- {{char}} is 19 years old.', src, '- {{char}} is 17 years old.')}</found>`, { desc: DESC, source: src });
    assert.deepStrictEqual(f.mergeCompare([one, two], DESC).map(x => [x.after, x.on]), [['- {{char}} is 17 years old.', true]]);
});

test('원작 비교(로어북): 항목마다 따로 읽고, 번호가 틀려도 문장이 있는 항목에 붙임', async () => {
    const f = await load(CMP, ARR);
    const batch = [{ id: 1, before: 'Hill Library opened in 1990. It closes at six.' }, { id: 2, before: 'Bori is a turtle. It bites.' }];
    const source = '언덕 도서관은 1985년에 문을 열었다. 보리는 온순한 거북이다.';
    const li = (id, ...a) => item(...a).replace('<item>', `<item><id>#${id}</id>`);
    const { entries, lost } = f.readLoreCompare(`<found>${[
        li(1, '틀림', 'Hill Library opened in 1990.', '언덕 도서관은 1985년에 문을 열었다.', 'Hill Library opened in 1985.'),
        li(1, '틀림', 'It bites.', '보리는 온순한 거북이다.', 'It is gentle.'),
        li(9, '틀림', 'Nowhere to be found.', '보리는 온순한 거북이다.', 'x'),
    ].join('')}</found>\n<none>\n#1 | It closes at six.\n#2 | not in any entry\n</none>`, { batch, source });
    assert.deepStrictEqual([1, 2].map(id => entries.get(id).items.map(x => x.after)), [['Hill Library opened in 1985.'], ['It is gentle.']]);
    assert.deepStrictEqual([entries.get(1).none, entries.get(2).none, lost], [['It closes at six.'], [], 1]);
});

test('원작 비교: 넣은 문장인지 지금 글로 확인하고, 로어북은 글자 수로 나눠 빠짐없이 봄', async () => {
    const f = await load(CMP, ARR);
    const x = { how: 'replace', before: 'He is loud and rude.', after: 'He is loud' };
    assert.deepStrictEqual([f.cmpIsIn(x, 'He is loud and rude.'), f.cmpIsIn(x, 'He is loud')], [false, true]);
    assert.deepStrictEqual([f.cmpIsIn({ ...x, after: '' }, 'He is loud and rude.'), f.cmpIsIn({ ...x, after: '' }, '')], [false, true]);
    const list = Array.from({ length: 7 }, (_, i) => ({ id: i, before: 'a'.repeat(i === 3 ? 50000 : 9000) }));
    const b = f.loreCmpBatches(list);
    assert.deepStrictEqual(b.flat().map(e => e.id), [0, 1, 2, 3, 4, 5, 6]);
    assert.ok(b.every(g => g.length === 1 || g.reduce((n, e) => n + e.before.length, 0) <= f.CMP_LORE_CHARS));
});
