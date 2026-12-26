// Reading AI answers as JSON (parseJsonLoose, jsonCutOff).
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const NAMES = ['stripReasoning', 'jsonOpenDepth', 'parseJsonLoose', 'firstJsonEnd?', 'escapeStrayQuotes', 'jsonCutOff'];
const get = () => load(NAMES);
const parse = (f, s, opener) => { try { const v = f.parseJsonLoose(s, opener); return JSON.stringify(v) + (v.__truncated ? ' [잘림]' : ''); } catch { return 'ERR'; } };

test('보통 JSON, 코드 블록, 생각 태그, 앞말', async () => {
    const f = await get();
    assert.strictEqual(parse(f, '{"a":1}'), '{"a":1}');
    assert.strictEqual(parse(f, '```json\n{"a":1}\n```'), '{"a":1}');
    assert.strictEqual(parse(f, '<think>{x}</think>\n{"a":2}'), '{"a":2}');
    assert.strictEqual(parse(f, 'Sure! {"a":3}'), '{"a":3}');
});

test('문자열 안의 따옴표·줄바꿈·괄호', async () => {
    const f = await get();
    assert.strictEqual(f.parseJsonLoose('{"a":"그가 "선배"라고 했다","b":1}').a, '그가 "선배"라고 했다');
    assert.strictEqual(f.parseJsonLoose('{"a":"line1\nline2"}').a, 'line1\nline2');
    assert.strictEqual(parse(f, '{"a":"brace } in str"}'), '{"a":"brace } in str"}');
});

test('잘린 답은 읽되 [잘림] 표시', async () => {
    const f = await get();
    const v = f.parseJsonLoose('{"a":[1,2,');
    assert.strictEqual(v.__truncated, true);
    assert.deepStrictEqual([...v.a], [1, 2]);
});

test('v4.11.1: 결과 뒤에 괄호가 든 메모가 붙어도 읽음', async () => {
    const f = await get();
    assert.strictEqual(parse(f, '{"a":"x"} trailing {"b":2}'), '{"a":"x"}');
    assert.strictEqual(parse(f, '{"a":1}\n\n```\nnote: {oops}'), '{"a":1}');
    assert.strictEqual(parse(f, '["a","b"] 참고 [1', '['), '["a","b"]');
});

test('v4.11.2: 끝난 답 + 메모는 잘린 걸로 보지 않음, 진짜 잘린 답은 알아챔', async () => {
    const f = await get();
    assert.strictEqual(f.jsonCutOff('{"a":1}\n참고: {메모'), false);
    assert.strictEqual(f.jsonCutOff('{"a":"x"}'), false);
    assert.strictEqual(f.jsonCutOff('no json'), false);
    assert.strictEqual(f.jsonCutOff('{"a":[1,2'), true);
    assert.strictEqual(f.jsonCutOff('{"a":"그가 "선배"라고 {'), true);
});

test('v4.16.1: 전각 쉼표·콜론, 한 값 안의 따옴표 대사 여러 개도 읽음', async () => {
    const f = await load(['stripReasoning', 'firstJsonEnd', 'jsonOpenDepth', 'escapeStrayQuotes', 'parseJsonLoose']);
    const wrap = (ev, comma = ',', colon = ':') => `{"criteria": [{"id": "v1", "evidence"${colon} ${ev}${comma} "evidence_msg": 2}, {"id": "p1", "evidence": "x"}]}`;
    const read = (t) => f.parseJsonLoose(t).criteria;
    for (const t of [wrap('"え〜、眠い"', '，'), wrap('"え〜、眠い"', '、'), wrap('"え〜、眠い"', ',', '：')]) {
        assert.deepStrictEqual(read(t), [{ id: 'v1', evidence: 'え〜、眠い', evidence_msg: 2 }, { id: 'p1', evidence: 'x' }]);
    }
    for (const t of [wrap('""え〜", "俺、眠い""'), wrap('"え〜", "俺、眠い"')]) {
        const [a, b] = read(t);
        assert.ok(a.evidence.includes('え〜') && a.evidence.includes('俺、眠い'), a.evidence);
        assert.deepStrictEqual([a.evidence_msg, b.id], [2, 'p1']);
    }
    // full-width marks inside text stay as written; arrays of strings are still separate items
    assert.deepStrictEqual(f.parseJsonLoose('{"a"： "x：y，z", "l": ["他说"好"", "b"]}'), { a: 'x：y，z', l: ['他说"好"', 'b'] });
});
