// v4.14.0 / v4.15.0 봇 만들기: format choice, NSFW profile text already in the card, no-AI checks, fact sheet sources, lore, review.
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const NAMES = ['stripReasoning', 'parseJsonLoose', 'parseJsonArrayLoose', 'truncate', 'hashText', 'BUILD_TEMPLATES', 'BUILD_MUST', 'buildRefKind', 'myTemplates', 'pickedMust', 'buildNsfwOn',
    'buildNsfwProfiles', 'buildVoiceProfiles', 'hasNsfwPaste', 'buildNsfwRule', 'buildFactsKey', 'buildChecks', 'factSheetSystem',
    'FACT_SRC', 'FACT_SECTIONS', 'parseFactRows', 'factsForWriter', 'BUILD_DEPTH_RULE', 'BUILD_KNOWN_RULE', 'parseBuildLore', 'loreKeyConflicts', 'BUILD_REVIEW_KINDS', 'buildReviewSystem'];
const STUBS = `const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);
const getSettings = () => globalThis.__btBuild.settings;
const NSFW_LEVELS = { soft: { rule: 'SOFT-RULE' }, medium: { rule: 'MEDIUM-RULE' }, explicit: { rule: 'EXPLICIT-RULE' } };
const withCustom = (t) => t; const NO_SHIP_RULE = '';
const pickTag = (t, tag) => { const m = String(t).match(new RegExp('<' + tag + '>([\\\\s\\\\S]*?)(?:</' + tag + '>|$)')); return m ? m[1].trim() : ''; };
const tagLines = (t, tag) => pickTag(t, tag).split('\\n').map(x => x.replace(/^[\\s\\-]+/, '').trim()).filter(Boolean);
const loadCharData = async () => JSON.parse(JSON.stringify(globalThis.__btBuild.cd));
const saveCharData = async (c, d) => { globalThis.__btBuild.cd = d; globalThis.__btBuild.saves++; };
`;
const st = (settings = {}, cd = {}) => { globalThis.__btBuild = { settings, cd, calls: 0, saves: 0 }; };
const get = () => load(NAMES, STUBS);

test('틀 값: 예전 빈 값은 기본 프로필형, 없는 기본 틀도 프로필형, 내 틀과 봇은 그대로', async () => {
    const f = await get();
    assert.deepStrictEqual(f.buildRefKind(''), { kind: 'tpl', id: 'profile' });
    assert.deepStrictEqual(f.buildRefKind('tpl:rule'), { kind: 'tpl', id: 'rule' });
    assert.deepStrictEqual(f.buildRefKind('tpl:없음'), { kind: 'tpl', id: 'profile' });
    assert.deepStrictEqual(f.buildRefKind('my:abc'), { kind: 'my', id: 'abc' });
    assert.deepStrictEqual(f.buildRefKind('bot.png'), { kind: 'bot', id: 'bot.png' });
    for (const t of Object.values(f.BUILD_TEMPLATES)) assert.ok(t.label && t.hint && t.skeleton.length >= 3);
});

test('NSFW 구역은 설정에서 NSFW를 켰을 때만 (꺼져 있으면 체크해 둔 값이 남아 있어도 안 넣음)', async () => {
    const f = await get();
    st({ nsfwOn: false, buildNsfw: true });
    assert.strictEqual(f.buildNsfwOn(), false);
    st({ nsfwOn: true, buildNsfw: true });
    assert.strictEqual(f.buildNsfwOn(), true);
    st({ nsfwOn: true, nsfwLevel: 'explicit' });
    assert.match(f.buildNsfwRule(), /EXPLICIT-RULE/);
    assert.match(f.buildNsfwRule(), /exactly ONE section/);
    assert.match(f.buildNsfwRule(), /never two/);
    st({ nsfwOn: true, nsfwLevel: '이상한값' });
    assert.match(f.buildNsfwRule(), /MEDIUM-RULE/);
});

test('꼭 넣을 구역: 저장 안 했으면 전부, 저장했으면 그것만 (없는 값은 버림)', async () => {
    const f = await get();
    st({});
    assert.deepStrictEqual(f.pickedMust(), ['guard', 'address', 'triggers']);
    st({ buildMust: ['address', '없는구역'] });
    assert.deepStrictEqual(f.pickedMust(), ['address']);
    st({ buildMust: [] });
    assert.deepStrictEqual(f.pickedMust(), []);
});

