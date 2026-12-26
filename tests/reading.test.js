// v4.24.0: reading long material to the end, and picking replies
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const READ = ['truncate', 'pickTag', 'tagLines', 'quoteKey', 'hashText', 'READ_PART', 'READ_PARTS_MAX', 'READ_REV', 'SCENES_KEEP', 'SCENES_PICK', 'SCENE_SEC', 'splitSource', 'readKey', 'unreadParts', 'parseSourceRead', 'sceneText', 'mergeReadings', 'pickedScenes', 'sceneRows'];
const BASE = 'const arr = (x) => (Array.isArray(x) ? x : []);';

test('긴 자료: 한 글자도 안 버리고 나누고, 아주 길어도 부르는 횟수가 정해져 있음', async () => {
    const f = await load(READ, BASE);
    for (const text of ['짧은 글', '가나다라\n'.repeat(20000), '줄바꿈없음'.repeat(20000), '긴 글\n'.repeat(200000)]) {
        const parts = f.splitSource(text);
        assert.strictEqual(parts.join(''), text.trim());
        assert.ok(parts.length <= f.READ_PARTS_MAX, String(parts.length));
    }
    assert.strictEqual(f.splitSource('가'.repeat(100000)).length, 3);
    assert.deepStrictEqual([f.splitSource(''), f.splitSource(null)], [[], []]);
});

test('원작 장면: 자료에 없는 대사는 버리고 행동은 남김', async () => {
    const f = await load(READ, BASE);
    const part = '비가 온다.\n"우산은 네가 써. 난 안 젖어."';
    const r = f.parseSourceRead('<scene>\nsituation: 비가 온다\nreaction: 우산을 떠넘긴다\nline: "우산은 네가 써. 난 안 젖어."\n</scene>\n<scene>\nsituation: 밤이다\nreaction: 딴소리를 한다\nline: 지어낸 대사\n</scene>\n<scene>\nsituation: 아무 일\nreaction:\nline:\n</scene>\n<notes>\n- [원작] 반말을 쓴다\n</notes>', part);
    assert.deepStrictEqual(r.scenes.map(s => s.line), ['우산은 네가 써. 난 안 젖어.', '']);
    assert.strictEqual(f.sceneText(r.scenes[0]), '비가 온다 → 우산을 떠넘긴다 → "우산은 네가 써. 난 안 젖어."');
    assert.deepStrictEqual(r.notes, ['[원작] 반말을 쓴다']);
});

test('원작 장면: 겹치는 장면은 한 번만, 고른 장면만 켜짐, 답이 없으면 고르게', async () => {
    const f = await load(READ, BASE);
    const s = (i) => ({ situation: '일 ' + i, reaction: '반응', line: '대사 번호 ' + i });
    const m = f.mergeReadings([{ scenes: [s(1), s(2)], notes: ['가'] }, { scenes: [s(2), s(3)], notes: ['가', '나'] }]);
    assert.strictEqual(m.scenes.length, 3);
    assert.deepStrictEqual(m.notes, ['가', '나']);
    assert.deepStrictEqual(f.sceneRows(m.scenes, f.pickedScenes('<pick>1, 3, 99</pick>', 3), 10).map(r => [r.id, r.on, r.sec]), [[10, true, '원작 장면'], [11, false, '원작 장면'], [12, true, '원작 장면']]);
    const spread = [...f.pickedScenes('', 40)];
    assert.ok(spread.length === f.SCENES_PICK && spread.at(-1) > 30);
    assert.strictEqual(f.pickedScenes('', 40, false).size, 0, '시점을 정했으면 멋대로 안 켬');
});

test('읽기: 읽은 부분은 저장하고, 멈췄다 다시 하면 남은 부분만 읽음', async () => {
    const stub = BASE + `
        let store = { }; let calls = 0; let failAt = 3; let stopRequested = false; const countdownActive = 0; const setStatus = () => {}; const endProgress = () => {};
        const loadCharData = async () => structuredClone(store);
        const saveCharData = async (c, d) => { store = structuredClone(d); };
        const sourceReadSystem = () => '';
        const requestTagged = async () => { calls++; if (calls === failAt) throw new Error('끊김'); return '<notes>\\n- [원작] 사실 ' + calls + '\\n</notes>'; };
        const info = () => ({ calls, store });`;
    const f = await load([...READ, 'togetherOn', 'together', 'readSource'], stub);
    const ref = Array.from({ length: 9000 }, (_, i) => '문장 번호 ' + i).join('\n');
    const n = f.splitSource(ref).length;
    assert.ok(n >= 3);
    const seen = [];
    await assert.rejects(f.readSource({ name: '봇' }, ref, (i) => seen.push(i)), /끊김/);
    const got = await f.readSource({ name: '봇' }, ref, (i) => seen.push(i));
    assert.strictEqual(got.length, n);
    assert.deepStrictEqual(seen.slice(0, 4), [0, 1, 2, 2], '실패한 부분부터 이어서');
    const before = seen.length;
    await f.readSource({ name: '봇' }, ref, (i) => seen.push(i));
    assert.strictEqual(seen.length, before, '그대로면 AI를 안 부름');
});

test('답장 고르기: 고른 답장과 안 고른 답장을 구분해서 넘기고, 아무것도 안 고르면 비어 있음', async () => {
    const f = await load(['truncate', 'pickTag', 'PICK_OPTIONS', 'parseReplyPicks', 'pickedRepliesBlock'], BASE);
    const list = f.parseReplyPicks('<moment>\n<a>하나</a>\n<b>둘</b>\n<c>셋</c>\n</moment>\n<moment><a>넷</a><b>다섯</b><c>여섯</c></moment>', ['안녕', '뭐 해']);
    assert.deepStrictEqual(list.map(x => [x.line, x.options.length, x.pick]), [['안녕', 3, -1], ['뭐 해', 3, -1]]);
    assert.strictEqual(f.pickedRepliesBlock({ buildPicks: { list } }), '');
    assert.strictEqual(f.pickedRepliesBlock({}), '');
    list[1].pick = 2;
    const t = f.pickedRepliesBlock({ buildPicks: { list, note: '티를 안 냄' } });
    assert.match(t, /RIGHT: 여섯/); assert.match(t, /not chosen: 넷/); assert.match(t, /티를 안 냄/);
    assert.ok(!t.includes('하나'), '안 고른 순간은 안 보냄');
});
