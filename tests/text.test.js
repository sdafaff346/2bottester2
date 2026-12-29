// Small text helpers for test messages.
'use strict';
const assert = require('assert');
const { load } = require('./harness');

test('v4.11.1: 잘린 테스트 메시지는 나중에 연 것부터 닫음', async () => {
    const f = await load(['closeDangling']);
    assert.strictEqual(f.closeDangling('"안녕 *웃는다'), '"안녕 *웃는다*"');
    assert.strictEqual(f.closeDangling('*웃으며 "안녕'), '*웃으며 "안녕"*');
    assert.strictEqual(f.closeDangling('(괄호 「대사'), '(괄호 「대사」)');
    assert.strictEqual(f.closeDangling('"완성" *끝*'), '"완성" *끝*');
    assert.strictEqual(f.closeDangling(''), '');
});

test('잘린 메시지 알아보기', async () => {
    const f = await load(['looksTruncated']);
    assert.strictEqual(f.looksTruncated('"좋아" 그녀가 말했다.'), false);
    assert.strictEqual(f.looksTruncated('"좋아 *웃'), true);
    assert.strictEqual(f.looksTruncated(''), true);
});

test('v4.35.1: AI가 목록 대신 문장을 줘도 결과 복사가 됨', async () => {
    const { load: ld } = require('./harness');
    const f = await ld(['scoreText', 'resultToMarkdown'], 'const arr = v => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []); const CRIT_VERDICT = {}; const CONF_LABEL = {};');
    const out = f.resultToMarkdown({ result: { overall: 70, categories: '문장', strengths: '좋아요', card_suggestions: 'x', missing_info: '없음', issues: [null, { severity: 'high', category: '말투', problem: '어긋남' }] } });
    require('assert').ok(out.includes('70점') && out.includes('말투: 어긋남'));
});

test('v4.35.2: 닫는 생각 표시만 온 답에서 초안을 빼고 읽음', async () => {
    const f = await load(['stripReasoning', 'pickTag']);
    assert.strictEqual(f.pickTag(f.stripReasoning('plan <core>draft</core></think>\n<core>real</core>'), 'core'), 'real');
    assert.strictEqual(f.stripReasoning('<think>a</think>answer'), 'answer');
    assert.strictEqual(f.stripReasoning('plain'), 'plain');
});

test('v4.35.2: 나무위키 글자색·줄바꿈 표시를 풀고, 비슷한 낱말은 지우지 않음', async () => {
    const f = await load(['cleanNamuMarkup']);
    assert.strictEqual(f.cleanNamuMarkup('{{{#ff0000 붉은 글}}}과 {{{#red,#blue 색 글}}}'), '붉은 글과 색 글');
    assert.strictEqual(f.cleanNamuMarkup('첫 줄[br]둘째 줄[목차][각주]'), '첫 줄\n둘째 줄');
    assert.strictEqual(f.cleanNamuMarkup('[include(틀:문서)][browser game]'), '[browser game]');
});

test('v4.35.2: 깨진 글자 번호가 있어도 페이지를 읽음', async () => {
    const f = await load(['entityChar', 'decodeTitle']);
    assert.deepStrictEqual([f.entityChar(39), f.entityChar(99999999), f.entityChar(0)], ["'", '', '']);
    assert.strictEqual(f.decodeTitle('100%_club'), '100%_club');
});

test('v4.35.2: 중국어·일본어 카드의 언어를 한자까지 보고 알아봄', async () => {
    const f = await load(['cardMainLanguage'], 'let card = ""; const setCard = (t) => { card = t; }; globalThis.__setCard = setCard; const getCurrentCharacter = () => ({}); const cardFieldsNow = () => ({ description: card, personality: "", scenario: "", mes_example: "" });');
    const lang = (t) => { globalThis.__setCard(t); return f.cardMainLanguage(); };
    assert.strictEqual(lang('Personality: 性格冷静，不喜欢吵闹的地方，说话很短，总是在图书馆看书，讨厌下雨天。Name: Speech:'), 'Chinese');
    assert.strictEqual(lang('静かな性格で、騒がしい場所が苦手。図書館で本を読むのが好きだ。'), 'Japanese');
    assert.strictEqual(lang('조용한 성격이고 시끄러운 곳을 싫어한다. 도서관에서 책을 읽는다. (圖書館)'), 'Korean');
    assert.strictEqual(lang('He is quiet and dislikes loud places. He reads in the library every single day after school, and he never talks about his family.'), 'English');
});

test('v4.35.2: AI가 키워드를 한 줄로 줘도 목록으로 읽음', async () => {
    const f = await load(['splitLoreKeys', 'aiKeyList']);
    assert.deepStrictEqual(f.aiKeyList('체육관, gym'), ['체육관', 'gym']);
    assert.deepStrictEqual(f.aiKeyList([' 체육관 ', null, {}, 3, '']), ['체육관', '3']);
    assert.deepStrictEqual(f.aiKeyList({ a: 1 }), []);
});
