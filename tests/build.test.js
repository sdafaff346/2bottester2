// v4.14.0 봇 만들기: format choice, NSFW profile text already in the card, no-AI checks, fact sheet reuse.
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const NAMES = ['truncate', 'hashText', 'BUILD_TEMPLATES', 'BUILD_MUST', 'buildRefKind', 'myTemplates', 'pickedMust', 'buildNsfwOn',
    'buildNsfwProfiles', 'buildVoiceProfiles', 'hasNsfwPaste', 'buildNsfwRule', 'buildFactsKey', 'buildChecks', 'factSheetSystem', 'buildFactSheet'];
const STUBS = `const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);
const getSettings = () => globalThis.__btBuild.settings;
const NSFW_LEVELS = { soft: { rule: 'SOFT-RULE' }, medium: { rule: 'MEDIUM-RULE' }, explicit: { rule: 'EXPLICIT-RULE' } };
const withCustom = (t) => t; const NO_SHIP_RULE = '';
const pickTag = (t, tag) => { const m = String(t).match(new RegExp('<' + tag + '>([\\\\s\\\\S]*?)(?:</' + tag + '>|$)')); return m ? m[1].trim() : ''; };
const tagLines = (t, tag) => pickTag(t, tag).split('\\n').map(x => x.replace(/^[\\s\\-]+/, '').trim()).filter(Boolean);
const loadCharData = async () => JSON.parse(JSON.stringify(globalThis.__btBuild.cd));
const saveCharData = async (c, d) => { globalThis.__btBuild.cd = d; globalThis.__btBuild.saves++; };
const requestTagged = async () => { globalThis.__btBuild.calls++; return '<facts>\\n- [자료] 키 208cm\\n</facts>\\n<gaps>\\n- 생일\\n</gaps>'; };`;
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

test('사실표: 자료가 같으면 다시 쓰고(AI 안 부름), 자료가 바뀌면 새로 만듦', async () => {
    const f = await get();
    st({}, { refText: 'x' });
    const char = { name: '봇', avatar: 'a.png' };
    const first = await f.buildFactSheet(char, ['[자료] A']);
    assert.strictEqual(globalThis.__btBuild.calls, 1);
    assert.match(first.text, /208cm/);
    assert.deepStrictEqual(first.gaps, ['생일']);
    assert.strictEqual(globalThis.__btBuild.cd.refText, 'x', '다른 자료는 그대로 남음');
    const again = await f.buildFactSheet(char, ['[자료] A']);
    assert.strictEqual(globalThis.__btBuild.calls, 1);
    assert.strictEqual(again.reused, true);
    await f.buildFactSheet(char, ['[자료] B']);
    assert.strictEqual(globalThis.__btBuild.calls, 2);
});
