// v4.40.2: bugs from the code review — saving, undoing, switching back, the server backup.
'use strict';
const assert = require('assert');
const { load } = require('./harness');
const ARR = 'const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);';
const SAME = "const sameText = (a, b) => String(a ?? '') === String(b ?? '');";

test('두 창에서 하나씩 더한 기록이 둘 다 남고, 지운 것은 되살아나지 않음', async () => {
    const p = globalThis.__r1 = { db: {} };
    const f = await load(['emptyCharData', 'charKey', 'loadCharData', 'HAND_KEYS', 'handSaved', 'rememberFields', 'GROWING', 'rowKey', 'mergeRows', 'saveQueues', 'writeCharData', 'saveCharData'], `${ARR} const p = globalThis.__r1;
        const STORE_PREFIX = 'x', LOG = '', charNames = new Map(), sleep = async () => {}, getSettings = () => ({}), scheduleBackup = () => {}, btError = (m) => { throw new Error(m); };
        const SillyTavern = { libs: { localforage: { getItem: async (k) => structuredClone(p.db[k] ?? null), setItem: async (k, v) => { p.db[k] = structuredClone(v); } } } };`);
    const C = { avatar: 'a' }; const h = (time, score) => ({ time, chatId: 'c', score });
    const first = await f.loadCharData(C);
    first.history = [h(2, 'b'), h(1, 'a')]; first.runs = [{ id: 1, time: 1 }];
    await f.saveCharData(C, first);
    const a = await f.loadCharData(C); const b = await f.loadCharData(C);
    a.history = [h(3, '창1'), ...a.history.filter(x => x.time !== 1)]; // adds one, deletes one
    b.history = [h(4, '창2'), ...b.history]; b.history.find(x => x.time === 2).score = '고침';
    b.runs = [{ id: 2, time: 2 }, ...b.runs];
    await Promise.all([f.saveCharData(C, a), f.saveCharData(C, b)]);
    const now = await f.loadCharData(C);
    assert.deepStrictEqual(now.history.map(x => [x.time, x.score]), [[4, '창2'], [3, '창1'], [2, '고침']]);
    assert.deepStrictEqual(now.runs.map(x => x.id), [2, 1]);
    assert.strictEqual(f.mergeRows([], [{ id: 1 }, { id: 1 }], [], -1), null, '구분할 수 없으면 건드리지 않음');
});

const PROMPT = `${ARR} const p = globalThis.__r2; const LOG = '', console = { warn() {} }, running = false, sleep = async () => {}, saveSettings = () => {}, josa = () => '를', escapeSlashArg = x => x;
    const toastr = { warning(m) { p.said.push(m); }, info(m) { p.said.push(m); } }; const getSettings = () => p.s, getProfiles = () => p.profiles, currentProfile = () => p.profiles.find(x => x.id === p.profile);
    const presetManager = async () => ({ getSelectedPresetName: () => p.preset, getAllPresets: () => p.presets }); const listPresets = async () => p.presets;
    const selectPresetByName = async (n) => { if (p.down) throw new Error('offline'); if (p.presets.includes(n)) p.preset = n; };
    const ctx = () => ({ executeSlashCommandsWithOptions: async (c) => { p.noted = structuredClone(p.s.testRestore); if (p.die) throw new Error('끊김'); if (p.down) return; const t = p.profiles.find(x => '/profile ' + x.name === c); p.profile = t.id; p.preset = t.preset; } });`;
const promptRig = async (over) => { globalThis.__r2 = { said: [], presets: ['원래', '테스트', '직접 고른 것'], preset: '원래', profile: 'o', profiles: [{ id: 'o', name: 'O', preset: '원래' }, { id: 't', name: 'T', preset: '테스트' }], ...over };
    return load(['presetNow', 'settled', 'putPromptBack', 'applyTestPrompt', 'restoreInterruptedTestPrompt'], PROMPT); };

