// v4.31.2: 써 둔 글이 사라지지 않음
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const KEEP = ['INSTR_KEY', 'keepInstruction', 'recallInstruction'];
const instr = async (settings, stored, blocked = false) => {
    const p = globalThis.__keep = { s: settings, box: stored ? { bot_tester_instruction: JSON.stringify(stored) } : {}, saves: 0, blocked };
    return { p, ...(await load(KEEP, `const probe = globalThis.__keep; const getSettings = () => probe.s; const saveSettings = () => { probe.saves++; };
        const localStorage = { getItem: (k) => { if (probe.blocked) throw new Error('x'); return probe.box[k] ?? null; }, setItem: (k, v) => { if (probe.blocked) throw new Error('x'); probe.box[k] = v; } };`)) };
};

test('추가 지시: 설정이 저장되기 전에 새로고침해도, 옛 설정이 덮어써도 마지막에 쓴 글로 돌아옴', async () => {
    const f = await instr({ customInstruction: '', customInstructionAt: 0 });
    f.keepInstruction('비 오는 날 이야기를 꺼내기');
    f.p.s = { customInstruction: '', customInstructionAt: 0 }; // reloaded before the settings were saved
    assert.strictEqual(f.recallInstruction(), '비 오는 날 이야기를 꺼내기');
    assert.strictEqual(f.p.s.customInstruction, '비 오는 날 이야기를 꺼내기');
    f.p.s = { customInstruction: '예전 글', customInstructionAt: 5 };
    assert.strictEqual(f.recallInstruction(), '비 오는 날 이야기를 꺼내기');
});

test('추가 지시: 직접 지운 것, 다른 기기에서 나중에 쓴 것, 예전 버전에서 쓴 것을 지킴', async () => {
    const f = await instr({ customInstruction: '글', customInstructionAt: 10 }, { text: '글', at: 10 });
    f.keepInstruction('');
    f.p.s = { customInstruction: '글', customInstructionAt: 10 };
    assert.strictEqual(f.recallInstruction(), '');
    const other = await instr({ customInstruction: '휴대폰에서 쓴 글', customInstructionAt: 20 }, { text: '글', at: 10 });
    assert.strictEqual(other.recallInstruction(), '휴대폰에서 쓴 글');
    const old = await instr({ customInstruction: '예전 버전의 글', customInstructionAt: 0 });
    assert.strictEqual(old.recallInstruction(), '예전 버전의 글');
    assert.ok(old.p.s.customInstructionAt > 0);
    const blocked = await instr({ customInstruction: '글', customInstructionAt: 0 }, null, true);
    assert.strictEqual(blocked.recallInstruction(), '글');
});

test('서버 백업: 내려받는 사이에 저장한 새 자료를 덮어쓰지 않음', async () => {
    const p = globalThis.__merge = { store: { 'bt::a': { _savedAt: 30, t: '방금 씀' }, 'bt::b': { _savedAt: 1, t: '예전' } } };
    const { mergeServerIntoLocal } = await load(['savedAt', 'isRecord', 'mergeServerIntoLocal'], `const STORE_PREFIX = 'bt::'; const store = globalThis.__merge.store;
        const SillyTavern = { libs: { localforage: { getItem: async (k) => store[k] ?? null, setItem: async (k, v) => { store[k] = v; } } } };`);
    const local = { 'bt::a': { _savedAt: 10, t: '백업 시작 때' }, 'bt::b': { _savedAt: 1, t: '예전' } };
    const n = await mergeServerIntoLocal({ data: { 'bt::a': { _savedAt: 20, t: '서버' }, 'bt::b': { _savedAt: 2, t: '서버' } } }, local);
    assert.strictEqual(n, 1);
    assert.deepStrictEqual([p.store['bt::a'].t, local['bt::a'].t, p.store['bt::b'].t], ['방금 씀', '방금 씀', '서버']);
});

test('서버 백업: 깨진 파일은 한 번 더 읽어 보고 새로 씀, 서버 오류는 그대로 알림', async () => {
    const run = async (e) => { globalThis.__broken = { n: 0, e }; const { backupToMerge } = await load(['backupToMerge'], `const LOG = ''; const console = { warn() {} }; const sleep = async () => {}; let brokenBackup = ''; const arr = x => x || []; const getSettings = () => ({});
        const fetchServerBackup = async () => { globalThis.__broken.n++; throw globalThis.__broken.e; };`); return backupToMerge(); };
    assert.strictEqual(await run(Object.assign(new Error('깨짐'), { broken: true })), null);
    assert.strictEqual(globalThis.__broken.n, 2);
    await assert.rejects(run(new Error('HTTP 500')), /500/);
    assert.strictEqual(globalThis.__broken.n, 1);
});

test('자료 저장: 칸에 있는 글은 그 글의 캐릭터에게만 저장', async () => {
    const p = globalThis.__src = { open: { avatar: 'b' }, db: { a: {}, b: { caehBase: 'B의 글' } } };
    const { saveSourceFromUI } = await load(['isOpenChar', 'saveSourceFromUI'], `const probe = globalThis.__src; const sourceFor = { avatar: 'a' }; const toastr = { warning() {}, success() {} };
        const $id = (id) => ({ value: id === 'caehbase' ? 'A의 글' : '', checked: false }); const getCurrentCharacter = () => probe.open;
        const loadCharData = async (c) => ({ ...probe.db[c.avatar] }); const saveCharData = async (c, d) => { probe.db[c.avatar] = d; };
        const renderActiveStrip = () => {}; const renderCriteriaCard = () => {};`);
    await saveSourceFromUI(false);
    assert.strictEqual(p.db.b.caehBase, 'B의 글');
    await saveSourceFromUI(false, { avatar: 'a' });
    assert.deepStrictEqual([p.db.a.caehBase, p.db.b.caehBase], ['A의 글', 'B의 글']);
});
