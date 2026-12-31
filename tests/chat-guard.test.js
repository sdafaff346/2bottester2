// v4.40.2: a test never writes into another chat, and a failed save never reports success.
'use strict';
const assert = require('assert');
const { load } = require('./harness');

/** p.on = { 'idle'|'gen'|'delay'|'greet': fn } runs once at that moment; p.chats = every chat by id. */
async function rig(p, names, extra = '') {
    Object.assign(p, { sent: [], errors: [], ta: { value: '', dispatchEvent() {} }, char: { avatar: 'a', name: 'A' }, on: p.on || {} });
    globalThis.__chat = p;
    return load(['chatGuard?', ...(names.includes('sendAsUserAndWait') ? ['generateAndCheck?'] : []), ...names], `const p = globalThis.__chat; const LOG = ''; const console = { error() {}, warn() {} };
        const fire = (k) => { const f = p.on[k]; if (f) { delete p.on[k]; f(); } };
        const isOpenChar = (c) => c.avatar === p.char.avatar; const getCurrentCharacter = () => p.char;
        const document = { getElementById: () => p.ta }; const waitIdle = async () => fire('idle');
        const sleep = async (ms) => { if (ms === 7) fire('delay'); };
        const ctx = () => ({ chat: p.chats[p.id].chat, chatMetadata: p.chats[p.id].meta, getCurrentChatId: () => p.id,
            executeSlashCommandsWithOptions: async () => { p.id = 'new'; p.chats.new = { chat: [], meta: { integrity: 'n' } }; },
            generate: async (type) => { const c = p.chats[p.id].chat; p.sent.push([p.id, type, p.ta.value]); if (type === 'normal') { c.push({ is_user: true, mes: p.ta.value }); p.ta.value = ''; } c.push({ mes: '답' + c.length }); fire('gen'); } });
        const rerollable = async (f, o) => { await f(); if (p.reroll) { p.reroll = false; await o.onAbandon(); fire('reroll'); await f(); } }; const clickStop = () => {};
        ${extra || 'let stopRequested = false; p.stop = () => { stopRequested = true; };'}`);
}
const world = () => ({ id: 'A', chats: { A: { chat: [], meta: { integrity: 'a' } }, B: { chat: [{ is_user: true, mes: 'hello' }, { mes: '예전 답' }], meta: { integrity: 'b' } } } });

const RUN = `let running = false, stopRequested = false; const s = { delayMs: 7, turns: 2 }; const getSettings = () => s; const flushCardSaves = async () => p.flushed !== false;
    const loadCharData = async () => (p.cd = p.cd || {}); const saveCharData = async () => true; const updateRunState = () => {}; const cardHashNow = () => ''; const loreStateOf = async () => null;
    const usesBench = () => false; const applyTestPrompt = async () => async () => { p.restored = true; }; const plainNarration = x => x; const withTimer = (l, w) => w;
    const arr = x => x || []; const renderAbPanel = () => {}; const setStatus = () => {}; const setMinimized = () => {}; const isNarrow = () => false; const runEvaluation = async () => { p.graded = p.id; return null; };
    const toastr = { success() {}, info() {}, warning() {} }; const btError = (m) => p.errors.push(m);`;
const runIt = async (p) => (await rig(p, ['sendAsUserAndWait', 'lastBotReply', 'useGreeting', 'runTest'], RUN)).runTest(2, { script: ['hello', 'next'] });

test('v4.40.2: 테스트 중 같은 대사가 있는 다른 채팅을 열면 멈추고 아무것도 보내지 않음', async () => {
    for (const when of ['delay', 'gen']) {
        const p = { ...world(), on: {} };
        p.on[when] = () => { p.id = 'B'; };
        assert.strictEqual(await runIt(p), null, when);
        assert.deepStrictEqual(p.sent.map(x => x[0]), ['new'], when);
        assert.strictEqual(p.chats.B.chat.length, 2);
        assert.match(p.errors[0], /다른 채팅으로 바뀌어서/);
        assert.strictEqual(p.restored, true);
    }
});

test('v4.40.2: 채팅을 안 바꿨거나 이름만 바꿨으면 끝까지 테스트', async () => {
    for (const rename of [false, true]) {
        const p = { ...world(), on: {} };
        if (rename) p.on.delay = () => { p.chats.renamed = p.chats.new; p.id = 'renamed'; };
        const run = await runIt(p);
        assert.deepStrictEqual(p.errors, []);
        assert.deepStrictEqual(run.script, ['hello', 'next']);
        assert.strictEqual(run.chatId, rename ? 'renamed' : 'new');
    }
});