test('프리셋을 못 되돌리면 기억을 남기고, 다음 테스트나 버튼으로 진짜 원래 것으로 돌아감', async () => {
    const f = await promptRig({ s: { testPreset: '테스트' } }); const p = globalThis.__r2;
    let back = await f.applyTestPrompt(); assert.strictEqual(p.preset, '테스트');
    p.down = true; await back();
    assert.strictEqual(p.s.testRestore.preset, '원래'); assert.match(p.said[0], /원래대로 되돌리지 못했어요/);
    back = await f.applyTestPrompt(); // still offline: the test preset must not become the one to go back to
    assert.strictEqual(p.s.testRestore.preset, '원래');
    p.down = false; await back();
    assert.deepStrictEqual([p.preset, p.s.testRestore], ['원래', undefined]);
    p.s.testRestore = { profile: '', preset: '지운 프리셋' };
    assert.strictEqual(await f.restoreInterruptedTestPrompt({ manual: true }), false);
    assert.strictEqual(p.s.testRestore, undefined, '없어진 프리셋은 계속 찾지 않음');
});

test('연결을 바꾸기 전에 원래 것을 적어 두고, 직접 고른 프리셋까지 되돌림', async () => {
    const f = await promptRig({ s: { testProfile: 't' }, preset: '직접 고른 것' }); const p = globalThis.__r2;
    const back = await f.applyTestPrompt();
    assert.deepStrictEqual([p.noted.profile, p.noted.preset, p.preset], ['O', '직접 고른 것', '테스트']);
    await back();
    assert.deepStrictEqual([p.profile, p.preset, p.s.testRestore], ['o', '직접 고른 것', undefined]);
});

test('카드 저장이 확인 안 되면 나중에도 저장됐다고 하지 않고, 저장되면 풀림', async () => {
    const p = globalThis.__r3 = { char: { avatar: 'a' }, el: { value: '', dispatchEvent() {} }, editor: 'a', list: [{ avatar: 'a', d: '옛' }] };
    const f = await load(['writeField', 'cardHas', 'pendingCardSaves', 'waitCardSaved', 'cardSaveOk', 'flushCardSaves'], `${SAME} const p = globalThis.__r3; let clock = 0; const Date = { now: () => clock };
        const window = {}, LOG = '', console = { warn() {} }, APPLY_FIELDS = { d: { sel: 's' } }, document = { querySelector: () => p.el }; const sleep = async (ms) => { clock += ms * 20; };
        const getCurrentCharacter = () => p.char, editorBelongsTo = (c) => p.editor === c.avatar, editorProblem = () => 'x', ctx = () => ({ characters: p.list }), savedFieldValue = (c) => c.d, setStatus = () => {}, endProgress = () => {}, toastr = { warning() {} };`);
    f.writeField('d', '새 글', p.char);
    await f.pendingCardSaves.get('a\nd').job;
    assert.strictEqual(await f.flushCardSaves(p.char), false);
    assert.strictEqual(await f.flushCardSaves(p.char), false, '다시 물어도 아직 저장 안 됨');
    assert.strictEqual(await f.flushCardSaves({ avatar: 'b' }), true, '다른 캐릭터는 막지 않음');
    p.list[0].d = '새 글';
    assert.strictEqual(await f.flushCardSaves(p.char), true);
    p.list[0].d = '옛'; f.writeField('d', '또 새 글', p.char); assert.strictEqual(await f.flushCardSaves(), false);
    p.el.value = '직접 고친 글'; assert.strictEqual(await f.flushCardSaves(), true, '직접 고쳤으면 계속 막지 않음');
    p.char = { avatar: 'b' }; p.editor = 'b';
    assert.throws(() => f.writeField('d', 'x', { avatar: 'a' }), /다른 캐릭터/);
    assert.strictEqual(p.el.value, '직접 고친 글');
});

