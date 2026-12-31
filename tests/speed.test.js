// v4.32.0: 채점 요청을 같이 보내기, 짧은 답 형식, {{char}}, 켤 때 백업 내려받기 줄이기. 이름은 모두 지어낸 것
'use strict';
const assert = require('assert');
const { load } = require('./harness');
const ARR = `const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);`;
const wait = (ms) => new Promise(r => setTimeout(r, ms));

test('같이 보내기: 가장 긴 것만큼만 걸리고, 하나가 실패해도 나머지 답을 받고, 중단은 그대로 알림', async () => {
    const f = await load(['togetherOn', 'together', 'withTimer', 'endProgress'], `let countdownActive = 0; let running = true; let statusRaw = ''; const setStatus = (t) => { statusRaw = t; };`);
    const t = Date.now();
    const out = await f.together('채점', [() => wait(120).then(() => 1), null, () => f.withTimer('안 보임', wait(120).then(() => { throw new Error('x'); })), () => wait(120).then(() => 3)]);
    assert.ok(Date.now() - t < 300);
    assert.deepStrictEqual([out[0].v, out[1], out[2].e.message, out[3].v], [1, {}, 'x', 3]);
    await assert.rejects(f.together('채점', [async () => 1, async () => { throw new Error('중단됨'); }]), /중단됨/);
});

test('현재 연결로 같이 보내도 답 길이 설정이 섞이지 않게 앞 요청이 떠난 뒤에 시작', async () => {
    const p = globalThis.__gate = { on: new Map(), log: [] };
    const { sendRaw } = await load(['rawGate', 'sendRaw'], `const ctx = () => ({ event_types: { CHAT_COMPLETION_SETTINGS_READY: 'r' }, eventSource: { on: (e, f) => globalThis.__gate.on.set(f, 1), removeListener: (e, f) => globalThis.__gate.on.delete(f) } });`);
    const req = (n) => sendRaw(async () => { p.log.push(`시작${n}`); await wait(30); p.log.push(`떠남${n}`); for (const f of [...p.on.keys()]) f(); await wait(500); p.log.push(`답${n}`); return n; });
    const bad = sendRaw(async () => { throw new Error('연결 없음'); });
    assert.deepStrictEqual(await Promise.all([bad.catch(e => e.message), req(1), req(2)]), ['연결 없음', 1, 2]);
    assert.deepStrictEqual(p.log, ['시작1', '떠남1', '시작2', '떠남2', '답1', '답2']);
    assert.strictEqual(p.on.size, 0);
});

test('짧은 답 형식: 예전 형식과 같은 뜻으로 읽음', async () => {
    const { subAnswers } = await load(['subAnswers'], ARR);
    const want = [{ q: 1, a: 'yes', evidence_msg: '4' }, { q: 2, a: 'no', evidence_msg: null }, { q: 3, a: 'na', evidence_msg: null }];
    assert.deepStrictEqual(subAnswers('1 yes #4; 2 no; 3 na'), want);
    assert.deepStrictEqual(subAnswers(['1: yes #4', '2: no', '3: na']), want);
    assert.deepStrictEqual(subAnswers('1 yes [#4]; 2 no; 3 na'), want);
    assert.deepStrictEqual(subAnswers([{ q: 1, a: 'yes', evidence_msg: 4 }]), [{ q: 1, a: 'yes', evidence_msg: 4 }]);
    assert.deepStrictEqual(subAnswers(undefined), []);
});

test('재확인 합치기: 감점 쪽 결과와 통과 쪽 결과가 모두 남음', async () => {
    const { joinRechecks } = await load(['joinRechecks'], ARR);
    const a = { id: 'a', verdict: 'fail' }; const b = { id: 'b', verdict: 'pass' }; const c = { id: 'c', verdict: 'pass' };
    const first = { criteria: [a, b, c], top_fixes: ['a'] };
    const low = { criteria: [{ ...a, verdict: 'na' }, b, c], top_fixes: [] };
    const high = { criteria: [a, { ...b, verdict: 'partial' }, c], top_fixes: ['a'] };
    assert.deepStrictEqual(joinRechecks(first, low, high), { criteria: [{ id: 'a', verdict: 'na' }, { id: 'b', verdict: 'partial' }, c], top_fixes: [] });
    assert.strictEqual(joinRechecks(first, undefined, high), high);
    assert.strictEqual(joinRechecks(first, undefined, undefined), first);
});

