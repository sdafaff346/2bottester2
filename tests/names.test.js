// The user's persona name in fix text becomes {{user}} (userNameToMacro, personaToMacroDeep).
// Names here are made-up test words, not anyone's persona.
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const STUBS = `const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);
const ctx = () => globalThis.__btCtx; const getCurrentCharacter = () => null; const charNames = new Map();`;
const get = () => load(['personaNames', 'NAME_PARTICLE', 'userNameToMacro', 'NAME_WORDS?', 'NAME_LEAD?', 'NAME_LINE?', 'NICK_LINE?', 'charNameToMacro?', 'cardMacros?', 'CARD_TEXT_KEYS', 'personaToMacroDeep'], STUBS);
const as = (name) => { globalThis.__btCtx = { name1: name, name2: '봇', chat: [{ is_user: true, name }] }; };
const swap = (f, name, text) => { as(name); return f.userNameToMacro(text, { name: '봇' }).text; };

test('조사·호칭·서술어가 붙은 이름은 바꿈', async () => {
    const f = await get();
    for (const [t, want] of [
        ['하나야, 하나는 어디 가?', '{{user}}야, {{user}}는 어디 가?'],
        ['하나에게도 말해라.', '{{user}}에게도 말해라.'],
        ['하나에게서 편지를 받는다.', '{{user}}에게서 편지를 받는다.'],
        ['하나처럼 웃는다. 하나까지 데려간다.', '{{user}}처럼 웃는다. {{user}}까지 데려간다.'],
        ['하나라고 부른다.', '{{user}}라고 부른다.'],
        ['하나였다. 하나예요. 하나다.', '{{user}}였다. {{user}}예요. {{user}}다.'],
        ['"하나!" 하고 부른다.', '"{{user}}!" 하고 부른다.'],
    ]) assert.strictEqual(swap(f, '하나', t), want);
});

test('v4.11.2: 다른 낱말 속의 같은 글자는 그대로', async () => {
    const f = await get();
    assert.strictEqual(swap(f, '하나', '하나둘셋 센다.'), '하나둘셋 센다.');
    assert.strictEqual(swap(f, '소라', '소라게를 줍는다. 소라가 웃는다.'), '소라게를 줍는다. {{user}}가 웃는다.');
});

test('영어·일본어·중국어 이름', async () => {
    const f = await get();
    assert.strictEqual(swap(f, 'Hana Kim', 'Hana Kim waved. Hana smiled. Hanako came.'), '{{user}} waved. {{user}} smiled. Hanako came.');
    assert.strictEqual(swap(f, 'さくら', 'さくらちゃんに優しくする。'), '{{user}}ちゃんに優しくする。');
    assert.strictEqual(swap(f, '美奈', '美奈と話す。'), '{{user}}と話す。');
});

test('v4.11.1: 말투 수정 줄과 카드 진단 After도 {{user}}, 채팅 인용은 그대로', async () => {
    const f = await get();
    as('하나');
    const d = f.personaToMacroDeep({
        rewrite_examples: [{ before: '하나에게 말한다', after: '하나에게 반말로 말해라' }],
        speech: [{ flagged: [{ line: '하나야', rewrite: '하나야, 가자' }] }],
    });
    assert.strictEqual(d.rewrite_examples[0].after, '{{user}}에게 반말로 말해라');
    assert.strictEqual(d.rewrite_examples[0].before, '하나에게 말한다');
    assert.strictEqual(d.speech[0].flagged[0].rewrite, '{{user}}야, 가자');
    assert.strictEqual(d.speech[0].flagged[0].line, '하나야');
});
