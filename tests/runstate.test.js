// v4.25.1: buttons must unlock when a job ends, whatever happens to the finish sound
'use strict';
const assert = require('assert');
const { load } = require('./harness');

test('작업이 끝나면 알림음이 고장 나도 버튼 잠금이 풀리고 중단 버튼이 사라짐', async () => {
    const f = await load(['updateStopUI', 'updateRunState', 'trackRunForSound', 'stopTest', 'BUILD_BTN_LABEL', 'renderBuildProgress'], `
        const LOG = ''; const renderBuildSteps = () => {}; let buildProgress = null; let buildResult = null; let running = false; const verifying = null; let stopRequested = false; let wasRunning = false; let runStartedAt = 0; let lastStatus = { kind: 'ok', text: '' };
        const els = {}; const mk = () => ({ style: {}, on: false, classList: { toggle(c, v) { if (c === 'disabled') this.o.on = v; }, add() {} }, querySelector: () => null });
        const $id = (id) => { if (!els[id]) { els[id] = mk(); els[id].classList.o = els[id]; } return els[id]; };
        const document = { querySelectorAll: () => [] }; const clearRetry = () => {}; const restyleSource = () => ''; const renderActiveStrip = () => {}; const renderNextStep = () => {}; const getCurrentCharacter = () => null; const getAudio = () => {};
        const afterRunEnded = () => {}; const notifyFinish = () => { throw new Error('audio broken'); };
        globalThis.__run = { els, set(v) { running = v; if (!v) runStartedAt = 0; } };`);
    const { els, set } = globalThis.__run;
    set(true); f.updateRunState();
    assert.deepStrictEqual([els.build_run.on, els.stop_f.style.display], [true, '']);
    set(false); f.updateRunState();
    assert.deepStrictEqual([els.build_run.on, els.stop_f.style.display], [false, 'none']);
    for (const id of ['blore_run', 'blore_fitrun', 'build_dirmake', 'build_pickmake', 'build_review', 'build_trial']) assert.strictEqual(els[id].on, false, id);
    els.build_run.on = true; els.stop_f.style.display = '';
    f.stopTest();
    assert.deepStrictEqual([els.build_run.on, els.stop_f.style.display], [false, 'none'], '남은 중단 버튼을 눌러도 풀림');
});