test('v4.40.2: 보내기 전 기다리는 동안이나 다시 요청할 때 채팅·캐릭터를 바꾸면 보내지 않고 쓰던 글도 그대로', async () => {
    for (const other of [p => { p.id = 'B'; }, p => { p.char = { avatar: 'b' }; }]) {
        const p = { ...world(), on: {} };
        const f = await rig(p, ['sendAsUserAndWait']);
        p.on.idle = () => { other(p); p.ta.value = '쓰던 글'; };
        const here = f.chatGuard ? f.chatGuard(p.char) : undefined;
        await assert.rejects(f.sendAsUserAndWait('test', here), /다른 채팅으로 바뀌어서/);
        assert.deepStrictEqual(p.sent, []);
        assert.strictEqual(p.ta.value, '쓰던 글');
    }
    const p = { ...world(), on: {}, reroll: true };
    const f = await rig(p, ['sendAsUserAndWait']);
    p.on.reroll = () => { p.id = 'B'; };
    await assert.rejects(f.sendAsUserAndWait('test', f.chatGuard ? f.chatGuard(p.char) : undefined), /다른 채팅으로 바뀌어서/);
    assert.deepStrictEqual(p.sent.map(x => x[0]), ['A'], '다른 채팅에서 재생성하지 않음');
});

test('v4.40.2: 원작 자료 저장에 실패하면 저장했다고 하지 않고, 쓴 글은 칸에 남음', async () => {
    for (const full of [true, false]) {
        const p = globalThis.__save = { full, said: [], status: '', box: { reftext: '쓴 글' }, stored: null };
        const f = await load(['emptyCharData', 'charKey', 'loadCharData', 'HAND_KEYS', 'handSaved', 'rememberFields', 'saveQueues', 'writeCharData', 'saveCharData', 'isOpenChar', 'saveSourceFromUI', 'putReference'], `const p = globalThis.__save;
            const STORE_PREFIX = 'x'; const LOG = ''; const console = { error() {}, warn() {} }; const sleep = async () => {}; const charNames = new Map(); const sourceFor = { avatar: 'a', name: 'A' };
            const getCurrentCharacter = () => sourceFor; const getSettings = () => ({}); const scheduleBackup = () => {}; const updateRefCount = () => {}; const renderActiveStrip = () => {}; const renderCriteriaCard = () => {};
            const setStatus = (t) => { p.status = t; }; const btError = () => p.said.push('실패'); const toastr = { success: () => p.said.push('저장'), warning() {} };
            const $id = (id) => ({ get value() { return p.box[id] || ''; }, set value(v) { p.box[id] = v; }, checked: false });
            const SillyTavern = { libs: { localforage: { getItem: async () => p.stored, setItem: async (k, v) => { if (p.full) throw new Error('quota'); p.stored = structuredClone(v); } } } };`);
        await f.saveSourceFromUI(true);
        assert.deepStrictEqual(p.said, [full ? '실패' : '저장']);
        assert.strictEqual(p.box.reftext, '쓴 글');
        assert.strictEqual(/저장하지 못했어요/.test(p.status), full);
        assert.strictEqual(await f.putReference({ avatar: 'a', name: 'A' }, ['새 자료'], true), !full);
        assert.strictEqual(p.box.reftext, '쓴 글\n\n새 자료');
    }
});

test('v4.40.2: 입력창에 쓰던 글은 테스트 메시지를 보낸 뒤에도 남음', async () => {
    const p = world(); const f = await rig(p, ['sendAsUserAndWait']);
    p.ta.value = '쓰던 글';
    await f.sendAsUserAndWait('test', f.chatGuard(p.char));
    assert.deepStrictEqual([p.sent[0][2], p.ta.value], ['test', '쓰던 글']);
    p.on.gen = () => { p.ta.value = '그사이 쓴 글'; };
    await f.sendAsUserAndWait('test', f.chatGuard(p.char));
    assert.strictEqual(p.ta.value, '그사이 쓴 글');
    p.on.idle = () => p.stop(); p.sent.length = 0;
    await assert.rejects(f.sendAsUserAndWait('test', f.chatGuard(p.char)), /중단됨/);
    assert.deepStrictEqual([p.sent, p.ta.value], [[], '그사이 쓴 글']);
});

test('v4.40.2: 카드 저장이 확인 안 되면 새 채팅도 열지 않고 테스트하지 않음', async () => {
    const p = { ...world(), flushed: false };
    assert.strictEqual(await runIt(p), null);
    assert.deepStrictEqual([p.id, p.sent], ['A', []]);
});