test('다인봇: 캐릭터마다 만든 NSFW·말투 프로필을 모두 찾음', async () => {
    const f = await get();
    const cd = { nsfwProfile: { result: { card_paste: 'main' } }, voiceProfile: { a: 1 },
        memberVoice: { 'A': { nsfwProfile: { result: { card_paste: 'a' } }, voiceProfile: { b: 1 } }, 'B': { nsfwProfile: null } } };
    assert.deepStrictEqual(f.buildNsfwProfiles(cd).map(x => x.who), ['', 'A']);
    assert.deepStrictEqual(f.buildVoiceProfiles(cd).map(x => x.who), ['', 'A']);
    assert.deepStrictEqual(f.buildNsfwProfiles({}), []);
});

test('지금 Description에 NSFW 프로필 문장이 들어 있는지 (그대로 붙인 것·섞어 넣은 것)', async () => {
    const f = await get();
    const paste = '그는 다정하지만 주도권은 놓지 않는다. 상대의 숨소리 하나까지 읽어 낸다. 끝난 뒤에는 늘 물을 가져다준다.';
    const cd = { memberVoice: { A: { nsfwProfile: { result: { card_paste: paste } } } } };
    assert.strictEqual(f.hasNsfwPaste(`성격: 무뚝뚝하다.\n\n${paste}`, cd), true);
    const merged = '성격: 무뚝뚝하다. 상대의 숨소리 하나까지 읽어 낸다. 다른 말. 끝난 뒤에는 늘 물을 가져다준다.';
    assert.strictEqual(f.hasNsfwPaste(merged, cd), true);
    assert.strictEqual(f.hasNsfwPaste('성격: 무뚝뚝하다. 과자를 좋아한다.', cd), false);
    assert.strictEqual(f.hasNsfwPaste(paste, {}), false);
    assert.strictEqual(f.hasNsfwPaste('', cd), false);
});

test('자동 점검: 빠진 구역·{{user}} 결정·페르소나 이름·NSFW 문장 사라짐을 잡음', async () => {
    const f = await get();
    const good = '### ADDRESS\n- 호칭: 아카칭\n"에~?" "귀찮아~" "짓눌러버릴 거야."\n### AI GUIDELINES\n- 아픈 사람처럼 쓰지 말고 대신 귀찮아하는 성격으로 써라.\n### TRIGGERS\n- Tier 2: 과자를 뺏기면';
    const ok = f.buildChecks(good, { must: ['guard', 'address', 'triggers'], userName: '하나', targetTok: 1000, tok: 900 });
    assert.ok(ok.every(c => c.ok), JSON.stringify(ok.filter(c => !c.ok)));
    const bad = f.buildChecks('그는 키가 크다. {{user}}는 그를 좋아한다고 느낀다. 하나에게 말을 건다.', { must: ['guard', 'address', 'triggers'], userName: '하나', lostNsfw: true });
    const no = bad.filter(c => !c.ok).map(c => c.label);
    for (const want of ['호칭표', '캐붕 방지 가이드', '트리거·모드 단계', '{{user}} 결정 없음', '페르소나 이름 없음', 'NSFW 프로필 문장']) assert.ok(no.includes(want), want);
    assert.ok(no.some(x => x.startsWith('예시 대사')));
    assert.ok(f.buildChecks('{{char}}는 {{user}}가 원하는 것을 먼저 알아챈다.', {}).every(c => c.ok), '평범한 문장은 안 잡음');
    // {{user}} itself is never reported as a persona name
    assert.ok(f.buildChecks('{{user}}', { userName: '{{user}}' }).every(c => c.ok));
});

