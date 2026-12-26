// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function escapeHtml(s) {
    return String(s ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

function truncate(s, n) {
    s = String(s ?? '');
    return s.length > n ? s.slice(0, n) + '\n…(truncated)…' : s;
}

function isGenerating() {
    const el = document.getElementById('mes_stop');
    return !!el && getComputedStyle(el).display !== 'none';
}

async function waitIdle(timeoutMs = 300000) {
    const start = Date.now();
    while (isGenerating()) {
        if (Date.now() - start > timeoutMs) throw new Error('응답 대기 시간 초과');
        await sleep(150);
    }
}

/** v4.11.2: > 0 while a 429 countdown owns the status line (waitWithSkip); timers then stay quiet. */
let countdownActive = 0;

/** Shows a live elapsed-seconds counter in the status line while `promise` runs. */
async function withTimer(label, promise) {
    const start = Date.now();
    let shown = `${label} (0초)`;
    setStatus(shown);
    const iv = setInterval(() => { shown = `${label} (${Math.round((Date.now() - start) / 1000)}초)`; if (!countdownActive) setStatus(shown); }, 1000);
    try {
        return await promise;
    } finally {
        clearInterval(iv);
        endProgress(shown);
    }
}

/**
 * A progress line ("…중 (N초)") must not outlive its work. When the line is still showing and no job
 * is running, clear it. A running job sets its own ✅/❌ line, and afterRunEnded catches the rest.
 */
function endProgress(text) {
    if (!running && statusRaw === text) setStatus('');
}

/** True when a roleplay line looks cut off (unclosed *action* or quote). */
function looksTruncated(t) {
    const s = String(t || '').trim();
    if (!s) return true;
    const stars = (s.match(/\*/g) || []).length;
    const dq = (s.match(/"/g) || []).length;
    const open = (s.match(/[“「『(（]/g) || []).length;
    const close = (s.match(/[”」』)）]/g) || []).length;
    return stars % 2 === 1 || dq % 2 === 1 || open > close;
}

/** Closes dangling *action* / quotes so a cut-off line still renders cleanly. */
function closeDangling(t) {
    const s = String(t || '').trim();
    const need = []; // v4.11.1: [where it was opened, closing text] — the mark opened last is closed first
    if ((s.match(/"/g) || []).length % 2 === 1) need.push([s.lastIndexOf('"'), '"']);
    if ((s.match(/\*/g) || []).length % 2 === 1) need.push([s.lastIndexOf('*'), '*']);
    const pairs = { '“': '”', '「': '」', '『': '』', '(': ')', '（': '）' };
    for (const [o, c] of Object.entries(pairs)) {
        const diff = s.split(o).length - s.split(c).length;
        if (o !== c && diff > 0) need.push([s.lastIndexOf(o), c.repeat(diff)]);
    }
    return s + need.sort((a, b) => b[0] - a[0]).map(x => x[1]).join('');
}

