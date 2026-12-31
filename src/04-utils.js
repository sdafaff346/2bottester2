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

/** stoppable = give up as soon as the creator presses 중단. */
async function waitIdle(timeoutMs = 300000, stoppable = false) {
    const start = Date.now();
    while (isGenerating()) {
        if (stoppable && stopRequested) throw new Error('중단됨');
        if (Date.now() - start > timeoutMs) throw new Error('응답 대기 시간 초과');
        await sleep(150);
    }
}

/** v4.11.2: > 0 while a 429 countdown owns the status line (waitWithSkip); timers then stay quiet. */
let countdownActive = 0;

/** > 0 while together() owns the status line. */
let togetherOn = 0;

/**
 * v4.32.0: runs jobs that do not need each other's answer at the same time, under one status line.
 * Gives [{ v } | { e }] in the order of `jobs` (null = {}); a stop by the creator is thrown.
 * label = text, or a function when the caller counts its own steps.
 */
async function together(label, jobs) {
    const start = Date.now();
    const total = jobs.filter(Boolean).length;
    let done = 0;
    let shown = '';
    const show = () => {
        const text = typeof label === 'function' ? label() : total > 1 ? `${label} ${done}/${total}` : label;
        shown = `${text} (${Math.round((Date.now() - start) / 1000)}초)`;
        if (!countdownActive) setStatus(shown);
    };
    togetherOn++;
    show();
    const iv = setInterval(show, 1000);
    try {
        const out = await Promise.all(jobs.map(async (job) => {
            if (!job) return {};
            try { return { v: await job() }; } catch (e) { return { e }; } finally { done++; }
        }));
        const stopped = out.find(x => x.e?.message === '중단됨');
        if (stopped) throw stopped.e;
        return out;
    } finally {
        togetherOn--;
        clearInterval(iv);
        endProgress(shown);
    }
}

/** Shows a live elapsed-seconds counter in the status line while `promise` runs. */
async function withTimer(label, promise) {
    if (togetherOn) return promise; // together() shows one line for all of them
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

/** The particle that fits a word: josa('초안 2', '을/를') → '를'. The first of the pair follows a final consonant. */
function josa(word, pair) {
    const [closed, open] = pair.split('/');
    const w = String(word ?? '').replace(/[”"'’)\]\s]+$/, '');
    const c = w.slice(-1);
    let end; // 0 = vowel, 8 = ㄹ, other = another consonant
    if (/[가-힣]/.test(c)) end = (c.charCodeAt(0) - 0xAC00) % 28;
    else if (/\d/.test(c)) end = [1, 8, 0, 1, 0, 0, 1, 8, 8, 0][c];
    else if (/[a-z]/i.test(c)) end = /l$/i.test(w) ? 8 : /[mn]$|ng$/i.test(w) ? 1 : 0;
    else return `${closed}(${open})`;
    return end && !(closed === '으로' && end === 8) ? closed : open;
}

/** A saved time as people say it: 오늘 오후 3:05 · 어제 오전 9:10 · 12월 3일 오후 1:20 · 2025년 7월 1일 오후 1:20. No seconds. */
function whenText(t, now = Date.now()) {
    const d = new Date(t);
    if (Number.isNaN(d.getTime())) return '';
    const n = new Date(now);
    const days = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
    const h = d.getHours();
    const time = `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`;
    const day = days === 0 ? '오늘' : days === 1 ? '어제' : `${d.getFullYear() === n.getFullYear() ? '' : `${d.getFullYear()}년 `}${d.getMonth() + 1}월 ${d.getDate()}일`;
    return `${day} ${time}`;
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