const names = async (list = [], multi = false) => {
    const f = await load(['NAME_PARTICLE', 'NAME_WORDS', 'NAME_LEAD', 'NAME_LINE', 'NICK_LINE', 'charNameToMacro'], `${ARR} const charNames = new Map([['a', { list: ${JSON.stringify(list)}, multi: ${multi} }]]);`);
    return (t, name = '한가람', whole = false) => f.charNameToMacro(t, { avatar: 'a', name }, { whole });
};

test('{{char}}: 이름 대신 쓰고, 이름을 알려 주는 줄은 한 번 남김', async () => {
    const f = await names(['韓佳藍', 'Garam Han']);
    assert.strictEqual(f('### IDENTITY\n- 한가람(韓佳藍), 19, a clerk.\n- 한가람(韓佳藍) hates rain. 가람 dodges questions. Garam\'s hands are cold.', '한가람', true),
        '### IDENTITY\n- 한가람(韓佳藍), 19, a clerk.\n- {{char}} hates rain. {{char}} dodges questions. {{char}}\'s hands are cold.');
    assert.strictEqual(f('Name: 한가람\n한가람 talks bluntly.', '한가람', true), 'Name: 한가람\n{{char}} talks bluntly.');
    assert.strictEqual(f('한가람(韓佳藍) (leader) talks. 한가람 (leader) waits.'), '{{char}} (leader) talks. {{char}} (leader) waits.');
    assert.strictEqual(f('한가람은 말이 짧다. 한가람에게도 묻는다. 한가람길을 걷는다.'), '{{char}}은 말이 짧다. {{char}}에게도 묻는다. 한가람길을 걷는다.');
    assert.strictEqual(f('{{char}} talks.'), '{{char}} talks.');
});

test('{{char}}: 대사, 호칭, 같은 성의 다른 사람, 보통 낱말, 다인봇은 그대로', async () => {
    const f = await names(['Hope Potter']);
    const n = '호프 포터';
    assert.strictEqual(f('A friend shouts "호프 포터, 가자!" and 호프 waits.', n), 'A friend shouts "호프 포터, 가자!" and {{char}} waits.');
    assert.strictEqual(f('Friends call 호프 by nickname.', n), 'Friends call 호프 by nickname.');
    assert.strictEqual(f('릴리 포터 and Lily Potter visit the Potter family. When Potter smiles, Hope is gone.', n), '릴리 포터 and Lily Potter visit the Potter family. When {{char}} smiles, Hope is gone.');
    const multi = await names([], true);
    assert.strictEqual(multi('한가람 talks.'), '한가람 talks.');
});

test('켤 때: 서버 백업이 그대로면 내려받지 않고, 달라졌거나 이 기기에 자료가 없으면 내려받음', async () => {
    const run = async ({ tag, local, due = '' }) => {
        const p = globalThis.__boot = { gets: 0, sched: 0, notes: { bot_tester_backup_seen: 'v1', bot_tester_backup_keys: '["bt::a"]', ...(due ? { bot_tester_backup_due: due } : {}) }, tag, local };
        const f = await load(['BACKUP_SEEN', 'BACKUP_DUE', 'BACKUP_KEYS', 'backupNote', 'setBackupNote', 'hasEveryKey', 'restoreFromServer'], `const p = globalThis.__boot; const LOG = ''; const STORE_PREFIX = 'bt::'; let backupTag = ''; let fetchedTag = ''; const brokenBackup = ''; const arr = x => x || [];
            const localStorage = { getItem: k => p.notes[k] ?? null, setItem: (k, v) => { p.notes[k] = v; }, removeItem: k => { delete p.notes[k]; } };
            const SillyTavern = { libs: { localforage: { keys: async () => Object.keys(p.local) } } };
            const ctx = () => ({}); const toastr = { info() {} }; const savedAt = () => 1; const readLocalStore = async () => p.local; const mergeServerIntoLocal = async () => 0; const scheduleBackup = () => { p.sched++; };
            const serverBackupStamp = async () => ({ tag: p.tag, size: 1 }); const backupToMerge = async () => { p.gets++; fetchedTag = p.tag; return { data: p.local }; };`);
        await f.restoreFromServer();
        return [p.gets, p.sched, p.notes.bot_tester_backup_seen];
    };
    const local = { 'bt::a': { x: 1 } };
    assert.deepStrictEqual(await run({ tag: 'v1', local }), [0, 0, 'v1']);
    assert.deepStrictEqual(await run({ tag: 'v1', local, due: '1' }), [0, 1, 'v1'], '아직 백업 안 된 것은 백업');
    assert.deepStrictEqual(await run({ tag: 'v2', local }), [1, 0, 'v2']);
    assert.deepStrictEqual((await run({ tag: 'v1', local: {} })).slice(0, 1), [1]);
});
