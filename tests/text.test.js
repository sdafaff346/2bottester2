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
    const f = await ld(['resultToMarkdown'], 'const arr = v => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []); const CRIT_VERDICT = {}; const CONF_LABEL = {};');
    const out = f.resultToMarkdown({ result: { overall: 70, categories: '문장', strengths: '좋아요', card_suggestions: 'x', missing_info: '없음', issues: [null, { severity: 'high', category: '말투', problem: '어긋남' }] } });
    require('assert').ok(out.includes('70%') && out.includes('말투: 어긋남'));
});
