// v4.23.1: the server backup copies every character, so it must run rarely and keep the same file format.
'use strict';
const assert = require('assert');
const { load } = require('./harness');

test('v4.23.1: 여러 번 저장해도 서버 백업은 한 번만 예약하고, 작업 중에는 미룸', async () => {
    const p = globalThis.__btBackup = { timers: [], ran: 0 };
    const { scheduleBackup } = await load(['BACKUP_DELAY', 'scheduleBackup'], `const setBackupNote = () => {}; const BACKUP_DUE = '';
        const probe = globalThis.__btBackup; let backupTimer = null;
        const setTimeout = (f, ms) => probe.timers.push({ f, ms });
        const getSettings = () => ({ backupOn: true }); const runBackup = async () => { probe.ran++; };
        let running = false; probe.set = (v) => { running = v; };`);
    for (let i = 0; i < 5; i++) scheduleBackup();
    assert.strictEqual(p.timers.length, 1);
    assert.ok(p.timers[0].ms >= 60000);
    p.set(true); p.timers[0].f();
    assert.strictEqual(p.ran, 0);
    assert.strictEqual(p.timers.length, 2, '작업이 끝난 뒤로 다시 예약');
    p.set(false); p.timers[1].f();
    assert.strictEqual(p.ran, 1);
    scheduleBackup();
    assert.strictEqual(p.timers.length, 3, '백업한 뒤의 저장은 새로 예약');
});

test('v4.23.1: 나눠서 만든 백업 파일이 예전과 같은 모양', async () => {
    const { backupBlob } = await load(['backupBlob'], "const BT_VERSION = '4.23.1';");
    const local = { 'bot_tester::a.png': { refText: '따옴표 " 와\n줄바꿈' }, 'bot_tester::b".png': { n: [1, null] } };
    const j = JSON.parse(await (await backupBlob(local)).text());
    assert.strictEqual(j.app, 'bot_tester');
    assert.strictEqual(j.count, 2);
    assert.deepStrictEqual(j.data, local);
    assert.deepStrictEqual(JSON.parse(await (await backupBlob({})).text()).data, {});
});

test('v4.40.2: 자동 백업·가져오기는 알림 없이 하고, 버튼으로 할 때만 알림', async () => {
    const run = async (name, manual, fail) => {
        const p = globalThis.__quiet = { toasts: [], fail, s: { backupOn: true }, merged: 0 };
        const f = await load(['restoreFromServer', 'runBackup'], `const p = globalThis.__quiet; const LOG = ''; const console = { warn() {} };
            const BACKUP_SEEN = 's', BACKUP_DUE = 'd', BACKUP_FILE = 'f', BACKUP_DAY_PREFIX = 'x', BACKUP_KEEP_DAYS = 7, BACKUP_MAX_BYTES = 1e9;
            let backupBusy = null, backupTag = '', fetchedTag = '', brokenBackup = '', backupRetries = 0; const BACKUP_KEYS = 'k', BACKUP_RETRY = 1; const hasEveryKey = () => true;
            const say = (m) => p.toasts.push(m); const toastr = { info: say, success: say, warning: say }; const btError = say;
            const ctx = () => ({}); const getSettings = () => p.s; const saveSettings = () => {}; const arr = x => x || []; const whenText = String;
            const backupNote = () => ''; const setBackupNote = () => {}; const savedAt = () => 1; const scheduleBackup = () => {}; const renderBackupStatus = () => {};
            const isPanelOpen = () => false; const refreshMarksUI = () => {}; const hasLocalStore = async () => true;
            const readLocalStore = async () => ({ a: {} }); const mergeServerIntoLocal = async () => { p.merged++; return 2; };
            const fetchServerBackup = async () => ({ savedAt: 1, data: { a: {} } }); const backupToMerge = fetchServerBackup;
            const serverBackupStamp = async () => ({ tag: '', size: 1 }); const backupBlob = async () => ({ size: 1 }); const blobBase64 = async () => '';
            const uploadUserFile = async () => { if (p.fail) throw new Error('no'); }; const deleteUserFile = async () => {};`);
        await f[name]({ manual });
        return p;
    };
    for (const [name, fail] of [['restoreFromServer', false], ['runBackup', false], ['runBackup', true]]) {
        const quiet = await run(name, false, fail);
        assert.deepStrictEqual(quiet.toasts, [], name);
        assert.strictEqual(quiet.merged, 1, '가져오기는 그대로 함');
        assert.strictEqual(quiet.s.backupLastError || '', fail ? 'no' : '', '실패 이유는 설정에 남음');
        assert.ok((await run(name, true, fail)).toasts.length, name + ' 버튼은 알림');
    }
});
