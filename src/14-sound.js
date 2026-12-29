// ---------------------------------------------------------------------------
// Completion sound (완료 알림음) — synthesized with Web Audio, no files needed
// ---------------------------------------------------------------------------

const SOUND_TYPES = {
    chime: { label: '딩동 (차임)' },
    bell: { label: '맑은 종소리' },
    pop: { label: '톡톡 (마림바)' },
    sparkle: { label: '반짝 (아르페지오)' },
};
let audioCtx = null;

function getAudio() {
    try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch { audioCtx = null; }
    return audioCtx;
}

/** One soft note: sine body + quiet overtone, fast attack, exponential decay. */
function playNote(ac, out, { freq, start, dur = 0.9, gain = 0.5, type = 'sine', overtone = 2, overGain = 0.18 }) {
    const t0 = ac.currentTime + start;
    const env = ac.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    env.connect(out);
    const o1 = ac.createOscillator();
    o1.type = type; o1.frequency.setValueAtTime(freq, t0);
    o1.connect(env);
    const og = ac.createGain();
    og.gain.value = overGain;
    og.connect(env);
    const o2 = ac.createOscillator();
    o2.type = 'sine'; o2.frequency.setValueAtTime(freq * overtone, t0);
    o2.connect(og);
    for (const o of [o1, o2]) { o.start(t0); o.stop(t0 + dur + 0.05); }
}

function playSound(kind = 'ok', type = getSettings().soundType, volume = getSettings().soundVolume) {
    const ac = getAudio();
    if (!ac) return;
    const out = ac.createGain();
    out.gain.value = Math.max(0, Math.min(1, (Number(volume) || 0) / 100)) * 0.55;
    out.connect(ac.destination);
    const N = (m) => 440 * Math.pow(2, (m - 69) / 12); // midi → Hz
    if (kind === 'error') {
        playNote(ac, out, { freq: N(72), start: 0, dur: 0.45, gain: 0.45 });
        playNote(ac, out, { freq: N(67), start: 0.18, dur: 0.7, gain: 0.45 });
        return;
    }
    const seq = {
        chime: [[88, 0, 1.1], [83, 0.2, 1.5]],
        bell: [[84, 0, 2.2, 'sine', 2.76, 0.3], [91, 0.02, 1.6, 'sine', 2.4, 0.12]],
        pop: [[79, 0, 0.35, 'triangle', 4, 0.08], [84, 0.11, 0.35, 'triangle', 4, 0.08], [88, 0.22, 0.6, 'triangle', 4, 0.08]],
        sparkle: [[84, 0, 0.7], [88, 0.08, 0.7], [91, 0.16, 0.7], [96, 0.24, 1.3]],
    }[type] || [];
    for (const [m, start, dur, wave = 'sine', overtone = 2, overGain = 0.18] of seq) {
        playNote(ac, out, { freq: N(m), start, dur, gain: 0.5, type: wave, overtone, overGain });
    }
}

function notifyFinish(kind, text) {
    const s = getSettings();
    if (kind === 'error' && !s.soundOnError) return;
    if (s.soundOn) playSound(kind === 'error' ? 'error' : 'ok');
    if (s.vibrateOn && navigator.vibrate) { try { navigator.vibrate(kind === 'error' ? [80, 60, 80] : [40, 50, 120]); } catch { /* ignore */ } }
    if (s.notifyOn && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
        try { new Notification(kind === 'error' ? '봇 테스터 · 실패' : '봇 테스터 · 완료', { body: text || '작업이 끝났어요', tag: 'bot-tester', silent: true }); } catch { /* ignore */ }
    }
}

let wasRunning = false;
let runStartedAt = 0;
let lastStatus = { kind: '', text: '' };
let statusRaw = ''; // the exact text last passed to setStatus

/** Called from updateRunState: plays the sound when a long task finishes. */
let lastJobButton = null; // the panel button that started the current job (for 다시 하기)

/** When a job ends: never leave a "…중" progress line behind, and offer 다시 하기 after a failure. */
function afterRunEnded() {
    tokenCeilings.clear(); // v4.11.2: the next job tries the full answer length again
    const footer = $id('status')?.closest('.bt-footer');
    if (footer?.dataset.state === 'busy') {
        if (stopRequested) setStatus('⏹ 중단했어요');
        else setStatus('⚠️ 결과를 제대로 받지 못했어요. 위 내용을 확인하거나 다시 해 주세요.');
    }
    const failed = lastStatus.kind === 'error' || lastStatus.kind === 'warn';
    const btn = lastJobButton;
    if (failed && !lastRetry && btn && btn.isConnected && !stopRequested) {
        offerRetry('다시 하기', () => { if (btn.isConnected && !btn.classList.contains('disabled')) btn.click(); });
    }
    if (stopRequested) { stopRequested = false; updateStopUI(); }
}

function trackRunForSound() {
    const was = wasRunning;
    wasRunning = running; // first, so an error below can never make the next job look like the same one
    if (running && !was) { runStartedAt = Date.now(); lastStatus = { kind: '', text: '' }; stopRequested = false; getAudio(); }
    if (!running && was && !verifying) { try { afterRunEnded(); } catch (e) { console.warn(LOG, e); } }
    if (!running && was && !verifying && Date.now() - runStartedAt > 1500 && lastStatus.kind !== 'stop') {
        notifyFinish(lastStatus.kind === 'error' || lastStatus.kind === 'warn' ? 'error' : 'ok', lastStatus.text);
    }
}

const STATUS_ICONS = [
    [/^(?:✅|↩️?)\s*/u, 'ok'], [/^(?:❌|⛔)\s*/, 'error'], [/^⚠️?\s*/, 'warn'], [/^⏹\s*/, 'stop'],
    [/^(?:🧪|💬|📝|🔎|📥|🌐|🧠|🗣|✨|🧩|🤖|🧮|🩺|🎭|🔞|✂️?|🧹|📚|📋|🔗|🪄|⚖️?|🚪|🗂️?|💾|👥|✍️?|🧭|⏳)\s*/u, 'busy'],
];

const STATUS_KEEP_MS = 20000;
let statusTimer = null;

/** A finished job's line goes away once it has been on screen for a while; problems stay until the next job. */
function fadeStatus(text) {
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
        if (running || statusRaw !== text) return;
        const panel = $id('panel');
        const seen = !document.hidden && panel && panel.style.display !== 'none' && !panel.classList.contains('bt-min');
        if (seen) setStatus(''); else fadeStatus(text);
    }, STATUS_KEEP_MS);
    statusTimer?.unref?.(); // only exists in the tests
}

function setStatus(text) {
    statusRaw = String(text || '');
    let t = statusRaw;
    if (/^(?:❌|⚠️?|⛔)?\s*[^\n]*(?:실패|오류):\s*중단됨/.test(t)) t = '⏹ 중단했어요';
    let state = running ? 'busy' : 'idle';
    for (const [re, st] of STATUS_ICONS) {
        if (re.test(t)) { t = t.replace(re, ''); state = st; break; }
    }
    if (state === 'ok' || state === 'error' || state === 'warn' || state === 'stop') lastStatus = { kind: state, text: t };
    const el = $id('status');
    if (el) el.textContent = t || '대기 중';
    const footer = el?.closest('.bt-footer');
    if (footer) footer.dataset.state = t ? state : 'idle';
    const h = $id('hstatus');
    if (h) h.textContent = t.split('\n')[0];
    if (state === 'ok' || state === 'stop') fadeStatus(statusRaw);
}

