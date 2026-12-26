// ---------------------------------------------------------------------------
// Reroll (리롤): re-send a request that takes too long — automatically or with a button
// ---------------------------------------------------------------------------

// everything '다시 요청' can act on right now (several since v4.32.0: some requests go out together)
const rerollers = new Set();

function addReroller(me, label) {
    rerollers.add(me);
    showRerollUI(true, label);
}

function dropReroller(me) {
    if (rerollers.delete(me) && !rerollers.size) showRerollUI(false);
}

function showRerollUI(on, label = '다시 요청') {
    for (const id of ['reroll', 'reroll_h']) {
        const el = $id(id);
        if (!el) continue;
        el.style.display = on ? '' : 'none';
        const span = el.querySelector('span');
        if (span) span.textContent = label;
        el.title = label === '다시 요청' ? '응답이 너무 오래 걸리면 눌러서 같은 요청을 다시 보내요' : label;
    }
}

const RATE_LIMIT_RE = /\b429\b|rate.?limit|too many requests|resource.?exhausted|quota/i;
const RATE_LIMIT_MSG = '요청 한도(429)에 걸렸어요. 1~2분 뒤 다시 하거나, 설정(톱니 버튼)에서 평가용 연결을 다른 모델·키로 바꿔 주세요.';

/**
 * Waits `sec` seconds with a countdown in the status line. 다시 요청 sends right away;
 * ⏹ 중지 stops. Used when the API answers 429 (too many requests).
 */
function waitWithSkip(sec, text) {
    return new Promise((resolve, reject) => {
        let left = sec;
        let line = '';
        let ended = false;
        const show = () => { line = `${text} ${left}초 뒤에 다시 보내요 · ‘다시 요청’을 누르면 바로 보내요`; setStatus(line); };
        const me = { trigger: () => finish() };
        countdownActive++;
        const iv = setInterval(() => {
            if (stopRequested) { finish(new Error('중단됨')); return; }
            left--;
            if (left <= 0) finish(); else show();
        }, 1000);
        function finish(err) {
            if (ended) return;
            ended = true;
            countdownActive--;
            clearInterval(iv);
            endProgress(line);
            dropReroller(me);
            err ? reject(err) : resolve();
        }
        addReroller(me);
        show();
    });
}

function requestReroll() {
    for (const me of [...rerollers]) me.trigger('manual');
}

/**
 * Runs make(signal) and lets it be abandoned and re-sent: by the 다시 요청 button (any time)
 * or automatically after settings.autoRerollSec. onAbandon cleans up the abandoned attempt.
 */
async function rerollable(make, { onAbandon = null } = {}) {
    const s = getSettings();
    const limit = Math.max(0, Number(s.autoRerollSec) || 0);
    const maxAuto = Math.max(0, Number(s.autoRerollMax ?? 1));
    let autoUsed = 0;
    for (let attempt = 0; ; attempt++) {
        if (stopRequested) throw new Error('중단됨');
        const ac = new AbortController();
        let fire;
        const rerollP = new Promise(r => { fire = r; });
        const stop = onStop();
        const me = { trigger: (why) => fire(why) };
        addReroller(me);
        const timer = limit > 0 && autoUsed < maxAuto ? setTimeout(() => fire('auto'), limit * 1000) : null;
        try {
            const work = Promise.resolve().then(() => make(ac.signal)).then(v => ({ v }), e => ({ e }));
            const res = await Promise.race([work, rerollP.then(why => ({ reroll: why })), stop.promise.then(() => ({ stopped: true }))]);
            if (res.stopped) {
                try { ac.abort(); } catch { /* ignore */ }
                if (onAbandon) { try { await onAbandon(); } catch { /* ignore */ } }
                throw new Error('중단됨');
            }
            if (res.reroll) {
                if (res.reroll === 'auto') autoUsed++;
                try { ac.abort(); } catch { /* ignore */ }
                if (onAbandon) { try { await onAbandon(); } catch { /* ignore */ } }
                if (stopRequested) throw new Error('중단됨');
                toastr.info(res.reroll === 'auto' ? `${limit}초가 넘어서 다시 요청했어요` : '다시 요청했어요', '', { timeOut: 2500 });
                continue;
            }
            if (res.e) throw res.e;
            return res.v;
        } finally {
            stop.off();
            if (timer) clearTimeout(timer);
            dropReroller(me);
        }
    }
}

function clickStop() {
    try { ctx().stopGeneration?.(); } catch { /* ignore */ }
    document.getElementById('mes_stop')?.click();
}

