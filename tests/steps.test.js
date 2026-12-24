// v4.28.0: 봇 만들기 화면 — 글처럼 보이는 부분
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const get = () => load(['speechHtml', 'sceneListHtml', 'pickedDirTitle'], `const arr = (v) => (Array.isArray(v) ? v : []); const escapeHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');`);

test('답장: 대사와 행동을 나눠 보여 주고, 태그는 글자로만', async () => {
    const f = await get();
    const h = f.speechHtml('*책을 덮는다* "늦었네." <b>x</b>');
    assert.ok(h.includes('<em>책을 덮는다</em>') && h.includes('<span class="bt-say">&quot;늦었네.&quot;</span>') && h.includes('&lt;b&gt;'));
});

test('장면: 상황과 행동을 나누고, 화살표가 없어도 그대로', async () => {
    const f = await get();
    const h = f.sceneListHtml('- 밥을 먹을 때 → 반을 준다\n그냥 걷는다\n\n<i>');
    assert.ok(h.includes('<li><small>밥을 먹을 때</small>반을 준다</li><li>그냥 걷는다</li><li>&lt;i&gt;</li>'));
});

test('고른 캐해 이름: 안 골랐거나 없으면 빈 글', async () => {
    const f = await get();
    const list = [{ title: '가' }, { title: '나' }];
    assert.deepStrictEqual([{ caehDir: { list, pick: 1 } }, { caehDir: { list, pick: -1 } }, {}].map(f.pickedDirTitle), ['나', '', '']);
});

test('점수 설명: 경고만, 설명만 따로 뽑아도 빠지는 줄이 없어요', async () => {
    const f = await load(['strictScoreNotes'], "const ico = () => ''; const escapeHtml = (s) => String(s); const isStrictMethod = () => true; const VOICE_CAP_ROOM = 10; const FUN_LOW = 40; const FUN_LOW_TOTAL = 60; const CRIT_VOICE_GROUP = '말투';");
    const entry = { result: { criteria: [], parts: { char: 44, fun: 17, play: 55, voice: 50 }, pass_check: 'failed' } };
    const n = (h) => (h.match(/<p /g) || []).length;
    const warn = f.strictScoreNotes(entry, true), plain = f.strictScoreNotes(entry, false);
    assert.ok(warn.includes('다시 평가해 보세요') && plain.includes('캐릭터 44점') && !plain.includes('bt-cmp-warn'));
    assert.strictEqual(n(warn) + n(plain), n(f.strictScoreNotes(entry)));
});