test('원래 글을 백업하지 못하면 카드를 원래대로 둠', async () => {
    const p = globalThis.__r4 = { card: '원래', ok: false };
    const f = await load(['writeLogged'], `${SAME} const p = globalThis.__r4; const writeField = (k, v) => { p.card = v; }, readField = () => p.card, isOpenChar = () => true; const logApply = async () => { if (!p.ok) throw new Error('quota'); return 7; };`);
    await assert.rejects(f.writeLogged({}, 'd', '새 글', { before: '원래' }), /카드를 바꾸지 않았어요/);
    assert.strictEqual(p.card, '원래');
    p.ok = true; assert.strictEqual(await f.writeLogged({}, 'd', '새 글', { before: '원래' }), 7); assert.strictEqual(p.card, '새 글');
});

test('읽을 수 없는 칸이 있으면 되돌리기 기록을 지우지 않고 되돌렸다고도 하지 않음', async () => {
    const p = globalThis.__r5 = { cur: null, said: 0, cd: { abSwap: [{ kind: 'field', field: 'd', before: '옛', after: '새' }] } };
    const f = await load(['recoverAbSwap', 'restoreAfterSide', 'cardSideNow'], `${ARR} ${SAME} const p = globalThis.__r5; const LOG = '', running = false, verifying = null, getCurrentCharacter = () => ({ avatar: 'a' }), editorBelongsTo = () => true;
        const loadCharData = async () => p.cd, saveCharData = async () => true, readField = () => p.cur, setCardSide = async () => { p.cur = '새'; }, toastr = { info() { p.said++; } };`);
    await f.recoverAbSwap(); assert.deepStrictEqual([p.cd.abSwap.length, p.said], [1, 0]);
    p.cur = '옛'; await f.recoverAbSwap(); assert.deepStrictEqual([p.cur, p.cd.abSwap, p.said], ['새', null, 1]);
});

const BACKUP = `${ARR} const p = globalThis.__r6; const STORE_PREFIX = 'x', LOG = '', BT_VERSION = '1', console = { warn() {} }, sleep = async () => {}; let running = false;
    const localStorage = { getItem: k => p.notes[k] ?? null, setItem: (k, v) => { p.notes[k] = v; }, removeItem: k => { delete p.notes[k]; } };
    const SillyTavern = { libs: { localforage: { keys: async () => Object.keys(p.local), iterate: async (f) => { for (const [k, v] of Object.entries(p.local)) f(v, k); }, getItem: async k => p.local[k] ?? null, setItem: async (k, v) => { p.local[k] = v; } } } };
    const setTimeout = (f, ms) => { if (ms) { p.timers.push(ms); return 1; } return globalThis.setTimeout(f, 0); };
    const getSettings = () => p.s, saveSettings = () => {}, ctx = () => ({ getRequestHeaders: () => ({}) }), isPanelOpen = () => false, refreshMarksUI = () => {}, renderBackupStatus = () => {}, whenText = String, btError = () => {}, toastr = { info() {}, success() {} };
    const blobBase64 = async (b) => b.text(); const uploadUserFile = async (n, t) => { if (p.down) throw new Error('HTTP 500'); p.files[n] = t; };
    const fetch = async (url, o) => { if (url === '/api/files/delete') { const n = JSON.parse(o.body).path.split('/').pop(); if (p.locked) return { ok: false, status: 500 }; delete p.files[n]; return { ok: true, status: 200 }; }
        if (o.method === 'HEAD' && p.onHead) { const g = p.onHead; p.onHead = null; g(); } const n = url.split('/').pop().split('?')[0]; const t = p.files[n]; const tag = t === undefined ? '' : 'e' + t.length + t.slice(-40);
        return t === undefined ? { ok: false, status: 404, headers: { get: () => '' } } : { ok: true, status: 200, headers: { get: h => (h === 'etag' ? tag : String(new Blob([t]).size)) }, text: async () => t }; };`;
