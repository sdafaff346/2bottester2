// v4.17.0 로어북 만들기: keyword tests, reading the draft, file format, verification, undo → reapply.
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const NAMES = ['stripReasoning', 'truncate', 'pickTag', 'tagLines', 'escapeHtml', 'parseRegexKey', 'keyMatches', 'LORE_LANGS', 'readLangKeys', 'LORE_MAX', 'LORE_MAX_CONSTANT', 'LORE_KEYS_PER_LANG',
    'LORE_SCRIPT', 'LORE_COMMON', 'splitLoreKeys', 'checkLoreKey', 'josa', 'loreKeyFires', 'loreScripts', 'testLoreKeys', 'parseLoreDraft', 'loreEntryNotes',
    'koSplit', 'koJoin', 'KO_FUSE', 'KO_REGULAR_B', 'KO_REGULAR_H', 'koVerbForms', 'koTrim', 'KO_NEXT', 'koVerbKey', 'JA_GODAN', 'JA_ICHIDAN_END', 'JA_ICHIDAN_ONE', 'jaVerbForms', 'zhVerbForms', 'KO_TAIL', 'expandLoreKey', 'loreLineLang', 'silentLines', 'guardLoreKey', 'regexWords', 'trimRegexKey', 'dropCrossKeys', 'noisyKeys',
    'LORE_POS', 'LORE_AT_DEPTH', 'LORE_KINDS', 'LORE_KIND_RULE', 'loreKindOf', 'placeNow', 'placeFor', 'samePlace', 'placeText', 'wholeWordsHurt', 'placeWrite', 'placeFlip', 'placeEdit',
    'loreEntryOptions', 'loreFile', 'parseLoreVerify', 'usableLore'];
const STUBS = 'const charNameToMacro = (t) => t; const getCurrentCharacter = () => null; const ctx = () => ({ chat: [] }); const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);';
const get = () => load(NAMES, STUBS);
const entry = (o) => `<entry><name>${o.name ?? '이름'}</name><type>${o.type || 'keyword'}</type><why>이유</why><src>${o.src || 'sheet'}</src><keys_ko>\n${o.ko || ''}\n</keys_ko><keys_en>\n${o.en || ''}\n</keys_en><fire>\n${o.fire || ''}\n</fire><nofire>\n${o.nofire || ''}\n</nofire><ask>\n${o.ask || ''}\n</ask><content>${o.content ?? '내용'}</content></entry>`;

test('키워드 나누기: 정규식 안의 쉼표는 지키고, 일반 키워드는 쉼표로 나눔', async () => {
    const f = await get();
    assert.deepStrictEqual(f.splitLoreKeys('도서관, 書庫、Library\n/책{1,2}장/i, 사서\n- 열람실'), ['도서관', '書庫', 'Library', '/책{1,2}장/i', '사서', '열람실']);
    assert.deepStrictEqual(f.splitLoreKeys('/\\b(Sam|Sammy)\\b/i'), ['/\\b(Sam|Sammy)\\b/i']);
    assert.deepStrictEqual(f.splitLoreKeys(''), []);
});

