// v4.17.0 로어북 만들기: keyword tests, reading the draft, file format, verification, undo → reapply.
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const NAMES = ['stripReasoning', 'truncate', 'pickTag', 'tagLines', 'escapeHtml', 'parseRegexKey', 'keyMatches', 'LORE_LANGS', 'readLangKeys', 'LORE_MAX', 'LORE_MAX_CONSTANT', 'LORE_KEYS_PER_LANG',
    'LORE_SCRIPT', 'LORE_COMMON', 'splitLoreKeys', 'checkLoreKey', 'loreKeyFires', 'loreScripts', 'testLoreKeys', 'parseLoreDraft', 'loreEntryNotes',
    'loreEntryOptions', 'loreFile', 'parseLoreVerify', 'usableLore'];
const STUBS = 'const charNameToMacro = (t) => t; const getCurrentCharacter = () => null; const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);';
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

test('키워드 시험: 켜지면 안 될 문장에서 켜지거나, 켜져야 할 문장에서 안 켜지면 뺌', async () => {
    const f = await get();
    const o = { fire: ['그림 그리러 갈래?', 'Did you see Sam?'], nofire: ['그림자가 길다', 'the same thing'] };
    assert.deepStrictEqual(f.testLoreKeys(['/그림(?!자)/', '/\\bSam\\b/i'], o), { keys: ['/그림(?!자)/', '/\\bSam\\b/i'], dropped: [] });
    const r = f.testLoreKeys(['그림', '/크로키/', '스케치북'], o);
    assert.deepStrictEqual(r.keys, ['스케치북']);
    assert.match(r.dropped[0].why, /그림자가 길다/);
    assert.match(r.dropped[1].why, /안 켜져요/);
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
