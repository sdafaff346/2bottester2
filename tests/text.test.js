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