const NAMES = ['BACKUP_FILE', 'BACKUP_DAY_PREFIX', 'BACKUP_KEEP_DAYS', 'BACKUP_MAX_BYTES', 'BACKUP_DELAY', 'backupTimer', 'backupBusy', 'backupTag', 'fetchedTag', 'BACKUP_SEEN', 'BACKUP_DUE', 'backupNote', 'setBackupNote', 'BACKUP_KEYS', 'BACKUP_RETRY', 'backupRetries', 'brokenBackup', 'isRecord', 'scheduleBackup', 'readLocalStore',
    'fetchServerBackup', 'backupToMerge', 'savedAt', 'serverBackupStamp', 'backupBlob', 'deleteUserFile', 'mergeServerIntoLocal', 'runBackup', 'hasEveryKey', 'restoreFromServer'];
const MAIN = 'bot-tester-backup.json';
const file = (data) => JSON.stringify({ app: 'bot_tester', data });
const backupRig = async (over) => { globalThis.__r6 = { notes: {}, local: {}, files: {}, timers: [], s: { backupOn: true, backupDays: [] }, ...over }; return [globalThis.__r6, await load(NAMES, BACKUP)]; };

test('서버 백업: 깨진 파일은 따로 보관하고 하루치 백업에서 되살림', async () => {
    for (const bad of ['{"app":"bot_tester","da', '{"app":"bot_tester","data":[]}', '{"app":"other","data":{}}']) {
        const [p, f] = await backupRig({ local: { xa: { _savedAt: 5 } }, files: { [MAIN]: bad, 'bot-tester-backup-20260101.json': file({ xb: { _savedAt: 3 }, xc: [] }) }, s: { backupOn: true, backupDays: ['20260101'] } });
        await f.runBackup();
        assert.deepStrictEqual(Object.keys(JSON.parse(p.files[MAIN]).data).sort(), ['xa', 'xb']);
        assert.ok(Object.entries(p.files).some(([n, t]) => n.includes('broken') && t === bad));
    }
});

test('서버 백업: 이 기기에서 일부만 사라졌으면 서버에서 다시 가져오고, 서버 파일에서 빠지지 않음', async () => {
    const [p, f] = await backupRig({ local: { xa: { _savedAt: 1 }, xb: { _savedAt: 1 } } });
    await f.runBackup();
    delete p.local.xb; p.local.xa = { _savedAt: 9 };
    await f.runBackup();
    assert.deepStrictEqual([Object.keys(p.local).sort(), Object.keys(JSON.parse(p.files[MAIN]).data).sort()], [['xa', 'xb'], ['xa', 'xb']]);
    delete p.local.xb; await f.restoreFromServer(); assert.ok(p.local.xb, '켤 때도 가져옴');
});

test('서버 백업: 올리기 직전에 다른 기기가 올렸으면 그것도 합침', async () => {
    const [p, f] = await backupRig({ local: { xa: { _savedAt: 1 } }, files: { [MAIN]: file({ xa: { _savedAt: 1 } }) } });
    p.onHead = () => { p.files[MAIN] = file({ xa: { _savedAt: 1 }, xphone: { _savedAt: 2 } }); };
    await f.runBackup();
    assert.ok(JSON.parse(p.files[MAIN]).data.xphone);
});

test('서버 백업: 못 지운 하루치 파일은 다음에 다시 지우고, 실패한 백업은 몇 번만 다시 함', async () => {
    const days = ['20260107', '20260106', '20260105', '20260104', '20260103', '20260102', '20260101'];
    const [p, f] = await backupRig({ local: { xa: { _savedAt: 1 } }, locked: true, s: { backupOn: true, backupDays: days } });
    await f.runBackup(); assert.ok(p.s.backupDays.includes('20260101') && p.s.backupDays.length === 8);
    p.locked = false; await f.runBackup(); assert.strictEqual(p.s.backupDays.length, 7);
    p.down = true; p.timers.length = 0; await f.runBackup(); assert.deepStrictEqual(p.timers, [300000]);
    assert.strictEqual(p.s.backupLastError, 'HTTP 500'); assert.strictEqual(p.notes.bot_tester_backup_due, '1');
});