test('사실표: 출처 태그·AI가 앎 읽기, 팬덤은 기본으로 빠짐, 태그 없는 줄은 추측', async () => {
    const f = await get();
    const rows = f.parseFactRows('## 정체\n- [원작][앎] 요센 고교 센터\n- [공식] 키 208cm\n## 성격\n- [팬덤] 과자 없으면 아무것도 못 함\n- 사실 승부욕이 강함\n* [추측] 단 것을 좋아하는 이유는 어린 시절\n\n- [이상] 모르는 태그');
    assert.strictEqual(rows.length, 6);
    assert.deepStrictEqual(rows.map(r => r.src), ['canon', 'official', 'fan', 'guess', 'guess', 'guess']);
    assert.deepStrictEqual(rows.map(r => r.on), [true, true, false, true, true, true]);
    assert.strictEqual(rows[0].known, true);
    assert.strictEqual(rows[1].known, false);
    assert.strictEqual(rows[0].text, '요센 고교 센터');
    assert.strictEqual(rows[2].sec, '성격');
    assert.strictEqual(rows[5].text, '[이상] 모르는 태그', '모르는 태그는 글로 남김');
    assert.match(f.factSheetSystem('봇'), /\[팬덤\]/);
    assert.match(f.factSheetSystem('봇'), /\[앎\]/);
    assert.match(f.factSheetSystem('봇'), /OPPOSITE/);
});

test('쓰기 재료: 체크한 줄만, 팬덤은 팬덤 해석이라고, 앎은 KNOWN 표시, 내 설정은 원작보다 우선', async () => {
    const f = await get();
    const rows = [
        { id: 1, sec: '정체', src: 'canon', known: true, text: '센터', on: true },
        { id: 2, sec: '정체', src: 'fan', known: false, text: '밈', on: false },
        { id: 3, sec: '성격', src: 'fan', known: false, text: '골라 넣은 팬덤', on: true },
        { id: 4, sec: '성격', src: 'mine', known: false, text: '현대 AU', on: true },
        { id: 5, sec: '성격', src: 'guess', known: false, text: '   ', on: true },
    ];
    const t = f.factsForWriter(rows);
    assert.ok(!t.includes('밈'), '체크 안 한 줄은 빠짐');
    assert.match(t, /## 정체\n- 센터 \[KNOWN\]/);
    assert.match(t, /FAN INTERPRETATION[^\n]*골라 넣은 팬덤/);
    assert.match(t, /creator's own setting[^\n]*현대 AU/);
    assert.strictEqual((t.match(/## /g) || []).length, 2, '빈 줄은 빠지고 구역 제목은 한 번씩');
    assert.match(f.BUILD_KNOWN_RULE, /ONE short line/);
    assert.match(f.BUILD_DEPTH_RULE, /contradict/);
});

test('로어북 항목: JSON 읽기(쉼표 키도), 빈 것 버림, 8개까지, 기존 키워드 겹침 찾기', async () => {
    const f = await get();
    const raw = '<lore>[{"name":"요센 고교","keys":["요센","陽泉"],"content":"농구 명문"},{"comment":"","keys":"히무로, 타츠야","content":"형 같은 친구"},{"name":"빈 것","keys":[],"content":"x"},{"name":"내용 없음","keys":["a"],"content":""}]</lore>';
    const lore = f.parseBuildLore(raw);
    assert.strictEqual(lore.length, 2);
    assert.deepStrictEqual(lore[1].keys, ['히무로', '타츠야']);
    assert.strictEqual(lore[1].name, '히무로', '이름이 없으면 첫 키워드');
    assert.deepStrictEqual(f.parseBuildLore('<lore>깨진 글</lore>'), []);
    assert.deepStrictEqual(f.parseBuildLore('태그 없음'), []);
    const many = `<lore>${JSON.stringify(Array.from({ length: 12 }, (_, i) => ({ name: `n${i}`, keys: [`k${i}`], content: 'c' })))}</lore>`;
    assert.strictEqual(f.parseBuildLore(many).length, 8);
    const conf = f.loreKeyConflicts(lore, { 0: { uid: 0, comment: '학교', key: ['요센'] }, 1: { uid: 1, key: ['다른 것'] } });
    assert.deepStrictEqual(conf, [['요센 (학교)'], []]);
    assert.deepStrictEqual(f.loreKeyConflicts(lore, undefined), [[], []]);
});

test('검수 프롬프트: 데이터 오염 종류를 모두 찾고 고친 판을 따로 냄', async () => {
    const f = await get();
    const sys = f.buildReviewSystem();
    for (const k of f.BUILD_REVIEW_KINDS) assert.ok(sys.includes(`[${k}]`), k);
    assert.match(sys, /<issues>/);
    assert.match(sys, /<fixed>/);
});
