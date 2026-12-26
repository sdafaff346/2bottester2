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
