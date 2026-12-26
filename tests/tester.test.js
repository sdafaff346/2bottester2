// Auto test: the creator's extra instructions (추가 지시) reach the tester AI and are not lost.
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const STUBS = `const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);
const getSettings = () => globalThis.__btS; const withCustom = (t) => t; const NO_SHIP_RULE = '';
const USER_STYLES = { basic: ['기본', ''] }; const FOCUS = { daily: ['small talk'] };
const ctx = () => ({ name1: '{{user}}', name2: '봇' }); const getCurrentCharacter = () => null;
const truncate = (t) => String(t || ''); const gradingRef = (cd) => cd.refText || ''; const botKind = () => 'single'; const rosterOf = () => [];
const chatOpeningBlock = () => ''; const collectChatLog = () => ''; const stripReasoning = (t) => t; const closeDangling = (t) => t;
const parseJsonLoose = (t) => JSON.parse(t); let stopRequested = false; const looksTruncated = () => false; const LOG = '';
const callLLM = async ({ system, prompt }) => { globalThis.__btSent = { system, prompt }; return '["a","b"]'; };`;
const NAMES = ['pickFocus', 'cleanTesterOutput', 'testerNames', 'testerSystemPrompt', 'creatorInstrBlock', 'timePointBlock',
    'testerContextBlocks', 'parseJsonArrayLoose', 'generateTestBatch', 'generateTestMessage', 'benchInstrSame', 'plainNarration?'];

test('v4.11.4: 추가 지시가 테스트 메시지 지시 맨 끝(“지금 써라” 바로 앞)에 들어가고, 먼저 따르라는 규칙이 붙음', async () => {
    const f = await load(NAMES, STUBS);
    globalThis.__btS = { scenario: 'daily', language: '한국어', userStyle: 'basic', customInstruction: '라이벌 이야기를 꼭 꺼내줘' };
    for (const run of [() => f.generateTestBatch(2, {}), () => f.generateTestMessage(0, 2, {})]) {
        await run();
        const { system, prompt } = globalThis.__btSent;
        assert.match(system, /\[Creator's instructions\] come FIRST/);
        const parts = prompt.split('\n\n');
        assert.match(parts[parts.length - 2], /^\[Creator's instructions — follow these first\]\n라이벌 이야기를 꼭 꺼내줘$/);
        assert.strictEqual(prompt.split('라이벌 이야기를 꼭 꺼내줘').length, 2, '지시는 한 번만');
    }
});

test('추가 지시가 비어 있으면 아무것도 붙지 않음', async () => {
    const f = await load(NAMES, STUBS);
    globalThis.__btS = { scenario: 'daily', language: '한국어', userStyle: 'basic', customInstruction: '  ' };
    await f.generateTestBatch(2, {});
    assert.doesNotMatch(globalThis.__btSent.system + globalThis.__btSent.prompt, /Creator's instructions/);
});

test('v4.11.4: 추가 지시를 바꾸면 저장된 기준 대본을 다시 쓰지 않음', async () => {
    const f = await load(NAMES, STUBS);
    globalThis.__btS = { customInstruction: '라이벌 이야기를 꼭 꺼내줘' };
    assert.strictEqual(f.benchInstrSame({ instr: '라이벌 이야기를 꼭 꺼내줘' }), true);
    assert.strictEqual(f.benchInstrSame({}), false, '지시 없이 만든 예전 대본');
    assert.strictEqual(f.benchInstrSame({ instr: '연애 감정 위주로' }), false);
    globalThis.__btS = { customInstruction: '' };
    assert.strictEqual(f.benchInstrSame({}), true, '지시가 없던 예전 대본은 지시가 없을 때 그대로 씀');
});

test('v4.13.1: 테스트 메시지는 대사만 큰따옴표, 묘사는 별표 없이', async () => {
    const f = await load([...NAMES.filter(n => n !== 'plainNarration?'), 'plainNarration'], STUBS);
    assert.strictEqual(f.plainNarration('*문 앞에서 기다린다* "오늘 연습 있어?"'), '문 앞에서 기다린다 "오늘 연습 있어?"');
    assert.strictEqual(f.plainNarration('그는 **조용히** 웃었다 *.* “같이 가자.”'), '그는 조용히 웃었다. "같이 가자."');
    assert.strictEqual(f.cleanTesterOutput('{{user}}: *손을 흔든다* "안녕"', '{{user}}', '봇'), '손을 흔든다 "안녕"');
    globalThis.__btS = { scenario: 'daily', language: '한국어', userStyle: 'basic', customInstruction: '' };
    const sys = f.testerSystemPrompt('{{user}}', '봇', '한국어');
    assert.match(sys, /ONLY spoken words inside straight double quotes/);
    assert.doesNotMatch(sys, /may be written in \*asterisks\*/);
});
