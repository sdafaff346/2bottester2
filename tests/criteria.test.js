// v4.25.0: core criteria need a real source, and every grading step reads the same material
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const NAMES = ['truncate', 'quoteKey', 'hashText', 'READ_PART', 'READ_PARTS_MAX', 'READ_REV', 'SCENES_KEEP', 'splitSource', 'readKey', 'unreadParts', 'sceneText', 'mergeReadings',
    'thinLines', 'spreadText', 'refLimit', 'gradingRef', 'sheetReads', 'creatorBasisText', 'CORE_MAX', 'CORE_MIN', 'coreCriteria', 'fixedBasis'];
const get = () => load(NAMES, "const arr = (x) => (Array.isArray(x) ? x : []); const getSettings = () => ({ refMaxChars: 15000 });");
const row = (text, quote) => ({ text, quote });

test('핵심 기준: 자료에 진짜 있는 문장만 근거로 치고, 10개까지만', async () => {
    const f = await get();
    const canon = Array.from({ length: 13 }, (_, i) => '그는 ' + i + '번 창문을 닫는다.').join('\n');
    const list = Array.from({ length: 13 }, (_, i) => row('기준 ' + i, '그는 ' + i + '번 창문을 닫는다.'));
    const r = f.coreCriteria([row('지어낸 기준', '자료에 없는 문장이다'), ...list, row('기준 1', '그는 1번 창문을 닫는다.')], { canon });
    assert.strictEqual(r.length, 10);
    assert.ok(r.every(x => x.basis === 'reference') && !r.some(x => x.text === '지어낸 기준'));
});

test('핵심 기준: 내가 적은 말이 근거면 creator, 근거가 모자랄 때만 근거 없는 기준을 5개까지 채움', async () => {
    const f = await get();
    const r = f.coreCriteria([row('가', '걱정해도 티를 안 낸다'), ...['나', '다', '라', '마', '바', '사'].map(x => row(x, ''))], { canon: '걱정해도 티를 안 낸다', creator: '걱정해도 티를 안 낸다.' });
    assert.deepStrictEqual(r.map(x => x.basis), ['creator', '', '', '', '']);
    assert.deepStrictEqual(f.coreCriteria(null), []);
    assert.deepStrictEqual([{ src: 'custom' }, { src: 'canon', basis: 'reference' }, { src: 'canon' }].map(f.fixedBasis), ['creator', 'reference', '']);
});

test('채점 자료: 짧으면 원문 그대로, 길면 끝까지 읽은 정리, 아직 안 읽었으면 처음·중간·끝', async () => {
    const f = await get();
    assert.strictEqual(f.gradingRef({ refText: '짧은 자료' }, '봇'), '짧은 자료');
    assert.strictEqual(f.sheetReads({ refText: '짧은 자료' }, '봇'), 0);
    const refText = Array.from({ length: 6000 }, (_, i) => '문장 번호 ' + i).join('\n');
    const parts = f.splitSource(refText);
    assert.ok(f.sheetReads({ refText }, '봇') === parts.length && parts.length > 1);
    const spread = f.gradingRef({ refText }, '봇');
    assert.ok(spread.startsWith('문장 번호 0') && spread.endsWith('문장 번호 5999') && /문장 번호 (?:29|30)\d\d\n/.test(spread), '처음·중간·끝');
    assert.ok(spread.length <= 15000, String(spread.length));
    const sourceRead = Object.fromEntries(parts.map((p, i) => [f.readKey('봇', p), { scenes: [{ situation: '일 ' + i, reaction: '반응', line: '' }], notes: Array.from({ length: 400 }, (_, n) => '부분 ' + i + ' 사실 ' + n + ' ' + '글'.repeat(30)) }]));
    const t = f.gradingRef({ refText, sourceRead }, '봇');
    assert.ok(t.length <= 15000, String(t.length));
    for (let i = 0; i < parts.length; i++) assert.ok(t.includes('부분 ' + i + ' ') && t.includes('일 ' + i), '모든 부분이 들어감');
    assert.strictEqual(f.sheetReads({ refText, sourceRead }, '봇'), 0);
});

test('내가 고른 답장과 메모도 근거가 되고, 안 고른 답장은 안 들어감', async () => {
    const f = await get();
    const t = f.creatorBasisText({ caehBase: '무뚝뚝함', buildPicks: { note: '딴소리를 한다', list: [{ options: ['하나', '둘'], pick: 1 }, { options: ['셋'], pick: -1 }] } });
    assert.strictEqual(t, '무뚝뚝함\n딴소리를 한다\n둘');
});
