// v4.13.0 언어별 테스트: picked languages, reply-language prompt, grader hint, translation checks.
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const NAMES = ['truncate', 'TEST_LANGS', 'pickedTestLangs', 'langReplyPrompt', 'langEvalBlock', 'chatLangOf', 'scriptIsLang', 'translatedLines'];
const STUBS = `const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);
const getSettings = () => globalThis.__btLangSettings || {};`;
const get = () => load(NAMES, STUBS);

test('v4.13.0: 고른 언어는 정해진 순서로, 모르는 값은 버림', async () => {
    const f = await get();
    assert.deepStrictEqual(f.pickedTestLangs({ testLangs: ['zh', 'xx', 'ko', 'en_gb'] }), ['ko', 'en_gb', 'zh']);
    assert.deepStrictEqual(f.pickedTestLangs({}), []);
});

test('v4.13.0: 봇 답장 언어 지시와 채점 힌트', async () => {
    const f = await get();
    assert.ok(f.langReplyPrompt('ja').includes('Japanese'));
    assert.ok(f.langReplyPrompt('en_gb').includes('British'));
    assert.ok(f.langReplyPrompt('zh').includes('Simplified Chinese'));
    assert.strictEqual(f.langReplyPrompt('xx'), '');
    const cd = { voiceProfile: { profile: { speech: { ja: { first_person: '俺' } } } } };
    const ja = f.langEvalBlock('ja', cd);
    assert.ok(ja.includes('俺'), '일본어는 말투 프로필의 일본어판을 붙임');
    const zh = f.langEvalBlock('zh', cd);
    assert.ok(/no language-version voice sheet/.test(zh), '중국어는 프로필 없이 성격·자연스러움으로 봄');
    assert.ok(!zh.includes('俺'));
});

test('v4.13.0: 대본이 이미 그 언어면 번역하지 않음, 영어 두 종류·중국어는 늘 새로', async () => {
    const f = await get();
    const ko = ['*문을 연다* "안녕, 오늘 연습 있어?"', '"같이 가자."'];
    assert.strictEqual(f.scriptIsLang(ko, 'ko'), true);
    assert.strictEqual(f.scriptIsLang(ko, 'ja'), false);
    assert.strictEqual(f.scriptIsLang(['"Hi there."'], 'en_us'), false);
    assert.strictEqual(f.scriptIsLang(['"你好"'], 'zh'), false);
});

test('v4.13.0: 번역 결과 줄 수가 다르거나 빈 줄이면 버림', async () => {
    const f = await get();
    assert.deepStrictEqual(f.translatedLines({ lines: [' a ', 'b'] }, 2), ['a', 'b']);
    assert.strictEqual(f.translatedLines({ lines: ['a'] }, 2), null);
    assert.strictEqual(f.translatedLines({ lines: ['a', ''] }, 2), null);
    assert.strictEqual(f.translatedLines(null, 1), null);
});
