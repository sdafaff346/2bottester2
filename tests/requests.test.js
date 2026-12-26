// AI requests: answer length cap per connection (A1), 429 countdown (A2), test preset/profile restore.
'use strict';
const assert = require('assert');
const { load } = require('./harness');

test('v4.11.2: 줄인 답 길이는 그 연결·그 작업에만', async () => {
    const f = await load(['tokenCeilings?', 'EMPTY_ANSWER_MSG', 'stripReasoning', 'truncate', 'accessProblem', 'callLLM', 'afterRunEnded'], `
        const LOG = ''; let stopRequested = false; const RATE_LIMIT_RE = /429/; const RATE_LIMIT_MSG = ''; const waitWithSkip = async () => {};
        const TOKEN_STEPS = [64000, 32000, 16000, 8192, 4096];
        const console = { warn() {}, log() {} };
        const callLLMOnce = async ({ profileId, maxTokens }) => { globalThis.__btSeen.push(profileId + ':' + maxTokens); if (globalThis.__btFail(profileId, maxTokens)) throw new Error('400 invalid'); return 'ok'; };
        const $id = () => null; let lastRetry = null; let lastStatus = { kind: '' }; let lastJobButton = null;
        const setStatus = () => {}; const offerRetry = () => {}; const updateStopUI = () => {};`);
    const ask = (profileId) => f.callLLM({ system: '', prompt: '', profileId, maxTokens: 16000 });
    globalThis.__btSeen = []; globalThis.__btFail = (p, m) => p === 'eval' && m > 8192;
    await ask('eval');
    globalThis.__btFail = () => false;
    globalThis.__btSeen = []; await ask('test');
    assert.deepStrictEqual(globalThis.__btSeen, ['test:16000'], '다른 연결은 원래 길이');
    globalThis.__btSeen = []; await ask('eval');
    assert.deepStrictEqual(globalThis.__btSeen, ['eval:8192'], '같은 작업 안에서는 실패한 길이를 건너뜀');
    f.afterRunEnded();
    globalThis.__btSeen = []; await ask('eval');
    assert.deepStrictEqual(globalThis.__btSeen, ['eval:16000'], '다음 작업은 원래 길이');
});

test('v4.11.2: 429 카운트다운 중에는 시간 줄이 끼어들지 않음', async () => {
    const f = await load(['withTimer', 'endProgress', 'waitWithSkip'], `
        let countdownActive = 0; let stopRequested = false; let running = true; let statusRaw = ''; let currentReroll = null;
        const showRerollUI = () => {}; globalThis.__btLog = []; const setStatus = (t) => { statusRaw = t; globalThis.__btLog.push(t); };`);
    await f.withTimer('🔎 평가 중…', (async () => {
        await new Promise(r => setTimeout(r, 1100));
        await f.waitWithSkip(2, '⏳ 429');
        await new Promise(r => setTimeout(r, 1100));
    })());
    const seq = globalThis.__btLog.map(t => (t.startsWith('⏳') ? 'C' : 'T')).join('');
    const during = seq.slice(seq.indexOf('C'), seq.lastIndexOf('C') + 1);
    assert.ok(during.length >= 2 && !during.includes('T'), `상태 줄 순서: ${seq}`);
});

const PROMPT_STUBS = `const LOG = ''; const running = false; const sleep = async () => {}; const toastr = { warning() {}, info() {} }; const saveSettings = () => {};
const W = () => globalThis.__btW; const getSettings = () => W().s; const arr = v => (Array.isArray(v) ? v : []);
const getProfiles = () => W().profiles; const currentProfile = () => W().profiles.find(p => p.id === W().profile);
const presetManager = async () => ({ getSelectedPresetName: () => W().preset });
const selectPresetByName = async (n) => { W().preset = n; };
const ctx = () => ({ executeSlashCommandsWithOptions: async (cmd) => { const m = cmd.match(/^\\/profile (.*)$/); if (m) { const p = W().profiles.find(x => x.name === m[1]); W().profile = p.id; if (p.preset) W().preset = p.preset; } } });`;

test('v4.11.1: 테스트용 연결·프리셋이 끝나면(끊긴 뒤 다시 켜도) 원래대로', async () => {
    const f = await load(['applyTestPrompt', 'restoreInterruptedTestPrompt'], PROMPT_STUBS);
    const cases = {
        '원래 프로필에 프리셋이 안 묶임': { profiles: [{ id: 'o', name: 'Orig' }, { id: 't', name: 'Test', preset: 'TP' }], s: { testProfile: 't', testPreset: 'TestPreset' } },
        '테스트 프로필이 테스트 프리셋을 가져옴': { profiles: [{ id: 'o', name: 'Orig' }, { id: 't', name: 'Test', preset: 'TestPreset' }], s: { testProfile: 't', testPreset: 'TestPreset' } },
        '프리셋만': { profiles: [{ id: 'o', name: 'Orig' }], s: { testProfile: '', testPreset: 'TestPreset' } },
        '프로필만': { profiles: [{ id: 'o', name: 'Orig', preset: 'MyPreset' }, { id: 't', name: 'Test', preset: 'X' }], s: { testProfile: 't', testPreset: '' } },
    };
    for (const [name, w] of Object.entries(cases)) {
        globalThis.__btW = { ...structuredClone(w), profile: 'o', preset: 'MyPreset' };
        await (await f.applyTestPrompt())();
        assert.strictEqual(`${globalThis.__btW.profile}/${globalThis.__btW.preset}`, 'o/MyPreset', `${name}: 테스트 끝`);
        globalThis.__btW = { ...structuredClone(w), profile: 'o', preset: 'MyPreset' };
        await f.applyTestPrompt();
        await f.restoreInterruptedTestPrompt({ silent: true });
        assert.strictEqual(`${globalThis.__btW.profile}/${globalThis.__btW.preset}`, 'o/MyPreset', `${name}: 끊긴 뒤 복구`);
    }
});