test('키워드 점검: 실리태번이 못 읽거나 늘 켜지는 것은 이유와 함께 뺌', async () => {
    const f = await get();
    const why = (k, o) => f.checkLoreKey(k, o).why || '';
    assert.match(why('샘'), /한 글자/);
    assert.match(why('학교'), /흔한/);
    assert.match(why('{{user}}'), /늘 켜져요/);
    assert.match(why('/a/b/'), /\//);
    assert.match(why('/그림(/'), /문법/);
    assert.match(why('/(가+)+나/'), /느려질/);
    assert.match(why('/\\b그림\\b/'), /영어에만/);
    assert.match(why('/그림*|/'), /아무 글/);
    assert.match(why('아츠', { charName: '아츠시' }), /캐릭터 이름/);
    assert.match(why('/하나/', { userName: '하나' }), /유저 이름/);
    assert.match(why('/그림/x'), /옵션/);
    assert.strictEqual(f.checkLoreKey('/그림/gi').key, '/그림/i');
    assert.strictEqual(f.checkLoreKey('Al').key, '/\\bAl\\b/i');
    assert.strictEqual(f.checkLoreKey('도서관').key, '도서관');
    assert.ok(f.loreKeyFires('/\\bAl\\b/i', '어제 Al 만났어') && !f.loreKeyFires('/\\bAl\\b/i', 'I also know'));
});

test('키워드 시험: 켜지면 안 될 문장에서 켜지면 그 말만 피하게 고치고, 안 되면 뺌', async () => {
    const f = await get();
    const o = { fire: ['그림 그리러 갈래?', 'Did you see Sam?'], nofire: ['그림자가 길다', 'the same thing'] };
    assert.deepStrictEqual(f.testLoreKeys(['/그림(?!자)/', '/\\bSam\\b/i'], o), { keys: ['/그림(?!자)/', '/\\bSam\\b/i'], dropped: [] });
    const r = f.testLoreKeys(['그림', '그림자', '스케치북'], o);
    assert.deepStrictEqual(r.keys, ['/그림(?!자)/', '스케치북']);
    assert.match(r.dropped[0].why, /그림자가 길다/);
});

test('초안 읽기: 끝난 항목만, 상시는 3개까지, 고른 언어만, 키워드 없는 항목은 체크 해제', async () => {
    const f = await get();
    const raw = [...Array.from({ length: 5 }, (_, i) => entry({ name: `규칙${i}`, type: 'constant', ko: `결계석${i}` })),
        entry({ name: '키워드 없음', ko: '집' }), entry({ content: '' }), '<entry><name>잘린 항목</name><content>여기서'].join('\n');
    const list = f.parseLoreDraft(`<lore>${raw}`, ['ko']);
    assert.strictEqual(list.length, 6);
    assert.deepStrictEqual(list.map(e => e.constant), [true, true, true, false, false, false]);
    assert.ok(list[3].demoted && list[3].on);
    assert.ok(!list[5].on && list[5].dropped.length === 1);
    const two = f.parseLoreDraft(entry({ ko: '도서관', en: 'Library', src: 'ai', ask: '- 어디에 있나?' }), ['en']);
    assert.deepStrictEqual(two[0].keys, ['Library']);
    assert.deepStrictEqual([two[0].src, two[0].ask], ['ai', ['어디에 있나?']]);
    assert.strictEqual(f.parseLoreDraft(Array.from({ length: 20 }, () => entry({ ko: '도서관' })).join(''), ['ko']).length, f.LORE_MAX);
    assert.deepStrictEqual(f.parseLoreDraft('태그 없음', ['ko']), []);
});

test('확인할 것: 빠진 언어·겹친 키워드·안 켜지는 문장을 알림, 문제없으면 조용함', async () => {
    const f = await get();
    const ok = { keys: ['도서관', 'Library'], fire: ['도서관 가자'], nofire: [] };
    assert.deepStrictEqual(f.loreEntryNotes(ok, ['ko', 'en']), []);
    assert.match(f.loreEntryNotes(ok, ['ko', 'ja'])[0], /일본어 키워드가 없어요/);
    assert.match(f.loreEntryNotes(ok, ['ko', 'en'], {}, ['도서관 (학교)'])[0], /같은 키워드/);
    assert.match(f.loreEntryNotes({ keys: [], constant: false }, ['ko'])[0], /켜질 수 없어요/);
    assert.deepStrictEqual(f.loreEntryNotes({ keys: [], constant: true }, ['ko']), []);
    assert.match(f.loreEntryNotes({ ...ok, keys: ['<b>', 'Library'] }, ['en'], {}).join() || 'x', /^x$|&lt;/);
});

test('파일: 실리태번이 읽는 모양, 다른 항목을 줄줄이 켜지 않게 설정', async () => {
    const f = await get();
    const file = f.loreFile([{ name: '도서관', keys: ['도서관', '/책(?!상)/'], content: '도서관은…', constant: false }, { name: '규칙', keys: [], content: '마법은…', constant: true }]);
    assert.deepStrictEqual(Object.keys(file.entries), ['0', '1']);
    const e = JSON.parse(JSON.stringify(file)).entries[0];
    assert.deepStrictEqual([e.uid, e.key, e.comment, e.constant, e.preventRecursion, e.matchWholeWords, e.disable], [0, ['도서관', '/책(?!상)/'], '도서관', false, true, false, false]);
    assert.strictEqual(file.entries[1].constant, true);
    assert.deepStrictEqual(f.usableLore([{ on: true, name: 'a', content: 'b', keys: [] }, { on: true, name: 'a', content: 'b', keys: [], constant: true }, { on: false, name: 'a', content: 'b', keys: ['c'] }]).length, 1);
});

test('AI 지식 다시 확인 결과 읽기', async () => {
    const f = await get();
    const r = f.parseLoreVerify('<result><id>#2</id><verdict>wrong</verdict><note>학년이 달라요</note><fixed>고친 글</fixed></result><result><id>3</id><verdict>ok</verdict><note></note><fixed>무시</fixed></result><result><id>4</id><verdict>??</verdict></result>');
    assert.deepStrictEqual(r, { 2: { verdict: 'wrong', note: '학년이 달라요', fixed: '고친 글' }, 3: { verdict: 'ok', note: '', fixed: '' } });
});

test('되돌린 항목을 다시 적용하면 키워드·상시 설정이 그대로 돌아옴', async () => {
    globalThis.__btWorld = { entries: { 0: { uid: 0, key: ['다른 것'], comment: '원래 있던 것' } } };
    const f = await load(['addLoreEntry', 'removeLoreEntry'], 'const ctx = () => ({}); const loadWorld = async () => globalThis.__btWorld; const saveWorld = async (n, d) => { globalThis.__btWorld = d; };');
    const uid = await f.addLoreEntry('w', { comment: '도서관', keys: ['도서관', '/책(?!상)/'], content: '내용', extra: { constant: true, preventRecursion: true } });
    const gone = structuredClone(globalThis.__btWorld.entries[uid]);
    assert.ok(await f.removeLoreEntry('w', uid));
    assert.ok(!globalThis.__btWorld.entries[uid]);
    const again = await f.addLoreEntry('w', { restore: gone });
    const e = globalThis.__btWorld.entries[again];
    assert.deepStrictEqual([e.key, e.constant, e.preventRecursion, e.comment, e.content], [['도서관', '/책(?!상)/'], true, true, '도서관', '내용']);
    assert.strictEqual(globalThis.__btWorld.entries[0].comment, '원래 있던 것');
});

test('v4.33.0 활용: 사전형 하나로 네 언어의 바뀐 꼴에 켜지고, 비슷한 다른 말에는 안 켜짐', async () => {
    const f = await get();
    const on = (lang, word, yes, no) => {
        const keys = f.expandLoreKey(word, lang);
        for (const k of keys) assert.ok(!f.checkLoreKey(k).why, `${word} → ${k}: ${f.checkLoreKey(k).why}`);
        for (const s of yes) assert.ok(keys.some(k => f.loreKeyFires(k, s)), `${word}: "${s}"에서 안 켜짐 ${keys}`);
        for (const s of no) assert.ok(!keys.some(k => f.loreKeyFires(k, s)), `${word}: "${s}"에서 켜짐 ${keys}`);
    };
    on('ko', 'v:싸우다', ['또 싸웠어?', '싸우지 마', '싸울 거야', '또 싸움 났어'], ['싸게 샀어']);
    on('ko', 'v:무섭다', ['무서워', '무섭지 않아', '무서운 얘기', '무서움을 느껴'], ['무시하지 마']);
    on('ko', 'v:부르다', ['불러 줘', '부르지 마', '불렀잖아'], ['불을 꺼']);
    on('ko', 'v:울다', ['왜 울어', '우는 거야?', '울었잖아'], ['겨울이야', '우리 가자', '서울은 멀어', '우아하다']);
    on('ko', 'v:화가 나다', ['화가 났어', '화가나서 그래'], ['화가 선생님']);
    on('ko', 'v:짓다', ['집을 지었어', '이름을 짓자'], ['지금 가']);
    on('ko', 'v:고백하다', ['고백했어', '고백을 받았어'], []);
    on('ja', 'v:殴る', ['殴られた', '殴って', '殴るぞ'], []);
    on('ja', 'v:泣く', ['泣いてる', '泣かないで'], []);
    on('ja', 'v:怖い', ['怖くない', '怖かった'], []);
    on('ja', 'コンピューター', ['コンピュータが壊れた', 'コンピューターだ'], []);
    on('zh', 'v:吵架', ['又吵架了', '吵了一架', '别吵吵架架'], ['吵死了']);
    on('zh', 'v:洗澡', ['洗个澡', '洗了两次澡'], ['洗衣服']);
    on('en', "/\\b(don't cry|cr(y|ies|ied|ying))\\b/i", ['She cried', 'don’t cry'], ['crown']);
});

test('v4.33.0 정규식: 나쁜 낱말 하나 때문에 통째로 버리지 않고 그 낱말만 뺌', async () => {
    const f = await get();
    assert.deepStrictEqual(f.readLangKeys('<keys_ko>온실</keys_ko><keys_en>/\\b(friend|Robin)\\b/i</keys_en>', ['ko', 'en'], { charName: 'Robin' }).missing, ['en']); // no word left = the language is still missing
    const r = f.testLoreKeys(['/\\b(friend|greenhouse(s)?|Robin)\\b/i'], { charName: 'Robin' });
    assert.deepStrictEqual(r.keys, ['/\\b(greenhouse(s)?)\\b/i']);
    assert.deepStrictEqual(r.dropped.map(d => d.key).sort(), ['Robin', 'friend']);
});

test('v4.33.0 배치 추천: 종류로 정하고, 일부러 둔 위치·순서는 지킴', async () => {
    const f = await get();
    assert.deepStrictEqual([f.placeFor('world', true).position, f.placeFor('person', false).position, f.placeFor('speech', false).position, f.placeFor('speech', false).depth], [0, 1, 4, 4]);
    const now = { constant: false, position: 2, order: 55, depth: 4, whole: null };
    assert.deepStrictEqual(f.placeFor('person', false, now), now, '작가 노트 자리는 그대로');
    assert.strictEqual(f.placeFor('person', false, { ...now, position: 1, order: 250 }).order, 250);
    assert.deepStrictEqual(f.placeFor('', false, now), now, '종류를 모르면 그대로');
    assert.ok(f.wholeWordsHurt(['온실']) && f.wholeWordsHurt(['喧嘩']) && !f.wholeWordsHurt(['greenhouse', '/온실/']));
    const e = f.loreEntryOptions({ constant: false, place: f.placeFor('scene', false) });
    assert.deepStrictEqual([e.position, e.depth, e.order, e.role], [4, 4, 100, 0]);
    assert.strictEqual('position' in f.loreEntryOptions({ constant: true }), false, '예전 초안은 기본 위치');
});
