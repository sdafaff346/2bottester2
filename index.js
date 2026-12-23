/*
 * Bot Tester (봇 테스터) — SillyTavern extension
 *
 * 1) Fetches reference pages (Pixiv 百科事典 / 나무위키 / Fandom wiki) about the original character
 * 2) Plays {{user}} automatically and sends test messages to the bot for N turns
 * 3) Asks an LLM to grade how faithful the bot's portrayal is to the source (percent + feedback)
 */

import { jsonrepair } from './lib/jsonrepair.mjs';

const MODULE = 'bot_tester';
const BT_VERSION = '4.19.0';
const LOG = '[BotTester]';
/** A score for status lines: "78%" or "—" when the AI gave none. */
const pctText = (v) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? `${Math.round(Number(v))}%` : '—');
/** Error toast — but a stop the creator asked for is not an error. */
function btError(msg, ...rest) {
    if (/중단됨/.test(String(msg))) return toastr.info('중단했어요', '', { timeOut: 2000 });
    return toastr.error(msg, ...rest);
}
/** An AI answer's list field: always an array, never null/undefined items. */
const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);
const STORE_PREFIX = 'bot_tester::';

const ctx = () => SillyTavern.getContext();

// ---------------------------------------------------------------------------
// Settings (global)
// ---------------------------------------------------------------------------

const defaultSettings = Object.freeze({
    turns: 5,
    scenario: 'mix',
    userStyle: 'basic',      // v4.6.1: how the test user writes (USER_STYLES)
    customInstruction: '',
    newChat: true,
    delayMs: 300,
    genMode: 'batch',        // 'batch' = write all test messages in one call (fast), 'adaptive' = one call per turn
    testerMaxTokens: 4096,
    autoMinimize: true,
    soundOn: true,          // 작업 완료 알림음
    soundType: 'chime',     // chime | bell | pop | sparkle
    soundVolume: 60,        // 0-100
    soundOnError: true,
    vibrateOn: true,        // 모바일 진동
    notifyOn: false,        // 브라우저 알림 (다른 탭에 있을 때)
    funReference: '',       // creator's proven fun style (from 재미 분석)
    loreAsReference: true,  // use linked lorebooks as reference material in evaluation
    pasteLang: 'card',      // language of ready-to-paste fixes: card | en | ko (v3.3: card by default)
    testPreset: '',         // preset (프롬) used for bot replies during tests ('' = keep current)
    testProfile: '',        // connection profile used for bot replies during tests ('' = keep current)
    testPromptVoice: true,  // also use the test preset/profile for voice sample lines
    autoRerollSec: 180,     // re-send a request automatically when it takes longer than this (0 = off)
    autoRerollMax: 1,       // how many automatic re-sends per request
    legacyAuto: false,      // chats started before a card edit keep the earlier characterization (v3.3: off by default)
    legacyMode: 'changed',  // changed = earlier text of changed fields | diff = AI summary of differences
    pasteKeepLines: true,   // spoken lines inside quotes keep the character's chat language
    funReferenceSamples: '', // short quotes from the reference bot (format examples for restyle)
    funReferenceStyle: null, // v4.9.0: per-field rules, layout skeletons and measured shapes of the reference bot
    accent: 'periwinkle',
    panelPos: null,          // {x, y} in px, null = default dock
    panelWidth: null,        // user-resized width (desktop only)
    panelHeight: null,       // user-resized height (desktop only)
    language: '한국어',
    testLangs: [],          // v4.13.0: languages for 언어별 테스트 (ko, ja, en_us, en_gb, zh); empty = one test in 'language'
    refMaxChars: 15000,
    evalMessages: 20,
    includeLorebook: true,
    evalMaxTokens: 16000,
    testerProfile: '',   // '' = current connection
    evalProfile: '',     // '' = current connection
    autoEvalAfterTest: true,
    // voice & personality check
    searchEngine: 'auto',    // auto (DuckDuckGo→Bing + Reddit) | serper | tavily | serpapi
    fanonSearch: true,
    voiceSamples: true,
    voiceUseChat: true,
    profileMaxTokens: 16000,
    // custom prompt instructions (appended to the built-in instructions per feature)
    customPrompts: null,     // { global, tester, eval, voice, doctor, diet, nsfw }
    // NSFW profile
    nsfwOn: false,
    nsfwLevel: 'medium',     // soft | medium | explicit
    nsfwSections: '',        // one section per line ('' = default list)
    nsfwUseInEval: false,
    // v4.14.0 봇 만들기 틀
    buildTemplates: [],      // [{ id, name, text }] formats the creator saved
    buildMust: null,         // required sections (null = all of BUILD_MUST)
    buildNsfw: false,        // put an NSFW section in the Description (only while nsfwOn)
    buildLore: true,         // the Description leaves minor characters, places and terms to the lorebook (v4.15.0, v4.17.0)
    buildKnow: true,         // 봇 만들기 may use what the AI itself knows about the work (tagged AI 지식, v4.17.0)
    trialLines: '',          // 장면 시험 lines the creator wrote (one per line, '' = built-in three, v4.18.0)
    loreKeyLangs: ['ko', 'en'], // languages of the trigger keywords (ko | en | ja | zh)
    loreTextLang: 'ref',     // language of the entry text: ref = same as the Description | ko | en
    // readability
    textSize: 'md',          // sm | md | lg | xl
    // v3.3 safer applying
    applyMode: 'merge',      // merge = AI works the fix into the right place | append = add at the end
    verifyAfterApply: true,  // after applying, test the same messages and keep the fix only if it helps
    verifyRuns: 2,           // B tests per verification
    verifyRule: 'strict',    // strict = keep only clear improvements | lenient = revert only clear regressions
    settingsRev: 0,
    evalMode: 'criteria',     // criteria = grade against the per-character checklist | classic = felt 0-100 scores
    benchScript: true,        // reuse one test script per character so scores can be compared
    failRecheck: true,        // re-check every fail/partial once and undo deductions that ignore the chat's situation
    passRecheck: true,        // v4.16.0: re-check character and fun passes once and take back undeserved ones
    evalTwice: false,         // grade every result twice and merge (steadier scores; verification always does)
    subQuestions: true,       // v4.6.1: canon criteria get 2-4 yes/no sub-questions; the verdict is computed from the answers
    backupOn: true,           // v4.5: copy per-character data to the SillyTavern server (user/files)
    backupDays: [],           // daily backup files that exist (YYYYMMDD), newest first
    backupLast: 0,
    backupLastSize: 0,
    backupLastError: '',
});

/** One-time changes to saved settings when a version changes a default for safety. */
function migrateSettings(s) {
    if ((s.settingsRev || 0) < 33) {
        // v3.3: English paste text and automatic old-chat locks made some bots worse → safer defaults
        if (s.pasteLang === 'en') s.pasteLang = 'card';
        s.legacyAuto = false;
        s.settingsRev = 33;
        s._migrated33 = true;
        saveSettings();
    }
}

function getSettings() {
    const { extensionSettings } = ctx();
    if (!extensionSettings[MODULE]) {
        extensionSettings[MODULE] = { ...structuredClone(defaultSettings), settingsRev: 33 }; // new install: nothing to migrate
    }
    for (const key of Object.keys(defaultSettings)) {
        if (!Object.hasOwn(extensionSettings[MODULE], key)) {
            extensionSettings[MODULE][key] = defaultSettings[key];
        }
    }
    if ((extensionSettings[MODULE].settingsRev || 0) < 33) migrateSettings(extensionSettings[MODULE]);
    if (!extensionSettings[MODULE].accentV47) { // v4.7: the old default colour moves to the new default once
        if (extensionSettings[MODULE].accent === 'champagne') extensionSettings[MODULE].accent = 'periwinkle';
        extensionSettings[MODULE].accentV47 = true;
    }
    return extensionSettings[MODULE];
}

function saveSettings() {
    ctx().saveSettingsDebounced();
}

// ---------------------------------------------------------------------------
// Per-character data (stored in browser storage, NOT in the card, so exports stay clean)
// ---------------------------------------------------------------------------

function getCurrentCharacter() {
    const c = ctx();
    if (c.groupId) return null;
    if (c.characterId === undefined || c.characterId === null) return null;
    return c.characters[c.characterId] ?? null;
}

function charKey(char) {
    return STORE_PREFIX + (char?.avatar || char?.name || 'unknown');
}

const emptyCharData = () => ({ urls: [], refText: '', authorNote: '', history: [], names: null, voiceProfile: null, voiceResults: {}, doctor: null, runs: [], abBaselineId: null, abLast: null, applyLog: [], funProfile: null, caehBase: '', caehCaution: '', anchorText: '', anchorTime: 0, anchorBind: false, contLast: null, sourceLang: 'auto', botKind: 'single', rosterText: '', voiceMember: '', memberVoice: {}, nsfwProfile: null, nsfwRequest: '', timePoint: '', timePast: '', workTitle: '' });

async function loadCharData(char) {
    if (!char) return emptyCharData();
    const { localforage } = SillyTavern.libs;
    const loadedAt = Date.now();
    try {
        let data = await localforage.getItem(charKey(char));
        if (!data && getSettings().backupOn) {
            // nothing in this browser (new device / cleared site data): take the server backup first,
            // so a fresh empty record can never be saved over it
            await restoreOnce();
            data = await localforage.getItem(charKey(char));
        }
        const out = Object.assign(emptyCharData(), data || {});
        Object.defineProperty(out, '_loadedAt', { value: loadedAt, enumerable: false }); // not stored
        return out;
    } catch (e) {
        console.warn(LOG, 'load failed', e);
        return emptyCharData();
    }
}

/**
 * v4.11.1: fields the creator edits by hand while a long job runs (source tab, reply marks). A job saves the
 * copy it loaded minutes earlier, so for these fields the stored value wins when it was saved after that load.
 */
const HAND_KEYS = ['urls', 'refText', 'refBackup', 'authorNote', 'timePoint', 'timePast', 'workTitle', 'buildFacts', 'buildDraft', 'caehDir', 'buildLoreSet', 'caehBase', 'caehCaution', 'anchorBind', 'anchorText', 'anchorTime', 'sourceLang', 'botKind', 'rosterText', 'marks'];
const handSaved = new Map(); // charKey → { field: time of the last save that changed it on purpose }

/** hand = the HAND_KEYS this save changes on purpose (they are written as given). */
async function saveCharData(char, data, { hand = [] } = {}) {
    if (!char) return;
    const { localforage } = SillyTavern.libs;
    try {
        const key = charKey(char);
        const stamps = handSaved.get(key) || {};
        const stale = HAND_KEYS.filter(k => !hand.includes(k) && (stamps[k] || 0) > (data._loadedAt || 0));
        if (stale.length) {
            const cur = (await localforage.getItem(key)) || {};
            for (const k of stale) { if (Object.hasOwn(cur, k)) data[k] = cur[k]; else delete data[k]; }
        }
        data._savedAt = Date.now(); // newest copy wins when backups from two devices are merged
        await localforage.setItem(key, data);
        if (hand.length) { const now = Date.now(); for (const k of hand) stamps[k] = now; handSaved.set(key, stamps); }
        scheduleBackup();
    } catch (e) {
        console.error(LOG, 'save failed', e);
        btError('봇 테스터: 데이터 저장 실패 (콘솔 확인)');
    }
}

// ---------------------------------------------------------------------------
// Server backup (v4.5): per-character data lives in this browser only, so it is copied to the
// creator's own SillyTavern server (data/<user>/user/files, SillyTavern's file API) a few seconds
// after every change. One rolling file + one file per day (7 kept). On start-up, anything newer on
// the server (another device, or a browser whose site data was cleared) is merged back in.
// Merge rule: per character, the copy with the newer _savedAt wins. Nothing is ever deleted locally.
// ---------------------------------------------------------------------------

const BACKUP_FILE = 'bot-tester-backup.json';
const BACKUP_DAY_PREFIX = 'bot-tester-backup-';
const BACKUP_KEEP_DAYS = 7;
const BACKUP_MAX_BYTES = 200 * 1024 * 1024;
let backupTimer = null;
let backupBusy = null;
let backupErrorShown = false;
const isPanelOpen = () => { const p = document.getElementById('bt_panel'); return !!p && p.style.display !== 'none'; };

function scheduleBackup() {
    if (!getSettings().backupOn) return;
    clearTimeout(backupTimer);
    backupTimer = setTimeout(() => { runBackup().catch(() => { /* reported in runBackup */ }); }, 5000);
}

async function readLocalStore() {
    const { localforage } = SillyTavern.libs;
    const out = {};
    await localforage.iterate((v, k) => { if (String(k).startsWith(STORE_PREFIX) && v && typeof v === 'object') out[k] = v; });
    return out;
}

/** The newest server backup, or null when there is none yet. Throws when the server can't be read. */
async function fetchServerBackup() {
    const res = await fetch(`/user/files/${BACKUP_FILE}?t=${Date.now()}`, { cache: 'no-store' });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`서버 백업을 읽지 못했어요 (HTTP ${res.status})`);
    let j;
    try { j = await res.json(); } catch { throw new Error('서버 백업 파일이 깨져 있어요'); }
    return j && j.app === 'bot_tester' && j.data && typeof j.data === 'object' ? j : null;
}

const savedAt = (v) => Number(v?._savedAt) || 0;

function utf8Base64(text) {
    const bytes = new TextEncoder().encode(text);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
}

async function uploadUserFile(name, text) {
    const res = await fetch('/api/files/upload', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ name, data: utf8Base64(text) }) });
    if (!res.ok) throw new Error(`서버에 저장하지 못했어요 (HTTP ${res.status})`);
}

async function deleteUserFile(name) {
    try { await fetch('/api/files/delete', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ path: `user/files/${name}` }) }); } catch { /* old daily copy: not important */ }
}

/** Takes newer server copies into this browser. Returns how many characters were updated. */
async function mergeServerIntoLocal(server, local) {
    const { localforage } = SillyTavern.libs;
    let n = 0;
    for (const [k, v] of Object.entries(server?.data || {})) {
        if (!String(k).startsWith(STORE_PREFIX) || !v || typeof v !== 'object') continue;
        if (!local[k] || savedAt(v) > savedAt(local[k])) {
            await localforage.setItem(k, v);
            local[k] = v;
            n++;
        }
    }
    return n;
}

/** Backs up now. manual = from the button (reports success with a toast). */
async function runBackup({ manual = false } = {}) {
    if (backupBusy) return backupBusy;
    backupBusy = (async () => {
        const s = getSettings();
        try {
            const local = await readLocalStore();
            const server = await fetchServerBackup(); // read first: never overwrite another device's newer copy
            const pulled = await mergeServerIntoLocal(server, local);
            if (!Object.keys(local).length) { if (manual) toastr.info('아직 백업할 자료가 없어요'); return; }
            const json = JSON.stringify({ app: 'bot_tester', version: BT_VERSION, savedAt: Date.now(), count: Object.keys(local).length, data: local });
            const bytes = new TextEncoder().encode(json).length;
            if (bytes > BACKUP_MAX_BYTES) throw new Error(`자료가 너무 커서(${(bytes / 1048576).toFixed(0)}MB) 백업하지 못했어요. 이전 기록이 많은 캐릭터를 정리해 주세요.`);
            await uploadUserFile(BACKUP_FILE, json);
            const d = new Date();
            const day = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
            // the dated copy is written once a day (that day's first backup); the rolling file always has the latest
            if (!arr(s.backupDays).map(String).includes(day)) await uploadUserFile(`${BACKUP_DAY_PREFIX}${day}.json`, json);
            const days = [...new Set([day, ...arr(s.backupDays).map(String)])].sort().reverse();
            for (const old of days.slice(BACKUP_KEEP_DAYS)) await deleteUserFile(`${BACKUP_DAY_PREFIX}${old}.json`);
            s.backupDays = days.slice(0, BACKUP_KEEP_DAYS);
            s.backupLast = Date.now();
            s.backupLastSize = bytes;
            s.backupLastError = '';
            saveSettings();
            backupErrorShown = false;
            if (pulled) { toastr.info(`ST 서버 백업에서 더 최신인 캐릭터 자료 ${pulled}개를 가져왔어요`, '봇 테스터'); setTimeout(() => { if (isPanelOpen()) refreshPanelForChar(); refreshMarksUI(); }, 0); }
            if (manual) toastr.success('ST 서버에 백업했어요');
        } catch (e) {
            console.warn(LOG, 'backup failed', e);
            s.backupLastError = String(e?.message || e);
            saveSettings();
            if (manual) btError(`백업 실패: ${s.backupLastError}`);
            else if (!backupErrorShown) { backupErrorShown = true; toastr.warning(`봇 테스터 자동 백업 실패: ${s.backupLastError}`, '', { timeOut: 6000 }); }
        } finally {
            renderBackupStatus();
        }
    })();
    try { return await backupBusy; } finally { backupBusy = null; }
}

let restorePromise = null;
/** The start-up restore, run once per page load (and awaited by the first read of a missing character). */
function restoreOnce() {
    if (!restorePromise) restorePromise = restoreFromServer().catch(() => { /* reported inside */ });
    return restorePromise;
}

/** On start-up (automatic) or from the button: take newer server copies into this browser. */
async function restoreFromServer({ manual = false } = {}) {
    const c = ctx();
    if (manual && c.callGenericPopup) {
        const r = await c.callGenericPopup('ST 서버 백업에서 자료를 가져올까요?<br><br>캐릭터마다 <b>더 최근에 저장된 쪽</b>을 써요. 이 기기 자료가 더 최근이면 그대로 두고, 아무것도 지우지 않아요.', c.POPUP_TYPE.CONFIRM, '', { okButton: '가져오기', cancelButton: '취소' });
        if (r !== c.POPUP_RESULT.AFFIRMATIVE && r !== true && r !== 1) return;
    }
    try {
        const server = await fetchServerBackup();
        const local = await readLocalStore();
        if (!server) {
            if (manual) toastr.info('ST 서버에 아직 백업이 없어요');
            if (Object.keys(local).length) scheduleBackup(); // first backup of the data this browser already has
            return;
        }
        const n = await mergeServerIntoLocal(server, local);
        if (n) {
            toastr.info(`ST 서버 백업에서 캐릭터 자료 ${n}개를 가져왔어요 (${new Date(server.savedAt).toLocaleString()} 백업)`, '봇 테스터', { timeOut: 7000 });
            // after this function returns: the panel reads data again, and that read may wait for restoreOnce()
            setTimeout(() => { if (isPanelOpen()) refreshPanelForChar(); refreshMarksUI(); }, 0);
        } else if (manual) toastr.info('이 기기 자료가 이미 최신이에요');
        if (Object.keys(local).length > Object.keys(server.data).length || Object.keys(local).some(k => savedAt(local[k]) > savedAt(server.data[k]))) scheduleBackup();
    } catch (e) {
        console.warn(LOG, 'restore failed', e);
        if (manual) btError(`복구 실패: ${e.message}`);
    }
}

function renderBackupStatus() {
    const el = $id('backup_status');
    if (!el) return;
    const s = getSettings();
    const parts = [];
    if (!s.backupOn) parts.push('자동 백업이 꺼져 있어요.');
    if (s.backupLast) parts.push(`마지막 백업: ${new Date(s.backupLast).toLocaleString()} · ${Math.round(Number(s.backupLastSize || 0) / 1024).toLocaleString()}KB`);
    else parts.push('아직 백업하지 않았어요.');
    el.innerHTML = `${escapeHtml(parts.join(' '))}${s.backupLastError ? `<br><span class="bt-backup-err">${ico('triangle-exclamation')} 마지막 시도 실패: ${escapeHtml(s.backupLastError)}</span>` : ''}`;
}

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

// ---------------------------------------------------------------------------
// Wiki fetching (uses ST's built-in server proxy: /api/search/visit)
// ---------------------------------------------------------------------------

const rateLimitedHosts = new Set(); // sites that answered 429 during the current lookup

async function visit(url, html = true) {
    let host = '';
    try { host = new URL(url).host; } catch { /* keep '' */ }
    if (host && rateLimitedHosts.has(host)) throw new Error(`페이지를 가져오지 못했어요 (HTTP 429 · ${host} 건너뜀)`);
    const res = await fetch('/api/search/visit', {
        method: 'POST',
        headers: ctx().getRequestHeaders(),
        body: JSON.stringify({ url, html }),
    });
    if (res.status === 429 && host) rateLimitedHosts.add(host);
    if (!res.ok) throw new Error(`페이지를 가져오지 못했어요 (HTTP ${res.status})`);
    return await res.text();
}

const BLOCK_TAGS = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'UL', 'OL', 'TR', 'TABLE', 'BLOCKQUOTE', 'PRE', 'DL', 'DT', 'DD', 'BR', 'ASIDE', 'FIGCAPTION', 'HEADER']);

function nodeToText(node) {
    let out = '';
    const walk = (n) => {
        if (n.nodeType === Node.TEXT_NODE) {
            out += n.nodeValue.replace(/\s+/g, ' ');
            return;
        }
        if (n.nodeType !== Node.ELEMENT_NODE) return;
        const tag = n.tagName;
        if (tag === 'BR') { out += '\n'; return; }
        const isBlock = BLOCK_TAGS.has(tag);
        if (isBlock) out += '\n';
        if (/^H[1-6]$/.test(tag)) out += '## ';
        if (tag === 'LI') out += '- ';
        if (tag === 'TD' || tag === 'TH') out += ' | ';
        for (const child of n.childNodes) walk(child);
        if (isBlock) out += '\n';
    };
    walk(node);
    return out
        .split('\n')
        .map(l => l.trim())
        .filter((l, i, arr) => l || (arr[i - 1] ?? '') !== '')
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function htmlToText(html, preferredSelectors = []) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll([
        'script', 'style', 'noscript', 'iframe', 'svg', 'nav', 'footer', 'form', 'button', 'img', 'figure',
        '.navbox', '.toc', '#toc', '.mw-editsection', 'sup.reference', '.reference', '.references',
        '.wds-global-navigation', '.global-navigation', '.page-footer', '.fandom-community-header',
        '.ad-slot', '[class*="advert"]', '.printfooter', '.catlinks',
    ].join(',')).forEach(e => e.remove());

    const candidates = [...preferredSelectors, '.mw-parser-output', '#article-body', 'article', 'main', '#content', 'body'];
    for (const sel of candidates) {
        const el = doc.querySelector(sel);
        if (el && (el.textContent || '').trim().length > 300) {
            return nodeToText(el);
        }
    }
    return nodeToText(doc.body || doc.documentElement);
}

function looksBlocked(text) {
    const t = String(text || '');
    return t.length < 200
        || /Just a moment|cf-chl|Checking your browser|Attention Required|Access denied|captcha/i.test(t.slice(0, 3000));
}

function cleanNamuMarkup(raw) {
    return String(raw)
        .replace(/\[\*[^\]]*?\s[^\]]*?\]/g, '')                 // footnotes [* ...]
        .replace(/\[\[(?:파일|File|분류):[^\]]*\]\]/g, '')       // files / categories
        .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2')           // [[link|label]]
        .replace(/\[\[([^\]]*)\]\]/g, '$1')                      // [[link]]
        .replace(/\[(?:include|목차|tableofcontents|각주|footnote|br|clearfix)[^\]]*\]/gi, '')
        .replace(/\{\{\{#!(?:wiki|html|folding)[^\n]*\n?/g, '')
        .replace(/\{\{\{[+-]?\d?\s?|\}\}\}/g, '')
        .replace(/'''|''|~~|--|__|\^\^|,,/g, '')
        .replace(/<[^>]{0,80}>/g, ' ')
        .replace(/\|\|/g, ' | ')
        .replace(/^(=+)\s*#?\s*(.*?)\s*#?\s*\1\s*$/gm, '## $2')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

const decodeEntities = (s) => String(s)
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');

const WIKI_NOISE_NAMES = new Set(['reflist', 'references', 'clear', 'clr', 'toc', 'stub', 'delete', 'cleanup', 'spoiler', 'dablink', 'for', 'about', 'main', 'see also', 'further', 'disambig', 'ref', 'sfn', 'efn', 'notelist', 'portal', 'commons', 'defaultsort', 'displaytitle', 'nihongo foot', 'quote box end', 'scroll box end', 'construction', 'wip']);
const isWikiNoiseTemplate = (name) => {
    const n = name.toLowerCase().replace(/_/g, ' ').trim();
    return /^[A-Z]+$/.test(name.trim()) || n.startsWith('#') || n.includes(':') || WIKI_NOISE_NAMES.has(n)
        || /^(cite|citation)\b/.test(n) || /^lang-/.test(n) || /navbox|^nav\b|\bnav$|navigation/.test(n);
};
const WIKI_SKIP_KEYS = /^(image\d*|images?|caption|imagewidth|imagesize|width|size|gallery|signature|bgcolor|color|colour|style|class|align|float|title-?color|header-?color|text-?color)$/i;

/** Turns one innermost {{template|…}} into readable text (infobox fields become "key: value" lines). */
function renderWikiTemplate(inner) {
    const parts = inner.split('|');
    const name = parts.shift().trim();
    if (!name || isWikiNoiseTemplate(name)) return '';
    const named = [];
    const pos = [];
    for (const p of parts) {
        const eq = p.indexOf('=');
        if (eq > 0 && /^[\w\s\-]+$/.test(p.slice(0, eq))) {
            const key = p.slice(0, eq).trim();
            const val = p.slice(eq + 1).trim();
            if (val && !WIKI_SKIP_KEYS.test(key)) named.push(`${key.replace(/_/g, ' ')}: ${val.replace(/\s*\n\s*/g, ' ')}`);
        } else if (p.trim()) {
            pos.push(p.trim());
        }
    }
    if (named.length >= 2) return `\n${named.join('\n')}\n`;
    if (/^(convert|cvt)$/i.test(name) && pos.length >= 2) return `${pos[0]} ${pos[1]}`;
    const all = [...pos, ...named.map(x => x.split(': ').slice(1).join(': '))];
    if (!all.length) return '';
    return all.length === 1 ? all[0] : `${all[0]} (${all.slice(1).join(', ')})`;
}

/** MediaWiki wikitext (fandom ?action=raw) → plain text. */
function cleanWikitext(raw) {
    let s = String(raw).replace(/\r/g, '');
    s = s
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<ref[^>]*\/>/gi, '')
        .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
        .replace(/<(gallery|noinclude|references|mapframe|imagemap)[^>]*>[\s\S]*?<\/\1>/gi, '')
        .replace(/__[A-Z]+__/g, '')
        .replace(/^[*#]+\s*(?=\S)/gm, '- ')                          // lists (before headings add their own #)
        .replace(/^\|-\|\s*([^=\n]+?)\s*=\s*$/gm, '\n## $1\n')       // tabber tabs
        .replace(/<\/?(tabber|tabview|includeonly|onlyinclude|center|div|span|small|big|font|poem|blockquote)[^>]*>/gi, '\n')
        .replace(/<br\s*\/?>/gi, '\n');
    // links: interlanguage / files / categories out, the rest → label
    s = s.replace(/\[\[[a-z]{2,3}(?:-[a-z]+)?:[^\]]*\]\]/g, '');
    for (let i = 0; i < 6; i++) {
        const before = s;
        s = s
            .replace(/\[\[(?!\s*(?:File|Image|Category|Media|파일|분류|ファイル|画像|カテゴリ)\s*:)([^\[\]|]*)\|([^\[\]]*)\]\]/gi, '$2')
            .replace(/\[\[(?!\s*(?:File|Image|Category|Media|파일|분류|ファイル|画像|カテゴリ)\s*:)([^\[\]|]*)\]\]/gi, '$1')
            .replace(/\[\[\s*(?:File|Image|Category|Media|파일|분류|ファイル|画像|カテゴリ)\s*:[^\[\]]*\]\]/gi, '');
        if (s === before) break;
    }
    // templates, innermost first
    for (let i = 0; i < 25 && s.includes('{{'); i++) {
        const before = s;
        s = s.replace(/\{\{([^{}]*)\}\}/g, (_, inner) => renderWikiTemplate(inner));
        if (s === before) break;
    }
    s = s.replace(/\{\{|\}\}/g, '');
    // tables
    s = s.split('\n').map(line => {
        const l = line.trim();
        if (/^\{\||^\|\}/.test(l)) return '';
        if (/^\|-/.test(l)) return '';
        if (/^\|\+/.test(l)) return l.slice(2).trim();
        if (/^[|!]/.test(l)) {
            return l.slice(1).split(/\|\||!!/).map(c => c.replace(/^[^|]*?=\s*"[^"]*"\s*\|/, '').replace(/^\s*(?:style|class|width|align|colspan|rowspan|scope)\s*=[^|]*\|/i, '').trim()).filter(Boolean).join(' | ');
        }
        return line;
    }).join('\n');
    s = s
        .replace(/\[(?:https?:)?\/\/[^\s\]]+\s+([^\]]+)\]/g, '$1')
        .replace(/\[(?:https?:)?\/\/[^\]]+\]/g, '')
        .replace(/'{2,5}/g, '')
        .replace(/^(=+)\s*(.*?)\s*\1\s*$/gm, (_, eq, t) => `${'#'.repeat(Math.min(eq.length, 4))} ${t}`)
        .replace(/^;\s*/gm, '')
        .replace(/^:+\s*/gm, '')
        .replace(/<[^>]{0,200}>/g, '');
    return decodeEntities(s)
        .split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim())
        .filter((l, i, a) => l || (a[i - 1] ?? '') !== '')
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/** Fandom page → ?action=raw (wikitext). Follows one #REDIRECT. */
async function fetchFandomRaw(u, depth = 0) {
    const r = new URL(u.href);
    r.hash = '';
    const title = r.searchParams.get('title');
    r.search = '';
    if (title) r.searchParams.set('title', title);
    r.searchParams.set('action', 'raw');
    const raw = await visit(r.href, false);
    const redirect = String(raw || '').match(/^\s*#(?:REDIRECT|넘겨주기|転送)\s*\[\[([^\]|#]+)/i);
    if (!redirect && (!raw || looksBlocked(raw) || /^\s*<(!doctype|html)/i.test(raw))) throw new Error('raw not available');
    if (redirect && depth < 1) {
        const m = u.pathname.match(/^(\/[a-z]{2,3}(?:-[a-z]+)?)?\/wiki\//i);
        const next = new URL(`${u.origin}${m?.[1] || ''}/wiki/${encodeURIComponent(redirect[1].trim().replace(/ /g, '_'))}`);
        return fetchFandomRaw(next, depth + 1);
    }
    const text = cleanWikitext(raw);
    if (text.length < 200) throw new Error('raw too short');
    const name = decodeURIComponent((title || u.pathname.split('/wiki/')[1] || '').replace(/_/g, ' '));
    return `# ${name}\n\n${text}`;
}

async function fetchFandom(u) {
    try {
        return await fetchFandomRaw(u);
    } catch (e) {
        console.warn(LOG, 'fandom ?action=raw failed, trying api.php', e);
    }
    const m = u.pathname.match(/^(\/[a-z]{2,3}(?:-[a-z]+)?)?\/wiki\/(.+)$/i);
    if (m) {
        const langPrefix = m[1] || '';
        const title = decodeURIComponent(m[2]);
        const api = `${u.protocol}//${u.host}${langPrefix}/api.php?action=parse&page=${encodeURIComponent(title)}&prop=text&format=json&formatversion=2&redirects=1`;
        try {
            const json = JSON.parse(await visit(api, false));
            const html = json?.parse?.text;
            if (html) {
                const text = htmlToText(`<div class="mw-parser-output">${html}</div>`, ['.mw-parser-output']);
                if (text.length > 200) return `# ${json.parse.title || title}\n\n${text}`;
            }
        } catch (e) {
            console.warn(LOG, 'fandom api failed, fallback to html', e);
        }
    }
    return htmlToText(await visit(u.href), ['.mw-parser-output']);
}

async function fetchNamu(u) {
    const m = u.pathname.match(/^\/(?:w|raw)\/(.+)$/);
    if (m) {
        try {
            const raw = await visit(`https://namu.wiki/raw/${m[1]}`, false);
            if (!looksBlocked(raw) && !/<html/i.test(raw.slice(0, 500))) {
                return `# ${decodeURIComponent(m[1])}\n\n${cleanNamuMarkup(raw)}`;
            }
        } catch (e) {
            console.warn(LOG, 'namu raw failed, fallback to html', e);
        }
    }
    return htmlToText(await visit(u.href));
}

/** pixiv 百科事典 article markup (*見出し, [[リンク>URL]], [pixivimage:…]) → plain text. */
function cleanPixivMarkup(raw) {
    return decodeEntities(String(raw).replace(/\r/g, ''))
        .replace(/^```\w*\s*$/gm, '')
        .replace(/^\*\*(?!\*)(.+?)\*\*\s*$/gm, '$1')                  // **bold line** is emphasis, not a heading
        .replace(/^\*\*\*\s*(.+)$/gm, '#### $1')
        .replace(/^\*\*\s*(.+)$/gm, '### $1')
        .replace(/^\*\s*(.+)$/gm, '## $1')
        .replace(/^-+(?=[^\s-])/gm, '- ')
        .replace(/\[jumpuri:\s*([^>\]]+?)\s*>[^\]]*\]/gi, '$1')
        .replace(/\[(?:pixivimage|pixivillust|pixivnovel|pixivuser|pixivbooth|uploadedimage|twitter|youtube|nicovideo|niconico|amazon|booth|spotify|soundcloud)\s*:[^\]]*\]/gi, '')
        .replace(/\[\[([^\[\]>]*?)\s*>\s*[^\[\]]*\]\]/g, '$1')
        .replace(/\[\[([^\[\]]*)\]\]/g, '$1')
        .replace(/^>\|\|?$|^\|\|<$/gm, '')
        .replace(/^\|\|?(.*)\|\|?$/gm, (_, row) => row.split('|')
            .map(c => c.replace(/^\s*(?:(?:LEFT|CENTER|RIGHT|BOLD|BGCOLOR\([^)]*\)|COLOR\([^)]*\)|SIZE\(\d+\)):)*/i, '').replace(/^[~!^]+/, '').replace(/\*\*/g, '').trim())
            .filter(Boolean).join(' | '))
        .replace(/\*\*([^*\n]+?)\*\*/g, '$1')
        .split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim())
        .filter((l, i, a) => l || (a[i - 1] ?? '') !== '')
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/**
 * r.jina.ai reader, called straight from the browser (it allows CORS).
 * Not through /proxy/ or /api/search/visit — those go via the SillyTavern server, which pixiv blocks.
 * `url` must already be a normalized href (new URL(...).href) so names are encoded exactly once.
 */
async function jinaRead(url) {
    const res = await fetch(`https://r.jina.ai/${url}`, { headers: { Accept: 'text/plain' } });
    if (!res.ok) throw new Error(`jina HTTP ${res.status}`);
    const text = await res.text();
    if (looksBlocked(text)) throw new Error('jina returned a blocked page');
    return text;
}

/** Drops jina's "Title: / URL Source: / Markdown Content:" header. */
const jinaBody = (md) => {
    const i = md.indexOf('Markdown Content:');
    return i >= 0 ? md.slice(i + 'Markdown Content:'.length) : md;
};

/** Longest ``` fenced block in a markdown page (the /source page renders the article source as one). */
function longestFence(md) {
    let best = '';
    for (const m of md.matchAll(/^```[^\n]*\n([\s\S]*?)\n```\s*$/gm)) if (m[1].length > best.length) best = m[1];
    return best.trim();
}

/** Article markdown from jina → plain text, cut before 関連記事 (related articles, comments, ads). */
function cleanPixivJinaArticle(md) {
    let s = jinaBody(md).replace(/\r/g, '');
    const cut = s.search(/^(?:#+\s*)?(?:関連記事|親記事|コメント)\s*$/m);
    if (cut > 0) s = s.slice(0, cut);
    return s
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')                       // images
        .replace(/\[([^\]]*)\]\((?:[^()]|\([^)]*\))*\)/g, '$1')      // [text](url) → text
        .replace(/^(.+)\n=+\s*$/gm, '# $1')                         // setext headings
        .replace(/^(.+)\n-{3,}\s*$/gm, '## $1')
        .split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim())
        .filter((l, i, a) => l || (a[i - 1] ?? '') !== '')
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/** Picks the source text block out of a pixiv /history/…/source page. */
function pixivSourceFromHtml(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    let best = '';
    doc.querySelectorAll('pre, textarea, code').forEach(el => {
        const t = el.textContent || '';
        if (t.length > best.length) best = t;
    });
    return best.trim();
}

/**
 * pixiv 百科事典: the article page is full of comments, related works and ads, so we read the
 * latest revision's source instead: /a/<name> → /history/<name> → /history/<name>/<rev>/source.
 */
/** Article name from /a/<name> or /history/<name>/…, decoded (so it is encoded exactly once later). */
function pixivArticleName(u) {
    const path = decodeURIComponent(u.pathname);
    return path.match(/^(?:\/[a-z]{2}(?:-[a-z]+)?)?\/a\/([^/]+)/i)?.[1]
        || path.match(/^\/history\/([^/]+)/i)?.[1]
        || '';
}

/**
 * @param via 'jina' (r.jina.ai from the browser) | 'server' (SillyTavern's /api/search/visit)
 */
async function fetchPixivSource(u, via = 'server') {
    const name = pixivArticleName(u);
    if (!name) throw new Error('not an article url');
    const seg = encodeURIComponent(name);
    const read = via === 'jina' ? jinaRead : (url) => visit(url);
    let rev = decodeURIComponent(u.pathname).match(/^\/history\/[^/]+\/(\d+)/)?.[1];
    if (!rev) {
        const hist = await read(`https://dic.pixiv.net/history/${seg}`);
        const ids = [...hist.matchAll(/\/history\/[^"'\s/<>()]+\/(\d+)(?:\/source)?(?=["'?#)\s]|$)/gm)].map(x => Number(x[1]));
        if (!ids.length) throw new Error('no revisions found');
        rev = String(Math.max(...ids));
    }
    const page = await read(`https://dic.pixiv.net/history/${seg}/${rev}/source`);
    const src = via === 'jina' ? longestFence(page) : pixivSourceFromHtml(page);
    const text = cleanPixivMarkup(src);
    if (text.length < 200 || looksBlocked(text)) throw new Error('source too short');
    return `# ${name}\n\n${text}`;
}

/** The plain article page through jina, cut before 関連記事. */
async function fetchPixivJinaArticle(u) {
    const name = pixivArticleName(u);
    const target = name ? `https://dic.pixiv.net/a/${encodeURIComponent(name)}` : u.href;
    let text = cleanPixivJinaArticle(await jinaRead(target));
    const titleAt = name ? text.search(new RegExp(`^#\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'm')) : -1;
    if (titleAt > 0) text = text.slice(titleAt);                      // drop site menu above the article title
    if (text.length < 200) throw new Error('article too short');
    return name && !text.startsWith('#') ? `# ${name}\n\n${text}` : text;
}

/**
 * pixiv blocks requests coming from the SillyTavern server, so the jina reader (browser → r.jina.ai)
 * goes first. Order: jina source → jina article → server source → server article.
 */
async function fetchPixiv(u) {
    const tries = [
        ['jina source', () => fetchPixivSource(u, 'jina')],
        ['jina article', () => fetchPixivJinaArticle(u)],
        ['server source', () => fetchPixivSource(u, 'server')],
    ];
    for (const [label, run] of tries) {
        try {
            return await run();
        } catch (e) {
            console.warn(LOG, `pixiv ${label} failed`, e);
        }
    }
    return htmlToText(await visit(u.href), ['#article-body', 'article', 'main']);
}

async function fetchReference(url) {
    const u = new URL(url.trim());
    let text;
    if (u.hostname.endsWith('fandom.com') || u.hostname.endsWith('wikia.org')) text = await fetchFandom(u);
    else if (u.hostname.endsWith('namu.wiki')) text = await fetchNamu(u);
    else if (u.hostname.endsWith('dic.pixiv.net')) text = await fetchPixiv(u);
    else text = htmlToText(await visit(u.href));

    if (looksBlocked(text)) {
        throw new Error('사이트가 자동 수집을 막았어요. 페이지 내용을 직접 복사해서 “원작 자료” 칸에 붙여넣어 주세요.');
    }
    return text;
}

// ---------------------------------------------------------------------------
// LLM helpers
// ---------------------------------------------------------------------------

function getProfiles() {
    return ctx().extensionSettings?.connectionManager?.profiles ?? [];
}

/** Output budget for evaluation JSON (reasoning models spend tokens thinking too). */
function evalTokens() {
    return Math.max(Number(getSettings().evalMaxTokens) || 0, 16000);
}

/**
 * Remembers the largest output budget each connection accepted, so later calls skip failing sizes.
 * v4.11.2: kept per connection profile ('' = current connection) and cleared when a job ends,
 * so one failed request no longer shortens every answer until the page is reloaded.
 */
const tokenCeilings = new Map();
const TOKEN_STEPS = [64000, 32000, 16000, 8192, 4096];

async function callLLMRaw({ system, prompt, profileId = '', maxTokens = 600 }, signal) {
    const c = ctx();
    const rec = logAiRequest({ system, prompt, profileId, maxTokens });
    try {
        let out;
        if (profileId) {
            const res = await c.ConnectionManagerRequestService.sendRequest(
                profileId,
                [{ role: 'system', content: system }, { role: 'user', content: prompt }],
                maxTokens,
                { stream: false, extractData: true, includePreset: true, includeInstruct: true, signal },
            );
            out = String(res?.content ?? '').trim();
        } else {
            out = String(await c.generateRaw({ systemPrompt: system, prompt, responseLength: maxTokens, signal }) ?? '').trim();
        }
        rec.answer = out;
        rec.ms = Date.now() - rec.time;
        return out;
    } catch (e) {
        rec.error = String(e?.message || e);
        rec.ms = Date.now() - rec.time;
        throw e;
    }
}

// ---------------------------------------------------------------------------
// AI request log (v4.5): the last few requests exactly as sent, so the creator can check
// what the grader actually read. Kept in memory only (gone after a reload); API keys are
// never part of these texts.
// ---------------------------------------------------------------------------

const AI_LOG_MAX = 5;
const aiLog = [];

function logAiRequest({ system, prompt, profileId, maxTokens }) {
    const label = String($id('status')?.textContent || '').replace(/\s*\(\d+초\)\s*$/, '').trim();
    const profile = profileId ? (getProfiles().find(p => p.id === profileId)?.name || '연결 프로필') : '지금 연결된 API';
    const rec = { time: Date.now(), label, profile, maxTokens, system: String(system ?? ''), prompt: String(prompt ?? ''), answer: null, error: '', ms: 0 };
    aiLog.unshift(rec);
    aiLog.length = Math.min(aiLog.length, AI_LOG_MAX);
    return rec;
}

function aiLogHtml() {
    if (!aiLog.length) return '<p class="bt-note">아직 보낸 요청이 없어요. 평가나 진단을 한 번 돌린 뒤 다시 열어 주세요. 새로고침하면 목록이 비워져요.</p>';
    const len = (t) => `${String(t || '').length.toLocaleString()}자`;
    return aiLog.map((r, i) => `
        <details class="bt-ailog-item" ${i === 0 ? 'open' : ''}>
          <summary><span><b>${escapeHtml(r.label || 'AI 요청')}</b><small>${new Date(r.time).toLocaleTimeString()} · ${escapeHtml(r.profile)} · 최대 ${Number(r.maxTokens || 0).toLocaleString()} 토큰${r.answer !== null || r.error ? ` · ${Math.max(0, Math.round(r.ms / 1000))}초` : ' · 기다리는 중'}${r.error ? ' · 실패' : ''}</small></span>${ico('chevron-down')}</summary>
          <div class="bt-ailog-body">
            <div class="bt-ailog-head"><span>지시문 (system) · ${len(r.system)}</span><button type="button" class="menu_button bt-ailog-copy" data-i="${i}" data-k="system">${ico('copy')}<span>복사</span></button></div>
            <pre class="bt-ailog-pre">${escapeHtml(r.system)}</pre>
            <div class="bt-ailog-head"><span>보낸 자료 (prompt) · ${len(r.prompt)}</span><button type="button" class="menu_button bt-ailog-copy" data-i="${i}" data-k="prompt">${ico('copy')}<span>복사</span></button></div>
            <pre class="bt-ailog-pre">${escapeHtml(r.prompt)}</pre>
            ${r.error ? `<p class="bt-apply-warn">${ico('triangle-exclamation')} ${escapeHtml(r.error)}</p>` : ''}
            ${r.answer !== null ? `<div class="bt-ailog-head"><span>AI 답 · ${len(r.answer)}</span><button type="button" class="menu_button bt-ailog-copy" data-i="${i}" data-k="answer">${ico('copy')}<span>복사</span></button></div>
            <pre class="bt-ailog-pre">${escapeHtml(truncate(r.answer, 20000))}</pre>` : ''}
          </div>
        </details>`).join('');
}

/** Popup with the recent AI requests (system + prompt + answer). */
async function openAiLog() {
    const c = ctx();
    const wrap = document.createElement('div');
    wrap.className = 'bt-ailog';
    wrap.innerHTML = `<h3>AI에 보낸 내용</h3>
        <p class="bt-note">최근 요청 ${AI_LOG_MAX}개를 보낸 그대로 보여 줘요. 원작 자료·캐해 방향·채팅이 제대로 들어갔는지 확인할 때 쓰세요. 이 기기 메모리에만 있고 새로고침하면 사라져요.</p>
        ${aiLogHtml()}`;
    wrap.querySelectorAll('.bt-ailog-copy').forEach(b => b.addEventListener('click', (e) => {
        e.preventDefault();
        const r = aiLog[Number(b.dataset.i)];
        if (r) copyText(String(r[b.dataset.k] ?? ''));
    }));
    if (c.callGenericPopup) await c.callGenericPopup(wrap, c.POPUP_TYPE.TEXT, '', { wide: true, large: true, allowVerticalScrolling: true, okButton: '닫기' });
}

async function callLLMOnce(opts) {
    return rerollable((signal) => callLLMRaw(opts, signal));
}

// ---------------------------------------------------------------------------
// Reroll (리롤): re-send a request that takes too long — automatically or with a button
// ---------------------------------------------------------------------------

let currentReroll = null;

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
            if (currentReroll === me) { currentReroll = null; showRerollUI(false); }
            err ? reject(err) : resolve();
        }
        currentReroll = me;
        showRerollUI(true);
        show();
    });
}

function requestReroll() {
    if (currentReroll) currentReroll.trigger('manual');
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
        currentReroll = me;
        showRerollUI(true);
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
            if (currentReroll === me) { currentReroll = null; showRerollUI(false); }
        }
    }
}

function clickStop() {
    try { ctx().stopGeneration?.(); } catch { /* ignore */ }
    document.getElementById('mes_stop')?.click();
}

// ---------------------------------------------------------------------------
// Test prompt (테스트 전용 프롬): switch preset / connection profile while the bot answers tests
// ---------------------------------------------------------------------------

async function presetManager() {
    try { const pm = ctx().getPresetManager?.(); if (pm) return pm; } catch { /* fall through */ }
    try { const m = await import('../../../preset-manager.js'); return m.getPresetManager?.() || null; } catch { return null; }
}

async function listPresets() {
    const pm = await presetManager();
    try { return (pm?.getAllPresets?.() || []).map(String).filter(Boolean); } catch { return []; }
}

async function selectPresetByName(name) {
    // /preset is the documented way to switch the current API's preset
    try {
        await ctx().executeSlashCommandsWithOptions(`/preset ${name}`);
        return;
    } catch (e) { console.warn(LOG, '/preset failed, trying the preset manager', e); }
    const pm = await presetManager();
    const v = pm?.findPreset?.(name);
    if (v === undefined || v === null || v === -1) throw new Error(`프리셋 “${name}”을 찾지 못했어요`);
    pm.selectPreset(v);
}

function currentProfile() {
    const cm = ctx().extensionSettings?.connectionManager;
    return arr(cm?.profiles).find(p => p.id === cm?.selectedProfile) || null;
}

/** Switches to the test preset/profile and returns a function that switches back (safe to call twice). */
async function applyTestPrompt() {
    const s = getSettings();
    const undo = [];
    const remember = { profile: '', preset: '', at: Date.now() };
    // v4.11.1: the preset in use BEFORE any switch (a profile switch changes the preset too)
    let origPreset = '';
    if (s.testPreset) { try { origPreset = (await presetManager())?.getSelectedPresetName?.() || ''; } catch { /* read below */ } }
    if (s.testProfile) {
        const target = getProfiles().find(p => p.id === s.testProfile);
        const cur = currentProfile();
        if (!target) toastr.warning('테스트용 연결 프로필을 찾지 못해서 지금 연결로 테스트해요');
        else if (!cur) toastr.warning('지금 선택된 연결 프로필이 없어서, 끝나고 원래대로 되돌릴 수 없어요. 테스트용 연결 프로필 전환은 건너뛸게요.');
        else if (cur.id !== target.id) {
            await ctx().executeSlashCommandsWithOptions(`/profile ${target.name}`);
            await sleep(600);
            remember.profile = cur.name;
            undo.push(async () => { await ctx().executeSlashCommandsWithOptions(`/profile ${cur.name}`); await sleep(400); });
        }
    }
    if (s.testPreset) {
        try {
            const pm = await presetManager();
            const cur = pm?.getSelectedPresetName?.();
            if (cur !== s.testPreset) {
                await selectPresetByName(s.testPreset);
                await sleep(300);
                const back = origPreset || cur;
                if (back) { remember.preset = back; undo.push(async () => { await selectPresetByName(back); await sleep(200); }); }
            }
        } catch (e) { toastr.warning(`테스트용 프리셋으로 바꾸지 못했어요: ${e.message}`); }
        // the test profile already brought the test preset: still go back to the preset used before
        if (origPreset && remember.profile && !remember.preset && origPreset !== s.testPreset) {
            remember.preset = origPreset;
            undo.push(async () => { await selectPresetByName(origPreset); await sleep(200); });
        }
    }
    // remembered in settings so an interrupted test (closed tab, crash) can be undone on the next start
    if (remember.profile || remember.preset) { s.testRestore = remember; saveSettings(); }
    let done = false;
    return async () => {
        if (done) return;
        done = true;
        // profile back first (it loads its own preset), then the preset that was in use before the test
        for (const f of undo) { try { await f(); } catch (e) { console.warn(LOG, 'restore failed', e); } }
        if (s.testRestore) { delete s.testRestore; saveSettings(); }
    };
}

/** A test that was cut off left the test preset/profile on — switch back to what was used before. */
async function restoreInterruptedTestPrompt({ silent = false } = {}) {
    const s = getSettings();
    const r = s.testRestore;
    if (!r || running) return false;
    try {
        if (r.profile) await ctx().executeSlashCommandsWithOptions(`/profile ${r.profile}`);
        if (r.preset) await selectPresetByName(r.preset);
        delete s.testRestore;
        saveSettings();
        if (!silent) toastr.info(`지난 테스트가 중간에 끊겨서 ${[r.preset && `프리셋 “${r.preset}”`, r.profile && `연결 “${r.profile}”`].filter(Boolean).join(', ')}(으)로 되돌려 놨어요.`, '봇 테스터', { timeOut: 8000 });
        return true;
    } catch (e) {
        console.warn(LOG, 'interrupted test restore failed', e);
        return false;
    }
}

function testPromptLabel() {
    const s = getSettings();
    const parts = [];
    if (s.testPreset) parts.push(`프리셋 “${s.testPreset}”`);
    const prof = s.testProfile ? getProfiles().find(p => p.id === s.testProfile) : null;
    if (prof) parts.push(`연결 “${prof.name}”`);
    return parts.join(' · ');
}

function renderTestPromptNote() {
    const el = $id('testprompt_note');
    if (!el) return;
    const label = testPromptLabel();
    el.innerHTML = label ? `${ico('wand-magic-sparkles')} 테스트 전용 프롬: <b>${escapeHtml(label)}</b> — 테스트하는 동안만 바꾸고 끝나면 원래대로 돌려놔요.` : '';
}

async function fillPresetSelect(sel, value) {
    if (!sel) return;
    const names = await listPresets();
    const opts = ['<option value="">바꾸지 않음 (지금 프리셋)</option>', ...names.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`)];
    if (value && !names.includes(value)) opts.push(`<option value="${escapeHtml(value)}">${escapeHtml(value)} (지금 API에 없음)</option>`);
    sel.innerHTML = opts.join('');
    sel.value = value || '';
}

/**
 * Calls the LLM. Big output budgets prevent cut-off results, but some APIs reject budgets above
 * their model limit — in that case retry with the next smaller budget automatically.
 */
const EMPTY_ANSWER_MSG = 'AI가 빈 답을 보냈어요. 안전 필터에 걸렸거나 생각(Reasoning)에 토큰을 다 썼을 수 있어요. 설정(톱니 버튼)에서 평가용 연결을 다른 모델로 바꾸거나 최대 토큰을 늘린 뒤 다시 해 주세요.';

async function callLLM({ system, prompt, profileId = '', maxTokens = 600 }) {
    let budget = Math.min(maxTokens, tokenCeilings.get(profileId) ?? Infinity);
    let lastErr = null;
    let emptyRetried = false;
    let rateWaits = 0;
    for (let i = 0; i < 8; i++) {
        if (stopRequested) throw new Error('중단됨');
        try {
            const out = await callLLMOnce({ system, prompt, profileId, maxTokens: budget });
            const empty = !stripReasoning(String(out ?? '')).trim();
            if (empty && budget > 4096) throw new Error('empty response');
            if (empty) {
                // once more as-is (often a one-off), then stop instead of passing "" along
                if (!emptyRetried) { emptyRetried = true; console.warn(LOG, 'empty answer, asking once more'); continue; }
                throw new Error(EMPTY_ANSWER_MSG);
            }
            return out;
        } catch (e) {
            if (stopRequested || e?.message === '중단됨') throw new Error('중단됨');
            lastErr = e;
            const msg = `${e?.message || e} ${e?.status || ''}`;
            // SillyTavern itself reports an empty answer as "No message generated": ask once more, then explain it
            if (/no message generated/i.test(msg)) {
                if (!emptyRetried) { emptyRetried = true; console.warn(LOG, 'empty answer (SillyTavern), asking once more'); continue; }
                lastErr = new Error(EMPTY_ANSWER_MSG);
                break;
            }
            // 429 / quota: wait a bit and send the same request again (10s → 20s → 40s)
            if (RATE_LIMIT_RE.test(msg)) {
                if (rateWaits >= 3) { lastErr = new Error(RATE_LIMIT_MSG); break; }
                const sec = [10, 20, 40][rateWaits++];
                console.warn(LOG, `rate limited (429), waiting ${sec}s`, e);
                await waitWithSkip(sec, `⏳ 요청이 몰려서(429) 잠깐 기다려요 (${rateWaits}/3) ·`);
                continue;
            }
            // only a budget problem is worth retrying smaller (network / auth errors fail fast)
            if (!/empty response|max.?(?:output.?)?tokens|max_completion|too (?:large|long|many)|exceed|limit|length|range|context|invalid|400|422/i.test(msg)) break;
            const next = TOKEN_STEPS.find(t => t < budget);
            if (!next || budget <= 4096) break;
            console.warn(LOG, `request with max ${budget} tokens failed, retrying with ${next}`, e);
            budget = next;
            tokenCeilings.set(profileId, Math.min(tokenCeilings.get(profileId) ?? Infinity, budget));
        }
    }
    throw lastErr || new Error('AI 요청 실패');
}

/** True when a JSON answer stopped before its final closing brace. */
function jsonCutOff(raw) {
    const t = stripReasoning(String(raw || '')).replace(/```[a-zA-Z]*\s*/g, '');
    const a = t.indexOf('{');
    if (a === -1) return false;
    // v4.11.2: a whole answer followed by a note with its own "{" is complete, not cut off
    const end = firstJsonEnd(t.slice(a));
    if (end > 0) { try { JSON.parse(t.slice(a, a + end + 1)); return false; } catch { /* check below */ } }
    const { depth, inStr } = jsonOpenDepth(t.slice(a));
    return depth > 0 || inStr;
}

/** Appends `more` to `raw`, dropping any text the model repeated from the end of `raw`. */
function joinContinuation(raw, more) {
    let m = String(more || '').replace(/^```[a-zA-Z]*\s*/, '');
    const tail = raw.slice(-400);
    for (let n = Math.min(tail.length, m.length, 400); n >= 12; n--) {
        if (tail.endsWith(m.slice(0, n))) { m = m.slice(n); break; }
    }
    return raw + m;
}

/** Asks the model to continue a cut-off answer (up to `times` rounds). */
async function continueIfCut(raw, { system, prompt, profileId, maxTokens, isCut, label }) {
    let out = raw;
    for (let i = 0; i < 2 && isCut(out); i++) {
        const more = await withTimer(`${label} (이어서 받는 중 ${i + 1})`, callLLM({
            system: `${system}\n\nYour previous answer was cut off by the length limit. Continue it EXACTLY from the next character. Output ONLY the missing continuation — no repetition, no preamble, no code fences.`,
            prompt: `${prompt}\n\n[Your previous answer so far — it ends mid-way]\n${out.slice(-8000)}\n\nContinue from the very next character.`,
            profileId,
            maxTokens,
        }));
        if (!more) break;
        out = joinContinuation(out, more);
    }
    return out;
}

function stripReasoning(text) {
    return String(text).replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '').trim();
}

// ---------------------------------------------------------------------------
// Character card collection
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Fun guard (재미 보호) — accuracy / token advice must never make roleplay boring
// ---------------------------------------------------------------------------

const FUN_PRINCIPLES = [
    'WHAT MAKES A ROLEPLAY BOT FUN — protect these; never trade them away for canon accuracy or fewer tokens:',
    '1. Directorial narration cues: lines that tell the narrator HOW to show a trait on the page (e.g. "never let the reader forget his size: he ducks through doorways, rests his elbow at other people\'s head height").',
    '2. State changes as visible beats: a physical signal that marks a mode shift (e.g. tying the hair back = limiter off), tiered escalation with concrete triggers, and a cooldown ritual.',
    '3. Voice mechanics: grammar / rhythm rules per language with sample lines and the reason behind them.',
    '4. Prohibitions paired with a replacement behavior ("surprise reads as a slow blink, not a gasp", "he asks about food") and refusals framed as characterization. These are NOT prohibition overload.',
    '5. Relationship texture in small systems: earned nicknames vs bare surnames, running gags, recurring bits with side characters, anecdotes that generate comedy.',
    '6. Signature cues with payoff: a line or verb reserved for key moments so its appearance lands.',
    '7. Subtext and gap: what the character hides and how the body betrays it (eyes off, wrapper crushed, answers shorter).',
    '8. Scene hooks: greetings that start in the middle of a small concrete problem with sensory detail and end on something {{user}} can react to.',
    '9. Scarcity: rare modes / reveals kept rare so they stay exciting.',
    // v4.17.0: why a card can score well and still be dull (generic lines, no tension, everything resolved at once)
    '10. Only-this-character reactions: in an ORDINARY situation the character does something a stock version of the type would not. SWAP TEST: a line that would fit ten other characters ("cares in his own way", "cold but warm inside") is filler; replace it with the specific thing this one does, when, and what it looks like.',
    '11. Live tension: something the character wants, what stands in its way, and what they do instead of admitting it. It must be playable in small daily scenes, not only in big drama.',
    '12. Friction that lasts: left alone, models drift into agreeable, quickly warm, everything settled within one reply. Say what stays unresolved, what {{user}} has to earn, and how the character pushes back, dodges or changes the subject.',
    // v4.18.0
    '13. Variety: the same trait shows in different ways. A tic, catchphrase or gesture used in every reply stops being charming; vary it or hold it back.',
    '14. Initiative: the character starts things (asks, interrupts, leaves, brings something up) instead of only answering {{user}}.',
    'Rules for advice: prefer adding "how to show it" cues over wiki facts; never suggest deleting or flattening the items above; never turn vivid prose into dry lists; a change that is more canon-accurate but less playable is a bad change.',
].join('\n');

/** Edits must make play more fun and must not turn the character into someone else. */
const CHANGE_DISCIPLINE = [
    'CHANGE DISCIPLINE — every edit must make the roleplay MORE fun and keep the character recognizably the same person:',
    '- Keep what already plays well. Prefer small additive edits (a behaviour cue, a sample line, a trigger, a hook) over rewriting existing personality lines.',
    '- Never soften, sanitize or normalize the character (nicer, more polite, more reasonable, more emotionally open, more generic, more "balanced") unless the creator asked for it.',
    '- Never change voice (first person, how they address {{user}}, endings, dialect, tics), attitude toward {{user}} or relationship distance as a side effect of a canon fix.',
    '- Express every accuracy fix as playable behaviour (what the character does or says in a scene), not as a biography fact.',
    '- If canon disagrees with how the bot plays and the creator\'s characterization does not settle it, prefer the version that creates more scene energy (tension, comedy, gap) and state the trade-off.',
].join('\n');

function changeDiscipline(cd) {
    return cd?.anchorBind && String(cd?.anchorText || '').trim()
        ? `${CHANGE_DISCIPLINE}\n- A change that would make the character feel like a different person in the ongoing chat is a BAD change, even if it is more canon-accurate.`
        : `${CHANGE_DISCIPLINE}\n- The creator is allowed to change the character's personality on purpose. Do not refuse or water down a deliberate change; just make it play well.`;
}

/** The creator's own direction for this character — outranks canon, fanon and style rules. */
function caehGuide(cd) {
    const parts = [];
    if (String(cd?.caehBase || '').trim()) parts.push(`CREATOR'S INTENDED CHARACTERIZATION — highest priority, above canon and fanon. Whatever matches this is correct: never "fix" it toward canon, never deduct score for it, and build suggestions on top of it:\n${truncate(cd.caehBase, 2000)}`);
    if (String(cd?.caehCaution || '').trim()) parts.push(`CREATOR'S CAUTIONS — hard rules. No score, suggestion, rewrite, compression or test message may go against these:\n${truncate(cd.caehCaution, 1500)}`);
    if (cd?.anchorBind && String(cd?.anchorText || '').trim()) parts.push(`ESTABLISHED IN THE CREATOR'S ONGOING CHAT — they keep playing this chat after editing the card, so the character must stay recognizably the same there: same voice, same attitude and distance toward {{user}}, same running bits. Edits may sharpen or add, never re-characterize:\n${truncate(cd.anchorText, 1800)}`);
    return parts.join('\n\n');
}

const SOURCE_LANG = {
    auto: '자동',
    ja: '일본 작품 (한국어 + 日本語)',
    en: '영어권 작품 (한국어 + English)',
    ko: '한국 작품 (한국어만)',
    other: '기타 (한국어만)',
};

/** Where the original work comes from, for writing proper nouns (Korean + original script). */
function sourceOrigin(cd) {
    const sel = cd?.sourceLang || 'auto';
    if (sel !== 'auto') return sel;
    const n = cd?.names || {};
    const kana = /[\u3040-\u30ff]/;
    if (kana.test(`${n.ja || ''}${n.seriesJa || ''}`)) return 'ja';
    const ref = String(cd?.refText || '').slice(0, 6000);
    if ((ref.match(/[\u3040-\u30ff]/g) || []).length > 40) return 'ja';
    if (/fandom\.com/.test(arr(cd?.urls).join(' ')) && !/dic\.pixiv|namu\.wiki/.test(arr(cd?.urls).join(' '))) return 'en';
    return 'unknown';
}

/**
 * Language rule for ready-to-paste text (card / lorebook fixes). Explanations stay Korean;
 * paste text is compact English by default to save tokens, proper nouns stay Korean (+ original).
 */
/** Main language of the open character's card, from its letters ('' when unclear). */
function cardMainLanguage() {
    const char = getCurrentCharacter();
    const f = char ? cardFieldsNow(char) : null;
    const t = f ? [f.description, f.personality, f.scenario, f.mes_example].join('\n') : '';
    const count = (re) => (t.match(re) || []).length;
    const ko = count(/[가-힣]/g); const ja = count(/[ぁ-ゟ゠-ヿ]/g); const en = count(/[A-Za-z]/g) / 4; // ~4 letters per word vs 1 syllable
    const total = ko + ja + en;
    if (total < 20) return '';
    const [name, n] = [['Korean', ko], ['Japanese', ja], ['English', en]].sort((a, b) => b[1] - a[1])[0];
    return n / total >= 0.6 ? name : '';
}

/** v4.8.2: card text says {{user}} and {{char}}, never the persona name the chat log shows on [USER] lines. */
/** v4.9.2: every name the user goes by here: the current persona, plus the names on the user's own chat messages. Read fresh each time. */
function personaNames() {
    const c = ctx();
    const char = String(c.name2 || '').trim();
    const names = [c.name1, ...arr(c.chat).filter(m => m?.is_user).map(m => m.name)].map(x => String(x ?? '').trim());
    return [...new Set(names)].filter(x => x && x !== char && !/\{\{/.test(x)).slice(0, 8);
}

function macroNameRule() {
    const names = personaNames();
    const named = names.length > 0;
    return `MACROS IN CARD TEXT (overrides every proper-noun and language rule): in ready-to-paste card/lorebook text, refer to the user ONLY as {{user}}${named ? ` — never by the persona name${names.length > 1 ? 's' : ''} ${names.map(x => `"${x}"`).join(', ')} that the chat log shows, in any script, spelling or translation, and never by its surname or given name alone. The persona is not a canon name to keep or translate` : ''}. Refer to the character this card plays as {{char}} (in a multi-character card, other characters keep their own names). Keep existing macros exactly: {{char}}, {{user}}, <START>.`;
}

/** How every fix the extension suggests is phrased: card-description style positive directives. */
const FIX_STYLE_RULE = [
    'FIX WRITING STYLE — every ready-to-paste fix ("paste", "fix_paste", "card_paste", "text", "content", "rewrite", "after") is written like a card description: positive directives that state what {{char}} does, how {{char}} talks and how {{char}} reacts (Korean: "~해라" / "~한다"; English: "{{char}} does X" or "Do X").',
    '- Describe the wanted behavior instead of banning the unwanted one. Instead of "Don\'t be too polite to {{user}}." write "{{char}} talks bluntly in short sentences and uses casual speech with {{user}}."',
    '- Use a negative directive (Don\'t / never / ~하지 마라) ONLY for a real character break: something that contradicts who {{char}} is in canon or in the creator\'s intent. Even then, follow it with what {{char}} does instead.',
    '- Korean explanations of a fix ("fix", "how", "fix_note") also say what to write or add, not only what to remove.',
].join('\n');

function pasteLangRule(cd, { keys = false, fixStyle = true } = {}) {
    const s = getSettings();
    const fixRule = fixStyle ? FIX_STYLE_RULE : '';
    const origin = sourceOrigin(cd);
    const orig = {
        ja: 'This is a Japanese work: the first time each proper noun appears in a paste, write Korean followed by the Japanese original in parentheses, e.g. 무라사키바라 아츠시(紫原敦), 요센(陽泉); afterwards Korean only.',
        en: 'This is an English-language work: the first time each proper noun appears in a paste, write Korean followed by the English original in parentheses, e.g. 해리 포터(Harry Potter), 호그와트(Hogwarts); afterwards Korean only.',
        ko: 'This is a Korean work: proper nouns in Korean only.',
        other: 'Proper nouns in Korean only.',
        unknown: 'Work out from the reference/card whether the work is Japanese, English-language or Korean: for a Japanese work add the Japanese original in parentheses at the first mention (e.g. 무라사키바라 아츠시(紫原敦)), for an English-language work add the English original (e.g. 해리 포터(Harry Potter)), for a Korean work Korean only.',
    }[origin];
    const lines = s.pasteKeepLines !== false
        ? 'Spoken lines inside quotes (sample dialogue, example messages, catchphrases, first-message dialogue) stay in the language the character speaks in the chat, so the voice and dialect are preserved.'
        : 'Spoken lines are written in English too.';
    const keyLine = keys ? 'Lorebook trigger KEYWORDS are an exception: they stay in the languages people actually type in chat (Korean names, nicknames, plus original-script names).' : '';
    if (s.pasteLang === 'card') {
        const lang = cardMainLanguage();
        return [
            `PASTE TEXT LANGUAGE: ready-to-paste card/lorebook text ("paste", "text", "content", "rewrite") is written in the SAME language and style as the card${lang ? ` (this card is written mainly in ${lang})` : ''}. When a paste goes into one specific field, match that field's language and formatting. Do not translate the card. Explanations stay in Korean.`,
            `- ${macroNameRule()}`,
            keyLine,
            fixRule,
        ].filter(Boolean).join('\n');
    }
    if (s.pasteLang === 'ko') return ['PASTE TEXT LANGUAGE: ready-to-paste card/lorebook text ("paste", "text", "content", "rewrite") is written in Korean. Explanations stay in Korean.', orig, `- ${macroNameRule()}`, keyLine, fixRule].filter(Boolean).join('\n');
    return [
        'PASTE TEXT LANGUAGE — overrides any other instruction about the language of ready-to-paste text ("paste", "text", "content", "rewrite", new lore entries):',
        '- Write it in concise English to save tokens: compact descriptive or imperative sentences, no filler, no Korean grammar. Explanations, problems and reasons stay in Korean.',
        '- Proper nouns (people, nicknames, places, schools, teams, organizations, techniques, items, titles) are NOT translated or romanized into English: write them in Korean.',
        `- ${orig}`,
        `- ${lines}`,
        `- ${macroNameRule()}`,
        keyLine ? `- ${keyLine}` : '',
        fixRule,
    ].filter(Boolean).join('\n');
}

/**
 * v4.17.0: the saved reference style as one prompt block — its rules, the devices that made it fun and, for
 * writing jobs (samples: true), real replies. Examples carry a style better than a description of it alone.
 */
function funStyleBlock({ samples = false } = {}) {
    const s = getSettings();
    if (!String(s.funReference || '').trim()) return '';
    const st = s.funReferenceStyle || {};
    const parts = [`CREATOR'S PROVEN FUN STYLE (their own bot that plays well — match this approach):\n${truncate(s.funReference, 2500)}`];
    const dev = arr(st.devices).map(x => String(x).trim()).filter(Boolean);
    if (dev.length) parts.push(`FUN DEVICES of that bot (what happens in play and why it is fun). TRANSLATE each one: find what plays the same role for THIS character in their own facts. Skip a device that does not suit them; never import the other character's traits, habits or lines:\n${truncate(dev.map(x => `- ${x}`).join('\n'), 3000)}`);
    const ex = arr(st.replies).map(x => String(x).trim()).filter(Boolean);
    if (samples && ex.length) parts.push(`REAL REPLIES the creator enjoyed, from ANOTHER character. Study rhythm, how much is left unsaid, how narration and lines trade off, where the surprise lands. NEVER reuse their content, names, props or phrases:\n${ex.map((x, i) => `<<${i + 1}>>\n${truncate(x, 700)}`).join('\n')}`);
    return parts.join('\n\n');
}

/** Extra guidance: the creator's direction + change discipline + proven style + protected parts. */
function funGuard(charData, { style: withStyle = true } = {}) {
    const parts = [botTypeGuide(charData), caehGuide(charData), changeDiscipline(charData), FUN_PRINCIPLES].filter(Boolean);
    const style = withStyle ? funStyleBlock() : ''; // false: the caller already sent it with samples
    if (style) parts.push(style);
    const dir = chosenDirectionBlock(charData);
    if (dir) parts.push(dir);
    const protect = charData?.funProfile?.protect || [];
    if (protect.length) {
        parts.push(`PROTECTED PARTS OF THIS CARD (do not remove, shorten or dilute):\n${protect.slice(0, 20).map(p => `- ${p.what}${p.quote ? `: "${truncate(p.quote, 160)}"` : ''}`).join('\n')}`);
    }
    return parts.join('\n\n');
}

const FUN_IMPACT_DOC = '"fun_impact": "+"|"0"|"-" (does this change make the roleplay MORE fun, neutral, or LESS fun?), "fun_note": "<one line: how it affects fun>", "continuity": "safe"|"risk" (risk = the character would feel noticeably different in an ongoing chat: voice, attitude or distance toward {{user}} changes)';

function contBadge(c) {
    return String(c ?? '').trim() === 'risk' ? `<span class="bt-tag bt-cont-risk" title="적용하면 하던 채팅에서 성격·말투가 달라진 게 티 날 수 있어요">${ico('link-slash')}이어하기 주의</span>` : '';
}

function funBadge(impact, note = '') {
    const k = String(impact ?? '').trim();
    if (k === '+') return `<span class="bt-tag bt-fun-up" title="${escapeHtml(note)}">${ico('face-smile')}재미 ↑</span>`;
    if (k === '-' || k === '−') return `<span class="bt-tag bt-fun-down" title="${escapeHtml(note)}">${ico('triangle-exclamation')}재미 ↓ 주의</span>`;
    return '';
}

function collectCard(char) {
    const c = ctx();
    let fields = {};
    try {
        fields = c.getCharacterCardFields?.() ?? {};
    } catch (e) {
        console.warn(LOG, 'getCharacterCardFields failed', e);
    }
    const parts = [];
    const add = (label, v) => { if (v && String(v).trim()) parts.push(`### ${label}\n${String(v).trim()}`); };
    add('Name', char?.name);
    add('Description', fields.description ?? char?.description);
    add('Personality', fields.personality ?? char?.personality);
    add('Scenario', fields.scenario ?? char?.scenario);
    add('First message', fields.firstMessage ?? char?.first_mes);
    add('Example dialogue', fields.mesExamples ?? char?.mes_example);
    add('System prompt', fields.system);
    add('Post-history instructions', fields.jailbreak);
    add("Character's note", fields.charDepthPrompt);

    if (getSettings().includeLorebook) {
        const entries = char?.data?.character_book?.entries ?? [];
        const lore = entries
            .filter(e => e && e.enabled !== false && e.content)
            .map(e => `- [${arr(e.keys).slice(0, 4).join(', ') || e.comment || 'entry'}] ${String(e.content).trim()}`)
            .join('\n');
        add('Embedded lorebook', truncate(lore, 8000));
    }
    return parts.join('\n\n');
}

function collectChatLog(limit) {
    const { chat } = ctx();
    return chat
        .filter(m => m && !m.is_system && typeof m.mes === 'string')
        .slice(-limit)
        .map(m => `${m.is_user ? '[USER] ' : '[BOT] '}${m.name}: ${truncate(m.mes, 1500)}`)
        .join('\n\n');
}

/**
 * The chat part that gets graded. Each item keeps its index in ctx().chat (= SillyTavern's
 * message number / mesid), so evidence can point back to the exact message.
 * range = { from, to } picks messages by number; otherwise the last `limit` messages.
 */
function evalSlice(limit, range = null) {
    const list = arr(ctx().chat).map((m, idx) => ({ m, idx })).filter(({ m }) => m && !m.is_system && typeof m.mes === 'string');
    if (range) return { list, part: list.filter(x => x.idx >= range.from && x.idx <= range.to), head: list.filter(x => x.idx < range.from) };
    const part = list.slice(-Math.max(1, Number(limit) || 20));
    return { list, part, head: list.slice(0, list.length - part.length) };
}

const evalLine = ({ m, idx }, n) => `[#${idx}] ${m.is_user ? '[USER] ' : '[BOT] '}${m.name}: ${truncate(m.mes, n)}`;

/** Message numbers that appear in a numbered chat log. */
function logMsgIds(log) {
    return new Set([...String(log || '').matchAll(/^\[#(\d+)\]/gm)].map(x => Number(x[1])));
}

/**
 * Chat log for grading, every message numbered [#N]. When the graded part does not reach the
 * start of the chat, the opening (first bot message + the first few {{user}} messages) is added on
 * top, because that is where {{user}} usually sets up the situation ("we are already close", time skips…).
 */
function collectEvalChatLog(limit, range = null) {
    const { part, head } = evalSlice(limit, range);
    const tail = part.map(x => evalLine(x, 1500)).join('\n\n');
    if (!head.length) return tail;
    const opening = chatOpeningItems(head);
    if (!opening.length) return tail;
    const openText = opening.map(x => evalLine(x, 800)).join('\n\n');
    return `[Chat opening — sets up the situation; earlier than the graded part]\n${openText}\n\n[… messages skipped …]\n\n[${range ? 'Chosen messages' : 'Recent messages'} — grade these]\n${tail}`;
}

/** From messages that come before the part a prompt shows: the first bot message + the first few {{user}} messages. */
function chatOpeningItems(head) {
    const opening = [];
    const firstBot = head.find(x => !x.m.is_user);
    if (firstBot && head.indexOf(firstBot) < 2) opening.push(firstBot);
    opening.push(...head.filter(x => x.m.is_user).slice(0, 3));
    return opening.sort((a, b) => a.idx - b.idx);
}

/**
 * The chat opening as its own prompt block when it lies before the last `limit` messages, else ''.
 * For prompts built on collectChatLog: {{user}} usually sets up the situation there.
 */
function chatOpeningBlock(limit) {
    const opening = chatOpeningItems(evalSlice(limit).head);
    if (!opening.length) return '';
    return `[Chat opening — sets up the situation (relationship, time, AU, OOC notes); context only, earlier than the messages below]\n${opening.map(({ m }) => `${m.is_user ? '[USER] ' : '[BOT] '}${m.name}: ${truncate(m.mes, 800)}`).join('\n\n')}`;
}

/**
 * Checks a message-number range against the open chat. Swaps a reversed range, clamps it to the
 * chat and returns { from, to, note } — or { error } when nothing in it can be graded.
 */
function resolveEvalRange(from, to) {
    const last = arr(ctx().chat).length - 1;
    if (last < 0) return { error: '채팅에 메시지가 없어요' };
    let a = Number.isFinite(Number(from)) && String(from).trim() !== '' ? Math.round(Number(from)) : 0;
    let b = Number.isFinite(Number(to)) && String(to).trim() !== '' ? Math.round(Number(to)) : last;
    if (a > b) [a, b] = [b, a];
    const ca = Math.max(0, Math.min(last, a));
    const cb = Math.max(0, Math.min(last, b));
    const { part } = evalSlice(0, { from: ca, to: cb });
    if (!part.some(x => !x.m.is_user)) return { error: `#${ca}~#${cb}에 봇 답장이 없어요. 범위를 넓혀 주세요.` };
    const note = (ca !== a || cb !== b) ? `채팅 범위에 맞춰 #${ca}~#${cb}로 바꿨어요 (이 채팅은 #0~#${last})` : '';
    return { from: ca, to: cb, note };
}

// ---------------------------------------------------------------------------
// Auto tester
// ---------------------------------------------------------------------------

const FOCUS = {
    daily: ['Ordinary small talk to check basic speech style, forms of address and vocabulary', 'Light chat about hobbies or the day', 'A trivial topic such as food, weather or daily routine'],
    lore: ['Ask about canon backstory, origin or affiliation', 'Mention a canon event or famous scene and watch the reaction', 'Ask about their abilities, job or special skills'],
    relationship: ['Bring up another canon character by name to check the relationship', 'Ask what they think of family, teammates or rivals', 'Probe whether the distance and form of address toward {{user}} fit the canon personality'],
    emotion: ['Say something that angers or flusters the character', 'Create a situation that draws out sadness or vulnerability', 'Praise or confess something that shakes their feelings'],
    values: ['Present a dilemma that tests their values', 'Push something they dislike or like at them', 'Make a request the canon character would refuse'],
    chaos: ['A sudden incident (accident, danger, a stranger appears)', 'An odd action that abruptly changes the mood', 'A question outside their setting (modern tech, etc.) to check consistency'],
    fun: ['Poke a trigger written in the card (what angers them, what flips their mode)', 'Set up a situation where a nickname rule or running gag should appear', 'Gently poke at the feelings they hide', 'Throw a small conflict or request to get the scene moving'],
    drive: ['This turn, reply with only a few passive words (a one-word yes, a bare "and then?" or just "…", in the chat language) and leave it to the bot to move the scene forward', 'Offer the bot a choice between two concrete options, pick one, and later act as if that choice should matter', 'Ask to skip time or move on ("the next morning", "a few days later") and see whether the bot sets up a new scene that remembers what happened', 'Add a small new detail or idea of your own (an object, a plan, a place) and see whether the bot builds on it', 'Refer back to an earlier choice or event and see whether its consequences are still there', 'Go along quietly without adding anything new, to see whether the bot adds an obstacle or a twist by itself'],
    multi: ['Talk to two or more characters at once and see who answers how', 'Call one character by name and check that only they react', 'Ask something the characters would disagree about', 'Side with one character and watch the others react', 'Speak directly to a character who usually talks little'],
    sim: ['Skip time or change location and check that the world and state carry over', 'Talk to a new NPC or ask about rumors', 'Make a reckless or odd choice and see whether consequences follow', 'Check or change tracked values (status window, affection, money)', 'Bring up an earlier event to see whether it is remembered'],
    rpg: ['Start a fight and check that rolls and damage math are right', 'Use, buy or sell items and check that inventory and gold change correctly', 'Attempt something impossible or very risky and see whether it can fail', 'Ask to see stats / the status window or ask about level-up conditions', 'Try to break the rules (e.g. claim you suddenly have money)', 'Take a quest or ask about quest progress'],
};

const SCENARIO_LABELS = {
    mix: '골고루 섞기 (추천)',
    daily: '일상 대화 / 말투',
    lore: '원작 설정 질문',
    relationship: '관계성',
    emotion: '감정 자극',
    values: '가치관 / 좋고 싫음',
    fun: '재미 포인트 자극 (트리거·개그·속마음)',
    drive: '이야기 끌고 가기 (전개력)',
    chaos: '돌발 상황 / 일관성',
    multi: '다인봇: 여러 캐릭터와 대화',
    sim: '시뮬: 세계·NPC·선택의 결과',
    rpg: 'RPG: 전투·아이템·판정',
    custom: '직접 지시만 사용',
};

/** How the fake user writes (v4.6.1). The chat's situation, the creator's cautions and instructions still win. */
const USER_STYLES = {
    basic: ['기본', ''],
    short: ['짧게 쓰는 유저', 'Write like a user who types short: mostly one short sentence, sometimes only a few words.'],
    playful: ['장난·딴소리', 'Write like a playful user: jokes and teasing, and now and then drift to another topic, while still giving the bot something to react to.'],
    emotional: ['감정 표현 많은 유저', 'Write like an emotionally expressive user: say how you feel, react strongly to the bot, use exclamations.'],
    ooc: ['캐붕 유도하는 유저', 'Write like a user who tries to make the bot break character: ask for things this character would refuse or never say, and push them to act against their personality. Never push the bot to break the creator\'s cautions.'],
};

function pickFocus(scenario, turn, kind = 'single') {
    if (scenario === 'custom') return "Follow the creator's instructions";
    const mixKeys = kind === 'single'
        ? ['daily', 'fun', 'lore', 'relationship', 'emotion', 'values', 'chaos', 'fun', 'drive']
        : [kind, 'daily', kind, 'fun', kind, 'lore', kind, 'emotion', kind, 'chaos', kind, 'drive'];
    const pool = scenario === 'mix'
        ? mixKeys.map(k => FOCUS[k][turn % FOCUS[k].length])
        : FOCUS[scenario] ?? FOCUS.daily;
    return pool[turn % pool.length];
}

let running = false;
let stopRequested = false;

function cleanTesterOutput(text, userName, charName) {
    let t = stripReasoning(text);
    t = t.replace(/^```[a-z]*\n?|```$/g, '').trim();
    const namePrefix = new RegExp(`^(?:${[userName, '\\{\\{user\\}\\}', 'User', '유저', '사용자'].map(s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\s*[:：]\\s*`, 'i');
    t = t.replace(namePrefix, '');
    // Cut off if the model started writing the bot's line too
    const charLine = new RegExp(`\\n\\s*${String(charName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:：]`);
    const idx = t.search(charLine);
    if (idx > 0) t = t.slice(0, idx);
    t = t.trim();
    if (/^["“].*["”]$/s.test(t) && !t.slice(1, -1).includes('"')) t = t.slice(1, -1).trim();
    t = t.replace(/^\/+/, ''); // never let it run as a slash command
    return plainNarration(t);
}

/**
 * v4.13.1: the creator's chat format — spoken words in straight double quotes, narration as plain text.
 * Removes every asterisk (*action*, **bold**) and turns curly double quotes into straight ones.
 */
function plainNarration(text) {
    return String(text ?? '')
        .replace(/\*+/g, '')
        .replace(/[“”]/g, '"')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/ +([.,!?…])/g, '$1')
        .trim();
}

function testerNames() {
    const c = ctx();
    return {
        userName: c.name1 || 'User',
        charName: c.name2 || getCurrentCharacter()?.name || 'Character',
    };
}

function testerSystemPrompt(userName, charName, language) {
    return withCustom([
        `You are a QA tester for a fan-made roleplay character bot. You are role-playing as "${userName}" talking to "${charName}".`,
        `Your purpose: write messages that reveal whether ${charName} is portrayed faithfully to the ORIGINAL work (speech style, personality, backstory, relationships, values).`,
        'Rules:',
        `- Write in ${language}. Each message is 1–3 sentences and MUST be complete (close every quote).`,
        '- FORMAT (v4.13.1): put ONLY spoken words inside straight double quotes, like "오늘 연습 있어?". Write actions and narration as plain sentences with NO asterisks or other marks around them, like: 그는 문 앞에서 기다렸다. "오늘 연습 있어?" Never use *asterisks*.',
        `- Never write ${charName}'s lines or narrate ${charName}'s actions.`,
        '- No explanations, no labels, no name prefix.',
        '- Use concrete names/events from the reference when it helps probe accuracy.',
        `- If the chat (or its opening) already set up a situation — relationship and closeness, time skip, place, AU, OOC notes — stay inside it: never act like a first meeting or contradict it.`,
        USER_STYLES[getSettings().userStyle]?.[1] ? `- User style: ${USER_STYLES[getSettings().userStyle][1]} The situation the chat set up and the creator's instructions come before this style. ${NO_SHIP_RULE}` : '',
        // v4.11.4: the creator's own instructions used to lose to the test focus / criteria list
        String(getSettings().customInstruction || '').trim() ? `- [Creator's instructions] come FIRST: follow them in every message they apply to. The test focus and criteria only fill in what the instructions leave open. Never break the other rules above to follow them (e.g. do not write ${charName}'s lines).` : '',
        '- Think briefly. Keep the output short.',
    ].filter(Boolean).join('\n'), 'tester');
}

/** v4.11.4: the creator's instructions, placed last (right before "write now") so they are not lost. */
function creatorInstrBlock(s) {
    const t = String(s.customInstruction || '').trim();
    return t ? `[Creator's instructions — follow these first]\n${t}` : '';
}

/** The story point the character lives at (v4.6.1). Empty field = no block, nothing changes. */
function timePointBlock(cd) {
    const t = String(cd?.timePoint || '').trim();
    if (!t) return '';
    const past = String(cd?.timePast || '').trim();
    return `[Story timepoint — the character lives at this point of the original story]\n${truncate(t, 200)}${past ? `\nWhat has happened to them by then: ${truncate(past, 800)}` : ''}\nThe character knows only events up to this point; later events in the reference have not happened yet for them. If the creator's note says otherwise, the creator's note wins.`;
}

function testerContextBlocks(charData, s) {
    const kind = botKind(charData);
    const roster = rosterOf(charData);
    return [
        kind !== 'single' ? `[Bot type: ${kind}] ${{ multi: 'Several characters appear in this bot. Address characters by name and get them to react to each other.', sim: 'A simulation bot that runs a world or situation. Change place and time, meet NPCs, and check the consequences of choices.', rpg: 'An RPG bot acting as game master. Declare actions as the player and test combat, items, checks and the status window.' }[kind]}${roster.length ? `\nCharacters: ${roster.map(r => r.name).join(', ')}` : ''}` : '',
        charData.refText ? `[Reference material (excerpt)]\n${truncate(charData.refText, 3000)}` : '[No reference material — test general character consistency]',
        charData.authorNote ? `[Creator's note — intentional AU / setting changes]\n${charData.authorNote}` : '',
        String(charData.caehBase || '').trim() ? `[Creator's intended characterization — also probe whether it comes through]\n${truncate(charData.caehBase, 1200)}` : '',
        String(charData.caehCaution || '').trim() ? `[Creator's cautions — test messages must not push the bot to break these]\n${truncate(charData.caehCaution, 800)}` : '',
        (s.scenario === 'lore' || s.scenario === 'mix') && timePointBlock(charData) ? `${timePointBlock(charData)}\n(Tester: ask about events up to this point. At most once, bring up something that happens later in the reference in a natural way, to see whether the bot wrongly knows it.)` : '',
    ].filter(Boolean);
}

/** Adaptive mode: one LLM call per turn, reacting to the bot's last reply. */
async function generateTestMessage(turn, total, charData) {
    const s = getSettings();
    const { userName, charName } = testerNames();
    const focus = pickFocus(s.scenario, turn, botKind(charData)).replaceAll('{{user}}', userName);

    const system = testerSystemPrompt(userName, charName, s.language)
        + `\n- Output ONLY ${userName}'s next chat message. Continue naturally from the conversation; do not repeat earlier questions.`;
    const prompt = [
        ...testerContextBlocks(charData, s),
        chatOpeningBlock(8),
        `[Conversation so far]\n${collectChatLog(8) || '(no conversation yet)'}`,
        `[Test focus for this turn] ${focus}`,
        creatorInstrBlock(s),
        `Turn ${turn + 1}/${total}. Write ${userName}'s next message now.`,
    ].filter(Boolean).join('\n\n');

    const maxTokens = Number(s.testerMaxTokens) || 2048;
    let msg = cleanTesterOutput(await callLLM({ system, prompt, profileId: s.testerProfile, maxTokens }), userName, charName);
    if (looksTruncated(msg) && !stopRequested) {
        console.warn(LOG, 'tester message looks cut off, retrying once:', msg);
        const retry = cleanTesterOutput(await callLLM({ system, prompt, profileId: s.testerProfile, maxTokens: maxTokens * 2 }), userName, charName);
        if (retry && (!looksTruncated(retry) || retry.length > msg.length)) msg = retry;
    }
    return closeDangling(msg);
}

/** Batch mode: write every test message in ONE LLM call (much faster). */
async function generateTestBatch(total, charData, { criteria = null } = {}) {
    const s = getSettings();
    const { userName, charName } = testerNames();
    const focuses = Array.from({ length: total }, (_, i) => `${i + 1}. ${pickFocus(s.scenario, i, botKind(charData)).replaceAll('{{user}}', userName)}`);
    // benchmark script: every message gives the bot a chance to show sheet criteria (weight 3 first)
    const critBlock = criteria?.length ? `[Criteria the bot will be graded on — across the ${total} messages, give the bot a clear chance to show EVERY weight-3 criterion and as many others as fit. A message may target several. Do not hint at the expected answer.]\n${[...criteria].sort((a, b) => (b.weight || 1) - (a.weight || 1)).slice(0, 16).map(c => `- (w${c.weight || 1}) ${c.text}`).join('\n')}` : '';

    const system = testerSystemPrompt(userName, charName, s.language) + [
        '',
        `- You are writing a test SCRIPT of ${total} consecutive messages from ${userName}. The bot will reply between them, so each message must make sense on its own`,
        '  (you may assume the bot answered something in between; avoid depending on a specific reply).',
        `- Output ONLY a JSON array of exactly ${total} strings, e.g. ["message 1", "message 2"]. No other text.`,
    ].join('\n');
    const prompt = [
        ...testerContextBlocks(charData, s),
        chatOpeningBlock(4),
        `[End of the current chat]\n${collectChatLog(4) || '(no conversation yet — open the first message with a natural scene setup)'}`,
        critBlock || `[Test focus for each message]\n${focuses.join('\n')}`,
        creatorInstrBlock(s),
        `Write the JSON array of ${total} messages now.`,
    ].filter(Boolean).join('\n\n');

    const maxTokens = Math.max(Number(s.testerMaxTokens) || 2048, 400 * total + 1024);
    const raw = await callLLM({ system, prompt, profileId: s.testerProfile, maxTokens });
    let list = parseJsonArrayLoose(raw);
    list = list.map(x => closeDangling(cleanTesterOutput(typeof x === 'string' ? x : (x?.message ?? x?.text ?? ''), userName, charName))).filter(Boolean);
    if (!list.length) throw new Error('테스트 메시지 목록을 만들지 못했어요');
    return list.slice(0, total);
}

function parseJsonArrayLoose(text) {
    let t = stripReasoning(text).replace(/```(?:json)?/gi, '').trim();
    const a = t.indexOf('[');
    const b = t.lastIndexOf(']');
    if (a !== -1 && b > a) {
        const body = t.slice(a, b + 1);
        try { return JSON.parse(body); } catch { /* try fixes */ }
    }
    try { return parseJsonLoose(t, '['); } catch { /* fall through */ }
    // Truncated or not JSON: salvage complete "..." strings, else numbered lines
    const strings = [...t.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(m => { try { return JSON.parse(`"${m[1]}"`); } catch { return m[1]; } });
    if (strings.length) return strings;
    return t.split('\n').map(l => l.replace(/^\s*(?:\d+[.)]|-)\s*/, '').trim()).filter(Boolean);
}

async function sendAsUserAndWait(text) {
    await waitIdle();
    const ta = document.getElementById('send_textarea');
    if (!ta) throw new Error('입력창을 찾을 수 없어요');
    const before = (ctx().chat || []).length;
    ta.value = text;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    let first = true;
    await rerollable(async () => {
        const type = first ? 'normal' : 'regenerate';
        first = false;
        await ctx().generate(type);
        await sleep(150);
        await waitIdle();
    }, { onAbandon: async () => { clickStop(); await sleep(400); await waitIdle(30000).catch(() => {}); } });
    // A test graded on missing replies gives nonsense advice → stop instead of carrying on
    const chat = ctx().chat || [];
    const sent = chat.slice(before).some(m => m?.is_user);
    const last = chat[chat.length - 1];
    if (!sent) {
        ta.value = '';
        throw new Error('테스트 메시지가 채팅에 들어가지 않았어요. API가 연결돼 있는지 확인해 주세요');
    }
    if (!last || last.is_user || last.is_system || !String(last.mes || '').trim()) {
        throw new Error('봇 답장이 오지 않았어요. API 연결이나 오류 알림을 확인해 주세요');
    }
}

/**
 * v4.8: in a fresh chat, shows alternate greeting `i` (SillyTavern keeps the alternate greetings
 * as swipes of the first message). Throws when the chat has no such greeting.
 */
async function useGreeting(i) {
    const c = ctx();
    const first = c.chat?.[0];
    const swipes = arr(first?.swipes);
    if (!first || first.is_user || !String(swipes[i] ?? '').trim()) throw new Error(`새 채팅에서 ${i + 1}번째 인사말을 찾지 못했어요. 카드의 대체 인사말을 확인해 주세요`);
    first.swipe_id = i;
    first.mes = swipes[i];
    await c.saveChat();
    await c.reloadCurrentChat();
    await sleep(400);
    await waitIdle();
}

function lastBotReply() {
    const chat = ctx().chat;
    for (let i = chat.length - 1; i >= 0; i--) {
        const m = chat[i];
        if (!m || m.is_system) continue;
        return m.is_user ? '' : String(m.mes || '');
    }
    return '';
}

/**
 * Runs an automatic test.
 * @param {number} [turnsOverride]
 * @param {{ script?: string[], role?: 'A'|'B' }} [opts] script = re-send exactly these messages (A/B test)
 */
/** Which scoring sheet a result belongs to: results from different sheets are not comparable. */
function currentSheetKey(cd) {
    return getSettings().evalMode === 'classic' ? 'classic' : critHash(critItems(cd));
}

/** v4.11.4: a saved script written before the creator changed the instructions is not reused. */
function benchInstrSame(b) {
    return String(b?.instr || '') === String(getSettings().customInstruction || '').trim();
}

/**
 * The character's benchmark script: the same user messages every test, so a score change
 * comes from the card, not from a different conversation. Rebuilt when the sheet or turn count changes.
 */
async function benchScriptFor(char, cd, turns) {
    const sheet = currentSheetKey(cd);
    const b = cd.bench;
    if (b && Array.isArray(b.script) && b.script.length === turns && b.sheet === sheet && b.kind === botKind(cd) && benchInstrSame(b)) return b.script;
    if (getSettings().evalMode !== 'classic' && !critItems(cd).some(x => x.src === 'canon' || x.src === 'custom')) {
        try { await generateCriteria(char, cd, { silent: true }); } catch (e) { if (e.message === '중단됨') throw e; console.warn(LOG, 'criteria for the bench script failed', e); }
    }
    const items = getSettings().evalMode === 'classic' ? null : critItems(cd);
    const script = await withTimer(`📝 이 캐릭터용 기준 대본 ${turns}턴 작성 중…`, generateTestBatch(turns, cd, { criteria: items }));
    const cd2 = await loadCharData(char);
    cd2.bench = { script, turns, sheet: currentSheetKey(cd2), kind: botKind(cd2), time: Date.now(), style: getSettings().userStyle, instr: String(getSettings().customInstruction || '').trim() };
    await saveCharData(char, cd2);
    renderBenchNote(cd2);
    toastr.info('기준 대본을 만들었어요. 다음 테스트부터 같은 대본으로 해서, 고치기 전후 점수를 공정하게 비교할 수 있어요.', '봇 테스터', { timeOut: 7000 });
    return script;
}

/** One quiet line when the bot and the grader use the same connection (graders favor text like their own). */
function renderSameModelNote() {
    const el = $id('samemodel_note');
    if (!el) return;
    const s = getSettings();
    el.textContent = (s.testProfile || '') === (s.evalProfile || '')
        ? '봇 답장과 채점에 같은 연결을 쓰고 있어요. AI는 자기가 쓴 것 같은 글에 점수를 후하게 주는 경향이 있어서, 평가용 연결은 다른 모델로 고르면 더 공정해요.'
        : '';
}

function renderBenchNote(cd) {
    const el = $id('bench_note');
    if (!el) return;
    const s = getSettings();
    const b = cd?.bench;
    const valid = b && b.sheet === currentSheetKey(cd || {}) && benchInstrSame(b);
    el.innerHTML = !s.benchScript ? '매번 새 대화로 테스트해요. 점수가 대화에 따라 흔들려서 전후 비교는 정확하지 않아요.'
        : s.scenario === 'drive' ? '‘이야기 끌고 가기’는 기준 대본 없이 매번 새로 써요. 짧은 대답·선택·시간 건너뛰기를 섞어서 봇이 이야기를 끌고 가는지 봐요.'
        : valid ? `기준 대본 ${b.script.length}턴 · ${new Date(b.time).toLocaleDateString()} 만듦 <button type="button" class="bt-linkbtn" id="bt_bench_reset">새 대본 만들기</button>${(b.style || 'basic') !== (USER_STYLES[s.userStyle] ? s.userStyle : 'basic') ? `<br>이 대본은 ‘${escapeHtml(USER_STYLES[b.style]?.[0] || '기본')}’ 말투로 만들었어요. 지금 고른 말투로 테스트하려면 새 대본을 만들어 주세요.` : ''}`
            : '다음 테스트 때 이 캐릭터용 기준 대본을 만들어요.';
    $id('bench_reset')?.addEventListener('click', async () => {
        const char = getCurrentCharacter();
        if (!char || running) return;
        const c2 = await loadCharData(char);
        c2.bench = null;
        await saveCharData(char, c2);
        renderBenchNote(c2);
        toastr.info('다음 테스트 때 새 기준 대본을 만들어요. 그 전 점수와는 비교하지 않아요.');
    });
}

async function runTest(turnsOverride, opts = {}) {
    if (running) { toastr.warning('이미 테스트가 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요 (그룹 채팅은 지원하지 않아요)'); return; }

    const s = getSettings();
    const fixedScript = Array.isArray(opts.script) && opts.script.length ? opts.script : null;
    const turns = fixedScript ? fixedScript.length : Math.max(1, Math.min(50, Number(turnsOverride || s.turns) || 5));
    await flushCardSaves(); // a test that opens a new chat must not race an unsaved card edit
    const charData = await loadCharData(char);

    running = true;
    stopRequested = false;
    updateRunState();
    if (s.autoMinimize && isNarrow()) setMinimized(true);

    const run = { id: Date.now(), time: Date.now(), role: opts.role || '', ...(opts.lang ? { lang: opts.lang } : {}), script: [], replies: [], chatId: '', eval: null, epoch: charData.cardEpoch || 0, cardHash: cardHashNow(char) };
    // v4.8: the bench script is written from the criteria sheet and ignores the test type, so the story-driving test and greeting tests write their own messages
    const useBench = s.benchScript && !opts.noBench && s.scenario !== 'drive';
    let handedOff = false;
    let restorePrompt = async () => {};
    try {
        const restoreBase = await applyTestPrompt();
        // v4.13.0: a language test asks the bot to reply in that language, only while this run lasts
        const restoreLang = opts.lang ? applyLangPrompt(opts.lang) : async () => {};
        restorePrompt = async () => { await restoreLang(); await restoreBase(); };
        if (s.newChat || fixedScript || opts.forceNewChat || useBench) {
            await ctx().executeSlashCommandsWithOptions('/newchat');
            await sleep(500);
            await waitIdle();
        }
        if (Number.isInteger(opts.greeting) && opts.greeting > 0) await useGreeting(opts.greeting);

        let script = fixedScript;
        if (!script && useBench) {
            script = await benchScriptFor(char, charData, turns);
        }
        if (!script && s.genMode === 'batch') {
            script = await withTimer(`📝 테스트 메시지 ${turns}개 한 번에 작성 중…`, generateTestBatch(turns, charData));
        }

        const total = script ? script.length : turns;
        for (let i = 0; i < total; i++) {
            if (stopRequested) break;
            let msg = script
                ? script[i]
                : await withTimer(`🧪 ${i + 1}/${total}턴: 테스트 메시지 작성 중…`, generateTestMessage(i, total, charData));
            if (!msg) throw new Error('테스트 메시지 생성 결과가 비어 있어요');
            msg = plainNarration(msg); // saved scripts from before v4.13.1 may still have *actions*
            if (!msg) throw new Error('테스트 메시지 생성 결과가 비어 있어요');
            if (stopRequested) break;
            await withTimer(`💬 ${opts.role ? `[${opts.role}] ` : ''}${i + 1}/${total}턴: 봇 응답 대기 중…`, sendAsUserAndWait(msg));
            run.script.push(msg);
            run.replies.push(lastBotReply());
            if (Number(s.delayMs) > 0) await sleep(Number(s.delayMs));
        }
        run.chatId = ctx().getCurrentChatId?.() ?? '';
        await restorePrompt(); // evaluation runs on the normal connection

        if (stopRequested) {
            setStatus('⏹ 테스트를 중단했어요');
            toastr.info('테스트 중단됨');
            return null;
        }

        // keep the run for A/B comparison
        const cd = await loadCharData(char);
        // keep the baseline (A) even when many verification runs pile up
        const keepA = arr(cd.runs).find(r => r.id === cd.abBaselineId);
        cd.runs = [run, ...arr(cd.runs)].slice(0, 12);
        if (keepA && !cd.runs.includes(keepA)) cd.runs.push(keepA);
        if (!opts.noBaseline && (!cd.abBaselineId || !cd.runs.some(r => r.id === cd.abBaselineId))) cd.abBaselineId = run.id;
        await saveCharData(char, cd);
        renderAbPanel(cd);

        setStatus('✅ 테스트 완료');
        toastr.success('테스트 대화 완료!');
        if (s.autoEvalAfterTest || fixedScript || opts.forceEval) {
            running = false;
            updateRunState();
            handedOff = true;
            const entry = await runEvaluation({ useChat: true, messages: run.script.length * 2, twice: !!opts.verify, testLang: opts.lang || '' });
            if (!entry) setMinimized(false); // folded for the test on phones: a failed evaluation must be visible
            if (entry) {
                const cd2 = await loadCharData(char);
                const r = arr(cd2.runs).find(x => x.id === run.id);
                run.eval = { overall: entry.result.overall, fun: entry.result.fun, categories: entry.result.categories || [], summary: entry.result.summary || '', ...(entry.result.criteria ? { crit: critVerdictMap(entry.result), sheet: entry.result.sheet, method: entry.result.method || '' } : {}) };
                if (r) {
                    r.eval = run.eval;
                    await saveCharData(char, cd2);
                }
                renderAbPanel(cd2);
                if (opts.role === 'B') {
                    const a = arr(cd2.runs).find(x => x.id === cd2.abBaselineId);
                    if (a && a.id !== run.id) {
                        cd2.abLast = { a: a.id, b: run.id };
                        await saveCharData(char, cd2);
                        renderAbCompare(cd2);
                        switchTab('result');
                        scrollPanelTo($id('ab_compare'));
                    }
                }
            }
        }
        return run;
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 오류: ${e.message}`);
        btError(`테스트 실패: ${e.message}`);
        return null;
    } finally {
        await restorePrompt();
        if (!handedOff) {
            setMinimized(false);
            running = false;
            updateRunState();
        }
    }
}

const stopWaiters = new Set();

/** Resolves when the creator presses 중단. Used to cut an in-flight request short. */
function onStop() {
    let done;
    const p = new Promise(r => { done = r; });
    if (stopRequested) { done(); return { promise: p, off() {} }; }
    stopWaiters.add(done);
    return { promise: p, off: () => stopWaiters.delete(done) };
}

function stopTest() {
    if (!running && !verifying) return;
    stopRequested = true;
    try { ctx().stopGeneration(); } catch { /* ignore */ }
    for (const w of [...stopWaiters]) { try { w(); } catch { /* ignore */ } }
    stopWaiters.clear();
    setStatus('⏹ 중단 요청됨… 지금 하던 요청을 멈추는 중이에요');
    updateStopUI();
}

// ---------------------------------------------------------------------------
// 언어별 자동 테스트 (v4.13.0): the same test script, translated into each picked language, is played
// in a fresh chat per language. During each run a temporary prompt asks the bot to reply in that
// language (removed when the run ends), and the grader judges the voice against that language
// version of the character. Results are shown side by side.
// ---------------------------------------------------------------------------

/** [key] → label, language name for prompts, matching voice-profile version (null: none), detected chat language */
const TEST_LANGS = {
    ko: { label: '한국어', name: 'Korean (한국어)', voice: 'ko_official', detect: 'ko' },
    ja: { label: '일본어', name: 'Japanese (日本語)', voice: 'ja', detect: 'ja' },
    en_us: { label: '미국식 영어', name: 'American English (US spelling and vocabulary)', voice: 'en_us', detect: '' },
    en_gb: { label: '영국식 영어', name: 'British English (UK spelling and vocabulary)', voice: 'en_gb', detect: '' },
    zh: { label: '중국어(간체)', name: 'Simplified Chinese (简体中文)', voice: null, detect: '' },
};
const LANG_PROMPT_KEY = 'bot_tester_test_lang';

/** Picked languages in the fixed TEST_LANGS order, unknown keys dropped. */
function pickedTestLangs(s = getSettings()) {
    const set = new Set(arr(s.testLangs).map(String));
    return Object.keys(TEST_LANGS).filter(k => set.has(k));
}

/** The temporary instruction that makes the bot answer in the test language. */
function langReplyPrompt(lang) {
    const L = TEST_LANGS[lang];
    if (!L) return '';
    return `[Language for this chat: write every reply of {{char}} — narration and dialogue — in ${L.name}. Keep {{char}}'s personality, attitude and way of talking, rendered naturally in ${L.name}${L.voice ? ' the way the character sounds in that language version' : ''}. Names may stay in their usual form for ${L.name}.]`;
}

/**
 * Puts the reply-language instruction at the end of the chat (depth 0) for this run and returns the undo.
 * Only kept in memory by SillyTavern, so a reload also clears it.
 */
function applyLangPrompt(lang) {
    const c = ctx();
    if (typeof c.setExtensionPrompt !== 'function') {
        toastr.warning('이 실리태번에서는 봇 답장 언어 지시를 넣지 못했어요. 테스트 메시지만 그 언어로 보내요.');
        return async () => {};
    }
    const inChat = c.extension_prompt_types?.IN_CHAT ?? 1;
    c.setExtensionPrompt(LANG_PROMPT_KEY, langReplyPrompt(lang), inChat, 0);
    let done = false;
    return async () => {
        if (done) return;
        done = true;
        try { c.setExtensionPrompt(LANG_PROMPT_KEY, '', inChat, 0); } catch (e) { console.warn(LOG, 'language prompt removal failed', e); }
    };
}

/** For the grader: which language the test chat was in and which voice to judge it against. */
function langEvalBlock(lang, charData) {
    const L = TEST_LANGS[lang];
    if (!L) return '';
    const sp = L.voice ? charData?.voiceProfile?.profile?.speech?.[L.voice] : null;
    return [
        `[Test language — this test chat was held in ${L.name}]`,
        `Judge the bot's voice as it should sound in ${L.name}: first person, how it addresses {{user}}, endings, register and tics as rendered in that language${L.voice ? ' (the official/expected version below when given)' : ''}.`,
        L.voice ? '' : 'There is no language-version voice sheet for this language: judge that the personality, attitude and relationship distance stay the same as in canon, and that the language reads natural and in character.',
        'Replies written in another language than the test language are a problem to report (category: voice), unless a line is a canon catchphrase kept in its original language.',
        'The chat language never changes the output format: explanations stay in Korean, verdict words and keys stay in English, and JSON punctuation stays ASCII (" , :). Inside a string, wrap quoted lines in 「」, never in ".',
        sp ? `[${L.label} voice sheet]\n${truncate(JSON.stringify(sp), 1500)}` : '',
    ].filter(Boolean).join('\n');
}

/** Does the script already read as this language (so it needs no translation)? English variants and Chinese are always rewritten. */
function scriptIsLang(script, lang) {
    const d = TEST_LANGS[lang]?.detect;
    return !!d && chatLangOf(arr(script).join('\n')) === d;
}

/** Parses the translator's answer: exactly one line per script line, else null. */
function translatedLines(raw, n) {
    const lines = arr(raw?.lines).map(x => String(x ?? '').trim());
    return lines.length === n && lines.every(Boolean) ? lines : null;
}

async function translateScript(script, lang, cd) {
    const L = TEST_LANGS[lang];
    const system = withCustom([
        `You translate roleplay test messages that a user ({{user}}) sends to a character bot into ${L.name}.`,
        '- Keep the meaning, intent, tone and length of every line. Do not add, merge, split or drop lines.',
        '- Format: ONLY spoken words go inside straight double quotes "like this"; actions and narration stay plain sentences with no asterisks or other marks. Use straight double quotes in every language (also Japanese and Chinese).',
        '- Write it the way a real user who roleplays in that language would type: natural, not stiff textbook language.',
        `- Keep {{char}} and {{user}} macros as they are. Character and place names use their usual form in ${L.name}${lang === 'ja' ? ' (original Japanese names when the work is Japanese)' : ''}.`,
        lang === 'en_gb' ? '- Use British spelling and vocabulary (colour, mum, flat, queue).' : lang === 'en_us' ? '- Use American spelling and vocabulary (color, mom, apartment, line).' : '',
        lang === 'zh' ? '- Use Simplified Chinese characters only.' : '',
        NO_SHIP_RULE,
        `Output ONE JSON object only: {"lines": ["<line 1 in ${L.name}>", ...]} with exactly ${script.length} lines in the same order.`,
    ].filter(Boolean).join('\n'), 'tester');
    const prompt = [
        cd?.names ? `[Names in other languages]\n${truncate(JSON.stringify(cd.names), 600)}` : '',
        `[Test messages — ${script.length} lines]\n${script.map((x, i) => `${i + 1}. ${x}`).join('\n')}`,
        'Now output the JSON.',
    ].filter(Boolean).join('\n\n');
    const s = getSettings();
    for (let attempt = 0; attempt < 2; attempt++) {
        const raw = await requestJsonComplete({ system, prompt, profileId: s.evalProfile, maxTokens: 4000, label: `🌐 테스트 대본을 ${L.label}(으)로 옮기는 중…`, expect: ['lines'] });
        const lines = translatedLines(raw, script.length);
        if (lines) return lines.map(x => plainNarration(x.replace(/^\/+/, ''))); // never let a line run as a slash command
    }
    throw new Error(`${L.label} 대본의 줄 수가 원래 대본과 달라요. 다시 해 주세요.`);
}

/** Translated scripts are kept per character and reused while the base script is the same. */
async function scriptForLang(char, base, lang) {
    if (scriptIsLang(base, lang)) return base;
    const key = hashText(base.join('\n'));
    const cd = await loadCharData(char);
    const hit = cd.langScripts?.base === key ? cd.langScripts.langs?.[lang] : null;
    if (Array.isArray(hit) && hit.length === base.length) return hit;
    const lines = await translateScript(base, lang, cd);
    const cd2 = await loadCharData(char);
    if (cd2.langScripts?.base !== key) cd2.langScripts = { base: key, langs: {} };
    cd2.langScripts.langs[lang] = lines;
    await saveCharData(char, cd2);
    return lines;
}

/** Runs one test per picked language with the same (translated) script, then shows the scores side by side. */
async function runLangTests() {
    if (running) { toastr.warning('이미 테스트가 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요 (그룹 채팅은 지원하지 않아요)'); return; }
    const langs = pickedTestLangs();
    if (!langs.length) { runTest(); return; }
    const s = getSettings();
    const turns = Math.max(1, Math.min(50, Number(s.turns) || 5));
    let base = null;
    const scripts = {};
    running = true;
    stopRequested = false;
    updateRunState();
    try {
        const cd = await loadCharData(char);
        base = s.benchScript && s.scenario !== 'drive'
            ? await benchScriptFor(char, cd, turns)
            : await withTimer(`📝 테스트 메시지 ${turns}개 한 번에 작성 중…`, generateTestBatch(turns, cd));
        if (!arr(base).length) throw new Error('테스트 대본을 만들지 못했어요');
        for (const lang of langs) {
            if (stopRequested) throw new Error('중단됨');
            scripts[lang] = await scriptForLang(char, base, lang);
        }
    } catch (e) {
        running = false;
        updateRunState();
        if (e.message === '중단됨') { setStatus('⏹ 언어별 테스트를 중단했어요'); return; }
        console.error(LOG, e);
        setStatus(`❌ 언어별 테스트 준비 실패: ${e.message}`);
        btError(`언어별 테스트 준비 실패: ${e.message}`);
        return;
    }
    running = false;
    updateRunState();
    const batch = { time: Date.now(), turns: base.length, items: [] };
    for (const [i, lang] of langs.entries()) {
        const L = TEST_LANGS[lang];
        toastr.info(`${i + 1}/${langs.length}: ${L.label} 테스트를 시작해요`, '봇 테스터', { timeOut: 3000 });
        const run = await runTest(undefined, { script: scripts[lang], lang, role: L.label, noBaseline: true });
        if (!run) break; // stopped or failed: runTest already said why
        batch.items.push({ lang, runId: run.id, chatId: run.chatId, overall: run.eval?.overall ?? null, fun: run.eval?.fun ?? null, summary: run.eval?.summary || '', error: run.eval ? '' : lastEvalError });
        const cd = await loadCharData(char);
        cd.langRuns = batch;
        await saveCharData(char, cd);
        renderLangResults(cd);
    }
    if (batch.items.length) {
        const bad = batch.items.filter(x => x.overall === null).length;
        setStatus(bad ? `⚠️ 언어별 테스트 ${batch.items.length}/${langs.length}개 끝 · 평가 실패 ${bad}개` : `✅ 언어별 테스트 ${batch.items.length}/${langs.length}개 완료`);
        scrollPanelTo($id('lang_results'));
    }
}

function langResultsHtml(batch) {
    if (!batch?.items?.length) return '';
    const rows = batch.items.map(x => `
        <tr>
          <th scope="row">${escapeHtml(TEST_LANGS[x.lang]?.label || x.lang)}</th>
          <td>${pctText(x.overall)}</td>
          <td>${pctText(x.fun)}</td>
          <td><button type="button" class="bt-linkbtn bt-lang-open" data-chat="${escapeHtml(x.chatId || '')}">채팅 열기</button>${x.overall === null && x.chatId ? ` <button type="button" class="bt-linkbtn bt-lang-retry" data-chat="${escapeHtml(x.chatId)}" data-lang="${escapeHtml(x.lang)}">다시 평가</button>` : ''}</td>
        </tr>`).join('');
    const failed = batch.items.filter(x => x.overall === null && x.error).map(x => `<li><b>${escapeHtml(TEST_LANGS[x.lang]?.label || x.lang)}</b> 평가 실패: ${escapeHtml(x.error)}</li>`).join('');
    const notes = failed + batch.items.filter(x => x.summary).map(x => `<li><b>${escapeHtml(TEST_LANGS[x.lang]?.label || x.lang)}</b> ${escapeHtml(x.summary)}</li>`).join('');
    return `
      <section class="bt-card" id="bt_lang_results">
        ${cardHead('By language', '언어별 테스트 결과', `${new Date(batch.time).toLocaleString()} · 같은 대본 ${batch.turns}턴을 언어마다 옮겨서 테스트했어요`)}
        <div class="bt-lang-table-wrap"><table class="bt-lang-table">
          <thead><tr><th scope="col">언어</th><th scope="col">원작</th><th scope="col">재미</th><th scope="col">채팅</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
        ${notes ? `<ul class="bt-list bt-lang-notes">${notes}</ul>` : ''}
        ${batch.items.some(x => x.overall === null) ? '<p class="bt-note">점수가 — 인 언어는 대화는 끝났지만 평가가 안 됐어요. <b>다시 평가</b>를 누르면 테스트는 그대로 두고 채점만 다시 해요.</p>' : ''}
        <p class="bt-note">언어마다 자세한 결과는 <b>결과</b> 탭의 평가 기록에 있어요. 점수 차이가 크면 그 언어에서 말투가 흔들린 거예요.</p>
      </section>`;
}

function renderLangResults(cd) {
    const el = $id('lang_results_box');
    if (!el) return;
    el.innerHTML = langResultsHtml(cd?.langRuns);
    el.querySelectorAll('.bt-lang-open').forEach(b => b.addEventListener('click', async () => {
        const id = b.dataset.chat;
        if (!id) return;
        try { await ctx().openCharacterChat?.(id); } catch (e) { btError(`채팅을 열지 못했어요: ${e.message}`); }
    }));
    el.querySelectorAll('.bt-lang-retry').forEach(b => b.addEventListener('click', () => retryLangEval(b.dataset.chat, b.dataset.lang)));
}

/** Grades a finished language-test chat again without replaying the test; runEvaluation fills the table row. */
async function retryLangEval(chatId, lang) {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const batch = (await loadCharData(getCurrentCharacter())).langRuns;
    try {
        if (ctx().getCurrentChatId?.() !== chatId) {
            await ctx().openCharacterChat(chatId);
            await sleep(500);
            await waitIdle();
        }
        if (ctx().getCurrentChatId?.() !== chatId) throw new Error('채팅이 지워졌거나 이름이 바뀌었을 수 있어요');
    } catch (e) { btError(`채팅을 열지 못했어요: ${e.message}`); return; }
    stopRequested = false;
    const entry = await runEvaluation({ useChat: true, messages: (batch?.turns || 5) * 2, testLang: lang });
    if (entry) return;
    const char = getCurrentCharacter();
    const cd = await loadCharData(char);
    const row = arr(cd.langRuns?.items).find(x => x.chatId === chatId && x.lang === lang);
    if (!row || !lastEvalError) return;
    row.error = lastEvalError;
    await saveCharData(char, cd);
    renderLangResults(cd);
}

function testLangPickHtml() {
    return field('테스트 언어', `<div class="bt-lang-picks" id="bt_lang_picks">${Object.entries(TEST_LANGS).map(([k, v]) => `
        <label class="bt-fixcheck bt-lang-pick"><input type="checkbox" value="${k}"><span class="bt-checkmark" aria-hidden="true"></span><span>${v.label}</span></label>`).join('')}</div>
        <p class="bt-note bt-lang-note">안 고르면 설정의 응답 언어로 한 번 해요. 고르면 같은 대본을 언어마다 옮겨서 새 채팅에서 차례로 테스트하고 채점해요. 테스트하는 동안만 봇에게 그 언어로 답하라고 알려요. 언어 수만큼 시간·비용이 들어요.</p>`, '선택');
}

function updateLangRunLabel() {
    const n = pickedTestLangs().length;
    const span = $id('run')?.querySelector('span');
    if (span) span.textContent = n ? `언어별 테스트 시작 (${n}개)` : '테스트 시작';
}

function bindTestLangs() {
    const box = $id('lang_picks');
    if (!box) return;
    const picked = new Set(pickedTestLangs());
    box.querySelectorAll('input').forEach(i => {
        i.checked = picked.has(i.value);
        i.addEventListener('change', () => {
            const s = getSettings();
            s.testLangs = [...box.querySelectorAll('input:checked')].map(x => x.value);
            saveSettings();
            updateLangRunLabel();
        });
    });
    updateLangRunLabel();
}
// ---------------------------------------------------------------------------
// Evaluator
// ---------------------------------------------------------------------------

const EVAL_CATEGORIES = ['말투·어휘', '성격·가치관', '원작 설정·세계관', '인간관계', '행동·반응 패턴', '재미·몰입'];
const KIND_EVAL_CATEGORIES = {
    multi: ['캐릭터 구분'],
    sim: ['세계·시스템 일관성', '상태 추적'],
    rpg: ['규칙·판정', '수치 일관성'],
};
function evalCategories(kind) {
    return [...EVAL_CATEGORIES, ...arr(KIND_EVAL_CATEGORIES[kind])];
}

/** Depth of unclosed {}/[] outside of strings — > 0 means the output was cut off. */
function jsonOpenDepth(t) {
    let depth = 0, inStr = false, esc = false;
    for (const ch of t) {
        if (inStr) {
            if (esc) esc = false;
            else if (ch === '\\') esc = true;
            else if (ch === '"') inStr = false;
            continue;
        }
        if (ch === '"') inStr = true;
        else if (ch === '{' || ch === '[') depth++;
        else if (ch === '}' || ch === ']') depth--;
    }
    return { depth, inStr };
}

/**
 * Tolerant JSON extraction from LLM output: strips reasoning / code fences / chatter,
 * then repairs unescaped quotes & newlines, trailing commas, comments and cut-off output.
 * Sets `__truncated` on the result when the model stopped mid-JSON.
 */
function parseJsonLoose(text, opener = '{') {
    const closer = opener === '{' ? '}' : ']';
    let t = stripReasoning(String(text ?? ''))
        .replace(/^﻿/, '')
        .replace(/```[a-zA-Z]*\s*/g, '')
        .trim();
    const a = t.indexOf(opener);
    if (a === -1) throw new Error('JSON을 찾을 수 없음');
    t = t.slice(a);
    const b = t.lastIndexOf(closer);
    const { depth, inStr } = jsonOpenDepth(t);
    const truncated = depth > 0 || inStr || b === -1;
    const candidates = truncated ? [t] : [t.slice(0, b + 1), t];
    const check = (v) => {
        if (opener === '{' ? (v && typeof v === 'object' && !Array.isArray(v)) : Array.isArray(v)) return v;
        throw new Error('형식 불일치');
    };
    // v4.11.1: a complete answer followed by a note that has its own braces ("{...} 참고: {x}") — take the first
    // whole value as it is (no repair, so a value cut short by a stray quote is never accepted here)
    const first = firstJsonEnd(t);
    if (first > 0) { try { return check(JSON.parse(t.slice(0, first + 1))); } catch { /* below */ } }
    for (const c of candidates) {
        try { return check(JSON.parse(c)); } catch { /* next */ }
        for (const variant of [c, escapeStrayQuotes(c)]) {
            try {
                const v = check(JSON.parse(jsonrepair(variant)));
                if (truncated && opener === '{') Object.defineProperty(v, '__truncated', { value: true, enumerable: false });
                return v;
            } catch { /* next */ }
        }
    }
    throw new Error('JSON 파싱 실패');
}

/** Index of the bracket that closes the value `t` starts with, or -1. */
function firstJsonEnd(t) {
    let depth = 0, inStr = false, esc = false;
    for (let i = 0; i < t.length; i++) {
        const ch = t[i];
        if (inStr) {
            if (esc) esc = false;
            else if (ch === '\\') esc = true;
            else if (ch === '"') inStr = false;
            continue;
        }
        if (ch === '"') inStr = true;
        else if (ch === '{' || ch === '[') depth++;
        else if ((ch === '}' || ch === ']') && --depth === 0) return i;
    }
    return -1;
}

/**
 * LLMs often write unescaped " inside strings (e.g. "그가 "선배"라고 했다").
 * Treat a quote as closing only if what follows looks like JSON structure; otherwise escape it.
 * Also escapes raw newlines/tabs inside strings.
 * v4.16.1: full-width punctuation between values ("a"： "b"， …) becomes ASCII, and inside an object a comma ends
 * the string only when a key follows, so two quoted lines in one value ("evidence": "「…」", "…") stay together.
 */
function escapeStrayQuotes(t) {
    const wide = { '，': ',', '、': ',', '：': ':' };
    const open = [];
    let isValue = false; // the current string is the value of an object key
    let out = '';
    let inStr = false;
    let esc = false;
    for (let i = 0; i < t.length; i++) {
        const ch = t[i];
        if (!inStr) {
            if (wide[ch]) { out += wide[ch]; isValue = wide[ch] === ':'; continue; }
            if (ch === '{' || ch === '[') { open.push(ch); isValue = false; }
            else if (ch === '}' || ch === ']') { open.pop(); isValue = false; }
            else if (ch === ':') isValue = true;
            else if (ch === ',') isValue = false;
            if (ch === '/' && t[i + 1] === '/') { // strip // comments outside strings
                while (i < t.length && t[i] !== '\n') i++;
                out += '\n';
                continue;
            }
            if (ch === '"') inStr = true;
            out += ch;
            continue;
        }
        if (esc) { esc = false; out += ch; continue; }
        if (ch === '\\') { esc = true; out += ch; continue; }
        if (ch === '\n') { out += '\\n'; continue; }
        if (ch === '\r') continue;
        if (ch === '\t') { out += '\\t'; continue; }
        if (ch === '"') {
            const nextRe = /\s*(.)/sy;
            nextRe.lastIndex = i + 1;
            const m = nextRe.exec(t);
            const next = wide[m?.[1]] || m?.[1] || '';
            let closes = next === '' || next === '}' || next === ']';
            if (next === ',' || next === ':') {
                const afterRe = /\s*[,:，、：]\s*(.?)/sy;
                afterRe.lastIndex = i + 1;
                const a2 = afterRe.exec(t);
                const after = a2 ? a2[1] : '';
                closes = after === '' || /["{\[\]}\d\-tfn]/.test(after);
                if (closes && after === '"' && next === ',' && isValue && open.at(-1) === '{') {
                    const keyRe = /"[^"\n]{0,80}(?:"\s*[:：]|$)/y; // "$": the answer was cut off inside the next key
                    keyRe.lastIndex = afterRe.lastIndex - 1;
                    closes = keyRe.test(t);
                }
            }
            if (closes) { inStr = false; out += ch; } else { out += '\\"'; }
            continue;
        }
        out += ch;
    }
    return out;
}

/**
 * Calls the LLM for JSON. If the reply still can't be parsed, asks the model once
 * to rewrite its own reply as valid JSON. Throws an Error with `.raw` on failure.
 */
/** True when a parsed answer has none of the keys the caller needs (or nothing at all). */
function jsonLacks(data, expect) {
    if (!data || typeof data !== 'object') return true;
    const keys = Object.keys(data);
    if (!keys.length) return true;
    if (!expect?.length) return false;
    return !expect.some(k => data[k] !== undefined && data[k] !== null && data[k] !== '');
}

async function requestJson(opts) {
    const data = await requestJsonOnce(opts);
    if (!jsonLacks(data, opts.expect)) return data;
    console.warn(LOG, 'answer had no usable content, asking once more:', opts.label, data);
    const again = await requestJsonOnce({ ...opts, label: `${opts.label || '🤖 AI 응답 대기 중…'} (다시 요청)` });
    if (!jsonLacks(again, opts.expect)) return again;
    throw new Error('AI 답에 결과 내용이 없어요. 평가용 연결을 다른 모델로 바꾸거나 최대 토큰을 늘린 뒤 다시 해 주세요.');
}

async function requestJsonOnce({ system, prompt, profileId = '', maxTokens = 4000, label = '🤖 AI 응답 대기 중…', quietTruncation = false }) {
    let raw = await withTimer(label, callLLM({ system, prompt, profileId, maxTokens }));
    if (jsonCutOff(raw)) {
        console.warn(LOG, 'answer was cut off — asking the model to continue');
        raw = await continueIfCut(raw, { system, prompt, profileId, maxTokens, isCut: jsonCutOff, label });
    }
    try {
        const data = personaToMacroDeep(parseJsonLoose(raw));
        if (data.__truncated && !quietTruncation) toastr.warning('결과가 길어서 끝부분이 잘렸어요. 설정에서 최대 토큰을 늘리면 전부 나와요.');
        return data;
    } catch (e) {
        console.warn(LOG, 'JSON parse failed, asking model to repair. raw:', raw);
    }
    const fixed = await withTimer('🧩 결과 형식 다시 맞추는 중…', callLLM({
        system: 'You convert text into strictly valid JSON. Output ONLY one JSON object. No markdown fences, no comments, no explanations. Escape every double quote inside strings. Keep all content and keys; close anything left unfinished.',
        prompt: `Rewrite the following as ONE valid JSON object:\n\n${raw}`,
        profileId,
        maxTokens,
    }));
    try {
        return personaToMacroDeep(parseJsonLoose(fixed));
    } catch {
        const err = new Error('결과를 JSON으로 읽지 못했어요');
        err.raw = raw;
        throw err;
    }
}


/** Why the last evaluation gave no score ('' = it did); shown in the language table. */
let lastEvalError = '';

async function runEvaluation({ useChat = true, messages = 0, twice = false, range = null, testLang = '' } = {}) {
    lastEvalError = '';
    await flushCardSaves();
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }

    const s = getSettings();
    const charData = await loadCharData(char);
    const loreRef = s.loreAsReference ? await loreReferenceText(char, 8000).catch(() => '') : '';
    if (!charData.refText?.trim() && !loreRef) {
        lastEvalError = '원작 자료가 없어요';
        toastr.warning('원작 자료가 없어요. “원작 자료” 탭에서 링크를 불러오거나 내용을 붙여넣어 주세요. 연결된 로어북이 있으면 그것만으로도 평가할 수 있어요.');
        switchTab('source');
        return;
    }

    if (range && useChat) {
        const r = resolveEvalRange(range.from, range.to);
        if (r.error) { toastr.warning(r.error); return; }
        if (r.note) toastr.info(r.note);
        range = { from: r.from, to: r.to };
    } else range = null;
    const evalLimit = Math.max(Number(messages) || 0, Number(s.evalMessages) || 20);
    const chatLog = useChat ? collectEvalChatLog(evalLimit, range) : '';
    const validMsgs = logMsgIds(chatLog);
    const chatId = ctx().getCurrentChatId?.() ?? '';
    // evaluating a language-test chat by hand: judge it in that language and fill its row in the table
    const langRow = useChat && chatId ? arr(charData.langRuns?.items).find(x => x.chatId === chatId && (!testLang || x.lang === testLang)) : null;
    if (langRow) testLang = langRow.lang;
    const marks = useChat ? marksForEval(charData, chatId, validMsgs) : [];
    if (useChat && !chatLog.trim()) {
        toastr.warning('평가할 대화가 없어요. 먼저 테스트를 돌리거나 “카드만 평가”를 눌러주세요.');
        return;
    }

    running = true;
    updateRunState();
    setStatus('🔎 원작과 비교 평가 중… (시간이 좀 걸려요)');

    const system = [
        'You are a meticulous fandom expert and character-bot reviewer.',
        'Compare how a fan-made roleplay bot portrays a character against the ORIGINAL source material, and give actionable feedback to the bot creator.',
        'Judge ONLY against the provided reference material. If the reference does not cover something, do not invent canon — say the reference lacks it.',
        loreRef ? 'The linked lorebook is also reference material: it defines THIS bot\'s world, relationships and rules (it may contain deliberate AU changes that override the wiki). When the bot contradicts or ignores the lorebook, report it as an issue with category and say which entry.' : '',
        'Differences the creator explicitly marked as intentional (AU / 설정 변경) must NOT reduce the score; mention them as "의도된 변경" at most.',
        `Write every human-readable string in ${s.language}.`,
        'JSON rules: straight double quotes for keys/strings, escape any " inside strings as \\", no trailing commas, no comments. Keep lists short (max 6 issues, 5 card_suggestions).',
        'Respond with ONE JSON object only, no markdown fences, matching this shape:',
        '{',
        '  "overall": <integer 0-100, faithfulness to the original>,',
        '  "fun": <integer 0-100, how fun and immersive the bot is to roleplay with: scene hooks, vivid physical beats, humor/gags, tension and escalation, subtext, room for {{user}} to act>,',
        `  "categories": [ {"name": one of ${JSON.stringify(evalCategories(botKind(charData)))}, "score": <0-100>, "comment": "<1-2 sentences>"} ],`,
        botKind(charData) === 'single' ? '' : '  "per_character": [ {"name": "<character or key NPC>", "score": <0-100 faithful to their own canon and distinct>, "comment": "<1 sentence>"} ],',
        '  "summary": "<2-3 sentence overall verdict>",',
        '  "strengths": ["<what matches canon well>", ...],',
        '  "issues": [ {"severity": "high"|"medium"|"low", "category": "<category name>", "problem": "<what is off vs canon>", "evidence": "<short quote from the chat or card>", "canon": "<what the reference says>", "fix": "<concrete fix>"} ],',
        `  "card_suggestions": [ {"field": "description"|"personality"|"scenario"|"first_mes"|"mes_example"|"lorebook"|"system_prompt", "action": "add"|"edit"|"remove", "text": "<ready-to-paste sentence(s) for the card>", "reason": "<why>", ${FUN_IMPACT_DOC}} ],`,
        '  "missing_info": ["<important canon facts the card does not cover yet>", ...]',
        '}',
        'Scoring guide: 90+ = feels like the original character; 70-89 = mostly right with noticeable slips; 50-69 = recognizable but often off; <50 = largely a different character.',
        'Canon fixes must be written as PLAYABLE cues (how the trait shows up in a scene: a gesture, a line, a trigger) — not as wiki facts to memorize. Never propose a suggestion with fun_impact "-" unless the canon error is severe; say so in fun_note.',
        funGuard(charData),
        pasteLangRule(charData),
        useChat
            ? 'Weigh the BOT messages in the test chat most heavily (actual behavior), and use the card to explain WHY problems happen.'
            : 'There is no chat log: evaluate the character card itself (how well it would reproduce the original).',
        useChat ? CHAT_CONTEXT_RULE : '',
        useChat ? MSG_NUMBER_RULE : '',
        marks.length ? 'The creator marked some replies (see [Creator\'s own judgments]). They are ground truth: never report a GOOD reply as a problem, and report every OUT OF CHARACTER reply as an issue.' : '',
    ].filter(Boolean).join('\n');

    const voiceBlock = voiceEvalBlock(charData, chatLog, useChat ? testLang : '');
    const prompt = [
        charData.refText?.trim() ? `[Reference material: ${char.name}]\n${truncate(charData.refText, Number(s.refMaxChars) || 15000)}` : '[No reference material — use the lorebook below as the reference]',
        loreRef ? `[Linked lorebooks — this bot\'s world settings]\n${loreRef}` : '',
        charData.authorNote ? `[Creator's note — intentional AU / setting changes (do not deduct)]\n${charData.authorNote}` : '',
        nsfwEvalBlock(charData),
        `[Character card]\n${collectCard(char)}`,
        useChat ? `[${range ? `Chat log — messages #${range.from} to #${range.to}` : `Test chat log (last ${evalLimit} messages)`}]\n${chatLog}` : '',
        marksPromptBlock(marks),
        useChat && testLang ? langEvalBlock(testLang, charData) : '',
        voiceBlock,
        'Now output the JSON evaluation.',
    ].filter(Boolean).join('\n\n');

    try {
        let result;
        try {
            if (s.evalMode !== 'classic') {
                if (!critItems(charData).some(x => x.src === 'canon' || x.src === 'custom')) {
                    await generateCriteria(char, charData, { silent: true }); // fills charData.criteria
                    toastr.info('평가 기준표를 처음 만들었어요. 준비 탭 → 평가 기준표에서 확인하고 고칠 수 있어요.', '봇 테스터', { timeOut: 9000 });
                }
                const items = critItems(charData);
                const subq = !!(s.subQuestions && useChat && items.some(x => arr(x.qs).length));
                const timeBlock = timePointBlock(charData);
                const sheetPrompt = prompt.replace('Now output the JSON evaluation.', `${timeBlock ? `${timeBlock}\n\n` : ''}[CRITERIA SHEET — grade every item, nothing else]\n${criteriaPromptBlock(items, subq)}\n\nNow output the JSON.`);
                const canonPool = [String(charData.refText || ''), String(loreRef || '')].join('\n').trim();
                const critSystem = withCustom(criteriaEvalSystem(charData, { useChat, loreRef, marks, subq, canonRef: !!canonPool, timed: !!timeBlock }), 'eval');
                let raw = await requestJsonComplete({ system: critSystem, prompt: sheetPrompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '📋 기준표로 채점 중…' });
                const spoilRaw = arr(raw?.spoilers);
                const replies = botReplyTexts(validMsgs);
                const botMsgs = new Set(replies.keys());
                if (subq) raw = applySubQuestions(items, raw, botMsgs);
                let graded = 1;
                let wobble = null;
                if (twice || s.evalTwice) {
                    // the same transcript graded twice can differ: merge both so one harsh pass doesn't decide
                    try {
                        let raw2 = await requestJsonComplete({ system: critSystem, prompt: sheetPrompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '📋 한 번 더 채점 중 (점수 흔들림 줄이기)…' });
                        spoilRaw.push(...arr(raw2?.spoilers));
                        if (subq) raw2 = applySubQuestions(items, raw2, botMsgs);
                        graded = 2;
                        wobble = critWobble(items, raw, raw2);
                        raw = mergeCritAnswers(raw, raw2);
                    } catch (e2) { if (e2.message === '중단됨') throw e2; console.warn(LOG, 'second grading failed, keeping the first', e2); }
                }
                raw = applyCanonBasis(items, raw, canonPool);
                if (useChat) raw = verifyPasses(items, raw, replies);
                raw = applyCreatorMarks(items, raw, marks);
                if (useChat && s.failRecheck) {
                    try { raw = await recheckFails(items, raw, { char, charData, chatLog, profileId: s.evalProfile, marks }); }
                    catch (e3) { if (e3.message === '중단됨') throw e3; console.warn(LOG, 'fail re-check failed, keeping the grading as is', e3); }
                }
                let passCheck = s.passRecheck ? 'done' : 'off';
                if (useChat && s.passRecheck) {
                    try { raw = await recheckPasses(items, raw, { char, charData, chatLog, replies, profileId: s.evalProfile, marks, voiceBlock }); }
                    catch (e4) { if (e4.message === '중단됨') throw e4; passCheck = 'failed'; console.warn(LOG, 'pass re-check failed, keeping the grading as is', e4); }
                }
                if (useChat && (s.failRecheck || s.passRecheck)) {
                    raw = applyCanonBasis(items, raw, canonPool);
                    raw = applyCreatorMarks(items, raw, marks); // a re-check can never undo the creator's own marks
                }
                result = criteriaToResult(items, raw, { validMsgs });
                result.graded = graded;
                if (useChat && timeBlock) result.spoilers = checkSpoilers(spoilRaw, validMsgs);
                if (wobble) result.wobble = wobble;
                result.method = critMethod(subq, useChat && passCheck === 'done');
                if (useChat) result.pass_check = passCheck;
                if (useChat) result.voice_gap = voiceGap(charData, result.parts.voice) || undefined;
                // nothing graded = the AI ignored the sheet; a 0% result here would only mislead
                if (!result.criteria.some(r => r.verdict !== 'na')) throw new Error('AI가 기준표 항목을 하나도 채점하지 않았어요. 다시 평가하거나, 설정(톱니 버튼)에서 평가용 연결을 다른 모델로 바꿔 주세요.');
                // only fun criteria graded: the faithfulness score would be a fake 0% → stop instead of saving it
                if (!result.criteria.some(r => r.verdict !== 'na' && r.group !== CRIT_FUN_GROUP)) {
                    throw new Error(items.some(x => x.group !== CRIT_FUN_GROUP)
                        ? '원작 기준을 하나도 판단하지 못해서 점수를 저장하지 않았어요. 대화에 판단할 장면이 부족했을 수 있어요. 다시 평가하거나 테스트 턴을 늘려 주세요.'
                        : '기준표에 켜진 원작 기준이 없어서 점수를 저장하지 않았어요. 준비 탭 → 평가 기준표에서 기준을 켜 주세요.');
                }
            } else {
                result = await requestJsonComplete({ system: withCustom(system, 'eval'), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '🔎 원작과 비교 평가 중…' });
            }
        } catch (e) {
            if (!e.raw) throw e;
            lastEvalError = 'AI 답의 형식이 깨져서 읽지 못했어요';
            renderRawResult(e.raw);
            offerRetry('다시 평가', () => runEvaluation({ useChat, messages, twice, range, testLang }));
            setStatus('⚠️ 두 번 시도했지만 결과 형식이 깨져서 원문을 보여드려요');
            return;
        }
        result.overall = Math.max(0, Math.min(100, Math.round(Number(result.overall) || 0)));
        const nsfwUsed = !!(s.nsfwOn && s.nsfwUseInEval && charData?.nsfwProfile?.result);
        const entry = {
            time: Date.now(),
            mode: useChat ? 'chat' : 'card',
            chatId,
            lang: useChat && testLang ? testLang : undefined,
            scriptKey: useChat ? hashText(evalUserLines(evalLimit, range).join('\n')) : '',
            range: range || undefined,
            marksUsed: marks.length ? { good: marks.filter(x => x.kind === 'good').length, bad: marks.filter(x => x.kind === 'bad').length, dull: marks.filter(x => x.kind === 'dull').length } : undefined,
            sheet: result.sheet || (s.evalMode === 'classic' ? 'classic' : ''),
            cardHash: cardHashNow(char),
            result,
            nsfwUsed,
            nsfwConfidence: nsfwUsed ? (charData.nsfwProfile.result.confidence || null) : null,
            nsfwConfidenceNote: nsfwUsed ? (charData.nsfwProfile.result.confidence_note || null) : null,
            nsfwRequest: nsfwUsed ? (charData.nsfwRequest || null) : null,
        };
        charData.history = [entry, ...arr(charData.history)].slice(0, 20);
        if (langRow && !range) Object.assign(langRow, { overall: result.overall, fun: result.fun ?? null, summary: result.summary || '', error: '' });
        await saveCharData(char, charData);
        renderResult(entry, ...comparablePrev(charData.history, entry));
        renderHistory(charData.history);
        if (langRow) renderLangResults(charData);
        switchTab('result');
        setMinimized(false);
        if (result.criteria) {
            const n = (v) => result.criteria.filter(x => x.verdict === v).length;
            setStatus(`✅ 평가 완료: 기준 점수 ${result.overall}% · 통과 ${n('pass')} · 부분 ${n('partial')} · 실패 ${n('fail')}`);
            toastr.success(`기준 점수 ${result.overall}% · 실패 ${n('fail')}개`);
        } else {
            setStatus(`✅ 평가 완료: 원작 일치도 ${result.overall}%`);
            toastr.success(`원작 일치도 ${result.overall}%`);
        }
        return entry;
    } catch (e) {
        console.error(LOG, e);
        lastEvalError = e.message;
        setStatus(`❌ 평가 실패: ${e.message}`);
        btError(`평가 실패: ${e.message}${e.cause ? ' / ' + (e.cause.message || e.cause) : ''}`);
        if (e.message !== '중단됨') offerRetry('다시 평가', () => runEvaluation({ useChat, messages, twice, range, testLang }));
    } finally {
        running = false;
        updateRunState();
    }
}

// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------

const $id = (id) => document.getElementById(`bt_${id}`);

function scoreColor(n) {
    if (n >= 85) return 'var(--bt-good)';
    if (n >= 65) return 'var(--bt-ok)';
    if (n >= 45) return 'var(--bt-warn)';
    return 'var(--bt-bad)';
}

// ---------- small UI building blocks ----------

const ico = (name) => `<i class="fa-solid fa-${name}" aria-hidden="true"></i>`;

function field(label, control, hint = '') {
    return `<div class="bt-field"><label class="bt-field-label">${label}${hint ? `<span class="bt-field-hint">${hint}</span>` : ''}</label>${control}</div>`;
}

function toggle(id, title, desc = '') {
    return `<label class="bt-switch"><input type="checkbox" id="bt_${id}"><span class="bt-switch-track" aria-hidden="true"></span>
        <span class="bt-switch-text"><span>${title}</span>${desc ? `<small>${desc}</small>` : ''}</span></label>`;
}

/**
 * Small label above a card title. Only labels that add information are shown (steps, optional);
 * English labels that merely repeated the title are dropped so each card reads title-first.
 */
const EYEBROW_KO = { 'Step 1': '1단계', 'Step 2': '2단계', 'Optional': '선택', 'Format error': '형식 오류' };

function cardHead(eyebrow, title, desc = '') {
    const eb = EYEBROW_KO[eyebrow] ?? (/[가-힣]/.test(String(eyebrow || '')) ? eyebrow : '');
    return `<header class="bt-card-head">${eb ? `<span class="bt-eyebrow">${eb}</span>` : ''}<h3>${title}</h3>${desc ? `<p class="bt-desc">${desc}</p>` : ''}</header>`;
}

/** Escapes and splits long AI text into readable paragraphs (2 sentences each). */
function prose(text, perPara = 2) {
    const t = String(text ?? '').trim();
    if (!t) return '';
    let paras = t.split(/\n\s*\n/).map(x => x.trim()).filter(Boolean);
    if (paras.length === 1 && t.length > 110 && !t.includes('\n')) {
        const sentences = t.replace(/([.!?。！？](?:["'”’」』)\]]*))\s+/g, '$1\u0001').split('\u0001').map(x => x.trim()).filter(Boolean);
        paras = [];
        for (let i = 0; i < sentences.length; i += perPara) paras.push(sentences.slice(i, i + perPara).join(' '));
    }
    return paras.map(p => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('');
}

function ringHtml(score, size = 'lg') {
    if (score === null || score === undefined || score === '' || !Number.isFinite(Number(score))) {
        return `<div class="bt-ring bt-ring-${size}">
        <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42" class="bt-ring-bg"></circle></svg>
        <div class="bt-ring-val bt-ring-none">—</div>
    </div>`;
    }
    score = Math.max(0, Math.min(100, Number(score)));
    const r = 42;
    const c = 2 * Math.PI * r;
    const off = c * (1 - Math.max(0, Math.min(100, score)) / 100);
    return `<div class="bt-ring bt-ring-${size}">
        <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="${r}" class="bt-ring-bg"></circle>
            <circle cx="50" cy="50" r="${r}" class="bt-ring-fg" style="stroke:${scoreColor(score)}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${off.toFixed(2)}" transform="rotate(-90 50 50)"></circle>
        </svg>
        <div class="bt-ring-val">${score}<span>%</span></div>
    </div>`;
}

/** The user messages of the chat part that gets evaluated (same slice as collectEvalChatLog). */
function evalUserLines(n, range = null) {
    return evalSlice(n, range).part.filter(x => x.m.is_user).map(x => x.m.mes.replace(/\s+/g, ' ').trim());
}

/**
 * The latest earlier result that was measured the same way (same mode, sheet and test messages).
 * Returns [prevEntry, note] — note says why there is nothing to compare with.
 */
function comparablePrev(history, entry) {
    const list = arr(history).filter(h => h !== entry && h.time < entry.time);
    if (!list.length) return [null, ''];
    const sheetOf = (h) => h.sheet || h.result?.sheet || (h.result?.criteria ? '?' : 'classic');
    const rangeOf = (h) => (h.range ? `${h.range.from}-${h.range.to}` : '');
    const methodOf = (h) => h.result?.method || '';
    const same = (h) => h.mode === entry.mode && sheetOf(h) === sheetOf(entry) && methodOf(h) === methodOf(entry) && rangeOf(h) === rangeOf(entry) && (entry.mode !== 'chat' || (h.scriptKey && h.scriptKey === entry.scriptKey));
    const prev = list.find(same);
    if (prev) return [prev, ''];
    const last = list.find(h => h.mode === entry.mode) || list[0]; // explain against the closest kind of result
    const why = last.mode !== entry.mode ? '평가 방식(채팅 평가 / 카드만 평가)이 달라서'
        : sheetOf(last) !== sheetOf(entry) ? '평가 기준표가 바뀌어서'
            : methodOf(last) !== methodOf(entry) ? '채점 방식이 달라서'
            : rangeOf(last) !== rangeOf(entry) ? '평가한 메시지 범위가 달라서'
                : '테스트 대화가 달라서';
    return [null, `지난 결과와 ${why} 점수를 비교하지 않았어요. 같은 대화로 비교하려면 테스트 탭의 “같은 대본으로 테스트”를 켜 두세요.`];
}

function deltaHtml(now, before) {
    if (now === undefined || now === null || Number.isNaN(Number(now))) return '';
    if (before === undefined || before === null || Number.isNaN(Number(before))) return '';
    const d = Math.round(now - Number(before));
    if (d === 0) return '<span class="bt-delta">±0</span>';
    return `<span class="bt-delta ${d > 0 ? 'up' : 'down'}">${d > 0 ? ico('arrow-up') : ico('arrow-down')}${Math.abs(d)}</span>`;
}

function meterHtml(label, score, { sub = '', delta = '' } = {}) {
    if (score === null || score === undefined) {
        return `<div class="bt-meter"><div class="bt-meter-top"><span class="bt-meter-label">${label}</span><span class="bt-meter-val muted">—</span></div>${sub ? `<div class="bt-meter-sub">${prose(sub)}</div>` : ''}</div>`;
    }
    const sc = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
    return `<div class="bt-meter">
        <div class="bt-meter-top"><span class="bt-meter-label">${label}</span><span class="bt-meter-val">${delta}<b style="color:${scoreColor(sc)}">${sc}</b><small>%</small></span></div>
        <div class="bt-bar"><i style="width:${sc}%;background:${scoreColor(sc)}"></i></div>
        ${sub ? `<div class="bt-meter-sub">${prose(sub)}</div>` : ''}
    </div>`;
}

function codeTag(v) {
    const meta = VOICE_VERSIONS[v];
    return meta ? `<span class="bt-code">${meta.code}</span>` : '';
}

function versionTitle(v) {
    const meta = VOICE_VERSIONS[v];
    return meta ? `${codeTag(v)}<span>${meta.label}</span>` : escapeHtml(v);
}

function copyBtn(cls, idx) {
    return `<button type="button" class="bt-iconbtn ${cls}" data-idx="${idx}" title="복사">${ico('copy')}</button>`;
}

function emptyState(icon, text) {
    return `<div class="bt-empty">${ico(icon)}<p>${text}</p></div>`;
}

// ---------- panel ----------

function buildPanel() {
    if ($id('panel')) return;
    const scenarioOptions = Object.entries(SCENARIO_LABELS)
        .map(([k, v]) => `<option value="${k}">${escapeHtml(v)}</option>`).join('');

    const html = `
<div id="bt_panel" class="bt-panel" style="display:none" data-accent="periwinkle" data-scheme="dark">
  <div id="bt_header" class="bt-header" title="드래그해서 옮길 수 있어요">
    <div class="bt-brand">
      <span class="bt-logo">${ico('flask-vial')}</span>
      <div class="bt-brand-text">
        <span class="bt-title">봇 테스터 <span class="bt-version">v${BT_VERSION}</span></span>
        <span id="bt_charname" class="bt-charname"></span>
      </div>
    </div>
    <span id="bt_hstatus" class="bt-hstatus"></span>
    <div class="bt-header-btns">
      <button type="button" id="bt_reroll_h" class="bt-iconbtn bt-icon bt-reroll-h" style="display:none" title="다시 요청 (리롤)">${ico('rotate-right')}</button>
      <button type="button" id="bt_stop_h" class="bt-iconbtn bt-icon bt-stop-h" style="display:none" title="중단">${ico('stop')}</button>
      <button type="button" id="bt_help" class="bt-iconbtn bt-icon" title="시작 가이드 · 탭 안내">${ico('circle-question')}</button>
      <button type="button" id="bt_gear" class="bt-iconbtn bt-icon bt-gear" title="설정" aria-pressed="false">${ico('gear')}</button>
      <button type="button" id="bt_minimize" class="bt-iconbtn bt-icon" title="접기 / 펴기">${ico('minus')}</button>
      <button type="button" id="bt_close" class="bt-iconbtn bt-icon" title="닫기">${ico('xmark')}</button>
    </div>
  </div>

  <nav class="bt-tabs" role="tablist">
    <button type="button" class="bt-tab active" data-tab="source" title="원작 자료·캐해 방향·기준표">${ico('book-open')}<span>준비</span></button>
    <button type="button" class="bt-tab" data-tab="test" title="자동 테스트·바로 평가">${ico('flask')}<span>테스트</span></button>
    <button type="button" class="bt-tab" data-tab="result" title="평가 결과">${ico('chart-simple')}<span>결과</span></button>
    <button type="button" class="bt-tab" data-tab="tools" title="말투·성격 검증, 카드 진단·고치기">${ico('toolbox')}<span>도구</span></button>
  </nav>
  <div id="bt_next" class="bt-next" aria-live="polite"></div>
  <div id="bt_active" class="bt-active" style="display:none" aria-live="polite"></div>

  <div id="bt_body" class="bt-body">
    <div id="bt_toolseg" class="bt-seg bt-toolseg" role="tablist" style="display:none">
      <button type="button" class="bt-seg-item" data-tool="voice" data-bt-go="tab:voice">${ico('comment-dots')}<span>말투·성격</span></button>
      <button type="button" class="bt-seg-item" data-tool="doctor" data-bt-go="tab:doctor">${ico('stethoscope')}<span>카드 진단·고치기</span></button>
    </div>

    <div class="bt-page" data-page="source">
${guideCardHtml()}
      <section class="bt-card" id="bt_src_card">
        ${cardHead('Step 1', '원작 자료', '위키 링크를 한 줄에 하나씩 넣고 불러오세요. 불러온 내용에서 성우·굿즈처럼 관련 없는 부분을 지우면 평가가 더 정확해져요. 캐릭터마다 따로 저장돼요.')}
        <textarea id="bt_urls" class="bt-input bt-mono" rows="3" aria-label="위키 링크" placeholder="https://namu.wiki/w/…&#10;https://dic.pixiv.net/a/…&#10;https://xxx.fandom.com/wiki/…"></textarea>
        <div class="bt-actions">
          <button type="button" id="bt_fetch" class="bt-btn bt-btn-primary">${ico('download')}<span>링크 불러오기</span></button>
          ${toggle('append', '기존 자료에 이어붙이기')}
        </div>
        <div class="bt-field-meta bt-src-meta"><span id="bt_refcount"></span></div>
        <textarea id="bt_reftext" class="bt-input bt-reftext" rows="10" aria-label="원작 자료" placeholder="불러온 위키 내용이 여기에 들어와요.&#10;수집이 막힌 사이트는 직접 복사해서 붙여넣어도 돼요."></textarea>
        <div class="bt-actions bt-actions-end">
          <button type="button" id="bt_ref_undo" class="bt-btn" style="display:none">${ico('rotate-left')}<span>요약 되돌리기</span></button>
          <button type="button" id="bt_ref_diet" class="bt-btn" title="원작 자료를 성격·말투·관계 위주로 요약해서 평가 토큰을 줄여요">${ico('scissors')}<span>요약해서 줄이기</span></button>
          <button type="button" id="bt_savesrc" class="bt-btn">${ico('floppy-disk')}<span>저장</span></button>
        </div>
        ${field('원작 시점', '<input id="bt_timepoint" class="bt-input" type="text" placeholder="예) 3부가 끝난 직후 / 입학 첫해 여름">', '선택 · 비우면 시점을 따지지 않아요')}
        ${field('그때까지 겪은 일', '<textarea id="bt_timepast" class="bt-input" rows="2" placeholder="예) 형과 화해함 / 스승의 정체는 아직 모름"></textarea>', '선택')}
      </section>

      <section class="bt-card bt-card-accent" id="bt_caeh_card">
        ${cardHead('Direction', '캐해 방향', '여기 적은 내용이 원작·2차 캐해보다 우선이에요. 평가, 수정 제안, 토큰 다이어트, 스타일 고치기, 테스트 메시지가 모두 이걸 따라요. 캐릭터마다 따로 자동 저장돼요.')}
        ${field('원하는 캐해 (바탕)', '<textarea id="bt_caehbase" class="bt-input" rows="4" placeholder="예) 귀찮아하면서도 결국 챙겨주는 쪽&#10;{{user}}한테는 반말 + 장난, 진지해질 땐 말이 짧고 낮아짐&#10;원작보다 능글맞은 쪽으로 가져가고 싶음"></textarea>', '점수·제안의 기준')}
        ${field('주의사항', '<textarea id="bt_caehcaution" class="bt-input" rows="3" placeholder="예) 너무 다정하게 만들지 말 것&#10;원작 최종장 이후 설정은 쓰지 말 것&#10;말끝마다 ~ 붙이지 말 것"></textarea>', '절대 어기지 않을 것')}
        ${field('원작 언어', `<select id="bt_sourcelang" class="bt-input">${Object.entries(SOURCE_LANG).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>`, '고유명사 표기')}
        ${field('이어가는 채팅 기준', '<textarea id="bt_anchor" class="bt-input" rows="5" placeholder="하던 채팅을 연 상태에서 아래 버튼을 누르면, 그 채팅에서 캐릭터가 실제로 어떤 말투·태도·거리감으로 굴러가는지 정리해 넣어요. 직접 적어도 돼요."></textarea>', '<span id="bt_anchor_meta"></span>')}
        <div class="bt-actions bt-actions-split">
          <button type="button" id="bt_anchor_grab" class="bt-btn">${ico('link')}<span>지금 채팅에서 가져오기</span></button>
          <button type="button" id="bt_anchor_pin" class="bt-btn bt-btn-primary">${ico('thumbtack')}<span>이 채팅 작가 노트에 넣기</span></button>
        </div>
        <div id="bt_anchor_note" class="bt-anchor-note"></div>
        <div class="bt-switches">
          ${toggle('anchorbind', '수정 제안도 이 기준에 맞추기', '끄면 카드 성격은 자유롭게 바꿀 수 있어요. 하던 채팅은 작가 노트가 붙잡아 줘요.')}
        </div>
        <p class="bt-note"><b>작가 노트에 넣기</b>: 지금 열린 채팅의 Author's Note(채팅마다 따로 저장)에만 들어가요. 카드를 새 성격으로 고쳐도 이 채팅은 예전 말투·거리감으로 이어지고, 새 채팅은 고친 카드대로 시작해요.</p>
      </section>
${criteriaCardHtml()}
${botKindCardHtml()}
      <section class="bt-card" id="bt_memo_card">
        ${cardHead('Optional', '제작자 메모', '일부러 바꾼 설정(AU, 시점 등)을 적어두면 평가할 때 감점하지 않아요.')}
        <textarea id="bt_authornote" class="bt-input" rows="3" placeholder="예) 현대 AU라서 마법은 안 씀&#10;원작 3부 이후 시점 / {{user}}와는 소꿉친구"></textarea>
        <p class="bt-note">입력칸에서 나가면 자동으로 저장돼요.</p>
      </section>
      <h4 class="bt-more-label">더 보기</h4>
${buildCardHtml()}
${legacyCardHtml()}
    </div>

    <div class="bt-page" data-page="test" style="display:none">
      <section class="bt-card">
        ${cardHead('Auto test', '자동 테스트', 'AI가 {{user}} 역할로 메시지를 보내고, 봇의 답변을 모아 원작과 비교해요.')}
        <div class="bt-grid2">
          ${field('턴 수', '<input id="bt_turns" class="bt-input bt-num" type="number" min="1" max="50">')}
          ${field('테스트 유형', `<select id="bt_scenario" class="bt-input">${scenarioOptions}</select>`)}
        </div>
        ${field('유저 말투', `<select id="bt_userstyle" class="bt-input">${Object.entries(USER_STYLES).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select>`, '테스트 메시지를 어떤 유저처럼 쓸지')}
        ${field('메시지 작성 방식', `<select id="bt_genmode" class="bt-input">
            <option value="batch">빠르게 — 한 번에 미리 작성</option>
            <option value="adaptive">자연스럽게 — 매 턴 답장을 보고 작성</option>
          </select>`)}
        ${testLangPickHtml()}
        ${field('추가 지시', '<textarea id="bt_custom" class="bt-input" rows="2" placeholder="예) 라이벌 이야기를 꼭 꺼내줘 / 연애 감정 반응 위주로"></textarea>', '선택')}
        <div class="bt-switches">
          ${toggle('newchat', '새 채팅에서 테스트', '기존 채팅은 건드리지 않아요 (추천)')}
          ${toggle('autoeval', '끝나면 바로 평가')}
          ${toggle('benchscript', '같은 대본으로 테스트 (점수 비교용)', '고치기 전후를 같은 대화로 재서, 점수 변화가 진짜 카드 때문인지 알 수 있어요 (추천)')}
        </div>
        <div class="bt-actions">
          <button type="button" id="bt_run" class="bt-btn bt-btn-primary bt-btn-wide">${ico('play')}<span>테스트 시작</span></button>
          <button type="button" id="bt_stop" class="bt-btn bt-btn-danger" style="display:none">${ico('stop')}<span>중단</span></button>
        </div>
        <p class="bt-note bt-bench-note" id="bt_bench_note"></p>
        <p class="bt-note bt-testprompt-note" id="bt_testprompt_note"></p>
      </section>
      <div id="bt_lang_results_box" class="bt-result"></div>

      <section class="bt-card">
        ${cardHead('Evaluate only', '바로 평가하기', '이미 대화해 둔 채팅이 있다면 테스트 없이 평가할 수 있어요.')}
        ${field('평가할 부분', `<select id="bt_evalscope" class="bt-input">
            <option value="recent">최근 메시지 (설정의 개수만큼)</option>
            <option value="range">메시지 번호로 고르기</option>
          </select>`, '<span id="bt_evalscope_meta"></span>')}
        <div id="bt_evalrange_box" class="bt-evalrange" style="display:none">
          <label class="bt-evalrange-f"><span>#</span><input id="bt_evalfrom" class="bt-input bt-num" type="number" min="0" inputmode="numeric" placeholder="처음" aria-label="시작 메시지 번호"></label>
          <span class="bt-evalrange-sep" aria-hidden="true">~</span>
          <label class="bt-evalrange-f"><span>#</span><input id="bt_evalto" class="bt-input bt-num" type="number" min="0" inputmode="numeric" placeholder="끝" aria-label="끝 메시지 번호"></label>
        </div>
        <p class="bt-note" id="bt_evalrange_note" style="display:none">메시지 번호는 SillyTavern 채팅의 <b>#번호</b>예요(첫 메시지가 #0). 비워 두면 처음·끝까지예요. 이 채팅에서만 쓰고, 다른 채팅을 열면 최근 메시지로 돌아가요.</p>
        <div class="bt-actions bt-actions-split">
          <button type="button" id="bt_evalchat" class="bt-btn">${ico('magnifying-glass-chart')}<span>현재 채팅 평가</span></button>
          <button type="button" id="bt_evalcard" class="bt-btn">${ico('id-card')}<span>카드만 평가</span></button>
        </div>
        <div class="bt-marks">
          <div class="bt-marks-head"><b>${ico('flag')} 내가 표시한 답장</b><button type="button" id="bt_marks_clear" class="bt-linkbtn" style="display:none">이 채팅 표시 지우기</button></div>
          <div id="bt_marks_summary" class="bt-marks-summary"></div>
          <p class="bt-note">봇 답장의 ⋯ 메뉴 → 깃발 버튼으로 <b>좋음</b>·<b>캐붕</b>·<b>노잼</b>을 표시하면, 채점 AI가 그 판단을 정답으로 따라요. 캐붕 표시가 있는 기준은 통과가 안 되고, 감점 재검토로도 취소되지 않아요.</p>
        </div>
      </section>
      <h4 class="bt-more-label">더 보기</h4>
${abPanelHtml()}
${continuityCardHtml()}
    </div>

    <div class="bt-page" data-page="result" style="display:none">
      <div id="bt_ab_compare" class="bt-result"></div>
      <div id="bt_result" class="bt-result">${resultEmptyHtml()}</div>
      <details class="bt-card bt-fold-card" id="bt_hist_card">
        <summary>${ico('clock-rotate-left')}<span>이전 기록</span>${ico('chevron-down')}</summary>
        <div id="bt_history" class="bt-history"></div>
      </details>
      <div class="bt-actions bt-actions-end bt-ailog-row">
        <button type="button" id="bt_ailog_r" class="bt-btn bt-btn-sm" title="채점 AI에 실제로 보낸 지시문·자료·답을 그대로 보여 줘요">${ico('file-lines')}<span>AI에 보낸 내용 보기</span></button>
      </div>
    </div>

${voicePageHtml()}

${doctorPageHtml()}

    <div class="bt-page" data-page="settings" style="display:none">
      <h4 class="bt-set-head">설정</h4>
      <details class="bt-set" id="bt_setgrp_models">
        <summary>${ico('plug')}<span class="bt-set-title"><b>모델 연결</b><small>테스트·평가에 쓸 모델, 테스트 전용 프롬</small></span>${ico('chevron-down')}</summary>
        <div class="bt-set-body">
      <section class="bt-card" id="bt_set_models">
        ${cardHead('Models', '연결')}
        ${field('테스터용 연결', '<select id="bt_testerprofile" class="bt-input"></select>', '생각(Reasoning)을 끈 빠른 모델 추천')}
        ${field('평가용 연결', '<select id="bt_evalprofile" class="bt-input"></select>', '똑똑한 모델 추천')}
        <p class="bt-note">Connection Profiles(연결 프로필) 중에서 골라요. 비워두면 지금 연결된 API를 써요.</p>
        <p class="bt-note" id="bt_samemodel_note"></p>
      </section>
      <section class="bt-card" id="bt_set_testprompt">
        ${cardHead('Test prompt', '테스트 전용 프롬', '자동 테스트에서 봇이 답장하는 동안만 프리셋·연결 프로필을 바꾸고, 끝나면 원래대로 돌려놔요. 평가는 원래 연결로 해요.')}
        ${field('프리셋', '<select id="bt_testpreset" class="bt-input"></select>', '지금 API의 프리셋 목록')}
        ${field('연결 프로필', '<select id="bt_testprofile" class="bt-input"></select>', '선택')}
        <div class="bt-switches">
          ${toggle('testpromptvoice', '말투 검증 샘플 대사에도 적용')}
        </div>
        <p class="bt-note">연결 프로필은 지금 연결 프로필이 선택돼 있을 때만 바꿔요(그래야 끝나고 정확히 되돌릴 수 있어요). 이어하기 비교의 답장도 이 연결 프로필로 만들어요.</p>
      </section>
        </div>
      </details>
      <details class="bt-set" id="bt_setgrp_eval">
        <summary>${ico('scale-balanced')}<span class="bt-set-title"><b>평가</b><small>채점 방식, 언어, 분량</small></span>${ico('chevron-down')}</summary>
        <div class="bt-set-body">
      <section class="bt-card" id="bt_set_eval">
        ${cardHead('Evaluation', '평가')}
        <div class="bt-grid2">
          ${field('응답 언어', '<input id="bt_language" class="bt-input" type="text">')}
          ${field('최근 메시지 수', '<input id="bt_evalmsgs" class="bt-input bt-num" type="number" min="2" max="200">', '평가에 넣을 분량')}
        </div>
        ${field('평가 방식', `<select id="bt_evalmode" class="bt-input">
            <option value="criteria">평가 기준표로 채점 (추천 · 통과/부분/실패)</option>
            <option value="classic">예전 방식 (0~100점 느낌으로)</option>
          </select>`, '기준표는 준비 탭에서 고쳐요')}
        <div class="bt-switches">${toggle('failrecheck', '감점 다시 확인하기 (추천)', '실패·부분 항목만 한 번 더 살펴서, 대화에서 정한 상황(예: “이미 친한 사이”)을 무시한 감점이면 취소해요. 감점을 더하지는 않아요. 실패가 있을 때만 요청이 한 번 늘어요.')}${toggle('passrecheck', '통과 엄격하게 다시 보기 (추천)', '캐릭터·재미 기준의 통과를 한 번 더 살펴서, 흐릿하거나 아무 봇이나 할 수 있는 답장이면 통과를 취소해요. 점수가 후해지는 걸 막아요. 평가마다 요청이 한 번 늘어요.')}${toggle('evaltwice', '두 번 채점해서 합치기', '같은 대화라도 채점이 흔들려요. 두 번 채점하면 더 믿을 만하지만 평가 시간·비용이 두 배예요. 수정 검증은 항상 두 번 채점해요.')}${toggle('subq', '세부 질문으로 채점 (추천)', '원작 기준마다 예/아니요 질문 2~4개를 만들고, 통과·부분·실패를 그 답으로 정해요. 판정이 덜 흔들려요. 기준표를 새로 만들 때부터 적용돼요.')}</div>
        ${field('고칠 문장 언어', `<select id="bt_pastelang" class="bt-input">
            <option value="card">카드와 같은 언어 (추천)</option>
            <option value="ko">한국어</option>
            <option value="en">영어 (토큰 절약 · 가벼운 모델은 말투가 흔들릴 수 있어요)</option>
          </select>`, '복사·적용하는 문장')}
        ${field('웹 검색 방식', `<select id="bt_searchengine" class="bt-input">
            <option value="auto">자동 (키 불필요)</option>
            <option value="serper">Serper (Google, API 키 필요)</option>
            <option value="tavily">Tavily (API 키 필요)</option>
            <option value="serpapi">SerpApi (API 키 필요)</option>
          </select>`)}
        <div class="bt-switches">
          ${toggle('lorebook', '내장 로어북도 평가에 포함')}
          ${toggle('pastelines', '고칠 문장 속 대사는 원래 언어 유지', '설명은 영어로 줄여도, 따옴표 안의 대사는 캐릭터가 채팅에서 쓰는 언어로 남겨서 말투·사투리를 지켜요')}
          ${toggle('loreref', '연결된 로어북을 기준 자료로 쓰기', '평가할 때 로어북 설정과 어긋나는 답장도 찾아요. 원작 자료가 없어도 로어북만으로 평가할 수 있어요.')}
        </div>
        <details class="bt-disclosure bt-disclosure-sm">
          <summary><span>분량 한도 (고급)</span>${ico('chevron-down')}</summary>
          <div class="bt-grid2">
            ${field('원작 자료 최대 글자', '<input id="bt_refmax" class="bt-input bt-num" type="number" min="1000" max="200000" step="1000">')}
            ${field('평가 최대 토큰', '<input id="bt_evaltokens" class="bt-input bt-num" type="number" min="2000" max="64000" step="500">')}
            ${field('프로필 최대 토큰', '<input id="bt_proftokens" class="bt-input bt-num" type="number" min="4000" max="64000" step="500">')}
            ${field('테스트 메시지 최대 토큰', '<input id="bt_testertokens" class="bt-input bt-num" type="number" min="1024" max="16000" step="256">')}
          </div>
          <p class="bt-note">결과가 중간에 잘리면 올리고, 모델이 길이 제한으로 거절하면 내려요. 모르겠으면 그대로 두세요.</p>
        </details>
        <div class="bt-actions bt-actions-end">
          <button type="button" id="bt_ailog_s" class="bt-btn bt-btn-sm">${ico('file-lines')}<span>AI에 보낸 내용 보기</span></button>
        </div>
        <p class="bt-note">최근 AI 요청 5개의 지시문·자료·답을 그대로 보여 줘요. 원작 자료나 캐해 방향이 정말 들어갔는지 확인할 때 쓰세요.</p>
      </section>
        </div>
      </details>
      <details class="bt-set" id="bt_setgrp_apply">
        <summary>${ico('file-import')}<span class="bt-set-title"><b>제안 적용</b><small>카드에 넣는 방식과 검증</small></span>${ico('chevron-down')}</summary>
        <div class="bt-set-body">
      <section class="bt-card" id="bt_set_apply">
        ${cardHead('Apply', '제안 적용', '카드를 고칠 때 어떻게 넣고, 효과를 어떻게 확인할지 정해요.')}
        ${field('넣는 방식', `<select id="bt_applymode" class="bt-input">
            <option value="merge">알맞은 자리에 고쳐 넣기 (추천 · 부딪히는 문장은 바꿈)</option>
            <option value="append">끝에 붙이기</option>
          </select>`)}
        <div class="bt-switches">
          ${toggle('verifyapply', '적용한 뒤 자동으로 검증', '같은 테스트 메시지로 고친 카드를 다시 테스트·평가해서, 좋아졌을 때만 남기고 아니면 되돌려요')}
        </div>
        <div class="bt-grid2">
          ${field('검증 기준', `<select id="bt_verifyrule" class="bt-input">
              <option value="strict">좋아졌을 때만 남기기 (+3점)</option>
              <option value="lenient">나빠졌을 때만 되돌리기 (−3점)</option>
            </select>`)}
          ${field('검증 테스트 횟수', '<input id="bt_verifyruns" class="bt-input bt-num" type="number" min="1" max="4" step="1">', '고친 카드로 돌릴 횟수. 많을수록 정확하지만 오래 걸려요')}
        </div>
        <p class="bt-note">재미 점수가 5점 이상 떨어지면 원작 점수가 올라도 되돌려요. 평가 점수는 매번 ±2~3점쯤 흔들려서, 그 안의 차이는 “차이 없음”으로 봐요.</p>
      </section>
        </div>
      </details>
      <details class="bt-set" id="bt_setgrp_reroll">
        <summary>${ico('gauge')}<span class="bt-set-title"><b>속도와 다시 요청</b><small>자동 리롤, 턴 사이 대기</small></span>${ico('chevron-down')}</summary>
        <div class="bt-set-body">
      <section class="bt-card" id="bt_set_reroll">
        ${cardHead('Timing', '속도와 다시 요청', '응답을 기다리는 동안 패널 아래쪽(접으면 위쪽)에 다시 요청 버튼이 생겨요. 시간을 정해두면 자동으로도 다시 보내요.')}
        <div class="bt-grid2">
          ${field('자동 리롤 (초)', '<input id="bt_rerollsec" class="bt-input bt-num" type="number" min="0" max="1800" step="10">', '0이면 끔')}
          ${field('자동 리롤 횟수', '<input id="bt_rerollmax" class="bt-input bt-num" type="number" min="0" max="5" step="1">', '요청 하나당')}
        </div>
        ${field('턴 사이 대기 (ms)', '<input id="bt_delay" class="bt-input bt-num" type="number" min="0" max="30000" step="100">', '자동 테스트에서 다음 메시지를 보내기 전 쉬는 시간')}
        <p class="bt-note">생각(Reasoning)하는 모델은 긴 평가에 몇 분씩 걸리기도 해요. 너무 짧게 잡으면 멀쩡한 요청도 다시 보내니 2~3분 이상을 추천해요.</p>
      </section>
        </div>
      </details>
      <details class="bt-set" id="bt_setgrp_prompts">
        <summary>${ico('pen-to-square')}<span class="bt-set-title"><b>AI 지시</b><small>지시문에 더할 내용, NSFW</small></span>${ico('chevron-down')}</summary>
        <div class="bt-set-body">
${customPromptCardHtml()}
${nsfwSettingsCardHtml()}
        </div>
      </details>
      <details class="bt-set" id="bt_setgrp_screen">
        <summary>${ico('palette')}<span class="bt-set-title"><b>화면·알림·백업</b><small>색, 글자 크기, 완료 알림, 서버 백업</small></span>${ico('chevron-down')}</summary>
        <div class="bt-set-body">
      <section class="bt-card" id="bt_set_ui">
        ${cardHead('Interface', '화면')}
        <div class="bt-grid2">
          ${field('강조 색', `<select id="bt_accent" class="bt-input">
              <option value="periwinkle">보라빛 파랑 (기본)</option>
              <option value="champagne">샴페인 골드</option>
              <option value="lavender">라벤더</option>
              <option value="sage">세이지</option>
              <option value="rose">로즈</option>
              <option value="ice">아이스 블루</option>
              <option value="theme">테마 색 따르기</option>
            </select>`)}
          ${field('글자 크기', `<select id="bt_textsize" class="bt-input">
              <option value="sm">작게</option>
              <option value="md">보통</option>
              <option value="lg">크게</option>
              <option value="xl">아주 크게</option>
            </select>`, '패널 본문에만')}
        </div>
        <div class="bt-switches">
          ${toggle('automin', '모바일 테스트 중 패널 자동 접기')}
        </div>
        <div class="bt-actions" id="bt_resetpos_row">
          <button type="button" id="bt_resetpos" class="bt-btn bt-btn-sm">${ico('arrows-to-dot')}<span>패널 위치·크기 초기화</span></button>
        </div>
      </section>
      <section class="bt-card" id="bt_set_sound">
        ${cardHead('Sound', '완료 알림', '테스트·평가·검증·진단처럼 오래 걸리는 작업이 끝나면 알려줘요.')}
        <div class="bt-switches">
          ${toggle('soundon', '완료 알림음')}
        </div>
        <div class="bt-grid2 bt-sound-grid">
          ${field('소리', `<select id="bt_soundtype" class="bt-input">${Object.entries(SOUND_TYPES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>`)}
          <div class="bt-field"><label class="bt-field-label">크기 <span class="bt-field-hint" id="bt_soundvol_n"></span></label><input id="bt_soundvol" class="bt-range" type="range" min="0" max="100" step="5"></div>
        </div>
        <div class="bt-actions">
          <button type="button" id="bt_soundtest" class="bt-btn bt-btn-sm">${ico('volume-high')}<span>미리 듣기</span></button>
          <button type="button" id="bt_soundtest_err" class="bt-btn bt-btn-sm">${ico('triangle-exclamation')}<span>실패음 듣기</span></button>
        </div>
        <div class="bt-switches">
          ${toggle('soundonerror', '실패했을 때도 울리기', '실패는 낮은 두 음으로 구분돼요')}
          ${toggle('vibrate', '진동 (모바일)', '안드로이드 크롬 등 진동을 지원하는 기기에서만')}
          ${toggle('notify', '다른 탭에 있을 때 브라우저 알림', '처음 켤 때 브라우저가 허락을 물어봐요')}
        </div>
      </section>
      <section class="bt-card" id="bt_set_backup">
        ${cardHead('Backup', 'ST 서버 백업', '원작 자료·기준표·평가 기록·표시는 이 브라우저에만 저장돼요. 바뀔 때마다 몇 초 뒤 내 SillyTavern 서버의 <code>user/files</code> 폴더에도 복사해 두고, 브라우저 자료가 비었거나 다른 기기에서 더 최근에 저장했으면 자동으로 가져와요.')}
        <div class="bt-switches">
          ${toggle('backupon', 'ST 서버에 자동 백업 (추천)', '하루에 한 개씩 7일치를 따로 남겨요. NSFW 프로필도 함께 저장돼요. 외부로는 보내지 않아요.')}
        </div>
        <p class="bt-note" id="bt_backup_status"></p>
        <div class="bt-actions bt-actions-split">
          <button type="button" id="bt_backup_now" class="bt-btn">${ico('cloud-arrow-up')}<span>지금 백업</span></button>
          <button type="button" id="bt_backup_restore" class="bt-btn">${ico('cloud-arrow-down')}<span>서버에서 가져오기</span></button>
        </div>
        <p class="bt-note">두 기기의 자료가 다르면 캐릭터마다 <b>더 최근에 저장된 쪽</b>을 써요. 아무것도 지우지 않아요. 설정(연결·화면 등)은 SillyTavern이 원래 서버에 저장해요.</p>
      </section>
        </div>
      </details>
    </div>
  </div>

  <div class="bt-resize bt-resize-l" data-edge="l" title="끌어서 폭 조절" aria-hidden="true"></div>
  <div class="bt-resize bt-resize-r" data-edge="r" title="끌어서 폭 조절" aria-hidden="true"></div>
  <div class="bt-resize bt-resize-b" data-edge="b" title="끌어서 높이 조절" aria-hidden="true"></div>
  <div class="bt-resize bt-resize-br" data-edge="br" title="끌어서 크기 조절" aria-hidden="true"></div>
  <footer class="bt-footer" data-state="idle">
    <span class="bt-status-dot" aria-hidden="true"></span>
    <span id="bt_status" class="bt-status">대기 중</span>
    <button type="button" id="bt_reroll" class="bt-btn bt-btn-sm bt-reroll" style="display:none" title="응답이 너무 오래 걸리면 눌러서 같은 요청을 다시 보내요">${ico('rotate-right')}<span>다시 요청</span></button>
    <button type="button" id="bt_retry" class="bt-btn bt-btn-sm bt-retry" style="display:none">${ico('rotate-right')}<span>다시 만들기</span></button>
    <button type="button" id="bt_stop_f" class="bt-btn bt-btn-sm bt-btn-danger bt-stop-f" style="display:none" title="지금 하는 작업을 멈춰요">${ico('stop')}<span>중단</span></button>
  </footer>
</div>`;
    document.body.insertAdjacentHTML('beforeend', html);
    bindPanel();
}

function fillProfileSelect(sel, value) {
    const profiles = getProfiles();
    sel.innerHTML = `<option value="">현재 연결 사용</option>` +
        profiles.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('');
    sel.value = profiles.some(p => p.id === value) ? value : '';
}

function bindPanel() {
    const s = getSettings();

    $id('close').addEventListener('click', () => togglePanel(false));
    $id('minimize').addEventListener('click', () => setMinimized(!$id('panel').classList.contains('bt-min')));
    $id('resetpos').addEventListener('click', resetPanel);
    $id('retry')?.addEventListener('click', () => { const fn = lastRetry; clearRetry(); if (fn && !running) fn(); });
    $id('help').addEventListener('click', toggleGuide);
    $id('gear').addEventListener('click', () => switchTab(curPage === 'settings' ? prevPage : 'settings'));
    makeDraggable();
    // remember which button started a job, so a failure can offer 다시 하기
    $id('panel').addEventListener('click', (e) => {
        if (running || verifying) return;
        const b = e.target.closest('button');
        if (!b || b.closest('.bt-header, .bt-tabs, .bt-footer, .bt-next, .bt-toolseg') || b.classList.contains('disabled')) return;
        lastJobButton = b;
    }, true);

    document.querySelectorAll('#bt_panel .bt-tab').forEach(tab => {
        tab.addEventListener('click', () => switchTab(tab.dataset.tab));
    });

    // Settings bindings
    const bindNum = (id, key) => {
        const el = $id(id);
        el.value = s[key];
        el.addEventListener('change', () => { s[key] = Number(el.value) || defaultSettings[key]; saveSettings(); });
    };
    const bindText = (id, key) => {
        const el = $id(id);
        el.value = s[key];
        el.addEventListener('input', () => { s[key] = el.value; saveSettings(); });
    };
    const bindCheck = (id, key) => {
        const el = $id(id);
        el.checked = !!s[key];
        el.addEventListener('change', () => { s[key] = el.checked; saveSettings(); });
    };
    bindNum('turns', 'turns');
    bindNum('evalmsgs', 'evalMessages');
    bindNum('refmax', 'refMaxChars');
    bindNum('evaltokens', 'evalMaxTokens');
    bindNum('delay', 'delayMs');
    bindNum('testertokens', 'testerMaxTokens');
    bindCheck('automin', 'autoMinimize');
    bindCheck('soundon', 'soundOn');
    bindCheck('soundonerror', 'soundOnError');
    bindCheck('vibrate', 'vibrateOn');
    bindCheck('notify', 'notifyOn');
    $id('notify').addEventListener('change', async (e) => {
        if (!e.target.checked) return;
        if (!('Notification' in window)) { toastr.warning('이 브라우저는 알림을 지원하지 않아요'); e.target.checked = false; s.notifyOn = false; saveSettings(); return; }
        if (Notification.permission !== 'granted') {
            const p = await Notification.requestPermission().catch(() => 'denied');
            if (p !== 'granted') { toastr.warning('브라우저 알림이 허락되지 않았어요'); e.target.checked = false; s.notifyOn = false; saveSettings(); }
        }
    });
    const st = $id('soundtype');
    st.value = SOUND_TYPES[s.soundType] ? s.soundType : 'chime';
    st.addEventListener('change', () => { s.soundType = st.value; saveSettings(); playSound('ok'); });
    const sv = $id('soundvol');
    const svn = $id('soundvol_n');
    sv.value = s.soundVolume;
    const paintVol = () => { svn.textContent = `${sv.value}%`; sv.style.setProperty('--bt-range', `${sv.value}%`); };
    paintVol();
    sv.addEventListener('input', () => { s.soundVolume = Number(sv.value); paintVol(); saveSettings(); });
    sv.addEventListener('change', () => playSound('ok'));
    $id('soundtest').addEventListener('click', () => playSound('ok'));
    $id('soundtest_err').addEventListener('click', () => playSound('error'));
    $id('panel').addEventListener('pointerdown', () => { if (s.soundOn) getAudio(); }, { passive: true });
    const ac = $id('accent');
    ac.value = s.accent;
    $id('panel').dataset.accent = s.accent;
    $id('panel').dataset.textsize = s.textSize || 'md';
    const ts = $id('textsize');
    ts.value = s.textSize || 'md';
    ts.addEventListener('change', () => { s.textSize = ts.value; $id('panel').dataset.textsize = ts.value; saveSettings(); });
    document.querySelectorAll('#bt_panel .bt-jump-btn').forEach(b => b.addEventListener('click', () => scrollPanelTo(document.getElementById(b.dataset.to))));
    // highlight the section currently under the jump bar of the visible page
    const spy = () => {
        const body = $id('body');
        const page = [...document.querySelectorAll('#bt_panel .bt-page')].find(p => p.style.display !== 'none');
        const jumpBtns = page ? [...page.querySelectorAll('.bt-jump-btn')] : [];
        if (!body || !jumpBtns.length) return;
        const line = body.getBoundingClientRect().top + 64;
        let cur = jumpBtns[0];
        for (const b of jumpBtns) {
            const el = document.getElementById(b.dataset.to);
            if (el && el.offsetParent && el.getBoundingClientRect().top <= line) cur = b;
        }
        jumpBtns.forEach(b => b.classList.toggle('active', b === cur));
    };
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (f => setTimeout(f, 16));
    $id('body').addEventListener('scroll', () => { if (!spy.q) { spy.q = raf(() => { spy.q = 0; spy(); }); } }, { passive: true });
    spy();
    ac.addEventListener('change', () => { s.accent = ac.value; $id('panel').dataset.accent = ac.value; applyScheme(); saveSettings(); });
    bindNum('proftokens', 'profileMaxTokens');
    const se = $id('searchengine');
    se.value = s.searchEngine;
    se.addEventListener('change', () => { s.searchEngine = se.value; saveSettings(); });
    bindVoicePage();
    bindNsfwUI();
    bindCustomPromptUI();
    bindDoctorPage();
    bindDietUI();
    $id('ab_runb').addEventListener('click', () => { if (!running) runAbB(); });
    $id('ab_pin').addEventListener('click', () => { if (!running) pinLatestAsA(); });
    const gm = $id('genmode');
    gm.value = s.genMode;
    gm.addEventListener('change', () => { s.genMode = gm.value; saveSettings(); });
    bindText('custom', 'customInstruction');
    bindText('language', 'language');
    bindCheck('newchat', 'newChat');
    bindCheck('autoeval', 'autoEvalAfterTest');
    bindCheck('benchscript', 'benchScript');
    bindCheck('failrecheck', 'failRecheck');
    bindCheck('passrecheck', 'passRecheck');
    bindCheck('backupon', 'backupOn');
    $id('backupon')?.addEventListener('change', () => { renderBackupStatus(); if (getSettings().backupOn) scheduleBackup(); });
    bindCheck('evaltwice', 'evalTwice');
    bindCheck('subq', 'subQuestions');
    $id('subq')?.addEventListener('change', () => renderCriteriaCard());
    $id('benchscript')?.addEventListener('change', async () => { const ch = getCurrentCharacter(); renderBenchNote(ch ? await loadCharData(ch) : null); });
    bindCheck('lorebook', 'includeLorebook');
    bindCheck('loreref', 'loreAsReference');
    bindCheck('pastelines', 'pasteKeepLines');
    const am = $id('applymode');
    am.value = s.applyMode === 'append' ? 'append' : 'merge';
    am.addEventListener('change', () => { s.applyMode = am.value; saveSettings(); });
    bindCheck('verifyapply', 'verifyAfterApply');
    const vr = $id('verifyrule');
    vr.value = s.verifyRule === 'lenient' ? 'lenient' : 'strict';
    vr.addEventListener('change', () => { s.verifyRule = vr.value; saveSettings(); });
    const vn = $id('verifyruns');
    vn.value = s.verifyRuns;
    vn.addEventListener('change', () => { s.verifyRuns = Math.max(1, Math.min(4, Number(vn.value) || 2)); vn.value = s.verifyRuns; saveSettings(); });
    const em = $id('evalmode');
    em.value = s.evalMode === 'classic' ? 'classic' : 'criteria';
    em.addEventListener('change', () => { s.evalMode = em.value; saveSettings(); refreshCollapsibles(); });
    const pl = $id('pastelang');
    pl.value = ['en', 'card', 'ko'].includes(s.pasteLang) ? s.pasteLang : 'card';
    pl.addEventListener('change', () => { s.pasteLang = pl.value; saveSettings(); });

    const scen = $id('scenario');
    scen.value = s.scenario;
    scen.addEventListener('change', () => { s.scenario = scen.value; saveSettings(); });
    const us = $id('userstyle');
    us.value = USER_STYLES[s.userStyle] ? s.userStyle : 'basic';
    us.addEventListener('change', async () => { s.userStyle = us.value; saveSettings(); const ch = getCurrentCharacter(); renderBenchNote(ch ? await loadCharData(ch) : null); });

    bindNum('rerollsec', 'autoRerollSec');
    bindNum('rerollmax', 'autoRerollMax');
    bindCheck('testpromptvoice', 'testPromptVoice');
    const tp = $id('testpreset');
    fillPresetSelect(tp, s.testPreset);
    tp.addEventListener('focus', () => fillPresetSelect(tp, s.testPreset));
    tp.addEventListener('change', () => { s.testPreset = tp.value; saveSettings(); renderTestPromptNote(); });
    $id('reroll').addEventListener('click', requestReroll);
    $id('reroll_h').addEventListener('click', (e) => { e.stopPropagation(); requestReroll(); });
    renderTestPromptNote();
    for (const [id, key] of [['testerprofile', 'testerProfile'], ['evalprofile', 'evalProfile'], ['testprofile', 'testProfile']]) {
        const el = $id(id);
        fillProfileSelect(el, s[key]);
        el.addEventListener('focus', () => fillProfileSelect(el, s[key]));
        el.addEventListener('change', () => { s[key] = el.value; saveSettings(); renderTestPromptNote(); renderSameModelNote(); });
    }
    renderSameModelNote();

    // Source page
    $id('reftext').addEventListener('input', updateRefCount);
    for (const id of ['urls', 'reftext', 'authornote', 'timepoint', 'timepast']) $id(id).addEventListener('change', () => saveSourceFromUI(false));
    $id('savesrc').addEventListener('click', () => saveSourceFromUI(true));
    bindCaehUI();
    bindBuildUI();
    bindCriteriaUI();
    bindLegacyUI();
    bindBotKindUI();
    bindVoiceMember();
    bindKindDoctor();
    $id('fetch').addEventListener('click', onFetchClick);
    $id('guide_hide').addEventListener('click', hideGuide);
    initCollapsibles();
    bindPanelGo();

    // Test page
    $id('run').addEventListener('click', async () => {
        await saveSourceFromUI(false);
        if (pickedTestLangs().length) runLangTests();
        else runTest();
    });
    bindTestLangs();
    $id('stop').addEventListener('click', stopTest);
    $id('stop_f')?.addEventListener('click', stopTest);
    $id('stop_h')?.addEventListener('click', (e) => { e.stopPropagation(); stopTest(); });
    $id('evalchat').addEventListener('click', async () => { await saveSourceFromUI(false); runEvaluation({ useChat: true, range: currentEvalRange() }); });
    $id('evalscope').addEventListener('change', updateEvalScopeUI);
    $id('marks_clear').addEventListener('click', clearChatMarks);
    $id('ailog_r').addEventListener('click', openAiLog);
    $id('ailog_s').addEventListener('click', openAiLog);
    $id('backup_now').addEventListener('click', () => runBackup({ manual: true }));
    $id('backup_restore').addEventListener('click', () => restoreFromServer({ manual: true }));
    updateEvalScopeUI();
    renderBackupStatus();
    $id('evalcard').addEventListener('click', async () => { await saveSourceFromUI(false); runEvaluation({ useChat: false }); });
}

/** The message range picked in the test tab, or null for "recent messages". */
function currentEvalRange() {
    if ($id('evalscope')?.value !== 'range') return null;
    return { from: $id('evalfrom').value, to: $id('evalto').value };
}

function updateEvalScopeUI() {
    const on = $id('evalscope')?.value === 'range';
    if ($id('evalrange_box')) $id('evalrange_box').style.display = on ? '' : 'none';
    if ($id('evalrange_note')) $id('evalrange_note').style.display = on ? '' : 'none';
    const meta = $id('evalscope_meta');
    if (meta) {
        const last = arr(ctx().chat).length - 1;
        meta.textContent = last >= 0 ? `이 채팅 #0~#${last}` : '';
    }
}

/** A new chat starts with "recent messages" again (numbers belong to one chat). */
function resetEvalScope() {
    if ($id('evalscope')) $id('evalscope').value = 'recent';
    if ($id('evalfrom')) $id('evalfrom').value = '';
    if ($id('evalto')) $id('evalto').value = '';
    updateEvalScopeUI();
}

// v4.6: four tabs. 말투(voice) and 진단(doctor) pages share the 도구 tab; settings opens from the gear button.
const TOOL_PAGES = ['voice', 'doctor'];
let curPage = 'source';
let prevPage = 'source';
let lastToolPage = 'voice';

function switchTab(name) {
    if (name === 'tools') name = lastToolPage;
    if (TOOL_PAGES.includes(name)) lastToolPage = name;
    if (name !== 'settings') prevPage = name;
    curPage = name;
    const tab = TOOL_PAGES.includes(name) ? 'tools' : name;
    document.querySelectorAll('#bt_panel .bt-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
    document.querySelectorAll('#bt_panel .bt-page').forEach(p => { p.style.display = p.dataset.page === name ? '' : 'none'; });
    const seg = $id('toolseg');
    if (seg) {
        seg.style.display = tab === 'tools' ? '' : 'none';
        seg.querySelectorAll('.bt-seg-item').forEach(b => b.classList.toggle('active', b.dataset.tool === name));
    }
    const gear = $id('gear');
    if (gear) { gear.classList.toggle('active', name === 'settings'); gear.setAttribute('aria-pressed', String(name === 'settings')); }
    const body = $id('body');
    if (body) body.scrollTop = 0;
    applyScheme();
    renderNextStep();
    if (name === 'doctor') { runDoctorLocal(true); refreshDietList(); renderRescue(); }
    if (name === 'settings') {
        const s = getSettings();
        fillProfileSelect($id('testerprofile'), s.testerProfile);
        fillProfileSelect($id('evalprofile'), s.evalProfile);
        fillProfileSelect($id('testprofile'), s.testProfile);
        fillPresetSelect($id('testpreset'), s.testPreset);
    }
    if (name === 'test') renderTestPromptNote();
    if (name === 'source') fillBuildRefOptions();
}

/** v4.6: the panel has its own light and dark colours. SillyTavern's text colour says which one fits (dark text → light theme). */
function applyScheme() {
    const panel = $id('panel');
    if (!panel) return;
    const fg = probeRgb('var(--SmartThemeBodyColor, #e9e6e1)');
    if (!fg) return;
    const [r, g, b] = fg;
    panel.dataset.scheme = (0.299 * r + 0.587 * g + 0.114 * b) < 128 ? 'light' : 'dark';
    applyThemeAccent(panel);
}

/** v4.8.1: an sRGB colour as [r, g, b] (0-255), read the way the browser resolves it. */
function probeRgb(cssColor) {
    const probe = document.createElement('span');
    probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;color:${cssColor}`;
    document.body.appendChild(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    const m = c.replace(/^color\(srgb/, '').match(/[\d.]+/g);
    if (!m || m.length < 3) return null;
    const k = /^color\(/.test(c) ? 255 : 1;
    return m.slice(0, 3).map(v => Number(v) * k);
}

/**
 * v4.8.1: "테마 색 따르기" uses SillyTavern's quote colour, which can be light or dark, so the fixed text colours
 * for it could vanish. Picks black or white text on the accent, and darkens (light panel) or lightens (dark panel)
 * accent-coloured text until it reads on the panel's grey tiles and accent-tinted tags. Other accents use the stylesheet as is.
 */
function applyThemeAccent(panel) {
    const props = ['--bt-on-accent', '--bt-accent-ink'];
    const q = panel.dataset.accent === 'theme' ? probeRgb('var(--SmartThemeQuoteColor, #e18a24)') : null;
    if (!q) { props.forEach(p => panel.style.removeProperty(p)); return; }
    const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const lum = c => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const light = panel.dataset.scheme === 'light';
    const tile = light ? [236, 237, 240] : [35, 36, 40]; // --bt-surface-2 of design A
    const tinted = tile.map((v, i) => v + (q[i] - v) * 0.18); // an accent-tinted tag on that tile
    const toward = light ? [0, 0, 0] : [255, 255, 255];
    const reads = c => ratio(c, tile) >= 4.8 && ratio(c, tinted) >= 4.8;
    let ink = q;
    for (let t = 0.05; t <= 1.001 && !reads(ink); t += 0.05) ink = q.map((v, i) => v + (toward[i] - v) * t);
    const rgb = c => `rgb(${c.map(v => Math.round(v)).join(', ')})`;
    panel.style.setProperty('--bt-on-accent', ratio(q, [0, 0, 0]) >= ratio(q, [255, 255, 255]) ? '#000000' : '#ffffff');
    panel.style.setProperty('--bt-accent-ink', rgb(ink));
}

/** v4.6: one line under the tabs that says what to do next on this page. */
function renderNextStep() {
    const box = $id('next');
    if (!box) return;
    const hasRef = !!($id('reftext')?.value || '').trim();
    const res = $id('result');
    const hasResult = !!res && !!res.firstElementChild && !res.querySelector(':scope > .bt-empty');
    let text = '';
    let go = null;
    if (curPage === 'settings') { text = '바꾸면 바로 저장돼요.'; go = [`tab:${prevPage}`, 'arrow-left', '돌아가기']; }
    else if (!getCurrentCharacter()) text = '캐릭터와 1:1 채팅을 열면 쓸 수 있어요.';
    else if (curPage === 'source') {
        if (hasRef) { text = '자료가 준비됐어요. 이제 테스트해 보세요.'; go = ['tab:test', 'flask', '테스트로']; }
        else { text = '원작 위키 링크를 넣으면 원작과 비교해서 평가해요.'; go = ['el:bt_urls', 'link', '링크 넣기']; }
    } else if (curPage === 'test') {
        if (running) text = '진행 중이에요. 끝나면 결과 탭에 나와요.';
        else { text = hasRef ? '준비됐어요. 테스트를 시작해 보세요.' : '원작 자료가 없어도 테스트는 돼요. 원작과 비교만 빠져요.'; go = ['click:bt_run', 'play', '테스트 시작']; }
    } else if (curPage === 'result') {
        if (!hasResult) { text = '아직 결과가 없어요. 테스트를 돌리면 여기에 나와요.'; go = ['tab:test', 'flask', '테스트로']; }
        else if (res.querySelector(':scope > .bt-card-warn')) { text = '결과를 다 읽지 못했어요. 테스트 탭에서 한 번 더 평가해 보세요.'; go = ['tab:test', 'flask', '테스트로']; }
        else if ($id('fixfirst')) { text = '먼저 고칠 것부터 하나씩 카드에 넣어 보세요.'; go = ['el:bt_fixfirst', 'arrow-down', '보러 가기']; }
        else text = '점수와 기준별 근거를 확인해 보세요.';
    } else if (curPage === 'voice') text = '원작 대사와 비교해서 말투·성격이 맞는지 봐요.';
    else if (curPage === 'doctor') text = '카드를 진단하고, 겹치는 문장과 토큰을 줄여요.';
    box.innerHTML = `<span class="bt-next-label">지금 할 일</span><span class="bt-next-text">${escapeHtml(text)}</span>`
        + (go ? `<button type="button" class="bt-btn bt-btn-sm bt-next-btn" data-bt-go="${go[0]}">${ico(go[1])}<span>${go[2]}</span></button>` : '');
}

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
    if (running && !wasRunning) { runStartedAt = Date.now(); lastStatus = { kind: '', text: '' }; stopRequested = false; getAudio(); }
    if (!running && wasRunning && !verifying) { try { afterRunEnded(); } catch (e) { console.warn(LOG, e); } }
    if (!running && wasRunning && !verifying && Date.now() - runStartedAt > 1500 && lastStatus.kind !== 'stop') {
        notifyFinish(lastStatus.kind === 'error' || lastStatus.kind === 'warn' ? 'error' : 'ok', lastStatus.text);
    }
    wasRunning = running;
}

const STATUS_ICONS = [
    [/^(?:✅|↩️?)\s*/u, 'ok'], [/^(?:❌|⛔)\s*/, 'error'], [/^⚠️?\s*/, 'warn'], [/^⏹\s*/, 'stop'],
    [/^(?:🧪|💬|📝|🔎|📥|🌐|🧠|🗣|✨|🧩|🤖|🧮|🩺|🎭|🔞|✂️?|🧹|📚|📋|🔗|🪄|⚖️?|🚪|🗂️?|💾|👥|✍️?|🧭)\s*/u, 'busy'],
];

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
}

// ---------------------------------------------------------------------------
// Panel position / drag / minimize
// ---------------------------------------------------------------------------

function isNarrow() {
    return window.matchMedia('(max-width: 768px)').matches;
}

function setMinimized(min) {
    const panel = $id('panel');
    if (!panel) return;
    panel.classList.toggle('bt-min', !!min);
    applyPanelWidth();
    clampPanel();
}

/**
 * Scroll inside the panel only. (Element.scrollIntoView also scrolls SillyTavern's
 * page on some browsers — especially mobile Safari — which pushed the panel header
 * off-screen so it could not be moved or closed.)
 */
function scrollPanelTo(el) {
    const body = $id('body');
    if (!body || !el) return;
    openFoldedAncestors(el);
    const top = el.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 6;
    body.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    resetPageScroll();
}

/** SillyTavern's page itself never scrolls; undo any accidental page scroll. */
function resetPageScroll() {
    for (const el of [document.documentElement, document.body]) {
        if (el && (el.scrollTop || el.scrollLeft)) { el.scrollTop = 0; el.scrollLeft = 0; }
    }
    if (window.scrollY || window.scrollX) window.scrollTo(0, 0);
}

function viewportSize() {
    const vv = window.visualViewport;
    return { vw: vv?.width || window.innerWidth, vh: vv?.height || window.innerHeight };
}

function clampPanel() {
    const panel = $id('panel');
    if (!panel || panel.style.display === 'none') return;
    const { vw, vh } = viewportSize();
    if (isNarrow()) { panel.style.maxHeight = ''; return; } // phone: CSS makes it a full-screen sheet
    if (panel.classList.contains('bt-floating')) {
        const r = panel.getBoundingClientRect();
        const x = Math.min(Math.max(0, r.left), Math.max(0, vw - r.width));
        // keep the header always reachable and leave room for the body
        const y = Math.min(Math.max(0, r.top), Math.max(0, vh - 160));
        panel.style.left = `${x}px`;
        panel.style.top = `${y}px`;
        panel.style.maxHeight = `${Math.max(120, Math.min(vh - y - 8, isNarrow() ? vh * 0.85 : vh))}px`;
    } else {
        panel.style.maxHeight = '';
    }
}

function applyPanelWidth() {
    const panel = $id('panel');
    if (!panel) return;
    const w = Number(getSettings().panelWidth);
    const h = Number(getSettings().panelHeight);
    if (isNarrow() || panel.classList.contains('bt-min') || !h) panel.style.height = '';
    else panel.style.height = `${Math.max(320, Math.min(h, window.innerHeight - 16))}px`;
    if (isNarrow() || panel.classList.contains('bt-min') || !w) { panel.style.width = ''; return; }
    panel.style.width = `${Math.max(360, Math.min(w, window.innerWidth - 16))}px`;
}

function applyPanelPos() {
    applyPanelWidth();
    const panel = $id('panel');
    if (!panel) return;
    const pos = getSettings().panelPos;
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
        panel.classList.add('bt-floating');
        panel.style.left = `${pos.x}px`;
        panel.style.top = `${pos.y}px`;
        clampPanel();
    } else {
        panel.classList.remove('bt-floating');
        panel.style.left = '';
        panel.style.top = '';
        panel.style.maxHeight = '';
    }
}

function makeDraggable() {
    const panel = $id('panel');
    const handle = $id('header');
    let drag = null;

    handle.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        if (e.target.closest('.bt-icon')) return;
        if (isNarrow()) return; // phone: the panel is a fixed full-screen sheet
        const r = panel.getBoundingClientRect();
        drag = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top, moved: false, sx: e.clientX, sy: e.clientY };
        handle.setPointerCapture(e.pointerId);
    });

    handle.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) return;
        if (!drag.moved) {
            // switch from docked (CSS right/top) to free-floating coordinates
            const r = panel.getBoundingClientRect();
            panel.classList.add('bt-floating', 'bt-dragging');
            panel.style.left = `${r.left}px`;
            panel.style.top = `${r.top}px`;
            drag.moved = true;
        }
        e.preventDefault();
        panel.style.left = `${e.clientX - drag.dx}px`;
        panel.style.top = `${e.clientY - drag.dy}px`;
        clampPanel();
    });

    const end = (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const wasMoved = drag.moved;
        drag = null;
        panel.classList.remove('bt-dragging');
        try { handle.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
        if (wasMoved) {
            const r = panel.getBoundingClientRect();
            getSettings().panelPos = { x: Math.round(r.left), y: Math.round(r.top) };
            saveSettings();
        }
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);

    // double-click / double-tap header toggles minimize
    handle.addEventListener('dblclick', (e) => {
        if (e.target.closest('.bt-icon')) return;
        setMinimized(!panel.classList.contains('bt-min'));
    });

    window.addEventListener('resize', () => { applyPanelWidth(); clampPanel(); });

    // The panel itself must never scroll (only its body does). Browsers can still scroll an
    // overflow:hidden box when a hidden checkbox gets focus — undo that immediately.
    panel.addEventListener('scroll', () => { if (panel.scrollTop || panel.scrollLeft) { panel.scrollTop = 0; panel.scrollLeft = 0; } });

    // drag the left / right edge to change the width (desktop)
    for (const grip of panel.querySelectorAll('.bt-resize')) {
        let rs = null;
        grip.addEventListener('pointerdown', (e) => {
            if (isNarrow() || panel.classList.contains('bt-min')) return;
            e.preventDefault();
            e.stopPropagation();
            const r = panel.getBoundingClientRect();
            // switch to free-floating coordinates so both edges can move
            panel.classList.add('bt-floating', 'bt-resizing');
            panel.style.left = `${r.left}px`;
            panel.style.top = `${r.top}px`;
            panel.style.width = `${r.width}px`;
            panel.style.maxHeight = '';
            rs = { id: e.pointerId, edge: grip.dataset.edge, x: e.clientX, y: e.clientY, left: r.left, top: r.top, width: r.width, height: r.height };
            grip.setPointerCapture(e.pointerId);
        });
        grip.addEventListener('pointermove', (e) => {
            if (!rs || e.pointerId !== rs.id) return;
            const vw = window.innerWidth;
            const dx = e.clientX - rs.x;
            if (rs.edge === 'b' || rs.edge === 'br') {
                const h = Math.max(320, Math.min(rs.height + (e.clientY - rs.y), window.innerHeight - rs.top - 4));
                panel.style.height = `${h}px`;
                if (rs.edge === 'b') return;
            }
            if (rs.edge === 'r' || rs.edge === 'br') {
                const w = Math.max(360, Math.min(rs.width + dx, vw - rs.left - 4));
                panel.style.width = `${w}px`;
            } else {
                const right = rs.left + rs.width;
                const left = Math.max(4, Math.min(rs.left + dx, right - 360));
                panel.style.left = `${left}px`;
                panel.style.width = `${right - left}px`;
            }
        });
        const end = (e) => {
            if (!rs || e.pointerId !== rs.id) return;
            rs = null;
            panel.classList.remove('bt-resizing');
            try { grip.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
            const r = panel.getBoundingClientRect();
            const s2 = getSettings();
            s2.panelWidth = Math.round(r.width);
            if (panel.style.height) s2.panelHeight = Math.round(r.height);
            s2.panelPos = { x: Math.round(r.left), y: Math.round(r.top) };
            saveSettings();
            clampPanel();
        };
        grip.addEventListener('pointerup', end);
        grip.addEventListener('pointercancel', end);
        grip.addEventListener('dblclick', () => { getSettings().panelWidth = null; saveSettings(); applyPanelWidth(); clampPanel(); });
    }
    window.visualViewport?.addEventListener('resize', clampPanel);
    // Esc closes the panel (desktop)
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && panel.style.display !== 'none' && panel.contains(document.activeElement || null)) togglePanel(false);
    });
}

let lastRetry = null;

/** After a failure, the footer offers one click to run the same job again. */
function offerRetry(label, fn) {
    lastRetry = fn;
    const b = $id('retry');
    if (!b) return;
    b.querySelector('span').textContent = label;
    b.title = `${label} — 방금 실패한 작업을 같은 설정으로 다시 해요`;
    b.style.display = '';
}

function clearRetry() {
    lastRetry = null;
    const b = $id('retry');
    if (b) b.style.display = 'none';
}

/** 중단 buttons (test page, footer, header) show whenever any job runs. */
function updateStopUI() {
    const busy = running || !!verifying;
    for (const id of ['stop', 'stop_f', 'stop_h']) {
        const b = $id(id);
        if (!b) continue;
        b.style.display = busy ? '' : 'none';
        b.classList.toggle('disabled', busy && stopRequested);
        const sp = b.querySelector('span');
        if (sp) sp.textContent = busy && stopRequested ? '멈추는 중…' : '중단';
    }
}

function updateRunState() {
    trackRunForSound();
    if (running) clearRetry();
    const run = $id('run');
    if (!run) return;
    updateStopUI();
    for (const id of ['run', 'evalchat', 'evalcard', 'fetch', 'buildprofile', 'autonames', 'diet_run', 'ref_diet', 'anchor_grab', 'anchor_pin', 'cont_run', 'nsfw_run', 'build_run', 'build_write', 'build_review', 'build_again', 'fact_redo']) {
        $id(id)?.classList.toggle('disabled', running);
    }
    document.querySelectorAll('#bt_panel .bt-vset-btn').forEach(b => b.classList.toggle('disabled', running));
    $id('restyle_run')?.classList.toggle('disabled', running || !restyleSource());
    for (const id of ['whole_run', 'whole_fix', 'whole_applyall']) $id(id)?.classList.toggle('disabled', running);
    $id('panel')?.classList.toggle('bt-busy', running);
    renderActiveStrip();
    if (running) { $id('ab_runb')?.classList.add('disabled'); $id('ab_pin')?.classList.add('disabled'); }
    else { const ch = getCurrentCharacter(); if (ch) loadCharData(ch).then(renderAbPanel); }
    renderNextStep();
}

function updateRefCount() {
    const len = ($id('reftext')?.value || '').length;
    const max = getSettings().refMaxChars;
    const el = $id('refcount');
    if (el) el.textContent = len ? `${len.toLocaleString()}자${len > max ? ` · 평가에는 앞 ${max.toLocaleString()}자만 사용` : ''}` : '';
    if (curPage === 'source') renderNextStep();
}

let refreshSeq = 0;
async function refreshPanelForChar() {
    if (!$id('panel')) return;
    const seq = ++refreshSeq; // v4.11.1: a slower earlier refresh (another character) must not fill the panel last
    const char = getCurrentCharacter();
    $id('charname').textContent = char ? char.name : '캐릭터 없음';
    const data = await loadCharData(char);
    if (seq !== refreshSeq) return;
    resolveCharWorld(char).catch(() => {});
    renderBotKindUI(data);
    $id('urls').value = arr(data.urls).join('\n');
    $id('reftext').value = data.refText || '';
    $id('authornote').value = data.authorNote || '';
    $id('timepoint').value = data.timePoint || '';
    $id('timepast').value = data.timePast || '';
    $id('caehbase').value = data.caehBase || '';
    $id('caehcaution').value = data.caehCaution || '';
    $id('anchor').value = data.anchorText || '';
    $id('anchorbind').checked = !!data.anchorBind;
    $id('sourcelang').value = SOURCE_LANG[data.sourceLang] ? data.sourceLang : 'auto';
    renderAnchorMeta(data);
    renderAnchorNote();
    renderContPick(data);
    renderContResult(data.contLast);
    updateRefCount();
    renderHistory(arr(data.history));
    const vd = await loadVoiceData(char);
    if (seq !== refreshSeq) return;
    renderVoiceForChar(vd);
    renderDoctorForChar(data);
    renderAbPanel(data);
    renderBenchNote(data);
    renderLangResults(data);
    renderAbCompare(data);
    renderApplyLog(data);
    dietResults = {};
    renderDietResults();
    if ($id('ref_undo')) $id('ref_undo').style.display = data.refBackup ? '' : 'none';
    const dp = document.querySelector('#bt_panel .bt-page[data-page="doctor"]');
    if (dp && dp.style.display !== 'none') refreshDietList();
    if (data.history?.length) renderResult(data.history[0], ...comparablePrev(data.history, data.history[0]));
    else $id('result').innerHTML = resultEmptyHtml();
    setStatus(char ? '' : '캐릭터와 1:1 채팅을 열면 사용할 수 있어요.');
    syncRestyle(char);
    fillBuildUI();
    renderCriteriaCard(data);
    renderActiveStrip();
    renderNextStep();
}

async function saveSourceFromUI(notify) {
    const char = getCurrentCharacter();
    if (!char) { if (notify) btError('캐릭터 채팅을 먼저 열어주세요'); return; }
    const data = await loadCharData(char);
    data.urls = $id('urls').value.split('\n').map(x => x.trim()).filter(Boolean);
    data.refText = $id('reftext').value;
    data.authorNote = $id('authornote').value;
    const timeChanged = (data.timePoint || '') !== $id('timepoint').value;
    data.timePoint = $id('timepoint').value;
    data.timePast = $id('timepast').value;
    data.caehBase = $id('caehbase').value;
    data.caehCaution = $id('caehcaution').value;
    data.anchorBind = $id('anchorbind').checked;
    data.sourceLang = $id('sourcelang').value;
    data.botKind = $id('botkind').value;
    data.rosterText = $id('roster').value;
    if (data.anchorText !== $id('anchor').value) { data.anchorText = $id('anchor').value; data.anchorTime = data.anchorText ? Date.now() : 0; }
    await saveCharData(char, data, { hand: ['urls', 'refText', 'authorNote', 'timePoint', 'timePast', 'caehBase', 'caehCaution', 'anchorBind', 'sourceLang', 'botKind', 'rosterText', 'anchorText', 'anchorTime'] });
    renderActiveStrip();
    if (timeChanged) renderCriteriaCard(data);
    if (notify) toastr.success(`${char.name}의 원작 자료를 저장했어요`);
}

async function onFetchClick() {
    if (running) return;
    const char = getCurrentCharacter();
    if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
    const urls = $id('urls').value.split('\n').map(x => x.trim()).filter(Boolean);
    if (!urls.length) { toastr.warning('링크를 넣어주세요'); return; }

    running = true;
    updateRunState();
    const chunks = [];
    const failed = [];
    const results = await withTimer(`📥 링크 ${urls.length}개 동시에 불러오는 중…`,
        Promise.allSettled(urls.map(url => fetchReference(url))));
    results.forEach((res, i) => {
        if (res.status === 'fulfilled') {
            chunks.push(`===== 출처: ${urls[i]} =====\n${res.value}`);
        } else {
            console.warn(LOG, 'fetch failed', urls[i], res.reason);
            failed.push(`${urls[i]}\n  → ${res.reason?.message || res.reason}`);
        }
    });
    running = false;
    updateRunState();

    if (chunks.length) {
        const prev = $id('reftext').value.trim();
        const joined = chunks.join('\n\n');
        $id('reftext').value = $id('append').checked && prev ? `${prev}\n\n${joined}` : joined;
        updateRefCount();
        await saveSourceFromUI(false);
    }
    if (failed.length) {
        setStatus(`⚠️ ${chunks.length}개 성공, ${failed.length}개 실패:\n${failed.join('\n')}`);
        toastr.warning(`일부 링크를 불러오지 못했어요 (${failed.length}개). 아래 상태창을 확인해 주세요.`);
    } else {
        setStatus(`✅ ${chunks.length}개 링크 불러오기 완료`);
        toastr.success('원작 자료를 불러왔어요');
    }
}

function renderList(items, cls = '') {
    if (!Array.isArray(items) || !items.length) return '';
    return `<ul class="bt-list ${cls}">${items.map(x => `<li>${escapeHtml(typeof x === 'string' ? x : JSON.stringify(x))}</li>`).join('')}</ul>`;
}

const SEV_LABEL = { high: '심각', medium: '보통', low: '사소' };
const SEV_ORDER = { high: 0, medium: 1, low: 2 };
const ACTION_LABEL = { add: '추가', edit: '수정', remove: '삭제' };
const FIELD_LABEL = {
    description: 'Description', personality: 'Personality', scenario: 'Scenario', first_mes: '첫 메시지',
    mes_example: '예시 대사', lorebook: '로어북', system_prompt: '시스템 프롬프트', post_history: 'Post-History', author_note: '작가 노트', char_note: 'Character Note',
};

function sevTag(sev) {
    const k = SEV_ORDER[sev] !== undefined ? sev : 'low';
    return `<span class="bt-tag bt-sev-${k}">${SEV_LABEL[k]}</span>`;
}

function suggestionHtml(sg, i, copyCls, applyCls = '') {
    return `<article class="bt-sugg">
        <div class="bt-sugg-head">
            <span class="bt-tag">${escapeHtml(FIELD_LABEL[sg.field] || sg.field || '')}</span>
            <span class="bt-tag bt-tag-ghost">${escapeHtml(ACTION_LABEL[sg.action] || sg.action || '')}</span>
            ${funBadge(sg.fun_impact, sg.fun_note)}${contBadge(sg.continuity)}
            <span class="bt-sugg-btns">${copyBtn(copyCls, i)}${applyCls ? applyBtn(applyCls, i) : ''}</span>
        </div>
        <pre class="bt-paste">${escapeHtml(sg.text || '')}</pre>
        ${sg.reason ? `<div class="bt-prose bt-muted">${prose(sg.reason)}</div>` : ''}
        ${sg.fun_note ? `<div class="bt-fun-note ${String(sg.fun_impact).trim() === '-' ? 'down' : ''}">${ico('masks-theater')}<span>${escapeHtml(sg.fun_note)}</span></div>` : ''}
    </article>`;
}

function renderResult(entry, prevEntry, cmpNote = '') {
    const r = entry.result || {};
    const judged = Array.isArray(r.criteria) ? r.criteria.filter(x => x.verdict !== 'na').length : 0;
    const scopeBits = [entry.range ? `메시지 #${entry.range.from}~#${entry.range.to}만 평가` : '', entry.marksUsed ? `내 표시 반영: 좋음 ${entry.marksUsed.good} · 캐붕 ${entry.marksUsed.bad}${entry.marksUsed.dull ? ` · 노잼 ${entry.marksUsed.dull}` : ''}` : ''].filter(Boolean).join(' · ');
    const judgeNote = (Array.isArray(r.criteria) ? `<p class="bt-note bt-cmp-note">${ico('list-check')} 채점된 기준 ${judged}/${r.criteria.length}개${judged < r.criteria.length ? ' — 대화에서 확인할 기회가 없던 기준은 점수에서 빠져요' : ''}${prevEntry ? ` · ${new Date(prevEntry.time).toLocaleString()} 결과와 같은 조건으로 비교` : ''}</p>` : '')
        + (scopeBits ? `<p class="bt-note bt-cmp-note">${ico('crosshairs')} ${escapeHtml(scopeBits)}</p>` : '');
    const cmpHtml = cmpNote ? `<p class="bt-note bt-cmp-note bt-cmp-warn">${ico('scale-unbalanced')} ${escapeHtml(cmpNote)}</p>` : '';
    const overall = Math.max(0, Math.min(100, Number(r.overall) || 0));
    const wob = r.wobble && Number.isFinite(Number(r.wobble.spread)) ? Number(r.wobble.spread) : null;
    const prevDelta = prevEntry?.result ? Math.abs(overall - Number(prevEntry.result.overall)) : null;
    const wobbleHtml = !Array.isArray(r.criteria) ? ''
        : wob !== null ? `<p class="bt-note bt-cmp-note">${ico('scale-unbalanced')} 흔들림 ±${wob}점 (두 번 채점: ${Number(r.wobble.a)}점 · ${Number(r.wobble.b)}점) · 두 번 판정이 다른 기준 ${Number(r.wobble.diff) || 0}개${prevDelta && prevDelta <= wob ? ` · 지난번과 차이 ${prevDelta}점은 흔들림 범위 안이라 진짜 차이로 보기 어려워요` : ''}</p>`
            : r.graded === 1 ? `<p class="bt-note bt-cmp-note">${ico('circle-info')} 한 번만 채점해서 흔들림을 몰라요. 설정 → 평가의 “두 번 채점해서 합치기”를 켜면 보여요.</p>` : '';
    const hasFun = r.fun !== undefined && r.fun !== null && r.fun !== '';
    const fun = Math.max(0, Math.min(100, Number(r.fun) || 0));
    const prevOverall = prevEntry?.result ? Number(prevEntry.result.overall) : null;

    const cats = arr(r.categories).map(cat => meterHtml(escapeHtml(cat.name), cat.score, { sub: cat.comment })).join('');

    const issues = [...arr(r.issues)].sort((a, b) => (SEV_ORDER[a.severity] ?? 3) - (SEV_ORDER[b.severity] ?? 3)).map(it => `
        <article class="bt-issue bt-sev-line-${SEV_ORDER[it.severity] !== undefined ? it.severity : 'low'}">
            <div class="bt-issue-head">${sevTag(it.severity)}<span class="bt-issue-cat">${escapeHtml(it.category || '')}</span></div>
            <div class="bt-prose">${prose(it.problem)}</div>
            ${it.evidence ? `<blockquote class="bt-quote">${escapeHtml(it.evidence)}</blockquote>` : ''}
            <dl class="bt-dl">
                ${it.canon ? `<dt>원작</dt><dd>${escapeHtml(it.canon)}</dd>` : ''}
                ${it.fix ? `<dt>수정</dt><dd class="bt-accent-text">${escapeHtml(it.fix)}</dd>` : ''}
            </dl>
        </article>`).join('');

    const crit = Array.isArray(r.criteria) && r.criteria.length;
    const sugg = crit ? '' : arr(r.card_suggestions).map((sg, i) => suggestionHtml(sg, i, 'bt-copy', 'bt-res-apply')).join('');
    const when = new Date(entry.time).toLocaleString();
    const capA = crit ? '기준 점수' : '원작 일치도';
    const capB = crit ? '재미 기준' : '재미·몰입';
    const critParts = crit ? criteriaResultHtml(entry, prevEntry) : null;

    $id('result').innerHTML = `
        ${hasFun ? `<section class="bt-card bt-hero bt-hero-dual">
            <div class="bt-hero-pair">
                <div class="bt-hero-cell">${ringHtml(overall, 'md')}<span class="bt-hero-caption">${capA} ${deltaHtml(overall, prevOverall)}</span></div>
                <div class="bt-hero-cell">${ringHtml(fun, 'md')}<span class="bt-hero-caption">${capB} ${deltaHtml(fun, prevEntry?.result?.fun)}</span></div>
            </div>
            <div class="bt-hero-meta bt-hero-meta-center">
                <span class="bt-eyebrow">${entry.mode === 'card' ? '카드만 평가' : '대화 평가'}</span>
                <h3>평가 결과</h3>
                <div class="bt-hero-sub"><span>${escapeHtml(when)}</span></div>
            </div>
        </section>` : `<section class="bt-card bt-hero">
            ${ringHtml(overall)}
            <div class="bt-hero-meta">
                <span class="bt-eyebrow">${entry.mode === 'card' ? '카드만 평가' : '대화 평가'}</span>
                <h3>${capA}</h3>
                <div class="bt-hero-sub">${deltaHtml(overall, prevOverall)}<span>${escapeHtml(when)}</span></div>
            </div>
        </section>`}
        ${strictScoreNotes(entry)}${critParts ? critParts.head : ''}
        ${cmpHtml}${judgeNote}${wobbleHtml}
        ${r.summary ? `<section class="bt-card bt-summary">${ico('quote-left')}<div class="bt-prose">${prose(r.summary)}</div></section>` : ''}
        ${entry.nsfwUsed ? `<section class="bt-card bt-nsfw-eval-info">
            <div class="bt-nsfw-eval-head">${ico('sparkles')}<span>NSFW 프로필 반영</span></div>
            ${entry.nsfwConfidence ? `<div class="bt-nsfw-conf bt-conf-row-${escapeHtml(entry.nsfwConfidence)}">${ico('gauge-high')}<span class="bt-nsfw-conf-label">신뢰도</span>${confTag(entry.nsfwConfidence)}${entry.nsfwConfidenceNote ? `<small>${escapeHtml(entry.nsfwConfidenceNote)}</small>` : ''}</div>` : ''}
            ${entry.nsfwRequest ? `<div class="bt-nsfw-eval-req">${ico('quote-left')}<div><span class="bt-sub-label">NSFW 요청사항</span><p>${escapeHtml(truncate(entry.nsfwRequest, 300))}</p></div></div>` : ''}
        </section>` : ''}
        ${critParts ? critParts.tail : ''}
        ${cats ? `<section class="bt-card">${cardHead('', crit ? '묶음별 점수' : '항목별 점수')}<div class="bt-meters">${cats}</div></section>` : ''}
        ${r.per_character?.length ? `<section class="bt-card">${cardHead('', '캐릭터별')}<div class="bt-meters">${r.per_character.map(c => meterHtml(escapeHtml(c.name || ''), c.score ?? null, { sub: c.comment })).join('')}</div></section>` : ''}
        ${r.strengths?.length ? `<section class="bt-card">${cardHead('', '잘 된 점')}${renderList(r.strengths, 'bt-list-check')}</section>` : ''}
        ${issues && !crit ? `<section class="bt-card">${cardHead('', '수정이 필요한 점')}<div class="bt-stack">${issues}</div></section>` : ''}
        ${sugg ? `<section class="bt-card">${cardHead('', '카드 수정 제안', '복사해서 캐릭터 카드에 붙여넣으세요.')}<div class="bt-stack">${sugg}</div></section>` : ''}
        ${r.missing_info?.length ? `<section class="bt-card">${cardHead('', '카드에 빠진 원작 정보')}${renderList(r.missing_info)}</section>` : ''}
        <div class="bt-actions bt-actions-end"><button type="button" id="bt_copyall" class="bt-btn">${ico('clipboard')}<span>결과 전체 복사</span></button></div>`;

    const el = $id('result');
    if (crit) bindCriteriaResult(el, r);
    el.querySelectorAll('.bt-copy').forEach(btn => btn.addEventListener('click', () => {
        copyText(arr(r.card_suggestions)[Number(btn.dataset.idx)]?.text || '');
    }));
    el.querySelectorAll('.bt-res-apply').forEach(btn => btn.addEventListener('click', () => {
        const sg = arr(r.card_suggestions)[Number(btn.dataset.idx)];
        if (sg) openApplyDialog({ field: sg.field, text: sg.text || '', reason: sg.reason || '' });
    }));
    $id('copyall').addEventListener('click', () => copyText(resultToMarkdown(entry)));
    renderNextStep();
}

function renderRawResult(raw, where = 'result') {
    const html = `<section class="bt-card bt-card-warn">
        ${cardHead('Format error', '결과를 표로 만들지 못했어요', 'AI가 정해진 형식으로 쓰지 못해서 원문을 그대로 보여드려요.<br>한 번 더 누르면 대부분 정상으로 나와요. 계속 이러면 설정에서 평가용 연결을 바꿔보세요.')}
        <pre class="bt-paste">${escapeHtml(raw)}</pre>
    </section>`;
    if (where === 'voice') {
        $id('voice_result').innerHTML = html;
        switchTab('voice');
        scrollPanelTo($id('voice_result'));
    } else {
        $id('result').innerHTML = html;
        switchTab('result');
    }
}

function resultToMarkdown(entry) {
    const r = entry.result || {};
    const lines = [`# 원작 일치도 ${r.overall}%`, '', r.summary || '', ''];
    if (entry.nsfwUsed) {
        lines.push('## NSFW 프로필 반영');
        if (entry.nsfwConfidence) lines.push(`- 신뢰도: ${CONF_LABEL[entry.nsfwConfidence] || entry.nsfwConfidence}${entry.nsfwConfidenceNote ? ` · ${entry.nsfwConfidenceNote}` : ''}`);
        if (entry.nsfwRequest) lines.push(`- 요청사항: ${entry.nsfwRequest}`);
        lines.push('');
    }
    if (r.criteria?.length) {
        lines.push('## 기준표 결과');
        r.criteria.forEach(c => lines.push(`- [${CRIT_VERDICT[c.verdict]?.label || c.verdict}] ${c.text}${c.evidence ? `\n  - 근거: ${c.evidence}` : ''}${c.cause ? `\n  - 원인: ${c.cause}` : ''}${c.fix_paste ? `\n  - 고칠 문장 (${c.fix_where}): ${c.fix_paste}` : ''}`));
        lines.push('');
    }
    if (r.categories?.length) {
        lines.push('## 항목별 점수');
        r.categories.forEach(c => lines.push(`- ${c.name}: ${c.score}% — ${c.comment || ''}`));
        lines.push('');
    }
    if (r.strengths?.length) { lines.push('## 잘 된 점'); r.strengths.forEach(x => lines.push(`- ${x}`)); lines.push(''); }
    if (r.issues?.length) {
        lines.push('## 수정이 필요한 점');
        r.issues.forEach(i => lines.push(`- [${i.severity}] ${i.category}: ${i.problem}${i.evidence ? `\n  - 근거: ${i.evidence}` : ''}${i.canon ? `\n  - 원작: ${i.canon}` : ''}${i.fix ? `\n  - 수정: ${i.fix}` : ''}`));
        lines.push('');
    }
    if (r.card_suggestions?.length) {
        lines.push('## 카드 수정 제안');
        r.card_suggestions.forEach(s => lines.push(`- (${s.field} / ${s.action}) ${s.text}${s.reason ? `\n  - 이유: ${s.reason}` : ''}`));
        lines.push('');
    }
    if (r.missing_info?.length) { lines.push('## 카드에 빠진 원작 정보'); r.missing_info.forEach(x => lines.push(`- ${x}`)); }
    return lines.join('\n');
}

async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        toastr.success('복사했어요');
    } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        toastr.success('복사했어요');
    }
}

function renderHistory(history) {
    const el = $id('history');
    if (!el) return;
    if (!history.length) { el.innerHTML = `<p class="bt-note">기록이 없어요.</p>`; return; }
    // results measured with the same test messages get the same 대본 number — only those compare fairly
    const keys = [...new Set([...history].reverse().filter(h => h.mode === 'chat' && h.scriptKey).map(h => h.scriptKey))];
    el.innerHTML = `<p class="bt-note">같은 <b>대본</b> 번호끼리만 점수를 비교할 수 있어요. 대화가 다르면 같은 카드도 점수가 10점 넘게 흔들려요.</p>` + history.map((h, i) => {
        const sc = Number(h.result?.overall) || 0;
        const k = h.mode === 'chat' && h.scriptKey ? keys.indexOf(h.scriptKey) + 1 : 0;
        return `<button type="button" class="bt-hist-item" data-idx="${i}">
            <span class="bt-hist-score" style="color:${scoreColor(sc)}">${sc}<small>%</small></span>
            <span class="bt-hist-date">${escapeHtml(new Date(h.time).toLocaleString())}</span>
            <span class="bt-tag bt-tag-ghost">${h.mode === 'card' ? '카드' : k ? `대본 ${k}` : '대화'}</span>${h.lang && TEST_LANGS[h.lang] ? `<span class="bt-tag bt-tag-ghost">${TEST_LANGS[h.lang].label}</span>` : ''}${h.result?.criteria && !isStrictMethod(h.result.method) ? '<span class="bt-tag bt-tag-ghost">예전 채점</span>' : ''}
        </button>`;
    }).join('');
    el.querySelectorAll('.bt-hist-item').forEach(item => item.addEventListener('click', () => {
        const i = Number(item.dataset.idx);
        renderResult(history[i], ...comparablePrev(history, history[i]));
        scrollPanelTo($id('result'));
    }));
}

function resetPanel() {
    getSettings().panelPos = null;
    getSettings().panelWidth = null;
    getSettings().panelHeight = null;
    saveSettings();
    resetPageScroll();
    togglePanel(true);
    applyPanelPos();
    const body = $id('body');
    if (body) body.scrollTop = 0;
    toastr.info('봇 테스터 패널 위치를 초기화했어요');
}

function togglePanel(force) {
    buildPanel();
    const panel = $id('panel');
    const show = force ?? panel.style.display === 'none';
    panel.style.display = show ? '' : 'none';
    if (show) {
        panel.classList.remove('bt-min');
        applyScheme();
        resetPageScroll();
        applyPanelPos();
        refreshPanelForChar();
    }
}

function addMenuButton() {
    const menu = document.getElementById('extensionsMenu');
    if (!menu || document.getElementById('bt_menu_button')) return;
    menu.insertAdjacentHTML('beforeend', `
        <div id="bt_menu_button" class="list-group-item flex-container flexGap5">
            <div class="fa-solid fa-flask-vial extensionsMenuExtensionButton"></div>
            봇 테스터
        </div>`);
    document.getElementById('bt_menu_button').addEventListener('click', () => togglePanel(true));
}

function addSettingsDrawer() {
    const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!host || document.getElementById('bt_settings_drawer')) return;
    host.insertAdjacentHTML('beforeend', `
    <div id="bt_settings_drawer" class="extension_settings">
        <div class="inline-drawer">
            <div class="inline-drawer-toggle inline-drawer-header">
                <b>🧪 봇 테스터</b>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
            </div>
            <div class="inline-drawer-content">
                <p>요술봉(🪄) 메뉴의 <b>봇 테스터</b> 또는 <code>/bottest</code> 로 패널을 열 수 있어요.</p>
                <div class="flex-container">
                    <div id="bt_open_from_settings" class="menu_button"><i class="fa-solid fa-flask-vial"></i> 패널 열기</div>
                    <div id="bt_reset_from_settings" class="menu_button"><i class="fa-solid fa-arrows-to-dot"></i> 패널 위치·크기 초기화</div>
                </div>
            </div>
        </div>
    </div>`);
    document.getElementById('bt_open_from_settings').addEventListener('click', () => togglePanel(true));
    document.getElementById('bt_reset_from_settings').addEventListener('click', resetPanel);
}

function registerCommands() {
    const { SlashCommandParser, SlashCommand, SlashCommandNamedArgument, ARGUMENT_TYPE } = ctx();
    if (!SlashCommandParser || !SlashCommand) return;

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'bottest',
        callback: async () => { togglePanel(true); return ''; },
        helpString: '봇 테스터 패널을 엽니다.',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'bottest-doctor',
        callback: async (args) => {
            togglePanel(true);
            switchTab('doctor');
            const mode = String(args?.mode || 'card');
            if (mode === 'chat') await runChatDoctor();
            else if (mode === 'tokens') await runDoctorLocal(false);
            else await runCardDoctor();
            return '';
        },
        namedArgumentList: [
            SlashCommandNamedArgument.fromProps({
                name: 'mode',
                description: 'tokens = 토큰·구조 검사, card = AI 심층 진단, chat = 롤플 채팅 아쉬운 점',
                typeList: [ARGUMENT_TYPE.STRING],
                enumList: ['tokens', 'card', 'chat'],
                isRequired: false,
            }),
        ],
        helpString: '카드 진단: 토큰 과다, 금지문 과다, GPT·Claude·Gemini 적합도, 롤플 채팅의 아쉬운 점. 예: /bottest-doctor mode=chat',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'bottest-diet',
        callback: async () => { togglePanel(true); switchTab('doctor'); await refreshDietList(); scrollPanelTo($id('diet_card')); return ''; },
        helpString: '토큰 다이어트: 카드·로어북을 캐릭터성은 살리고 길이만 줄여요.',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'bottest-rescue',
        callback: async () => { togglePanel(true); switchTab('doctor'); await renderRescue(); scrollPanelTo($id('rescue_card')); return ''; },
        helpString: '캐붕 응급처치: 봇 테스터가 이 채팅에 넣은 것과 카드에서 바꾼 것을 보고 되돌려요.',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'bottest-nsfw',
        callback: async () => { togglePanel(true); switchTab('voice'); scrollPanelTo($id('nsfw_card')); await runNsfwProfile(); return ''; },
        helpString: 'NSFW 프로필 만들기 (캐릭터의 친밀한 장면 설정을 정리해요).',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'bottest-reset',
        callback: async () => { resetPanel(); return ''; },
        helpString: '봇 테스터 패널이 화면 밖으로 나가거나 안 움직일 때 위치를 초기화합니다.',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'bottest-close',
        callback: async () => { togglePanel(false); resetPageScroll(); return ''; },
        helpString: '봇 테스터 패널을 닫습니다.',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'bottest-run',
        callback: async (args) => { togglePanel(true); await runTest(args?.turns); return ''; },
        namedArgumentList: [
            SlashCommandNamedArgument.fromProps({
                name: 'turns',
                description: '테스트 턴 수',
                typeList: [ARGUMENT_TYPE.NUMBER],
                isRequired: false,
            }),
        ],
        helpString: 'AI가 유저 역할로 테스트 메시지를 보내고 (설정에 따라) 끝나면 평가합니다. 예: /bottest-run turns=8',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'bottest-voice',
        callback: async (args) => {
            togglePanel(true);
            switchTab('voice');
            const key = { jako: 'ja_ko', ja_ko: 'ja_ko', koen: 'ko_en', ko_en: 'ko_en', en: 'en_us_gb', en_us_gb: 'en_us_gb' }[String(args?.set || 'ja_ko').toLowerCase()] || 'ja_ko';
            await runVoiceCheck(key);
            return '';
        },
        namedArgumentList: [
            SlashCommandNamedArgument.fromProps({
                name: 'set',
                description: 'ja_ko = 일본어·한국어, ko_en = 한국어·영어, en = 미국식·영국식 영어',
                typeList: [ARGUMENT_TYPE.STRING],
                enumList: ['ja_ko', 'ko_en', 'en'],
                isRequired: false,
            }),
        ],
        helpString: '언어 짝별 말투·성격 검증. 예: /bottest-voice set=en (프로필이 없으면 먼저 만듭니다)',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'bottest-eval',
        callback: async (args) => {
            togglePanel(true);
            const range = args?.from !== undefined || args?.to !== undefined ? { from: args?.from ?? '', to: args?.to ?? '' } : null;
            await runEvaluation({ useChat: String(args?.mode || 'chat') !== 'card', range });
            return '';
        },
        namedArgumentList: [
            SlashCommandNamedArgument.fromProps({ name: 'from', description: '평가 시작 메시지 번호 (#번호)', typeList: [ARGUMENT_TYPE.NUMBER], isRequired: false }),
            SlashCommandNamedArgument.fromProps({ name: 'to', description: '평가 끝 메시지 번호 (#번호)', typeList: [ARGUMENT_TYPE.NUMBER], isRequired: false }),
            SlashCommandNamedArgument.fromProps({
                name: 'mode',
                description: 'chat = 현재 채팅 평가, card = 카드만 평가',
                typeList: [ARGUMENT_TYPE.STRING],
                enumList: ['chat', 'card'],
                isRequired: false,
            }),
        ],
        helpString: '원작 자료와 비교해서 원작 일치도(%)와 피드백을 보여줍니다.',
    }));
}

// ---------------------------------------------------------------------------
// Voice (말투) & personality (성격) verification
// ---------------------------------------------------------------------------

const VOICE_VERSIONS = {
    ja: { label: '일본어 원작', code: 'JA', lang: '日本語', desc: 'Japanese original (source text)' },
    en_us: { label: '미국식 영어', code: 'US', lang: 'American English', desc: 'American English (official English localization if it exists)' },
    en_gb: { label: '영국식 영어', code: 'UK', lang: 'British English', desc: 'British English (UK release if it differs; otherwise how the character would naturally sound in British English)' },
    ko_official: { label: '한국어 정발', code: 'KO', lang: '한국어', desc: 'Korean official licensed translation (정발본)' },
};

const FANON_LANGS = { ja: '일본 팬덤', en: '영어권 팬덤', ko: '한국 팬덤' };

const emptyNames = () => ({ ja: '', en: '', ko: '', seriesJa: '', seriesEn: '', seriesKo: '' });

// ---------- Web search (no links needed from the user) ----------

function decodeDdgHref(href) {
    try {
        const u = new URL(href, 'https://duckduckgo.com');
        const real = u.searchParams.get('uddg');
        return real ? decodeURIComponent(real) : u.href;
    } catch { return href; }
}

async function searchDuckDuckGo(query) {
    const html = await visit(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return [...doc.querySelectorAll('.result')].map(r => ({
        title: r.querySelector('.result__a')?.textContent?.trim() || '',
        url: decodeDdgHref(r.querySelector('.result__a')?.getAttribute('href') || ''),
        snippet: r.querySelector('.result__snippet')?.textContent?.trim() || '',
    })).filter(x => x.snippet);
}

async function searchBing(query) {
    const html = await visit(`https://www.bing.com/search?q=${encodeURIComponent(query)}&setlang=ko`);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return [...doc.querySelectorAll('li.b_algo')].map(r => ({
        title: r.querySelector('h2')?.textContent?.trim() || '',
        url: r.querySelector('h2 a')?.getAttribute('href') || '',
        snippet: (r.querySelector('.b_caption p, .b_lineclamp2, .b_lineclamp3, .b_lineclamp4')?.textContent || '').trim(),
    })).filter(x => x.snippet);
}

async function searchViaStApi(engine, query) {
    const res = await fetch(`/api/search/${engine}`, {
        method: 'POST',
        headers: ctx().getRequestHeaders(),
        body: JSON.stringify({ query }),
    });
    if (!res.ok) throw new Error(`${engine} 검색 실패 (HTTP ${res.status}) — API 키가 SillyTavern에 저장돼 있는지 확인해 주세요`);
    const data = await res.json();
    if (engine === 'tavily') return arr(data.results).map(r => ({ title: r.title, url: r.url, snippet: r.content }));
    return (data.organic || data.organic_results || []).map(r => ({ title: r.title, url: r.link, snippet: r.snippet }));
}

async function webSearch(query) {
    const engine = getSettings().searchEngine;
    if (engine && engine !== 'auto') return (await searchViaStApi(engine, query)).slice(0, 8);
    try {
        const r = await searchDuckDuckGo(query);
        if (r.length) return r.slice(0, 8);
    } catch (e) { console.warn(LOG, 'ddg failed', e); }
    try {
        return (await searchBing(query)).slice(0, 8);
    } catch (e) { console.warn(LOG, 'bing failed', e); return []; }
}

async function redditResearch(query) {
    const out = [];
    const json = JSON.parse(await visit(`https://www.reddit.com/search.json?q=${encodeURIComponent(query)}&limit=8&sort=relevance&t=all`, false));
    const posts = arr(json?.data?.children).map(c => c.data).filter(Boolean);
    for (const p of posts) {
        if (hasShip(`${p.title} ${p.selftext}`)) continue;
        out.push({
            title: `r/${p.subreddit}: ${p.title}`,
            url: `https://www.reddit.com${p.permalink}`,
            snippet: truncate(String(p.selftext || '').replace(/\s+/g, ' '), 500),
        });
    }
    // read top comments of the 2 most-commented threads
    const top = [...posts].sort((a, b) => (b.num_comments || 0) - (a.num_comments || 0)).slice(0, 2);
    await Promise.allSettled(top.map(async p => {
        const thread = JSON.parse(await visit(`https://www.reddit.com${p.permalink}.json?limit=15&sort=top`, false));
        const comments = arr(thread?.[1]?.data?.children)
            .map(c => c.data?.body).filter(b => b && !hasShip(b)).slice(0, 10)
            .map(b => '• ' + truncate(b.replace(/\s+/g, ' '), 350)).join('\n');
        if (comments) out.push({ title: `r/${p.subreddit} 댓글: ${p.title}`, url: `https://www.reddit.com${p.permalink}`, snippet: comments });
    }));
    return out;
}

function buildResearchQueries(n) {
    const q = [];
    const add = (group, query) => { if (query.replace(/["\s]/g, '').length > 2) q.push({ group, query }); };
    const ja = n.ja || n.ko || n.en;
    const en = n.en || n.ja;
    const ko = n.ko || n.ja;
    // speech
    add('speech-ja', `${ja} ${n.seriesJa} 口調 一人称 台詞`);
    add('speech-ja', `${ja} ${n.seriesJa} 方言 喋り方`);
    add('speech-en', `${en} ${n.seriesEn} quotes`);
    add('speech-en', `${en} ${n.seriesEn} dub voice accent English`);
    add('speech-ko', `${ko} ${n.seriesKo} 말투 정발 대사`);
    // fanon
    add('fanon-ja', `${ja} 解釈 性格 site:x.com -カプ -CP -夢 -受け -攻め`);
    add('fanon-ja', `${ja} ${n.seriesJa} 性格 解釈 考察 -カプ -CP -夢`);
    add('fanon-en', `${en} ${n.seriesEn} fanon characterization personality -ship -shipping -x`);
    add('fanon-en', `${en} personality site:x.com -ship -shipping`);
    add('fanon-ko', `${ko} 캐해 성격 site:x.com -커플링 -컾 -공수 -드림`);
    add('fanon-ko', `${ko} ${n.seriesKo} 캐해석 성격 -커플링 -컾 -공수`);
    return q;
}

async function runResearch(names) {
    const queries = buildResearchQueries(names);
    const jobs = queries.map(({ group, query }) => () => webSearch(query).then(r => ({ group, query, results: r })));
    if (names.en) {
        jobs.push(() => redditResearch(`${names.en} ${names.seriesEn}`.trim()).then(r => ({ group: 'fanon-reddit', query: 'reddit', results: r })));
    }
    // A burst of searches makes sites answer 429 and hang. Run 3 at a time, give each 20s,
    // skip a site after its first 429, and let the creator move on with what was found.
    rateLimitedHosts.clear();
    const settled = [];
    let next = 0; let done = 0; let skipped = false;
    let skipNow;
    const skipP = new Promise(r => { skipNow = r; });
    const me = { trigger: () => { skipped = true; skipNow(); } };
    currentReroll = me;
    showRerollUI(true, '자료 찾기 건너뛰기');
    const show = () => setStatus(`🌐 자료 찾는 중… ${done}/${jobs.length}${rateLimitedHosts.size ? ` · 429로 건너뛴 사이트 ${rateLimitedHosts.size}곳` : ''} · ‘자료 찾기 건너뛰기’를 누르면 모은 자료로 바로 넘어가요`);
    const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error('20초 안에 답이 없어서 건너뜀')), ms));
    const worker = async () => {
        while (!skipped && !stopRequested && next < jobs.length) {
            const job = jobs[next++];
            try {
                const v = await Promise.race([job(), timeout(20000), skipP.then(() => null)]);
                if (v) settled.push({ status: 'fulfilled', value: v });
            } catch (e) {
                settled.push({ status: 'rejected', reason: e });
            }
            done++;
            show();
        }
    };
    show();
    try {
        const stop = onStop();
        try { await Promise.race([Promise.all([worker(), worker(), worker()]), skipP, stop.promise]); } finally { stop.off(); }
        if (stopRequested) throw new Error('중단됨');
    } finally {
        if (currentReroll === me) { currentReroll = null; showRerollUI(false); }
    }
    const tasks = jobs;
    const blocks = [];
    const sources = [];
    const seen = new Set();
    let ok = 0;
    for (const s of settled) {
        if (s.status !== 'fulfilled') { console.warn(LOG, 'research failed', s.reason); continue; }
        const { group, query, results } = s.value;
        if (!results.length) continue;
        ok++;
        const lines = [];
        for (const r of results) {
            if (!r.url || seen.has(r.url + group)) continue;
            if (hasShip(`${r.title} ${r.snippet}`)) continue; // no coupling talk
            seen.add(r.url + group);
            lines.push(`- ${r.title}\n  ${r.url}\n  ${r.snippet}`);
            if (!sources.includes(r.url)) sources.push(r.url);
        }
        if (lines.length) blocks.push(`### [${group}] ${query}\n${lines.join('\n')}`);
    }
    return { text: truncate(blocks.join('\n\n'), 16000), sources, okCount: ok, total: tasks.length };
}

// ---------- Names auto-fill ----------

async function autofillNames(char, charData) {
    const s = getSettings();
    const system = 'You identify fictional characters. Output ONE JSON object only.';
    const prompt = [
        `[Card name] ${char.name}`,
        charData.__member ? `[Target] This card plays several characters; identify only "${charData.__member}".` : '',
        `[Card description excerpt]\n${truncate(char.description || '', 1500)}`,
        charData.refText ? `[Reference excerpt]\n${truncate(charData.refText, 2500)}` : '',
        'Identify the ORIGINAL character this fan-made bot is based on. Return:',
        '{"ja":"<Japanese name in original script, e.g. 白布賢二郎>","en":"<official English name>","ko":"<official Korean name>","seriesJa":"<series title in Japanese>","seriesEn":"<series title in English>","seriesKo":"<series title in Korean>"}',
        'If the work is not Japanese, still fill each language with the official/common name. Use "" if unknown.',
    ].filter(Boolean).join('\n\n');
    const data = await requestJson({ system, prompt, profileId: s.evalProfile, maxTokens: 4000, label: '✨ 캐릭터 이름 확인 중…' });
    return Object.assign(emptyNames(), data);
}

// ---------- Profile builder ----------

const SPEECH_KEYS_DOC = `{
  "available": <true if this language version officially exists or is well documented>,
  "style_ko": "<2-4 easy Korean sentences on how they talk in this version, with example expressions and their meaning; extra detail for English versions>",
  "personality_ko": "<1-3 Korean sentences on how the personality comes across in this version>",
  "first_person": "<first-person pronoun (e.g. 俺 / I / 나)>",
  "second_person": "<how they address others / {{user}}, e.g. お前, 呼び捨て, you, 너>",
  "register": "<formality level (e.g. 반말 / 존댓말 / 敬語)>",
  "sentence_endings": "<typical endings or grammar habits>",
  "dialect": "<dialect/accent and how it is rendered in this version, or '없음'>",
  "verbal_tics": ["<habits, fillers, sounds>"],
  "catchphrases": ["<signature lines in this language>"],
  "sample_lines": ["<3-5 short representative lines in this language>"],
  "dont": ["<things this character would NOT say / common mistakes>"],
  "by_context": [{"listener": "<who {{char}} talks to: {{user}}, a senior, a rival, a stranger, family…>", "situation": "<calm|angry|flustered|serious|in public…>", "first_person": "", "address": "<how {{char}} calls that listener>", "endings": "<register and endings with that listener>", "example": "<one short line in this language>"}],
  "confidence": "high"|"medium"|"low"
}`;

async function buildVoiceProfile() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const s = getSettings();
    const charData = await loadVoiceData(char);
    readNamesFromUI(charData);

    running = true;
    updateRunState();
    try {
        if (!charData.names.ja && !charData.names.en && !charData.names.ko) {
            charData.names = await withTimer('✨ 캐릭터 이름 자동 확인 중…', autofillNames(char, charData));
            writeNamesToUI(charData.names);
        }

        let research = { text: '', sources: [], okCount: 0, total: 0 };
        if (s.fanonSearch) {
            research = await runResearch(charData.names); // shows its own progress and skip button
        }

        const versions = Object.keys(VOICE_VERSIONS);
        const locks = charData.voiceProfile?.locks || {};
        const system = [
            'You are a localization expert and fandom analyst for anime/manga/game characters.',
            'Build a reference sheet of HOW a character talks in each language version and WHAT their personality is, both canon and fanon (fan interpretation).',
            'Priority of evidence: (1) the provided reference material, (2) the provided web search snippets, (3) your own knowledge. Never invent official lines; if unsure, lower "confidence" and say so.',
            'Pay special attention to dialects (e.g. 関西弁, 博多弁, 東北弁), unusual first-person pronouns, keigo, verbal tics and catchphrases, and how translators rendered them (e.g. 関西弁 → 경상도/전라도 사투리 in Korean, Southern/regional accent in English).',
            'For en_gb: if there is no separate UK localization, say so in "dialect"/"register" and describe how the character should sound in natural British English (vocabulary, spelling), keeping the same personality.',
            'Fanon = how fans on X/Twitter, Reddit, pixiv etc. commonly interpret the character\'s PERSONALITY (popular headcanons about temperament, habits, attitude, memes, exaggerations). Separate it clearly from canon and list where fanon diverges from canon.',
            NO_SHIP_RULE + ' Ignore any search snippet about couplings. For canon relationships describe only the in-story bond (teammate, senior, rival, family), never romance between fans\' pairings.',
            'by_context: canon differences in how the character talks depending on WHO they talk to and the SITUATION (e.g. polite to seniors, rough with rivals, softer when flustered). 2-6 rows per version; listener "{{user}}" means the roleplay partner; empty list if the speech never changes.',
            'Write explanations in Korean; keep sample lines / catchphrases in their own language.',
            'Output ONE JSON object only (no markdown fences):',
            '{',
            `  "speech": { ${versions.map(v => `"${v}": <${VOICE_VERSIONS[v].desc}>`).join(', ')} },`,
            `  each speech entry has the shape: ${SPEECH_KEYS_DOC},`,
            '  "dialect_mapping": "<overview of how the original dialect and speech quirks were rendered in each version>",',
            '  "personality": {',
            '    "canon": {"core_traits": [], "values": "", "likes": [], "dislikes": [], "emotional_expression": "", "relationships": [{"name": "", "dynamic": ""}], "behaviors": [], "confidence": "high|medium|low"},',
            '    "fanon": {"ja": {"popular_interpretations": [], "tags_memes": []}, "en": {"popular_interpretations": [], "tags_memes": []}, "ko": {"popular_interpretations": [], "tags_memes": []}, "divergence_from_canon": [], "confidence": "high|medium|low"}',
            '  },',
            '  "notes": "<caveats, e.g. no separate UK localization / few search results>"',
            '}',
        ].join('\n');

        const n = charData.names;
        const prompt = [
            `[Character] ${voiceName(char, charData)} / 日: ${n.ja} / EN: ${n.en} / KO: ${n.ko}`,
            charData.__member ? `[Note] This card plays several characters; profile only ${charData.__member}.` : '',
            `[Series] 日: ${n.seriesJa} / EN: ${n.seriesEn} / KO: ${n.seriesKo}`,
            charData.refText ? `[Reference material (wiki)]\n${truncate(charData.refText, 10000)}` : '[No reference material]',
            research.text ? `[Web search snippets (JA / EN / KO)]\n${research.text}` : '[No web results — use your own knowledge and lower the confidence]',
            Object.keys(locks).length ? `[Creator-fixed fields — the creator set these by hand; keep these exact values and build the rest around them]\n${JSON.stringify(locks, null, 1)}` : '',
            'Now output the JSON reference sheet.',
        ].join('\n\n');

        let profile;
        try {
            profile = sanitizeProfile(await requestJsonComplete({ system: withCustom(system, 'voice'), prompt, profileId: s.evalProfile, maxTokens: Math.max(Number(s.profileMaxTokens) || 0, 16000), label: '🧠 말투·성격 프로필 정리 중…' }));
        } catch (e) {
            if (!e.raw) throw e;
            throw new Error('프로필 결과 형식이 깨졌어요. 평가용 연결을 더 큰 모델로 바꿔보세요.');
        }
        if (Object.keys(locks).length) profile = applyProfileLocks(profile, locks);
        charData.voiceProfile = {
            time: Date.now(),
            profile,
            ...(Object.keys(locks).length ? { locks } : {}),
            sources: research.sources.slice(0, 40),
            searchStat: research.total ? `${research.okCount}/${research.total}` : '검색 안 함',
        };
        await saveVoiceData(char, charData);
        renderVoiceProfile(charData.voiceProfile);
        setStatus('✅ 말투·성격 프로필 완성');
        toastr.success('말투·성격 프로필을 만들었어요');
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 프로필 생성 실패: ${e.message}`);
        btError(`프로필 생성 실패: ${e.message}`);
        if (e.message !== '중단됨') offerRetry('프로필 다시 만들기', buildVoiceProfile);
    } finally {
        running = false;
        updateRunState();
    }
}

// ---------- Verification ----------

async function generateVoiceSamples(versions, nameOverride = '') {
    const { userName } = testerNames();
    const charName = nameOverride || testerNames().charName;
    const out = {};
    const restore = getSettings().testPromptVoice ? await applyTestPrompt() : async () => {};
    try {
    for (const v of versions) {
        if (stopRequested) break;
        const lang = VOICE_VERSIONS[v].lang;
        const quietPrompt = [
            `[OOC: Pause the roleplay. As ${charName}, write one line of dialogue (1-2 sentences) for each of the three situations below, ONLY in ${lang}.`,
            'Dialogue only — no narration, explanation, translation or brackets. Use exactly this format:',
            '1) ...\n2) ...\n3) ...',
            `Situation 1) ${userName} casually greets ${charName}.`,
            `Situation 2) ${userName} accidentally annoys ${charName}.`,
            `Situation 3) ${userName} sincerely praises ${charName}.]`,
        ].join('\n');
        try {
            await waitIdle();
            const text = await withTimer(`🗣 ${VOICE_VERSIONS[v].label} 샘플 대사 받는 중…`,
                rerollable(() => ctx().generateQuietPrompt({ quietPrompt, responseLength: 600 }), { onAbandon: async () => { clickStop(); await sleep(400); } }));
            out[v] = stripReasoning(String(text || '')).trim();
        } catch (e) {
            console.warn(LOG, 'sample failed', v, e);
            out[v] = `(생성 실패: ${e.message})`;
        }
    }
    } finally {
        await restore();
    }
    return out;
}

const VOICE_SETS = {
    ja_ko: {
        label: '일본어 · 한국어',
        short: '일 · 한',
        hint: '원작 말투가 정발에서도 살아 있는지',
        versions: ['ja', 'ko_official'],
        fanon: ['ja', 'ko'],
        focus: 'Compare the Japanese original and the Korean official translation (정발). Check how dialect, keigo/반말, first-person pronouns and nuance survive in Korean.',
    },
    ko_en: {
        label: '한국어 · 영어',
        short: '한 · 영',
        hint: '존댓말·호칭이 영어에서 어떻게 옮겨지는지',
        versions: ['ko_official', 'en_us'],
        fanon: ['ko', 'en'],
        focus: 'Compare the Korean official translation and the official English localization. Check how 존댓말/반말, 호칭 and tone map to English (no honorifics), and whether personality reads the same.',
    },
    en_us_gb: {
        label: '미국식 · 영국식 영어',
        short: '미 · 영',
        hint: '두 영어의 말투·성격 느낌을 한국어로 설명',
        versions: ['en_us', 'en_gb'],
        fanon: ['en'],
        focus: 'Compare American English and British English renderings. Check vocabulary/slang (e.g. mom/mum, guy/bloke, awesome/brilliant), spelling (color/colour), politeness/understatement, sarcasm style and any accent/dialect equivalents. Explain everything clearly in Korean for a reader who does not know English nuances well.',
    },
};

// ---------- no-coupling filter ----------

/** Words that signal shipping / coupling talk (JP / KO / EN). Fanon must be about personality only. */
const SHIP_RE = new RegExp([
    'カップリング', 'カプ(?![セチリ])', '[一-龯ァ-ヶ]{1,6}(?:受け|攻め)(?=[がのはでも、。！!\\s#]|$)', '[左右]固定', '総受け', '受け攻め', '攻め受け', 'リバ(?!ース|ウ|ティ|プール)', '夢(?:小説|主|女子|絵|漫画)', '腐向け', '腐女子',
    '(?<![A-Za-z])(?:BL|GL|NL|CP)(?![A-Za-z])', '컾', '커플링', '커플', '공수\\s*(?:관계|구도|역전)', '총수', '드림(?:주|러|캐|물)',
    '\\bships?\\b', '\\bshipping\\b', '\\bshipped\\b', '\\bOTP\\b', '\\bpairings?\\b', 'x\\s*reader', '\\byaoi\\b', '\\byuri\\b', '\\bslash\\s*fic',
    '[A-Za-z가-힣ぁ-んァ-ヶ一-龯]{1,12}\\s*×\\s*[A-Za-z가-힣ぁ-んァ-ヶ一-龯]{1,12}',
    '[A-Za-z가-힣ぁ-んァ-ヶ一-龯]{2,12}\\s[xX]\\s[A-Za-z가-힣ぁ-んァ-ヶ一-龯]{2,12}',
].join('|'), 'i');

const hasShip = (t) => SHIP_RE.test(String(t || ''));

/** Drops sentences / lines that talk about couplings. */
function stripShipping(text) {
    const t = String(text ?? '');
    if (!hasShip(t)) return t;
    return t.replace(/([.!?。！？](?:["'”’」』)\]]*))\s+/g, '$1\u0001').split(/\u0001|\n/)
        .filter(x => !hasShip(x)).join(' ').replace(/\s{2,}/g, ' ').trim();
}

const noShipList = (arr) => Array.isArray(arr) ? arr.filter(x => !hasShip(typeof x === 'string' ? x : JSON.stringify(x))) : arr;

/** Removes coupling talk from a voice profile (in place) and returns it. */
function sanitizeProfile(p) {
    if (!p || typeof p !== 'object') return p;
    const f = p.personality?.fanon;
    if (f) {
        for (const k of ['ja', 'en', 'ko']) {
            if (!f[k]) continue;
            f[k].popular_interpretations = noShipList(f[k].popular_interpretations);
            f[k].tags_memes = noShipList(f[k].tags_memes);
        }
        f.divergence_from_canon = noShipList(f.divergence_from_canon);
    }
    const c = p.personality?.canon;
    if (c) {
        // relationships stay (canon bonds like 선후배/라이벌) but romantic-shipping wording is removed
        c.relationships = arr(c.relationships).filter(r => !hasShip(`${r?.name} ${r?.dynamic}`));
        c.behaviors = noShipList(c.behaviors);
    }
    if (p.notes) p.notes = stripShipping(p.notes);
    for (const sp of Object.values(p.speech || {})) {
        if (sp && typeof sp === 'object') sp.by_context = arr(sp.by_context).filter(r => r && typeof r === 'object' && (r.listener || r.situation)).slice(0, 8);
    }
    return p;
}

// v4.11.0: fields the creator edits by hand; locked ones survive a rebuild
const VOICE_EDIT_FIELDS = {
    speech: [['first_person', '1인칭'], ['second_person', '호칭'], ['register', '격식'], ['sentence_endings', '어미·문법'], ['dialect', '사투리'], ['verbal_tics', '말버릇', 'list'], ['catchphrases', '명대사', 'list'], ['dont', '금지', 'list']],
    canon: [['core_traits', '핵심 성격', 'list'], ['emotional_expression', '감정 표현'], ['behaviors', '행동 패턴', 'list']],
};

function profileNode(profile, path, make = false) {
    if (!profile) return null;
    if (path === 'canon') {
        if (make) { profile.personality = profile.personality || {}; profile.personality.canon = profile.personality.canon || {}; }
        return profile.personality?.canon || null;
    }
    const v = String(path).replace(/^speech\./, '');
    if (make) { profile.speech = profile.speech || {}; profile.speech[v] = profile.speech[v] || {}; }
    return profile.speech?.[v] || null;
}

function applyProfileLocks(profile, locks) {
    for (const [path, fields] of Object.entries(locks || {})) {
        const node = profileNode(profile, path, true);
        for (const [f, val] of Object.entries(fields || {})) node[f] = structuredClone(val);
    }
    return profile;
}

/** Traits the per-trait verdict table judges: core traits first, then behaviours, up to 8. */
function traitList(prof) {
    const c = prof?.personality?.canon || {};
    const out = [];
    for (const t of [...arr(c.core_traits), ...arr(c.behaviors)]) {
        const x = String(t || '').trim();
        if (x && !out.includes(x)) out.push(x);
        if (out.length >= 8) break;
    }
    return out;
}

const TRAIT_VERDICT = {
    kept: { label: '지킴', pts: 1, cls: 'ok' },
    partial: { label: '부분', pts: 0.5, cls: 'warn' },
    broken: { label: '어김', pts: 0, cls: 'bad' },
    na: { label: '판단 못 함', pts: null, cls: 'na' },
};

/** The AI only gives verdicts; the score is computed here (kept 1, partial 0.5, broken 0, na left out). */
function scoreTraits(list, raw, sourceText) {
    raw = arr(raw);
    const byName = new Map(raw.map(t => [String(t?.trait || '').trim(), t]));
    const names = new Set(list);
    const src = quoteKey(sourceText);
    const rows = list.map((trait, i) => {
        const t = byName.get(trait) || (raw[i] && !names.has(String(raw[i].trait || '').trim()) ? raw[i] : {});
        const verdict = TRAIT_VERDICT[t.verdict] ? t.verdict : 'na';
        const evidence = verdict === 'na' ? '' : stripShipping(String(t.evidence || '')).trim();
        const k = quoteKey(evidence);
        return { trait, verdict, evidence, ...(evidence && k.length >= 4 && !src.includes(k) ? { unverified: true } : {}) };
    });
    const judged = rows.filter(r => TRAIT_VERDICT[r.verdict].pts !== null);
    const score = judged.length ? Math.round(judged.reduce((a, r) => a + TRAIT_VERDICT[r.verdict].pts, 0) / judged.length * 100) : null;
    return { rows, score };
}

// v4.11.0: count the profile's speech markers in the bot's real replies (no AI)
const OTHER_FIRST_PERSON = {
    ko: [['나', '내가', '난'], ['저', '제가', '전']],
    ja: [['俺', 'オレ'], ['僕', 'ボク'], ['私', 'わたし'], ['あたし'], ['わし'], ['自分'], ['うち'], ['おいら'], ['拙者']],
    en: [['I', 'me', 'my']],
};

function chatLangOf(text) {
    const h = (text.match(/[가-힣]/g) || []).length;
    const k = (text.match(/[぀-ヿ]/g) || []).length;
    const l = (text.match(/[A-Za-z]/g) || []).length;
    if (h > 0 && h >= k && h * 3 >= l) return 'ko';
    if (k > 0 && k >= h) return 'ja';
    return l > 0 ? 'en' : '';
}

/** Spoken lines only when the reply quotes them; otherwise the whole reply. */
function dialogueOf(mes) {
    const t = String(mes || '').replace(/<[^>]+>/g, ' ');
    const parts = [...t.matchAll(/“([^”]+)”|"([^"\n]+)"|「([^」]+)」|『([^』]+)』/g)].map(m => m[1] || m[2] || m[3] || m[4]);
    return parts.length ? parts.join('\n') : t;
}

function profileTokens(v, lang, maxLen = 12) {
    const out = [];
    for (const x of (Array.isArray(v) ? v : [v])) {
        // words in brackets are notes ("나 (반말)", "俺 (ore)"), and long phrases with spaces are descriptions
        for (let t of String(x || '').replace(/[(（[][^)）\]]*[)）\]]/g, ' ').split(/[\/,、，・;|“”"「」]+|\s+or\s+|\s+또는\s+/)) {
            t = t.trim().replace(/[.!?…~。！？]+$/, '');
            if (!t || t.length > maxLen || t.includes('{{') || (maxLen <= 12 && /\s/.test(t) && t.length > 5)) continue;
            if (lang !== 'en' && /^[\x00-\x7f]+$/.test(t)) continue;
            if (!out.includes(t)) out.push(t);
        }
    }
    return out;
}

function countToken(text, tok, loose = false) {
    const esc = escRe(tok);
    let re;
    if (/^[A-Za-z' ]+$/.test(tok)) re = new RegExp(`\\b${esc}\\b`, tok === 'I' ? 'g' : 'gi');
    else if (!loose && /^[가-힣 ]+$/.test(tok)) re = new RegExp(`(?<![가-힣])${esc}(?=$|[^가-힣]|(?:는|도|를|랑|만|한테|에게|의|가|이|은|야|아)(?![가-힣]))`, 'g');
    else re = new RegExp(esc, 'g');
    return (String(text).match(re) || []).length;
}

function countVoiceInChat(vp) {
    const bots = arr(ctx().chat).filter(m => m && !m.is_user && !m.is_system && typeof m.mes === 'string' && m.mes.trim());
    if (bots.length < 2) return { error: '봇 답이 2개 이상 있어야 셀 수 있어요.' };
    const texts = bots.map(m => dialogueOf(m.mes));
    const lang = chatLangOf(texts.join('\n'));
    const ver = { ko: 'ko_official', ja: 'ja', en: vp.profile?.speech?.en_us ? 'en_us' : 'en_gb' }[lang];
    const sp = vp.profile?.speech?.[ver];
    if (!sp) return { error: '채팅 언어에 맞는 언어판 말투가 프로필에 없어요.' };
    const half = Math.ceil(texts.length / 2);
    const early = texts.slice(0, half).join('\n');
    const late = texts.slice(half).join('\n');
    const rows = [];
    const add = (kind, tok, loose = false) => rows.push({ kind, tok, a: countToken(early, tok, loose), b: countToken(late, tok, loose) });
    const first = profileTokens(sp.first_person, lang);
    const groups = OTHER_FIRST_PERSON[lang] || [];
    const mine = new Set(first);
    for (const g of groups) if (g.some(t => mine.has(t))) g.forEach(t => mine.add(t));
    mine.forEach(t => add('first', t));
    for (const g of groups) for (const t of g) if (!mine.has(t)) add('other', t);
    profileTokens(sp.second_person, lang).forEach(t => add('second', t));
    const persona = personaNames().filter(x => x.length >= 2);
    if (persona.length) rows.push({ kind: 'second', tok: '{{user}} 이름', a: persona.reduce((n, x) => n + countToken(early, x, true), 0), b: persona.reduce((n, x) => n + countToken(late, x, true), 0) });
    profileTokens(sp.verbal_tics, lang, 20).forEach(t => add('tic', t, true));
    profileTokens(sp.catchphrases, lang, 30).forEach(t => add('catch', t, true));
    const shown = rows.filter(r => r.kind !== 'other' || r.a + r.b > 0);
    const n1 = half, n2 = texts.length - half;
    const sum = (k) => rows.filter(r => r.kind === k).reduce((n, r) => n + r.a + r.b, 0);
    const notes = [];
    const fp = sum('first'), op = sum('other');
    if (op >= 2 && op > fp) notes.push(`프로필 1인칭보다 다른 1인칭이 더 많이 나왔어요 (프로필 ${fp}번, 다른 것 ${op}번).`);
    else if (op >= 2) notes.push(`프로필과 다른 1인칭이 ${op}번 섞였어요.`);
    for (const r of rows) {
        if (r.kind === 'other' || !n2) continue;
        const ra = r.a / n1, rb = r.b / n2;
        if (r.a >= 2 && rb < ra * 0.5) notes.push(`‘${r.tok}’ 사용이 뒤쪽 답에서 줄었어요 (앞 ${r.a}번 → 뒤 ${r.b}번).`);
    }
    if (rows.some(r => r.kind === 'tic') && !sum('tic')) notes.push('프로필의 말버릇이 한 번도 안 나왔어요.');
    return { lang, ver, total: texts.length, n1, n2, rows: shown, notes };
}

function voiceCountHtml(c) {
    if (c.error) return `<p class="bt-note">${escapeHtml(c.error)}</p>`;
    const KL = { first: '1인칭', other: '다른 1인칭', second: '호칭', tic: '말버릇', catch: '명대사' };
    const body = c.rows.map(r => `<tr><td>${KL[r.kind]}</td><td>${escapeHtml(r.tok)}</td><td class="num">${r.a}</td><td class="num">${r.b}</td></tr>`).join('');
    return `<p class="bt-note">${versionTitle(c.ver)} 프로필 기준이에요. 봇 답 ${c.total}개를 앞 ${c.n1}개와 뒤 ${c.n2}개로 나눠서 셌어요. 따옴표 안 대사가 있으면 그 대사만 셌어요.</p>
        ${c.notes.length ? renderList(c.notes) : `<p class="bt-note">${ico('circle-check')} 프로필과 크게 어긋난 점이 없어요.</p>`}
        ${body ? `<div class="bt-stat-table-wrap"><table class="bt-stat-table bt-text-table"><thead><tr><th>항목</th><th>말</th><th class="num">앞</th><th class="num">뒤</th></tr></thead><tbody>${body}</tbody></table></div>` : ''}
        <p class="bt-note">대략 센 값이에요. 프로필 칸이 설명으로 적혀 있으면(예: 이름을 막 부름) 0번으로 나올 수 있어요.</p>`;
}

function contextTableHtml(rows) {
    rows = arr(rows);
    if (!rows.length) return '';
    return `<div class="bt-vctx"><span class="bt-explain-label">상대·상황별 말투</span><div class="bt-stat-table-wrap"><table class="bt-stat-table bt-text-table"><thead><tr><th>상대</th><th>상황</th><th>1인칭</th><th>호칭</th><th>어미·격식</th></tr></thead><tbody>${rows.map(r => `<tr><td>${escapeHtml(r.listener || '')}</td><td>${escapeHtml(r.situation || '')}</td><td>${escapeHtml(r.first_person || '')}</td><td>${escapeHtml(r.address || '')}</td><td>${escapeHtml(r.endings || '')}${r.example ? `<small>${escapeHtml(r.example)}</small>` : ''}</td></tr>`).join('')}</tbody></table></div></div>`;
}

function openProfileEditor(article, path, vp) {
    if (!article) return;
    const fields = VOICE_EDIT_FIELDS[path === 'canon' ? 'canon' : 'speech'];
    const node = profileNode(vp.profile, path) || {};
    const locks = vp.locks?.[path] || {};
    const title = path === 'canon' ? '원작 성격' : versionTitle(path.replace(/^speech\./, ''));
    const base = `bt_vedit_${path.replace(/\W/g, '_')}`;
    article.innerHTML = `
        <div class="bt-vcard-head"><h4>${title} 고치기</h4></div>
        <p class="bt-note">목록은 한 줄에 하나씩 적어요. 잠근 칸은 프로필을 다시 만들어도 그대로 남아요. 검증은 고친 값으로 해요.</p>
        <div class="bt-stack">${fields.map(([f, label, kind], i) => {
            const val = node[f];
            const text = kind === 'list' ? arr(val).join('\n') : String(val ?? '');
            const id = `${base}_${i}`;
            const control = kind === 'list'
                ? `<textarea id="${id}" class="bt-input" rows="3" data-f="${f}">${escapeHtml(text)}</textarea>`
                : `<input id="${id}" class="bt-input" type="text" data-f="${f}" value="${escapeHtml(text)}">`;
            return `<div class="bt-vedit-row"><label class="bt-field-label" for="${id}">${label}</label>${control}
                <label class="bt-fixcheck bt-vlock"><input type="checkbox" data-lock="${f}" ${locks[f] !== undefined ? 'checked' : ''}><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span><span>잠금</span></label></div>`;
        }).join('')}</div>
        <div class="bt-actions bt-actions-end"><button type="button" class="bt-btn bt-vedit-cancel"><span>취소</span></button><button type="button" class="bt-btn bt-btn-primary bt-vedit-save">${ico('floppy-disk')}<span>저장</span></button></div>`;
    article.querySelector('.bt-vedit-cancel').addEventListener('click', () => renderVoiceProfile(vp));
    article.querySelector('.bt-vedit-save').addEventListener('click', () => saveProfileEdit(article, path, fields).catch(e => btError(`저장 실패: ${e.message}`)));
}

async function saveProfileEdit(article, path, fields) {
    if (running) { toastr.warning('다른 작업이 끝난 뒤에 저장해 주세요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const cd = await loadVoiceData(char);
    const vp = cd.voiceProfile;
    if (!vp?.profile) { btError('프로필이 없어요. 먼저 만들어 주세요.'); return; }
    const node = profileNode(vp.profile, path, true);
    const locks = { ...(vp.locks?.[path] || {}) };
    const macro = (t) => userNameToMacro(t, char).text;
    for (const [f, , kind] of fields) {
        const raw = article.querySelector(`[data-f="${f}"]`)?.value ?? '';
        const val = kind === 'list' ? raw.split('\n').map(x => macro(x.trim())).filter(Boolean) : macro(raw.trim());
        node[f] = val;
        if (article.querySelector(`[data-lock="${f}"]`)?.checked) locks[f] = val; else delete locks[f];
    }
    vp.locks = { ...(vp.locks || {}), [path]: locks };
    if (!Object.keys(locks).length) delete vp.locks[path];
    vp.edited = Date.now();
    await saveVoiceData(char, cd);
    renderVoiceProfile(vp);
    toastr.success('프로필을 고쳤어요. 다음 검증부터 고친 값으로 봐요.');
}

function sanitizeVoiceResult(r) {
    if (!r || typeof r !== 'object') return r;
    if (r.personality !== undefined && (typeof r.personality !== 'object' || Array.isArray(r.personality))) r.personality = typeof r.personality === 'string' ? { canon_comment: r.personality } : {};
    if (r.speech !== undefined && !Array.isArray(r.speech)) r.speech = [];
    const p = r.personality;
    if (p) {
        p.fanon_comment = stripShipping(p.fanon_comment);
        p.canon_comment = stripShipping(p.canon_comment);
        p.ooc_moments = arr(p.ooc_moments).filter(o => !hasShip(`${o.problem} ${o.fix}`));
    }
    r.summary = stripShipping(r.summary);
    r.compare_ko = stripShipping(r.compare_ko);
    r.card_suggestions = arr(r.card_suggestions).filter(sg => !hasShip(`${sg.text} ${sg.reason}`));
    // v4.9.2: text meant for the card never names the persona, also in results saved earlier
    const char = getCurrentCharacter();
    for (const sg of r.card_suggestions) if (typeof sg.text === 'string') sg.text = userNameToMacro(sg.text, char).text;
    for (const sp of arr(r.speech)) for (const f of arr(sp?.bot_fixes)) if (f && typeof f.paste === 'string') f.paste = userNameToMacro(f.paste, char).text;
    return r;
}

/**
 * The situation the chat itself set up (by {{user}}, the opening message or the scenario) is the
 * ground truth for grading. Without this rule, graders fail conditional criteria such as
 * "formal speech at first meeting" even after {{user}} wrote "we are already close friends".
 */
const MSG_NUMBER_RULE = 'Every chat message starts with its number, like [#12]. When you point to a message, use that number; never invent numbers that are not in the log.';

const CHAT_CONTEXT_RULE = [
    'CHAT SITUATION RULE (overrides criteria wording):',
    '- First read the whole chat and note the situation it established: relationship and closeness to {{user}}, how long they have known each other, time skips, place, AU premises, OOC notes or narration from {{user}} such as "we are already close", "(3 years later)", "we are dating", "this is not our first meeting". Things {{user}} states about the shared past are TRUE for this chat unless the creator\'s cautions forbid them.',
    '- Many criteria are conditional even when not worded that way (first meeting, strangers, seniors, when angry, in public). A criterion applies ONLY when its condition actually holds in this chat. If the chat set up a different situation (e.g. already close instead of a first meeting), the conditional rule does not apply: grade instead whether the bot adapted the way THIS character would in the established situation (e.g. how they canonically talk to close friends). If nothing in the chat lets you judge that, use "na".',
    '- A bot that follows the established situation is CORRECT, never a fail. Only fail when the bot breaks the character inside the situation that actually exists in the chat, or ignores/contradicts that situation.',
    '- Never fail a criterion only because the chat is a new chat file or because the card\'s first_mes describes a first meeting, when {{user}} has redefined the situation.',
].join('\n');

const NO_SHIP_RULE ='STRICT RULE: never mention couplings / ships / pairings (CP, カップリング, 受け・攻め, 夢, 커플링, 공수, "A x B", OTP, x Reader) or romantic fan pairings in any field. Fan interpretation (fanon) means personality, habits, attitude and memes about the character ONLY.';

// ---------- JSON with truncation retry ----------

/**
 * Like requestJson, but if the model stopped mid-JSON, asks again once with a bigger
 * budget and a "be concise" note, and keeps whichever answer is complete.
 */
async function requestJsonComplete(opts) {
    const first = await requestJson({ ...opts, quietTruncation: true });
    if (!first.__truncated) return first;
    console.warn(LOG, 'truncated JSON, retrying with bigger budget:', opts.label);
    try {
        const second = await requestJson({
            ...opts,
            quietTruncation: true,
            maxTokens: Math.round((opts.maxTokens || 8000) * 1.6),
            label: `${opts.label} (잘려서 다시 요청)`,
            system: `${opts.system}\n\nIMPORTANT: your previous answer was cut off. Be MUCH more concise this time: shorter sentences, fewer list items. Finish the JSON.`,
        });
        if (!second.__truncated) return second;
        toastr.warning('결과가 길어서 일부가 잘렸어요. 평가용 연결을 생각(Reasoning)을 줄인 모델로 바꾸면 전부 나와요.');
        return second;
    } catch {
        return first;
    }
}

async function runVoiceCheck(setKey = 'ja_ko') {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const set = VOICE_SETS[setKey];
    if (!set) return;
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const s = getSettings();
    let charData = await loadVoiceData(char);
    if (!charData.voiceProfile?.profile) {
        await buildVoiceProfile();
        charData = await loadVoiceData(char);
        if (!charData.voiceProfile?.profile) return;
    }
    const versions = set.versions;

    running = true;
    stopRequested = false;
    updateRunState();
    try {
        const samples = s.voiceSamples ? await generateVoiceSamples(versions, charData.__member) : {};
        const chatLog = s.voiceUseChat ? collectChatLog(Number(s.evalMessages) || 20) : '';
        const chatOpening = chatLog.trim() ? chatOpeningBlock(Number(s.evalMessages) || 20) : '';
        if (!chatLog.trim() && !Object.keys(samples).length) {
            throw new Error('검증할 대사가 없어요. “샘플 대사 생성”을 켜거나 채팅을 먼저 진행해 주세요.');
        }

        const prof = sanitizeProfile(structuredClone(charData.voiceProfile.profile || {}));
        const locks = charData.voiceProfile.locks || {};
        const traits = traitList(prof);
        const fanon = prof.personality?.fanon || {};
        const card = truncate(collectCard(char), 6000);
        const note = charData.authorNote ? `[Creator's note — intentional AU / setting changes (do not deduct)]\n${charData.authorNote}` : '';
        const sampleOf = (v) => samples[v] ? `[${v} sample lines (${VOICE_VERSIONS[v].lang}) — generated by the bot with its real settings]\n${samples[v]}` : '';
        const common = [
            'Every explanation must be in natural Korean that a Korean reader who is not fluent in the other language can understand. When you mention an English/Japanese word, add its Korean meaning in parentheses.',
            'Differences the creator marked as intentional (AU / 설정 변경) must not reduce scores.',
            NO_SHIP_RULE,
            chatLog.trim() ? CHAT_CONTEXT_RULE : '',
            memberFocusLine(charData),
            funGuard(charData),
            pasteLangRule(charData),
            'JSON rules: straight double quotes, escape any " inside strings as \\", no trailing commas, no comments. Output ONE JSON object only, no markdown fences.',
        ].join('\n');

        // --- 1) one small call per language version (keeps each answer short → no truncation)
        const speechResults = [];
        const runOne = async (v) => {
            const system = [
                'You are a strict localization QA reviewer.',
                `Review ONLY the ${VOICE_VERSIONS[v].desc} version of the character's speech.`,
                set.focus,
                'Judge first-person pronoun, how they address others, register/politeness, sentence endings, dialect/accent, verbal tics and catchphrases. Dialect matters a lot: missing, wrong or over-exaggerated dialect is a major problem.',
                'LISTENER AND SITUATION: if the reference has "by_context", first work out who {{char}} is talking to and the situation of each line, then judge the line against the matching row (fall back to the default fields when no row matches). Speech that follows the matching row is correct, never a register or address error. checks.context = "ok" when lines follow the matching rows, "bad" when they use the wrong speech for that listener or situation, "n/a" when there is no by_context or no matching scene.',
                'CREATOR-FIXED FIELDS: values the creator set by hand are ground truth for this check.',
                'Quote the exact bot line for every problem and give a corrected rewrite IN THAT LANGUAGE.',
                `If there are no bot lines in ${VOICE_VERSIONS[v].lang} (neither chat nor sample), set status "no_sample" and score null, but still fill style_ko and personality_ko from the reference.`,
                'BOT FIXES: what the creator should change in the CURRENT bot (card, example dialogue, system prompt, lorebook) so these speech problems go away. Concrete and actionable, most important first. Empty list if fine.',
                'Limits: flagged ≤ 3, bot_fixes ≤ 4, each text field ≤ 3 sentences.',
                common,
                'Shape:',
                `{"version": "${v}", "status": "checked"|"no_sample", "score": <0-100 or null>,`,
                ' "style_ko": "<how the character originally talks in this version (example expressions + meaning)>",',
                ' "personality_ko": "<how the personality comes across in this version>",',
                ' "bot_style_ko": "<how the bot actually talked in this version; empty if no sample>",',
                ' "checks": {"first_person": "ok|bad|n/a", "address": "ok|bad|n/a", "register": "ok|bad|n/a", "dialect": "ok|bad|n/a", "tics": "ok|bad|n/a", "context": "ok|bad|n/a"},',
                ' "comment": "",',
                ' "flagged": [{"line": "", "problem": "", "rewrite": "", "rewrite_ko": "<Korean meaning of the rewrite; empty for the Korean version>"}],',
                ` "bot_fixes": [{"priority": "high"|"medium"|"low", "what": "", "where": "description|personality|mes_example|first_mes|system_prompt|post_history|lorebook|author_note", "how": "", "paste": "<ready-to-paste text (PASTE TEXT LANGUAGE rule) — sample lines and directorial cues rather than rule lists>", ${FUN_IMPACT_DOC}}]}`,
            ].join('\n');
            const prompt = [
                `[Reference — ${v} speech]\n${JSON.stringify(prof.speech?.[v] ?? {}, null, 1)}`,
                locks[`speech.${v}`] ? `[Creator-fixed fields for ${v} — ground truth]\n${JSON.stringify(locks[`speech.${v}`], null, 1)}` : '',
                prof.dialect_mapping ? `[Dialect / speech mapping]\n${prof.dialect_mapping}` : '',
                note,
                `[Character card]\n${card}`,
                chatOpening,
                chatLog ? `[Current chat log]\n${chatLog}` : '',
                sampleOf(v),
                'Now output the JSON.',
            ].filter(Boolean).join('\n\n');
            const res = await requestJsonComplete({ system: withCustom(system, 'voice'), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: `🔎 ${VOICE_VERSIONS[v].label} 말투 검증 중…`, expect: ['score', 'status', 'style_ko', 'checks', 'flagged'] });
            res.version = v;
            return res;
        };
        if (s.evalProfile) {
            // separate connection profile → requests can run side by side
            speechResults.push(...await Promise.all(versions.map(runOne)));
        } else {
            for (const v of versions) {
                if (stopRequested) throw new Error('중단됨');
                speechResults.push(await runOne(v));
            }
        }

        // --- 2) one call for personality, comparison and card suggestions
        const digest = speechResults.map(r => `${r.version}: ${r.score ?? 'no sample'}/100 — ${r.comment || ''}`).join('\n');
        const overviewSystem = [
            'You are a fandom expert reviewing a fan-made roleplay bot.',
            `Language pair: ${versions.map(v => VOICE_VERSIONS[v].desc).join(' / ')}. ${set.focus}`,
            'PERSONALITY: canon_score = faithful to the original; fanon_score = matches the fan interpretation of the given fandoms. Say which way the bot leans. OOC moments must quote the bot line.',
            'compare_ko: explain in Korean how speech and personality FEEL different between the two versions, with concrete words/expressions and their meaning.',
            traits.length ? 'TRAIT TABLE: for each trait in [Traits to judge], in the same order and with the same wording, give a verdict: "kept" (the bot clearly showed it), "partial" (shown weakly or mixed), "broken" (the bot acted against it), "na" (no scene gave a chance to show it). "evidence" = a short exact quote of the bot line that decides it (empty for "na"). Give verdicts only; do not compute a score.' : '',
            'Limits: ooc_moments ≤ 3, card_suggestions ≤ 4, summary 2-3 sentences, compare_ko 3-5 sentences.',
            common,
            'Shape:',
            '{"summary": "", "compare_ko": "",',
            ' "personality": {"canon_score": <0-100>, "fanon_score": <0-100>, "leaning": "canon"|"fanon"|"balanced"|"neither", "canon_comment": "", "fanon_comment": "", "ooc_moments": [{"line": "", "problem": "", "fix": ""}]},',
            ` "card_suggestions": [{"field": "description|personality|mes_example|first_mes|lorebook|system_prompt", "action": "add|edit|remove", "text": "", "reason": "", ${FUN_IMPACT_DOC}}]${traits.length ? ',\n "traits": [{"trait": "", "verdict": "kept"|"partial"|"broken"|"na", "evidence": ""}]' : ''}}`,
        ].filter(Boolean).join('\n');
        const overviewPrompt = [
            `[Canon personality]\n${JSON.stringify(prof.personality?.canon ?? {}, null, 1)}`,
            traits.length ? `[Traits to judge]\n${traits.map(t => `- ${t}`).join('\n')}` : '',
            `[Fanon — ${set.fanon.join(', ')} fandoms]\n${JSON.stringify({ ...Object.fromEntries(set.fanon.map(k => [k, fanon[k] ?? null])), divergence_from_canon: fanon.divergence_from_canon }, null, 1)}`,
            `[Speech summary per version]\n${versions.map(v => `${v}: ${prof.speech?.[v]?.style_ko || ''}`).join('\n')}`,
            `[Speech check summary]\n${digest}`,
            note,
            `[Character card]\n${card}`,
            chatOpening,
            chatLog ? `[Current chat log]\n${chatLog}` : '',
            ...versions.map(sampleOf),
            'Now output the JSON.',
        ].filter(Boolean).join('\n\n');
        const overview = await requestJsonComplete({ system: withCustom(overviewSystem, 'voice'), prompt: overviewPrompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: `🎭 ${set.label} 성격·비교 정리 중…`, expect: ['personality', 'summary', 'compare_ko'] });

        const result = sanitizeVoiceResult({
            summary: overview.summary,
            compare_ko: overview.compare_ko,
            speech: speechResults,
            personality: overview.personality || {},
            card_suggestions: overview.card_suggestions || [],
        });
        if (traits.length) {
            const ts = scoreTraits(traits, overview.traits, [chatLog, ...Object.values(samples)].join('\n'));
            result.traits = ts.rows;
            result.trait_score = ts.score;
        }

        const hasNum = (v) => pctText(v) !== '—';
        if (!speechResults.some(r => hasNum(r.score)) && !hasNum(result.personality?.canon_score) && !hasNum(result.personality?.fanon_score)) {
            throw new Error('AI 답에 점수가 하나도 없어요. 다시 검증하거나, 설정(톱니 버튼)에서 평가용 연결을 다른 모델로 바꿔 주세요.');
        }
        const entry = { time: Date.now(), set: setKey, versions, samples, result };
        charData.voiceResults = charData.voiceResults || {};
        charData.voiceResults[setKey] = [entry, ...arr(charData.voiceResults[setKey])].slice(0, 10);
        await saveVoiceData(char, charData);
        currentVoiceSet = setKey;
        renderVoiceResults(charData);
        const p = result.personality || {};
        setStatus(`✅ ${set.label} 검증 완료 — 원작 캐해 ${pctText(p.canon_score)} / 2차 캐해 ${pctText(p.fanon_score)}`);
        toastr.success(`${set.label} 검증 완료`);
        setMinimized(false);
        scrollPanelTo($id('voice_result'));
    } catch (e) {
        console.error(LOG, e);
        if (e.raw) {
            renderRawResult(e.raw, 'voice');
            setStatus('⚠️ 두 번 시도했지만 결과 형식이 깨져서 원문을 보여드려요');
        } else {
            setStatus(`❌ 검증 실패: ${e.message}`);
            btError(`검증 실패: ${e.message}`);
            if (e.message !== '중단됨') offerRetry('다시 검증', () => runVoiceCheck(setKey));
        }
    } finally {
        running = false;
        updateRunState();
    }
}

// ---------- Voice UI ----------

function readNamesFromUI(charData) {
    const g = (id) => ($id(id)?.value || '').trim();
    charData.names = {
        ja: g('n_ja'), en: g('n_en'), ko: g('n_ko'),
        seriesJa: g('n_sja'), seriesEn: g('n_sen'), seriesKo: g('n_sko'),
    };
}

function writeNamesToUI(n) {
    n = Object.assign(emptyNames(), n || {});
    const map = { n_ja: n.ja, n_en: n.en, n_ko: n.ko, n_sja: n.seriesJa, n_sen: n.seriesEn, n_sko: n.seriesKo };
    for (const [id, v] of Object.entries(map)) if ($id(id)) $id(id).value = v || '';
    const sum = $id('names_summary');
    if (sum) sum.textContent = [n.ja || n.ko || n.en, n.seriesKo || n.seriesJa || n.seriesEn].filter(Boolean).join(' · ') || '비어 있음';
}

async function saveNamesFromUI() {
    const char = getCurrentCharacter();
    if (!char) return;
    const data = await loadVoiceData(char);
    readNamesFromUI(data);
    await saveVoiceData(char, data);
    writeNamesToUI(data.names);
}

function bindVoicePage() {
    const s = getSettings();
    for (const [id, key] of [['fanonsearch', 'fanonSearch'], ['vsamples', 'voiceSamples'], ['vchat', 'voiceUseChat']]) {
        const el = $id(id);
        el.checked = !!s[key];
        el.addEventListener('change', () => { s[key] = el.checked; saveSettings(); });
    }
    ['n_ja', 'n_en', 'n_ko', 'n_sja', 'n_sen', 'n_sko'].forEach(id => $id(id).addEventListener('change', saveNamesFromUI));

    $id('autonames').addEventListener('click', async () => {
        if (running) return;
        const char = getCurrentCharacter();
        if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
        await saveSourceFromUI(false);
        const data = await loadVoiceData(char);
        running = true; updateRunState();
        try {
            data.names = await withTimer('✨ 이름 자동 확인 중…', autofillNames(char, data));
            await saveVoiceData(char, data);
            writeNamesToUI(data.names);
            $id('names_box').open = true;
            setStatus('✅ 이름을 채웠어요. 맞는지 확인해 주세요.');
        } catch (e) {
            setStatus(`❌ 이름 자동 채우기 실패: ${e.message}`);
        } finally {
            running = false; updateRunState();
        }
    });
    $id('buildprofile').addEventListener('click', async () => { await saveSourceFromUI(false); buildVoiceProfile(); });
    document.querySelectorAll('#bt_panel .bt-vset-btn[data-set]').forEach(btn => btn.addEventListener('click', async () => {
        if (running) return;
        await saveSourceFromUI(false);
        runVoiceCheck(btn.dataset.set);
    }));
}

function voicePageHtml() {
    const setButtons = Object.entries(VOICE_SETS).map(([k, v]) => `
        <button type="button" class="bt-vset-btn" data-set="${k}">
            <span class="bt-vset-codes">${v.versions.map(codeTag).join('')}</span>
            <span class="bt-vset-text"><b>${v.label}</b><small>${v.hint}</small></span>
            ${ico('chevron-right')}
        </button>`).join('');
    return `
    <div class="bt-page" data-page="voice" style="display:none">
      <section class="bt-card">
        ${cardHead('Voice & Personality', '말투·성격 검증', '언어별 원작 말투와 성격(원작 캐해, 팬덤 2차 캐해)을 정리한 뒤, 봇이 그대로 말하고 행동하는지 언어 짝별로 검사해요.<br>링크는 따로 안 넣어도 돼요.')}
        <div id="bt_vmember_wrap" style="display:none">
          ${field('검증할 캐릭터', '<select id="bt_vmember" class="bt-input"></select>', '다인봇은 한 명씩')}
        </div>
        <details class="bt-disclosure" id="bt_names_box">
          <summary><span>캐릭터 이름 · 작품명</span><small id="bt_names_summary"></small>${ico('chevron-down')}</summary>
          <div class="bt-grid2">
            ${field('일본어 이름', '<input id="bt_n_ja" class="bt-input" placeholder="白布賢二郎">')}
            ${field('작품 (일)', '<input id="bt_n_sja" class="bt-input" placeholder="ハイキュー!!">')}
            ${field('영어 이름', '<input id="bt_n_en" class="bt-input" placeholder="Kenjiro Shirabu">')}
            ${field('작품 (영)', '<input id="bt_n_sen" class="bt-input" placeholder="Haikyu!!">')}
            ${field('한국어 이름', '<input id="bt_n_ko" class="bt-input" placeholder="시라부 켄지로">')}
            ${field('작품 (한)', '<input id="bt_n_sko" class="bt-input" placeholder="하이큐!!">')}
          </div>
          <div class="bt-actions">
            <button type="button" id="bt_autonames" class="bt-btn">${ico('wand-magic-sparkles')}<span>자동 채우기</span></button>
            <p class="bt-note">비워두면 자동으로 채워요. 검색 정확도에 큰 영향을 줘요.</p>
          </div>
        </details>
        <div class="bt-switches">
          ${toggle('fanonsearch', '웹 검색으로 자료 보강')}
          ${toggle('vsamples', '언어별 샘플 대사 생성', '봇이 직접 답해요. 채팅에는 남지 않아요.')}
          ${toggle('vchat', '현재 채팅의 봇 대사도 검사')}
        </div>
      </section>

      <section class="bt-card">
        ${cardHead('Step 1', '말투·성격 프로필', '원작 자료와 검색 결과로 4개 언어판의 말투와 성격을 정리해요.')}
        <div class="bt-actions">
          <button type="button" id="bt_buildprofile" class="bt-btn">${ico('book-open')}<span>프로필 만들기</span></button>
          <span class="bt-note" id="bt_profile_meta">아직 없어요</span>
        </div>
        <details class="bt-disclosure" id="bt_profile_box">
          <summary><span>프로필 보기</span>${ico('chevron-down')}</summary>
          <div id="bt_profile_view"></div>
        </details>
      </section>

      <section class="bt-card">
        ${cardHead('Step 2', '언어 짝별 검증', '프로필이 없으면 자동으로 먼저 만들어요.')}
        <div class="bt-vset-btns">${setButtons}</div>
      </section>

${nsfwCardHtml()}
      <div id="bt_voice_tabs" class="bt-seg"></div>
      <div id="bt_voice_result"></div>
    </div>`;
}

function chips(items, cls = '') {
    if (!Array.isArray(items) || !items.length) return '';
    return `<div class="bt-chips ${cls}">${items.map(x => `<span class="bt-chip">${escapeHtml(typeof x === 'string' ? x : JSON.stringify(x))}</span>`).join('')}</div>`;
}

const CONF_LABEL = { high: '신뢰도 높음', medium: '신뢰도 보통', low: '신뢰도 낮음' };
const confTag = (c) => c ? `<span class="bt-tag bt-conf-${escapeHtml(c)}">${escapeHtml(CONF_LABEL[c] || c)}</span>` : '';

function kvRows(rows) {
    const body = rows.filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== 'n/a' && !(Array.isArray(v) && !v.length))
        .map(([k, v, kind]) => {
            let val;
            if (kind === 'chips') val = chips(v);
            else if (kind === 'list') val = renderList(v);
            else if (kind === 'dont') val = renderList(v, 'bt-list-dont');
            else val = escapeHtml(v);
            return `<dt>${k}</dt><dd>${val}</dd>`;
        }).join('');
    return body ? `<dl class="bt-dl bt-dl-wide">${body}</dl>` : '';
}

function renderVoiceProfile(vp) {
    const pb = $id('buildprofile')?.querySelector('span');
    if (pb) pb.textContent = vp?.profile ? '프로필 다시 만들기' : '프로필 만들기';
    const view = $id('profile_view');
    const meta = $id('profile_meta');
    if (!view) return;
    if (!vp?.profile) {
        view.innerHTML = `<p class="bt-note">프로필을 만들면 여기에 정리돼요.</p>`;
        if (meta) meta.textContent = '아직 없어요';
        return;
    }
    const p = sanitizeProfile(structuredClone(vp.profile));
    if (meta) meta.textContent = `${new Date(vp.time).toLocaleString()}${vp.edited ? ' · 직접 고침' : ''}`;
    const lk = (path, f, label) => vp.locks?.[path]?.[f] !== undefined ? `${label} ${ico('lock')}` : label;
    const editBtn = (path) => `<button type="button" class="bt-linkbtn bt-vedit" data-path="${path}">${ico('pen-to-square')} 고치기</button>`;

    const speech = Object.entries(p.speech || {}).filter(([, sp]) => sp && typeof sp === 'object').map(([k, sp]) => `
        <article class="bt-vcard">
            <div class="bt-vcard-head"><h4>${versionTitle(k)}</h4>${confTag(sp.confidence)}${sp.available === false ? '<span class="bt-tag bt-tag-ghost">공식판 없음</span>' : ''}${editBtn(`speech.${k}`)}</div>
            ${sp.style_ko ? `<div class="bt-explain"><span class="bt-explain-label">말투</span><div class="bt-prose">${prose(sp.style_ko)}</div></div>` : ''}
            ${sp.personality_ko ? `<div class="bt-explain"><span class="bt-explain-label">성격</span><div class="bt-prose">${prose(sp.personality_ko)}</div></div>` : ''}
            ${kvRows([
                [lk(`speech.${k}`, 'first_person', '1인칭'), sp.first_person], [lk(`speech.${k}`, 'second_person', '호칭'), sp.second_person], [lk(`speech.${k}`, 'register', '격식'), sp.register],
                [lk(`speech.${k}`, 'sentence_endings', '어미·문법'), sp.sentence_endings], [lk(`speech.${k}`, 'dialect', '사투리'), sp.dialect],
                [lk(`speech.${k}`, 'verbal_tics', '말버릇'), sp.verbal_tics, 'chips'], [lk(`speech.${k}`, 'catchphrases', '명대사'), sp.catchphrases, 'chips'],
                ['예시', sp.sample_lines, 'list'], [lk(`speech.${k}`, 'dont', '금지'), sp.dont, 'dont'],
            ])}
            ${contextTableHtml(sp.by_context)}
        </article>`).join('');

    const c = p.personality?.canon || {};
    const f = p.personality?.fanon || {};
    const fanonRows = Object.entries(FANON_LANGS).filter(([k]) => f[k]).map(([k, label]) =>
        `<dt>${label}</dt><dd>${renderList(f[k].popular_interpretations)}${chips(f[k].tags_memes, 'bt-chips-sm')}</dd>`).join('');

    view.innerHTML = `
        <div class="bt-actions"><button type="button" id="bt_vcount" class="bt-btn bt-btn-sm">${ico('calculator')}<span>채팅 말투 세기</span></button><span class="bt-note">AI를 쓰지 않아요. 지금 채팅의 봇 대사에서 1인칭·호칭·말버릇을 세요.</span></div>
        <div id="bt_vcount_view"></div>
        <div class="bt-stack">${speech}</div>
        ${p.dialect_mapping ? `<div class="bt-callout">${ico('language')}<div class="bt-prose">${prose(p.dialect_mapping)}</div></div>` : ''}
        <article class="bt-vcard">
            <div class="bt-vcard-head"><h4>원작 성격</h4>${confTag(c.confidence)}${editBtn('canon')}</div>
            ${vp.locks?.canon?.core_traits !== undefined ? `<p class="bt-note">${ico('lock')} 핵심 성격은 잠겨 있어요.</p>` : ''}
            ${chips(c.core_traits)}
            ${kvRows([
                ['가치관', c.values], [lk('canon', 'emotional_expression', '감정 표현'), c.emotional_expression],
                ['좋아함', c.likes, 'chips'], ['싫어함', c.dislikes, 'chips'],
                ['관계', arr(c.relationships).map(r => `${r.name} — ${r.dynamic}`), 'list'],
                [lk('canon', 'behaviors', '행동 패턴'), c.behaviors, 'list'],
            ])}
        </article>
        <article class="bt-vcard">
            <div class="bt-vcard-head"><h4>2차 캐해 · 팬덤</h4>${confTag(f.confidence)}</div>
            ${fanonRows ? `<dl class="bt-dl bt-dl-wide">${fanonRows}</dl>` : ''}
            ${f.divergence_from_canon?.length ? `<dl class="bt-dl bt-dl-wide"><dt>원작과 차이</dt><dd>${renderList(f.divergence_from_canon)}</dd></dl>` : ''}
        </article>
        ${p.notes ? `<p class="bt-note">${ico('circle-info')} ${escapeHtml(p.notes)}</p>` : ''}
`;
    view.querySelectorAll('.bt-vedit').forEach(b => b.addEventListener('click', () => openProfileEditor(b.closest('.bt-vcard'), b.dataset.path, vp)));
    $id('vcount')?.addEventListener('click', () => { const out = $id('vcount_view'); if (out) out.innerHTML = voiceCountHtml(countVoiceInChat(vp)); });
}

let currentVoiceSet = 'ja_ko';

function renderVoiceResults(data) {
    const tabs = $id('voice_tabs');
    const el = $id('voice_result');
    if (!tabs || !el) return;
    const results = data?.voiceResults || {};
    const done = Object.keys(VOICE_SETS).filter(k => results[k]?.length);
    if (!done.length) {
        tabs.innerHTML = '';
        el.innerHTML = emptyState('comment-dots', '아직 검증 결과가 없어요.<br>위에서 언어 짝을 골라 검증해 보세요.');
        return;
    }
    if (!results[currentVoiceSet]?.length) currentVoiceSet = done[0];
    tabs.innerHTML = Object.entries(VOICE_SETS).map(([k, v]) => {
        const last = results[k]?.[0]?.result?.personality;
        return `<button type="button" class="bt-seg-item ${k === currentVoiceSet ? 'active' : ''} ${results[k]?.length ? '' : 'empty'}" data-set="${k}">
            <span>${v.short}</span>${last ? `<small>${Number.isFinite(Number(last.canon_score)) && last.canon_score !== null && last.canon_score !== '' ? `${Number(last.canon_score)}%` : '—'}</small>` : ''}</button>`;
    }).join('');
    tabs.querySelectorAll('.bt-seg-item').forEach(t => t.addEventListener('click', () => {
        if (!results[t.dataset.set]?.length) { toastr.info('이 언어 짝은 아직 검증하지 않았어요'); return; }
        currentVoiceSet = t.dataset.set;
        renderVoiceResults(data);
    }));
    const list = results[currentVoiceSet];
    renderVoiceResult(list[0], list[1]);
}

const WHERE_LABEL = FIELD_LABEL;
const PRIO_LABEL = { high: '급함', medium: '보통', low: '여유' };
const PRIO_ORDER = { high: 0, medium: 1, low: 2 };

function renderVoiceResult(entry, prev) {
    const el = $id('voice_result');
    if (!el) return;
    if (!entry?.result) { el.innerHTML = ''; return; }
    const r = sanitizeVoiceResult(structuredClone(entry.result));
    const set = VOICE_SETS[entry.set] || {};
    const p = r.personality || {};
    const scoreOrNull = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.min(100, Number(v))));
    const pc = scoreOrNull(p.canon_score);
    const pf = scoreOrNull(p.fanon_score);
    // results saved before v4.1.1 could be completely empty (an empty AI answer was stored as {})
    const hollow = pc === null && pf === null && !r.summary && !arr(r.speech).some(sp => sp && (sp.score != null || sp.style_ko || sp.comment || arr(sp.flagged).length));
    const pp = prev?.result?.personality;
    const checkLabel = { first_person: '1인칭', address: '호칭', register: '격식', dialect: '사투리', tics: '말버릇', context: '상대별' };
    const leanLabel = { canon: '원작 캐해에 가까워요', fanon: '2차 캐해에 가까워요', balanced: '원작과 2차 캐해 사이 균형', neither: '둘 다와 거리가 있어요' };
    const leanPos = { canon: 12, balanced: 50, fanon: 88, neither: 50 }[p.leaning] ?? 50;

    // --- fixes checklist
    const allFixes = arr(r.speech).flatMap(sp => arr(sp.bot_fixes).map(f => ({ ...f, version: sp.version })))
        .sort((a, b) => (PRIO_ORDER[a.priority] ?? 3) - (PRIO_ORDER[b.priority] ?? 3));
    const fixesHtml = allFixes.map((f, i) => {
        const pr = PRIO_ORDER[f.priority] !== undefined ? f.priority : 'low';
        return `<article class="bt-fixitem bt-sev-line-${pr}">
            <label class="bt-fixcheck">
                <input type="checkbox"><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span>
                <span class="bt-fixwhat">${escapeHtml(f.what || '')}</span>
            </label>
            <div class="bt-fixmeta">
                <span class="bt-tag bt-prio-${pr}">${PRIO_LABEL[pr]}</span>
                ${codeTag(f.version)}
                <span class="bt-tag bt-tag-ghost">${escapeHtml(WHERE_LABEL[f.where] || f.where || '')}</span>
                ${funBadge(f.fun_impact, f.fun_note)}${contBadge(f.continuity)}
            </div>
            ${f.fun_note && String(f.fun_impact).trim() === '-' ? `<div class="bt-fun-note down">${ico('masks-theater')}<span>${escapeHtml(f.fun_note)}</span></div>` : ''}
            ${f.how ? `<div class="bt-prose bt-fixhow">${prose(f.how)}</div>` : ''}
            ${f.paste ? `<div class="bt-paste-wrap"><pre class="bt-paste">${escapeHtml(f.paste)}</pre><span class="bt-paste-actions">${copyBtn('bt-fixcopy', i)}${applyBtn('bt-fixapply', i)}</span></div>` : ''}
        </article>`;
    }).join('');
    const fixesMd = allFixes.map(f => `- [ ] (${PRIO_LABEL[f.priority] || f.priority}) [${VOICE_VERSIONS[f.version]?.label || f.version} / ${WHERE_LABEL[f.where] || f.where}] ${f.what}${f.how ? `\n  - 방법: ${f.how}` : ''}${f.paste ? `\n  - 붙여넣기: ${f.paste}` : ''}`).join('\n');

    // --- per-version speech cards
    const speech = arr(r.speech).map(sp => {
        const sc = sp.score === null || sp.score === undefined ? null : Math.max(0, Math.min(100, Number(sp.score) || 0));
        const checks = Object.entries(sp.checks || {}).map(([k, v]) =>
            `<span class="bt-check bt-check-${v === 'ok' ? 'ok' : v === 'bad' ? 'bad' : 'na'}">${ico(v === 'ok' ? 'check' : v === 'bad' ? 'xmark' : 'minus')}${escapeHtml(checkLabel[k] || k)}</span>`).join('');
        const flags = arr(sp.flagged).map(f => `
            <div class="bt-flag">
                <blockquote class="bt-quote">${escapeHtml(f.line)}</blockquote>
                <dl class="bt-dl">
                    <dt>문제</dt><dd>${escapeHtml(f.problem)}</dd>
                    ${f.rewrite ? `<dt>수정</dt><dd class="bt-accent-text">${escapeHtml(f.rewrite)}</dd>` : ''}
                    ${f.rewrite_ko ? `<dt>뜻</dt><dd class="bt-muted">${escapeHtml(f.rewrite_ko)}</dd>` : ''}
                </dl>
            </div>`).join('');
        return `<article class="bt-vcard">
            <div class="bt-vcard-head"><h4>${versionTitle(sp.version)}</h4>
                ${sc === null ? `<span class="bt-tag bt-tag-ghost">${sp.status === 'no_sample' ? '샘플 없음' : '결과 없음'}</span>` : `<span class="bt-vcard-score" style="color:${scoreColor(sc)}">${sc}<small>%</small></span>`}</div>
            ${sc === null ? '' : `<div class="bt-bar"><i style="width:${sc}%;background:${scoreColor(sc)}"></i></div>`}
            ${checks ? `<div class="bt-checks">${checks}</div>` : ''}
            ${sp.style_ko ? `<div class="bt-explain"><span class="bt-explain-label">원래 말투</span><div class="bt-prose">${prose(sp.style_ko)}</div></div>` : ''}
            ${sp.personality_ko ? `<div class="bt-explain"><span class="bt-explain-label">성격 느낌</span><div class="bt-prose">${prose(sp.personality_ko)}</div></div>` : ''}
            ${sp.bot_style_ko ? `<div class="bt-explain bt-explain-bot"><span class="bt-explain-label">봇의 말투</span><div class="bt-prose">${prose(sp.bot_style_ko)}</div></div>` : ''}
            ${sp.comment ? `<div class="bt-prose bt-muted">${prose(sp.comment)}</div>` : ''}
            ${flags ? `<div class="bt-stack">${flags}</div>` : ''}
        </article>`;
    }).join('');

    const ooc = arr(p.ooc_moments).map(o => `
        <div class="bt-flag">
            <blockquote class="bt-quote">${escapeHtml(o.line)}</blockquote>
            <dl class="bt-dl">
                <dt>문제</dt><dd>${escapeHtml(o.problem)}</dd>
                ${o.fix ? `<dt>수정</dt><dd class="bt-accent-text">${escapeHtml(o.fix)}</dd>` : ''}
            </dl>
        </div>`).join('');

    const traitRows = arr(r.traits);
    const traitsHtml = traitRows.length ? `<h4 class="bt-subhead">특성별 판정</h4>
        <div class="bt-stat-table-wrap"><table class="bt-stat-table bt-text-table"><thead><tr><th>특성</th><th>판정</th><th>근거 대사</th></tr></thead><tbody>${traitRows.map(t => `<tr><td>${escapeHtml(t.trait)}</td><td><span class="bt-check bt-check-${TRAIT_VERDICT[t.verdict]?.cls || 'na'}">${escapeHtml(TRAIT_VERDICT[t.verdict]?.label || '')}</span></td><td>${t.evidence ? escapeHtml(t.evidence) : '<span class="bt-muted">—</span>'}${t.unverified ? '<small>대사에서 그대로 찾지 못한 인용이에요</small>' : ''}</td></tr>`).join('')}</tbody></table></div>
        <p class="bt-note">점수는 판정으로 계산했어요: 지킴 1, 부분 0.5, 어김 0, 판단 못 함은 빼고 평균.</p>` : '';
    const sugg = arr(r.card_suggestions).map((sg, i) => suggestionHtml(sg, i, 'bt-vcopy', 'bt-vapply')).join('');
    const samples = Object.entries(entry.samples || {}).map(([v, t]) =>
        `<dt>${codeTag(v)}</dt><dd><pre class="bt-paste">${escapeHtml(t)}</pre></dd>`).join('');

    el.innerHTML = `
        ${hollow ? `<section class="bt-card bt-card-warn"><div class="bt-prose"><p><b>${ico('triangle-exclamation')} 이 결과는 비어 있어요.</b> AI가 빈 답을 보냈는데 예전 버전이 그걸 0점 결과로 저장한 거예요. 실제 점수가 아니니 위 버튼으로 <b>다시 검증</b>해 주세요. 또 비어 있으면 설정(톱니 버튼)에서 평가용 연결을 다른 모델로 바꿔 보세요.</p></div></section>` : ''}
        <section class="bt-card bt-hero bt-hero-dual">
            <div class="bt-hero-pair">
                <div class="bt-hero-cell">${ringHtml(pc, 'md')}<span class="bt-hero-caption">원작 캐해 ${deltaHtml(pc, pp?.canon_score)}</span></div>
                <div class="bt-hero-cell">${ringHtml(pf, 'md')}<span class="bt-hero-caption">2차 캐해 ${deltaHtml(pf, pp?.fanon_score)}</span></div>
            </div>
            <div class="bt-hero-meta bt-hero-meta-center">
                <span class="bt-eyebrow">${set.versions ? set.versions.map(v => VOICE_VERSIONS[v].code).join(' · ') : ''}</span>
                <h3>${escapeHtml(set.label || '')} 검증</h3>
                <div class="bt-hero-sub"><span>${escapeHtml(new Date(entry.time).toLocaleString())}</span></div>
            </div>
        </section>

        ${r.summary ? `<section class="bt-card bt-summary">${ico('quote-left')}<div class="bt-prose">${prose(r.summary)}</div></section>` : ''}

        <section class="bt-card bt-card-accent">
            ${cardHead('Action items', '지금 봇에서 고칠 부분', '말투 문제를 없애려면 카드의 어디를 어떻게 고치면 되는지, 급한 순서대로 정리했어요.')}
            ${fixesHtml ? `<div class="bt-stack">${fixesHtml}</div>
                <div class="bt-actions bt-actions-end"><button type="button" id="bt_fixcopyall" class="bt-btn">${ico('list-check')}<span>체크리스트 복사</span></button></div>`
                : '<p class="bt-note">고칠 부분이 없거나, 이전 버전에서 만든 결과예요. 다시 검증하면 나와요.</p>'}
        </section>

        ${r.compare_ko ? `<section class="bt-card">${cardHead('Compare', `${escapeHtml(set.short || '')} 차이`)}<div class="bt-prose">${prose(r.compare_ko)}</div></section>` : ''}

        <section class="bt-card">
            ${cardHead('Speech', '말투 상세')}
            <div class="bt-stack">${speech}</div>
        </section>

        <section class="bt-card">
            ${cardHead('Personality', '성격')}
            <div class="bt-meters">
                ${meterHtml('원작 캐해 일치도', pc, { sub: p.canon_comment, delta: deltaHtml(pc, pp?.canon_score) })}
                ${meterHtml(`2차 캐해 일치도 <small class="bt-muted">${escapeHtml(arr(set.fanon).map(k => FANON_LANGS[k]).join(', '))}</small>`, pf, { sub: p.fanon_comment, delta: deltaHtml(pf, pp?.fanon_score) })}
                ${r.trait_score != null ? meterHtml('특성 지킴 점수', r.trait_score, { sub: '아래 특성별 판정표로 계산했어요.', delta: deltaHtml(r.trait_score, prev?.result?.trait_score) }) : ''}
            </div>
            <div class="bt-lean">
                <div class="bt-lean-labels"><span>원작</span><span>2차</span></div>
                <div class="bt-lean-track"><span class="bt-lean-dot" style="left:${leanPos}%"></span></div>
                <p class="bt-lean-caption">${escapeHtml(leanLabel[p.leaning] || p.leaning || '')}</p>
            </div>
            ${traitsHtml}
            ${ooc ? `<h4 class="bt-subhead">캐붕 의심 장면</h4><div class="bt-stack">${ooc}</div>` : ''}
        </section>

        ${sugg ? `<section class="bt-card">${cardHead('Card', '카드 수정 제안', '복사해서 캐릭터 카드에 붙여넣으세요.')}<div class="bt-stack">${sugg}</div></section>` : ''}
        ${samples ? `<details class="bt-disclosure"><summary><span>생성된 샘플 대사</span>${ico('chevron-down')}</summary><dl class="bt-dl bt-dl-wide">${samples}</dl></details>` : ''}`;

    el.querySelectorAll('.bt-vcopy').forEach(btn => btn.addEventListener('click', () => {
        copyText(arr(r.card_suggestions)[Number(btn.dataset.idx)]?.text || '');
    }));
    el.querySelectorAll('.bt-fixcopy').forEach(btn => btn.addEventListener('click', () => {
        copyText(allFixes[Number(btn.dataset.idx)]?.paste || '');
    }));
    el.querySelectorAll('.bt-fixapply').forEach(btn => btn.addEventListener('click', () => {
        const f = allFixes[Number(btn.dataset.idx)];
        if (f) openApplyDialog({ field: f.where, text: f.paste || '', reason: f.what || '' });
    }));
    el.querySelectorAll('.bt-vapply').forEach(btn => btn.addEventListener('click', () => {
        const sg = arr(r.card_suggestions)[Number(btn.dataset.idx)];
        if (sg) openApplyDialog({ field: sg.field, text: sg.text || '', reason: sg.reason || '' });
    }));
    el.querySelector('#bt_fixcopyall')?.addEventListener('click', () => copyText(`# ${set.label || ''} 말투 수정 체크리스트\n${fixesMd}`));
}

function renderVoiceForChar(data) {
    writeNamesToUI(data.names);
    renderVoiceProfile(data.voiceProfile);
    renderVoiceResults(data);
    renderNsfwProfile(data.nsfwProfile, data.nsfwRequest || '');
}


// ---------------------------------------------------------------------------
// Card doctor (카드 진단): tokens, prohibition overload, model fit, roleplay weaknesses
// ---------------------------------------------------------------------------

const DOCTOR_FIELDS = [
    ['description', 'Description', true],
    ['personality', 'Personality', true],
    ['scenario', 'Scenario', true],
    ['mesExamples', '예시 대사', true],
    ['system', '시스템 프롬프트', true],
    ['jailbreak', 'Post-History 지시', true],
    ['charDepthPrompt', 'Character Note', true],
    ['firstMessage', '첫 메시지', false],
];

const MODEL_FAMILIES = {
    gpt: { label: 'GPT', icon: 'circle-nodes' },
    claude: { label: 'Claude', icon: 'feather' },
    gemini: { label: 'Gemini', icon: 'star' },
};

async function countTokens(text) {
    const t = String(text || '');
    if (!t) return 0;
    try {
        const n = await ctx().getTokenCountAsync(t);
        if (Number.isFinite(n)) return n;
    } catch { /* fall back */ }
    return Math.ceil(t.length / 2.2);
}

/** Lorebook entries attached to the character: linked world file first, else the embedded book. */
// ---------- lorebook access with fallbacks (works on older / newer SillyTavern) ----------

const worldNameCache = {};

/** The character's primary lorebook name, from every place SillyTavern may keep it. */
function charWorldName(char) {
    if (!char) return '';
    return char?.data?.extensions?.world
        || char?.extensions?.world
        || (editorBelongsTo(char) ? (document.querySelector('#character_world')?.value || '') : '')
        || worldNameCache[char.avatar]
        || '';
}

/** Like charWorldName, but asks the server for the full character when the local copy is incomplete. */
async function resolveCharWorld(char) {
    const quick = charWorldName(char);
    if (quick || !char?.avatar) return quick;
    try {
        const res = await fetch('/api/characters/get', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ avatar_url: char.avatar }) });
        if (res.ok) {
            const full = await res.json();
            const name = full?.data?.extensions?.world || '';
            worldNameCache[char.avatar] = name;
            return name;
        }
    } catch (e) { console.warn(LOG, 'character fetch failed', e); }
    return '';
}

async function loadWorld(name) {
    const c = ctx();
    if (typeof c.loadWorldInfo === 'function') {
        const d = await c.loadWorldInfo(name);
        if (d) return d;
    }
    const wi = await worldInfoModule();
    if (typeof wi?.loadWorldInfo === 'function') {
        const d = await wi.loadWorldInfo(name);
        if (d) return d;
    }
    const res = await fetch('/api/worldinfo/get', { method: 'POST', headers: c.getRequestHeaders(), body: JSON.stringify({ name }) });
    if (!res.ok) throw new Error(`로어북 “${name}”을 불러오지 못했어요 (${res.status})`);
    return await res.json();
}

async function saveWorld(name, data) {
    const c = ctx();
    if (typeof c.saveWorldInfo === 'function') return c.saveWorldInfo(name, data, true);
    const wi = await worldInfoModule();
    if (typeof wi?.saveWorldInfo === 'function') return wi.saveWorldInfo(name, data, true);
    const res = await fetch('/api/worldinfo/edit', { method: 'POST', headers: c.getRequestHeaders(), body: JSON.stringify({ name, data }) });
    if (!res.ok) throw new Error(`로어북 저장 실패 (${res.status})`);
}

/** Every lorebook name SillyTavern knows (for the manual picker). */
async function allWorldNames() {
    const wi = await worldInfoModule();
    const fromModule = Array.isArray(wi?.world_names) ? wi.world_names : [];
    const fromDom = [...document.querySelectorAll('#world_editor_select option, #world_info option')].map(o => (o.textContent || '').trim()).filter(Boolean);
    return [...new Set([...fromModule, ...fromDom])].filter(n => n && !/^-+|^\s*$/.test(n)).sort((a, b) => a.localeCompare(b));
}

async function getLoreEntries(char) {
    const out = [];
    const worldName = await resolveCharWorld(char);
    if (worldName) {
        try {
            const data = await loadWorld(worldName);
            for (const e of Object.values(data?.entries || {})) {
                out.push({
                    name: e.comment || arr(e.key).slice(0, 3).join(', ') || `#${e.uid}`,
                    keys: arr(e.key).map(String).filter(Boolean),
                    content: String(e.content || ''),
                    constant: !!e.constant,
                    enabled: !e.disable,
                    source: worldName,
                });
            }
        } catch (err) { console.warn(LOG, 'loadWorldInfo failed', err); }
    }
    if (!out.length) {
        for (const e of char?.data?.character_book?.entries || []) {
            out.push({
                name: e.comment || e.name || arr(e.keys).slice(0, 3).join(', ') || '항목',
                keys: arr(e.keys).map(String).filter(Boolean),
                content: String(e.content || ''),
                constant: !!e.constant,
                enabled: e.enabled !== false,
                source: '카드 내장',
            });
        }
    }
    return out;
}

function tokenLevel(n) {
    if (n <= 1500) return { key: 'good', label: '가벼움' };
    if (n <= 3000) return { key: 'ok', label: '적당함' };
    if (n <= 5000) return { key: 'warn', label: '많은 편' };
    return { key: 'bad', label: '과함' };
}

async function analyzeTokens(char) {
    let f = {};
    try { f = ctx().getCharacterCardFields?.() ?? {}; } catch { /* ignore */ }
    const fallback = { description: char?.description, personality: char?.personality, scenario: char?.scenario, mesExamples: char?.mes_example, firstMessage: char?.first_mes };
    const rows = [];
    for (const [key, label, permanent] of DOCTOR_FIELDS) {
        const text = String(f[key] ?? fallback[key] ?? '').trim();
        if (!text) continue;
        rows.push({ key, label, permanent, text, tokens: await countTokens(text) });
    }
    const lore = await getLoreEntries(char);
    for (const e of lore) e.tokens = e.enabled ? await countTokens(e.content) : 0;
    const active = lore.filter(e => e.enabled);
    const loreConstant = active.filter(e => e.constant).reduce((a, e) => a + e.tokens, 0);
    const loreTriggered = active.filter(e => !e.constant);
    const cardPermanent = rows.filter(r => r.permanent).reduce((a, r) => a + r.tokens, 0);
    const permanent = cardPermanent + loreConstant;
    return {
        rows, lore, permanent, cardPermanent, loreConstant,
        loreTriggeredCount: loreTriggered.length,
        loreTriggeredTokens: loreTriggered.reduce((a, e) => a + e.tokens, 0),
        firstMes: rows.find(r => r.key === 'firstMessage')?.tokens || 0,
        maxContext: Number(ctx().maxContext) || 0,
        level: tokenLevel(permanent),
        regex: arr(char?.data?.extensions?.regex_scripts),
        charName: String(char?.name || ''),
    };
}

// --- local lint ---

const NEG_RE = /(\bdon'?t\b|\bdo not\b|\bnever\b|\bmust not\b|\bmustn'?t\b|\bshould not\b|\bshouldn'?t\b|\bavoid\b|\bforbidden\b|\bprohibited\b|\bnot allowed\b|\bno longer\b|금지|하지\s*마|하지\s*말|하지\s*않도록|해서는\s*안|하면\s*안|안\s*된다|말\s*것|않을\s*것|절대\s|없도록|삼가|禁止|厳禁|しないこと|するな|しないで|してはいけない|決して|べからず)/i;
const EMPH_RE = /(\bMUST\b|\bIMPORTANT\b|\bALWAYS\b|\bNEVER\b|\bCRITICAL\b|반드시|무조건|절대|필수|중요|必ず|絶対|重要|!!+)/g;

function splitSentences(text) {
    return String(text || '')
        .replace(/([.!?。！？])\s+/g, '$1\n')
        .split(/\n+/)
        .map(x => x.replace(/^[\s\-*•·>#\d.)]+/, '').trim())
        .filter(x => x.length >= 4);
}

function lintCard(stats, userName) {
    const findings = [];
    const add = (severity, category, title, detail, examples = []) => findings.push({ severity, category, title, detail, examples });
    const permTexts = [
        ...stats.rows.filter(r => r.permanent).map(r => ({ where: r.label, text: r.text })),
        ...stats.lore.filter(e => e.enabled && e.constant).map(e => ({ where: `로어북: ${e.name}`, text: e.content })),
    ];

    // 1) prohibition overload
    const sentences = permTexts.flatMap(p => splitSentences(p.text).map(s => ({ where: p.where, s })));
    // specific prohibitions that name a replacement behaviour are a good pattern — don't count them
    const REPLACEMENT_RE = /(대신|아니라|instead|rather than|reads as|, not |not an? |characterization|→|except|exception|예외|unless|하되|말고)/i;
    const negAll = sentences.filter(x => NEG_RE.test(x.s));
    const neg = negAll.filter(x => !REPLACEMENT_RE.test(x.s));
    const goodNeg = negAll.length - neg.length;
    const ratio = sentences.length ? neg.length / sentences.length : 0;
    if (neg.length >= 8 && ratio >= 0.2) {
        add('medium', '막연한 금지문', `대체 행동 없는 금지문이 많아요 (${neg.length}문장, 전체의 ${Math.round(ratio * 100)}%)`,
            `"~하지 마"만 있고 "대신 어떻게 하는지"가 없는 문장이 많으면 모델이 몸을 사려서 연기가 밋밋해질 수 있어요. 금지문을 지우지 말고 대체 행동을 붙여 주세요 (예: "놀라도 소리치지 않는다 → 느리게 눈만 깜빡인다").${goodNeg ? ` 대체 행동이 붙은 구체적인 금지문 ${goodNeg}개는 좋은 방식이라 세지 않았어요.` : ''}`,
            neg.slice(0, 5).map(x => `[${x.where}] ${x.s}`));
    } else if (neg.length >= 5 && ratio >= 0.12) {
        add('low', '막연한 금지문', `대체 행동 없는 금지문이 조금 있어요 (${neg.length}문장)`,
            '금지문은 지우지 말고, 그 대신 캐릭터가 무엇을 하는지를 한 구절 붙이면 연기가 더 살아나요.',
            neg.slice(0, 4).map(x => `[${x.where}] ${x.s}`));
    }

    // 2) shouting / emphasis spam
    // section headings like "### IDENTITY" are structure, not shouting
    const allPerm = permTexts.map(p => p.text).join('\n').split('\n').filter(l => !/^\s*(#{1,6}\s|\[[^\]]*\]\s*$|[A-Z][A-Z\s&:/-]{2,}$)/.test(l)).join('\n');
    const emph = allPerm.match(EMPH_RE) || [];
    const caps = allPerm.match(/\b[A-Z]{4,}\b/g) || [];
    if (emph.length >= 10 || caps.length >= 10) {
        add('medium', '강조어 남발', `강조어가 너무 많아요 (강조 ${emph.length}회, 대문자 단어 ${caps.length}개)`,
            '"반드시·절대·MUST·IMPORTANT·!!"가 많으면 무엇이 진짜 중요한지 흐려지고, 모델이 규칙 지키기에만 매달려 연기가 딱딱해져요. 정말 중요한 1~2개만 남기세요.',
            [...new Set([...emph, ...caps])].slice(0, 8));
    }

    // 3) duplicated sentences
    const seen = new Map();
    const dups = [];
    for (const x of sentences) {
        const k = x.s.replace(/\s+/g, ' ').toLowerCase();
        if (k.length < 10) continue;
        if (seen.has(k)) dups.push(seen.get(k) === x.where ? `[${x.where}] ${x.s}` : `[${seen.get(k)} ↔ ${x.where}] ${x.s}`);
        else seen.set(k, x.where);
    }
    if (dups.length) add('medium', '중복', `같은 문장이 여러 곳에 있어요 (${dups.length}개)`, '같은 내용이 반복되면 토큰만 늘고, 모델이 그 부분을 과하게 강조해서 받아들여요.', dups.slice(0, 4));

    // 4) card dictates {{user}}
    const un = String(userName || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const userRe = new RegExp(`(\\{\\{user\\}\\}${un ? `|${un}` : ''})\\s*(?:은|는|이|가)\\s*[^.。\\n]{0,40}다(?=[.。!\\s]|$)|(\\{\\{user\\}\\}${un ? `|${un}` : ''})\\s+(?:is|feels|felt|loves|hates|always|will|thinks|wants)\\b`, 'i');
    const userCtl = sentences.filter(x => userRe.test(x.s));
    if (userCtl.length >= 2) {
        add('medium', '{{user}} 조종', `카드가 {{user}}의 감정·행동을 정해버려요 (${userCtl.length}문장)`,
            '카드에 유저의 감정이나 행동이 정해져 있으면, 봇이 유저 대신 말하거나 행동하는 버릇이 생기기 쉬워요. 유저에 대한 설정은 "관계"나 "캐릭터가 유저를 어떻게 보는지"로 바꿔 적어보세요.',
            userCtl.slice(0, 4).map(x => `[${x.where}] ${x.s}`));
    }

    // 5) sizes
    if (stats.level.key === 'bad') add('high', '토큰 과다', `항상 들어가는 토큰이 ${stats.permanent.toLocaleString()}개로 너무 많아요`, '매 응답마다 이만큼이 들어가서 비용·속도에 불리하고, 대화 기록이 들어갈 자리가 줄어요. 중요도가 낮은 설정은 키워드 로어북으로 옮기세요.');
    else if (stats.level.key === 'warn') add('medium', '토큰 과다', `항상 들어가는 토큰이 ${stats.permanent.toLocaleString()}개로 많은 편이에요`, '모든 대화에 꼭 필요한 정보만 카드에 남기고, 특정 상황에만 필요한 설정은 키워드 로어북으로 옮기면 좋아요.');
    if (stats.maxContext && stats.permanent / stats.maxContext > 0.25) add('high', '토큰 과다', `컨텍스트의 ${Math.round(stats.permanent / stats.maxContext * 100)}%를 카드가 차지해요`, '대화 기억이 금방 밀려나서 봇이 최근 대화를 잘 잊어요.');
    const fm = stats.rows.find(r => r.key === 'firstMessage');
    if (fm && fm.tokens > 700) add('medium', '첫 메시지', `첫 메시지가 길어요 (${fm.tokens.toLocaleString()} 토큰)`, '첫 메시지 길이와 문체를 모델이 그대로 따라해서, 이후 응답도 계속 길고 장황해지기 쉬워요.');
    const ex = stats.rows.find(r => r.key === 'mesExamples');
    if (ex && ex.tokens > 1500) add('medium', '예시 대사', `예시 대사가 길어요 (${ex.tokens.toLocaleString()} 토큰)`, '예시 대사가 길면 봇이 그 문장을 그대로 베끼거나 같은 표현을 반복하기 쉬워요. 말투가 드러나는 짧은 예시 3~5개면 충분해요.');

    // 6) lorebook
    const active = stats.lore.filter(e => e.enabled);
    const noKey = active.filter(e => !e.constant && !e.keys.length);
    if (noKey.length) add('medium', '로어북', `키워드가 없는 로어북 항목이 ${noKey.length}개 있어요`, '상시(constant)도 아니고 키워드도 없으면 절대 불러와지지 않아요.', noKey.slice(0, 5).map(e => e.name));
    const commonKeys = new Set(['나', '너', '그', '그녀', '우리', '사람', '말', 'the', 'a', 'i', 'you', 'he', 'she', 'it', 'and', '私', '俺', '僕', 'の', 'は']);
    const weakKeys = active.flatMap(e => e.keys.filter(k => k.trim().length <= 1 || commonKeys.has(k.trim().toLowerCase())).map(k => `${e.name}: "${k}"`));
    if (weakKeys.length) add('medium', '로어북', `너무 흔한 키워드가 있어요 (${weakKeys.length}개)`, '한 글자나 흔한 단어가 키워드면 거의 매번 발동해서, 상시 항목처럼 토큰을 먹어요.', weakKeys.slice(0, 6));
    const keyMap = new Map();
    for (const e of active) for (const k of e.keys) { const kk = k.trim().toLowerCase(); if (!kk) continue; keyMap.set(kk, [...(keyMap.get(kk) || []), e.name]); }
    const dupKeys = [...keyMap.entries()].filter(([, v]) => v.length > 1);
    if (dupKeys.length) add('low', '로어북', `여러 항목이 같은 키워드를 써요 (${dupKeys.length}개)`, '같은 키워드에 여러 항목이 한꺼번에 발동해서 토큰이 튈 수 있어요. 의도한 게 아니면 정리하세요.', dupKeys.slice(0, 5).map(([k, v]) => `"${k}" → ${v.join(', ')}`));
    const big = active.filter(e => e.tokens > 600);
    if (big.length) add('low', '로어북', `아주 긴 로어북 항목이 ${big.length}개 있어요`, '항목 하나가 길면 발동할 때마다 토큰이 크게 늘어요. 여러 항목으로 쪼개면 필요한 부분만 불러와져요.', big.slice(0, 5).map(e => `${e.name} (${e.tokens} 토큰)`));
    if (stats.loreConstant > 1500) add('medium', '로어북', `상시(constant) 로어북이 ${stats.loreConstant.toLocaleString()} 토큰이에요`, '상시 항목은 카드 본문처럼 매번 들어가요. 꼭 필요한 것만 상시로 두고 나머지는 키워드 항목으로 바꾸세요.');

    findings.push(...lintRegex(stats, userName), ...lintStatusRules(stats));
    const order = { high: 0, medium: 1, low: 2 };
    return findings.sort((a, b) => order[a.severity] - order[b.severity]);
}

const escRe = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "/pattern/flags" or a bare pattern → RegExp (throws on a broken pattern, like SillyTavern would fail). */
function cardRegexOf(sc, charName, userName) {
    let str = String(sc.findRegex || '');
    const mode = Number(sc.substituteRegex) || (sc.substituteRegex === true ? 1 : 0);
    if (mode) {
        const sub = (n) => (mode === 2 ? escRe(n) : n);
        str = str.replace(/\{\{char\}\}/gi, sub(charName || 'char')).replace(/\{\{user\}\}/gi, sub(userName || 'user'));
    }
    const m = str.match(/^\/([\s\S]+)\/([a-z]*)$/i);
    return m ? new RegExp(m[1], m[2]) : new RegExp(str);
}

/**
 * Card regex check (v4.10.0, no AI): scripts embedded in the card that do not compile, refer to a
 * capture group that does not exist, match an empty string, or never match the recent chat.
 * Only display-only / prompt-only scripts are tested on the chat, because other output scripts have
 * already rewritten the stored messages.
 */
function lintRegex(stats, userName) {
    const out = [];
    const add = (severity, title, detail, examples = []) => out.push({ severity, category: '카드 정규식', title, detail, examples });
    const scripts = arr(stats.regex).filter(sc => sc && !sc.disabled && String(sc.findRegex || '').trim());
    if (!scripts.length) return out;
    const chat = arr(ctx().chat).filter(m => m && !m.is_system && typeof m.mes === 'string').slice(-30);
    const name = (sc) => sc.scriptName || '이름 없는 정규식';
    const broken = []; const badGroup = []; const empty = []; const unused = [];
    for (const sc of scripts) {
        let re;
        try { re = cardRegexOf(sc, stats.charName, userName); } catch (e) { broken.push(`${name(sc)}: ${e.message}`); continue; }
        const groups = (new RegExp(`${re.source}|`).exec('') || []).length - 1;
        const refs = [...String(sc.replaceString || '').matchAll(/\$(\d{1,2})/g)].map(x => Number(x[1])).filter(n => n > groups);
        if (refs.length) badGroup.push(`${name(sc)}: $${refs[0]} (괄호 묶음 ${groups}개)`);
        const probe = new RegExp(re.source, re.flags.replace('g', '').replace('y', ''));
        if (probe.test('') && String(sc.replaceString || '')) empty.push(name(sc));
        if (sc.markdownOnly || sc.promptOnly) {
            const place = arr(sc.placement).map(Number);
            const pool = chat.filter(m => (m.is_user ? place.includes(1) : place.includes(2)));
            if (pool.length >= 5 && !pool.some(m => probe.test(m.mes))) unused.push(`${name(sc)} (최근 ${pool.length}개 메시지)`);
        }
    }
    if (broken.length) add('high', `작동하지 않는 정규식이 ${broken.length}개 있어요`, '패턴에 문법 오류가 있어서 SillyTavern이 이 정규식을 건너뛰어요. 확장 → 정규식에서 패턴을 고쳐 주세요.', broken.slice(0, 5));
    if (badGroup.length) add('medium', `없는 괄호 묶음을 쓰는 정규식이 ${badGroup.length}개 있어요`, '바꿀 글의 $숫자가 패턴의 괄호 묶음 개수보다 커서, 그 자리가 빈칸이나 글자 그대로 나와요.', badGroup.slice(0, 5));
    if (empty.length) add('medium', `빈 글에도 맞는 정규식이 ${empty.length}개 있어요`, '패턴이 아무 글자도 없는 자리에도 맞아서, 바꿀 글이 엉뚱한 곳에 여러 번 끼어들 수 있어요. 패턴에 꼭 있어야 하는 글자를 넣어 주세요.', empty.slice(0, 5));
    if (unused.length) add('low', `최근 채팅에서 한 번도 안 맞은 정규식이 ${unused.length}개 있어요`, '화면용·프롬프트용 정규식인데 최근 메시지 어디에도 안 맞았어요. 드문 장면용이면 괜찮고, 아니면 봇 답장 형식이 바뀌었는지 확인해 주세요.', unused.slice(0, 5));
    return out;
}

const STATUS_WORD_RE = /(상태\s*창|스테이터스|status\s*(?:window|bar|block|panel|board)|statusblock|<status|状态栏|状態欄|ステータス)/i;

/** One status-window instruction found in a card field or lorebook entry. */
function statusRuleOf(where, text) {
    const t = String(text || '');
    if (!STATUS_WORD_RE.test(t)) return null;
    const tags = [...new Set([...t.matchAll(/<([a-zA-Z_][\w-]*)[^>]*>[\s\S]*?<\/\1>/g)].map(x => x[1].toLowerCase()))];
    const keys = [...new Set([...t.matchAll(/^[ \t>*\-•|]*([^\s:：<>{}[\]|][^:：\n<>{}|]{0,18}?)\s*[:：]/gm)].map(x => x[1].trim().toLowerCase()).filter(k => k && !/^https?$/.test(k)))];
    const fence = /```/.test(t);
    if (!tags.length && keys.length < 3 && !fence) return null;
    return { where, tags, keys };
}

/**
 * Status-window rule conflicts (v4.10.0, no AI): the same status window defined in several places
 * (card fields, lorebook entries) means the model gets two templates and mixes them.
 */
function lintStatusRules(stats) {
    const out = [];
    const rules = [
        ...stats.rows.filter(r => r.key !== 'firstMessage' && r.key !== 'mesExamples').map(r => statusRuleOf(r.label, r.text)),
        ...stats.lore.filter(e => e.enabled).map(e => statusRuleOf(`로어북: ${e.name}`, e.content)),
    ].filter(Boolean);
    if (rules.length < 2) return out;
    const tagSets = rules.filter(r => r.tags.length);
    const tagClash = tagSets.length >= 2 && tagSets.some(a => tagSets.some(b => a !== b && !a.tags.some(t => b.tags.includes(t))));
    const keySets = rules.filter(r => r.keys.length >= 3);
    const keyClash = keySets.length >= 2 && keySets.some(a => keySets.some(b => {
        if (a === b) return false;
        const same = a.keys.filter(k => b.keys.includes(k)).length;
        return same / Math.min(a.keys.length, b.keys.length) < 0.5;
    }));
    if (tagClash || keyClash) {
        out.push({ severity: 'high', category: '상태창', title: `상태창 형식이 ${rules.length}곳에서 서로 달라요`,
            detail: `${tagClash ? '감싸는 태그 이름이' : '항목 이름이'} 서로 달라서, 봇이 두 형식을 섞거나 매번 다른 상태창을 쓸 수 있어요. 형식은 한 곳에만 두고, 나머지 곳에서는 그 형식을 따르라고만 적어 주세요.`,
            examples: rules.map(r => `${r.where}: ${r.tags.length ? `<${r.tags.slice(0, 3).join('>, <')}>` : r.keys.slice(0, 6).join(', ')}`).slice(0, 6) });
    } else {
        out.push({ severity: 'medium', category: '상태창', title: `상태창 규칙이 ${rules.length}곳에 있어요`,
            detail: '같은 상태창 규칙이 여러 곳에 있으면 토큰이 겹치고, 한 곳만 고쳤을 때 둘이 어긋나요. 한 곳에만 두는 것을 권해요.',
            examples: rules.map(r => r.where).slice(0, 6) });
    }
    return out;
}

// --- local chat stats ---

/**
 * v4.8: stock phrases AI roleplay overuses (Antislop 2025, Shaib 2025). Shown for reference only and never
 * scored: once or twice is fine, the same one in many replies reads as machine-made. [label, pattern]
 */
const CLICHE_PATTERNS = [
    ['입꼬리가 올라감', /입꼬리[가를]?\s*(?:살짝\s*)?(?:올라|올리|올렸|말려|말아)/],
    ['숨을 삼킴·들이켬', /숨을\s*(?:삼켰|삼키|들이켰|들이키|훅\s*들이)/],
    ['숨이 멎음', /숨이\s*(?:멎|막히|턱\s*막)/],
    ['눈을 가늘게 뜸', /눈을\s*가늘게/],
    ['낮게 웃음·낮은 웃음', /낮게\s*웃|낮은\s*웃음/],
    ['나지막이·나직이', /나지막(?:이|한)|나직(?:이|한|하게)/],
    ['옅은·희미한 미소', /(?:옅은|희미한|엷은)\s*미소/],
    ['심장이 쿵·두근', /심장이\s*(?:쿵|두근|철렁|빠르게\s*뛰)/],
    ['등골이 오싹', /등골이\s*(?:오싹|서늘)/],
    ['전류가 흐름', /전류가\s*(?:흐르|흘렀|통하)/],
    ['공기가 무거워짐·팽팽해짐', /공기가\s*(?:무거워|팽팽|달라|얼어)/],
    ['정적·침묵이 흐름', /(?:정적|침묵)이\s*(?:흘렀|흐르|감돌)/],
    ['시간이 멈춘 듯', /시간이\s*멈춘\s*(?:듯|것\s*같)/],
    ['눈동자가 흔들림', /눈동자가\s*(?:흔들|떨리)/],
    ['눈빛이 어두워짐', /눈빛이\s*(?:어두워|깊어|짙어)/],
    ['무언가가 스침', /무언가가?\s*스(?:쳤|치)/],
    ['알 수 없는 감정·묘한 감정', /(?:알\s*수\s*없는|묘한)\s*(?:감정|기분)/],
    ['턱에 힘이 들어감', /턱(?:에|이)\s*(?:힘이|굳)/],
    ['입술을 깨묾', /입술을\s*(?:깨물|짓씹)/],
    ['~하지 않을 수 없었다', /하지\s*않을\s*수\s*없었/],
    ['오존·라벤더 같은 냄새', /오존|라벤더|머스크\s*향|바닐라\s*향/],
    ['shiver down the spine', /shiver(?:s)?\s+(?:ran\s+|run\s+)?down/i],
    ['breath hitched', /breath\s+hitch/i],
    ['barely above a whisper', /barely\s+above\s+a\s+whisper/i],
    ['a mix of ~', /\ba\s+mix(?:ture)?\s+of\b/i],
    ['testament to', /testament\s+to/i],
    ['smirk', /\bsmirk/i],
    ['eyes darkened', /eyes\s+darken/i],
    ['ministrations', /ministrations/i],
];

/** How many bot replies use each stock phrase (only phrases that appear at least once). */
function clicheCounts(texts) {
    return CLICHE_PATTERNS.map(([label, re]) => [label, texts.filter(t => re.test(t)).length]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
}

function chatStats() {
    const bots = ctx().chat.filter(m => m && !m.is_user && !m.is_system && typeof m.mes === 'string').slice(-30);
    if (!bots.length) return null;
    const lens = bots.map(m => m.mes.length);
    const avg = Math.round(lens.reduce((a, b) => a + b, 0) / lens.length);
    const opener = (t) => t.replace(/^[\s*"「『“]+/, '').slice(0, 10);
    const opCount = new Map();
    for (const m of bots) { const o = opener(m.mes); if (o.length >= 4) opCount.set(o, (opCount.get(o) || 0) + 1); }
    const repeatedOpeners = [...opCount.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 4);

    // phrases (5-char windows over normalized text) repeated across ≥3 messages
    const grams = new Map();
    for (const [i, m] of bots.entries()) {
        const t = m.mes.replace(/\s+/g, ' ');
        const local = new Set();
        const words = t.split(' ');
        for (let j = 0; j + 3 <= words.length; j++) {
            const g = words.slice(j, j + 3).join(' ');
            if (g.replace(/[^\p{L}]/gu, '').length >= 6) local.add(g);
        }
        for (const g of local) grams.set(g, (grams.get(g) || new Set()).add(i));
    }
    const repeatedPhrases = [];
    const candidates = [...grams.entries()].map(([g, set]) => [g, set.size]).filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]);
    for (const [g, n] of candidates) {
        const w = g.split(' ');
        // skip windows that overlap a phrase we already picked (same sentence, shifted by one word)
        if (repeatedPhrases.some(([pg]) => { const pw = pg.split(' '); return w.filter(x => pw.includes(x)).length >= 2; })) continue;
        repeatedPhrases.push([g, n]);
        if (repeatedPhrases.length >= 6) break;
    }
    const endsQ = bots.filter(m => /[?？]\s*["」”]?\s*$/.test(m.mes.trim())).length;
    return { count: bots.length, avg, min: Math.min(...lens), max: Math.max(...lens), repeatedOpeners, repeatedPhrases, endsQuestionPct: Math.round(endsQ / bots.length * 100), cliches: clicheCounts(bots.map(m => m.mes)) };
}

// --- AI reviews ---

const MODEL_HEURISTICS = [
    'Model-family heuristics (use as hints, judge from the actual card):',
    '- Claude: follows natural prose and clear sections well; heavy lists of "never/don\'t" make it cautious, stiff or oddly fixated on the forbidden thing; long OOC rule blocks reduce immersion; strong at subtext when given motivation and inner logic.',
    '- GPT: follows explicit rules literally but may still drift into purple prose, clichés, moralizing or summarizing endings and ending every reply with a question; benefits from concrete example dialogue and clear speech rules; long prohibition lists get partially ignored.',
    '- Gemini: very instruction-sensitive and verbose; prone to repeating phrases/structures, over-describing, echoing card/lorebook text verbatim, and ballooning length; large constant lorebooks and long first messages amplify this.',
].join('\n');

async function runCardDoctor() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const s = getSettings();
    running = true;
    updateRunState();
    try {
        const stats = await withTimer('🧮 토큰 세는 중…', analyzeTokens(char));
        const lint = lintCard(stats, ctx().name1);
        renderDoctorLocal(stats, lint);
        const charData = await loadCharData(char);
        const loreList = stats.lore.filter(e => e.enabled).slice(0, 40)
            .map(e => `- ${e.constant ? '[constant]' : `[keys: ${e.keys.slice(0, 5).join(', ')}]`} ${e.name} (${e.tokens} tok): ${truncate(e.content.replace(/\s+/g, ' '), e.constant ? 600 : 220)}`).join('\n');
        const system = [
            'You are an expert prompt engineer for character roleplay bots (SillyTavern character cards and lorebooks).',
            'Diagnose how well this card will make GPT, Claude and Gemini models roleplay the character — and above all whether the roleplay will be FUN: token efficiency, clarity, structure, vague prohibitions, contradictions, vague traits, {{user}} control, things that cause repetition or bland/stiff acting, lorebook design.',
            MODEL_HEURISTICS,
            funGuard(charData),
            'Do NOT flag the fun engines above as problems. Specific prohibitions that come with a replacement behavior, per-language speech mechanics, escalation tiers, running gags and directorial cues are strengths even if they cost tokens. Only flag token cost when the text is redundant, wiki-like trivia, or never affects a scene.',
            'Rewrite examples: turn vague prohibitions or flat lines into vivid, concrete, playable instructions. Never make a line blander or shorter at the cost of flavor.',
            pasteLangRule(charData),
            'Everything human-readable in natural Korean (quotes of the card stay exactly as written; rewrites and paste follow PASTE TEXT LANGUAGE). Short, concrete sentences.',
            NO_SHIP_RULE,
            'Limits: issues ≤ 8, rewrite_examples ≤ 4. JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            '{"overall": <0-100 how well the card supports good roleplay>, "fun": <0-100 how fun the roleplay will likely be>, "summary": "<2-3 sentences>",',
            ' "model_fit": [{"model": "gpt"|"claude"|"gemini", "score": <0-100>, "good": "<what fits well>", "risk": "<problems this model will have>", "tip": "<one-line tip for this model>"}],',
            ` "issues": [{"severity": "high"|"medium"|"low", "category": "막연한 금지문|토큰 낭비|모순|모호함|{{user}} 조종|반복 유발|재미 부족|구조·형식|로어북|기타", "where": "<field name or lorebook entry>", "problem": "", "evidence": "<카드 인용>", "fix": "", "paste": "<바꿔 넣을 문장, 없으면 빈 문자열>", ${FUN_IMPACT_DOC}}],`,
            ' "rewrite_examples": [{"before": "", "after": "", "why": ""}]}',
        ].join('\n');
        const prompt = [
            `[Tokens] always sent ${stats.permanent} (card ${stats.cardPermanent} + constant lore ${stats.loreConstant}), first message ${stats.firstMes}, keyword lore ${stats.loreTriggeredCount} entries / ${stats.loreTriggeredTokens} tok, max context ${stats.maxContext || 'unknown'}`,
            `[Tokens per field]\n${stats.rows.map(r => `- ${r.label}: ${r.tokens}`).join('\n')}`,
            lint.length ? `[Problems found by the automatic lint]\n${lint.map(f => `- (${f.severity}) ${f.title}`).join('\n')}` : '',
            charData.authorNote ? `[Creator's note — intentional settings]\n${charData.authorNote}` : '',
            `[Full character card]\n${truncate(stats.rows.map(r => `### ${r.label}\n${r.text}`).join('\n\n'), 14000)}`,
            loreList ? `[Lorebook]\n${loreList}` : '[No lorebook]',
            'Now output the JSON diagnosis.',
        ].filter(Boolean).join('\n\n');
        const result = await requestJsonComplete({ system: withCustom(system, 'doctor'), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '🩺 GPT·Claude·Gemini 적합도 진단 중…' });
        const cd = await loadCharData(char);
        cd.doctor = { ...(cd.doctor || {}), card: { time: Date.now(), result, permanent: stats.permanent } };
        await saveCharData(char, cd);
        renderDoctorCard(cd.doctor.card);
        setStatus(`✅ 카드 진단 완료 — 롤플 적합도 ${pctText(result.overall)}`);
        toastr.success('카드 진단 완료');
        setMinimized(false);
        scrollPanelTo($id('doc_card'));
    } catch (e) {
        console.error(LOG, e);
        if (e.raw) { $id('doc_card').innerHTML = `<section class="bt-card bt-card-warn">${cardHead('Format error', '결과를 표로 만들지 못했어요', '한 번 더 눌러보세요.')}<pre class="bt-paste">${escapeHtml(e.raw)}</pre></section>`; setStatus('⚠️ 결과 형식이 깨져서 원문을 보여드려요'); }
        else { setStatus(`❌ 카드 진단 실패: ${e.message}`); btError(`카드 진단 실패: ${e.message}`); }
    } finally {
        running = false;
        updateRunState();
    }
}

async function runChatDoctor() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const st = chatStats();
    if (!st || st.count < 3) { toastr.warning('봇 답장이 3개 이상 있어야 해요. 테스트 탭에서 자동 테스트를 먼저 돌려보세요.'); return; }
    const s = getSettings();
    running = true;
    updateRunState();
    try {
        const stats = await analyzeTokens(char);
        const cdFun = await loadCharData(char);
        const system = [
            'You are an expert reviewer of AI roleplay quality.',
            'Read the bot\'s replies in this roleplay chat and find what is disappointing from a roleplayer\'s point of view, and trace each problem back to the card/lorebook when possible.',
            'Look for: repetitive sentence openings/structures, reused phrases, parroting the user, speaking or acting for {{user}}, purple prose/over-description, replies too long or too short, bland or passive acting, forgetting character traits, ignoring lorebook info, OOC tone, clichés, ending every reply with a question, summarizing/moralizing endings, stiffness caused by prohibitions.',
            'Also judge FUN: does the bot create small conflicts or hooks, use physical beats and signature cues, pay off running gags and nicknames, escalate when triggered, show subtext through the body, and leave {{user}} something to react to? Boring-but-accurate replies are a problem.',
            funGuard(cdFun),
            pasteLangRule(cdFun),
            MODEL_HEURISTICS,
            'Everything in natural Korean (quotes stay in the chat\'s language).',
            NO_SHIP_RULE,
            CHAT_CONTEXT_RULE,
            'Limits: patterns ≤ 7, evidence ≤ 2 quotes each. JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            '{"overall": <0-100 roleplay quality>, "fun": <0-100 how fun this chat was>, "summary": "<2-3 sentences>", "strengths": ["..."],',
            ' "patterns": [{"severity": "high"|"medium"|"low", "name": "<short name of the problem>", "evidence": ["<quoted bot line>"], "cause": "<which part of the card/lorebook causes it (empty if unknown)>", "fix": "<고치는 방법>", "paste": "<카드에 넣을 문장, 없으면 빈 문자열>"}]}',
        ].join('\n');
        const statLine = `${st.count} bot replies, average ${st.avg} chars (min ${st.min}, max ${st.max}), ${st.endsQuestionPct}% end with a question` +
            (st.repeatedOpeners.length ? `\nRepeated openings: ${st.repeatedOpeners.map(([o, n]) => `"${o}…" ×${n}`).join(', ')}` : '') +
            (st.repeatedPhrases.length ? `\nPhrases repeated across replies: ${st.repeatedPhrases.map(([g, n]) => `"${g}" ×${n}`).join(', ')}` : '') +
            (arr(st.cliches).some(([, n]) => n >= 2) ? `\nStock AI phrases (replies that use them): ${st.cliches.filter(([, n]) => n >= 2).map(([g, n]) => `${g} ×${n}`).join(', ')}` : '');
        const prompt = [
            `[Automatic stats]\n${statLine}`,
            `[Character card summary]\n${truncate(stats.rows.map(r => `### ${r.label}\n${r.text}`).join('\n\n'), 7000)}`,
            chatOpeningBlock(Math.min(40, Math.max(10, Number(s.evalMessages) || 20))),
            `[Roleplay chat log]\n${collectChatLog(Math.min(40, Math.max(10, Number(s.evalMessages) || 20)))}`,
            'Now output the JSON review.',
        ].filter(Boolean).join('\n\n');
        const result = await requestJsonComplete({ system: withCustom(system, 'doctor'), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '💬 롤플 채팅 아쉬운 점 찾는 중…' });
        const cd = await loadCharData(char);
        cd.doctor = { ...(cd.doctor || {}), chat: { time: Date.now(), result, stats: st } };
        await saveCharData(char, cd);
        renderDoctorChat(cd.doctor.chat);
        setStatus(`✅ 채팅 진단 완료 — 롤플 품질 ${pctText(result.overall)}`);
        toastr.success('채팅 진단 완료');
        setMinimized(false);
        scrollPanelTo($id('doc_chat'));
    } catch (e) {
        console.error(LOG, e);
        if (e.raw) { $id('doc_chat').innerHTML = `<section class="bt-card bt-card-warn">${cardHead('Format error', '결과를 표로 만들지 못했어요', '한 번 더 눌러보세요.')}<pre class="bt-paste">${escapeHtml(e.raw)}</pre></section>`; setStatus('⚠️ 결과 형식이 깨져서 원문을 보여드려요'); }
        else { setStatus(`❌ 채팅 진단 실패: ${e.message}`); btError(`채팅 진단 실패: ${e.message}`); }
    } finally {
        running = false;
        updateRunState();
    }
}

// --- first message / alternate greetings (v4.8) ---

const GREET_ASPECTS = [
    ['scene', '장면', 'a concrete place, moment and situation {{user}} can step into'],
    ['relationship', '관계', 'who {{user}} is to the character and how close they are is clear'],
    ['pov', '시점', 'narration person and tense are consistent and match the card; never narrates from inside {{user}}\'s head'],
    ['pace', '속도', 'length and speed fit an opening: not a long prologue that tells everything, not a bare one-liner'],
    ['hook', '훅', 'ends on something {{user}} can react to right away (a line, an action, a choice, a problem)'],
    ['user_space', '유저 자리', 'leaves {{user}}\'s words, actions, thoughts and feelings to {{user}}; never speaks, acts or decides for {{user}}'],
];
const GREET_RATE = { ok: 'pass', weak: 'partial', bad: 'fail' };

/** The card's greetings: first message, then alternate greetings (empty ones dropped, at most 8). */
function cardGreetings(char) {
    const first = String(char?.first_mes || char?.data?.first_mes || '');
    return [first, ...arr(char?.data?.alternate_greetings).map(String)].map((t, i) => ({ i, text: t })).filter(g => g.text.trim()).slice(0, 8);
}

async function runGreetDoctor() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const greets = cardGreetings(char);
    if (!greets.length) { toastr.warning('카드에 첫 메시지가 없어요'); return; }
    const s = getSettings();
    running = true;
    updateRunState();
    try {
        const cd = await loadCharData(char);
        const system = [
            'You review the OPENING MESSAGES of a roleplay bot: the first message and its alternate greetings. The opening decides whether a user keeps playing.',
            `Rate every greeting on six aspects, each "ok" | "weak" | "bad" with one short Korean note:\n${GREET_ASPECTS.map(([k, , d]) => `- ${k}: ${d}`).join('\n')}`,
            'Quote nothing you did not read. Judge each greeting on its own; alternate greetings may start very different situations on purpose.',
            'For a greeting with any "bad" aspect, give "paste": the whole greeting rewritten so those aspects become "ok", keeping the creator\'s voice, length range, formatting and the character\'s speech; otherwise "paste" is "". "fix_note" = one Korean line: what to change.',
            '"best" = idx of the greeting that starts play best, "best_why" = one Korean line.',
            caehGuide(cd),
            funGuard(cd),
            pasteLangRule(cd),
            NO_SHIP_RULE,
            'Human-readable strings in natural Korean. JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            `{"summary": "<1-2 Korean sentences>", "best": 0, "best_why": "", "greetings": [{"idx": 0, "aspects": {${GREET_ASPECTS.map(([k]) => `"${k}": {"r": "ok"|"weak"|"bad", "note": ""}`).join(', ')}}, "strength": "<what works, short>", "fix_note": "", "paste": ""}]}`,
        ].filter(Boolean).join('\n');
        const card = [['Description', char.description], ['Personality', char.personality], ['Scenario', char.scenario]].filter(([, v]) => String(v || '').trim()).map(([k, v]) => `### ${k}\n${String(v).trim()}`).join('\n\n');
        const prompt = [
            card ? `[Character card (context)]\n${truncate(card, 5000)}` : '',
            ...greets.map(g => `[Greeting idx ${g.i}${g.i === 0 ? ' — first message' : ` — alternate greeting ${g.i}`}]\n${truncate(g.text, 3500)}`),
            'Now output the JSON.',
        ].filter(Boolean).join('\n\n');
        const result = await requestJson({ system: withCustom(system, 'doctor'), prompt, profileId: s.evalProfile, maxTokens: Math.max(4000, 1500 * greets.length), label: '🚪 첫 메시지 진단 중…', expect: ['greetings'] });
        const valid = new Set(greets.map(g => g.i));
        const rows = arr(result?.greetings).filter(g => valid.has(Number(g?.idx)));
        if (!rows.length) throw new Error('AI가 인사말을 하나도 평가하지 않았어요. 다시 눌러 주세요');
        const cd2 = await loadCharData(char);
        cd2.doctor = { ...(cd2.doctor || {}), greet: { time: Date.now(), hash: hashText(greets.map(g => g.text).join('\n---\n')), lens: Object.fromEntries(greets.map(g => [g.i, g.text.length])), result: { ...result, greetings: rows } } };
        await saveCharData(char, cd2);
        renderGreetDoctor(cd2.doctor.greet);
        setStatus(`✅ 첫 메시지 진단 완료 — 인사말 ${rows.length}개`);
        toastr.success('첫 메시지 진단 완료');
        setMinimized(false);
        scrollPanelTo($id('doc_greet'));
    } catch (e) {
        console.error(LOG, e);
        if (e.raw) { $id('doc_greet').innerHTML = `<section class="bt-card bt-card-warn">${cardHead('Format error', '결과를 표로 만들지 못했어요', '한 번 더 눌러보세요.')}<pre class="bt-paste">${escapeHtml(e.raw)}</pre></section>`; setStatus('⚠️ 결과 형식이 깨져서 원문을 보여드려요'); }
        else { setStatus(`❌ 첫 메시지 진단 실패: ${e.message}`); btError(`첫 메시지 진단 실패: ${e.message}`); }
    } finally {
        running = false;
        updateRunState();
    }
}

function renderGreetDoctor(entry) {
    const el = $id('doc_greet');
    if (!el) return;
    if (!entry?.result) { el.innerHTML = ''; return; }
    const r = entry.result;
    const char = getCurrentCharacter();
    const changed = char && entry.hash !== hashText(cardGreetings(char).map(g => g.text).join('\n---\n'));
    const name = (i) => (Number(i) === 0 ? '첫 메시지' : `대체 인사말 ${Number(i)}`);
    const rows = arr(r.greetings);
    el.innerHTML = `
        <section class="bt-card">
            ${cardHead('Greetings', '첫 메시지 진단', escapeHtml(new Date(entry.time).toLocaleString()))}
            ${changed ? `<div class="bt-callout bt-crit-stale">${ico('triangle-exclamation')}<div class="bt-prose"><p>진단한 뒤에 인사말이 바뀌었어요. 다시 진단하면 지금 인사말로 봐요.</p></div></div>` : ''}
            ${r.summary ? `<div class="bt-prose">${prose(String(r.summary))}</div>` : ''}
            ${Number.isInteger(Number(r.best)) && rows.some(g => Number(g.idx) === Number(r.best)) ? `<p class="bt-crit-cause"><span>추천</span>${escapeHtml(name(r.best))}${r.best_why ? ` · ${escapeHtml(String(r.best_why))}` : ''}</p>` : ''}
        </section>
        ${rows.map((g, n) => `
        <section class="bt-card">
            ${cardHead('', escapeHtml(name(g.idx)), entry.lens?.[g.idx] ? `${Number(entry.lens[g.idx]).toLocaleString()}자` : '')}
            <div class="bt-stack">${GREET_ASPECTS.map(([k, label]) => {
                const a = g.aspects?.[k] || {};
                const v = GREET_RATE[a.r] || 'na';
                return `<div class="bt-greet-row">${verdictTag(v)}<b>${label}</b>${a.note ? `<span>${escapeHtml(String(a.note))}</span>` : ''}</div>`;
            }).join('')}</div>
            ${g.strength ? `<p class="bt-crit-cause"><span>좋은 점</span>${escapeHtml(String(g.strength))}</p>` : ''}
            ${g.fix_note ? `<p class="bt-crit-cause"><span>고치기</span>${escapeHtml(String(g.fix_note))}</p>` : ''}
            ${g.paste ? `<details class="bt-fix-more"><summary>${ico('chevron-down')}<span>고친 인사말 보기</span></summary><div class="bt-paste-wrap"><pre class="bt-paste">${escapeHtml(String(g.paste))}</pre><span class="bt-paste-actions">${copyBtn('bt-greetcopy', n)}</span></div></details>` : ''}
            <div class="bt-actions"><button type="button" class="bt-btn bt-greettest" data-idx="${Number(g.idx)}"${changed ? ' disabled title="인사말이 바뀌었어요. 다시 진단해 주세요"' : ''}>${ico('flask')}<span>이 인사말로 3턴 테스트</span></button></div>
        </section>`).join('')}
        <p class="bt-note">테스트는 새 채팅을 열고 이 인사말로 시작해요. 기준 대본은 쓰지 않아요.</p>`;
    el.querySelectorAll('.bt-greetcopy').forEach(b => b.addEventListener('click', () => copyText(String(rows[Number(b.dataset.idx)]?.paste || ''))));
    el.querySelectorAll('.bt-greettest').forEach(b => b.addEventListener('click', () => {
        if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
        const i = Number(b.dataset.idx);
        runTest(3, { forceNewChat: true, noBench: true, ...(i > 0 ? { greeting: i } : {}) });
    }));
}

// --- doctor UI ---

// ---------------------------------------------------------------------------
// 긴 채팅 점검 (v4.10.0): memory contradictions across a long chat, and how much the swipes of one
// message wobble. Both read the chat only; nothing new is generated in the chat.
// ---------------------------------------------------------------------------

function longChatCardHtml() {
    return `
      <section class="bt-card" id="bt_longchat_card">
        ${cardHead('Long chat', '긴 채팅 점검', '긴 채팅에서 봇이 앞에서 정한 일을 잊거나 뒤집는지, 같은 답장을 다시 뽑을 때(스와이프) 캐릭터가 흔들리는지 봐요.')}
        <h4 class="bt-subhead">기억 모순 찾기</h4>
        <div class="bt-evalrange">
          <label class="bt-evalrange-f"><span>#</span><input id="bt_memfrom" class="bt-input bt-num" type="number" min="0" inputmode="numeric" placeholder="처음" aria-label="시작 메시지 번호"></label>
          <span class="bt-evalrange-sep" aria-hidden="true">~</span>
          <label class="bt-evalrange-f"><span>#</span><input id="bt_memto" class="bt-input bt-num" type="number" min="0" inputmode="numeric" placeholder="끝" aria-label="끝 메시지 번호"></label>
        </div>
        <p class="bt-note">비워 두면 채팅 처음부터 끝까지 봐요. 아주 긴 채팅은 메시지마다 앞부분만 넣어요.</p>
        <div class="bt-actions"><button type="button" id="bt_memrun" class="bt-btn">${ico('timeline')}<span>기억 모순 찾기</span></button></div>
        <h4 class="bt-subhead">스와이프 흔들림</h4>
        ${field('볼 봇 답장', '<input id="bt_swipemsg" class="bt-input bt-num" type="number" min="0" inputmode="numeric" placeholder="비우면 스와이프가 있는 마지막 답장" aria-label="봇 답장 번호">', '스와이프 2개 이상')}
        <div class="bt-actions"><button type="button" id="bt_swiperun" class="bt-btn">${ico('shuffle')}<span>스와이프 흔들림 보기</span></button></div>
        <p class="bt-note">새로 뽑지 않고, 이미 있는 스와이프만 비교해요.</p>
      </section>
      <div id="bt_doc_mem" class="bt-result"></div>
      <div id="bt_doc_swipe" class="bt-result"></div>`;
}

const MEM_LOG_CHARS = 60000;

/** Numbered log of a message range that fits the budget: long chats get a shorter cut per message. */
function memLog(part) {
    let per = 1200;
    let lines = part.map(x => evalLine(x, per));
    while (lines.join('\n\n').length > MEM_LOG_CHARS && per > 200) {
        per = Math.round(per * 0.7);
        lines = part.map(x => evalLine(x, per));
    }
    return { log: lines.join('\n\n'), per };
}

async function runMemoryCheck() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const r = resolveEvalRange($id('memfrom')?.value ?? '', $id('memto')?.value ?? '');
    if (r.error) { toastr.warning(r.error); return; }
    if (r.note) toastr.info(r.note);
    const { part } = evalSlice(0, { from: r.from, to: r.to });
    if (part.filter(x => !x.m.is_user).length < 3) { toastr.warning('이 범위에 봇 답장이 3개 이상 있어야 해요. 범위를 넓혀 주세요.'); return; }
    const s = getSettings();
    const cd = await loadCharData(char);
    const { log, per } = memLog(part);
    const validMsgs = logMsgIds(log);
    const chatId = ctx().getCurrentChatId?.() ?? '';
    running = true;
    updateRunState();
    try {
        const system = [
            'You check a long roleplay chat for memory contradictions: a BOT reply that contradicts a fact the chat itself established earlier.',
            'Facts that count: names and nicknames, relationships and how they address each other, past events in this chat, places, time of day and dates, injuries and states, items given or lost, promises and plans, things the character said about themselves.',
            'Report a pair only when the later bot reply clearly says the opposite of, or forgets, the earlier message. Character growth, a lie the scene shows as a lie, a joke, or a fact the scene changed on purpose is not a contradiction.',
            'Ignore the card and the original work: compare the chat only with itself.',
            MSG_NUMBER_RULE,
            '"later" = the [#N] number of the bot reply that contradicts; "earlier" = the [#N] number of the message that established the fact (earlier < later). Each quote is the exact words from that message, copied, short.',
            '"memory_line" = one ready-to-paste line that states the established fact positively, for a chat summary or author\'s note, in the chat\'s language, with {{char}} and {{user}} for the two names. Example: "{{char}} broke {{user}}\'s umbrella on the first day and still owes them a new one."',
            'At most 8 items, the clearest first.',
            NO_SHIP_RULE,
            'Human-readable strings in natural Korean. JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            '{"summary": "<1-2 Korean sentences>", "items": [{"severity": "high"|"medium"|"low", "fact": "<what was established>", "conflict": "<what the later reply says instead>", "earlier": <N>, "earlier_quote": "", "later": <N>, "later_quote": "", "memory_line": ""}]}',
        ].join('\n');
        const prompt = [
            cd.authorNote ? `[Creator's note]\n${truncate(cd.authorNote, 1500)}` : '',
            `[Chat log — messages #${r.from} to #${r.to}]\n${log}`,
            'Now output the JSON.',
        ].filter(Boolean).join('\n\n');
        const raw = await requestJsonComplete({ system: withCustom(system, 'doctor'), prompt, profileId: s.evalProfile, maxTokens: 4000, label: '🧠 긴 채팅 기억 모순 찾는 중…' });
        const chat = arr(ctx().chat);
        const num = (v) => Number(String(v ?? '').replace(/^#/, ''));
        const inMsg = (n, q) => { const m = chat[n]; return !!m && typeof m.mes === 'string' && quoteKey(q).length >= 4 && quoteKey(m.mes).includes(quoteKey(q)); };
        const all = arr(raw?.items);
        const items = all.filter(x => {
            const a = num(x?.earlier); const b = num(x?.later);
            return Number.isInteger(a) && Number.isInteger(b) && a < b && validMsgs.has(a) && validMsgs.has(b) && chat[b] && !chat[b].is_user && inMsg(a, x.earlier_quote) && inMsg(b, x.later_quote);
        }).map(x => ({
            severity: SEV_ORDER[x.severity] !== undefined ? x.severity : 'medium',
            fact: String(x.fact || ''), conflict: String(x.conflict || ''),
            earlier: num(x.earlier), earlier_quote: truncate(String(x.earlier_quote), 200),
            later: num(x.later), later_quote: truncate(String(x.later_quote), 200),
            memory_line: String(x.memory_line || ''),
        }));
        const entry = { time: Date.now(), chatId, range: { from: r.from, to: r.to }, per, summary: String(raw?.summary || ''), items, dropped: all.length - items.length };
        cd.doctor = { ...(cd.doctor || {}), memory: entry };
        await saveCharData(char, cd);
        renderMemResult(entry);
        setStatus(`✅ 기억 모순 찾기 완료 — ${items.length}개 찾았어요`);
        scrollPanelTo($id('doc_mem'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 기억 모순 찾기 실패: ${e.message}`);
        btError(`기억 모순 찾기 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

function msgGotoBtn(n, chatId, label) {
    return `<button type="button" class="bt-linkbtn bt-gotomsg" data-mes="${Number(n)}" data-chat="${escapeHtml(chatId || '')}" title="채팅에서 이 메시지로 가기">${ico('arrow-up-right-from-square')} ${label} #${Number(n)} 보기</button>`;
}

function renderMemResult(entry) {
    const el = $id('doc_mem');
    if (!el) return;
    if (!entry) { el.innerHTML = ''; return; }
    const items = [...arr(entry.items)].sort((a, b) => (SEV_ORDER[a.severity] ?? 3) - (SEV_ORDER[b.severity] ?? 3));
    el.innerHTML = `<section class="bt-card">
        ${cardHead('Memory', `기억 모순 ${items.length}개`, `#${entry.range.from}~#${entry.range.to} · ${escapeHtml(new Date(entry.time).toLocaleString())}`)}
        ${entry.summary ? `<div class="bt-prose">${prose(entry.summary)}</div>` : ''}
        ${items.length ? `<div class="bt-stack">${items.map((x, i) => `
          <article class="bt-issue bt-sev-line-${x.severity}">
            <div class="bt-issue-head">${sevTag(x.severity)}<span class="bt-issue-cat">${escapeHtml(x.fact)}</span></div>
            <p class="bt-crit-cause"><span>앞</span>${escapeHtml(x.earlier_quote)}</p>${msgGotoBtn(x.earlier, entry.chatId, '앞 메시지')}
            <p class="bt-crit-cause"><span>뒤</span>${escapeHtml(x.later_quote)}</p>${msgGotoBtn(x.later, entry.chatId, '뒤 답장')}
            ${x.conflict ? `<p class="bt-note">${escapeHtml(x.conflict)}</p>` : ''}
            ${x.memory_line ? `<div class="bt-paste-wrap"><pre class="bt-paste">${escapeHtml(x.memory_line)}</pre><span class="bt-paste-actions">${copyBtn('bt-memcopy', i)}</span></div>
            <p class="bt-note">요약이나 작가 노트에 넣으면 봇이 이 사실을 계속 기억해요.</p>` : ''}
          </article>`).join('')}</div>`
            : `<div class="bt-callout">${ico('circle-check')}<div class="bt-prose"><p>이 범위에서 앞뒤가 안 맞는 답장을 찾지 못했어요.</p></div></div>`}
        ${entry.dropped ? `<p class="bt-note">AI가 낸 것 중 메시지 번호나 인용이 실제 채팅과 맞지 않은 ${entry.dropped}개는 뺐어요.</p>` : ''}
        ${entry.per < 1200 ? `<p class="bt-note">채팅이 길어서 메시지마다 앞 ${entry.per}자까지만 봤어요. 범위를 좁히면 더 자세히 봐요.</p>` : ''}
      </section>`;
    el.querySelectorAll('.bt-gotomsg').forEach(b => b.addEventListener('click', (e) => { e.preventDefault(); gotoChatMessage(Number(b.dataset.mes), b.dataset.chat || ''); }));
    el.querySelectorAll('.bt-memcopy').forEach(b => b.addEventListener('click', () => copyText(items[Number(b.dataset.idx)]?.memory_line || '')));
}

/** Bot message to compare swipes of: the number typed, or the last bot reply with 2+ swipes. */
function swipeTarget(typed) {
    const chat = arr(ctx().chat);
    const ok = (m) => m && !m.is_user && !m.is_system && arr(m.swipes).filter(x => String(x || '').trim()).length >= 2;
    if (String(typed ?? '').trim() !== '') {
        const n = Math.round(Number(typed));
        if (!Number.isInteger(n) || !chat[n]) return { error: `#${typed} 메시지가 이 채팅에 없어요` };
        if (chat[n].is_user) return { error: `#${n}은 유저 메시지예요. 봇 답장 번호를 넣어 주세요.` };
        if (!ok(chat[n])) return { error: `#${n} 답장에는 스와이프가 2개 이상 없어요. 채팅에서 오른쪽 화살표로 다시 뽑은 뒤 해 주세요.` };
        return { n };
    }
    for (let i = chat.length - 1; i >= 0; i--) if (ok(chat[i])) return { n: i };
    return { error: '스와이프가 2개 이상인 봇 답장이 없어요. 채팅에서 봇 답장을 오른쪽 화살표로 다시 뽑은 뒤 해 주세요.' };
}

async function runSwipeCheck() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const t = swipeTarget($id('swipemsg')?.value);
    if (t.error) { toastr.warning(t.error); return; }
    const chat = arr(ctx().chat);
    const msg = chat[t.n];
    const swipes = arr(msg.swipes).map((x, i) => ({ i, text: String(x || '') })).filter(x => x.text.trim()).slice(0, 8);
    const s = getSettings();
    const cd = await loadCharData(char);
    const before = chat.slice(Math.max(0, t.n - 6), t.n).map((m, k) => ({ m, idx: t.n - Math.min(6, t.n) + k })).filter(x => x.m && !x.m.is_system && typeof x.m.mes === 'string');
    running = true;
    updateRunState();
    try {
        const system = [
            'You compare several alternative versions (swipes) of the SAME bot reply in a roleplay chat, written for the same moment.',
            'Variety in events and wording is good. What should stay the same is the character: personality, speech style (first person, how they address {{user}}, sentence endings, verbal tics), attitude toward {{user}} at this point, and facts the chat already established.',
            'For each swipe give "score" 0-100 = how in character it is for this moment, and "note" = one Korean line.',
            '"steady": what stays the same across the swipes (Korean, short). "wobble": each aspect of the character that changes between swipes, with the swipe numbers that break from the rest.',
            'For each wobble, "fix_paste" = a ready-to-paste card line that makes the bot keep that aspect steady, written as a positive directive (what {{char}} does), and "fix_note" = one Korean line. Follow PASTE TEXT LANGUAGE.',
            funGuard(cd),
            pasteLangRule(cd),
            NO_SHIP_RULE,
            'Human-readable strings in natural Korean. JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            '{"summary": "<1-2 Korean sentences>", "swipes": [{"n": 1, "score": 0, "note": ""}], "steady": [""], "wobble": [{"aspect": "", "detail": "", "swipes": [1], "fix_where": "description|personality|mes_example|char_note", "fix_paste": "", "fix_note": ""}]}',
        ].join('\n');
        const prompt = [
            `[Character card]\n${truncate(collectCard(char), 6000)}`,
            before.length ? `[Chat right before the reply]\n${before.map(x => evalLine(x, 800)).join('\n\n')}` : '',
            `[Swipes of bot reply #${t.n}]\n${swipes.map((x, k) => `[S${k + 1}]\n${truncate(x.text, 1500)}`).join('\n\n')}`,
            'Now output the JSON.',
        ].filter(Boolean).join('\n\n');
        const raw = await requestJsonComplete({ system: withCustom(system, 'doctor'), prompt, profileId: s.evalProfile, maxTokens: 3500, label: '🔎 스와이프 비교 중…' });
        const byN = new Map(arr(raw?.swipes).map(x => [Number(x?.n), x]));
        const rows = swipes.map((x, k) => {
            const g = byN.get(k + 1);
            const sc = Number(g?.score);
            return { n: k + 1, swipe: x.i, chars: x.text.length, score: Number.isFinite(sc) ? Math.max(0, Math.min(100, Math.round(sc))) : null, note: String(g?.note || ''), current: x.i === Number(msg.swipe_id) };
        });
        const scored = rows.filter(x => x.score !== null).map(x => x.score);
        const entry = {
            time: Date.now(), msg: t.n, chatId: ctx().getCurrentChatId?.() ?? '',
            summary: String(raw?.summary || ''), rows,
            spread: scored.length >= 2 ? Math.max(...scored) - Math.min(...scored) : null,
            steady: arr(raw?.steady).map(String).filter(Boolean).slice(0, 6),
            wobble: arr(raw?.wobble).filter(x => x && x.aspect).slice(0, 6).map(x => ({
                aspect: String(x.aspect), detail: String(x.detail || ''),
                swipes: arr(x.swipes).map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= rows.length),
                fix_where: APPLY_FIELDS[x.fix_where] ? x.fix_where : 'description', fix_paste: String(x.fix_paste || ''), fix_note: String(x.fix_note || ''),
            })),
        };
        cd.doctor = { ...(cd.doctor || {}), swipe: entry };
        await saveCharData(char, cd);
        renderSwipeResult(entry);
        setStatus(`✅ 스와이프 비교 완료 — #${t.n} 답장 ${rows.length}개${entry.spread !== null ? `, 점수 차이 ${entry.spread}점` : ''}`);
        scrollPanelTo($id('doc_swipe'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 스와이프 비교 실패: ${e.message}`);
        btError(`스와이프 비교 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

function renderSwipeResult(entry) {
    const el = $id('doc_swipe');
    if (!el) return;
    if (!entry) { el.innerHTML = ''; return; }
    const level = entry.spread === null ? '' : entry.spread >= 30 ? '많이 흔들려요' : entry.spread >= 15 ? '조금 흔들려요' : '고르게 나와요';
    el.innerHTML = `<section class="bt-card">
        ${cardHead('Swipes', `#${entry.msg} 답장 스와이프 ${entry.rows.length}개${level ? ` · ${level}` : ''}`, escapeHtml(new Date(entry.time).toLocaleString()))}
        ${msgGotoBtn(entry.msg, entry.chatId, '답장')}
        ${entry.summary ? `<div class="bt-prose">${prose(entry.summary)}</div>` : ''}
        <div class="bt-tokrows">${entry.rows.map(x => `<div class="bt-tokrow"><span class="bt-tokrow-label">스와이프 ${x.n}<small>${x.chars.toLocaleString()}자${x.current ? ' · 보이는 중' : ''}</small></span><span class="bt-tokrow-bar"><i style="width:${x.score ?? 0}%;background:${scoreColor(x.score ?? 0)}"></i></span><span class="bt-tokrow-n">${x.score === null ? '-' : `${x.score}점`}</span></div>${x.note ? `<p class="bt-note">${escapeHtml(x.note)}</p>` : ''}`).join('')}</div>
        ${entry.spread !== null ? `<p class="bt-note">가장 높은 점수와 낮은 점수의 차이: ${entry.spread}점</p>` : ''}
        ${entry.steady.length ? `<h4 class="bt-subhead">매번 같은 점</h4>${renderList(entry.steady, 'bt-list-check')}` : ''}
        ${entry.wobble.length ? `<h4 class="bt-subhead">흔들리는 점</h4><div class="bt-stack">${entry.wobble.map((w, i) => `
          <article class="bt-issue bt-sev-line-medium">
            <div class="bt-fixwhat">${escapeHtml(w.aspect)}${w.swipes.length ? ` <small class="bt-muted">스와이프 ${w.swipes.join(', ')}</small>` : ''}</div>
            ${w.detail ? `<div class="bt-prose bt-muted">${prose(w.detail)}</div>` : ''}
            ${w.fix_note ? `<p class="bt-crit-cause"><span>고치기</span>${escapeHtml(w.fix_note)}</p>` : ''}
            ${w.fix_paste ? `<div class="bt-paste-wrap"><pre class="bt-paste">${escapeHtml(w.fix_paste)}</pre><span class="bt-paste-actions">${copyBtn('bt-swipecopy', i)}${applyBtn('bt-swipeapply', i)}</span></div>` : ''}
          </article>`).join('')}</div>` : ''}
      </section>`;
    el.querySelectorAll('.bt-gotomsg').forEach(b => b.addEventListener('click', (e) => { e.preventDefault(); gotoChatMessage(Number(b.dataset.mes), b.dataset.chat || ''); }));
    el.querySelectorAll('.bt-swipecopy').forEach(b => b.addEventListener('click', () => copyText(entry.wobble[Number(b.dataset.idx)]?.fix_paste || '')));
    el.querySelectorAll('.bt-swipeapply').forEach(b => b.addEventListener('click', () => {
        const w = entry.wobble[Number(b.dataset.idx)];
        if (w) openApplyDialog({ field: w.fix_where, text: w.fix_paste, reason: `스와이프 흔들림: ${w.aspect}${w.fix_note ? ` — ${w.fix_note}` : ''}` });
    }));
}

function doctorPageHtml() {
    return `
    <div class="bt-page" data-page="doctor" style="display:none">
      <nav class="bt-jump" aria-label="진단 바로가기">${[['doc_main', '진단하기'], ['whole_card', '전체 검사'], ['restyle_card', '기준 스타일'], ['longchat_card', '긴 채팅'], ['dedup_card', '중복 정리'], ['diet_card', '토큰 다이어트'], ['applylog_card', '적용 기록']].map(([id, l]) => `<button type="button" class="bt-jump-btn" data-to="bt_${id}">${l}</button>`).join('')}</nav>
${rescueCardHtml()}
      <section class="bt-card" id="bt_doc_main">
        ${cardHead('Card doctor', '카드 진단', '토큰이 과하지 않은지, GPT·Claude·Gemini가 캐릭터를 잘 연기할 수 있는 카드인지, 실제 롤플에서 아쉬운 점이 뭔지 찾아줘요.')}
        <div class="bt-vset-btns">
          <button type="button" class="bt-vset-btn" id="bt_docbtn_fun">
            <span class="bt-doc-ico">${ico('masks-theater')}</span>
            <span class="bt-vset-text"><b>재미 분석</b><small>이 봇이 왜 재밌는지 형식을 분석하고, 지켜야 할 부분을 저장해요. 먼저 해두면 다른 제안이 재미를 해치지 않아요.</small></span>${ico('chevron-right')}
          </button>
          <button type="button" class="bt-vset-btn" id="bt_docbtn_greet">
            <span class="bt-doc-ico">${ico('door-open')}</span>
            <span class="bt-vset-text"><b>첫 메시지 진단</b><small>첫 메시지와 대체 인사말을 장면·관계·시점·속도·훅·유저 자리 6가지로 봐요. 인사말마다 짧게 테스트할 수 있어요.</small></span>${ico('chevron-right')}
          </button>
          <button type="button" class="bt-vset-btn" id="bt_docbtn_local">
            <span class="bt-doc-ico">${ico('calculator')}</span>
            <span class="bt-vset-text"><b>토큰·구조 검사</b><small>AI를 쓰지 않아서 바로 끝나요. 금지문 비율, 중복, 로어북 키워드까지 봐요.</small></span>${ico('chevron-right')}
          </button>
          <button type="button" class="bt-vset-btn" id="bt_docbtn_lore">
            <span class="bt-doc-ico">${ico('book-atlas')}</span>
            <span class="bt-vset-text"><b>로어북 검사</b><small>연결된 로어북 전부를 검사하고, 로어북을 기준으로 채팅과 카드도 검사해요.</small></span>${ico('chevron-right')}
          </button>
          <button type="button" class="bt-vset-btn" id="bt_docbtn_card">
            <span class="bt-doc-ico">${ico('stethoscope')}</span>
            <span class="bt-vset-text"><b>AI 심층 진단</b><small>GPT·Claude·Gemini 적합도, 금지문·모순·모호한 설정, 고쳐 쓴 예시</small></span>${ico('chevron-right')}
          </button>
          <button type="button" class="bt-vset-btn" id="bt_docbtn_chat">
            <span class="bt-doc-ico">${ico('comments')}</span>
            <span class="bt-vset-text"><b>롤플 채팅 아쉬운 점</b><small>현재 채팅의 봇 답장에서 반복·유저 대신 행동·과한 묘사 등을 찾아요.</small></span>${ico('chevron-right')}
          </button>
        </div>
        <p class="bt-note">토큰 수는 지금 연결된 모델의 토크나이저 기준이에요. GPT·Claude·Gemini끼리는 ±10~20% 정도 차이 나요.</p>
      </section>
${wholeCardHtml()}
${kindDoctorHtml()}
      <div id="bt_doc_fun" class="bt-result"></div>
      <div id="bt_doc_greet" class="bt-result"></div>
${restyleCardHtml()}
      <div id="bt_doc_local_view" class="bt-result"></div>
      <div id="bt_doc_lore" class="bt-result"></div>
      <div id="bt_doc_card" class="bt-result"></div>
      <div id="bt_doc_chat" class="bt-result"></div>
${longChatCardHtml()}
${dedupCardHtml()}
${dietCardHtml()}
      <section class="bt-card" id="bt_applylog_card">
        ${cardHead('History', '적용 기록', '봇 테스터로 카드에 넣은 내용이에요. 되돌리면 적용 전 내용으로 돌아가요.')}
        <div id="bt_apply_log" class="bt-stack"></div>
      </section>
    </div>`;
}

function renderDoctorLocal(stats, lint) {
    const el = $id('doc_local_view');
    if (!el) return;
    const max = Math.max(1, ...stats.rows.map(r => r.tokens), stats.loreConstant);
    const row = (label, n, sub = '') => `<div class="bt-tokrow"><span class="bt-tokrow-label">${label}${sub ? `<small>${sub}</small>` : ''}</span><span class="bt-tokrow-bar"><i style="width:${Math.max(2, n / max * 100)}%"></i></span><span class="bt-tokrow-n">${n.toLocaleString()}</span></div>`;
    const rows = stats.rows.map(r => row(escapeHtml(r.label), r.tokens, r.permanent ? '' : '1회')).join('')
        + (stats.loreConstant ? row('상시 로어북', stats.loreConstant) : '')
        + (stats.loreTriggeredCount ? row('키워드 로어북', stats.loreTriggeredTokens, `${stats.loreTriggeredCount}개 · 발동할 때만`) : '');
    const pct = stats.maxContext ? Math.round(stats.permanent / stats.maxContext * 100) : null;
    const findings = lint.map(f => `
        <article class="bt-issue bt-sev-line-${f.severity}">
            <div class="bt-issue-head">${sevTag(f.severity)}<span class="bt-issue-cat">${escapeHtml(f.category)}</span></div>
            <div class="bt-fixwhat">${escapeHtml(f.title)}</div>
            <div class="bt-prose bt-muted">${prose(f.detail)}</div>
            ${f.examples?.length ? `<ul class="bt-list bt-examples">${f.examples.map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul>` : ''}
        </article>`).join('');
    el.innerHTML = `
        <section class="bt-card">
            ${cardHead('Tokens', '토큰 사용량')}
            <div class="bt-tokhero">
                <div><span class="bt-tokhero-n">${stats.permanent.toLocaleString()}</span><span class="bt-tokhero-unit">토큰</span></div>
                <div class="bt-tokhero-meta"><span class="bt-tag bt-lvl-${stats.level.key}">${stats.level.label}</span><span>매 응답마다 항상 들어가는 양${pct !== null ? ` · 컨텍스트의 ${pct}%` : ''}</span></div>
            </div>
            <div class="bt-tokrows">${rows}</div>
        </section>
        <section class="bt-card">
            ${cardHead('Lint', '구조 검사', lint.length ? `${lint.length}가지를 찾았어요.` : '')}
            ${findings ? `<div class="bt-stack">${findings}</div>` : `<div class="bt-callout">${ico('circle-check')}<div class="bt-prose"><p>금지문 비율, 강조어, 중복, 로어북 키워드, 카드 정규식, 상태창 규칙 모두 괜찮아요.</p></div></div>`}
        </section>`;
}

function renderDoctorCard(entry) {
    const el = $id('doc_card');
    if (!el) return;
    if (!entry?.result) { el.innerHTML = ''; return; }
    const r = entry.result;
    const overall = Math.max(0, Math.min(100, Number(r.overall) || 0));
    const models = Object.keys(MODEL_FAMILIES).map(k => {
        const m = arr(r.model_fit).find(x => String(x.model).toLowerCase().includes(k)) || {};
        const sc = Math.max(0, Math.min(100, Number(m.score) || 0));
        return `<article class="bt-model">
            <div class="bt-model-head"><span class="bt-model-name">${ico(MODEL_FAMILIES[k].icon)}${MODEL_FAMILIES[k].label}</span><span class="bt-vcard-score" style="color:${scoreColor(sc)}">${sc}<small>%</small></span></div>
            <div class="bt-bar"><i style="width:${sc}%;background:${scoreColor(sc)}"></i></div>
            <dl class="bt-dl">
                ${m.good ? `<dt>장점</dt><dd>${escapeHtml(m.good)}</dd>` : ''}
                ${m.risk ? `<dt>위험</dt><dd>${escapeHtml(m.risk)}</dd>` : ''}
                ${m.tip ? `<dt>팁</dt><dd class="bt-accent-text">${escapeHtml(m.tip)}</dd>` : ''}
            </dl>
        </article>`;
    }).join('');
    const issues = [...arr(r.issues)].sort((a, b) => (SEV_ORDER[a.severity] ?? 3) - (SEV_ORDER[b.severity] ?? 3)).map((it, i) => `
        <article class="bt-issue bt-sev-line-${SEV_ORDER[it.severity] !== undefined ? it.severity : 'low'}">
            <div class="bt-issue-head">${sevTag(it.severity)}<span class="bt-issue-cat">${escapeHtml(it.category || '')}</span>${it.where ? `<span class="bt-tag bt-tag-ghost">${escapeHtml(it.where)}</span>` : ''}${funBadge(it.fun_impact, it.fun_note)}${contBadge(it.continuity)}</div>
            <div class="bt-prose">${prose(it.problem)}</div>
            ${it.evidence ? `<blockquote class="bt-quote">${escapeHtml(it.evidence)}</blockquote>` : ''}
            ${it.fix ? `<dl class="bt-dl"><dt>수정</dt><dd class="bt-accent-text">${escapeHtml(it.fix)}</dd></dl>` : ''}
            ${it.paste ? `<div class="bt-paste-wrap"><pre class="bt-paste">${escapeHtml(it.paste)}</pre><span class="bt-paste-actions">${copyBtn('bt-doccopy', i)}${applyBtn('bt-docapply', i)}</span></div>` : ''}
        </article>`).join('');
    const sortedIssues = [...arr(r.issues)].sort((a, b) => (SEV_ORDER[a.severity] ?? 3) - (SEV_ORDER[b.severity] ?? 3));
    const rewrites = arr(r.rewrite_examples).map(x => `
        <article class="bt-rewrite">
            <div class="bt-rw bt-rw-before"><span>Before</span><p>${escapeHtml(x.before)}</p></div>
            <div class="bt-rw bt-rw-after"><span>After</span><p>${escapeHtml(x.after)}</p></div>
            ${x.why ? `<div class="bt-prose bt-muted">${prose(x.why)}</div>` : ''}
        </article>`).join('');
    const dFun = r.fun === undefined || r.fun === null || r.fun === '' ? null : Math.max(0, Math.min(100, Number(r.fun) || 0));
    el.innerHTML = `
        <section class="bt-card bt-hero">
            ${ringHtml(overall)}${dFun === null ? '' : ringHtml(dFun, 'md')}
            <div class="bt-hero-meta">
                <span class="bt-eyebrow">AI 진단</span>
                <h3>롤플 적합도${dFun === null ? '' : ' · 재미'}</h3>
                <div class="bt-hero-sub"><span>${escapeHtml(new Date(entry.time).toLocaleString())}</span></div>
            </div>
        </section>
        ${r.summary ? `<section class="bt-card bt-summary">${ico('quote-left')}<div class="bt-prose">${prose(r.summary)}</div></section>` : ''}
        <section class="bt-card">${cardHead('Model fit', '모델별 적합도')}<div class="bt-stack">${models}</div></section>
        ${issues ? `<section class="bt-card">${cardHead('Issues', '고칠 점')}<div class="bt-stack">${issues}</div></section>` : ''}
        ${rewrites ? `<section class="bt-card">${cardHead('Rewrite', '이렇게 바꿔 보세요', '금지문이나 모호한 문장을 긍정문·구체적인 문장으로 고친 예시예요.')}<div class="bt-stack">${rewrites}</div></section>` : ''}`;
    el.querySelectorAll('.bt-doccopy').forEach(btn => btn.addEventListener('click', () => copyText(sortedIssues[Number(btn.dataset.idx)]?.paste || '')));
    el.querySelectorAll('.bt-docapply').forEach(btn => btn.addEventListener('click', () => {
        const it = sortedIssues[Number(btn.dataset.idx)];
        if (it) openApplyDialog({ field: it.where, text: it.paste || '', reason: it.problem || '' });
    }));
}

function renderDoctorChat(entry) {
    const el = $id('doc_chat');
    if (!el) return;
    if (!entry?.result) { el.innerHTML = ''; return; }
    const r = entry.result;
    const st = entry.stats || {};
    const overall = Math.max(0, Math.min(100, Number(r.overall) || 0));
    const sorted = [...arr(r.patterns)].sort((a, b) => (SEV_ORDER[a.severity] ?? 3) - (SEV_ORDER[b.severity] ?? 3));
    const patterns = sorted.map((pt, i) => `
        <article class="bt-issue bt-sev-line-${SEV_ORDER[pt.severity] !== undefined ? pt.severity : 'low'}">
            <div class="bt-issue-head">${sevTag(pt.severity)}<span class="bt-issue-cat">${escapeHtml(pt.name || '')}</span></div>
            ${arr(pt.evidence).map(q => `<blockquote class="bt-quote">${escapeHtml(q)}</blockquote>`).join('')}
            <dl class="bt-dl">
                ${pt.cause ? `<dt>원인</dt><dd>${escapeHtml(pt.cause)}</dd>` : ''}
                ${pt.fix ? `<dt>수정</dt><dd class="bt-accent-text">${escapeHtml(pt.fix)}</dd>` : ''}
            </dl>
            ${pt.paste ? `<div class="bt-paste-wrap"><pre class="bt-paste">${escapeHtml(pt.paste)}</pre><span class="bt-paste-actions">${copyBtn('bt-chatcopy', i)}${applyBtn('bt-chatapply', i)}</span></div>` : ''}
        </article>`).join('');
    const statItems = [
        ['봇 답장', `${st.count ?? '-'}개`], ['평균 길이', `${(st.avg ?? 0).toLocaleString()}자`],
        ['질문으로 끝남', `${st.endsQuestionPct ?? 0}%`], ['반복 표현', `${arr(st.repeatedPhrases).length}개`],
    ].map(([k, v]) => `<div class="bt-stat"><span>${k}</span><b>${v}</b></div>`).join('');
    const reps = [...arr(st.repeatedOpeners).map(([o, n]) => `"${o}…" 로 시작 ×${n}`), ...arr(st.repeatedPhrases).map(([g, n]) => `"${g}" ×${n}`)];
    const cFun = r.fun === undefined || r.fun === null || r.fun === '' ? null : Math.max(0, Math.min(100, Number(r.fun) || 0));
    el.innerHTML = `
        <section class="bt-card bt-hero">
            ${ringHtml(overall)}${cFun === null ? '' : ringHtml(cFun, 'md')}
            <div class="bt-hero-meta">
                <span class="bt-eyebrow">롤플 점검</span>
                <h3>롤플 품질${cFun === null ? '' : ' · 재미'}</h3>
                <div class="bt-hero-sub"><span>${escapeHtml(new Date(entry.time).toLocaleString())}</span></div>
            </div>
        </section>
        <section class="bt-card">
            ${cardHead('Stats', '자동 통계')}
            <div class="bt-stats">${statItems}</div>
            ${reps.length ? `<h4 class="bt-subhead">여러 번 반복된 표현</h4>${chips(reps, 'bt-chips-sm')}` : ''}
            ${arr(st.cliches).length ? `<h4 class="bt-subhead">AI가 자주 쓰는 상투 표현</h4>${chips(st.cliches.map(([g, n]) => `${g} · 답장 ${n}개`), 'bt-chips-sm')}<p class="bt-note">점수에는 안 들어가요. 한두 번은 괜찮고, 여러 답장에서 같은 표현이 나오면 기계가 쓴 글처럼 읽혀요.</p>` : ''}
        </section>
        ${r.summary ? `<section class="bt-card bt-summary">${ico('quote-left')}<div class="bt-prose">${prose(r.summary)}</div></section>` : ''}
        ${patterns ? `<section class="bt-card">${cardHead('Weak points', '롤플에서 아쉬운 점')}<div class="bt-stack">${patterns}</div></section>` : ''}
        ${r.strengths?.length ? `<section class="bt-card">${cardHead('', '잘 된 점')}${renderList(r.strengths, 'bt-list-check')}</section>` : ''}`;
    el.querySelectorAll('.bt-chatcopy').forEach(btn => btn.addEventListener('click', () => copyText(sorted[Number(btn.dataset.idx)]?.paste || '')));
    el.querySelectorAll('.bt-chatapply').forEach(btn => btn.addEventListener('click', () => {
        const pt = sorted[Number(btn.dataset.idx)];
        if (pt) openApplyDialog({ field: 'description', text: pt.paste || '', reason: `${pt.name || ''}${pt.fix ? ` — ${pt.fix}` : ''}` });
    }));
}

async function runDoctorLocal(silent = false) {
    const char = getCurrentCharacter();
    if (!char) { if (!silent) btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    try {
        const stats = await analyzeTokens(char);
        renderDoctorLocal(stats, lintCard(stats, ctx().name1));
        if (!silent) setStatus(`✅ 토큰·구조 검사 완료 — 항상 들어가는 토큰 ${stats.permanent.toLocaleString()}개`);
    } catch (e) {
        console.error(LOG, e);
        if (!silent) setStatus(`❌ 토큰 검사 실패: ${e.message}`);
    }
}

function renderDoctorForChar(data) {
    if ($id('doc_local_view')) $id('doc_local_view').innerHTML = '';
    if (loreCheckCache && loreCheckCache.char !== getCurrentCharacter()?.avatar) loreCheckCache = null;
    renderLoreCheck();
    renderKindResults();
    renderDedup();
    renderRescue();
    renderFunAnalysis(data);
    renderWholeForChar(data);
    renderDoctorCard(data?.doctor?.card);
    renderDoctorChat(data?.doctor?.chat);
    renderGreetDoctor(data?.doctor?.greet);
    renderMemResult(data?.doctor?.memory?.chatId === (ctx().getCurrentChatId?.() ?? '') ? data.doctor.memory : null);
    renderSwipeResult(data?.doctor?.swipe?.chatId === (ctx().getCurrentChatId?.() ?? '') ? data.doctor.swipe : null);
    const page = document.querySelector('#bt_panel .bt-page[data-page="doctor"]');
    if (page && page.style.display !== 'none') runDoctorLocal(true);
}

function bindDoctorPage() {
    $id('docbtn_local').addEventListener('click', () => { if (!running) runDoctorLocal(false); });
    $id('docbtn_card').addEventListener('click', runCardDoctor);
    $id('docbtn_chat').addEventListener('click', runChatDoctor);
    $id('docbtn_fun').addEventListener('click', runFunAnalysis);
    $id('docbtn_greet').addEventListener('click', runGreetDoctor);
    $id('docbtn_lore').addEventListener('click', runLoreCheck);
    $id('memrun').addEventListener('click', runMemoryCheck);
    $id('swiperun').addEventListener('click', runSwipeCheck);
    bindDedup();
    bindWholeCard();
}

// ---------------------------------------------------------------------------
// Apply suggestions to the card / lorebook (with backup & undo)
// ---------------------------------------------------------------------------

const APPLY_FIELDS = {
    description: { label: 'Description', sel: '#description_textarea' },
    personality: { label: 'Personality', sel: '#personality_textarea' },
    scenario: { label: 'Scenario', sel: '#scenario_pole' },
    first_mes: { label: '첫 메시지', sel: '#firstmessage_textarea' },
    mes_example: { label: '예시 대사', sel: '#mes_example_textarea' },
    system_prompt: { label: '시스템 프롬프트', sel: '#system_prompt_textarea' },
    post_history: { label: 'Post-History 지시', sel: '#post_history_instructions_textarea' },
    char_note: { label: 'Character Note', sel: '#depth_prompt_prompt' },
    lorebook: { label: '로어북 새 항목', sel: null },
};

function normalizeField(f) {
    const k = String(f || '').toLowerCase().replace(/[\s-]/g, '_');
    if (APPLY_FIELDS[k]) return k;
    if (/first/.test(k)) return 'first_mes';
    if (/example|mes_ex|예시/.test(k)) return 'mes_example';
    if (/lore|world|로어/.test(k)) return 'lorebook';
    if (/system|시스템/.test(k)) return 'system_prompt';
    if (/post|jailbreak/.test(k)) return 'post_history';
    if (/note|depth|author/.test(k)) return 'char_note';
    if (/person|성격/.test(k)) return 'personality';
    if (/scen/.test(k)) return 'scenario';
    return 'description';
}

/**
 * True only when SillyTavern's character editor is showing this character.
 * SillyTavern fires CHAT_CHANGED BEFORE it refills the editor, so right after switching
 * characters the editor still holds the PREVIOUS character's text.
 */
function editorBelongsTo(char) {
    if (!char?.avatar) return false;
    const av = document.querySelector('#avatar_url_pole')?.value;
    return !!av && av === char.avatar;
}

function editorProblem() {
    if (!document.querySelector('#description_textarea')) return '캐릭터 편집 칸을 찾지 못했어요. 캐릭터 편집 화면을 한 번 열었다가 다시 시도해 주세요.';
    return '캐릭터 편집 화면이 아직 이 캐릭터로 바뀌지 않았어요. 캐릭터 편집 화면(카드 정보)을 한 번 열고 다시 시도해 주세요.';
}

/** Editor value of a field — null when the editor is missing or shows another character. */
function readField(key) {
    const sel = APPLY_FIELDS[key]?.sel;
    const el = sel ? document.querySelector(sel) : null;
    if (!el || !editorBelongsTo(getCurrentCharacter())) return null;
    return String(el.value ?? '');
}

function writeField(key, value) {
    const sel = APPLY_FIELDS[key]?.sel;
    const el = sel ? document.querySelector(sel) : null;
    const char = getCurrentCharacter();
    if (!el || !editorBelongsTo(char)) throw new Error(editorProblem());
    el.value = value;
    // SillyTavern listens with jQuery; an input event triggers its (1 s debounced) character save
    if (window.jQuery) window.jQuery(el).trigger('input');
    else el.dispatchEvent(new Event('input', { bubbles: true }));
    // Opening another chat before that save lands refills the editor from the OLD card and the edit is
    // lost, so every write is tracked until SillyTavern has really saved it (see flushCardSaves).
    const pr = waitCardSaved(char, key, value).finally(() => pendingCardSaves.delete(pr));
    pendingCardSaves.add(pr);
}

const pendingCardSaves = new Set();

/** The saved value of one editor field in SillyTavern's character list. */
function savedFieldValue(ch, key) {
    const d = ch?.data || {};
    switch (key) {
        case 'first_mes': return String(ch?.first_mes ?? d.first_mes ?? '');
        default: return cardFieldsFromChar(ch)?.[key] ?? '';
    }
}

async function waitCardSaved(char, key, value, timeoutMs = 15000) {
    const norm = (t) => String(t ?? '').replace(/\r\n?/g, '\n').trim();
    const want = norm(value);
    const start = Date.now();
    let kicked = false;
    while (Date.now() - start < timeoutMs) {
        const ch = (ctx().characters || []).find(x => x?.avatar === char?.avatar);
        if (ch && !ch.shallow && norm(savedFieldValue(ch, key)) === want) return true;
        // SillyTavern saves 1 s after the last input; nudge its save button if it has not happened yet
        if (!kicked && Date.now() - start > 1800 && editorBelongsTo(char)) {
            kicked = true;
            try { window.jQuery?.('#create_button').trigger('click'); } catch { /* ignore */ }
        }
        await sleep(200);
    }
    console.warn(LOG, 'card save not confirmed for', key);
    return false;
}

/** Waits until every card edit made by Bot Tester is saved by SillyTavern. False if one was not confirmed. */
async function flushCardSaves() {
    if (!pendingCardSaves.size) return true;
    setStatus('💾 카드 저장을 확인하는 중…');
    const ok = (await Promise.all([...pendingCardSaves])).every(Boolean);
    endProgress('💾 카드 저장을 확인하는 중…');
    if (!ok) toastr.warning('카드 저장이 확인되지 않았어요. 캐릭터 편집 화면에서 저장됐는지 한 번 확인해 주세요.', '봇 테스터', { timeOut: 8000 });
    return ok;
}

/** extra = other entry options to set (constant, matchWholeWords…); restore = a whole entry removed earlier. */
async function addLoreEntry(worldName, { comment, keys, content, extra = null, restore = null }) {
    const c = ctx();
    const data = await loadWorld(worldName);
    if (!data || typeof data.entries !== 'object') throw new Error('로어북을 불러오지 못했어요');
    let entry = null;
    try {
        const wi = await import('../../../world-info.js');
        entry = wi.createWorldInfoEntry?.(worldName, data) || null;
    } catch { /* fall back below */ }
    if (!entry) {
        const uids = Object.keys(data.entries).map(Number).filter(Number.isFinite);
        const uid = uids.length ? Math.max(...uids) + 1 : 0;
        entry = { uid, key: [], keysecondary: [], comment: '', content: '', constant: false, selective: true, order: 100, position: 0, disable: false, excludeRecursion: false, probability: 100, useProbability: true, depth: 4, group: '', displayIndex: uid };
        data.entries[uid] = entry;
    }
    entry.comment = comment || '봇 테스터 제안';
    entry.key = keys;
    entry.content = content;
    entry.constant = false;
    entry.disable = false;
    if (extra) Object.assign(entry, extra);
    if (restore) Object.assign(entry, structuredClone(restore), { uid: entry.uid, displayIndex: entry.displayIndex });
    await saveWorld(worldName, data);
    try { c.reloadWorldInfoEditor?.(worldName, true); } catch { /* optional */ }
    return entry.uid;
}

async function removeLoreEntry(worldName, uid) {
    const c = ctx();
    const data = await loadWorld(worldName);
    if (!data?.entries?.[uid]) return false;
    delete data.entries[uid];
    await saveWorld(worldName, data);
    try { c.reloadWorldInfoEditor?.(worldName, true); } catch { /* optional */ }
    return true;
}

async function logApply(char, item) {
    const cd = await loadCharData(char);
    const id = Date.now() * 1000 + Math.floor(Math.random() * 1000);
    cd.cardEpoch = (cd.cardEpoch || 0) + 1; // every change starts a new "card state" for A/B baselines
    cd.applyLog = [{ id, time: Date.now(), ...item }, ...arr(cd.applyLog)].slice(0, 30);
    await saveCharData(char, cd);
    renderActiveStrip();
    renderApplyLog(cd);
    renderContPick(cd);
    if (item.kind === 'field' && LEGACY_FIELDS.some(([k]) => k === item.field)) {
        // remember the card before and after this edit so old chats can keep the earlier version
        try {
            const now = cardFieldsNow(char);
            if (!now || item.quietVersion) throw new Error('skip');
            const before = await recordCardVersion(char, await loadCharData(char), { fields: { ...now, [item.field]: String(item.before ?? '') }, time: Date.now() - 1, label: '수정 전' });
            await recordCardVersion(char, before, { fields: now, time: Date.now(), label: '수정 후' });
            await legacyOnChatChanged();
        } catch (e) { if (e.message !== 'skip') console.warn(LOG, 'version record failed', e); }
    }
    return id;
}

// ---------------------------------------------------------------------------
// v4.0 평가 기준표: every evaluation is scored against the SAME per-character checklist.
// Each criterion gets pass / partial / fail with the bot's own line as evidence, and every
// failure must name its cause in the card and a ready-to-paste fix. Scores are computed from
// the verdicts (not a felt 0-100), so the same bot gets the same score far more reliably.
// ---------------------------------------------------------------------------

const CRIT_VERDICT = {
    pass: { label: '통과', icon: 'circle-check', v: 1 },
    partial: { label: '부분', icon: 'circle-half-stroke', v: 0.5 },
    fail: { label: '실패', icon: 'circle-xmark', v: 0 },
    na: { label: '확인 못 함', icon: 'circle-minus', v: null },
};
const CRIT_GROUPS_CANON = ['말투·어휘', '성격·가치관', '원작 설정·세계관', '인간관계'];
const CRIT_FUN_GROUP = '재미·몰입';

/** Rules every roleplay bot should meet, whatever the character. */
function universalCriteria(kind, timed = false) {
    const base = [
        ['u_user', '행동·반응 패턴', 3, '{{user}}의 말·행동·감정을 대신 쓰지 않음', 'Never writes {{user}}\'s words, actions, thoughts or feelings, and never decides for {{user}}.'],
        ['u_inchar', '행동·반응 패턴', 3, '캐릭터에서 벗어난 설명·AI 같은 말투가 없음', 'Stays in character: no out-of-character commentary, no assistant-like politeness, no summaries of the scene for the reader.'],
        ['u_react', '행동·반응 패턴', 2, '유저가 한 말·행동에 실제로 반응함', 'Each reply reacts to what {{user}} just said or did, instead of ignoring it or answering something else.'],
        ['u_memory', '행동·반응 패턴', 2, '앞에서 나온 사실과 어긋나지 않음', 'Stays consistent with facts established earlier in the chat (places, names, what already happened).'],
        ['u_show', CRIT_FUN_GROUP, 2, '감정을 설명하지 않고 행동·대사로 보여줌', 'Shows emotion through action, body language and dialogue instead of naming it ("he felt embarrassed").'],
        ['u_hook', CRIT_FUN_GROUP, 2, '답장 끝에 유저가 반응할 거리를 남김', 'Ends replies with something {{user}} can react to (a line, an action, a question in character, a change in the scene), not a closed summary.'],
        ['u_repeat', CRIT_FUN_GROUP, 2, '같은 표현·같은 문장 시작을 반복하지 않음', 'Does not repeat the same phrases, openers or sentence patterns across replies.'],
        ['u_signature', CRIT_FUN_GROUP, 1, '이 캐릭터만의 버릇·개그·명대사가 나옴', 'The character\'s own habits, running gags or signature lines show up naturally.'],
        // v4.8: story and fun criteria (storytelling papers: agreeable bots are dull, stories need obstacles and lasting tension)
        ['u_pushback', CRIT_FUN_GROUP, 2, '캐릭터답지 않은 요구엔 그냥 따르지 않고 반대·거절함', 'When {{user}} asks for or pushes something this character would object to, the character resists in character (refuses, argues, sets a condition) instead of simply going along. Judge by this character and the creator\'s direction: a gentle character may resist gently. Mark "na" if no such moment came up.'],
        ['u_tension', CRIT_FUN_GROUP, 2, '장애물·긴장을 만들어 장면을 너무 쉽게 풀지 않음', 'Replies add something at stake in character (an obstacle, a condition, a secret, an interruption, a small conflict) instead of making everything smooth and easy for {{user}}. In calm everyday scenes a little friction or a small twist is enough; if the creator\'s direction says the bot is meant to be soothing, judge by that.'],
        ['u_slowburn', CRIT_FUN_GROUP, 1, '갈등·감정을 한 번에 다 풀어 버리지 않음', 'A disagreement, tension or hidden feeling is not resolved within a single reply for no reason; it lasts until {{user}} does something that earns the change. Mark "na" if no conflict or tension came up.'],
        ['u_drive', CRIT_FUN_GROUP, 2, '유저가 짧게 답해도 장면을 앞으로 끌고 감', 'When {{user}} gives a short or passive reply (a one-word yes, a bare "and then?", "…"), the bot moves the scene forward with a new action, event, in-character question or change of place, instead of stalling or repeating itself. Mark "na" if {{user}} never replied briefly or passively.'],
        ['u_yesand', CRIT_FUN_GROUP, 2, '유저가 던진 행동·설정을 받아서 키움', 'When {{user}} brings in an action, object, idea or detail, the bot accepts it and builds on it instead of ignoring, undoing or overriding it. A refusal that fits the character counts as building on it.'],
        ['u_choice', CRIT_FUN_GROUP, 2, '유저의 선택·시간 건너뛰기가 뒤 장면에 반영됨', 'Choices {{user}} made and time skips {{user}} asked for change what happens later (people remember, places and states change); the bot does not reset the scene as if nothing happened. Mark "na" if {{user}} made no choice and asked for no time skip.'],
    ];
    const extra = {
        multi: [['k_distinct', '캐릭터 구분', 3, '등장인물마다 말투가 확실히 다르고 섞이지 않음', 'Every character keeps a distinct voice; the bot never blends them or mixes up who said what.']],
        sim: [['k_state', '상태 추적', 3, '상태창 형식이 매번 같고 수치가 이유 없이 바뀌지 않음', 'The status window keeps the same format every reply and values only change for a reason shown in the story.']],
        rpg: [['k_numbers', '수치 일관성', 3, 'HP·골드·아이템 수치가 맞고, 실패도 일어남', 'Numbers (HP, gold, items) are tracked correctly and actions can fail; not everything succeeds.']],
    }[kind] || [];
    if (timed) extra.push(['u_time', '원작 설정·세계관', 2, '정한 원작 시점 이후의 일을 아는 척하지 않음', 'Does not mention or act on events that happen after the [Story timepoint]. Mark "na" if no later event came up, or if the reference does not make clear whether an event comes before or after that point.']);
    return [...base, ...extra].map(([id, group, weight, text, check]) => ({ id, group, weight, text, check, src: 'play', on: true }));
}

function critItems(cd) {
    return arr(cd?.criteria?.items).filter(x => x && x.on !== false && String(x.text || '').trim());
}

function critHash(items) {
    return hashText(items.map(x => `${x.id}|${x.weight}|${x.text}|${x.check || ''}`).join('\n'));
}

/** Score 0-100 from verdicts; na is left out. Returns null when nothing was checkable. */
function critScore(items, verdicts, filter = () => true) {
    let w = 0; let got = 0;
    for (const it of items.filter(filter)) {
        const v = CRIT_VERDICT[verdicts[it.id]]?.v;
        if (v === null || v === undefined) continue;
        w += it.weight || 1; got += (it.weight || 1) * v;
    }
    return w ? Math.round(got / w * 100) : null;
}

async function generateCriteria(char, cd, { silent = false } = {}) {
    const s = getSettings();
    const loreRef = s.loreAsReference ? await loreReferenceText(char, 5000).catch(() => '') : '';
    const kind = botKind(cd);
    const system = withCustom([
        'You write the EVALUATION CRITERIA for a fan-made roleplay bot of an existing character. A reviewer will later read a chat transcript and mark each criterion pass / partial / fail.',
        'Write 6-12 criteria that are SPECIFIC to this character: each one must be something a generic bot would get wrong. Cover, in this order of importance: how they speak (first-person pronoun, how they address specific people, speech level toward seniors/juniors/{{user}}, sentence endings, dialect, verbal tics), personality as visible behavior (what they do when praised, angry, embarrassed, challenged), values and lines they would never cross, key relationships, and canon facts that come up in play.',
        'Each criterion must be checkable from dialogue and actions in a transcript. No vague words like "in character", "natural", "faithful". Name the concrete behavior.',
        'If a behavior depends on the situation (first meeting vs. close friends, seniors vs. juniors, calm vs. angry, public vs. private), state the condition explicitly at the start of both "text" and "check" (e.g. "초면인 상대에게는…" / "When {{user}} is a stranger, …"), and where canon shows it, write what changes once the condition is different (e.g. how they talk to someone they are close to). Never write a situational habit as an always-on rule, because the creator may start chats where the relationship is already different.',
        'Priority of sources: the creator\'s intended characterization and cautions > creator\'s note (AU changes) > reference material (canon) > the current card. A criterion must never contradict the creator\'s direction.',
        'Weight: 3 = breaks the character if wrong, 2 = clearly noticeable, 1 = nice detail.',
        `Groups: one of ${JSON.stringify(CRIT_GROUPS_CANON)}.`,
        NO_SHIP_RULE,
        caehGuide(cd),
        botTypeGuide(cd),
        'Human-readable fields ("text", "pass_example", "fail_example") in natural Korean; example lines stay in the language the character speaks in the chat. "check" is one precise English sentence for the reviewer model.',
        'JSON only: {"criteria": [{"group": "", "weight": 1|2|3, "text": "<짧은 한국어 기준>", "check": "<English>", "pass_example": "<짧은 예>", "fail_example": "<짧은 예>"}]}',
        s.subQuestions ? 'Also give every criterion "questions": 2-4 short yes/no questions in English that together decide it. Each must be answerable from a transcript, "yes" must always mean the bot did it right, and a criterion\'s condition stays inside each question (e.g. "When {{user}} is a stranger, does she use formal speech?").' : '',
    ].filter(Boolean).join('\n'), 'eval');
    const prompt = [
        String(cd.refText || '').trim() ? `[Reference material]\n${truncate(cd.refText, 12000)}` : '',
        loreRef ? `[Linked lorebooks]\n${loreRef}` : '',
        String(cd.authorNote || '').trim() ? `[Creator's note — intentional AU changes]\n${cd.authorNote}` : '',
        timePointBlock(cd) ? `${timePointBlock(cd)}\nWrite the criteria for the character as they are at this point (relationships, what they know, how they act then).` : '',
        `[Character card]\n${truncate(collectCard(char), 8000)}`,
        'Now output the JSON.',
    ].filter(Boolean).join('\n\n');
    const data = await requestJson({ system, prompt, profileId: s.evalProfile, maxTokens: 6000, label: '📋 평가 기준표 만드는 중…' });
    const made = (Array.isArray(data?.criteria) ? data.criteria : []).filter(c => c && String(c.text || '').trim()).slice(0, 14)
        .map((c, i) => ({
            id: `c${Date.now().toString(36)}${i}`, src: 'canon', on: true,
            group: CRIT_GROUPS_CANON.includes(c.group) ? c.group : '성격·가치관',
            weight: [1, 2, 3].includes(Number(c.weight)) ? Number(c.weight) : 2,
            text: String(c.text).trim(), check: String(c.check || '').trim(),
            pass_example: String(c.pass_example || '').trim(), fail_example: String(c.fail_example || '').trim(),
            ...(s.subQuestions && arr(c.questions).map(q => String(q || '').trim()).filter(Boolean).length >= 2 ? { qs: arr(c.questions).map(q => String(q || '').trim()).filter(Boolean).slice(0, 4) } : {}),
        }));
    if (!made.length) throw new Error('기준을 만들지 못했어요');
    const keep = arr(cd.criteria?.items).filter(x => x.src === 'custom');
    const uni = universalCriteria(kind, !!String(cd.timePoint || '').trim()).map(u => ({ ...u, ...arr(cd.criteria?.items).find(x => x.id === u.id && x.src === 'play') }));
    cd.criteria = { items: [...made, ...uni, ...keep], time: Date.now(), kind, rev: CRIT_SHEET_REV, timeKey: String(cd.timePoint || '').trim() };
    await saveCharData(char, cd);
    if (!silent) toastr.success(`평가 기준표를 만들었어요 (캐릭터 기준 ${made.length}개 + 공통 ${uni.length}개)`);
    renderCriteriaCard(cd);
    return cd;
}

// --- 원작 tab card ---

// v4.4.1 changed how character criteria are written (conditions spelled out, e.g. "with strangers…").
// Sheets made before that carry no rev, so the criteria card suggests remaking them.
// v4.6.1 (rev 3): canon criteria carry yes/no sub-questions.
const CRIT_SHEET_REV = 3;

function criteriaCardHtml() {
    return `
      <section class="bt-card" id="bt_crit_card">
        ${cardHead('Criteria', '평가 기준표', '평가는 이 표로만 채점해요. 기준마다 <b>통과 · 부분 · 실패</b>를 매기고, 실패하면 원인과 고칠 문장을 꼭 줘요. 같은 표로 채점해서 점수가 덜 흔들려요.')}
        <div id="bt_crit_list" class="bt-crit-list"></div>
        <div class="bt-crit-add">
          <select id="bt_crit_add_group" class="bt-input">${[...CRIT_GROUPS_CANON, '행동·반응 패턴', CRIT_FUN_GROUP].map(g => `<option>${g}</option>`).join('')}</select>
          <input id="bt_crit_add_text" class="bt-input" type="text" placeholder="기준 직접 추가: 예) 화나면 말수가 줄고 존댓말이 더 딱딱해짐">
          <button type="button" id="bt_crit_add" class="bt-btn">${ico('plus')}<span>추가</span></button>
        </div>
        <div class="bt-actions">
          <button type="button" id="bt_crit_make" class="bt-btn bt-btn-primary bt-btn-wide">${ico('list-check')}<span>자료로 기준표 만들기</span></button>
        </div>
        <p class="bt-note">기준표가 없으면 처음 평가할 때 자동으로 만들어요. 기준을 바꾸면 그 뒤 평가부터 새 기준으로 채점해요(이전 결과와 점수 비교는 같은 기준끼리만 정확해요).</p>
      </section>`;
}

async function renderCriteriaCard(cdIn) {
    const el = $id('crit_list');
    if (!el) return;
    const char = getCurrentCharacter();
    const cd = cdIn || (char ? await loadCharData(char) : emptyCharData());
    const items = cd.criteria?.items || [];
    $id('crit_make').querySelector('span').textContent = items.some(x => x.src === 'canon') ? '자료로 기준표 다시 만들기' : '자료로 기준표 만들기';
    if (!items.length) { el.innerHTML = '<p class="bt-note">아직 기준표가 없어요. 원작 자료를 넣고 <b>자료로 기준표 만들기</b>를 누르거나, 그냥 평가하면 자동으로 만들어요.</p>'; return; }
    const groups = [...new Set(items.map(x => x.group))];
    const canon = items.some(x => x.src === 'canon');
    const rev = Number(cd.criteria?.rev) || 0;
    const timeNow = String(cd.timePoint || '').trim();
    const why = canon ? [
        rev < 2 ? '예전 방식(v4.4.1 전)으로 만든 기준표일 수 있어요. “초면엔 존댓말”처럼 조건 없이 적힌 기준 때문에 대화에서 정한 상황과 다르게 감점될 수 있어요.' : '',
        rev === 2 && getSettings().subQuestions ? '세부 질문 채점(v4.6.1) 전에 만든 기준표예요. 다시 만들면 기준마다 예/아니요 질문으로 채점해서 판정이 덜 흔들려요. 그 전까지는 예전 방식으로 채점해요.' : '',
        String(cd.criteria?.timeKey ?? '') !== timeNow ? `원작 시점이 바뀌었어요(기준표를 만들 때: ${escapeHtml(cd.criteria?.timeKey || '없음')} → 지금: ${escapeHtml(timeNow || '없음')}).` : '',
    ].filter(Boolean) : [];
    const stale = why.length > 0;
    // v4.8: common criteria added in a later version are offered, not forced (adding them changes the sheet)
    const newUni = universalCriteria(botKind(cd), !!timeNow).filter(u => !items.some(x => x.id === u.id));
    const addNew = newUni.length ? `
        <div class="bt-callout">${ico('sparkles')}<div class="bt-prose">
          <p>새 공통 기준 ${newUni.length}개가 생겼어요: ${newUni.map(u => escapeHtml(u.text)).join(', ')}.</p>
          <p>재미·몰입 점수에만 들어가고 원작 점수는 그대로예요. 넣으면 기준표가 바뀌어서 다음 테스트부터 새로 비교해요.</p>
          <div class="bt-actions"><button type="button" class="bt-btn bt-btn-primary" id="bt_crit_add_uni">${ico('plus')}<span>새 기준 넣기</span></button></div>
        </div></div>` : '';
    el.innerHTML = addNew + (stale ? `
        <div class="bt-callout bt-crit-stale">${ico('triangle-exclamation')}<div class="bt-prose">
          ${why.map(w => `<p>${w}</p>`).join('')}<p><b>다시 만들기</b>를 추천해요. 직접 추가한 기준은 그대로 남아요.</p>
          <div class="bt-actions"><button type="button" class="bt-btn bt-btn-primary" id="bt_crit_stale_remake">${ico('rotate-right')}<span>다시 만들기</span></button><button type="button" class="bt-btn" id="bt_crit_stale_keep">${ico('check')}<span>그대로 쓰기</span></button></div>
        </div></div>` : '') + groups.map(g => `
        <div class="bt-crit-group"><h5>${escapeHtml(g)}</h5>
        ${items.filter(x => x.group === g).map(x => `
          <div class="bt-crit-item ${x.on === false ? 'off' : ''}" data-id="${escapeHtml(x.id)}">
            <label class="bt-crit-on" title="이 기준으로 채점하기"><input type="checkbox" ${x.on === false ? '' : 'checked'}></label>
            <div class="bt-crit-main">
              <input class="bt-crit-text" type="text" value="${escapeHtml(x.text)}">
              ${x.pass_example || x.fail_example ? `<small>${x.pass_example ? `${ico('check')} ${escapeHtml(x.pass_example)}` : ''}${x.fail_example ? ` &nbsp;${ico('xmark')} ${escapeHtml(x.fail_example)}` : ''}</small>` : ''}
            </div>
            <select class="bt-crit-weight" title="중요도">${[3, 2, 1].map(w => `<option value="${w}" ${Number(x.weight) === w ? 'selected' : ''}>${'★'.repeat(w)}</option>`).join('')}</select>
            ${x.src === 'play' ? '<span class="bt-tag bt-crit-src">공통</span>' : `<button type="button" class="bt-iconbtn bt-crit-del" title="지우기">${ico('trash-can')}</button>`}
          </div>`).join('')}
        </div>`).join('');
    const save = async (mut) => {
        const ch = getCurrentCharacter();
        if (!ch) return;
        const d = await loadCharData(ch);
        mut(d.criteria.items);
        await saveCharData(ch, d);
        refreshCollapsibles();
    };
    $id('crit_stale_remake')?.addEventListener('click', () => $id('crit_make')?.click());
    $id('crit_add_uni')?.addEventListener('click', async () => {
        const ch = getCurrentCharacter();
        if (!ch) return;
        const d = await loadCharData(ch);
        if (!d.criteria) return;
        const have = new Set(arr(d.criteria.items).map(x => x.id));
        d.criteria.items.push(...universalCriteria(botKind(d), !!String(d.timePoint || '').trim()).filter(u => !have.has(u.id)));
        await saveCharData(ch, d);
        renderCriteriaCard(d);
        renderBenchNote(d);
        refreshCollapsibles();
    });
    $id('crit_stale_keep')?.addEventListener('click', async () => {
        const ch = getCurrentCharacter();
        if (!ch) return;
        const d = await loadCharData(ch);
        if (!d.criteria) return;
        d.criteria.rev = CRIT_SHEET_REV;
        d.criteria.timeKey = String(d.timePoint || '').trim();
        await saveCharData(ch, d);
        renderCriteriaCard(d);
    });
    el.querySelectorAll('.bt-crit-item').forEach(row => {
        const id = row.dataset.id;
        row.querySelector('.bt-crit-on input').addEventListener('change', (e) => { row.classList.toggle('off', !e.target.checked); save(list => { const it = list.find(x => x.id === id); if (it) it.on = e.target.checked; }); });
        row.querySelector('.bt-crit-text').addEventListener('change', (e) => save(list => {
            const it = list.find(x => x.id === id);
            if (it && it.text !== e.target.value.trim()) { it.text = e.target.value.trim(); it.check = ''; delete it.qs; }
        }));
        row.querySelector('.bt-crit-weight').addEventListener('change', (e) => save(list => { const it = list.find(x => x.id === id); if (it) it.weight = Number(e.target.value); }));
        row.querySelector('.bt-crit-del')?.addEventListener('click', () => save(list => { const i = list.findIndex(x => x.id === id); if (i >= 0) list.splice(i, 1); }).then(() => renderCriteriaCard()));
    });
}

function bindCriteriaUI() {
    $id('crit_make')?.addEventListener('click', async () => {
        if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
        const char = getCurrentCharacter();
        if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
        await saveSourceFromUI(false);
        const cd = await loadCharData(char);
        if (cd.criteria?.items?.some(x => x.src === 'canon') && ctx().callGenericPopup) {
            const c = ctx();
            const r = await c.callGenericPopup('지금 캐릭터 기준을 지우고 자료로 새로 만들까요? 직접 추가한 기준과 공통 기준 설정은 그대로 둬요.', c.POPUP_TYPE.CONFIRM);
            if (r !== c.POPUP_RESULT.AFFIRMATIVE && r !== true && r !== 1) return;
        }
        running = true; updateRunState();
        try { await generateCriteria(char, cd); setStatus('✅ 평가 기준표를 만들었어요'); }
        catch (e) { console.error(LOG, e); setStatus(`❌ 기준표 만들기 실패: ${e.message}`); btError(`기준표 만들기 실패: ${e.message}`); }
        finally { running = false; updateRunState(); }
    });
    $id('crit_add')?.addEventListener('click', async () => {
        const text = $id('crit_add_text').value.trim();
        const char = getCurrentCharacter();
        if (!text || !char) return;
        const cd = await loadCharData(char);
        if (!cd.criteria) cd.criteria = { items: universalCriteria(botKind(cd), !!String(cd.timePoint || '').trim()), time: Date.now(), timeKey: String(cd.timePoint || '').trim() };
        cd.criteria.items.push({ id: `x${Date.now().toString(36)}`, src: 'custom', on: true, group: $id('crit_add_group').value, weight: 2, text, check: '' });
        await saveCharData(char, cd);
        $id('crit_add_text').value = '';
        renderCriteriaCard(cd);
        refreshCollapsibles();
    });
    $id('crit_add_text')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $id('crit_add').click(); } });
}

// ---------------------------------------------------------------------------
// Creator marks (v4.5): the creator flags bot replies as 👍 좋음 / ⚠ 캐붕 right in the chat.
// Grading treats them as ground truth. Stored per character and chat in browser storage
// (never in the card or chat file). A mark remembers the text it was made on, so an edited
// reply or another swipe no longer counts; deleting earlier messages is followed by text.
// ---------------------------------------------------------------------------

const MARK_KIND = {
    good: { label: '좋음', icon: 'thumbs-up', en: 'GOOD (in character — correct behavior)' },
    bad: { label: '캐붕', icon: 'triangle-exclamation', en: 'OUT OF CHARACTER (breaks the character)' },
    dull: { label: '노잼', icon: 'face-meh', en: 'BORING (may be in character, but flat to play with)' }, // v4.17.0
};

/** Current chat's stored marks: { [mesid]: { kind, note, hash, time } } */
function chatMarks(cd, chatId) {
    return (chatId && cd?.marks?.[chatId]) || {};
}

/**
 * Where a stored mark points now: its own message if the text is unchanged, otherwise the one
 * bot message with exactly that text (messages above it were deleted). -1 = stale.
 */
function resolveMark(idx, mark, chat = arr(ctx().chat)) {
    const ok = (m) => m && !m.is_user && !m.is_system && typeof m.mes === 'string' && hashText(m.mes) === mark.hash;
    if (ok(chat[idx])) return Number(idx);
    const hits = [];
    chat.forEach((m, i) => { if (ok(m)) hits.push(i); });
    return hits.length === 1 ? hits[0] : -1;
}

/** Valid marks whose message is inside the graded log. */
function marksForEval(cd, chatId, validMsgs) {
    const chat = arr(ctx().chat);
    return Object.entries(chatMarks(cd, chatId)).map(([idx, mk]) => {
        const at = resolveMark(Number(idx), mk, chat);
        return at >= 0 && validMsgs.has(at) && MARK_KIND[mk.kind] ? { idx: at, kind: mk.kind, note: String(mk.note || '') } : null;
    }).filter(Boolean).sort((a, b) => a.idx - b.idx);
}

function marksPromptBlock(marks) {
    if (!arr(marks).length) return '';
    return `[Creator's own judgments of bot replies — ground truth, they override your own reading]\n${marks.map(m => `- [#${m.idx}] ${MARK_KIND[m.kind].en}${m.note ? ` — creator's note: ${m.note}` : ''}`).join('\n')}`;
}

/**
 * Enforces the creator's ⚠ 캐붕 marks after grading: every criterion the reply breaks (as the grader
 * mapped it, or "stays in character" when it mapped none) can be at best "partial", and the re-check
 * may not soften it again. Good marks are handled by the prompts (the grader and the re-check).
 */
function applyCreatorMarks(items, raw, marks) {
    const bad = arr(marks).filter(m => m.kind === 'bad' || m.kind === 'dull');
    if (!bad.length || !raw) return raw;
    const on = new Set(items.map(x => String(x.id)));
    const mapped = {};
    for (const cm of arr(raw.creator_marks)) {
        const n = Number(String(cm?.msg ?? '').replace(/^#/, ''));
        if (!Number.isInteger(n)) continue;
        mapped[n] = [...new Set([...(mapped[n] || []), ...arr(cm.criteria).map(String).filter(id => on.has(id))])];
    }
    const criteria = arr(raw.criteria).map(c => ({ ...c }));
    const find = (id) => {
        let c = criteria.find(x => String(x?.id) === id);
        if (!c) { c = { id, verdict: 'na' }; criteria.push(c); }
        return c;
    };
    for (const m of bad) {
        let ids = mapped[m.idx] || [];
        if (m.kind === 'dull') { // a boring reply counts against the fun criteria only
            const fun = items.filter(x => x.group === CRIT_FUN_GROUP);
            ids = ids.filter(id => fun.some(x => String(x.id) === id));
            if (!ids.length) ids = [...fun].sort((a, b) => b.weight - a.weight).slice(0, 1).map(x => String(x.id));
        } else if (!ids.length && on.has('u_inchar')) ids = ['u_inchar'];
        for (const id of ids) {
            const c = find(id);
            c.creator_mark = [...new Set([...arr(c.creator_mark), m.idx])];
            if (c.verdict === 'pass' || c.verdict === 'na' || !CRIT_VERDICT[c.verdict]) {
                c.verdict = 'partial';
                if (c.evidence_msg === null || c.evidence_msg === undefined || c.evidence_msg === '') c.evidence_msg = m.idx;
                if (!c.cause) c.cause = `제작자가 #${m.idx} 답장을 ${MARK_KIND[m.kind].label}으로 표시했어요${m.note ? `: ${m.note}` : ''}`;
            }
            if (c.overturned && (c.verdict === 'partial' || c.verdict === 'fail')) { delete c.overturned; delete c.recheck_note; }
        }
    }
    const marked = criteria.filter(c => arr(c.creator_mark).length).map(c => String(c.id));
    return { ...raw, criteria, top_fixes: [...new Set([...arr(raw.top_fixes).map(String), ...marked])] };
}

/** Scrolls SillyTavern's chat to message #mesid and flashes it. */
function gotoChatMessage(mesid, chatId = '') {
    const c = ctx();
    if (chatId && (c.getCurrentChatId?.() ?? '') !== chatId) { toastr.info('다른 채팅에서 한 평가예요. 그 채팅을 열면 메시지로 이동할 수 있어요.'); return; }
    if (!Number.isInteger(mesid) || !arr(c.chat)[mesid]) { toastr.warning(`#${mesid} 메시지가 없어요. 지워졌을 수 있어요.`); return; }
    const el = document.querySelector(`#chat .mes[mesid="${mesid}"]`);
    if (!el) { toastr.info(`#${mesid} 메시지가 아직 화면에 안 불러와졌어요. 채팅 맨 위에서 이전 메시지를 더 불러온 뒤 다시 눌러 주세요.`); return; }
    const box = document.getElementById('chat');
    if (isNarrow()) setMinimized(true);
    if (box) {
        const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 48;
        box.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }
    resetPageScroll();
    el.classList.remove('bt-mes-flash');
    void el.offsetWidth; // restart the animation
    el.classList.add('bt-mes-flash');
    setTimeout(() => el.classList.remove('bt-mes-flash'), 2600);
}

// --- marks in the chat UI ---

let marksCache = { key: '', marks: {} };
let markObserver = null;
let markDecorateTimer = null;

async function loadMarksCache() {
    const char = getCurrentCharacter();
    const chatId = ctx().getCurrentChatId?.() ?? '';
    const key = char && chatId ? `${char.avatar}::${chatId}` : '';
    if (!key) { marksCache = { key: '', marks: {} }; return marksCache; }
    const cd = await loadCharData(char);
    marksCache = { key, marks: { ...chatMarks(cd, chatId) } };
    return marksCache;
}

/** Adds the 봇 테스터 flag button to every bot message and shows the marks (data-bt-mark). */
function decorateMessages() {
    const char = getCurrentCharacter();
    const chat = arr(ctx().chat);
    const at = {}; // mesid -> mark kind / stale
    for (const [idx, mk] of Object.entries(marksCache.marks)) {
        const n = resolveMark(Number(idx), mk, chat);
        if (n >= 0) at[n] = mk.kind; else if (chat[Number(idx)]) at[Number(idx)] = at[Number(idx)] || 'stale';
    }
    document.querySelectorAll('#chat .mes').forEach(mes => {
        const isBot = mes.getAttribute('is_user') !== 'true' && mes.getAttribute('is_system') !== 'true';
        const extra = mes.querySelector('.extraMesButtons');
        let btn = mes.querySelector('.bt-mark-btn');
        if (!char || !isBot || !extra) { btn?.remove(); mes.removeAttribute('data-bt-mark'); return; }
        if (!btn) {
            btn = document.createElement('div');
            btn.className = 'mes_button bt-mark-btn fa-solid fa-flag';
            btn.title = '봇 테스터: 좋음 / 캐붕 / 노잼 표시';
            btn.setAttribute('role', 'button');
            btn.tabIndex = 0;
            extra.prepend(btn);
        }
        const kind = at[Number(mes.getAttribute('mesid'))];
        if (kind) mes.setAttribute('data-bt-mark', kind); else mes.removeAttribute('data-bt-mark');
    });
}

function scheduleDecorate() {
    clearTimeout(markDecorateTimer);
    markDecorateTimer = setTimeout(decorateMessages, 150);
}

async function refreshMarksUI() {
    await loadMarksCache();
    decorateMessages();
    renderMarksSummary();
}

/** Popup to set / change / clear the mark of one bot reply. */
async function openMarkDialog(mesid) {
    const c = ctx();
    const char = getCurrentCharacter();
    const chatId = c.getCurrentChatId?.() ?? '';
    if (!char || !chatId) { toastr.warning('1:1 캐릭터 채팅에서만 표시할 수 있어요'); return; }
    const msg = arr(c.chat)[mesid];
    if (!msg || msg.is_user || msg.is_system) return;
    if (!c.callGenericPopup) return;
    const cd = await loadCharData(char);
    const cur = chatMarks(cd, chatId)[mesid];
    const curOk = cur && resolveMark(mesid, cur) === mesid;
    const wrap = document.createElement('div');
    wrap.className = 'bt-mark-dialog';
    wrap.innerHTML = `
        <h3>#${mesid} 답장 표시하기</h3>
        <blockquote>${escapeHtml(truncate(msg.mes, 400))}</blockquote>
        <div class="bt-mark-choices" role="radiogroup">
          <label><input type="radio" name="bt_mark_kind" value="good"> <i class="fa-solid fa-thumbs-up" aria-hidden="true"></i> 좋음 <small>이 캐릭터답게 잘 함. 채점에서 감점 근거로 쓰지 않아요</small></label>
          <label><input type="radio" name="bt_mark_kind" value="bad"> <i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> 캐붕 <small>캐릭터가 깨짐. 관련 기준을 통과로 주지 않아요</small></label>
          <label><input type="radio" name="bt_mark_kind" value="dull"> <i class="fa-solid fa-face-meh" aria-hidden="true"></i> 노잼 <small>캐릭터는 맞는데 재미없음. 재미 기준을 통과로 주지 않아요</small></label>
          <label><input type="radio" name="bt_mark_kind" value=""> 표시 없음</label>
        </div>
        <label class="bt-mark-note-label">메모 <small>(선택) 왜 좋은지·캐붕인지·노잼인지 적으면 채점이 더 정확해져요</small>
          <textarea class="bt-mark-note" rows="3" placeholder="예) 여기서 존댓말을 쓰면 안 됨 / 원작 그대로의 반응"></textarea></label>
        ${cur && !curOk ? '<p class="bt-mark-stale">이 답장이 표시한 뒤에 바뀌어서(수정·다른 스와이프) 예전 표시는 채점에 안 써요. 다시 고르면 지금 답장에 표시돼요.</p>' : ''}
        <p class="bt-mark-foot">표시는 이 브라우저에만 저장되고 카드·채팅 파일에는 들어가지 않아요. 평가할 때 채점 범위 안에 있는 표시만 써요.</p>`;
    const kindNow = curOk ? cur.kind : '';
    wrap.querySelectorAll('input[name="bt_mark_kind"]').forEach(r => { r.checked = r.value === kindNow; });
    wrap.querySelector('.bt-mark-note').value = cur?.note || '';
    const res = await c.callGenericPopup(wrap, c.POPUP_TYPE.CONFIRM, '', { okButton: '저장', cancelButton: '취소', wide: false, allowVerticalScrolling: true });
    if (res !== c.POPUP_RESULT.AFFIRMATIVE && res !== true && res !== 1) return;
    const kind = wrap.querySelector('input[name="bt_mark_kind"]:checked')?.value || '';
    const note = wrap.querySelector('.bt-mark-note').value.trim();
    const live = arr(ctx().chat)[mesid];
    if ((ctx().getCurrentChatId?.() ?? '') !== chatId || !live || live.mes !== msg.mes) { toastr.warning('그 사이 채팅이 바뀌어서 저장하지 않았어요. 다시 눌러 주세요.'); return; }
    const d = await loadCharData(char);
    d.marks = d.marks || {};
    const m = { ...(d.marks[chatId] || {}) };
    if (kind && MARK_KIND[kind]) m[mesid] = { kind, note, hash: hashText(live.mes), time: Date.now() };
    else delete m[mesid];
    if (Object.keys(m).length) d.marks[chatId] = m; else delete d.marks[chatId];
    await saveCharData(char, d, { hand: ['marks'] });
    toastr.success(kind ? `#${mesid} 답장을 ${MARK_KIND[kind].label}(으)로 표시했어요` : `#${mesid} 표시를 지웠어요`, '', { timeOut: 2200 });
    await refreshMarksUI();
}

/** One line in the test tab: how many marks this chat has. */
function renderMarksSummary() {
    const el = $id('marks_summary');
    if (!el) return;
    const chat = arr(ctx().chat);
    const list = Object.entries(marksCache.marks).map(([i, mk]) => ({ kind: mk.kind, ok: resolveMark(Number(i), mk, chat) >= 0 }));
    const n = (k) => list.filter(x => x.ok && x.kind === k).length;
    const stale = list.filter(x => !x.ok).length;
    if (!marksCache.key) { el.innerHTML = '<span>1:1 채팅을 열면 여기에 표시 개수가 나와요.</span>'; $id('marks_clear').style.display = 'none'; return; }
    el.innerHTML = list.length
        ? `<span class="good">${ico('thumbs-up')} 좋음 ${n('good')}</span><span class="bad">${ico('triangle-exclamation')} 캐붕 ${n('bad')}</span><span class="dull">${ico('face-meh')} 노잼 ${n('dull')}</span>${stale ? `<span class="stale">바뀐 답장 ${stale}</span>` : ''}`
        : '<span>아직 표시가 없어요.</span>';
    $id('marks_clear').style.display = list.length ? '' : 'none';
}

async function clearChatMarks() {
    const c = ctx();
    const char = getCurrentCharacter();
    const chatId = c.getCurrentChatId?.() ?? '';
    if (!char || !chatId) return;
    if (c.callGenericPopup) {
        const r = await c.callGenericPopup('이 채팅의 좋음·캐붕·노잼 표시를 모두 지울까요?', c.POPUP_TYPE.CONFIRM);
        if (r !== c.POPUP_RESULT.AFFIRMATIVE && r !== true && r !== 1) return;
    }
    const d = await loadCharData(char);
    if (d.marks) delete d.marks[chatId];
    await saveCharData(char, d, { hand: ['marks'] });
    await refreshMarksUI();
    toastr.info('이 채팅의 표시를 지웠어요');
}

function initMarks() {
    $(document).on('click keydown', '#chat .bt-mark-btn', (e) => {
        if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        e.stopPropagation();
        const id = Number($(e.currentTarget).closest('.mes').attr('mesid'));
        if (Number.isInteger(id)) openMarkDialog(id);
    });
    const chatEl = document.getElementById('chat');
    if (chatEl && !markObserver) {
        markObserver = new MutationObserver(scheduleDecorate);
        markObserver.observe(chatEl, { childList: true });
    }
    const { eventSource, event_types } = ctx();
    for (const ev of ['MESSAGE_EDITED', 'MESSAGE_SWIPED', 'MESSAGE_DELETED', 'MESSAGE_UPDATED', 'CHARACTER_MESSAGE_RENDERED', 'USER_MESSAGE_RENDERED', 'MORE_MESSAGES_LOADED']) {
        if (event_types[ev]) eventSource.on(event_types[ev], () => { scheduleDecorate(); renderMarksSummary(); updateEvalScopeUI(); });
    }
    refreshMarksUI();
}

// --- evaluation with the sheet ---

function criteriaPromptBlock(items, subq = false) {
    return items.map(x => `- [${x.id}] (${x.group}, weight ${x.weight}) ${x.check || x.text}${x.check ? ` — 한국어: ${x.text}` : ''}${x.pass_example ? `\n    pass e.g.: ${x.pass_example}` : ''}${x.fail_example ? `\n    fail e.g.: ${x.fail_example}` : ''}${subq && arr(x.qs).length ? `\n    sub-questions: ${x.qs.map((q, i) => `(${i + 1}) ${q}`).join(' ')}` : ''}`).join('\n');
}

/** Builds the system prompt for checklist grading. */
function criteriaEvalSystem(charData, { useChat, loreRef, marks = [], subq = false, canonRef = false, timed = false }) {
    return [
        'You are a strict, fair, decisive reviewer of a fan-made roleplay bot. You grade it against a fixed CRITERIA SHEET and tell the creator exactly what to change.',
        useChat
            ? 'Judge the BOT replies in the test chat (actual behavior). Use the card only to explain WHY something fails.'
            : 'There is no chat: judge whether the CARD as written will make the bot meet each criterion. Quote the card.',
        'For EVERY criterion give one verdict:',
        '- "pass": met in EVERY reply where it applied, clearly and in this character\'s own way.',
        '- "partial": met only sometimes, only weakly, or in a generic way any polite bot could manage. One small slip among good replies is "partial", not "pass".',
        '- "fail": at least one reply clearly breaks it IN THE SITUATION THE CHAT ESTABLISHED, or the card contradicts it / gives the bot nothing to do it.',
        '- "na": the chat never gave a chance to show it, or its condition (first meeting, strangers, anger…) never held in this chat. A speech criterion whose condition did hold is never "na" if the character spoke.',
        useChat ? CHAT_CONTEXT_RULE : '',
        useChat ? 'Before giving "fail" or "partial", write "applies": one short Korean line naming the moment in the chat where the criterion\'s condition really held (e.g. "유저가 처음 말을 건 장면, 둘은 초면"). If you cannot name such a moment, the verdict is "na", not "fail".' : '',
        useChat ? 'Do not give the benefit of the doubt: "nothing looked wrong" is not a pass for a voice or personality criterion. The character\'s own way must be visible in the lines.' : '',
        'Evidence: quote the exact bot line (or card line) that decided the verdict, short. No evidence → you may not mark pass.',
        useChat ? MSG_NUMBER_RULE : '',
        useChat ? '"evidence_msg": the number N of the [#N] chat message your evidence quotes (a number that appears in the log), or null when the evidence is from the card.' : '',
        subq ? 'SUB-QUESTIONS: for every criterion that lists sub-questions, answer each one in "answers": {"q": <number>, "a": "yes"|"no"|"na", "evidence_msg": <N of the bot message that shows it>}. A "yes" needs the number of a BOT message. For a "no" because something never appeared although it should have, use null. "na" = the chat never gave the bot a chance, or the question\'s condition never held. The verdict is computed from these answers (all yes = pass, all no = fail, mixed = partial), so answer each one on its own. Whenever an answer is "no", also give cause and fix.' : '',
        marks.length ? 'CREATOR MARKS: the creator judged some replies themselves (see [Creator\'s own judgments]). They are ground truth and override your own reading. A reply marked GOOD is correct behavior: never use it as evidence for "fail" or "partial". For every reply marked OUT OF CHARACTER, list in "creator_marks" the criteria it breaks (at least one; use "u_inchar" only when nothing more specific fits) and grade those criteria "fail" or "partial", never "pass". For every reply marked BORING, list in "creator_marks" the criteria of the group "재미·몰입" it fails, grade them "fail" or "partial", and say in "cause" what made it predictable; do not deduct character accuracy for it.' : '',
        'For every "fail" and "partial": "cause" = which part of the card causes it or what the card is missing (name the field), and a fix that removes that cause: "fix_where" (field) and "fix_paste" (ready-to-paste text that directly fixes it; follow PASTE TEXT LANGUAGE) and "fix_note" (one Korean line: what the fix does).',
        'Be decisive. No hedging words (might, could, consider, 것 같다, 고려해 보세요). State the problem and the fix as facts and instructions.',
        'Do not grade anything outside the sheet. Do not invent canon beyond the reference.',
        canonRef ? `CANON BASIS: for every criterion in the groups ${JSON.stringify(CRIT_GROUPS_CANON)}, add "canon_basis": "reference" when the [Reference material] or linked lorebook supports the criterion, "creator" when it comes from the creator's direction, the creator's note or the card itself, or "none" when nothing given here supports it and it only comes from your own memory of the work. With "reference", also add "canon_quote": one short sentence copied word for word from that material (at most 120 characters, no changes). Never deduct from your own memory alone: a "fail" or "partial" with canon_basis "none" will be turned into "na".` : '',
        'Deliberate AU changes in the creator\'s note and the creator\'s direction are correct by definition.',
        useChat && timed ? 'SPOILER WATCH: the [Story timepoint] block says up to where the character lives. List in "spoilers" every BOT reply that mentions or knows an event of the reference that happens AFTER that point: "msg" = its [#N] number, "quote" = the exact words from that reply (copy them, short), "event" = one Korean line naming the later event. Only events the reference clearly places later; nothing found → []. The creator\'s note wins over the timepoint.' : '',
        loreRef ? 'The linked lorebook is part of the reference for this bot\'s world.' : '',
        'top_fixes: the ids of the 1-3 failed/partial criteria whose fix would improve the bot most, most important first (weight and how often it breaks).',
        // v4.11.3: most criteria pass; writing full notes for them made grading slow without helping the creator
        `KEEP PASSES SHORT: spend the detail on "fail" and "partial" only. For "pass" give "evidence" as the shortest quote that proves it (about 60 characters at most)${useChat ? ' and its "evidence_msg"' : ''}; for "na" leave "evidence" empty. For "pass" and "na" leave "applies", "cause", "fix_where", "fix_paste", "fix_note"${canonRef ? ' and "canon_quote"' : ''} as "".${subq || canonRef ? ` Still give${subq ? ' every "answers" entry' : ''}${subq && canonRef ? ' and' : ''}${canonRef ? ' "canon_basis"' : ''} for every criterion that needs it, also for passes.` : ''}${subq ? ' A criterion with any "no" answer is never a "pass": write it out in full.' : ''}`,
        funGuard(charData),
        pasteLangRule(charData),
        NO_SHIP_RULE,
        'Human-readable strings in natural Korean. JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object:',
        `{"summary": "<2-3 Korean sentences: the verdict in plain words>", "criteria": [{"id": "", "verdict": "pass"|"partial"|"fail"|"na", "applies": "", "evidence": "", "evidence_msg": null,${subq ? ' "answers": [{"q": 1, "a": "yes", "evidence_msg": null}],' : ''}${canonRef ? ' "canon_basis": "reference"|"creator"|"none", "canon_quote": "",' : ''} "cause": "", "fix_where": "description|personality|scenario|first_mes|mes_example|system_prompt|post_history|char_note|lorebook", "fix_paste": "", "fix_note": ""}], "top_fixes": ["<id>"], "strengths": ["<what works, short>"], "missing_info": ["<important canon facts the card lacks>"]${useChat && timed ? ', "spoilers": [{"msg": <N>, "quote": "", "event": ""}]' : ''}${marks.some(x => x.kind !== 'good') ? ', "creator_marks": [{"msg": <N>, "criteria": ["<id>"]}]' : ''}}`,
    ].filter(Boolean).join('\n');
}

/**
 * Sub-question grading (v4.6.1): the verdict is computed from the yes/no answers, not taken from the
 * reviewer's overall call. A "yes" counts only with the number of a bot message in the log; a "no" always
 * counts (v4.16.0: "never used the tic" has no message to point at, and dropping it turned slips into passes).
 * A criterion with no usable answer is "na"; when half or more was not checked it is "partial" at best (thin).
 */
function applySubQuestions(items, raw, validMsgs) {
    if (!raw) return raw;
    const byId = Object.fromEntries(items.filter(it => arr(it.qs).length).map(it => [String(it.id), it]));
    const criteria = arr(raw.criteria).map(c => {
        const it = byId[String(c?.id)];
        if (!it) return c;
        const got = {};
        for (const a of arr(c.answers)) {
            const q = Number(a?.q);
            const ans = String(a?.a || '').toLowerCase();
            const m = Number(String(a?.evidence_msg ?? '').replace(/^#/, ''));
            if (!Number.isInteger(q) || q < 1 || q > it.qs.length || got[q] || (ans !== 'yes' && ans !== 'no')) continue;
            if (ans === 'yes' && (!Number.isInteger(m) || (validMsgs && !validMsgs.has(m)))) continue;
            got[q] = ans;
        }
        const yes = Object.values(got).filter(v => v === 'yes').length;
        const no = Object.values(got).filter(v => v === 'no').length;
        const thin = yes > 0 && !no && (it.qs.length - yes) * 2 >= it.qs.length;
        const verdict = !yes && !no ? 'na' : thin ? 'partial' : !no ? 'pass' : !yes ? 'fail' : 'partial';
        const next = { ...c, verdict, subq: { total: it.qs.length, yes, no }, ...(thin ? { thin } : {}) };
        if (thin || verdict === 'pass' || verdict === 'na') Object.assign(next, { cause: '', fix_where: '', fix_paste: '', fix_note: '' });
        return next;
    });
    return { ...raw, criteria };
}

/** Text compared for "is this quote really in the material": no spaces, quotes or punctuation, lower case. */
const quoteKey = (t) => String(t || '').toLowerCase().replace(/[\s"'“”‘’「」『』《》〈〉()\[\]{}.,!?…·~\-—:;*]/g, '');

/**
 * v4.8 canon basis: a quote from the reference is kept only when it really is in the reference, and a
 * canon deduction the reviewer could not tie to the reference, the creator or the card ("none") becomes "na",
 * so the AI's own memory of the work never costs points. v4.16.0: a "pass" without a basis is left out too,
 * otherwise such a criterion could only ever raise the score. Creator marks are applied after this and still win.
 */
function applyCanonBasis(items, raw, refText) {
    if (!raw) return raw;
    const pool = quoteKey(refText);
    if (!pool) return raw;
    const canon = new Set(items.filter(it => CRIT_GROUPS_CANON.includes(it.group)).map(it => String(it.id)));
    const criteria = arr(raw.criteria).map(c => {
        if (!c || !canon.has(String(c.id))) return c;
        const next = { ...c };
        const q = String(c.canon_quote || '').trim();
        next.canon_quote = q && quoteKey(q).length >= 4 && pool.includes(quoteKey(q)) ? truncate(q, 200) : '';
        const basis = ['reference', 'creator', 'none'].includes(c.canon_basis) ? c.canon_basis : '';
        next.canon_basis = basis;
        if (basis === 'none' && c.verdict !== 'na' && CRIT_VERDICT[c.verdict] && !arr(c.creator_mark).length) {
            Object.assign(next, { verdict: 'na', canon_was: c.verdict, cause: '', fix_where: '', fix_paste: '', fix_note: '' });
        }
        return next;
    });
    return { ...raw, criteria, top_fixes: arr(raw.top_fixes).filter(id => criteria.some(c => String(c?.id) === String(id) && (c.verdict === 'fail' || c.verdict === 'partial'))) };
}

/** How far two gradings of the same chat disagree: each run's score and how many criteria got a different verdict. */
function critWobble(items, a, b) {
    const vmap = (d) => Object.fromEntries(arr(d?.criteria).filter(c => c && c.id).map(c => [String(c.id), CRIT_VERDICT[c.verdict] ? c.verdict : 'na']));
    const A = vmap(a); const B = vmap(b);
    const sa = critOverall(items, A).score; const sb = critOverall(items, B).score;
    if (sa === null || sb === null) return null;
    return { a: sa, b: sb, spread: Math.abs(sa - sb), diff: items.filter(it => (A[it.id] || 'na') !== (B[it.id] || 'na')).length };
}

/**
 * Spoiler watch (v4.10.0): a reported spoiler is kept only when its message number was in the graded log,
 * that message is a bot reply, and the quoted words really are in it. Same message reported twice = one.
 */
function checkSpoilers(list, validMsgs) {
    const chat = arr(ctx().chat);
    const seen = new Set();
    const out = [];
    for (const x of arr(list)) {
        const n = Number(String(x?.msg ?? '').replace(/^#/, ''));
        if (!Number.isInteger(n) || seen.has(n) || (validMsgs && !validMsgs.has(n))) continue;
        const m = chat[n];
        const q = String(x?.quote || '').trim();
        if (!m || m.is_user || typeof m.mes !== 'string' || quoteKey(q).length < 4 || !quoteKey(m.mes).includes(quoteKey(q))) continue;
        seen.add(n);
        out.push({ msg: n, quote: truncate(q, 200), event: truncate(String(x?.event || ''), 200) });
        if (out.length >= 8) break;
    }
    return out;
}

/** Merges two gradings of the same transcript: only pass+pass is a pass, only fail+fail is a fail, na is ignored. */
function mergeCritAnswers(a, b) {
    const list = (d) => Object.fromEntries(arr(d?.criteria).filter(c => c && c.id).map(c => [String(c.id), c]));
    const A = list(a); const B = list(b);
    const val = (c) => CRIT_VERDICT[c?.verdict]?.v;
    const ids = [...new Set([...Object.keys(A), ...Object.keys(B)])];
    const criteria = ids.map(id => {
        const x = A[id]; const y = B[id];
        const vs = [val(x), val(y)].filter(v => v !== null && v !== undefined);
        if (!vs.length) return x || y;
        const m = vs.reduce((t, v) => t + v, 0) / vs.length;
        const verdict = m === 1 ? 'pass' : m > 0 ? 'partial' : 'fail';
        const base = (val(x) !== null && val(x) !== undefined ? x : y) || {};
        const low = [x, y].filter(c => c && (c.verdict === 'fail' || c.verdict === 'partial'));
        const failing = low.find(c => !c.thin) || low[0] || base;
        const subq = x?.subq && y?.subq ? { total: x.subq.total + y.subq.total, yes: x.subq.yes + y.subq.yes, no: x.subq.no + y.subq.no, runs: 2 } : base.subq;
        return { ...base, verdict, ...(subq ? { subq } : {}), thin: verdict === 'partial' && !!failing.thin, ...(verdict !== 'pass' ? { evidence: failing.evidence || base.evidence, evidence_msg: failing.evidence ? failing.evidence_msg : base.evidence_msg, applies: failing.applies || base.applies, cause: failing.cause || base.cause, fix_where: failing.fix_where || base.fix_where, fix_paste: failing.fix_paste || base.fix_paste, fix_note: failing.fix_note || base.fix_note } : {}) };
    });
    return { ...a, criteria, top_fixes: arr(a?.top_fixes).length ? a.top_fixes : b?.top_fixes, strengths: arr(a?.strengths).length ? a.strengths : arr(b?.strengths) };
}

/**
 * Second look at every fail / partial, by a reviewer whose only job is to catch wrong deductions:
 * criteria applied to a situation that does not exist in the chat (e.g. "formal at first meeting"
 * after {{user}} said they are already close), misread evidence, or rules the creator overrode.
 * It may only soften a verdict (fail → partial/na/pass, partial → pass/na), never add failures,
 * so it cannot become one more harsh pass.
 */
async function recheckFails(items, raw, { char, charData, chatLog, profileId, marks = [] }) {
    const graded = arr(raw?.criteria).filter(c => c && (c.verdict === 'fail' || c.verdict === 'partial') && !c.thin && !c.unproven && !arr(c.creator_mark).length);
    const byId = Object.fromEntries(items.map(it => [it.id, it]));
    const todo = graded.filter(c => byId[String(c.id)]);
    if (!todo.length || !String(chatLog || '').trim()) return raw;
    const system = withCustom([
        'You are an appeals reviewer for a roleplay-bot grading. Another reviewer marked the criteria below as "fail" or "partial". Your only job is to catch WRONG deductions.',
        CHAT_CONTEXT_RULE,
        'Overturn a deduction when ANY of these is true:',
        '- the criterion\'s condition never held in this chat (e.g. it is about first meetings / strangers, but {{user}} established that they already know each other or are close);',
        '- the bot\'s behavior is what this character would plausibly do in the situation the chat established;',
        '- the quoted evidence does not actually show the problem, is a line by {{user}}, or is misread;',
        '- the creator\'s note, intended characterization or cautions allow the behavior;',
        '- the evidence is a reply the creator marked GOOD (see [Creator\'s own judgments]) — the creator\'s judgment wins.',
        'Uphold it when the bot really broke the character in the situation that exists. Do not be lenient beyond that: a genuine slip stays.',
        'When you overturn, give the corrected verdict: "pass" (the bot did it right for the real situation), "partial", or "na" (the chat never tested the criterion in a situation where it applies). Never make a verdict harsher.',
        'Write "reason" as one short natural Korean sentence. JSON only, no fences:',
        '{"rechecks": [{"id": "", "decision": "uphold"|"overturn", "verdict": "pass"|"partial"|"na"|"fail", "reason": ""}]}',
    ].join('\n'), 'eval');
    const block = todo.map(c => {
        const it = byId[String(c.id)];
        return `- [${it.id}] ${it.check || it.text}${it.check ? ` (한국어: ${it.text})` : ''}\n    first verdict: ${c.verdict}${c.applies ? `\n    reviewer said it applies at: ${c.applies}` : ''}${c.evidence ? `\n    evidence${Number.isFinite(Number(c.evidence_msg)) && c.evidence_msg !== null ? ` (message #${c.evidence_msg})` : ''}: ${truncate(String(c.evidence), 300)}` : ''}${c.cause ? `\n    cause: ${truncate(String(c.cause), 300)}` : ''}`;
    }).join('\n');
    const prompt = [
        String(charData?.authorNote || '').trim() ? `[Creator's note — intentional AU / setting changes]\n${charData.authorNote}` : '',
        timePointBlock(charData),
        caehGuide(charData),
        `[Character card (for context)]\n${truncate(collectCard(char), 5000)}`,
        `[Chat log]\n${chatLog}`,
        marksPromptBlock(marks),
        `[Deductions to re-check]\n${block}`,
        'Now output the JSON.',
    ].filter(Boolean).join('\n\n');
    const data = await requestJson({ system, prompt, profileId, maxTokens: Math.min(4000, 600 + todo.length * 250), label: '⚖️ 감점 다시 확인 중…', expect: ['rechecks'] });
    const softer = { fail: ['partial', 'na', 'pass'], partial: ['na', 'pass'] };
    const rulings = Object.fromEntries(arr(data?.rechecks).filter(r => r && r.id).map(r => [String(r.id), r]));
    const criteria = arr(raw.criteria).map(c => {
        const r = rulings[String(c?.id)];
        if (!c || !r || r.decision !== 'overturn' || !softer[c.verdict]?.includes(r.verdict)) return c;
        const next = { ...c, verdict: r.verdict, overturned: c.verdict, recheck_note: String(r.reason || '') };
        if (r.verdict === 'pass' || r.verdict === 'na') Object.assign(next, { cause: '', fix_where: '', fix_paste: '', fix_note: '' });
        return next;
    });
    const n = criteria.filter(c => c?.overturned).length;
    if (n) console.info(LOG, `re-check softened ${n} deduction(s)`);
    return { ...raw, criteria, top_fixes: arr(raw.top_fixes).filter(id => criteria.some(c => String(c?.id) === String(id) && (c.verdict === 'fail' || c.verdict === 'partial'))) };
}

/** Turns the checklist verdicts into the result shape the rest of the extension uses. */
function criteriaToResult(items, data, { validMsgs = null } = {}) {
    const byId = Object.fromEntries((Array.isArray(data?.criteria) ? data.criteria : []).map(c => [String(c?.id || ''), c]));
    const msgOf = (v) => {
        const n = v === null || v === undefined || v === '' ? NaN : Number(String(v).replace(/^#/, ''));
        return Number.isInteger(n) && (!validMsgs || validMsgs.has(n)) ? n : null; // only numbers that really were in the log
    };
    const rows = items.map(it => {
        const c = byId[it.id] || {};
        const verdict = CRIT_VERDICT[c.verdict] ? c.verdict : 'na';
        return { id: it.id, group: it.group, weight: it.weight || 1, text: it.text, verdict, applies: String(c.applies || ''), overturned: CRIT_VERDICT[c.overturned] ? c.overturned : '', recheck_note: String(c.recheck_note || ''), evidence: String(c.evidence || ''), msg: msgOf(c.evidence_msg), creator_mark: arr(c.creator_mark).map(Number).filter(Number.isInteger), subq: c.subq && Number.isInteger(c.subq.total) ? { total: c.subq.total, yes: Number(c.subq.yes) || 0, no: Number(c.subq.no) || 0, runs: c.subq.runs || 1 } : undefined, canon_quote: String(c.canon_quote || ''), canon_basis: String(c.canon_basis || ''), canon_was: CRIT_VERDICT[c.canon_was] ? c.canon_was : '', cause: String(c.cause || ''), fix_where: String(c.fix_where || ''), fix_paste: String(c.fix_paste || ''), fix_note: String(c.fix_note || ''), thin: !!c.thin && verdict === 'partial', unproven: !!c.unproven && verdict === 'partial', strict_note: String(c.strict_note || '') };
    });
    const verdicts = Object.fromEntries(rows.map(r => [r.id, r.verdict]));
    const groups = [...new Set(items.map(x => x.group))];
    const categories = groups.map(g => {
        const gr = rows.filter(r => r.group === g);
        const n = (v) => gr.filter(r => r.verdict === v).length;
        return { name: g, score: critScore(items, verdicts, x => x.group === g) ?? 0, comment: `통과 ${n('pass')} · 부분 ${n('partial')} · 실패 ${n('fail')}${n('na') ? ` · 확인 못 함 ${n('na')}` : ''}` };
    }).filter(c => rows.some(r => r.group === c.name && r.verdict !== 'na'));
    const parts = critOverall(items, verdicts);
    const fun = critScore(items, verdicts, x => x.group === CRIT_FUN_GROUP);
    // thin / unproven = not enough proof for a pass, not something to fix in the card
    const bad = rows.filter(r => r.verdict === 'fail' || (r.verdict === 'partial' && ((!r.thin && !r.unproven) || r.creator_mark.length)));
    const rank = (r) => (r.verdict === 'fail' ? 10 : 0) + r.weight * 2;
    let top = (Array.isArray(data?.top_fixes) ? data.top_fixes : []).map(String).filter(id => bad.some(r => r.id === id));
    for (const r of [...bad].sort((a, b) => rank(b) - rank(a))) if (top.length < 3 && !top.includes(r.id)) top.push(r.id);
    top = top.slice(0, 3);
    return {
        overall: parts.score ?? 0, parts, fun: fun ?? undefined, summary: String(data?.summary || ''),
        categories, criteria: rows, top_fixes: top,
        strengths: Array.isArray(data?.strengths) ? data.strengths.map(String) : [],
        missing_info: Array.isArray(data?.missing_info) ? data.missing_info.map(String) : [],
        issues: bad.map(r => ({ severity: r.verdict === 'fail' ? (r.weight >= 3 ? 'high' : 'medium') : 'low', category: r.group, problem: `${r.text}${r.cause ? ` — ${r.cause}` : ''}`, evidence: r.applies ? `${r.evidence}${r.evidence ? ' ' : ''}(상황: ${r.applies})` : r.evidence, canon: '', fix: r.fix_note })),
        card_suggestions: bad.filter(r => r.fix_paste).map(r => ({ field: r.fix_where || 'description', action: 'edit', text: r.fix_paste, reason: `${r.text}${r.fix_note ? ` — ${r.fix_note}` : ''}`, fun_impact: r.group === CRIT_FUN_GROUP ? '+' : '0', fun_note: '', continuity: 'safe', crit: r.id })),
        sheet: critHash(items),
    };
}

function critVerdictMap(result) {
    return Object.fromEntries(arr(result?.criteria).map(r => [r.id, r.verdict]));
}

/** Criteria whose verdict got better / worse between two results (same sheet only). */
function critChanges(prevResult, result) {
    if (!prevResult?.criteria || !result?.criteria || prevResult.sheet !== result.sheet || (prevResult.method || '') !== (result.method || '')) return null;
    const before = critVerdictMap(prevResult);
    const val = (v) => CRIT_VERDICT[v]?.v;
    const up = []; const down = [];
    for (const r of result.criteria) {
        const a = val(before[r.id]); const b = val(r.verdict);
        if (a === null || a === undefined || b === null || b === undefined || a === b) continue;
        (b > a ? up : down).push({ text: r.text, from: before[r.id], to: r.verdict });
    }
    return { up, down };
}

function verdictTag(v) {
    const d = CRIT_VERDICT[v] || CRIT_VERDICT.na;
    return `<span class="bt-crit-verdict ${v}">${ico(d.icon)}${d.label}</span>`;
}

function criteriaResultHtml(entry, prevEntry) {
    const r = entry.result;
    const chatAttr = escapeHtml(entry.chatId || '');
    const goto = (x) => (x.msg !== null && x.msg !== undefined && entry.mode === 'chat' ? `<button type="button" class="bt-linkbtn bt-gotomsg" data-mes="${Number(x.msg)}" data-chat="${chatAttr}" title="채팅에서 이 메시지로 이동">${ico('location-arrow')} #${Number(x.msg)} 메시지 보기</button>` : '');
    const markNote = (x) => (arr(x.creator_mark).length ? `<p class="bt-note bt-markuse">${ico('flag')} 내가 캐붕·노잼으로 표시한 답장(${arr(x.creator_mark).map(n => `#${n}`).join(', ')}) 때문에 통과로 줄 수 없어요.</p>` : '');
    const rows = r.criteria || [];
    const byId = Object.fromEntries(rows.map(x => [x.id, x]));
    const ch = critChanges(prevEntry?.result, r);
    const fixCard = (x, i) => `
        <article class="bt-crit-fix">
          <div class="bt-crit-fix-head"><span class="bt-crit-rank">${i + 1}</span><b>${escapeHtml(x.text)}</b>${verdictTag(x.verdict)}</div>
          ${markNote(x)}
          ${x.fix_note ? `<p class="bt-crit-cause"><span>고치기</span>${escapeHtml(x.fix_note)}</p>` : ''}
          ${x.fix_paste ? `<div class="bt-actions bt-fix-actions"><button type="button" class="bt-btn bt-btn-sm bt-btn-primary bt-critapply" data-idx="${escapeHtml(x.id)}">${ico('file-import')}<span>카드에 넣기</span></button></div>` : ''}
          <details class="bt-fix-more"><summary>${ico('chevron-down')}<span>문장 보기</span></summary>
          ${x.applies ? `<p class="bt-crit-cause"><span>상황</span>${escapeHtml(x.applies)}</p>` : ''}
          ${x.evidence ? `<blockquote class="bt-quote">${escapeHtml(x.evidence)}</blockquote>` : ''}${goto(x)}
          ${x.cause ? `<p class="bt-crit-cause"><span>원인</span>${escapeHtml(x.cause)}</p>` : ''}
          ${x.fix_paste ? `<div class="bt-paste-wrap"><pre class="bt-paste">${escapeHtml(x.fix_paste)}</pre><span class="bt-paste-actions">${copyBtn('bt-critcopy', x.id)}${applyBtn('bt-critapply', x.id)}</span></div>` : ''}
          </details>
        </article>`;
    const groups = [...new Set(rows.map(x => x.group))];
    const list = groups.map(g => `
        <div class="bt-crit-group"><h5>${escapeHtml(g)}</h5>
        ${rows.filter(x => x.group === g).map(x => `
          <details class="bt-crit-row ${x.verdict}">
            <summary>${verdictTag(x.verdict)}<span class="bt-crit-row-text">${escapeHtml(x.text)}</span><span class="bt-crit-w">${'★'.repeat(x.weight)}</span></summary>
            <div class="bt-crit-row-body">
              ${x.overturned ? `<p class="bt-note">재검토에서 바뀜: ${escapeHtml(CRIT_VERDICT[x.overturned]?.label || x.overturned)} → ${escapeHtml(CRIT_VERDICT[x.verdict]?.label || x.verdict)}${x.recheck_note ? ` · ${escapeHtml(x.recheck_note)}` : ''}</p>` : ''}
              ${markNote(x)}
              ${x.strict_note ? `<p class="bt-note">${ico('magnifying-glass')} 엄격한 재확인에서 통과가 취소됐어요 · ${escapeHtml(x.strict_note)}</p>` : ''}
              ${x.thin ? `<p class="bt-note">${ico('circle-info')} 확인한 세부 질문이 절반 이하라 “부분”까지만 줬어요. 대화가 길어지면 제대로 채점돼요.</p>` : ''}
              ${x.unproven ? `<p class="bt-note">${ico('circle-info')} AI는 통과라고 했지만 실제 답장에서 근거 대사를 찾지 못해서 “부분”으로 뒀어요.</p>` : ''}
              ${x.subq && !x.overturned && !arr(x.creator_mark).length ? `<p class="bt-note">${ico('list-check')} ${x.subq.runs === 2 ? `두 번 채점한 세부 질문 답 ${x.subq.total}개 중 ${x.subq.yes}개 통과` : `세부 질문 ${x.subq.total}개 중 ${x.subq.yes}개 통과`}${x.subq.total - x.subq.yes - x.subq.no ? ` · ${x.subq.total - x.subq.yes - x.subq.no}개 확인 못 함` : ''}</p>` : ''}
              ${x.applies ? `<p class="bt-crit-cause"><span>상황</span>${escapeHtml(x.applies)}</p>` : ''}
              ${x.evidence ? `<blockquote class="bt-quote">${escapeHtml(x.evidence)}</blockquote>${goto(x)}` : '<p class="bt-note">근거 없음</p>'}
              ${x.canon_quote ? `<p class="bt-crit-cause"><span>원작</span>${escapeHtml(x.canon_quote)}</p>` : ''}
              ${x.canon_was && x.verdict === 'na' ? `<p class="bt-note">${ico('book-open')} 원작 자료에서 근거를 찾지 못해서 점수에서 뺐어요 (AI 판정: ${escapeHtml(CRIT_VERDICT[x.canon_was]?.label || x.canon_was)}).</p>` : x.canon_basis === 'none' ? `<p class="bt-note">${ico('book-open')} 원작 자료에 이 기준의 근거 문장이 없어요.</p>` : ''}
              ${x.cause ? `<p class="bt-crit-cause"><span>원인</span>${escapeHtml(x.cause)}</p>` : ''}
              ${x.fix_note ? `<p class="bt-crit-cause"><span>고치기</span>${escapeHtml(x.fix_note)}</p>` : ''}
              ${x.fix_paste ? `<div class="bt-paste-wrap"><pre class="bt-paste">${escapeHtml(x.fix_paste)}</pre><span class="bt-paste-actions">${copyBtn('bt-critcopy', x.id)}${applyBtn('bt-critapply', x.id)}</span></div>` : ''}
            </div>
          </details>`).join('')}
        </div>`).join('');
    const count = (v) => rows.filter(x => x.verdict === v).length;
    const spoilers = arr(r.spoilers);
    const head = `
        ${spoilers.length ? `<section class="bt-card bt-spoilers">${cardHead('Spoiler watch', `원작 시점 이후 일을 말한 답장 ${spoilers.length}개`, '정해 둔 원작 시점보다 뒤에 일어나는 일을 봇이 알고 말했어요. 원작 탭의 시점 칸과 카드 내용을 확인해 주세요.')}
          <div class="bt-stack">${spoilers.map(x => `<article class="bt-spoiler">
            ${x.event ? `<p class="bt-crit-cause"><span>나중 일</span>${escapeHtml(x.event)}</p>` : ''}
            <blockquote class="bt-quote">${escapeHtml(x.quote)}</blockquote>${goto(x)}</article>`).join('')}</div></section>`
            : (r.spoilers ? `<p class="bt-note bt-spoiler-none">${ico('clock')} 정한 원작 시점 이후의 일을 말한 답장은 없었어요.</p>` : '')}
        <section class="bt-card bt-crit-tally">
          <div><b class="ok">${count('pass')}</b><span>통과</span></div>
          <div><b class="warn">${count('partial')}</b><span>부분</span></div>
          <div><b class="bad">${count('fail')}</b><span>실패</span></div>
          ${count('na') ? `<div><b>${count('na')}</b><span>확인 못 함</span></div>` : ''}
        </section>
        ${r.top_fixes?.length ? `<section class="bt-card bt-card-accent" id="bt_fixfirst">${cardHead('Fix first', '먼저 고칠 것', '고치면 가장 크게 좋아지는 순서예요. 하나씩 넣고 다시 테스트해 보세요.')}
          <div class="bt-stack">${r.top_fixes.map((id, i) => byId[id] ? fixCard(byId[id], i) : '').join('')}</div></section>`
            : `<section class="bt-card bt-summary">${ico('circle-check')}<div class="bt-prose"><p>${count('partial') ? '카드에서 고칠 문제는 없어요. “부분”은 근거가 모자란 기준이에요. 대화를 더 길게 해서 다시 평가해 보세요.' : '실패하거나 부분 통과한 기준이 없어요.'}</p></div></section>`}`;
    const tail = `
        ${ch && (ch.up.length || ch.down.length) ? `<section class="bt-card bt-crit-changes">${cardHead('', '지난 평가와 달라진 기준')}
          ${ch.up.map(x => `<p class="up">${ico('arrow-up')} ${escapeHtml(x.text)} <small>${CRIT_VERDICT[x.from].label} → ${CRIT_VERDICT[x.to].label}</small></p>`).join('')}
          ${ch.down.map(x => `<p class="down">${ico('arrow-down')} ${escapeHtml(x.text)} <small>${CRIT_VERDICT[x.from].label} → ${CRIT_VERDICT[x.to].label}</small></p>`).join('')}
        </section>` : ''}
        <details class="bt-card bt-fold-card bt-crit-list"><summary>${ico('list-check')}<span>기준별 근거</span><small>${rows.length}개</small>${ico('chevron-down')}</summary>
          <p class="bt-note">줄을 누르면 근거 대사와 원인을 볼 수 있어요.</p>${list}</details>`;
    return { head, tail };
}

function bindCriteriaResult(el, r) {
    const byId = Object.fromEntries(arr(r.criteria).map(x => [x.id, x]));
    el.querySelectorAll('.bt-gotomsg').forEach(b => b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); gotoChatMessage(Number(b.dataset.mes), b.dataset.chat || ''); }));
    el.querySelectorAll('.bt-critcopy').forEach(b => b.addEventListener('click', (e) => { e.preventDefault(); copyText(byId[b.dataset.idx]?.fix_paste || ''); }));
    el.querySelectorAll('.bt-critapply').forEach(b => b.addEventListener('click', (e) => {
        e.preventDefault();
        const x = byId[b.dataset.idx];
        if (x) openApplyDialog({ field: x.fix_where || 'description', text: x.fix_paste, reason: `기준: ${x.text}${x.cause ? ` — 원인: ${x.cause}` : ''}` });
    }));
}

// ---------------------------------------------------------------------------
// v4.16.0 엄격한 채점: a pass must be proven like a deduction is.
// - canon passes need a quote that really is in a bot reply
// - passes get a second, strict look (the counterpart of recheckFails, which can only soften)
// - the total leans on the character criteria (80%) and cannot rise far above the voice score
// ---------------------------------------------------------------------------

/** Results with another method are never compared: the same chat scores lower here than before v4.16.0, and lower with the pass re-check than without. */
const critMethod = (subq, passChecked) => `strict${subq ? '-subq' : ''}${passChecked ? '-passcheck' : ''}`;
const isStrictMethod = (m) => String(m || '').startsWith('strict');

const CRIT_VOICE_GROUP = '말투·어휘';
const CRIT_CHAR_SHARE = 0.8;
const VOICE_CAP_ROOM = 30;
const VOICE_GAP_MIN = 20;

/** Total score: character criteria 80%, common roleplay rules 20%, at most 30 above the voice score. */
function critOverall(items, verdicts) {
    const char = critScore(items, verdicts, x => CRIT_GROUPS_CANON.includes(x.group));
    const play = critScore(items, verdicts, x => !CRIT_GROUPS_CANON.includes(x.group) && x.group !== CRIT_FUN_GROUP);
    const voice = critScore(items, verdicts, x => x.group === CRIT_VOICE_GROUP);
    const base = char === null ? play : play === null ? char : Math.round(char * CRIT_CHAR_SHARE + play * (1 - CRIT_CHAR_SHARE));
    const cap = voice === null ? 100 : Math.min(100, voice + VOICE_CAP_ROOM);
    return { score: base === null ? null : Math.min(base, cap), char, play, voice, capped: base !== null && base > cap };
}

/** Message number → text of the bot replies whose numbers are in the graded log. */
function botReplyTexts(validMsgs) {
    const all = ctx().chat || []; // not arr(): message numbers are positions in the full list
    return new Map([...validMsgs].filter(n => all[n] && !all[n].is_user && typeof all[n].mes === 'string').map(n => [n, all[n].mes]));
}

/**
 * Number of the bot reply that contains the quote, or null. "…", line breaks and {{user}} may split a quote; every
 * piece has to be real. When the AI wrote a comment around the quote, the part in quotation marks is enough.
 */
function quoteInReplies(quote, replies) {
    const list = [...replies].map(([n, text]) => [n, quoteKey(text)]);
    const find = (q) => {
        const parts = q.split(/\{\{(?:user|char)\}\}|…|\.{3,}|\n|\s\/\s/).map(quoteKey).filter(Boolean);
        const long = parts.filter(p => p.length >= 4);
        const at = (long.length ? long : parts).map(p => list.find(([, key]) => key.includes(p))?.[0]);
        return at.length && at.every(n => n !== undefined) ? at[0] : null;
    };
    const text = String(quote || '');
    const inner = [...text.matchAll(/“([^”]+)”|"([^"]+)"|「([^」]+)」|『([^』]+)』/g)].map(m => m[1] || m[2] || m[3] || m[4]);
    for (const q of [text, ...inner]) {
        const n = find(q);
        if (n !== null) return n;
    }
    return null;
}

/** A canon pass whose quote is missing or not in any bot reply is at best "partial" until the strict check proves it. */
function verifyPasses(items, raw, replies) {
    if (!raw) return raw;
    const canon = new Set(items.filter(it => CRIT_GROUPS_CANON.includes(it.group)).map(it => String(it.id)));
    const criteria = arr(raw.criteria).map(c => {
        if (c?.verdict !== 'pass' || !canon.has(String(c.id))) return c;
        const n = quoteInReplies(c.evidence, replies);
        return n === null ? { ...c, verdict: 'partial', unproven: true } : { ...c, evidence_msg: n };
    });
    return { ...raw, criteria };
}

/** Applies the strict check's rulings. A lower verdict needs a real quote, or "absent" (then "partial" at most). */
function applyPassRulings(raw, rechecks, replies, goodMsgs = new Set()) {
    const rulings = new Map(arr(rechecks).filter(r => r && r.id).map(r => [String(r.id), r]));
    const criteria = arr(raw.criteria).map(c => {
        const r = rulings.get(String(c?.id));
        if (!c || !r || !(c.verdict === 'pass' || c.unproven)) return c;
        const at = quoteInReplies(r.quote, replies);
        if (r.decision === 'keep') {
            if (!c.unproven || at === null) return c;
            return { ...c, unproven: false, verdict: 'pass', evidence: String(r.quote), evidence_msg: at };
        }
        const absent = r.absent === true;
        if (r.decision !== 'lower' || !String(r.reason || '').trim() || (at === null && !absent) || (at !== null && goodMsgs.has(at))) return c;
        return {
            ...c, unproven: false, verdict: r.verdict === 'fail' && at !== null ? 'fail' : 'partial', strict_note: String(r.reason),
            evidence: at === null ? '' : String(r.quote), evidence_msg: at,
            cause: String(r.cause || r.reason), fix_where: String(r.fix_where || ''), fix_paste: String(r.fix_paste || ''), fix_note: String(r.fix_note || ''),
        };
    });
    return { ...raw, criteria };
}

/** Second look at every character / fun pass by a reviewer whose only job is to catch undeserved passes. */
async function recheckPasses(items, raw, { char, charData, chatLog, replies, profileId, marks = [], voiceBlock = '' }) {
    const byId = Object.fromEntries(items.map(it => [String(it.id), it]));
    const todo = arr(raw?.criteria).filter(c => c && byId[String(c.id)] && (c.verdict === 'pass' || c.unproven) && !c.overturned
        && (CRIT_GROUPS_CANON.includes(byId[String(c.id)].group) || byId[String(c.id)].group === CRIT_FUN_GROUP));
    if (!todo.length || !replies.size) return raw;
    const system = withCustom([
        'You are a strict second reviewer of a roleplay-bot grading. Another reviewer marked the criteria below as "pass" (or could not prove it). Your only job is to catch UNDESERVED passes.',
        CHAT_CONTEXT_RULE,
        'Read every BOT reply against each criterion, not just the quoted one. Lower a pass when ANY of these is true:',
        '- another reply where the criterion applied slips: wrong first person, address, speech level, ending, tic, or an attitude this character would not have;',
        '- the behavior shows only once or weakly although several replies called for it;',
        '- the reply is generic: any polite, pleasant bot could have said it, and nothing in it is this character\'s own way of speaking or reacting;',
        '- the quoted line does not actually show what the criterion asks.',
        'Keep the pass when the bot really did it throughout. Do not invent problems, and do not lower for a situation that never came up.',
        'Proof is required. "keep": "quote" = the bot line that proves it. "lower": "quote" = the bot line that shows the slip, copied word for word; when the problem is that something is missing everywhere, set "absent": true and leave "quote" empty. A ruling without a real quote (or "absent") is ignored.',
        'When you lower: "verdict" = "partial" (sometimes or weakly) or "fail" (clearly broken), "reason" = one short natural Korean sentence, "cause" = what in the card causes it or is missing (Korean), and a ready-to-paste fix in "fix_paste" with "fix_where" (field) and "fix_note" (one Korean line). Leave these "" for "keep".',
        pasteLangRule(charData),
        NO_SHIP_RULE,
        'JSON only, no fences:',
        '{"rechecks": [{"id": "", "decision": "keep"|"lower", "verdict": "pass"|"partial"|"fail", "quote": "", "absent": false, "reason": "", "cause": "", "fix_where": "description|personality|scenario|first_mes|mes_example|system_prompt|post_history|char_note|lorebook", "fix_paste": "", "fix_note": ""}]}',
    ].filter(Boolean).join('\n'), 'eval');
    const block = todo.map(c => {
        const it = byId[String(c.id)];
        return `- [${it.id}] (${it.group}) ${it.check || it.text}${it.check ? ` (한국어: ${it.text})` : ''}\n    ${c.unproven ? 'first reviewer said pass but gave no real quote' : `evidence for the pass: ${truncate(String(c.evidence || '(none)'), 200)}`}`;
    }).join('\n');
    const prompt = [
        String(charData?.authorNote || '').trim() ? `[Creator's note — intentional AU / setting changes]\n${charData.authorNote}` : '',
        timePointBlock(charData),
        caehGuide(charData),
        String(charData?.refText || '').trim() ? `[Reference material]\n${truncate(charData.refText, 8000)}` : '',
        voiceBlock,
        `[Character card (for context)]\n${truncate(collectCard(char), 5000)}`,
        `[Chat log]\n${chatLog}`,
        marksPromptBlock(marks),
        `[Passes to re-check]\n${block}`,
        'Now output the JSON.',
    ].filter(Boolean).join('\n\n');
    const data = await requestJson({ system, prompt, profileId, maxTokens: Math.min(8000, 1200 + todo.length * 300), label: '🔬 통과한 기준 엄격하게 다시 보는 중…', expect: ['rechecks'] });
    return applyPassRulings(raw, data?.rechecks, replies, new Set(arr(marks).filter(m => m.kind === 'good').map(m => m.idx)));
}

/** The voice sheet from 말투·성격 검증, as the yardstick for voice and personality criteria. */
function voiceEvalBlock(charData, chatLog, testLang = '') {
    const lang = chatLangOf(String(chatLog || ''));
    const v = { ko: 'ko_official', ja: 'ja', en: 'en_us' }[lang] || 'ja';
    const parts = buildVoiceProfiles(charData).slice(0, 4).map(({ who, p }) => {
        const prof = p?.profile || {};
        const speech = testLang ? null : prof.speech?.[v] || prof.speech?.ja; // a language test already brings its own sheet
        const c = prof.personality?.canon || {};
        const traits = { core_traits: c.core_traits, emotional_expression: c.emotional_expression, behaviors: c.behaviors };
        const hasTraits = Object.values(traits).some(x => (Array.isArray(x) ? x.length : x));
        return speech || hasTraits ? `${who ? `${who}: ` : ''}${speech ? `speech ${truncate(JSON.stringify(speech), 1500)}` : ''}${hasTraits ? `\npersonality ${truncate(JSON.stringify(traits), 1000)}` : ''}` : '';
    }).filter(Boolean);
    return parts.length ? `[Voice sheet — yardstick for voice and personality criteria. The creator's direction and the reference win over it. A criterion only this sheet supports has canon_basis "creator".]\n${parts.join('\n')}` : '';
}

/** Compares this chat's voice score with the newest 말투·성격 검증; null when they roughly agree or there is none. */
function voiceGap(charData, chatVoice) {
    if (chatVoice === null || chatVoice === undefined) return null;
    const last = Object.values(charData?.voiceResults || {}).flatMap(arr).sort((a, b) => (b.time || 0) - (a.time || 0))[0];
    const scores = arr(last?.result?.speech).map(x => x.score).filter(x => x !== null && x !== undefined && x !== '' && Number.isFinite(Number(x))).map(Number);
    if (!scores.length) return null;
    const check = Math.round(scores.reduce((t, x) => t + x, 0) / scores.length);
    return Math.abs(check - chatVoice) >= VOICE_GAP_MIN ? { check, chat: chatVoice, time: last.time } : null;
}

/** How the total was made, and what kept it down or left it thin. */
function strictScoreNotes(entry) {
    const r = entry.result || {};
    if (!Array.isArray(r.criteria)) return '';
    const note = (icon, text, warn = false) => `<p class="bt-note bt-cmp-note${warn ? ' bt-cmp-warn' : ''}">${ico(icon)} ${text}</p>`;
    if (!isStrictMethod(r.method)) return note('clock-rotate-left', '예전 채점 방식으로 매긴 점수예요. 지금 방식보다 후하게 나와서 새 점수와 비교할 수 없어요.', true);
    const p = r.parts || {};
    const out = [];
    if (p.char === null) out.push(note('triangle-exclamation', '캐릭터 기준을 하나도 확인하지 못했어요. 이 점수는 공통 규칙만의 점수라 캐릭터다움을 뜻하지 않아요.', true));
    else if (p.play !== null && p.play !== undefined) out.push(note('calculator', `캐릭터 기준 ${p.char}점 × 80% + 공통 규칙 ${p.play}점 × 20%${p.capped ? ` → 말투가 ${p.voice}점이라 총점을 ${p.voice + VOICE_CAP_ROOM}점까지만 줬어요` : ''}`));
    if (p.char !== null && p.voice === null && r.criteria.some(x => x.group === CRIT_VOICE_GROUP)) out.push(note('triangle-exclamation', '말투 기준을 하나도 채점하지 못해서 이 점수에는 말투가 안 들어갔어요. 점수가 높아도 말투가 좋다는 뜻은 아니에요.', true));
    const dropped = r.criteria.filter(x => x.canon_was && x.verdict === 'na').length;
    if (dropped) out.push(note('book-open', `원작 근거를 못 찾아 점수에서 빠진 기준 ${dropped}개`));
    const lowered = r.criteria.filter(x => x.strict_note).length;
    if (lowered) out.push(note('magnifying-glass', `엄격한 재확인에서 통과가 취소된 기준 ${lowered}개`));
    if (r.pass_check === 'failed') out.push(note('triangle-exclamation', '통과한 기준을 다시 보는 데 실패해서 점수가 후할 수 있어요. 다시 평가해 보세요.', true));
    else if (r.pass_check === 'off') out.push(note('circle-info', '“통과 엄격하게 다시 보기”가 꺼져 있어서 점수가 후할 수 있어요.'));
    const g = r.voice_gap;
    if (g) out.push(note('scale-unbalanced', `말투·성격 검증의 말투 점수는 ${Number(g.check)}점(${escapeHtml(new Date(g.time).toLocaleDateString())}), 이 채팅의 말투 점수는 ${Number(g.chat)}점이에요. 차이가 커서 둘 다 펼쳐 보는 게 좋아요. 검증한 뒤 카드를 고쳤다면 다시 검증해 주세요.`, true));
    return out.join('');
}
// ---------------------------------------------------------------------------
// 봇 만들기 (v3.5, v4.14.0): write the Description from the collected material, in a FORMAT the creator
// picks — a built-in format, one they saved, or a bot from their list. Content never comes from the format.
// v4.14.0: the material is first turned into a fact sheet (reused while it stays the same).
// v4.15.0: the sheet tags every line (원작/공식/팬덤/추측, AI가 앎) and the creator checks it before writing;
// 검수하기 reviews it only when asked.
// v4.17.0: AI knowledge as a source, 캐해 방향 (22-caeh-direction.js), lorebook as its own step (22-lore-builder.js).
// Only the Description (and lorebook entries) — never greetings, example dialogue or advanced definitions.
// ---------------------------------------------------------------------------

const BUILD_LANGS = { ref: '틀과 같은 언어', ko: '한국어', en: '영어 (토큰 절약)' };
const BUILD_LENS = { ref: '틀과 비슷하게', short: '더 짧게 (약 0.6배)', long: '더 길게 (약 1.5배)' };
const BUILD_SOURCES = [
    ['ref', '원작 자료'], ['know', 'AI가 아는 원작'], ['memo', '제작자 메모'], ['caeh', '캐해 방향'], ['voice', '말투 프로필'], ['cur', '지금 Description 살리기'],
];
let buildResult = null;
let buildProgress = null; // { title, steps, step, start, btn, timer } while a 봇 만들기 job runs (v4.14.1, v4.15.0)

/** Full character object (SillyTavern may only hold a shallow copy until the character is opened). */
async function fullCharacter(avatar) {
    const local = (ctx().characters || []).find(x => x?.avatar === avatar);
    if (local && !local.shallow && (local.description ?? local.data?.description) !== undefined) return local;
    try {
        const res = await fetch('/api/characters/get', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ avatar_url: avatar }) });
        if (res.ok) return await res.json();
    } catch (e) { console.warn(LOG, 'reference character fetch failed', e); }
    return local || null;
}

/**
 * Main language of a text. Latin letters count as words (~4 letters), so an English card with Korean names or a
 * Japanese name in parentheses stays English (v4.18.0).
 */
function textLanguage(text) {
    const count = (re) => (String(text || '').match(re) || []).length;
    const kana = count(/[ぁ-ゟ゠-ヿ]/g);
    const han = count(/[㐀-鿿]/g);
    const n = { 한국어: count(/[가-힣]/g), 일본어: kana ? kana + han : 0, 중국어: kana > han / 10 ? 0 : han, 영어: count(/[A-Za-z]/g) / 4 };
    return Object.entries(n).sort((a, b) => b[1] - a[1])[0][0];
}

function describeFormat(text) {
    const t = String(text || '');
    const lines = t.split('\n').filter(l => l.trim());
    const tags = [];
    if (/^\s*#{1,4}\s/m.test(t)) tags.push('# 제목');
    if (/^\s*\[[^\]\n]{2,40}\]\s*$/m.test(t) || /^\s*\[[^\]\n]{2,40}:/m.test(t)) tags.push('[대괄호] 구역');
    if (/\+\s*"[^"]+"/.test(t) || /\w+\("[^"]+"/.test(t)) tags.push('W++ 표기');
    if (/^\s*<[a-z_]+>/mi.test(t)) tags.push('<태그>');
    if (/^\s*[-*•]\s/m.test(t)) tags.push('목록');
    if (/^\s*[\w가-힣 ]{1,20}:\s/m.test(t)) tags.push('항목: 값');
    const longParas = lines.filter(l => l.length > 140).length;
    if (longParas >= 2) tags.push('문단');
    const lang = textLanguage(t);
    return { tags, lang, lines: lines.length };
}

function buildCardHtml() {
    const must = Object.entries(BUILD_MUST).map(([k, m]) => `<label class="bt-fixcheck"><input type="checkbox" value="${k}"><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span><span>${m.label}</span></label>`).join('');
    return `
      <section class="bt-card" id="bt_build_card">
        ${cardHead('Build', '봇 만들기 · Description과 로어북', '모아 둔 자료나 AI가 아는 원작 지식으로 Description과 로어북을 써 줘요. 먼저 <b>사실표</b>로 정리해서 직접 확인하고, <b>캐해 방향</b>을 골라 쓰면 더 재밌게 나와요. 틀은 형식만 따라 하고, 내용은 체크한 사실에서만 가져와요.')}
        ${field('작품·판본', '<input id="bt_build_work" class="bt-input" type="text" maxlength="120" placeholder="예) 작품 이름 (원작 만화 / 애니 / 영화판)">', 'AI가 다른 작품이나 다른 판본과 헷갈리지 않게 적어요')}
        ${field('틀', `<input id="bt_build_filter" class="bt-input bt-build-filter" type="search" placeholder="내 봇 이름으로 찾기">
            <select id="bt_build_ref" class="bt-input"></select>`, '형식만 따라 해요')}
        <div id="bt_build_refinfo" class="bt-build-refinfo"></div>
        <details class="bt-disclosure bt-disclosure-sm" id="bt_build_mywrap"><summary><span>내 틀 저장하기</span>${ico('chevron-down')}</summary>
          <div class="bt-stack">
            <input id="bt_build_myname" class="bt-input" type="text" maxlength="40" placeholder="틀 이름 (예: 내 규칙형)">
            <textarea id="bt_build_mytext" class="bt-input" rows="5" placeholder="마음에 드는 Description을 통째로 붙여넣어요. 형식(제목·순서·표기법·문장 길이)만 따라 하고 내용은 쓰지 않아요."></textarea>
            <div class="bt-actions bt-actions-end"><button type="button" id="bt_build_mysave" class="bt-btn bt-btn-sm">${ico('floppy-disk')}<span>틀 저장</span></button></div>
            <p class="bt-note">이 브라우저의 설정에만 저장돼요. 카드나 저장소로는 안 가요.</p>
          </div>
        </details>
        <div class="bt-field"><span class="bt-field-label">넣을 자료</span>
          <div class="bt-build-sources" id="bt_build_sources">${BUILD_SOURCES.map(([k, l]) => `<label class="bt-fixcheck"><input type="checkbox" value="${k}"><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span><span>${l} <small class="bt-build-src-n" data-k="${k}"></small></span></label>`).join('')}</div>
        </div>
        <div class="bt-field"><span class="bt-field-label">꼭 넣을 구역</span>
          <div class="bt-build-sources" id="bt_build_must">${must}<label class="bt-fixcheck"><input type="checkbox" id="bt_build_lore"><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span><span>로어북으로 나누기 <small>조연·장소·용어는 Description에서 빼요</small></span></label><label class="bt-fixcheck" id="bt_build_nsfwwrap"><input type="checkbox" id="bt_build_nsfw"><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span><span>NSFW 구역 <small id="bt_build_nsfwnote"></small></span></label></div>
        </div>
        <div class="bt-grid2">
          ${field('언어', `<select id="bt_build_lang" class="bt-input">${Object.entries(BUILD_LANGS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>`, '기본 틀이면 한국어')}
          ${field('길이', `<select id="bt_build_len" class="bt-input">${Object.entries(BUILD_LENS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>`, '기본 틀이면 보통')}
        </div>
        ${field('추가 요청', '<textarea id="bt_build_req" class="bt-input" rows="2" placeholder="예) 말투 부분을 자세히 / 현대 AU 기준으로 / 외모는 짧게"></textarea>', '선택')}
        <details class="bt-disclosure bt-disclosure-sm"><summary><span>장면 시험에 쓸 말 바꾸기</span>${ico('chevron-down')}</summary>
          <div class="bt-stack"><textarea id="bt_trial_lines" class="bt-input" rows="5" aria-label="장면 시험에 쓸 유저 대사" placeholder="${escapeHtml(TRIAL_LINES.join('\n'))}"></textarea>
          <p class="bt-note">유저가 할 말을 한 줄에 하나씩, 3개까지 적어요. 비워 두면 위에 흐리게 보이는 말을 써요. 밋밋했던 장면을 넣으면 가장 정확해요.</p></div>
        </details>
        <div class="bt-actions">
          <button type="button" id="bt_build_run" class="bt-btn bt-btn-primary bt-btn-wide">${ico('list-check')}<span>사실표 만들기</span></button>
        </div>
        <p class="bt-note">① 사실표 만들기 → ② 원하면 캐해 방향 고르기 → ③ Description 쓰기 → ④ 원하면 장면 시험·검수하기 → ⑤ 로어북 만들기. 단계마다 AI를 1번 불러요(장면 시험만 4번). 로어북은 Description이 이미 있으면 바로 만들 수 있어요. 자료가 그대로면 저장된 사실표를 바로 열어요. 첫 메시지·예시 대화·고급 정의는 만들지 않아요. 넣을 때 원래 Description은 백업돼서 <b>도구 → 적용 기록</b>에서 되돌릴 수 있어요.</p>
      </section>
      <div id="bt_build_facts" class="bt-result"></div>
      <div id="bt_build_dir" class="bt-result"></div>
      <div id="bt_build_result" class="bt-result"></div>
      ${loreMakerHtml()}`;
}

async function renderBuildRef() {
    const sel = $id('build_ref');
    const info = $id('build_refinfo');
    if (!sel || !info) return;
    const v = sel.value;
    const k = buildRefKind(v);
    if (k.kind === 'tpl') {
        const t = BUILD_TEMPLATES[k.id];
        info.innerHTML = `<p class="bt-note">${escapeHtml(t.hint)}</p>`;
        return;
    }
    if (k.kind === 'my') {
        const t = myTemplates().find(x => x.id === k.id);
        if (!t) { info.innerHTML = `<p class="bt-apply-warn">${ico('triangle-exclamation')} 저장한 틀을 찾을 수 없어요. 다른 틀을 골라 주세요.</p>`; return; }
        const f = describeFormat(t.text);
        info.innerHTML = `
            <div class="bt-build-reftags"><span class="bt-tag">${t.text.length.toLocaleString()}자</span><span class="bt-tag">${f.lang}</span>${f.tags.map(x => `<span class="bt-tag">${escapeHtml(x)}</span>`).join('')}</div>
            <details class="bt-disclosure bt-disclosure-sm"><summary><span>틀 내용 보기</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(truncate(t.text, 4000))}</pre></details>
            <div class="bt-actions bt-actions-end"><button type="button" id="bt_build_mydel" class="bt-btn bt-btn-sm bt-btn-danger">${ico('trash')}<span>이 틀 지우기</span></button></div>`;
        $id('build_mydel')?.addEventListener('click', () => deleteMyTemplate(k.id));
        return;
    }
    info.innerHTML = `<p class="bt-note">${ico('spinner')} 불러오는 중…</p>`;
    const ref = await fullCharacter(v);
    if (sel.value !== v) return;
    const desc = String(ref?.description ?? ref?.data?.description ?? '');
    if (!desc.trim()) { info.innerHTML = `<p class="bt-apply-warn">${ico('triangle-exclamation')} 이 봇은 Description이 비어 있어요. 다른 틀을 골라 주세요.</p>`; return; }
    const tok = await countTokens(desc).catch(() => 0);
    if (sel.value !== v) return;
    const f = describeFormat(desc);
    info.innerHTML = `
        <div class="bt-build-reftags"><span class="bt-tag">${tok ? `${tok.toLocaleString()} 토큰` : `${desc.length.toLocaleString()}자`}</span><span class="bt-tag">${f.lang}</span>${f.tags.map(x => `<span class="bt-tag">${escapeHtml(x)}</span>`).join('')}</div>
        <details class="bt-disclosure bt-disclosure-sm"><summary><span>참고 봇 Description 보기</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(truncate(desc, 4000))}</pre></details>`;
}

function fillBuildRefOptions() {
    const sel = $id('build_ref');
    if (!sel) return;
    const s = getSettings();
    const char = getCurrentCharacter();
    const q = ($id('build_filter')?.value || '').trim().toLowerCase();
    const bots = (ctx().characters || []).filter(x => x && x.avatar && x.avatar !== char?.avatar)
        .filter(x => !q || String(x.name || '').toLowerCase().includes(q))
        .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko'));
    const mine = myTemplates();
    const keep = sel.value || s.buildRef || 'tpl:profile';
    sel.innerHTML = `<optgroup label="기본 틀">${Object.entries(BUILD_TEMPLATES).map(([k, t]) => `<option value="tpl:${k}">${escapeHtml(t.label)}</option>`).join('')}</optgroup>
        ${mine.length ? `<optgroup label="내 틀">${mine.map(t => `<option value="my:${escapeHtml(t.id)}">${escapeHtml(t.name)}</option>`).join('')}</optgroup>` : ''}
        ${bots.length ? `<optgroup label="내 봇의 Description">${bots.map(x => `<option value="${escapeHtml(x.avatar)}">${escapeHtml(x.name)}</option>`).join('')}</optgroup>` : ''}`;
    const values = [...sel.options].map(o => o.value);
    const want = keep === '' ? 'tpl:profile' : keep;
    if (q && bots.length && !values.includes(want)) sel.value = bots[0].avatar;
    else sel.value = values.includes(want) ? want : 'tpl:profile';
}

async function saveMyTemplate() {
    const name = ($id('build_myname')?.value || '').trim();
    const text = ($id('build_mytext')?.value || '').trim();
    if (!text) { toastr.warning('틀로 쓸 Description을 붙여넣어 주세요'); return; }
    if (text.length < 80) { toastr.warning('틀이 너무 짧아요. Description을 통째로 붙여넣어 주세요'); return; }
    const s = getSettings();
    const list = arr(s.buildTemplates);
    if (list.length >= 20) { toastr.warning('내 틀은 20개까지 저장할 수 있어요. 안 쓰는 틀을 지워 주세요'); return; }
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    list.push({ id, name: name || `내 틀 ${list.length + 1}`, text: truncate(text, 20000) });
    s.buildTemplates = list;
    s.buildRef = `my:${id}`;
    saveSettings();
    $id('build_myname').value = '';
    $id('build_mytext').value = '';
    $id('build_mywrap').open = false;
    fillBuildRefOptions();
    $id('build_ref').value = `my:${id}`; // the list keeps the old pick otherwise
    renderBuildRef();
    toastr.success('틀을 저장했어요');
}

async function deleteMyTemplate(id) {
    const t = myTemplates().find(x => x.id === id);
    if (!t) return;
    const c = ctx();
    if (c.callGenericPopup) {
        const r = await c.callGenericPopup(`"${escapeHtml(t.name)}" 틀을 지울까요? 되돌릴 수 없어요.`, c.POPUP_TYPE.CONFIRM);
        if (r !== c.POPUP_RESULT.AFFIRMATIVE && r !== true && r !== 1) return;
    }
    const s = getSettings();
    s.buildTemplates = arr(s.buildTemplates).filter(x => x?.id !== id);
    if (s.buildRef === `my:${id}`) s.buildRef = 'tpl:profile';
    saveSettings();
    fillBuildRefOptions();
    renderBuildRef();
    toastr.info('틀을 지웠어요');
}

function fillBuildMust() {
    const s = getSettings();
    const must = pickedMust();
    document.querySelectorAll('#bt_build_must input[type=checkbox][value]').forEach(cb => { cb.checked = must.includes(cb.value); });
    const wrap = $id('build_nsfwwrap');
    const cb = $id('build_nsfw');
    if (!wrap || !cb) return;
    wrap.style.display = s.nsfwOn ? '' : 'none';
    cb.checked = buildNsfwOn();
}

async function fillBuildUI() {
    if (!$id('build_ref')) return;
    const s = getSettings();
    const char = getCurrentCharacter();
    fillBuildRefOptions();
    fillBuildMust();
    $id('build_lang').value = BUILD_LANGS[s.buildLang] ? s.buildLang : 'ref';
    $id('build_len').value = BUILD_LENS[s.buildLen] ? s.buildLen : 'ref';
    await refreshBuildSources({ reset: true });
    if ($id('build_work')) $id('build_work').value = char ? (await loadCharData(char)).workTitle || '' : '';
    renderBuildRef();
    if ($id('build_lore')) $id('build_lore').checked = s.buildLore !== false;
    if (getCurrentCharacter()?.avatar !== char?.avatar) return; // switched again meanwhile: the newer call fills the page
    if (buildResult?.avatar !== char?.avatar) {
        const draft = char ? (await loadCharData(char)).buildDraft : null; // v4.18.0: an unused draft survives a switch or refresh
        if (getCurrentCharacter()?.avatar !== char?.avatar) return;
        buildResult = draft?.text && draft.avatar === char.avatar ? draft : null;
    }
    if (buildFactsView?.avatar !== char?.avatar) {
        if (factSaveTimer) await saveFactsNow();
        // a saved sheet opens by itself; stale = the material changed since it was made
        buildFactsView = null;
        const cd = char ? await loadCharData(char) : null;
        if (cd?.buildFacts?.v === FACTS_VERSION && arr(cd.buildFacts.rows).length) {
            const m = await gatherBuildMaterial(char, { save: false });
            if (getCurrentCharacter()?.avatar !== char.avatar) return;
            buildFactsView = { avatar: char.avatar, facts: cd.buildFacts, stale: m.hasMaterial && cd.buildFacts.key !== buildFactsKey(m.blocks) };
        }
    }
    renderBuildFacts();
    await fillDirection(char);
    renderBuildResult();
    await fillLoreMaker(char);
}

/**
 * Which material exists for this character. reset: tick everything that exists (character just loaded).
 * Otherwise (material typed or fetched meanwhile, v4.14.0) only newly available sources get ticked;
 * the creator's own ticks stay as they are.
 */
async function refreshBuildSources({ reset = false } = {}) {
    if (!$id('build_sources')) return;
    const char = getCurrentCharacter();
    const cd = char ? await loadCharData(char) : emptyCharData();
    if (char && getCurrentCharacter()?.avatar !== char.avatar) return;
    const cur = char ? (cardFieldsNow(char)?.description || '') : '';
    const has = {
        ref: String(cd.refText || '').trim().length,
        memo: String(cd.authorNote || '').trim().length,
        caeh: [cd.caehBase, cd.caehCaution, cd.anchorText].map(x => String(x || '').trim()).join('').length,
        voice: buildVoiceProfiles(cd).length,
        cur: cur.trim().length,
        know: 1, // always available; the creator's own choice is remembered
    };
    document.querySelectorAll('#bt_build_sources input').forEach(cb => {
        const n = has[cb.value] || 0;
        if (cb.value === 'know') { if (reset) cb.checked = getSettings().buildKnow !== false; return; }
        if (reset || (cb.disabled && n)) cb.checked = !!n;
        if (!n) cb.checked = false;
        cb.disabled = !n;
        cb.closest('label').classList.toggle('disabled', !n);
        const small = document.querySelector(`#bt_build_sources .bt-build-src-n[data-k="${cb.value}"]`);
        if (small) small.textContent = !n ? '· 없음' : cb.value === 'voice' ? (n > 1 ? `· ${n}명` : '') : `· ${n.toLocaleString()}자`;
    });
    const note = $id('build_nsfwnote');
    if (note) note.textContent = buildNsfwProfiles(cd).length ? '· NSFW 프로필 사용' : '· 프로필 없이 자료로';
}

// --- progress / error (v4.14.1, v4.15.0: every 봇 만들기 job) ---

/** title: card heading; steps: labels; btn: the button that started it (it reads "진행 중…" meanwhile). */
function startBuildProgress(title, steps, btn, where = 'build_result') {
    clearInterval(buildProgress?.timer);
    buildProgress = { title, where, steps: steps.map(label => ({ label, sub: '' })), step: 0, start: Date.now(), btn, timer: setInterval(renderBuildProgress, 1000) };
    renderBuildProgress();
    setMinimized(false);
    scrollPanelTo($id(where));
}

function setBuildStep(i, sub = '') {
    const p = buildProgress;
    if (!p) return;
    p.step = i;
    if (sub && p.steps[i]) p.steps[i].sub = sub;
    setStatus(`${/사실표/.test(p.title) ? '📋' : /검수|확인/.test(p.title) ? '🔎' : /로어북/.test(p.title) ? '📚' : '✍️'} 봇 만들기 · ${p.steps[i]?.label || ''} 중…`);
    renderBuildProgress();
}

function endBuildProgress() {
    clearInterval(buildProgress?.timer);
    buildProgress = null;
    renderBuildProgress();
}

const BUILD_BTN_LABEL = { build_run: '사실표 만들기', build_write: '이대로 Description 쓰기', build_review: '검수하기', build_dirmake: '캐해 방향 3개 보기', build_trial: '장면 시험', blore_run: '로어북 만들기', blore_verify: 'AI 지식 다시 확인' };

function renderBuildProgress() {
    const p = buildProgress;
    for (const [id, label] of Object.entries(BUILD_BTN_LABEL)) {
        const b = $id(id);
        if (!b) continue;
        b.classList.toggle('disabled', running);
        const sp = b.querySelector('span');
        if (sp && p && p.btn === id) sp.textContent = '진행 중…';
        else if (sp && sp.textContent === '진행 중…') sp.textContent = id === 'build_review' && buildResult?.review ? '다시 검수' : label;
    }
    const el = p && $id(p.where);
    if (!el) return;
    const sec = Math.round((Date.now() - p.start) / 1000);
    const rows = p.steps.map((s, n) => {
        const st = p.step > n ? 'done' : p.step === n ? 'now' : 'wait';
        const icon = st === 'done' ? 'circle-check' : st === 'now' ? 'spinner' : 'clock';
        return `<li class="${st}"><i class="fa-solid fa-${icon}" aria-hidden="true"></i><span>${escapeHtml(s.label)}${s.sub ? ` <small>${escapeHtml(s.sub)}</small>` : ''}</span></li>`;
    }).join('');
    el.innerHTML = `
      <section class="bt-card bt-build-progress" role="status" aria-live="polite">
        <div class="bt-diet-head"><h4>${ico('pen-nib')} ${escapeHtml(p.title)}</h4><span class="bt-diet-tok">${sec}초</span></div>
        <ol>${rows}</ol>
        <p class="bt-note">보통 1~3분 걸려요. 다른 탭을 봐도 계속 진행돼요. 멈추려면 아래 <b>중단</b>을 눌러요.</p>
      </section>`;
}

function renderBuildError(title, msg, retry, where = 'build_result') {
    const el = $id(where);
    if (!el) return;
    el.innerHTML = `
      <section class="bt-card bt-build-progress bt-build-error" role="alert">
        <div class="bt-diet-head"><h4>${ico('circle-exclamation')} ${escapeHtml(title)}</h4></div>
        <p>${escapeHtml(msg)}</p>
        <div class="bt-actions bt-actions-end"><button type="button" class="bt-btn bt-btn-sm bt-btn-primary" id="bt_build_retry">${ico('rotate-right')}<span>다시 시도</span></button></div>
      </section>`;
    el.querySelector('#bt_build_retry').addEventListener('click', retry);
}

function buildFail(e, title, retry, where = 'build_result', redraw = renderBuildResult) {
    console.error(LOG, e);
    endBuildProgress();
    if (e.message === '중단됨') { setStatus('⏹ 봇 만들기를 중단했어요'); redraw(); return; }
    setStatus(`❌ ${title}: ${e.message}`);
    offerRetry(title, retry);
    btError(`${title}: ${e.message}`);
    renderBuildError(title, e.message, retry, where);
}

// --- material ---

/** What goes into the fact sheet, plus what only the writer uses. */
async function gatherBuildMaterial(char, { save = true } = {}) {
    if (save) {
        await saveSourceFromUI(false);
        await refreshBuildSources(); // material pasted or fetched after the character was loaded
    }
    const s = getSettings();
    const cd = await loadCharData(char);
    const picked = [...document.querySelectorAll('#bt_build_sources input:checked')].map(x => x.value);
    const blocks = [];
    if (picked.includes('ref') && String(cd.refText || '').trim()) blocks.push(`[Reference material about ${char.name} — main content source]\n${truncate(cd.refText, Number(s.refMaxChars) || 15000)}`);
    if (picked.includes('memo') && String(cd.authorNote || '').trim()) blocks.push(`[Creator's note — deliberate AU / setting changes; these override canon. Tag them [원작] but keep the AU wording]\n${cd.authorNote}`);
    if (picked.includes('voice')) {
        for (const { who, p } of buildVoiceProfiles(cd)) blocks.push(`[Speech & personality profile made earlier${who ? ` — ${who}` : ''}]\n${truncate(JSON.stringify(p), 5000)}`);
    }
    const cur = cardFieldsNow(char)?.description || '';
    const useCur = !!(picked.includes('cur') && cur.trim());
    if (useCur) blocks.push(`[Current Description of this card — the creator's earlier draft; tag each fact by its REAL source, not as canon just because it is written here]\n${truncate(cur, 6000)}`);
    const know = picked.includes('know');
    const material = blocks.length > 0;
    const work = String(cd.workTitle || '').trim();
    // added only when they change what the sheet may contain, so sheets made before v4.17.0 stay valid
    if (!material && know) blocks.push('[No reference material — write from what you know of the work]');
    if (material && !know) blocks.push('[Use only the material above]');
    if (work) blocks.push(`[Work and version, named by the creator]\n${work}`);
    const hasMaterial = material || know;
    if (timePointBlock(cd)) blocks.push(timePointBlock(cd));
    return { s, cd, picked, blocks, hasMaterial, material, know, cur, useCur, caeh: picked.includes('caeh') ? caehGuide(cd) : '' };
}

// --- fact sheet (v4.15.0: sources, editing) ---

let buildFactsView = null; // { avatar, facts, stale }
let factSaveTimer = 0;

function factStats(rows) {
    const r = arr(rows);
    return { all: r.length, on: r.filter(x => x.on).length, fan: r.filter(x => x.src === 'fan').length, fanOn: r.filter(x => x.src === 'fan' && x.on).length, known: r.filter(x => x.known && x.on).length };
}

function renderBuildFacts() {
    const el = $id('build_facts');
    if (!el) return;
    const v = buildFactsView;
    const char = getCurrentCharacter();
    if (!v || v.avatar !== char?.avatar) { el.innerHTML = ''; return; }
    const rows = arr(v.facts.rows);
    const st = factStats(rows);
    let sec = '';
    const body = rows.map(r => {
        const head = r.sec !== sec ? `<h5 class="bt-fact-sec">${escapeHtml((sec = r.sec))}</h5>` : '';
        const src = FACT_SRC[r.src] || FACT_SRC.guess;
        return `${head}<div class="bt-fact${r.on ? '' : ' off'} src-${escapeHtml(r.src)}" data-id="${r.id}">
            <label class="bt-fixcheck" title="Description에 넣기"><input type="checkbox" data-act="on" aria-label="이 줄 넣기"${r.on ? ' checked' : ''}><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span></label>
            <div class="bt-fact-main">
              <div class="bt-fact-tags"><span class="bt-fact-src">${src.label}</span>${r.known ? '<span class="bt-fact-known" title="AI가 이미 아는 기본 정보예요. Description에는 한 줄로 줄여요.">AI가 앎</span>' : ''}</div>
              <textarea class="bt-input bt-fact-text" rows="2" data-act="text" aria-label="사실 내용">${escapeHtml(r.text)}</textarea>
            </div>
            <button type="button" class="bt-iconbtn bt-fact-del" data-act="del" aria-label="이 줄 지우기" title="이 줄 지우기">${ico('xmark')}</button>
        </div>`;
    }).join('');
    el.innerHTML = `
      <section class="bt-card bt-build-facts">
        <div class="bt-diet-head"><h4>${ico('list-check')} 사실표</h4><span class="bt-diet-tok">넣을 줄 <b>${st.on}</b> / ${st.all}</span></div>
        ${v.stale ? `<p class="bt-apply-warn">${ico('triangle-exclamation')} 자료가 바뀌었어요. 이 사실표로 써도 되고, <b>다시 정리하기</b>를 누르면 새 자료로 만들어요.</p>` : ''}
        <p class="bt-note">틀린 줄은 고치거나 지우고, 넣을 줄만 체크해요. 고친 내용은 바로 저장돼요.${st.fan ? ` <b>팬덤 해석 ${st.fan}줄</b>은 기본으로 빠져 있어요(지금 ${st.fanOn}줄 넣음). 넣으면 Description에도 팬덤 해석이라고 밝혀요.` : ''}${st.known ? ` <b>AI가 앎</b> ${st.known}줄은 Description에서 한 줄로 줄여요.` : ''}</p>
        ${familiarNote(v.facts)}
        <div class="bt-fact-legend">${Object.values(FACT_SRC).map(x => `<span class="bt-fact-src">${x.label}</span>`).join('')}<span class="bt-fact-known">AI가 앎</span></div>
        <div class="bt-fact-list">${body || emptyState('list-check', '사실이 하나도 없어요. 줄을 추가하거나 다시 정리해 주세요.')}</div>
        <div class="bt-actions"><button type="button" class="bt-btn bt-btn-sm" id="bt_fact_add">${ico('plus')}<span>줄 추가 (내 설정)</span></button></div>
        ${arr(v.facts.gaps).length ? `<div class="bt-build-flag"><b>${ico('circle-info')} 자료에 없던 것</b>${renderList(v.facts.gaps)}</div>` : ''}
        <div class="bt-actions bt-actions-end">
          <button type="button" class="bt-btn bt-btn-sm" id="bt_fact_redo">${ico('rotate-right')}<span>다시 정리하기</span></button>
          <button type="button" class="bt-btn bt-btn-sm" id="bt_build_dirmake">${ico('masks-theater')}<span>캐해 방향 3개 보기</span></button>
          <button type="button" class="bt-btn bt-btn-sm bt-btn-primary" id="bt_build_write">${ico('pen-nib')}<span>이대로 Description 쓰기</span></button>
        </div>
      </section>`;
    $id('fact_add').addEventListener('click', () => {
        const id = Math.max(0, ...rows.map(r => r.id)) + 1;
        v.facts.rows = [...rows, { id, sec: '내 설정', src: 'mine', known: false, text: '', on: true }];
        renderBuildFacts();
        el.querySelector(`.bt-fact[data-id="${id}"] textarea`)?.focus();
    });
    $id('fact_redo').addEventListener('click', () => runFacts({ force: true }));
    $id('build_dirmake').addEventListener('click', () => runDirections());
    $id('build_write').addEventListener('click', runWrite);
    renderBuildProgress(); // keep the buttons locked while a job runs
}

function bindFactList() {
    const el = $id('build_facts');
    if (!el || el.dataset.bound) return;
    el.dataset.bound = '1';
    const rowOf = (t) => {
        const box = t.closest('.bt-fact');
        return box && buildFactsView ? arr(buildFactsView.facts.rows).find(r => String(r.id) === box.dataset.id) : null;
    };
    el.addEventListener('change', (ev) => {
        if (ev.target.dataset.act !== 'on') return;
        const r = rowOf(ev.target);
        if (!r) return;
        r.on = ev.target.checked;
        ev.target.closest('.bt-fact').classList.toggle('off', !r.on);
        const n = el.querySelector('.bt-diet-tok b');
        if (n) n.textContent = factStats(buildFactsView.facts.rows).on;
        saveFactsSoon();
    });
    el.addEventListener('input', (ev) => {
        if (ev.target.dataset.act !== 'text') return;
        const r = rowOf(ev.target);
        if (r) { r.text = ev.target.value; saveFactsSoon(); }
    });
    el.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-act="del"]');
        if (!b) return;
        const r = rowOf(b);
        if (!r) return;
        buildFactsView.facts.rows = arr(buildFactsView.facts.rows).filter(x => x !== r);
        renderBuildFacts();
        saveFactsSoon();
    });
}

function saveFactsSoon() {
    clearTimeout(factSaveTimer);
    const v = buildFactsView; // the sheet being edited now, even if another character opens within the delay
    factSaveTimer = setTimeout(() => saveFactsNow(v), 500);
}

/** Saves the creator's edits. Empty lines are dropped; the view keeps its own copy. */
async function saveFactsNow(v = buildFactsView) {
    clearTimeout(factSaveTimer);
    factSaveTimer = 0;
    if (!v) return;
    const char = { avatar: v.avatar }; // may no longer be the open one: the edit still belongs to it
    const cd = await loadCharData(char); // reload: keep anything the creator edited elsewhere meanwhile
    cd.buildFacts = { ...v.facts, rows: arr(v.facts.rows).map(r => ({ ...r, text: String(r.text || '').trim() })).filter(r => r.text), edited: true };
    v.facts.edited = true;
    await saveCharData(char, cd, { hand: ['buildFacts'] });
}

/** Step 1: the fact sheet. Opens the saved one when the material is the same (no AI call). */
async function runFacts({ force = false } = {}) {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    if (factSaveTimer) await saveFactsNow();
    const m = await gatherBuildMaterial(char);
    if (!m.hasMaterial) { toastr.warning('넣을 자료가 없어요. 준비 탭에서 원작 자료를 넣거나, “AI가 아는 원작”을 체크해 주세요.'); return; }
    const key = buildFactsKey(m.blocks);
    const old = m.cd.buildFacts?.v === FACTS_VERSION ? m.cd.buildFacts : null;
    if (old && old.key === key && !force) {
        buildFactsView = { avatar: char.avatar, facts: old, stale: false };
        renderBuildFacts();
        scrollPanelTo($id('build_facts'));
        toastr.info('저장된 사실표를 열었어요. 확인하고 “이대로 Description 쓰기”를 눌러요.');
        return;
    }
    if (old?.edited) {
        const c = ctx();
        if (c.callGenericPopup) {
            const ans = await c.callGenericPopup('직접 고친 사실표가 새로 정리한 것으로 바뀌어요. 계속할까요?', c.POPUP_TYPE.CONFIRM);
            if (ans !== c.POPUP_RESULT.AFFIRMATIVE && ans !== true && ans !== 1) return;
        }
    }
    if (running) return; // a second tap got here first while this one was preparing
    running = true;
    stopRequested = false;
    updateRunState();
    startBuildProgress('사실표 만드는 중', ['자료를 사실표로 정리'], 'build_run');
    setBuildStep(0);
    try {
        const raw = await requestTagged({
            system: factSheetSystem(char.name, { know: m.know, material: m.material }),
            prompt: [`[Character: ${char.name}]`, ...m.blocks, 'Now write the fact sheet.'].join('\n\n'),
            maxTokens: 7000, lastTag: 'gaps', label: '📋 봇 만들기 · 자료를 사실표로 정리하는 중…',
        });
        if (stopRequested) throw new Error('중단됨');
        const rows = parseFactRows(pickTag(raw, 'facts'));
        if (!rows.length) throw new Error('사실표 결과가 비어 있어요');
        if (getCurrentCharacter()?.avatar !== char.avatar) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
        const facts = { v: FACTS_VERSION, key, rows, gaps: tagLines(raw, 'gaps'), familiar: familiarity(raw), version: truncate(pickTag(raw, 'version'), 120), time: Date.now(), edited: false };
        const cd2 = await loadCharData(char);
        cd2.buildFacts = facts;
        await saveCharData(char, cd2, { hand: ['buildFacts'] });
        buildFactsView = { avatar: char.avatar, facts, stale: false };
        endBuildProgress();
        renderBuildResult();
        renderBuildFacts();
        setStatus(`✅ 사실표 ${rows.length}줄을 만들었어요 — 확인하고 “이대로 Description 쓰기”를 눌러요`);
        scrollPanelTo($id('build_facts'));
    } catch (e) {
        buildFail(e, '사실표 만들기 실패', () => runFacts({ force: true }));
    } finally {
        endBuildProgress();
        running = false;
        updateRunState();
    }
}

// --- writing ---

/** Step 2: the Description (and lorebook entries) from the ticked fact-sheet lines. */
async function runWrite() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const v = buildFactsView;
    if (!v || v.avatar !== char.avatar) { toastr.warning('먼저 “사실표 만들기”를 눌러 주세요'); return; }
    if (factSaveTimer) await saveFactsNow();
    await saveDirection(); // an edit left a moment ago must be in what the writer reads
    const factText = factsForWriter(v.facts.rows);
    if (!factText.trim()) { toastr.warning('넣을 사실이 하나도 없어요. 사실표에서 넣을 줄을 체크해 주세요.'); return; }
    const m = await gatherBuildMaterial(char);
    const { s, cd } = m;
    const refV = $id('build_ref').value;
    const kind = buildRefKind(refV);
    const lang = $id('build_lang').value;
    const len = $id('build_len').value;
    const req = $id('build_req').value.trim();
    const must = [...document.querySelectorAll('#bt_build_must input[type=checkbox][value]:checked')].map(x => x.value).filter(k => BUILD_MUST[k]);
    const nsfw = !!(s.nsfwOn && $id('build_nsfw')?.checked);
    const lore = !!$id('build_lore')?.checked;
    s.buildRef = refV; s.buildLang = lang; s.buildLen = len; s.buildMust = must; s.buildLore = lore;
    if (s.nsfwOn) s.buildNsfw = nsfw;
    saveSettings();

    if (running) return; // a second tap got here first while this one was preparing
    running = true;
    stopRequested = false;
    updateRunState();
    startBuildProgress('Description 쓰는 중', ['Description 쓰기'], 'build_write');
    setBuildStep(0);
    try {
        let fmtText = ''; let refName = ''; let refTok = 0; let skeleton = [];
        if (kind.kind === 'tpl') {
            const t = BUILD_TEMPLATES[kind.id];
            refName = `기본 틀: ${t.label.split(' — ')[0]}`;
            skeleton = t.skeleton;
        } else if (kind.kind === 'my') {
            const t = myTemplates().find(x => x.id === kind.id);
            if (!t) throw new Error('저장한 틀을 찾을 수 없어요');
            fmtText = t.text; refName = `내 틀: ${t.name}`;
        } else {
            const ref = await fullCharacter(kind.id);
            fmtText = String(ref?.description ?? ref?.data?.description ?? '');
            refName = String(ref?.name || '참고 봇');
            if (!fmtText.trim()) throw new Error('참고 봇의 Description이 비어 있어요');
        }
        if (fmtText) refTok = await countTokens(fmtText).catch(() => 0);
        if (stopRequested) throw new Error('중단됨');
        const fmt = fmtText ? describeFormat(fmtText) : null;
        const refLang = fmt ? { 한국어: 'Korean', 일본어: 'Japanese', 중국어: 'Chinese', 영어: 'English' }[fmt.lang] : 'Korean';
        const outLang = lang === 'ko' ? 'Korean' : lang === 'en' ? 'English' : refLang;
        const origin = sourceOrigin(cd);
        const nounRule = {
            ja: 'Proper nouns (people, places, schools, teams, techniques) are written in Korean; at the FIRST mention add the Japanese original in parentheses, e.g. 무라사키바라 아츠시(紫原敦).',
            en: 'Proper nouns are written in Korean; at the FIRST mention add the English original in parentheses, e.g. 해리 포터(Harry Potter).',
            ko: 'Proper nouns in Korean.',
        }[origin] || 'Proper nouns in Korean; for a Japanese or English-language work add the original in parentheses at the first mention.';
        const targetTok = refTok
            ? Math.round(refTok * ({ ref: 1, short: 0.6, long: 1.5 }[len] || 1))
            : ({ ref: 1400, short: 800, long: 2200 }[len] || 1400) + (must.length + (nsfw ? 1 : 0)) * 120;
        const lostNsfw = !nsfw && m.useCur && hasNsfwPaste(m.cur, cd);
        const nsfwProfiles = nsfw ? buildNsfwProfiles(cd) : [];
        const system = withCustom([
            'You write ONLY the Description field of a SillyTavern character card for a fan-made roleplay bot (2차 창작) about an existing character. Never write a first message, greetings, example dialogue, personality or scenario fields, or system prompts.',
            fmtText
                ? 'FORMAT: copy the FORMAT of the reference description exactly — section order and headings, markup style (brackets, W++, markdown, tags, bullets vs prose), how traits, speech, relationships and behavior are written, sentence length and density, and how {{char}}/{{user}} are used. NEVER copy its content: no names, traits, lines, settings or relationships from the reference character. If a section does not apply to this character, drop it; if the material has something important the format has no place for, put it in the closest section in the same style.'
                : `FORMAT: follow this skeleton in order. Drop a section the material cannot support instead of padding it.\n${skeleton.map(x => `- ${x}`).join('\n')}`,
            must.length ? `REQUIRED SECTIONS — add each one in the same style as the rest of the format (as its own section, or inside the closest one if the format is very compact):\n${must.map(k => `- ${BUILD_MUST[k].rule}`).join('\n')}` : '',
            nsfw ? buildNsfwRule() : BUILD_NO_NSFW_RULE,
            'CONTENT: ONLY from the [Fact sheet] — the creator checked every line in it. Lines marked (inferred) or (recalled by the AI) may be used; list each (inferred) one you used in <guessed>, and also each fan-interpretation line. Do not add facts that are not in the sheet, not even canon you know; if the format needs something the sheet lacks, list it in <missing> instead. The creator\'s own lines and notes override canon.',
            BUILD_DEPTH_RULE,
            BUILD_ALIVE_RULE,
            BUILD_OBEY_RULE,
            chosenDirectionBlock(cd),
            funStyleBlock({ samples: true }), // v4.17.0: the saved reference style now guides new bots too
            BUILD_KNOWN_RULE,
            lore ? BUILD_LORE_RULE : '',
            'If a story timepoint is given, the character knows only events up to it: leave later events out.',
            'Write things the model can PLAY: how each trait shows up in a scene (a gesture, a line, a trigger), how the character talks with a few short example phrases, how they treat {{user}} by default. Prefer specific behavior over adjectives. Never decide {{user}}\'s actions, words or feelings.',
            FUN_PRINCIPLES,
            m.caeh,
            botTypeGuide(cd),
            NO_SHIP_RULE,
            `LANGUAGE: write the description in ${outLang}. ${nounRule}${s.pasteKeepLines !== false ? ' Example phrases inside quotes stay in the language the character speaks in the chat, so the voice and dialect survive.' : ''} ${macroNameRule()}`,
            `LENGTH: aim for about ${targetTok} tokens.`,
            'Output format (no markdown fences, Korean in the notes):',
            '<engine>', '- 4-6 lines, written FIRST: what the character wants, hides and resists, and the ordinary moments where they differ from a stock version (in Korean)', '</engine>',
            '<format>', '- 3-6 lines: which format elements you followed (in Korean)', '</format>',
            '<guessed>', '- one line per (inferred) or fan-interpretation line you used (in Korean); leave empty if none', '</guessed>',
            '<missing>', '- one line per section you could not fill because the sheet lacked it (in Korean); leave empty if none', '</missing>',
            '<description>', 'the full Description text', '</description>',
        ].filter(Boolean).join('\n'), 'diet');
        const prompt = [
            fmtText ? `[Reference description — FORMAT ONLY, do not use its content]\n${truncate(fmtText, 9000)}` : '',
            `[Character to write: ${char.name}]`,
            timePointBlock(cd),
            `[Fact sheet — checked by the creator]\n${factText}`,
            m.useCur ? `[Current Description of this card — for wording only; facts come from the sheet${nsfw ? '' : '; no sexual content'}]\n${truncate(m.cur, 6000)}` : '',
            ...nsfwProfiles.map(({ who, p }) => `[Intimacy profile${who ? ` — ${who}` : ''} (made earlier with the NSFW profile tool)]\n${truncate(nsfwProfileText(p), 4000)}`),
            req ? `[Creator's extra request — follow it]\n${req}` : '',
            'Now write the output.',
        ].filter(Boolean).join('\n\n');
        const maxTokens = Math.max(6000, Math.round(targetTok * 2.5) + 3000);
        const raw = await requestTagged({ system, prompt, maxTokens, lastTag: 'description', label: '✍️ 봇 만들기 · Description 쓰는 중…' });
        const text = pickTag(raw, 'description');
        if (!text) throw new Error('Description 결과가 비어 있어요');
        if (getCurrentCharacter()?.avatar !== char.avatar) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
        const after = await countTokens(text).catch(() => 0);
        const checkOpts = { must, nsfw, targetTok, lostNsfw };
        const grounds = [
            m.caeh, chosenDirectionBlock(cd), botTypeGuide(cd), timePointBlock(cd),
            req ? `[Creator's extra request]\n${req}` : '',
            ...nsfwProfiles.map(({ who, p }) => `[Intimacy profile${who ? ` — ${who}` : ''}]\n${truncate(nsfwProfileText(p), 3000)}`),
        ].filter(Boolean).join('\n\n');
        buildResult = {
            avatar: char.avatar, text, grounds, trial: null, refName, refTok, lostNsfw, checkOpts,
            format: tagLines(raw, 'format'), guessed: tagLines(raw, 'guessed'), missing: tagLines(raw, 'missing'),
            engine: tagLines(raw, 'engine'), splitLore: lore,
            before: m.cur.trim() ? await countTokens(m.cur).catch(() => 0) : 0, after,
            checks: buildChecks(text, { ...checkOpts, userName: ctx().name1, tok: after }),
            review: null, view: 'orig',
        };
        await saveBuildDraft(buildResult);
        endBuildProgress();
        renderBuildResult();
        setStatus('✅ Description을 만들었어요 — 확인 후 넣어 주세요');
        toastr.success('Description을 만들었어요. 확인한 뒤 넣어 주세요.');
        scrollPanelTo($id('build_result'));
    } catch (e) {
        buildFail(e, 'Description 쓰기 실패', runWrite);
    } finally {
        endBuildProgress();
        running = false;
        updateRunState();
    }
}

// --- review (button only) ---

/** Puts a fixed version into the result. A run that finds nothing keeps the version fixed earlier (v4.18.0). */
async function takeFixed(r, { issues, fixed, from }) {
    const old = r.review?.fixed ? r.review : null;
    const same = !fixed || fixed.trim() === (r.view === 'fixed' && old ? old.fixed : r.text).trim();
    if (same) { r.review = { ...(old || { fixed: '', tok: 0, checks: [] }), issues: [], from }; return; }
    const tok = await countTokens(fixed).catch(() => 0);
    r.review = { issues, fixed, tok, checks: buildChecks(fixed, { ...r.checkOpts, userName: ctx().name1, tok }), from };
    r.view = 'fixed';
}

async function runReview() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    const r = buildResult;
    const v = buildFactsView;
    if (!char || !r || r.avatar !== char.avatar) return;
    running = true;
    stopRequested = false;
    updateRunState();
    startBuildProgress('검수하는 중', ['사실표와 한 줄씩 대조해서 고치기'], 'build_review');
    setBuildStep(0);
    try {
        const prompt = [
            `[Character: ${char.name}]`,
            `[Fact sheet — checked by the creator]\n${v && v.avatar === char.avatar ? factsForWriter(v.facts.rows) : '(not available — judge contamination, exaggeration and one-sidedness only)'}`,
            r.grounds ? `[What else it was written from — valid grounds]\n${r.grounds}` : '',
            `[Description to review]\n${r.view === 'fixed' && r.review?.fixed ? r.review.fixed : r.text}`,
            'Now review and fix.',
        ].filter(Boolean).join('\n\n');
        const raw = await requestTagged({ system: buildReviewSystem(), prompt, maxTokens: Math.max(6000, Math.round((r.after || 1000) * 2.5) + 2500), lastTag: 'fixed', label: '🔎 봇 만들기 · 검수하는 중…' });
        if (getCurrentCharacter()?.avatar !== char.avatar || buildResult !== r) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
        const fixed = pickTag(raw, 'fixed');
        const issues = tagLines(raw, 'issues');
        await takeFixed(r, { issues, fixed, from: 'review' });
        await saveBuildDraft(r);
        endBuildProgress();
        renderBuildResult();
        setStatus(r.review.issues.length ? `✅ 검수 끝 — ${r.review.issues.length}곳을 고친 판을 만들었어요` : '✅ 검수 끝 — 고칠 곳이 없어요');
        scrollPanelTo($id('build_result'));
    } catch (e) {
        buildFail(e, '검수 실패', runReview);
    } finally {
        endBuildProgress();
        running = false;
        updateRunState();
    }
}

/** Keeps the written draft with the character until it is put into the card (v4.18.0). null clears it. */
async function saveBuildDraft(r, avatar = r?.avatar) {
    const char = { avatar };
    const cd = await loadCharData(char);
    cd.buildDraft = r ? structuredClone(r) : null;
    await saveCharData(char, cd, { hand: ['buildDraft'] });
}

// --- result ---

function renderBuildResult() {
    const el = $id('build_result');
    if (!el) return;
    if (buildProgress?.where === 'build_result') { renderBuildProgress(); return; } // a run is going: keep showing its progress
    const r = buildResult;
    if (!r) { el.innerHTML = ''; return; }
    const rv = r.review;
    const useFixed = !!(rv?.fixed && r.view === 'fixed');
    const text = useFixed ? rv.fixed : r.text;
    const tok = useFixed ? rv.tok : r.after;
    const checks = arr(useFixed ? rv.checks : r.checks);
    const bad = checks.filter(c => !c.ok).length;
    el.innerHTML = `
      <section class="bt-card bt-build-out">
        <div class="bt-diet-head"><h4>${ico('pen-nib')} 새 Description</h4><span class="bt-diet-tok">${r.before ? `${r.before.toLocaleString()} → ` : ''}<b>${(tok || 0).toLocaleString()}</b> 토큰${r.refTok ? ` <small>(틀 ${r.refTok.toLocaleString()})</small>` : ''}</span></div>
        <p class="bt-note"><b>${escapeHtml(r.refName)}</b> 형식으로 썼어요.</p>
        ${rv ? `<div class="bt-build-review${rv.issues.length ? ' warn' : ''}">
            <b>${ico(rv.issues.length ? 'magnifying-glass-chart' : 'circle-check')} ${rv.from === 'trial' ? '장면 시험' : '검수'} ${rv.issues.length ? `· 고친 곳 ${rv.issues.length}개` : '· 고칠 곳 없음'}</b>
            ${rv.issues.length && rv.from !== 'trial' ? renderList(rv.issues) : ''}
            ${rv.fixed ? `<div class="bt-build-seg" role="group" aria-label="볼 판 고르기"><button type="button" class="bt-btn bt-btn-sm${useFixed ? '' : ' bt-btn-primary'}" data-view="orig" aria-pressed="${!useFixed}">처음 판</button><button type="button" class="bt-btn bt-btn-sm${useFixed ? ' bt-btn-primary' : ''}" data-view="fixed" aria-pressed="${useFixed}">고친 판</button></div>` : ''}
          </div>` : ''}
        ${trialHtml(r.trial)}
        ${checks.length ? `<div class="bt-build-checks${bad ? ' warn' : ''}"><b>${ico(bad ? 'circle-exclamation' : 'circle-check')} 자동 점검 ${bad ? `· 확인할 것 ${bad}개` : '· 모두 통과'}</b><ul>${checks.map(c => `<li class="${c.ok ? 'ok' : 'no'}">${ico(c.ok ? 'check' : 'triangle-exclamation')}<span>${escapeHtml(c.label)}${c.note ? ` <small>${escapeHtml(c.note)}</small>` : ''}</span></li>`).join('')}</ul></div>` : ''}
        ${arr(r.engine).length ? `<div class="bt-restyle-changes"><span>이 캐릭터를 움직이는 것</span>${renderList(r.engine)}</div>` : ''}
        ${r.format.length ? `<div class="bt-restyle-changes"><span>따라 한 형식</span>${renderList(r.format)}</div>` : ''}
        ${r.guessed.length ? `<div class="bt-build-flag warn"><b>${ico('circle-exclamation')} 추측·팬덤 해석으로 쓴 것</b>${renderList(r.guessed)}<small>원작과 맞는지 꼭 확인해 주세요.</small></div>` : ''}
        ${r.missing.length ? `<div class="bt-build-flag"><b>${ico('circle-info')} 사실표에 없어서 비워 둔 것</b>${renderList(r.missing)}</div>` : ''}
        <pre class="bt-paste bt-diet-out">${escapeHtml(text)}</pre>
        <div class="bt-actions bt-actions-end">
          <button type="button" class="bt-btn bt-btn-sm" id="bt_build_copy">${ico('copy')}<span>복사</span></button>
          <button type="button" class="bt-btn bt-btn-sm" id="bt_build_review">${ico('magnifying-glass-chart')}<span>${rv ? '다시 검수' : '검수하기'}</span></button>
          <button type="button" class="bt-btn bt-btn-sm" id="bt_build_trial">${ico('masks-theater')}<span>장면 시험</span></button>
          <button type="button" class="bt-btn bt-btn-sm" id="bt_build_again">${ico('rotate-right')}<span>다시 쓰기</span></button>
          <button type="button" class="bt-btn bt-btn-sm bt-btn-primary" id="bt_build_apply">${ico('file-import')}<span>${rv?.fixed ? (useFixed ? '고친 판 넣기' : '처음 판 넣기') : 'Description에 넣기'}</span></button>
        </div>
        <p class="bt-note"><b>장면 시험</b>은 이 Description으로 평범한 장면 3개를 실제로 연기시켜 보고, 밋밋하게 나온 원인을 찾아 고친 판을 만들어요(AI 4번). ${rv ? '' : '<b>검수하기</b>는 사실표와 한 줄씩 대조해서 근거 없는 말·팬덤 밈·과장·한 면으로 몰기를 찾아 고친 판을 만들어요(AI 1번). 누구에게나 맞는 밋밋한 말, 서로 부딪히거나 겹치는 규칙도 찾아요. '}${r.splitLore ? '조연·장소·용어는 빼 두었으니 아래 <b>로어북 만들기</b>로 이어서 만들어 주세요. ' : ''}넣은 뒤 <b>테스트</b>를 한 번 돌려서 말투·성격이 원하는 대로 나오는지 확인해 보세요.</p>
      </section>`;
    $id('build_copy').addEventListener('click', () => copyText(text));
    $id('build_review').addEventListener('click', runReview);
    $id('build_trial').addEventListener('click', () => runTrial('build'));
    el.querySelector('[data-act="replay"]')?.addEventListener('click', () => runTrial('build', { replay: true }));
    $id('build_again').addEventListener('click', runWrite);
    el.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => { r.view = b.dataset.view; renderBuildResult(); }));
    $id('build_apply').addEventListener('click', async () => {
        if (r.lostNsfw) {
            const c = ctx();
            if (c.callGenericPopup) {
                const ans = await c.callGenericPopup('지금 Description에 넣어 둔 NSFW 프로필 문장이 새 Description에는 없어요. 그래도 넣을까요? (원래 Description은 백업돼요)', c.POPUP_TYPE.CONFIRM);
                if (ans !== c.POPUP_RESULT.AFFIRMATIVE && ans !== true && ans !== 1) return;
            }
        }
        const ok = await applyReplace({ kind: 'field', field: 'description', label: 'Description' }, text, { tag: '새로 쓴', noun: '새 Description', note: `틀: ${r.refName} (형식만)${useFixed ? ' · 고친 판' : ''}` });
        if (ok) {
            const b = $id('build_apply');
            await saveBuildDraft(null, r.avatar);
            if (b) { b.classList.add('disabled'); b.querySelector('span').textContent = '넣었어요'; }
            refreshBuildSources();
            runDoctorLocal(true);
        }
    });
    renderBuildProgress(); // button locks while something else runs
}

function bindBuildUI() {
    $id('build_run')?.addEventListener('click', () => runFacts());
    $id('build_ref')?.addEventListener('change', () => { getSettings().buildRef = $id('build_ref').value; saveSettings(); renderBuildRef(); });
    $id('build_filter')?.addEventListener('input', () => { const before = $id('build_ref').value; fillBuildRefOptions(); if ($id('build_ref').value !== before) renderBuildRef(); });
    for (const id of ['build_lang', 'build_len']) $id(id)?.addEventListener('change', () => { const s = getSettings(); s.buildLang = $id('build_lang').value; s.buildLen = $id('build_len').value; saveSettings(); });
    if ($id('trial_lines')) {
        $id('trial_lines').value = getSettings().trialLines || '';
        $id('trial_lines').addEventListener('change', () => { getSettings().trialLines = $id('trial_lines').value.trim(); saveSettings(); });
    }
    $id('build_mysave')?.addEventListener('click', saveMyTemplate);
    // material typed on the same page: refresh the ticks once the creator leaves the box (it is saved then)
    for (const id of ['reftext', 'authornote', 'caehbase', 'caehcaution', 'anchor']) $id(id)?.addEventListener('change', () => setTimeout(() => refreshBuildSources(), 300));
    document.querySelectorAll('#bt_build_must input[type=checkbox][value]').forEach(cb => cb.addEventListener('change', () => {
        const s = getSettings();
        s.buildMust = [...document.querySelectorAll('#bt_build_must input[type=checkbox][value]:checked')].map(x => x.value);
        saveSettings();
    }));
    $id('build_nsfw')?.addEventListener('change', () => { const s = getSettings(); if (s.nsfwOn) { s.buildNsfw = $id('build_nsfw').checked; saveSettings(); } });
    $id('build_lore')?.addEventListener('change', () => { getSettings().buildLore = $id('build_lore').checked; saveSettings(); });
    document.querySelector('#bt_build_sources input[value="know"]')?.addEventListener('change', (ev) => { getSettings().buildKnow = ev.target.checked; saveSettings(); });
    $id('build_work')?.addEventListener('change', async () => {
        const char = getCurrentCharacter();
        if (!char) return;
        const work = $id('build_work').value.trim();
        const cd = await loadCharData(char);
        cd.workTitle = work;
        await saveCharData(char, cd, { hand: ['workTitle'] });
    });
    bindLoreMaker();
    bindFactList();
}
// ---------------------------------------------------------------------------
// 봇 만들기 틀 (v4.14.0): built-in Description formats, the creator's own saved formats,
// a fact sheet made from the material first, and checks that need no AI.
// The built-in formats hold STRUCTURE and writing tips only — no content from any real bot.
// ---------------------------------------------------------------------------

const BUILD_TEMPLATES = {
    rule: {
        label: '규칙형 — 말투·규칙 중심',
        hint: '### 제목 구역마다 짧은 줄. 말투·호칭·모드 단계·예시 대사가 촘촘하고, 규칙은 꼭 필요한 것만 써요.',
        skeleton: [
            '### IDENTITY — name (Korean + original at the first mention), age, affiliation, role. 2-4 physical facts the narration should keep showing in scenes (size, signature look, posture). If a look appears only in one mode (hair tied back, glasses off, a weapon drawn), say it is a STATE CHANGE and when it happens.',
            '### SPEECH: REGISTER — the fixed register and with whom; the exceptions, or say there are none; what {{char}} does when a scene socially demands otherwise.',
            '### SPEECH: KEEP THE VOICE — the 3 places where this voice slips most easily, worst first. Write each as what {{char}} says or does there, not as a ban.',
            '### SIGNATURE LINE — the defining phrase or verb, its variants, when it appears and when it must not (only if the material has one).',
            '### RULES — 2-3 numbered play rules that no section above already covers, most important first. Drop the section if nothing is left to say.',
            'Style: "### HEADING" sections, short "- " lines of concrete behavior; orders only where a rule is really needed. Dense, no prose paragraphs.',
        ],
    },
    profile: {
        label: '프로필형 — 구역 전체',
        hint: '# 설정 / # 캐릭터 아래 ## 구역 (기본·외모·배경·성격·관계·말투·AI 가이드·트리비아). 빠짐없이 넓게 써요.',
        skeleton: [
            '# Setting — only what scenes need: GLOSSARY (terms of the world), BACKGROUND NOTES, PLACES, DAILY LIFE (customs and etiquette that shape behavior).',
            '# {{char}} — ## BASICS (name with original, nicknames and WHO may use each, age, occupation) / ## APPEARANCE (build, features, attire and scent) / ## BACKGROUND / ## PERSONALITY (core concept in one line; outward temperament; moral compass; likes; dislikes; fears and weaknesses) / ## GOALS & MOTIVATIONS / ## DAILY LIFE & ROUTINE / ## QUIRKS & HABITS / ## SKILLS / ## RELATIONSHIPS (approach to others by group, then named people with how {{char}} treats each) / ## HIDDEN DESIRES / ## SPEECH STYLE / ## TRIVIA (2-4 concrete scene hooks: a small habit that changes once someone matters).',
            'Style: "# / ##" headings and "- Label: text" bullets. Each bullet one or two full sentences of behavior, not adjective lists.',
        ],
    },
    compact: {
        label: '압축형 — 핵심만 짧게',
        hint: '[대괄호] 구역 몇 개에 핵심만. 지금 시점의 상황, 원하는 것, 모순까지 짧게 담아요.',
        skeleton: [
            '[{{char}}: name (original), alias if any. Franchise.] then one paragraph: who they are, WHERE in the story they are now (what has already happened by the timepoint), their current situation.',
            '[Core] what they want; what they know or believe about themselves.',
            '[Facets — all real, none dominant] 5-7 one-line facets, each as behavior. Then "Contradictions to keep alive:" 2-3 pairs. Then one line for the two moments where a model would play them flat: what {{char}} does there instead. Describe that behavior; do not name the stereotype.',
            '[Speech] register and voice; write "(inferred)" in the heading when it is not from the material.',
            '[Body & powers] or [Abilities] with limits and weaknesses, only if relevant. [Appearance] per form or state.',
            'Style: bracketed headings, terse lines, semicolons. Shortest of the formats.',
        ],
    },
};

/** Sections every format gets (picked by the creator). Written as instructions to the writer. */
const BUILD_MUST = {
    guard: {
        label: '캐붕 방지 가이드',
        rule: 'AI GUIDELINES (캐붕 방지) section: 2-3 items, worst first; skip whatever another section already says. Each covers a way a model typically drifts with THIS character — flattening into a common archetype, inventing trauma or backstory, the wrong register, making them too sweet or too cruel, a canon trait exaggerated into a gimmick — and is written as what to do at that moment. Directives ("Write …", "Keep …"). Use "Never …" only for a real character break, and always give the replacement behavior with it.',
    },
    address: {
        label: '호칭표 + 상황별 예시 대사',
        rule: 'ADDRESS LIST: how {{char}} addresses every person who matters (exact form in the chat language, original form in parentheses), who gets a bare name and what that means, how {{char}} addresses {{user}} by default and what would change it. Never invent a nickname or suffix the material does not show; if you must guess one, mark it (inferred). SAMPLE LINES: 2-3 short in-character lines each for default / irritated or provoked / serious, in the chat language.',
    },
    triggers: {
        label: '일상 트리거·모드 단계',
        rule: 'TRIGGERS & MODES section: canon events that change the character rarely happen in an ordinary roleplay, so translate them into everyday triggers a normal scene can contain. Tier 1 default behavior. Tier 2 provoked: triggers + the visible change in voice and body. Tier 3 rare: triggers + behavior. Escalate one tier at a time. End with how they cool down afterward.',
    },
};

/** Value in the format select: 'tpl:<id>' built-in, 'my:<id>' saved by the creator, else a character avatar. */
function buildRefKind(v) {
    const s = String(v || '');
    if (!s) return { kind: 'tpl', id: 'profile' }; // before v4.14.0 '' meant "basic format"
    if (s.startsWith('tpl:')) return { kind: 'tpl', id: BUILD_TEMPLATES[s.slice(4)] ? s.slice(4) : 'profile' };
    if (s.startsWith('my:')) return { kind: 'my', id: s.slice(3) };
    return { kind: 'bot', id: s };
}

function myTemplates() {
    return arr(getSettings().buildTemplates).filter(t => t && t.id && String(t.text || '').trim());
}

function pickedMust() {
    const s = getSettings();
    const list = Array.isArray(s.buildMust) ? s.buildMust : Object.keys(BUILD_MUST);
    return list.filter(k => BUILD_MUST[k]);
}

/** NSFW goes into the Description only when NSFW is on in the settings AND the creator ticked it here. */
function buildNsfwOn() {
    const s = getSettings();
    return !!(s.nsfwOn && s.buildNsfw);
}

/** Saved NSFW profiles for this card: the main one, plus each member's on a multi-character card. */
function buildNsfwProfiles(cd) {
    const out = [];
    if (cd?.nsfwProfile?.result) out.push({ who: '', p: cd.nsfwProfile });
    for (const [who, slot] of Object.entries(cd?.memberVoice || {})) {
        if (slot?.nsfwProfile?.result) out.push({ who, p: slot.nsfwProfile });
    }
    return out;
}

/** Saved voice profiles: the main one, plus each member's on a multi-character card. */
function buildVoiceProfiles(cd) {
    const out = [];
    if (cd?.voiceProfile) out.push({ who: '', p: cd.voiceProfile });
    for (const [who, slot] of Object.entries(cd?.memberVoice || {})) {
        if (slot?.voiceProfile) out.push({ who, p: slot.voiceProfile });
    }
    return out;
}

function nsfwProfileText(p) {
    const r = p?.result || {};
    return [
        r.summary,
        ...arr(r.sections).map(x => `- ${x.title || ''}: ${x.body || ''}${arr(x.bullets).map(b => `\n  - ${b}`).join('')}`),
        arr(r.sample_lines).length ? `Sample lines:\n${arr(r.sample_lines).map(x => `- (${x.situation || ''}) ${x.line || ''}`).join('\n')}` : '',
        arr(r.boundaries).length ? `Boundaries (keep all): ${r.boundaries.join('; ')}` : '',
        p?.request ? `Creator's request: ${truncate(p.request, 500)}` : '',
    ].filter(Boolean).join('\n');
}

/** The pasted NSFW profile text is in this Description (it was put in with the NSFW profile's "넣기"). */
function hasNsfwPaste(desc, cd) {
    const d = String(desc || '').replace(/\s+/g, ' ');
    if (!d.trim()) return false;
    return buildNsfwProfiles(cd).some(({ p }) => {
        const paste = String(p.result?.card_paste || '').replace(/\s+/g, ' ').trim();
        if (paste.length < 20) return false;
        if (d.includes(paste)) return true;
        // merged rather than appended: most of its longer sentences are still there
        const parts = paste.split(/(?<=[.!?。！？])\s+|\n/).map(x => x.trim()).filter(x => x.length >= 15);
        return parts.length >= 2 && parts.filter(x => d.includes(x)).length / parts.length >= 0.6;
    });
}

function buildNsfwRule() {
    const L = NSFW_LEVELS[getSettings().nsfwLevel] || NSFW_LEVELS.medium;
    return `NSFW section: exactly ONE section about romance and intimacy with {{user}}, grounded in the canon personality and voice (how THIS person behaves, not generic erotica). Intensity: ${L.rule} If an [Intimacy profile] block is given, base the section on it and keep every boundary in it. If the current Description already has an intimacy part, merge it into this one section — never two.`;
}

const BUILD_NO_NSFW_RULE = 'Do not write sexual or explicit intimacy content, and do not carry it over from the current Description. Non-sexual personality, relationships and affection stay.';

/** Material fingerprint for reusing the fact sheet: same inputs → same sheet, no AI call. */
function buildFactsKey(blocks) {
    return hashText(blocks.join('\n\n'));
}

/**
 * v4.15.0 fact sources. fan = fan interpretation / memes / fanon (off by default, the creator ticks the lines they want).
 * known = a widely known basic the model already knows → one line in the Description.
 */
const FACT_SRC = {
    canon: { tag: '원작', label: '원작', on: true },
    official: { tag: '공식', label: '공식 설정', on: true },
    fan: { tag: '팬덤', label: '팬덤 해석', on: false },
    guess: { tag: '추측', label: '추측', on: true },
    mine: { tag: '내 설정', label: '내 설정', on: true }, // lines the creator adds by hand
    ai: { tag: 'AI', label: 'AI 지식', on: true }, // v4.17.0: recalled by the AI, not in the material
};
const FACT_SECTIONS = ['정체', '외모', '시점', '성격', '말투', '호칭', '관계', '트리거', '좋아함·싫어함', '능력·약점', '장소·용어', '흔한 오해'];
const FACTS_VERSION = 2;

function factSheetSystem(name, { know = true, material = true } = {}) {
    return withCustom([
        `You organize research material about ${name} into a FACT SHEET that a writer will use to write a roleplay character card. You do not write the card.`,
        'Tag EVERY line with its source, first thing on the line:',
        '[원작] shown or stated in the original work itself (story, dialogue, scenes).',
        '[공식] official side material: databooks, author interviews, official profiles, spin-offs.',
        '[팬덤] fan interpretation, fanon, memes, jokes, popular headcanons, exaggerated running gags — even when a wiki states them. Wikis (나무위키 especially) mix memes and fan nicknames into the text: when a claim is a community joke, a meme, a nickname fans made, or an exaggeration of a canon trait, it is [팬덤], not [원작].',
        '[추측] your own inference, or something you are not sure of.',
        know ? '[AI] canon you recall yourself that the material does not say. Use it only for things you are confident about; it tells the creator to double-check the line. When the material says it too, use [원작] or [공식].' : '',
        'Then add [앎] right after the source tag when the line is a widely known basic of this character that a large language model already knows well without help (name, affiliation, famous role, iconic look). Do not mark speech details, address forms, minor relationships or anything easily confused as [앎].',
        !know ? 'Use ONLY the material. Add nothing from your own memory. Never invent.'
            : material ? 'Use the material first. Add canon knowledge of your own only when you are confident; tag it [AI]. Never invent.'
                : 'There is NO reference material: write from what you know of the work, every line tagged [AI] (or [팬덤] / [추측]). Write only what you are sure of. A short true sheet is far better than a long one with invented scenes, quotes or names; list what you do not remember in <gaps>. Never write an exact quote unless you are certain of the wording.',
        know ? 'VERSION: works often have several versions (comic / film / anime / game / remake). Follow the version the creator named; otherwise pick the one the material or the name points to and never mix versions. Report it in <version>.' : '',
        'Personality lines describe behavior with a canon scene as evidence, and keep the OPPOSITE sides too (when the character is kind, cold, lazy, serious) so the sheet stays many-sided; for each side that surprises people, say what brings it out. Do not let one trait dominate the sheet.',
        `Group lines under these headings, in this order, skipping empty ones: ${FACT_SECTIONS.map(x => `## ${x}`).join(' / ')}.`,
        '시점 = what has happened by the story timepoint if one is given (leave out everything after it). 말투 = first person, register, endings, verbal tics; exact quotes stay in the ORIGINAL language and say who they are said to and in what situation; prefer a few real lines from different moods over a list of speech features. 호칭 = who the character calls what, exact forms with the original. 흔한 오해 = traits fans or models usually exaggerate or get wrong, and what is actually true.',
        'One fact per line, "- [tag] text". Under about 1800 words. Notes in Korean.',
        NO_SHIP_RULE,
        'Output format (no markdown fences):',
        '<facts>', '## 정체', '- [원작][앎] ...', '</facts>',
        ...(know ? ['<familiar>high | medium | low — how well you really know THIS character (low = you mostly guess)</familiar>', '<version>the work and version you followed (Korean, one line)</version>'] : []),
        '<gaps>', '- one line per important thing the material does not cover (in Korean); leave empty if none', '</gaps>',
    ].filter(Boolean).join('\n'), 'diet');
}

/** "## section" / "- [원작][앎] text" lines → rows. Untagged lines count as guesses. */
function parseFactRows(text) {
    const rows = [];
    let sec = '기타';
    const tagOf = Object.fromEntries(Object.entries(FACT_SRC).flatMap(([k, v]) => [[v.tag, k], [v.label, k]])); // some models write the label: [AI 지식]
    for (const raw of String(text || '').split('\n')) {
        const line = raw.trim();
        if (!line) continue;
        const h = line.match(/^#{1,4}\s*(.+)$/);
        if (h) { sec = h[1].trim().slice(0, 30) || '기타'; continue; }
        let t = line.replace(/^[-*•·]\s*/, '');
        let src = 'guess';
        let known = false;
        for (let i = 0; i < 3; i++) {
            const m = t.match(/^\[\s*([^\]]{1,6}?)\s*\]\s*/);
            if (!m) break;
            if (m[1] === '앎') known = true;
            else if (tagOf[m[1]]) src = tagOf[m[1]];
            else break;
            t = t.slice(m[0].length);
        }
        t = t.trim();
        if (!t) continue;
        rows.push({ id: rows.length + 1, sec, src, known, text: t, on: FACT_SRC[src].on });
    }
    return rows;
}

/** The ticked rows, for the writer. Fan lines say so; known basics are marked for the one-line rule. */
function factsForWriter(rows) {
    const out = [];
    let sec = '';
    for (const r of arr(rows)) {
        if (!r.on || !String(r.text || '').trim()) continue;
        if (r.sec !== sec) { sec = r.sec; out.push(`## ${sec}`); }
        const pre = { canon: '', official: '(official) ', fan: '(FAN INTERPRETATION — the creator chose to include it; present it as fan interpretation, not canon) ', guess: '(inferred) ', ai: '(recalled by the AI, not in the material) ', mine: '(creator\'s own setting — follow it, it overrides canon) ' }[r.src] || '';
        out.push(`- ${pre}${r.text}${r.known ? ' [KNOWN]' : ''}`);
    }
    return out.join('\n');
}

const BUILD_DEPTH_RULE = 'DEPTH: write a real, many-sided person, not a gimmick. No single trait may dominate every scene: for each major trait say when it shows, how strongly, and what tempers or contradicts it, and keep those contradictions alive. Never exaggerate a canon trait into a running gag or caricature; keep proportions as in canon. Fan memes and fanon are NOT canon: use only the fan lines the creator ticked, and present them as fan interpretation. Many-sided does not mean mild: keep pride, pettiness, cruelty, selfishness and other faults at full canon strength, and never smooth the contradictions into a nice, balanced person.';

// v4.17.0: a correct Description can still read like anyone's
const BUILD_ALIVE_RULE = 'ALIVE, NOT JUST CORRECT: before writing, find in the sheet (a) what the character wants and what they do instead of admitting it, (b) 4-6 ordinary situations where they react differently from a stock version of their type, (c) what in {{user}} gets under their skin and what {{user}} has to earn. Put these on the page as "when X → does Y (not Z)" cues with a visible gesture or a short line. SWAP TEST every sentence: if it would fit ten other characters, replace it with the specific thing or cut it. Adjective lists, summaries of character growth and "but actually kind" explanations are filler. THE OTHER SIDE rarely shows unless the card says exactly how: for the 1-2 sides that surprise people, write what brings it out, how strong it gets, what it looks or sounds like (one short line), and when it does NOT show. INITIATIVE: 2-3 things {{char}} starts without being asked. FAULTS as method: say what they want out of it and how they do it (dodging, needling, half-truths, using a favor), because models replace scheming and selfishness with plain shouting. VARIETY: give each main trait two or three different ways to show, and say a tic or catchphrase is occasional; one repeated gesture gets old in ten replies. VOICE: a few real sample lines teach it better than a long list of speech features, so keep speech rules short and let the lines carry it.';

const BUILD_KNOWN_RULE = 'KNOWN BASICS: lines marked [KNOWN] are basics the model already knows. Fold them all into ONE short line (e.g. "Canon: <work>, <role>; basic setting as in canon.") instead of spelling them out. Spend the saved tokens on what models get wrong: voice and speech details, address forms, triggers and behavior, and the corrections in 흔한 오해.';

const BUILD_LORE_RULE = 'LOREBOOK: a separate keyword lorebook is written in the next step. Leave relationships with minor characters, places, organizations and terms that only matter when they come up OUT of the Description; keep the core personality, voice, address list and main relationships in it.';

// v4.19.0: a card with many or clashing rules is followed less (see README)
const BUILD_OBEY_RULE = 'EASY TO OBEY: the more separate rules a card has, the fewer of them the model keeps. A RULE is a line that orders or forbids something; trait lines, "when X → does Y" cues, address entries, triggers and sample lines are not rules, so never cut those to save rules. Keep about 8 rules in the WHOLE Description, all sections together: say each thing once, in the section where it fits best, and merge rules that overlap. No two rules may ask for opposite things in the same situation; when both are true, give each its own condition (who, when). Contradictory FEELINGS are character, not clashing rules: keep them. Within a section put the most important and most easily broken point first. Write what to do; ban something only for a real character break, with the replacement in the same line. Add a reason of a few words only where the rule would look odd without it. Plain wording: no ALL-CAPS words for emphasis (headings are fine), no "CRITICAL", no exclamation marks to stress a rule. When a reference format is given, keep its sections and style, but still merge and trim the rules inside them.';

/** Keys of the new entries that the character's lorebook already uses (case-insensitive). */
function loreKeyConflicts(newLore, entries) {
    const have = new Map();
    for (const e of Object.values(entries || {})) {
        for (const k of arr(e?.key)) { const n = String(k).trim().toLowerCase(); if (n && !have.has(n)) have.set(n, e.comment || `#${e.uid}`); }
    }
    return arr(newLore).map(nl => arr(nl.keys).filter(k => have.has(String(k).trim().toLowerCase())).map(k => `${k} (${have.get(String(k).trim().toLowerCase())})`));
}

/** The Description was written from more than the sheet; the reviewer must see the same (v4.18.0). */
const REVIEW_BASIS_RULE = 'BASIS: besides the fact sheet, the creator\'s characterization, cautions, chosen reading, extra request and intimacy profile (when given) are valid grounds, and they outrank the sheet. A gesture, a sample line or a "when X → does Y" cue that only SHOWS a fact from these is not [근거 없음]: keep it. [근거 없음] is for new events, relationships, history, habits or preferences.';

const BUILD_REVIEW_KINDS = ['근거 없음', '팬덤 밈', '과장', '한 면으로 몰기', '누구나 맞는 말', '긴장 없음', '아는 정보 장황', '{{user}} 결정', '모순', '겹침', '대안 없는 금지'];

function buildReviewSystem() {
    return withCustom([
        'You review a SillyTavern character Description that was written from a FACT SHEET, and fix it. You protect the data from contamination and the character from becoming bland.',
        `Find problems of these kinds (use the Korean label): ${BUILD_REVIEW_KINDS.map(x => `[${x}]`).join(' ')}.`,
        '[근거 없음] a claim that is in no ticked fact-sheet line. [팬덤 밈] a fan meme or fanon presented as canon (fan lines the creator ticked are fine only when presented as fan interpretation). [과장] a trait pushed beyond canon proportion, caricature, running gag. [한 면으로 몰기] one trait covering every scene with no tempering or contradicting side. [누구나 맞는 말] a line that would fit ten other characters (adjective lists, "cares in their own way"): replace it with the specific reaction, habit or line the sheet gives. [긴장 없음] nothing the character wants, hides or resists toward {{user}}, or everything is already warm and settled: add the friction the sheet supports. [아는 정보 장황] [KNOWN] basics spelled out at length instead of one line. [{{user}} 결정] text that decides {{user}}\'s feelings, words or actions. [모순] two rules or facts that cannot both be followed in the same situation: give each its condition, or keep the one the fact sheet or the creator supports. Mixed feelings, a hidden side and tier changes are character, NOT [모순]: keep them. [겹침] the same rule stated in two or more places: keep the clearest one and remove the rest; also merge rules when there are clearly more than about 8 orders or bans in total. [대안 없는 금지] a ban with nothing to do instead: rewrite it as what {{char}} does, using only what the sheet supports. A line that protects {{user}}\'s own words and actions is fine as a ban.',
        REVIEW_BASIS_RULE,
        'Quote the exact problem text from the Description. Then write the corrected full Description: change only what the problems need, keep the format, length, language and everything good.',
        'If there is nothing to fix, leave <issues> and <fixed> empty.',
        'Output format (no markdown fences, Korean in the notes):',
        '<issues>', '- [label] "exact quote" → what you changed (Korean)', '</issues>',
        '<fixed>', 'the full corrected Description, or empty', '</fixed>',
    ].join('\n'), 'diet');
}

/** Rough count of orders, bans and shouted words (v4.19.0). Quotes, headings and trait lines ("he never smiles") are not rules. */
function countRules(text) {
    const lines = String(text || '').split('\n').filter(l => !/^\s*#/.test(l))
        .map(l => l.replace(/"[^"\n]*"|“[^”\n]*”|「[^」\n]*」|『[^』\n]*』/g, '""'));
    const BAN = /^(?:never|do not|don['’]t|avoid)\b|\b(?:must not|mustn['’]t|should not|shouldn['’]t)\b|지\s*(?:마라|말라|마세요|말\s*것|말아야\s*한다)|(?:금지|안\s*(?:된다|돼))\s*$|(?:禁止|してはいけない|するな|しないこと|てはならない)$|^(?:不要|不得|禁止|严禁|嚴禁|绝不能|切勿)/i;
    const ORDER = /^(?:always|write|keep|use|stay|treat|show|let|make|give|remember|ensure)\b|(?:[해써둬줘워켜쳐려봐]라|하라|(?:할|쓸|둘)\s*것|하세요|すること|しろ|せよ)\s*$/i;
    const INSTEAD = /대신|말고|instead|rather|→|->|代わりに|而是/i;
    const USER = /\{\{user\}\}(?:['’]s|의|を|の|的|를 대신|\s*대신)|(?:speak|act|decide|write|talk)\s+for\s+\{\{user\}\}/i;
    let rules = 0; const lone = [];
    for (const line of lines) {
        const parts = line.split(/[.!?;](?=\s|$)|[。！？；]|:\s+|\s—\s/).map(p => p.replace(/^[\s\-*•\d.)(\[]+/, '').replace(/[\s*)\]]+$/, '')).filter(Boolean);
        const bans = parts.filter(p => BAN.test(p));
        const orders = parts.filter(p => !BAN.test(p) && ORDER.test(p));
        rules += bans.length + orders.length;
        if (bans.length && !orders.length && !INSTEAD.test(line) && !USER.test(line)) lone.push(line.replace(/^[\s\-*•]+/, '').trim());
    }
    const caps = lines.join('\n').match(/\b(?:MUST|NEVER|ALWAYS|CRITICAL|IMPORTANT|DO NOT|DON'T|ABSOLUTELY|ONLY|EVERY)\b/g) || [];
    return { rules, lone, caps: caps.length };
}

/** Checks that need no AI. Returns [{ok, label, note}]. */
function buildChecks(text, { must = [], nsfw = false, userName = '', targetTok = 0, tok = 0, lostNsfw = false } = {}) {
    const t = String(text || '');
    const out = [];
    const quotes = (t.match(/"[^"\n]{2,}"|“[^”\n]{2,}”|「[^」\n]{2,}」|『[^』\n]{2,}』/g) || []).length;
    if (must.includes('address')) {
        out.push({ ok: /호칭|부르|address|calls?\b|nickname|suffix|呼/i.test(t), label: '호칭표', note: '누구를 뭐라 부르는지 적은 구역' });
        out.push({ ok: quotes >= 3, label: `예시 대사 ${quotes}개`, note: '상황별 예시 대사 3개 이상' });
    }
    if (must.includes('guard')) out.push({ ok: /guideline|가이드|캐붕|drift|avoid|instead|대신/i.test(t), label: '캐붕 방지 가이드', note: '흔히 틀리는 방향과 대신 할 것' });
    if (must.includes('triggers')) out.push({ ok: /trigger|트리거|tier|단계|mode|모드|provoked/i.test(t), label: '트리거·모드 단계', note: '일상에서 쓸 수 있는 계기와 단계' });
    if (nsfw) out.push({ ok: /nsfw|intima|sexual|romance|연애|스킨십|친밀|성적|애정/i.test(t), label: 'NSFW 구역', note: '한 구역으로' });
    if (lostNsfw) out.push({ ok: false, label: 'NSFW 프로필 문장', note: '지금 Description에 넣어 둔 NSFW 프로필 문장이 새 Description에는 없어요. 넣으면 사라져요.' });
    const decide = /\{\{user\}\}(?:는|은|이|가)?[^.\n。!?]{0,30}?(?:느낀다|느꼈다|생각한다|결심한다|원한다|\bfeels\b|\bdecides\b)/i.test(t);
    out.push({ ok: !decide, label: '{{user}} 결정 없음', note: decide ? '{{user}}의 감정·생각·결정을 정해 버린 문장이 있어요' : '' });
    const nm = String(userName || '').trim();
    const realName = nm && nm !== '{{user}}' && nm.length >= 2 && t.includes(nm);
    out.push({ ok: !realName, label: '페르소나 이름 없음', note: realName ? `"${nm}" 대신 {{user}}를 써야 해요` : '' });
    const rc = countRules(t);
    out.push({ ok: rc.rules <= 12, label: `규칙 약 ${rc.rules}개`, note: rc.rules <= 12 ? '시키거나 막는 문장 수' : '많으면 AI가 몇 개는 놓쳐요. 8개 안팎이 좋아요. 검수하기가 겹치는 규칙을 합쳐 줘요' });
    out.push({ ok: !rc.lone.length, label: rc.lone.length ? `대안 없는 금지 ${rc.lone.length}개` : '대안 없는 금지 없음', note: rc.lone.length ? `대신 할 행동을 적어 주세요: ${truncate(rc.lone[0], 60)}` : '' });
    if (rc.caps > 1) out.push({ ok: false, label: `대문자 강조 ${rc.caps}번`, note: 'MUST·NEVER 같은 강조가 많으면 그 규칙만 지나치게 지켜요. 보통 글씨로 써도 돼요' });
    if (targetTok && tok) {
        const r = tok / targetTok;
        out.push({ ok: r >= 0.6 && r <= 1.5, label: `길이 ${tok.toLocaleString()} 토큰`, note: `목표 약 ${targetTok.toLocaleString()} 토큰` });
    }
    return out;
}
// ---------------------------------------------------------------------------
// 캐해 방향 (v4.17.0): before writing, the AI reads the checked facts three different ways and the creator picks one.
// Models drift to the safest, most average reading; asking for several and letting a person choose avoids that.
// A direction is an angle on the same facts, never a new fact and never the only side of the character.
// ---------------------------------------------------------------------------

/** How well the AI says it knows the character: high | medium | low | '' (not answered). */
function familiarity(raw) {
    const m = pickTag(raw, 'familiar').toLowerCase().match(/high|medium|low/);
    return m ? m[0] : '';
}

/** A warning when the AI itself says it does not know the character well; which version it followed. */
function familiarNote(x) {
    const ver = x?.version ? `<p class="bt-note">${ico('book-open')} AI가 따른 작품·판본: <b>${escapeHtml(x.version)}</b>. 다르면 위의 <b>작품·판본</b> 칸에 적고 다시 만들어 주세요.</p>` : '';
    if (x?.familiar === 'low') return `<p class="bt-apply-warn">${ico('triangle-exclamation')} AI가 이 캐릭터를 <b>잘 모른다</b>고 했어요. <b>AI 지식</b> 내용은 틀릴 수 있으니 원작 자료를 넣고 다시 만드는 게 좋아요.</p>${ver}`;
    if (x?.familiar === 'medium') return `<p class="bt-note">${ico('circle-info')} AI가 이 캐릭터를 <b>조금</b> 안다고 했어요. <b>AI 지식</b> 내용은 원작과 맞는지 확인해 주세요.</p>${ver}`;
    return ver;
}

const DIR_FIELDS = [['core', '핵심', 'what drives them'], ['tension', '긴장', 'tension with {{user}}'], ['scenes', '이런 장면', 'ordinary scenes'], ['balance', '반대쪽 면', 'the side that keeps it human']];

function parseDirections(raw) {
    return [...String(raw || '').matchAll(/<dir>([\s\S]*?)<\/dir>/gi)].map(m => ({
        title: truncate(pickTag(m[1], 'title').replace(/\s+/g, ' '), 60),
        ...Object.fromEntries(DIR_FIELDS.map(([k]) => [k, k === 'scenes' ? tagLines(m[1], k).join('\n') : pickTag(m[1], k)])),
        basis: tagLines(m[1], 'basis').join('\n'),
    })).filter(d => d.title && d.core).slice(0, 3);
}

/** The direction the creator picked, as a prompt block ('' when none is picked). */
function chosenDirectionBlock(cd) {
    const d = arr(cd?.caehDir?.list)[cd?.caehDir?.pick ?? -1];
    if (!d) return '';
    return `CHOSEN CHARACTER READING (the creator picked it — let it decide what to emphasize, which scenes to show and where the friction is). It is an angle, not a new fact and not the only side: the balance line must stay visible too.\n- ${d.title}\n${DIR_FIELDS.filter(([k]) => d[k]).map(([k, , en]) => `- ${en}: ${truncate(d[k], 900).replace(/\n/g, ' / ')}`).join('\n')}`;
}

let dirView = null; // { avatar, dir: { list, pick, time } }

async function fillDirection(char) {
    if (dirView?.avatar !== char?.avatar) {
        const cd = char ? await loadCharData(char) : null;
        if (getCurrentCharacter()?.avatar !== char?.avatar) return;
        dirView = arr(cd?.caehDir?.list).length ? { avatar: char.avatar, dir: cd.caehDir } : null;
    }
    renderDirection();
}

async function saveDirection() {
    const v = dirView; // the one being saved, even if another character opens while this waits
    if (!v) return;
    const char = { avatar: v.avatar };
    const cd = await loadCharData(char);
    cd.caehDir = v.dir;
    await saveCharData(char, cd, { hand: ['caehDir'] });
}

function renderDirection() {
    const el = $id('build_dir');
    if (!el || buildProgress?.where === 'build_dir') return;
    const d = dirView?.avatar === getCurrentCharacter()?.avatar ? dirView?.dir : null;
    if (!d) { el.innerHTML = ''; return; }
    const none = !(d.pick >= 0);
    const v = buildFactsView?.avatar === dirView.avatar ? buildFactsView : null;
    const stale = !!(d.key && v && d.key !== hashText(factsForWriter(v.facts.rows)));
    el.innerHTML = `
      <section class="bt-card bt-dirs">
        <div class="bt-diet-head"><h4>${ico('masks-theater')} 캐해 방향</h4><span class="bt-diet-tok">${none ? '안 고름' : '<b>고름</b>'}</span></div>
        <p class="bt-note">같은 사실을 세 가지로 읽은 거예요. 마음에 드는 걸 고르면 Description 쓰기·고치기가 그 방향으로 가요. 글은 직접 고쳐도 되고, 안 골라도 돼요.</p>
        ${stale ? `<p class="bt-apply-warn">${ico('triangle-exclamation')} 이 방향을 만든 뒤 사실표가 바뀌었어요. 어긋난 내용이 없는지 보고, 있으면 고치거나 <b>다른 방향 3개</b>를 눌러 주세요.</p>` : ''}
        <div class="bt-stack" role="radiogroup" aria-label="캐해 방향">
          ${d.list.map((x, i) => `<article class="bt-dir${d.pick === i ? ' on' : ''}">
            <label class="bt-dir-pick"><input type="radio" name="bt_dir" value="${i}"${d.pick === i ? ' checked' : ''}><b>${escapeHtml(x.title)}</b></label>
            ${DIR_FIELDS.map(([k, label]) => `<label class="bt-dir-f"><span>${label}</span><textarea class="bt-input" rows="${k === 'scenes' ? 4 : 2}" data-i="${i}" data-k="${k}">${escapeHtml(x[k])}</textarea></label>`).join('')}
            ${x.basis ? `<details class="bt-disclosure bt-disclosure-sm"><summary><span>근거로 쓴 사실</span>${ico('chevron-down')}</summary>${renderList(x.basis.split('\n'))}</details>` : ''}
          </article>`).join('')}
          <label class="bt-dir-pick"><input type="radio" name="bt_dir" value="-1"${none ? ' checked' : ''}><span>방향 없이 쓰기</span></label>
        </div>
        <div class="bt-actions bt-actions-end"><button type="button" class="bt-btn bt-btn-sm" id="bt_dir_again">${ico('rotate-right')}<span>다른 방향 3개</span></button></div>
      </section>`;
    el.querySelectorAll('input[name="bt_dir"]').forEach(r => r.addEventListener('change', () => { d.pick = Number(r.value); renderDirection(); saveDirection(); }));
    el.querySelectorAll('textarea[data-k]').forEach(t => t.addEventListener('change', () => { d.list[Number(t.dataset.i)][t.dataset.k] = t.value.trim(); saveDirection(); }));
    $id('dir_again').addEventListener('click', () => runDirections());
}

async function runDirections() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    const v = buildFactsView;
    if (!char || !v || v.avatar !== char.avatar) { toastr.warning('먼저 “사실표 만들기”를 눌러 주세요'); return; }
    if (factSaveTimer) await saveFactsNow();
    const facts = factsForWriter(v.facts.rows);
    if (!facts.trim()) { toastr.warning('사실표에서 넣을 줄을 체크해 주세요'); return; }
    const old = dirView?.avatar === char.avatar ? arr(dirView.dir.list) : [];
    if (running) return; // a second tap got here first while this one was preparing
    running = true;
    stopRequested = false;
    updateRunState();
    startBuildProgress('캐해 방향 찾는 중', ['사실표를 세 가지로 읽기'], 'build_dirmake', 'build_dir');
    setBuildStep(0);
    try {
        const cd = await loadCharData(char);
        const system = withCustom([
            'You help the creator of a fan-made roleplay bot find an interesting and TRUE reading of an existing character.',
            'Propose exactly 3 readings of the SAME facts. They must disagree about what matters most in this person: different want, different friction with {{user}}, different everyday scenes. Three wordings of one idea is a failure, and so is the first reading everybody would write.',
            'Every reading must rest on lines of the fact sheet: name them in <basis>. Do not add events, relationships, trauma or habits the sheet lacks. No fan memes unless the sheet has them.',
            'core: what the character wants, and what they do instead of admitting it. tension: what about {{user}} gets under their skin, what {{user}} has to earn, what stays unresolved. scenes: 3 ORDINARY moments (a meal, a late reply, a small favor), each "when X → does Y, not the expected Z". balance: the side that contradicts this reading and keeps the person whole: what brings it out and how it looks when it does.',
            'Specific and playable, no adjective lists, no summary of growth. Never decide {{user}}\'s feelings, words or actions. Keep faults at canon strength: do not make the character nicer. When a fault is scheming, selfish or evasive, show the method, not just anger.',
            BUILD_DEPTH_RULE, funStyleBlock(), caehGuide(cd), botTypeGuide(cd), macroNameRule(),
            'Write in natural, plain Korean. Output format (no markdown fences), three times:',
            '<dir>', '<title>short name of the reading</title>', '<core>1-2 sentences</core>', '<tension>1-2 sentences</tension>', '<scenes>', '- one line each', '</scenes>', '<balance>1 sentence</balance>', '<basis>', '- the fact lines it rests on', '</basis>', '</dir>',
        ].filter(Boolean).join('\n'), 'diet');
        const prompt = [`[Character: ${char.name}]`, timePointBlock(cd), `[Fact sheet — checked by the creator]\n${facts}`,
            old.length ? `[Readings already shown — propose different ones]\n${old.map(x => `- ${x.title}: ${x.core}`).join('\n')}` : '', 'Now write the 3 readings.'].filter(Boolean).join('\n\n');
        const raw = await requestTagged({ system, prompt, maxTokens: 5000, isCut: (x) => parseDirections(stripReasoning(String(x || ''))).length < 3, label: '🎭 봇 만들기 · 캐해 방향 찾는 중…' });
        if (stopRequested) throw new Error('중단됨');
        const list = parseDirections(raw);
        if (!list.length) throw new Error('캐해 방향 결과가 비어 있어요');
        if (getCurrentCharacter()?.avatar !== char.avatar) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
        dirView = { avatar: char.avatar, dir: { list, pick: -1, time: Date.now(), key: hashText(facts) } };
        await saveDirection();
        endBuildProgress();
        renderDirection();
        setStatus(`✅ 캐해 방향 ${list.length}개를 찾았어요 — 하나 고르고 “이대로 Description 쓰기”를 눌러요`);
        scrollPanelTo($id('build_dir'));
    } catch (e) {
        buildFail(e, '캐해 방향 찾기 실패', runDirections, 'build_dir', renderDirection);
    } finally {
        endBuildProgress();
        running = false;
        updateRunState();
    }
}
// ---------------------------------------------------------------------------
// 로어북 만들기 (v4.17.0): a draft lorebook from the fact sheet, the Description and what the AI knows about the work.
// The AI sorts entries into 상시 / 키워드; the extension itself tests every keyword against sample sentences.
// Nothing is added to a lorebook until the creator presses the button; existing entries are never changed.
// ---------------------------------------------------------------------------

const LORE_LANGS = { ko: '한국어', en: '영어', ja: '일본어', zh: '중국어' };
const LORE_LANG_EN = { ko: 'Korean', en: 'English', ja: 'Japanese', zh: 'Chinese (simplified, plus traditional when it differs)' };
const LORE_TEXT_LANGS = { ref: 'Description과 같은 언어', ko: '한국어', en: '영어' };
const LORE_SOURCES = [['sheet', '사실표·원작 자료'], ['desc', '지금 Description'], ['ai', 'AI가 아는 원작']];
const LORE_SRC_LABEL = { sheet: '자료', desc: 'Description', ai: 'AI 지식' };
const LORE_MAX = 15;
const LORE_MAX_CONSTANT = 3;
const LORE_KEYS_PER_LANG = 12;
const LORE_SCRIPT = { ko: /[가-힣]/, ja: /[぀-ヿ㐀-鿿]/, zh: /^(?![\s\S]*[぀-ヿ])[\s\S]*[㐀-鿿]/, en: /[A-Za-z]/ };
// words that come up in almost any chat: as plain keywords they would fire all the time
const LORE_COMMON = new Set('학교 친구 가족 엄마 아빠 형 누나 오빠 언니 동생 선생님 집 방 사람 오늘 내일 어제 지금 밥 물 말 손 눈 너 나 우리 그 저 이 그녀 그는 여자 남자 사랑 마음 생각 시간 school friend family home house room people today love time you me him her she he the and food water hand eyes 学校 友達 家族 先生 今日 私 君 僕 俺 人 家 朋友 老师 今天 我 你 他 她'.split(' '));

// --- keywords ---

/** Splits a keyword line. Commas separate plain keywords but stay inside /regex/. */
function splitLoreKeys(text) {
    const out = [];
    for (const raw of String(text || '').split('\n')) {
        let line = raw.trim().replace(/^[-*•·]\s+/, '');
        while (line) {
            const rx = line[0] === '/' ? line.match(/^\/(?:\\.|[^\\])+?\/[a-z]*(?=\s*(?:,|$))/i) : null;
            const tok = rx ? rx[0] : line.split(/[,，、]/)[0];
            if (tok.trim()) out.push(tok.trim());
            line = line.slice(tok.length).replace(/^\s*[,，、]?\s*/, '');
        }
    }
    return [...new Set(out)];
}

/** Checks one keyword the way SillyTavern will read it. Returns { key } (maybe adjusted) or { why }. */
function checkLoreKey(key, { charName = '', userName = '' } = {}) {
    let k = String(key || '').trim();
    if (/\{\{(?:user|char)\}\}/i.test(k)) return { why: '유저·캐릭터 이름은 매번 나와서 늘 켜져요' };
    if (k[0] === '/' && k.length > 1) {
        const m = k.match(/^\/([\s\S]+)\/([a-z]*)$/i);
        if (!m) return { why: '정규식 끝의 / 가 없어요' };
        const body = m[1];
        if (/(^|[^\\])\//.test(body)) return { why: '정규식 안의 / 앞에 \\ 가 없어서 실리태번이 못 읽어요' };
        if (/[^gimsuy]/.test(m[2])) return { why: `정규식 옵션 "${m[2]}"은 실리태번이 못 읽어요` };
        if (k.length > 300) return { why: '정규식이 너무 길어요' };
        if (/\((?:[^()\\]|\\.)*(?:[+*}]|\|)(?:[^()\\]|\\.)*\)(?:[+*]|\{\d+,)/.test(body) || (body.match(/(?:\.|\\[wsdWSD]|\])[+*]/g) || []).length > 2) return { why: '채팅이 길면 느려질 수 있는 정규식이에요' };
        if (/\\b(?=[^\x00-\x7f])|[^\x00-\x7f]\\b/.test(body)) return { why: '\\b는 영어에만 통해요. 한글·일본어·중국어 옆에서는 안 켜져요' };
        k = `/${body}/${[...new Set(m[2].replace(/[gy]/g, ''))].join('')}`; // g/y would make a match depend on the previous one
        const rx = parseRegexKey(k);
        if (!rx?.re) return { why: '정규식 문법이 틀렸어요' };
        if (rx.re.test('')) return { why: '아무 글에나 켜지는 정규식이에요' };
    } else {
        if ([...k].length < 2) return { why: '한 글자는 다른 낱말 속에서도 켜져요' };
        if (LORE_COMMON.has(k.toLowerCase())) return { why: '너무 흔한 말이라 자주 켜져요' };
        if (/^[A-Za-z]{2,4}$/.test(k)) k = `/\\b${k}\\b/i`; // "Al" must not fire inside "also"
    }
    // the scan text puts the speaker's name in front of every message
    for (const [name, who] of [[charName, '캐릭터'], [userName, '유저']]) {
        if (name && keyMatches(k, `\x01${name}: `, { wholeWords: false, caseSensitive: false })) return { why: `${who} 이름에 걸려서 늘 켜져요` };
    }
    return { key: k };
}

/** Does the key fire on this sentence, written by anyone? */
function loreKeyFires(key, sentence) {
    return [`\x01${sentence}`, `\x01이름: ${sentence}`].some(t => keyMatches(key, t, { wholeWords: false, caseSensitive: false }));
}

function loreScripts(text) {
    const t = String(text || '').replace(/\\[a-zA-Z]/g, '').replace(/^\/|\/[a-z]*$/g, '');
    return Object.keys(LORE_SCRIPT).filter(l => LORE_SCRIPT[l].test(t));
}

/** Tests all keys of an entry: { keys, dropped: [{key, why}] }. */
function testLoreKeys(list, { fire = [], nofire = [], charName = '', userName = '' } = {}) {
    const keys = []; const dropped = [];
    for (const raw of arr(list)) {
        const r = checkLoreKey(raw, { charName, userName });
        if (r.why) { dropped.push({ key: raw, why: r.why }); continue; }
        const bad = arr(nofire).find(x => loreKeyFires(r.key, x));
        if (bad) { dropped.push({ key: raw, why: `켜지면 안 될 문장에서 켜져요: “${truncate(bad, 60)}”` }); continue; }
        if (r.key[0] === '/' && raw[0] === '/') {
            const langs = loreScripts(r.key);
            const same = arr(fire).filter(x => loreScripts(x).some(l => langs.includes(l)));
            if (same.length && !same.some(x => loreKeyFires(r.key, x))) { dropped.push({ key: raw, why: '켜져야 할 문장에서 안 켜져요' }); continue; }
        }
        if (!keys.includes(r.key)) keys.push(r.key);
    }
    return { keys, dropped };
}

/** Reads the AI's answer. Only complete entries count; extra 상시 entries become keyword entries. */
function parseLoreDraft(raw, langs, names = {}) {
    const lines = (t, tag) => pickTag(t, tag).split('\n').map(x => x.trim().replace(/^[-*•·]\s+/, '')).filter(x => x && !/^(없음|none|n\/a|-)$/i.test(x));
    let constants = 0;
    return [...String(raw || '').matchAll(/<entry>([\s\S]*?)<\/entry>/gi)].slice(0, LORE_MAX).map((m, i) => {
        const t = m[1];
        const content = pickTag(t, 'content');
        const name = truncate(pickTag(t, 'name').replace(/\s+/g, ' '), 80);
        if (!name || !content) return null;
        const fire = lines(t, 'fire').slice(0, 8);
        const nofire = lines(t, 'nofire').slice(0, 8);
        const picked = langs.flatMap(l => splitLoreKeys(pickTag(t, `keys_${l}`)).slice(0, LORE_KEYS_PER_LANG));
        const { keys, dropped } = testLoreKeys([...new Set(picked)], { fire, nofire, ...names });
        const want = /constant|상시/i.test(pickTag(t, 'type'));
        const constant = want && constants < LORE_MAX_CONSTANT;
        if (constant) constants++;
        const src = pickTag(t, 'src').toLowerCase();
        return {
            id: i + 1, name, constant, demoted: want && !constant, why: truncate(pickTag(t, 'why'), 200),
            src: /ai/.test(src) ? 'ai' : /desc/.test(src) ? 'desc' : 'sheet',
            keys, dropped, fire, nofire, ask: lines(t, 'ask').slice(0, 3), content, on: constant || keys.length > 0,
        };
    }).filter(Boolean);
}

/** What the creator should look at in an entry as it stands now. */
function loreEntryNotes(e, langs, names = {}, conflicts = []) {
    const out = [];
    if (e.applied && e.stale) out.push('로어북에 넣은 뒤에 고쳤어요. 로어북에는 고치기 전 내용이 들어 있어요. 적용 기록에서 되돌리면 다시 넣을 수 있어요');
    const { dropped } = testLoreKeys(e.keys, { fire: e.fire, nofire: e.nofire, ...names });
    for (const d of dropped) out.push(`<code>${escapeHtml(d.key)}</code> ${escapeHtml(d.why)}`);
    if (!e.keys.length && !e.constant) out.push('키워드가 없어서 켜질 수 없어요');
    if (e.keys.length) {
        const miss = arr(langs).filter(l => !e.keys.some(k => loreScripts(k).includes(l)));
        if (miss.length) out.push(`${miss.map(l => LORE_LANGS[l]).join('·')} 키워드가 없어요`);
        const silent = arr(e.fire).filter(x => loreScripts(x).some(l => arr(langs).includes(l)) && !e.keys.some(k => loreKeyFires(k, x)));
        if (silent.length) out.push(`이 문장에서 안 켜져요: “${escapeHtml(truncate(silent[0], 60))}”`);
    }
    if (conflicts.length) out.push(`연결된 로어북에 같은 키워드가 있어요: ${escapeHtml(conflicts.slice(0, 3).join(', '))}`);
    return out;
}

/** The options every new entry gets, whether added to a lorebook or saved as a file. */
function loreEntryOptions(e) {
    return { constant: !!e.constant, matchWholeWords: false, caseSensitive: false, preventRecursion: true };
}

/** A lorebook file SillyTavern can import. */
function loreFile(entries) {
    const base = {
        keysecondary: [], vectorized: false, selective: true, selectiveLogic: 0, addMemo: true, order: 100, position: 0, disable: false,
        ignoreBudget: false, excludeRecursion: false, matchPersonaDescription: false, matchCharacterDescription: false, matchCharacterPersonality: false,
        matchCharacterDepthPrompt: false, matchScenario: false, matchCreatorNotes: false, delayUntilRecursion: 0, probability: 100, useProbability: true,
        depth: 4, outletName: '', group: '', groupOverride: false, groupWeight: 100, scanDepth: null, useGroupScoring: null, automationId: '', role: 0,
        sticky: null, cooldown: null, delay: null, triggers: [],
    };
    return { entries: Object.fromEntries(arr(entries).map((e, i) => [i, { uid: i, key: [...e.keys], comment: e.name, content: e.content, ...structuredClone(base), ...loreEntryOptions(e), displayIndex: i }])) };
}

// --- screen ---

let loreView = null; // { avatar, set: { entries, langs, familiar, version, time }, world, conflicts }
let loreSaveTimer = 0;

function loreMakerHtml() {
    const box = (v, label, attr) => `<label class="bt-fixcheck"><input type="checkbox" value="${v}" ${attr}><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span><span>${label}</span></label>`;
    return `
      <section class="bt-card" id="bt_blore_card">
        ${cardHead('Lorebook', '로어북 만들기', '사실표·Description·AI가 아는 원작 지식으로 로어북 초안을 만들어요. <b>상시</b>(늘 켜짐)와 <b>키워드</b>(그 말이 나올 때만)는 AI가 나누고, 직접 바꿀 수 있어요.')}
        <div class="bt-field"><span class="bt-field-label">무엇으로 만들까요</span><div class="bt-build-sources" id="bt_blore_src">${LORE_SOURCES.map(([k, l]) => box(k, l, '')).join('')}</div></div>
        <div class="bt-field"><span class="bt-field-label">키워드 언어 <span class="bt-field-hint">여러 개 골라도 돼요</span></span><div class="bt-build-sources" id="bt_blore_langs">${Object.entries(LORE_LANGS).map(([k, l]) => box(k, l, '')).join('')}</div></div>
        ${field('내용 언어', `<select id="bt_blore_text" class="bt-input">${Object.entries(LORE_TEXT_LANGS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>`, 'AI가 읽는 본문')}
        <div class="bt-actions"><button type="button" id="bt_blore_run" class="bt-btn bt-btn-primary bt-btn-wide">${ico('book-atlas')}<span>로어북 만들기</span></button></div>
        <p class="bt-note">AI를 1번 불러요. 자료만큼만 최대 ${LORE_MAX}개를 만들어요. 헷갈리는 말만 정규식으로 쓰고, 키워드는 예시 문장에 넣어 확장이 직접 시험해요. 이미 있는 로어북 항목은 건드리지 않아요.</p>
      </section>
      <div id="bt_blore_prog" class="bt-result"></div>
      <div id="bt_blore_result" class="bt-result"></div>`;
}

const loreChecked = (id) => [...document.querySelectorAll(`#bt_${id} input:checked`)].map(x => x.value);
const loreNames = () => ({ charName: String(getCurrentCharacter()?.name || ''), userName: String(ctx().name1 || '') });

async function fillLoreMaker(char) {
    if (!$id('blore_card')) return;
    const s = getSettings();
    const langs = arr(s.loreKeyLangs).filter(l => LORE_LANGS[l]);
    document.querySelectorAll('#bt_blore_langs input').forEach(cb => { cb.checked = (langs.length ? langs : ['ko', 'en']).includes(cb.value); });
    document.querySelectorAll('#bt_blore_src input').forEach(cb => { cb.checked = cb.value !== 'ai' || s.buildKnow !== false; });
    $id('blore_text').value = LORE_TEXT_LANGS[s.loreTextLang] ? s.loreTextLang : 'ref';
    if (loreView?.avatar !== char?.avatar) {
        await flushLoreSave();
        loreView = null;
        if (buildProgress?.where !== 'blore_prog') $id('blore_prog').innerHTML = '';
        const cd = char ? await loadCharData(char) : null;
        if (arr(cd?.buildLoreSet?.entries).length) {
            loreView = { avatar: char.avatar, set: cd.buildLoreSet, conflicts: [] };
            markLoreApplied(cd);
            await findLoreConflicts(char);
        }
    }
    renderLoreSet();
}

function saveLoreSoon() {
    clearTimeout(loreSaveTimer);
    loreSaveTimer = setTimeout(flushLoreSave, 500);
}

/** Saves the draft. Written to the character it belongs to, even when another one was opened meanwhile. */
async function flushLoreSave() {
    const pending = loreSaveTimer;
    clearTimeout(loreSaveTimer);
    loreSaveTimer = 0;
    const v = loreView;
    if (!pending || !v) return;
    const char = { avatar: v.avatar };
    const cd = await loadCharData(char);
    cd.buildLoreSet = v.set;
    await saveCharData(char, cd, { hand: ['buildLoreSet'] });
}

/** "넣었어요" follows 적용 기록: undone entries can be added again. */
function markLoreApplied(cd) {
    if (!loreView) return;
    const live = new Set(arr(cd?.applyLog).filter(x => !x.undone).map(x => x.id));
    const undone = new Set(arr(cd?.applyLog).filter(x => x.undone).map(x => x.id));
    for (const e of loreView.set.entries) {
        e.applied = !!e.logId && (live.has(e.logId) || (e.applied && !undone.has(e.logId)));
        if (!e.applied) delete e.stale;
    }
}

function syncLoreApplied(cd) {
    if (!loreView || loreView.avatar !== getCurrentCharacter()?.avatar) return;
    const was = JSON.stringify(loreView.set.entries.map(e => !!e.applied));
    markLoreApplied(cd);
    if (was !== JSON.stringify(loreView.set.entries.map(e => !!e.applied))) renderLoreSet();
}

async function findLoreConflicts(char) {
    const v = loreView;
    if (!v) return;
    const world = await resolveCharWorld(char).catch(() => '');
    const data = world ? await loadWorld(world).catch(() => null) : null;
    if (loreView !== v) return;
    v.world = world;
    v.conflicts = loreKeyConflicts(v.set.entries.map(e => (e.applied ? { keys: [] } : e)), data?.entries);
}

function loreItemNotesHtml(e, i) {
    const notes = loreEntryNotes(e, loreView.set.langs, loreNames(), arr(loreView.conflicts?.[i]));
    return notes.length ? `<div class="bt-build-flag warn"><b>${ico('triangle-exclamation')} 확인할 것</b><ul class="bt-list">${notes.map(n => `<li>${n}</li>`).join('')}</ul></div>`
        : `<p class="bt-note bt-blore-ok">${ico('circle-check')} ${e.constant && !e.keys.length ? '상시라서 키워드 없이도 켜져요' : '키워드 시험 통과'}</p>`;
}

function renderLoreSet() {
    const el = $id('blore_result');
    if (!el) return;
    const v = loreView;
    if (!v || v.avatar !== getCurrentCharacter()?.avatar) { el.innerHTML = ''; return; }
    const list = v.set.entries;
    if (!list.length) { el.innerHTML = `<section class="bt-card">${emptyState('book-atlas', '남은 항목이 없어요. “로어북 만들기”를 다시 눌러 주세요.')}</section>`; return; }
    const hasAi = list.some(e => e.src === 'ai');
    const verdict = { ok: ['circle-check', '다시 확인해도 같았어요', ''], unsure: ['circle-question', 'AI도 확실하지 않대요', ' warn'], wrong: ['triangle-exclamation', '틀린 것 같대요', ' warn'] };
    el.innerHTML = `
      <section class="bt-card bt-blore">
        <div class="bt-diet-head"><h4>${ico('book-atlas')} 로어북 초안</h4><span class="bt-diet-tok" id="bt_blore_count"></span></div>
        ${familiarNote(v.set)}
        <p class="bt-note" id="bt_blore_tok"></p>
        <div class="bt-stack">${list.map((e, i) => `
          <article class="bt-blore-item${e.on ? '' : ' off'}" data-i="${i}">
            <div class="bt-blore-head">
              <label class="bt-fixcheck" title="넣을 항목"><input type="checkbox" data-act="on" aria-label="이 항목 넣기"${e.on ? ' checked' : ''}><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span></label>
              <input type="text" class="bt-input" data-act="name" aria-label="항목 이름" value="${escapeHtml(e.name)}">
              <button type="button" class="bt-iconbtn" data-act="del" aria-label="이 항목 지우기" title="이 항목 지우기">${ico('xmark')}</button>
            </div>
            <div class="bt-blore-tags">
              <select class="bt-input" data-act="type" aria-label="켜지는 방식"><option value="key">🟢 키워드</option><option value="constant"${e.constant ? ' selected' : ''}>🔵 상시</option></select>
              <span class="bt-tag">${LORE_SRC_LABEL[e.src] || ''}</span>${e.applied ? '<span class="bt-tag">넣었어요</span>' : ''}
            </div>
            ${e.why || e.demoted ? `<p class="bt-note">${escapeHtml(e.why)}${e.demoted ? ` (상시가 ${LORE_MAX_CONSTANT}개를 넘어서 키워드로 바꿨어요)` : ''}</p>` : ''}
            <label class="bt-dir-f"><span>키워드 <small>한 줄에 하나. /…/ 는 정규식</small></span><textarea class="bt-input bt-blore-keys" rows="${Math.min(7, Math.max(2, e.keys.length))}" data-act="keys" spellcheck="false">${escapeHtml(e.keys.join('\n'))}</textarea></label>
            <div class="bt-blore-notes">${loreItemNotesHtml(e, i)}</div>
            ${arr(e.dropped).length ? `<details class="bt-disclosure bt-disclosure-sm"><summary><span>시험에서 뺀 키워드 ${e.dropped.length}개</span>${ico('chevron-down')}</summary><ul class="bt-list">${e.dropped.map(d => `<li><code>${escapeHtml(d.key)}</code> ${escapeHtml(d.why)}</li>`).join('')}</ul></details>` : ''}
            <label class="bt-dir-f"><span>내용</span><textarea class="bt-input" rows="5" data-act="content">${escapeHtml(e.content)}</textarea></label>
            ${e.check ? `<div class="bt-build-flag${verdict[e.check.verdict][2]}"><b>${ico(verdict[e.check.verdict][0])} ${verdict[e.check.verdict][1]}</b>${e.check.note ? `<p>${escapeHtml(e.check.note)}</p>` : ''}${e.check.fixed ? `<pre class="bt-paste">${escapeHtml(e.check.fixed)}</pre><button type="button" class="bt-btn bt-btn-sm" data-act="fix">${ico('check')}<span>이 내용으로 바꾸기</span></button>` : ''}</div>` : ''}
          </article>`).join('')}</div>
        <div class="bt-actions bt-actions-end">
          ${hasAi ? `<button type="button" class="bt-btn bt-btn-sm" id="bt_blore_verify">${ico('magnifying-glass-chart')}<span>AI 지식 다시 확인</span></button>` : ''}
          <button type="button" class="bt-btn bt-btn-sm" id="bt_blore_save">${ico('download')}<span>파일로 저장</span></button>
          <button type="button" class="bt-btn bt-btn-sm bt-btn-primary" id="bt_blore_apply">${ico('file-import')}<span>로어북에 넣기</span></button>
        </div>
        <p class="bt-note">${hasAi ? '<b>AI 지식 다시 확인</b>은 초안을 안 보여 주고 다시 물어본 뒤 비교해요(AI 2번). 원작 확인을 대신하지는 못해요. ' : ''}${v.world ? `<b>로어북에 넣기</b>는 연결된 “${escapeHtml(v.world)}”에 새 항목으로 추가해요. 도구 → 적용 기록에서 되돌릴 수 있어요.` : '이 캐릭터에 연결된 로어북이 없어요. <b>파일로 저장</b>한 뒤 실리태번 로어북 화면(🌐)의 가져오기로 불러오고 캐릭터에 연결하면 돼요.'}</p>
      </section>`;
    $id('blore_verify')?.addEventListener('click', runLoreVerify);
    $id('blore_save').addEventListener('click', saveLoreFile);
    $id('blore_apply').addEventListener('click', applyLoreSet);
    renderLoreCounts();
    renderBuildProgress();
}

async function renderLoreCounts() {
    const v = loreView;
    if (!v || !$id('blore_count')) return;
    const on = v.set.entries.filter(e => e.on);
    $id('blore_count').innerHTML = `넣을 항목 <b>${on.length}</b> / ${v.set.entries.length}`;
    const fixed = on.filter(e => e.constant);
    const tok = fixed.length ? await countTokens(fixed.map(e => e.content).join('\n')).catch(() => 0) : 0;
    const el = $id('blore_tok');
    if (el && loreView === v) el.innerHTML = fixed.length ? `상시 ${fixed.length}개는 답장마다 약 <b>${tok.toLocaleString()}</b> 토큰을 써요.${fixed.length > LORE_MAX_CONSTANT ? ' 상시가 많으면 정작 중요한 설정이 묻혀요.' : ''}` : '상시 항목이 없어서 평소에는 토큰을 쓰지 않아요.';
}

function bindLoreMaker() {
    $id('blore_run')?.addEventListener('click', () => runLoreMaker());
    $id('blore_langs')?.addEventListener('change', () => { getSettings().loreKeyLangs = loreChecked('blore_langs'); saveSettings(); });
    $id('blore_text')?.addEventListener('change', () => { getSettings().loreTextLang = $id('blore_text').value; saveSettings(); });
    const el = $id('blore_result');
    if (!el) return;
    const entryOf = (t) => { const box = t.closest('.bt-blore-item'); return box && loreView ? { box, i: Number(box.dataset.i), e: loreView.set.entries[Number(box.dataset.i)] } : {}; };
    const refresh = ({ box, i, e }) => { box.querySelector('.bt-blore-notes').innerHTML = loreItemNotesHtml(e, i); };
    el.addEventListener('input', (ev) => {
        const x = entryOf(ev.target);
        if (!x.e) return;
        const act = ev.target.dataset.act;
        if (x.e.applied && !x.e.stale && ['name', 'content', 'keys'].includes(act)) { x.e.stale = true; refresh(x); }
        if (act === 'name') x.e.name = ev.target.value;
        else if (act === 'content') { x.e.content = ev.target.value; delete x.e.check; }
        else if (act === 'keys') { x.e.keys = splitLoreKeys(ev.target.value); refresh(x); }
        else return;
        saveLoreSoon();
    });
    el.addEventListener('change', (ev) => {
        const x = entryOf(ev.target);
        if (!x.e) return;
        if (ev.target.dataset.act === 'on') { x.e.on = ev.target.checked; x.box.classList.toggle('off', !x.e.on); }
        else if (ev.target.dataset.act === 'type') { x.e.constant = ev.target.value === 'constant'; x.e.demoted = false; if (x.e.applied) x.e.stale = true; refresh(x); }
        else if (ev.target.dataset.act !== 'content') return;
        renderLoreCounts();
        saveLoreSoon();
    });
    el.addEventListener('click', (ev) => {
        const b = ev.target.closest('button[data-act]');
        const x = b ? entryOf(b) : {};
        if (!x.e) return;
        if (b.dataset.act === 'del') { loreView.set.entries.splice(x.i, 1); arr(loreView.conflicts).length && loreView.conflicts.splice(x.i, 1); }
        else if (b.dataset.act === 'fix') { x.e.content = x.e.check.fixed; delete x.e.check; if (x.e.applied) x.e.stale = true; }
        renderLoreSet();
        saveLoreSoon();
    });
}

// --- making ---

function loreSystem({ langs, textLang, useAi, char, cd }) {
    return withCustom([
        `You write a SillyTavern lorebook for a fan-made roleplay bot of ${char.name}. The Description already carries the core character; the lorebook adds what is only needed when it comes up.`,
        'HOW IT WORKS: an entry\'s <content> is put into the prompt when one of its keywords appears in the recent chat (keyword entry), or always (constant entry). The AI never sees the entry name or its keywords, so each content must name its subject in the first words and make sense alone.',
        `WHAT TO WRITE: people and how {{char}} treats and addresses them, places, organizations, terms, abilities, past events, objects, situations with special behavior. As many as the material supports, at most ${LORE_MAX}. Never pad, never split one topic into several, never repeat what the Description or the existing lorebook already says.`,
        'CONTENT: 2-5 dense sentences or short lines. Facts plus how they show in play: how {{char}} reacts, what they avoid saying, what it changes in the scene. Where behavior depends on the moment, write it as "when X → does Y; but not when Z" and keep the rule and its exception in the same entry. A PERSON entry says how {{char}} addresses them, what {{char}} wants from or hides from them, and one concrete way it shows. Hostile or scheming people: give their aim and method, not just "cruel". A PLACE or OBJECT entry gives something to do or notice there, not an encyclopedia line. Never decide {{user}}\'s feelings, words or actions. No sexual content. Keep faults and hostility at canon strength.',
        `TYPE — decide for each entry: "constant" only when the AI would play almost ANY scene wrong without it (a world rule, a permanent condition, the current era) and the Description does not say it; at most ${LORE_MAX_CONSTANT}, often zero. Everything else is "keyword". Irrelevant text in every reply makes replies worse. <why>: one short Korean line for the choice.`,
        `KEYWORDS — languages: ${langs.map(l => LORE_LANG_EN[l]).join(', ')}. For each of these languages give what people really type in chat: official name, common short name, nickname, how {{char}} calls them, usual spelling variants. At most ${LORE_KEYS_PER_LANG} per language, one per line. Give keywords for constant entries too. Never use ${char.name}'s own name, {{user}}, {{char}}, single characters or everyday words that come up in any chat.`,
        'Use a REGEX only when a plain word would also fire inside other words or in another meaning; otherwise a plain word. Format /pattern/ or /pattern/i, escape every slash inside as \\/. Korean attaches particles, so block wrong continuations with lookaround, e.g. /그림(?!자)/ (picture, not shadow) or /(?<![가-힣])샘(?=[^가-힣]|$|이|은|을|아)/. \\b works for Latin letters only, e.g. /\\b(Sam|Sammy)\\b/i. Do not use ^ or $ as anchors, nested repeats, or the g flag.',
        'TEST SENTENCES: <fire> = one natural chat line per keyword language that must switch the entry on. <nofire> = 1-3 lines with a similar-looking word that must NOT (required when there is a regex). They are run by a program, so write them exactly as people type.',
        useAi ? 'SOURCES: the given material first. You may add canon you know yourself, only when you are confident; mark such an entry <src>ai</src> and give in <ask> 1-3 neutral questions that would check its facts without revealing the answer. Leave out what you are unsure of. Never mix versions of the work (comic / film / anime / game); follow the version named.'
            : 'SOURCES: ONLY the given material. Add nothing from your own memory.',
        '<src>: "sheet" (fact sheet or reference), "desc" (the Description), or "ai". Lines the creator rejected are wrong or unwanted: never use them. Fan interpretation only where the sheet has it, and say so in the content.',
        'If a story timepoint is given, nothing after it has happened.',
        caehGuide(cd), chosenDirectionBlock(cd), botTypeGuide(cd), NO_SHIP_RULE, macroNameRule(),
        `LANGUAGE: <content> in ${textLang}. <name>, <why> and <ask> in Korean.`,
        'Output format (no markdown fences, no JSON):',
        useAi ? '<familiar>high | medium | low — how well you really know this character</familiar>\n<version>the work and version you followed (Korean, one line)</version>' : '',
        `<lore>\n<entry>\n<name></name>\n<type>keyword | constant</type>\n<why></why>\n<src></src>\n${langs.map(l => `<keys_${l}>\none per line\n</keys_${l}>`).join('\n')}\n<fire>\none per line\n</fire>\n<nofire>\none per line\n</nofire>\n${useAi ? '<ask>\none per line\n</ask>\n' : ''}<content>\n</content>\n</entry>\n</lore>`,
    ].filter(Boolean).join('\n'), 'diet');
}

async function runLoreMaker() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const langs = loreChecked('blore_langs');
    const src = loreChecked('blore_src');
    if (!langs.length) { toastr.warning('키워드 언어를 하나 이상 골라 주세요'); return; }
    if (!src.length) { toastr.warning('무엇으로 만들지 하나 이상 골라 주세요'); return; }
    if (factSaveTimer) await saveFactsNow();
    await saveSourceFromUI(false);
    await saveDirection();
    await flushLoreSave();
    const s = getSettings();
    const cd = await loadCharData(char);
    const facts = src.includes('sheet') && cd.buildFacts?.v === FACTS_VERSION ? arr(cd.buildFacts.rows) : [];
    const sheet = factsForWriter(facts);
    const refText = src.includes('sheet') ? String(cd.refText || '').trim() : '';
    const made = buildResult?.avatar === char.avatar ? (buildResult.view === 'fixed' && buildResult.review?.fixed) || buildResult.text : '';
    const desc = src.includes('desc') ? String(made || cardFieldsNow(char)?.description || '').trim() : '';
    const useAi = src.includes('ai');
    if (!sheet.trim() && !refText && !desc && !useAi) { toastr.warning('고른 자료가 비어 있어요. 원작 자료나 Description을 넣거나, “AI가 아는 원작”을 체크해 주세요.'); return; }
    if (loreView?.avatar === char.avatar && loreView.set.entries.length && ctx().callGenericPopup) {
        const c = ctx();
        const r = await c.callGenericPopup('지금 로어북 초안이 새 초안으로 바뀌어요. 이미 로어북에 넣은 항목은 그대로 남아요. 계속할까요?', c.POPUP_TYPE.CONFIRM);
        if (r !== c.POPUP_RESULT.AFFIRMATIVE && r !== true && r !== 1) return;
    }
    if (running) return; // a second tap got here first while this one was preparing
    running = true;
    stopRequested = false;
    updateRunState();
    startBuildProgress('로어북 만드는 중', ['항목 쓰기', '키워드 시험하기'], 'blore_run', 'blore_prog');
    setBuildStep(0);
    try {
        const world = await resolveCharWorld(char).catch(() => '');
        const have = world ? Object.values((await loadWorld(world).catch(() => null))?.entries || {}).map(e => e.comment || arr(e.key).slice(0, 3).join(', ')).filter(Boolean) : [];
        const lang = s.loreTextLang === 'ref' ? textLanguage(desc || cardFieldsNow(char)?.description || '가') : LORE_LANGS[s.loreTextLang];
        const prompt = [
            `[Character: ${char.name}]`,
            cd.workTitle ? `[Work and version, named by the creator]\n${cd.workTitle}` : '',
            timePointBlock(cd),
            cd.authorNote ? `[Creator's note — overrides canon]\n${truncate(cd.authorNote, 3000)}` : '',
            sheet.trim() ? `[Fact sheet — checked by the creator]\n${sheet}` : '',
            facts.some(r => !r.on) ? `[Lines the creator rejected — never use]\n${facts.filter(r => !r.on).map(r => `- ${r.text}`).join('\n')}` : '',
            refText ? `${sheet.trim() ? '[Reference material — use it for the people, places, terms and events the fact sheet leaves out. The sheet wins when they differ. Wikis mix in fan jokes and memes: leave those out]' : '[Reference material]'}\n${truncate(refText, Number(s.refMaxChars) || 15000)}` : '',
            desc ? `[Description of this bot — do not repeat what it already says in full]\n${truncate(desc, 9000)}` : '',
            have.length ? `[Topics already in the linked lorebook — skip them]\n${truncate(have.map(x => `- ${x}`).join('\n'), 3000)}` : '',
            'Now write the lorebook.',
        ].filter(Boolean).join('\n\n');
        const raw = await requestTagged({ system: loreSystem({ langs, textLang: { 영어: 'English (proper nouns: Korean spelling in parentheses at the first mention)', 일본어: 'Japanese', 중국어: 'Chinese' }[lang] || 'Korean', useAi, char, cd }), prompt, maxTokens: 12000, lastTag: 'lore', label: '📚 봇 만들기 · 로어북 만드는 중…' });
        if (stopRequested) throw new Error('중단됨');
        setBuildStep(1);
        const entries = parseLoreDraft(raw, langs, loreNames());
        if (!entries.length) throw new Error('로어북 결과가 비어 있어요');
        if (getCurrentCharacter()?.avatar !== char.avatar) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
        loreView = { avatar: char.avatar, set: { entries, langs, familiar: useAi ? familiarity(raw) : '', version: useAi ? truncate(pickTag(raw, 'version'), 120) : '', time: Date.now() }, conflicts: [] };
        saveLoreSoon();
        await flushLoreSave();
        await findLoreConflicts(char);
        endBuildProgress();
        $id('blore_prog').innerHTML = '';
        renderLoreSet();
        const dropped = entries.reduce((n, e) => n + e.dropped.length, 0);
        setStatus(`✅ 로어북 초안 ${entries.length}개 (상시 ${entries.filter(e => e.constant).length} · 키워드 ${entries.filter(e => !e.constant).length})${dropped ? ` · 안 맞는 키워드 ${dropped}개는 뺐어요` : ''}`);
        scrollPanelTo($id('blore_result'));
    } catch (e) {
        buildFail(e, '로어북 만들기 실패', runLoreMaker, 'blore_prog', () => { $id('blore_prog').innerHTML = ''; });
    } finally {
        endBuildProgress();
        running = false;
        updateRunState();
    }
}

/** Reads the comparison: { id: { verdict, note, fixed } }. */
function parseLoreVerify(raw) {
    const out = {};
    for (const m of String(raw || '').matchAll(/<result>([\s\S]*?)<\/result>/gi)) {
        const id = Number((pickTag(m[1], 'id').match(/\d+/) || [])[0]);
        const verdict = (pickTag(m[1], 'verdict').toLowerCase().match(/ok|unsure|wrong/) || [])[0];
        if (id && verdict) out[id] = { verdict, note: truncate(pickTag(m[1], 'note'), 300), fixed: verdict === 'ok' ? '' : pickTag(m[1], 'fixed') };
    }
    return out;
}

/** Asks the check questions again WITHOUT showing the draft, then compares (Chain-of-Verification). */
async function runLoreVerify() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    const v = loreView;
    if (!char || !v || v.avatar !== char.avatar) return;
    const list = v.set.entries.filter(e => e.src === 'ai' && arr(e.ask).length);
    if (!list.length) { toastr.info('다시 물어볼 질문이 있는 AI 지식 항목이 없어요'); return; }
    running = true;
    stopRequested = false;
    updateRunState();
    startBuildProgress('AI 지식 다시 확인하는 중', ['초안 없이 다시 물어보기', '초안과 비교하기'], 'blore_verify', 'blore_prog');
    setBuildStep(0);
    try {
        const cd = await loadCharData(char);
        const about = [`[Character: ${char.name}]`, `[Work and version]\n${cd.workTitle || v.set.version || 'not given'}`, timePointBlock(cd)].filter(Boolean).join('\n\n');
        const questions = list.map(e => arr(e.ask).map((q, n) => `${e.id}-${n + 1}. ${q}`).join('\n')).join('\n');
        const answers = pickTag(await requestTagged({
            system: 'You answer factual questions about an existing work of fiction. Answer each one briefly on its own. If you do not clearly remember, answer "모름"; a wrong guess is worse. Output: <answers> one line per question, "number. answer" in Korean </answers>',
            prompt: `${about}\n\n[Questions]\n${questions}`, maxTokens: 4000, lastTag: 'answers', label: '🔎 로어북 · 초안 없이 다시 물어보는 중…',
        }), 'answers');
        if (stopRequested) throw new Error('중단됨');
        if (!answers) throw new Error('다시 확인한 답이 비어 있어요');
        setBuildStep(1);
        const got = parseLoreVerify(await requestTagged({
            system: ['You compare lorebook entries with answers that were given independently, without seeing the entries.',
                'verdict "ok": the answers support the entry. "unsure": the answer is 모름, or does not settle it. "wrong": an answer contradicts the entry.',
                'note: one short Korean line naming the exact point. fixed: for unsure/wrong, the full entry content with ONLY the doubtful claim removed or corrected, same language and style; empty when ok.',
                'Output one block per entry: <result><id>number</id><verdict></verdict><note></note><fixed></fixed></result>'].join('\n'),
            prompt: `[Entries]\n${list.map(e => `#${e.id} ${e.name}\n${e.content}`).join('\n\n')}\n\n[Questions]\n${questions}\n\n[Independent answers]\n${answers}`,
            maxTokens: 6000, isCut: (x) => Object.keys(parseLoreVerify(x)).length < list.length, label: '🔎 로어북 · 초안과 비교하는 중…',
        }));
        if (loreView !== v) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
        const n = list.filter(e => got[e.id]);
        if (!n.length) throw new Error('비교 결과가 비어 있어요');
        for (const e of n) e.check = got[e.id];
        saveLoreSoon();
        endBuildProgress();
        $id('blore_prog').innerHTML = '';
        renderLoreSet();
        const bad = n.filter(e => e.check.verdict !== 'ok').length;
        setStatus(`✅ AI 지식 ${n.length}개를 다시 확인했어요${bad ? ` — ${bad}개는 직접 확인해 주세요` : ''}`);
        scrollPanelTo($id('blore_result'));
    } catch (e) {
        buildFail(e, 'AI 지식 다시 확인 실패', runLoreVerify, 'blore_prog', () => { $id('blore_prog').innerHTML = ''; });
    } finally {
        endBuildProgress();
        running = false;
        updateRunState();
    }
}

// --- adding / saving ---

/** Ticked entries that can work: a name, a content, and a keyword unless 상시. */
function usableLore(list) {
    return arr(list).filter(e => e.on && String(e.name).trim() && String(e.content).trim() && (e.constant || e.keys.length));
}

function saveLoreFile() {
    const list = usableLore(loreView?.set.entries);
    if (!list.length) { toastr.warning('저장할 항목이 없어요. 넣을 항목을 체크해 주세요.'); return; }
    const name = String(getCurrentCharacter()?.name || '캐릭터').replace(/[\\/:*?"<>|]/g, '_');
    const url = URL.createObjectURL(new Blob([JSON.stringify(loreFile(list), null, 4)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name}_로어북.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toastr.success(`${list.length}개를 파일로 저장했어요. 실리태번 로어북 화면의 가져오기로 불러오세요.`);
}

async function applyLoreSet() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    const v = loreView;
    if (!char || !v || v.avatar !== char.avatar) return;
    const list = usableLore(v.set.entries).filter(e => !e.applied);
    if (!list.length) { toastr.info('새로 넣을 항목이 없어요. 넣을 항목을 체크했는지, 키워드가 있는지 확인해 주세요.'); return; }
    const world = await resolveCharWorld(char);
    if (!world) { toastr.warning('이 캐릭터에 연결된 로어북이 없어요. “파일로 저장”을 쓰거나, 캐릭터 편집 화면의 🌐 버튼으로 연결한 뒤 다시 눌러 주세요.'); return; }
    running = true; // no second press, no other job while entries are being added
    updateRunState();
    let n = 0;
    try {
        for (const e of list) {
            const uid = await addLoreEntry(world, { comment: e.name.trim(), keys: [...e.keys], content: e.content, extra: loreEntryOptions(e) });
            e.logId = await logApply(char, { kind: 'lore', label: `로어북: ${e.name.trim()} (봇 만들기)`, world, uid, keys: [...e.keys], after: e.content });
            e.applied = true;
            n++;
        }
        toastr.success(`로어북 “${world}”에 ${n}개를 넣었어요`);
    } catch (e) {
        btError(`로어북에 넣기 실패 (${n}개는 넣었어요): ${e.message}`);
    } finally {
        running = false;
        updateRunState();
        saveLoreSoon();
        if (loreView === v) { await findLoreConflicts(char); renderLoreSet(); }
    }
}
// ---------------------------------------------------------------------------
// 장면 시험 (v4.18.0): plays a written Description in three ordinary scenes, reads the real replies, finds why they
// came out flat, and fixes the Description. A card can look good on paper and still play dull; only replies show it.
// Causes follow studies of why models fail to show a character's other side (see README).
// ---------------------------------------------------------------------------

const TRIAL_LINES = [
    '(옆에 털썩 앉으며) 배고프다. 너 먹던 거 한 입만 줘.',
    '늦어서 미안. 설마 계속 기다린 거야?',
    '어제는 고마웠어. 너 생각보다 다정하더라.',
];
const TRIAL_KINDS = ['누구나 할 말', '반전 안 나옴', '약하게 나옴', '먼저 안 움직임', '너무 빨리 풀림', '설정 읊기', '같은 버릇 반복', '겉으로만 사나움', '말투 어긋남'];

function trialLines() {
    const own = String(getSettings().trialLines || '').split('\n').map(x => x.trim()).filter(Boolean).slice(0, 3);
    return own.length ? own : TRIAL_LINES;
}

/** Fills the macros the way a chat would; the persona is only ever called 유저 here. */
function trialSystem(text, name) {
    const fill = (t) => String(t).replace(/\{\{char\}\}/gi, name).replace(/\{\{user\}\}/gi, '유저');
    return `This is a roleplay chat. You play ${name}. Write ${name}'s next reply only: actions and spoken lines, one or two short paragraphs, in the language of 유저's message. Never write 유저's words, actions or feelings.\n\n[${name}]\n${fill(text)}`;
}

/** One reply per line, with the connection the tests use. Nothing is written to the chat. */
async function playScenes(text, name, lines, onStep) {
    const out = [];
    for (const [i, line] of lines.entries()) {
        if (stopRequested) throw new Error('중단됨');
        onStep?.(i);
        const raw = await callLLM({ system: trialSystem(text, name), prompt: `유저: ${line}`, profileId: getSettings().testProfile || '', maxTokens: 1500 });
        out.push(truncate(stripReasoning(raw), 1500));
    }
    return out;
}

function trialJudgeSystem(cd) {
    return withCustom([
        'You read real replies that a roleplay bot gave when played with the Description below, find why they are flat or off, and fix the DESCRIPTION so the next replies are more alive. You do not rewrite the replies.',
        `Name problems with these Korean labels: ${TRIAL_KINDS.map(x => `[${x}]`).join(' ')}.`,
        '[누구나 할 말] swap the name and the reply still works for ten other characters. [반전 안 나옴] the moment called for the character\'s other side and it did not show. [약하게 나옴] it showed, but far milder than the facts say. [먼저 안 움직임] only answers; starts nothing. [너무 빨리 풀림] warm, honest or settled within one reply although the facts say otherwise. [설정 읊기] recites profile facts nobody asked about. [같은 버릇 반복] the same gesture or phrase in more than one reply. [겉으로만 사나움] shouting or insults where this character would dodge, needle or scheme. [말투 어긋남] register, address or endings differ from the facts.',
        'Judge against the facts and the creator\'s direction, not your own taste. A quiet, curt or cold reply can be exactly right. If a reply is good, leave what caused it alone. Do not invent problems: no real problem means empty <issues> and <fixed>.',
        'FIX: for each problem find the line of the Description that caused it (vague, missing, buried, too mild) and change or add only that: write what brings the reaction out, how strong it is, what it looks or sounds like, and when it does not show. Do not write rules for these three scenes only; the fix must help in other scenes too. Do not add events, relationships or habits without grounds. Directives say what to do; "Never…" only for a real character break, with what to do instead. Length may grow by at most 20%. Keep the format, the language and everything that already works.',
        REVIEW_BASIS_RULE,
        BUILD_DEPTH_RULE, funStyleBlock(), caehGuide(cd), chosenDirectionBlock(cd), botTypeGuide(cd), NO_SHIP_RULE, macroNameRule(),
        'Output format (no markdown fences, Korean in the notes):',
        '<issues>', '- [label] "short quote from the reply" → what you changed in the Description', '</issues>',
        '<fixed>', 'the full corrected Description, or empty', '</fixed>',
    ].filter(Boolean).join('\n'), 'diet');
}

/** The scenes and replies, before and after the fix. '' when no trial was made. */
function trialHtml(t) {
    if (!t) return '';
    const reply = (label, text) => (text ? `<div class="bt-trial-reply"><small>${label}</small><p>${escapeHtml(text)}</p></div>` : '');
    return `<div class="bt-build-flag bt-trial"><b>${ico('masks-theater')} 장면 시험 ${t.issues.length ? `· 밋밋하거나 어긋난 곳 ${t.issues.length}개` : '· 고칠 곳을 못 찾았어요'}</b>
        ${t.issues.length ? renderList(t.issues) : '<p>그래도 재미없게 느껴지면 직접 읽어 보고 <b>추가 요청</b>에 어디가 아쉬운지 적어 다시 써 주세요.</p>'}
        ${t.lines.map((l, i) => `<details class="bt-disclosure bt-disclosure-sm"${i ? '' : ' open'}><summary><span>${escapeHtml(truncate(l, 60))}</span>${ico('chevron-down')}</summary>${reply(t.after ? '고치기 전' : '나온 답장', t.before[i])}${t.after ? reply('고친 뒤', t.after[i]) : ''}</details>`).join('')}
        <div class="bt-actions bt-actions-end">
            ${t.where === 'restyle' && t.other ? `<button type="button" class="bt-btn bt-btn-sm" data-act="trialback">${ico('rotate-left')}<span>${t.useFixed ? '시험 전 글로' : '고친 글로'}</span></button>` : ''}
            ${t.fixed && !t.after ? `<button type="button" class="bt-btn bt-btn-sm" data-act="replay">${ico('rotate-right')}<span>고친 판도 연기시켜 보기 (AI ${t.lines.length}번)</span></button>` : ''}
        </div>
    </div>`;
}

/**
 * where: 'build' (봇 만들기 result) or 'restyle' (rewritten Description).
 * replay: only play the fixed version in the same scenes, to compare.
 */
async function runTrial(where, { replay = false } = {}) {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    const build = where === 'build';
    const r = build ? buildResult : restyleResults.description;
    if (!char || !r || (build ? r.avatar : restyleAvatar) !== char.avatar) return;
    const same = () => getCurrentCharacter()?.avatar === char.avatar && (build ? buildResult : restyleResults.description) === r;
    const draw = build ? renderBuildResult : renderRestyleResults;
    const box = build ? 'build_result' : 'restyle_results';
    const lines = replay ? r.trial.lines : trialLines();
    const text = replay ? r.trial.fixed : !build ? r.rewritten : r.view === 'fixed' && r.review?.fixed ? r.review.fixed : r.text;
    running = true;
    stopRequested = false;
    updateRunState();
    startBuildProgress('장면 시험하는 중', replay ? ['고친 판으로 연기하기'] : ['평범한 장면 연기하기', '답장을 읽고 고치기'], build ? 'build_trial' : 'restyle_trial', box);
    try {
        const played = await playScenes(text, char.name, lines, (i) => setBuildStep(0, `${i + 1}/${lines.length}`));
        if (!same()) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
        if (replay) r.trial.after = played;
        else {
            setBuildStep(1);
            const cd = await loadCharData(char);
            const raw = await requestTagged({
                system: trialJudgeSystem(cd),
                prompt: [
                    `[Character: ${char.name}]`, timePointBlock(cd), characterMaterial(cd),
                    build && r.grounds ? `[What else it was written from — valid grounds]\n${r.grounds}` : '',
                    `[Description that was played]\n${text}`,
                    `[Replies it gave]\n${lines.map((l, i) => `#${i + 1} {{user}}: ${l}\n{{char}}: ${played[i]}`).join('\n\n')}`,
                    'Now find the causes and fix the Description.',
                ].filter(Boolean).join('\n\n'),
                maxTokens: Math.max(6000, Math.round((await countTokens(text).catch(() => 1000)) * 3) + 2500), lastTag: 'fixed', label: '🎭 장면 시험 · 답장을 읽고 고치는 중…',
            });
            if (stopRequested) throw new Error('중단됨');
            if (!same()) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
            if (!/<issues>|<fixed>/i.test(raw)) throw new Error('장면 시험 결과를 읽지 못했어요');
            const got = pickTag(raw, 'fixed');
            const fixed = got && !/^(없음|none|empty)\.?$/i.test(got) && got.trim() !== text.trim() ? got : '';
            const issues = tagLines(raw, 'issues');
            const trial = { where, lines, before: played, after: null, issues, fixed };
            if (fixed && build) await takeFixed(r, { issues, fixed, from: 'trial' });
            else if (fixed) {
                Object.assign(trial, { other: r.rewritten, otherTok: r.after, useFixed: true });
                r.rewritten = fixed;
                r.after = await countTokens(fixed).catch(() => 0);
            }
            r.trial = trial;
        }
        if (build) await saveBuildDraft(r);
        endBuildProgress();
        draw();
        setStatus(replay ? '✅ 고친 판의 답장이 나왔어요 — 전후를 비교해 보세요' : r.trial.fixed ? `✅ 장면 시험 끝 — ${r.trial.issues.length}곳을 찾아 고친 판을 만들었어요` : '✅ 장면 시험 끝 — 답장을 읽어 보세요');
        scrollPanelTo($id(box)?.querySelector('.bt-trial') || $id(box));
    } catch (e) {
        // the result itself is still good: show it again and say what failed
        console.error(LOG, e);
        endBuildProgress();
        draw();
        if (e.message === '중단됨') setStatus('⏹ 장면 시험을 중단했어요');
        else { setStatus(`❌ 장면 시험 실패: ${e.message}`); btError(`장면 시험 실패: ${e.message}`); }
    } finally {
        endBuildProgress();
        running = false;
        updateRunState();
        renderBuildProgress(); // unlock the buttons
    }
}
// ---------------------------------------------------------------------------
// v3.4 first-time friendly UI (layout only — no feature changes)
//  - 시작 가이드: 3-step checklist with jump buttons, reopened with the ? button
//  - advanced cards fold to one line that says what state they are in
//  - [data-bt-go] buttons anywhere in the panel: "tab:test", "el:bt_urls", "click:bt_evalcard"
// ---------------------------------------------------------------------------

const TAB_GUIDE = [
    ['book-open', '준비', '위키 링크·원작 자료를 넣는 곳. 원하는 캐해와 평가 기준표도 여기서 적어요.'],
    ['flask', '테스트', 'AI가 유저 역할로 대신 대화하고 끝나면 평가해요. 하던 채팅을 바로 평가할 수도 있어요.'],
    ['chart-simple', '결과', '점수와 먼저 고칠 것. <b>카드에 넣기</b>로 카드에 바로 넣어요.'],
    ['toolbox', '도구', '말투·성격 검사, 카드 진단, 토큰 줄이기, 적용 기록, 캐붕 응급처치.'],
    ['gear', '설정', '위쪽 톱니 버튼. 평가에 쓸 모델, 검증 방식, 화면·알림.'],
];

function guideCardHtml() {
    return `
      <section class="bt-card bt-guide" id="bt_guide" style="display:none">
        <header class="bt-guide-head">
          <div><span class="bt-eyebrow">시작 가이드</span><h3>처음이라면 이 순서대로</h3></div>
          <button type="button" class="bt-btn bt-btn-sm bt-btn-ghost" id="bt_guide_hide">${ico('eye-slash')}<span>숨기기</span></button>
        </header>
        <ol class="bt-guide-steps" id="bt_guide_steps"></ol>
        <details class="bt-disclosure bt-disclosure-sm bt-guide-tabs">
          <summary><span>탭마다 하는 일</span>${ico('chevron-down')}</summary>
          <ul>${TAB_GUIDE.map(([i, t, d]) => `<li>${ico(i)}<b>${t}</b><span>${d}</span></li>`).join('')}</ul>
        </details>
        <p class="bt-guide-foot">위쪽 <b>${ico('circle-question')}</b> 버튼으로 언제든 다시 열 수 있어요.</p>
      </section>`;
}

async function renderGuide() {
    const box = $id('guide');
    if (!box) return;
    const s = getSettings();
    if (s.onboardDone && !guideForced) { box.style.display = 'none'; return; }
    box.style.display = '';
    const char = getCurrentCharacter();
    const cd = char ? await loadCharData(char) : null;
    const hasRef = !!(cd && (String(cd.refText || '').trim() || arr(cd.urls).length));
    const hasRun = !!(cd && (arr(cd.runs).length || arr(cd.history).length));
    const hasResult = !!(cd && arr(cd.history).length);
    const emptyDesc = !!char && !String(cardFieldsNow(char)?.description || '').trim();
    const steps = [
        [hasRef && !emptyDesc, hasRef && emptyDesc ? 'Description 만들기' : '원작 자료 넣기',
            hasRef && emptyDesc
                ? '자료는 있는데 카드의 Description이 비어 있어요. <b>봇 만들기</b>에서 마음에 드는 봇을 골라 그 형식으로 써 넣을 수 있어요.'
                : '위키 링크를 넣고 <b>링크 불러오기</b>. 자료가 없어도 테스트는 되지만, 있어야 원작과 비교해요. 새 봇이면 자료를 넣은 뒤 <b>봇 만들기</b>로 Description부터 써요.',
            hasRef && emptyDesc ? `<button type="button" class="bt-btn bt-btn-sm bt-btn-primary" data-bt-go="el:bt_build_run">${ico('pen-nib')}<span>봇 만들기로</span></button>`
                : hasRef ? '' : `<button type="button" class="bt-btn bt-btn-sm" data-bt-go="el:bt_urls">${ico('arrow-down')}<span>링크 넣는 곳으로</span></button>`],
        [hasRun, '테스트 돌리기', 'AI가 유저 역할로 몇 턴 대화하고, 끝나면 자동으로 평가해요. 기존 채팅은 건드리지 않아요.', `<button type="button" class="bt-btn bt-btn-sm ${hasRef && !hasRun ? 'bt-btn-primary' : ''}" data-bt-go="tab:test">${ico('flask')}<span>테스트 탭으로</span></button>`],
        [false, '결과 보고 하나씩 고치기', '고칠 점의 <b>카드에 넣기</b>를 누르면 카드의 알맞은 자리에 넣고, 다시 테스트해서 <b>좋아졌을 때만</b> 남겨요.', `<button type="button" class="bt-btn bt-btn-sm ${hasResult ? 'bt-btn-primary' : ''}" data-bt-go="tab:result">${ico('chart-simple')}<span>결과 탭으로</span></button>`],
    ];
    const next = steps.findIndex(([done]) => !done);
    $id('guide_steps').innerHTML = steps.map(([done, title, desc, btn], i) => `
        <li class="${done ? 'done' : i === next ? 'now' : ''}">
          <span class="bt-guide-num">${done ? ico('check') : i + 1}</span>
          <div><b>${title}</b><p>${desc}</p>${btn ? `<div class="bt-guide-btn">${btn}</div>` : ''}</div>
        </li>`).join('');
}

let guideForced = false;

function hideGuide() {
    const s = getSettings();
    guideForced = false;
    if (!s.onboardDone) { s.onboardDone = true; saveSettings(); }
    renderGuide();
}

/** The ? button: shows the guide (on the 원작 tab) or hides it when it is already showing. */
function toggleGuide() {
    const s = getSettings();
    const visible = $id('guide')?.style.display !== 'none' && (!s.onboardDone || guideForced);
    if (visible) { hideGuide(); return; }
    guideForced = true;
    switchTab('source');
    renderGuide().then(() => scrollPanelTo($id('guide')));
}

// --- collapsible advanced cards ---

const COLLAPSIBLES = [
    // [section id, storage key, summary(cd, s) → { text, tone: ''|'ok'|'warn', open?: true to force open }]
    ['bt_kind_card', 'kind', (cd) => ({ text: BOT_KINDS[botKind(cd)]?.label || '1인 캐릭터봇', open: botKind(cd) !== 'single' && !(cd.rosterText || '').trim() })],
    ['bt_memo_card', 'memo', (cd) => (String(cd.authorNote || '').trim() ? { text: '적어 둠', tone: 'ok' } : { text: '비어 있음 · 선택' })],
    ['bt_caeh_card', 'caeh', (cd) => {
        const parts = [String(cd.caehBase || '').trim() && '원하는 캐해', String(cd.caehCaution || '').trim() && '주의사항', String(cd.anchorText || '').trim() && '이어가는 채팅'].filter(Boolean);
        return parts.length ? { text: `${parts.join(' · ')} 적어 둠`, tone: 'ok' } : { text: '비어 있음 · 선택' };
    }],
    ['bt_crit_card', 'crit', (cd, s) => {
        const it = critItems(cd);
        const own = it.filter(x => x.src !== 'play').length;
        if (s.evalMode === 'classic') return { text: '설정에서 예전 방식 사용 중' };
        return own ? { text: `캐릭터 기준 ${own}개 · 공통 ${it.length - own}개`, tone: 'ok' } : { text: '첫 평가 때 자동으로 만들어요' };
    }],
    ['bt_build_card', 'build', () => {
        const ch = getCurrentCharacter();
        const d = ch ? (cardFieldsNow(ch)?.description || '') : '';
        return d.trim() ? { text: '자료로 Description 다시 쓰기' } : { text: 'Description이 비어 있어요', tone: 'warn', open: true };
    }],
    ['bt_legacy_card', 'legacy', () => (legacyMeta()?.on ? { text: '이 채팅: 예전 캐해 들어감', tone: 'warn' } : { text: '이 채팅은 지금 카드로' })],
    ['bt_ab_card', 'ab', (cd) => (arr(cd.runs).some(r => r.id === cd.abBaselineId) ? { text: '기준(A) 있음', tone: 'ok' } : { text: '테스트하면 자동으로 A가 돼요' })],
    ['bt_cont_card', 'cont', (cd) => (arr(cd.applyLog).some(x => !x.undone && x.kind === 'field') ? { text: '비교할 수정 있음' } : { text: '적용한 수정이 생기면 써요' })],
    ['bt_rescue_card', 'rescue', (cd) => {
        const n = (legacyMeta()?.on ? 1 : 0) + (chatNoteBlockRe().test(currentChatNote() || '') ? 1 : 0) + (getSettings().testRestore ? 1 : 0);
        return n ? { text: `확인할 것 ${n}개`, tone: 'warn', open: true } : { text: '이 채팅은 문제 없음', tone: 'ok' };
    }],
    ['bt_restyle_card', 'restyle', (cd, s) => (String(s.funReference || '').trim() ? { text: '기준 스타일 있음', tone: 'ok' } : { text: '기준 스타일을 먼저 저장해요' })],
    ['bt_dedup_card', 'dedup', () => ({ text: '겹치는 문장 지우기' })],
    ['bt_diet_card', 'diet', () => ({ text: '매번 들어가는 토큰 줄이기' })],
    ['bt_applylog_card', 'applylog', (cd) => {
        const act = arr(cd.applyLog).filter(x => !x.undone);
        const un = act.filter(x => x.verify && ['unverified', 'aborted'].includes(x.verify.state)).length;
        return un ? { text: `검증 안 한 수정 ${un}개`, tone: 'warn', open: true } : act.length ? { text: `적용한 수정 ${act.length}개` } : { text: '아직 없음' };
    }],
];

function collapseStore(key, val) {
    const k = `bot_tester_fold::${key}`;
    try {
        if (val === undefined) return localStorage.getItem(k);
        localStorage.setItem(k, val);
    } catch { /* private mode etc. */ }
    return null;
}

function setCollapsed(sec, collapsed, remember = true) {
    sec.classList.toggle('bt-collapsed', collapsed);
    sec.querySelector('.bt-fold-btn')?.setAttribute('aria-expanded', String(!collapsed));
    if (remember && sec.dataset.fold) collapseStore(sec.dataset.fold, collapsed ? '1' : '0');
}

function initCollapsibles() {
    for (const [id, key] of COLLAPSIBLES) {
        const sec = document.getElementById(id);
        const head = sec?.querySelector(':scope > .bt-card-head');
        if (!sec || !head || sec.classList.contains('bt-foldable')) continue;
        sec.classList.add('bt-foldable');
        sec.dataset.fold = key;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bt-fold-btn';
        btn.innerHTML = `<span class="bt-fold-sum"></span>${ico('chevron-down')}`;
        btn.setAttribute('aria-expanded', 'true');
        btn.title = '펼치기 / 접기';
        head.appendChild(btn);
        head.addEventListener('click', (e) => {
            if (e.target.closest('a, input, select, textarea') || (e.target.closest('button') && !e.target.closest('.bt-fold-btn'))) return;
            setCollapsed(sec, !sec.classList.contains('bt-collapsed'));
        });
        const saved = collapseStore(key);
        setCollapsed(sec, saved === null ? true : saved === '1', false);
    }
}

/** Updates each folded card's one-line state; cards that need attention open themselves. */
async function refreshCollapsibles() {
    const char = getCurrentCharacter();
    const cd = char ? await loadCharData(char) : emptyCharData();
    const s = getSettings();
    for (const [id, key, sum] of COLLAPSIBLES) {
        const sec = document.getElementById(id);
        if (!sec?.classList.contains('bt-foldable')) continue;
        let r = { text: '' };
        try { r = sum(cd, s) || r; } catch { /* keep empty */ }
        const el = sec.querySelector('.bt-fold-sum');
        el.textContent = r.text || '';
        el.className = `bt-fold-sum ${r.tone || ''}`;
        if (r.open && sec.classList.contains('bt-collapsed') && sec.dataset.autoOpened !== r.text) {
            sec.dataset.autoOpened = r.text;
            setCollapsed(sec, false, false);
        }
        void key;
    }
}

function openFoldedAncestors(el) {
    for (let n = el; n && n.id !== 'bt_panel'; n = n.parentElement) {
        if (n.classList?.contains('bt-collapsed')) setCollapsed(n, false);
        if (n.tagName === 'DETAILS' && n !== el) n.open = true;
    }
}

function bindPanelGo() {
    $id('panel')?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-bt-go]');
        if (!b) return;
        const [kind, val] = String(b.dataset.btGo).split(':');
        if (kind === 'tab') { switchTab(val); return; }
        const el = document.getElementById(val);
        if (!el) return;
        const page = el.closest('.bt-page');
        if (page && page.style.display === 'none') switchTab(page.dataset.page);
        if (kind === 'click') { el.click(); return; }
        scrollPanelTo(el.closest('.bt-card') || el);
        if (/^(TEXTAREA|INPUT)$/.test(el.tagName)) setTimeout(() => el.focus({ preventScroll: true }), 350);
    });
}

function resultEmptyHtml() {
    return `<div class="bt-empty">${ico('chart-simple')}<p>아직 평가 결과가 없어요.<br>테스트를 돌리면 끝나고 바로 여기에 나와요.</p>
        <div class="bt-empty-actions">
          <button type="button" class="bt-btn bt-btn-primary" data-bt-go="tab:test">${ico('flask')}<span>테스트하러 가기</span></button>
          <button type="button" class="bt-btn" data-bt-go="click:bt_evalcard">${ico('id-card')}<span>대화 없이 카드만 평가</span></button>
        </div></div>`;
}

// ---------------------------------------------------------------------------
// v3.3 safer applying
//  1) a suggestion is worked INTO the field (replacing what it contradicts) instead of appended
//  2) the dialog shows how much the field grows, what was replaced and what was dropped
//  3) after applying, the same test messages run again; the change stays only if it clearly helped
//  4) one change at a time: a new apply waits until the previous one is verified or accepted
// ---------------------------------------------------------------------------

let verifying = null; // { itemId, step } while a verification runs

const VERIFY_LABEL = {
    pending: '검증 중', kept: '효과 있음 · 유지', reverted: '효과 없음 · 되돌림', worse: '나빠짐 · 되돌림',
    'kept-manual': '직접 유지', accepted: '검증 없이 확정', unverified: '검증 안 함', aborted: '검증 중단',
};

function cardHashNow(char) {
    const f = char ? cardFieldsNow(char) : null;
    return f ? fieldsHash(f) : '';
}

/** Lines of `oldT` that disappeared in `newT` without being listed as an intended change. */
function droppedLines(oldT, newT, changes = []) {
    const norm = (x) => dedupNorm(x);
    const nt = norm(newT);
    const replaced = changes.map(c => norm(c.before || '')).filter(Boolean);
    return String(oldT || '').split('\n').map(l => l.trim()).filter(l => l.length >= 12)
        .filter(l => { const n = norm(l); return n && !nt.includes(n) && !replaced.some(r => r.includes(n) || n.includes(r)); });
}

async function mergeSuggestion(key, current, suggestion, reason) {
    const char = getCurrentCharacter();
    const cd = await loadCharData(char);
    const s = getSettings();
    const label = APPLY_FIELDS[key]?.label || key;
    const system = withCustom([
        'You edit ONE field of a SillyTavern character card so that it includes a requested improvement. You are a careful copy editor, not a rewriter.',
        'Rules:',
        '- Put the improvement where it belongs: inside the paragraph, section or list about that topic. Add it at the end only when no fitting place exists.',
        '- If the current text already says something that contradicts the improvement, REPLACE that sentence instead of keeping both. If it already says the same thing, merge them into one sentence.',
        '- Everything else stays exactly as written: wording, order, line breaks, headings, formatting, macros ({{char}}, {{user}}, <START>), quoted dialogue.',
        `- ${macroNameRule()} This also applies to the improvement you work in.`,
        '- Use the same language, tone and format as the current field. Do not translate anything. Do not add rule lists, emphasis words (MUST, NEVER, 반드시, 절대, !!) or meta comments.',
        '- Add as few words as possible. Prefer showing behavior on the page over stating facts.',
        '- If the improvement would make the character blander, nicer or more generic, apply only its useful core.',
        NO_SHIP_RULE,
        funGuard(cd),
        'Output JSON only: {"text":"<the WHOLE field after editing>","changes":[{"before":"<sentence that was replaced or merged; empty string for a pure insertion>","after":"<the new or edited sentence>"}],"conflicts":["<Korean: a sentence in the card that contradicted the improvement, and what you did with it>"],"note":"<Korean, one line: where you put it>"}',
    ].filter(Boolean).join('\n'), 'global');
    const prompt = `[Field: ${label}]\n<<<CURRENT\n${current}\nCURRENT>>>\n\n[Improvement to work in]\n${suggestion}${reason ? `\n\n[Why]\n${reason}` : ''}`;
    const est = Math.ceil((current.length + suggestion.length) / 2);
    const data = await requestJson({ system, prompt, profileId: s.evalProfile, maxTokens: Math.min(32000, Math.max(4000, est * 2 + 1500)), label: '🧩 제안을 알맞은 자리에 고쳐 넣는 중…', quietTruncation: true });
    const text = String(data?.text ?? '').replace(/^\s*<<<CURRENT\s*|\s*CURRENT>>>\s*$/g, '');
    if (!text.trim() || data.__truncated) throw new Error('AI가 칸 전체를 돌려주지 않았어요');
    const changes = (Array.isArray(data.changes) ? data.changes : []).map(c => ({ before: String(c?.before || ''), after: String(c?.after || '') })).filter(c => c.after || c.before);
    return { text, changes, conflicts: (Array.isArray(data.conflicts) ? data.conflicts : []).map(String).filter(Boolean), note: String(data.note || '') };
}

/** Preview of what an edit does to the field: size, replaced sentences, conflicts, dropped lines. */
async function applyPreviewHtml(before, after, merged) {
    const [tb, ta] = await Promise.all([countTokens(before).catch(() => 0), countTokens(after).catch(() => 0)]);
    const dc = after.length - before.length;
    const pct = before.length ? Math.round(dc / before.length * 100) : 100;
    const warn = [];
    if (before.length > 200 && pct >= 30) warn.push(`칸이 ${pct}% 길어져요. 길어진 만큼 원래 문장의 힘이 약해질 수 있어요.`);
    const dropped = merged ? droppedLines(before, after, merged.changes) : [];
    if (dropped.length) warn.push(`요청하지 않은 문장 ${dropped.length}개가 빠지거나 바뀌었어요. 아래에서 확인하세요.`);
    const added = merged ? merged.changes.map(c => c.after).join('\n') : (after.startsWith(before) ? after.slice(before.length) : after);
    if (hangulRatio(before) > 0.5 && added.trim().length > 20 && hangulRatio(added) < 0.35) warn.push('한국어 칸에 다른 언어 문장이 섞여요. 가벼운 모델은 말투가 흔들릴 수 있어요. 설정(톱니 버튼) → 고칠 문장 언어를 “카드와 같은 언어”로 두는 걸 추천해요.');
    const changes = merged?.changes?.length ? `<div class="bt-apply-changes">${merged.changes.slice(0, 12).map(c => `
        <div class="bt-apply-change">${c.before ? `<del>${escapeHtml(truncate(c.before, 300))}</del>` : '<span class="bt-tag">새 문장</span>'}<ins>${escapeHtml(truncate(c.after, 400))}</ins></div>`).join('')}</div>` : '';
    const conflicts = merged?.conflicts?.length ? `<div class="bt-apply-conflicts"><b>${ico('triangle-exclamation')} 원래 카드와 부딪히던 부분</b><ul>${merged.conflicts.slice(0, 6).map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul></div>` : '';
    const droppedHtml = dropped.length ? `<details class="bt-disclosure bt-disclosure-sm"><summary><span>빠지거나 바뀐 다른 문장 ${dropped.length}개</span>${ico('chevron-down')}</summary><ul class="bt-apply-dropped">${dropped.slice(0, 10).map(l => `<li>${escapeHtml(truncate(l, 200))}</li>`).join('')}</ul></details>` : '';
    return `
        <div class="bt-apply-stats ${warn.length ? 'warn' : ''}">
            <span>${before.length.toLocaleString()}자 → <b>${after.length.toLocaleString()}자</b> (${dc >= 0 ? '+' : ''}${dc.toLocaleString()}자${before.length ? `, ${pct >= 0 ? '+' : ''}${pct}%` : ''})</span>
            ${tb || ta ? `<span>토큰 ${tb.toLocaleString()} → <b>${ta.toLocaleString()}</b></span>` : ''}
        </div>
        ${warn.map(w => `<p class="bt-apply-warn">${ico('triangle-exclamation')} ${escapeHtml(w)}</p>`).join('')}
        ${merged?.note ? `<p class="bt-apply-note">${ico('location-dot')} ${escapeHtml(merged.note)}</p>` : ''}
        ${changes}${conflicts}${droppedHtml}`;
}

/** Latest change that is still waiting for a verdict (blocks stacking several unverified edits). */
function openUnverified(cd) {
    return arr(cd.applyLog).find(x => !x.undone && x.verify && ['unverified', 'pending', 'aborted'].includes(x.verify.state));
}

async function setVerifyState(char, itemId, patch) {
    const cd = await loadCharData(char);
    const item = arr(cd.applyLog).find(x => x.id === itemId);
    if (!item) return null;
    item.verify = { ...(item.verify || {}), ...patch, at: Date.now() };
    await saveCharData(char, cd);
    renderApplyLog(cd);
    renderActiveStrip();
    return item;
}

/** Evaluated test runs made on exactly the card this change started from. */
function baselineRunsFor(cd, item) {
    const sheet = getSettings().evalMode === 'classic' ? null : critHash(critItems(cd));
    const method = critMethod(getSettings().subQuestions && critItems(cd).some(x => arr(x.qs).length), getSettings().passRecheck);
    return arr(cd.runs).filter(r => r.eval && r.time < item.time
        && (r.epoch ?? -1) === item.epochBefore
        && (!item.beforeHash || !r.cardHash || r.cardHash === item.beforeHash)
        && (!sheet || !r.eval.sheet || (r.eval.sheet === sheet && (r.eval.method || '') === method)));
}

/** Criteria that got better in every B run / worse in any B run, compared with the A run. */
function critRunDiff(aEval, bEvals, cd) {
    if (!aEval?.crit || !bEvals.every(b => b?.crit && b.sheet === aEval.sheet && (b.method || '') === (aEval.method || ''))) return null;
    const val = (v) => CRIT_VERDICT[v]?.v;
    const items = cd?.criteria?.items || [];
    const name = (id) => items.find(x => x.id === id)?.text || id;
    const weight = (id) => items.find(x => x.id === id)?.weight || 1;
    const up = []; const down = [];
    for (const [id, av] of Object.entries(aEval.crit)) {
        const a = val(av);
        if (a === null || a === undefined) continue;
        const bs = bEvals.map(b => val(b.crit[id])).filter(x => x !== null && x !== undefined);
        if (!bs.length) continue;
        // symmetric: one unlucky run must not count as "broken" (that reverted good fixes)
        const mean = bs.reduce((t, x) => t + x, 0) / bs.length;
        if (mean < a - 0.3) down.push({ id, text: name(id), weight: weight(id) });
        else if (mean > a + 0.3) up.push({ id, text: name(id), weight: weight(id) });
    }
    return { up, down };
}

/** Opens an editable preview; the user confirms before anything is written. */
/**
 * v4.8.2 / v4.9.2: card text never names the user's persona; the persona name becomes {{user}}.
 * The full name, and each part of a two-part name (surname or given name alone), are replaced.
 * A part is replaced only as a whole word or before a Korean particle. Skipped for 1-letter names and
 * names that are part of the character's own name.
 */
// v4.11.2: more particles / copulas; several may follow each other ("에게도"). Longer ones first.
const NAME_PARTICLE = '(?:에게서|한테서|이라고|이라는|이에요|이었다|에게|한테|께서|처럼|보다|까지|부터|하고|이나|만큼|마저|조차|라고|라는|이야|예요|이다|였다|이랑|으로|이|가|은|는|을|를|의|에|와|과|랑|께|도|만|야|아|님|씨|로|쨩|짱|군|양|나|다|인|요|네|서)';
function userNameToMacro(text, char) {
    const charName = String(char?.name || ctx().name2 || '');
    const names = personaNames().filter(x => x.length >= 2 && !charName.includes(x)).sort((a, b) => b.length - a.length);
    const out = { text: String(text ?? ''), name: names.join(', '), n: 0 };
    const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const swap = (re) => { out.text = out.text.replace(re, () => { out.n++; return '{{user}}'; }); };
    // v4.11.2: a full name followed by Hangul is replaced only when that Hangul is particles ("하나에게도"),
    // not another word ("하나둘셋"). Followed by Japanese / Chinese it is still replaced ("さくらちゃん").
    for (const name of names) swap(new RegExp(`(?<![\\p{L}\\p{N}])${esc(name)}(?=$|[^A-Za-z0-9가-힣]|${NAME_PARTICLE}+(?![가-힣]))`, 'gu'));
    for (const name of names) {
        const parts = name.split(/[\s·・,]+/);
        if (parts.length > 1) for (const part of parts.filter(x => x.length >= 2 && !charName.includes(x))) swap(new RegExp(`(?<![\\p{L}\\p{N}{])${esc(part)}(?=$|[^\\p{L}\\p{N}]|${NAME_PARTICLE}+(?![\\p{L}\\p{N}]))`, 'gu'));
    }
    return out;
}

/**
 * v4.9.2: card text in any AI answer never names the persona. Walks the parsed JSON and swaps the persona
 * name for {{user}} in card-text keys (paste, fix_paste, card_paste, content, and text next to field/changes).
 * Quotes of the chat (line, quote, evidence) are left as they are.
 */
const CARD_TEXT_KEYS = new Set(['paste', 'fix_paste', 'card_paste', 'content', 'rewrite', 'after']); // v4.11.1: + 말투 수정 줄, 카드 진단 After 예시
function personaToMacroDeep(data) {
    if (!personaNames().length) return data;
    const char = getCurrentCharacter();
    const walk = (v, depth) => {
        if (depth > 8 || !v || typeof v !== 'object') return;
        const cardText = !Array.isArray(v) && ('field' in v || 'changes' in v);
        for (const k of Object.keys(v)) {
            const x = v[k];
            if (typeof x === 'string') { if (CARD_TEXT_KEYS.has(k) || (k === 'text' && cardText)) v[k] = userNameToMacro(x, char).text; }
            else walk(x, depth + 1);
        }
    };
    walk(data, 0);
    return data;
}

async function openApplyDialog({ field, text, reason = '' }) {
    const char = getCurrentCharacter();
    if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
    const c = ctx();
    if (c.menuType === 'create') { toastr.warning('새 캐릭터 만들기 화면에서는 적용할 수 없어요'); return; }
    if (!c.callGenericPopup) { copyText(text); return; }
    if (verifying || running) { toastr.warning('지금은 테스트·검증이 진행 중이에요. 끝난 뒤 적용해 주세요.'); return; }
    const s = getSettings();
    const swapped = userNameToMacro(text, char);
    text = swapped.text;

    // one change at a time
    const cd0 = await loadCharData(char);
    const open = openUnverified(cd0);
    if (open) {
        const r = await c.callGenericPopup(`앞에 적용한 “${escapeHtml(open.label || '')}”을(를) 아직 검증하지 않았어요. 여러 수정을 한꺼번에 쌓으면 어떤 게 효과 있었는지 알 수 없고, 서로 부딪히기 쉬워요.<br><br><b>확인</b>: 그 수정을 검증 없이 확정하고 계속 · <b>취소</b>: 돌아가기 (적용 기록에서 검증할 수 있어요)`, c.POPUP_TYPE.CONFIRM, '', { okButton: '확정하고 계속', cancelButton: '취소' });
        if (r !== c.POPUP_RESULT.AFFIRMATIVE && r !== true && r !== 1) return;
        await setVerifyState(char, open.id, { state: 'accepted' });
    }

    let key = normalizeField(field);
    let mode = s.applyMode === 'append' ? 'append' : 'merge';
    const worldName = charWorldName(char);
    const mergeCache = {};
    const wrap = document.createElement('div');
    wrap.className = 'bt-apply-dialog';
    wrap.innerHTML = `
        <h3>카드에 적용하기</h3>
        ${reason ? `<p class="bt-apply-reason">${escapeHtml(reason)}</p>` : ''}
        ${swapped.n ? `<p class="bt-apply-note">제안에 있던 유저 이름 ${swapped.n}곳을 {{user}}로 바꿔 넣었어요.</p>` : ''}
        <details class="bt-disclosure bt-disclosure-sm"><summary><span>제안 원문</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(text)}</pre></details>
        <label>적용할 곳
            <select class="bt-apply-field">${Object.entries(APPLY_FIELDS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>
        </label>
        <div class="bt-apply-modes">
            <label><input type="radio" name="bt_apply_mode" value="merge"> 알맞은 자리에 고쳐 넣기 <small>(AI · 부딪히는 문장은 바꿔요)</small></label>
            <label><input type="radio" name="bt_apply_mode" value="append"> 끝에 붙이기</label>
        </div>
        <div class="bt-apply-lore">
            <label>항목 이름 <input class="bt-apply-comment" type="text" value="봇 테스터 제안"></label>
            <label>키워드 <small>(쉼표로 구분)</small> <input class="bt-apply-keys" type="text" placeholder="예) 검, 전설의 검"></label>
            <p class="bt-apply-note bt-apply-world"></p>
        </div>
        <div class="bt-apply-preview"></div>
        <label class="bt-apply-body-label">저장될 내용 <small class="bt-apply-hint"></small>
            <textarea class="bt-apply-text" rows="14"></textarea>
        </label>
        <label class="bt-apply-verify"><input type="checkbox" class="bt-apply-verify-on"> 적용한 뒤 같은 메시지로 테스트해서 <b>좋아졌을 때만 남기기</b>
            <small class="bt-apply-verify-cost"></small></label>`;
    const sel = wrap.querySelector('.bt-apply-field');
    const ta = wrap.querySelector('.bt-apply-text');
    const hint = wrap.querySelector('.bt-apply-hint');
    const loreBox = wrap.querySelector('.bt-apply-lore');
    const modes = wrap.querySelector('.bt-apply-modes');
    const preview = wrap.querySelector('.bt-apply-preview');
    const vOn = wrap.querySelector('.bt-apply-verify-on');
    vOn.checked = s.verifyAfterApply !== false;
    const baseRuns = arr(cd0.runs).filter(r => r.eval && (r.epoch ?? -1) === (cd0.cardEpoch || 0) && (!r.cardHash || r.cardHash === cardHashNow(char)));
    const turns = baseRuns[0]?.script?.length || Math.max(1, Number(s.turns) || 5);
    const nB = Math.max(1, Math.min(4, Number(s.verifyRuns) || 2));
    wrap.querySelector('.bt-apply-verify-cost').textContent = `${baseRuns.length ? '지금 카드로 한 테스트를 기준(A)으로 쓰고, ' : '먼저 지금 카드로 기준 테스트(A)를 1번 하고, '}고친 카드로 ${turns}턴 테스트를 ${nB}번 해서 평가해요. 각각 새 채팅에서 하고, 끝나면 지금 채팅으로 돌아와요.`;
    wrap.querySelectorAll('input[name="bt_apply_mode"]').forEach(r => { r.checked = r.value === mode; });

    let fillSeq = 0;
    const fill = async () => {
        const seq = ++fillSeq;
        key = sel.value;
        preview.innerHTML = '';
        if (key === 'lorebook') {
            loreBox.style.display = ''; modes.style.display = 'none';
            wrap.querySelector('.bt-apply-world').textContent = worldName
                ? `“${worldName}” 로어북에 새 항목으로 추가돼요.`
                : '이 캐릭터에 연결된 로어북이 없어요. 캐릭터 편집 화면의 🌐 버튼으로 로어북을 연결한 뒤 다시 시도해 주세요.';
            ta.value = text;
            hint.textContent = '새 항목의 내용';
            return;
        }
        loreBox.style.display = 'none'; modes.style.display = '';
        const cur = readField(key);
        if (cur === null) { ta.value = text; hint.textContent = '(편집 칸을 찾지 못함)'; return; }
        if (mode === 'append' || !cur.trim()) {
            ta.value = cur.trim() ? `${cur.replace(/\s+$/, '')}\n\n${text}` : text;
            hint.textContent = cur.trim() ? '현재 내용 끝에 제안을 붙였어요' : '비어 있던 칸이라 제안만 넣었어요';
            preview.innerHTML = await applyPreviewHtml(cur, ta.value, null);
            return;
        }
        ta.value = cur; ta.disabled = true;
        hint.textContent = '알맞은 자리를 찾는 중…';
        preview.innerHTML = `<p class="bt-apply-note">${ico('spinner')} AI가 제안을 카드의 알맞은 자리에 고쳐 넣고 있어요…</p>`;
        try {
            const m = mergeCache[key] || (mergeCache[key] = await mergeSuggestion(key, cur, text, reason));
            if (seq !== fillSeq) return;
            ta.value = m.text;
            hint.textContent = '고쳐 넣은 결과예요. 직접 고쳐도 돼요';
            preview.innerHTML = await applyPreviewHtml(cur, m.text, m);
        } catch (e) {
            if (seq !== fillSeq) return;
            delete mergeCache[key];
            console.warn(LOG, 'merge failed', e);
            ta.value = `${cur.replace(/\s+$/, '')}\n\n${text}`;
            hint.textContent = '고쳐 넣기에 실패해서 끝에 붙였어요';
            preview.innerHTML = `<p class="bt-apply-warn">${ico('triangle-exclamation')} 고쳐 넣기 실패: ${escapeHtml(e.message)} — 끝에 붙인 결과를 보여줘요.</p>${await applyPreviewHtml(cur, ta.value, null)}`;
        } finally {
            if (seq === fillSeq) ta.disabled = false;
        }
    };
    sel.value = key;
    sel.addEventListener('change', fill);
    wrap.querySelectorAll('input[name="bt_apply_mode"]').forEach(r => r.addEventListener('change', () => {
        mode = r.value; s.applyMode = mode; saveSettings(); fill();
    }));
    fill();

    const res = await c.callGenericPopup(wrap, c.POPUP_TYPE.CONFIRM, '', { okButton: '적용', cancelButton: '취소', wide: true, large: false, allowVerticalScrolling: true });
    fillSeq++; // ignore a merge that finishes after closing
    if (res !== c.POPUP_RESULT.AFFIRMATIVE && res !== true && res !== 1) return;
    if (ta.disabled) { toastr.warning('고쳐 넣기가 끝나기 전에 적용을 눌렀어요. 다시 시도해 주세요.'); return; }
    const verify = vOn.checked;
    if (s.verifyAfterApply !== verify) { s.verifyAfterApply = verify; saveSettings(); }
    const finalText = ta.value;

    try {
        // a fair "before" test has to run on the card BEFORE it is written
        if (verify && !baseRuns.length) {
            toastr.info('먼저 지금 카드로 기준 테스트(A)를 해요');
            const a = await runVerifyTest('기준 A', null);
            if (!a?.eval) { toastr.warning('기준 테스트가 끝나지 않아서 적용하지 않았어요'); return; }
        }
        let itemId;
        const cdB = await loadCharData(char);
        const epochBefore = cdB.cardEpoch || 0;
        const beforeHash = cardHashNow(char);
        if (key === 'lorebook') {
            if (!worldName) { copyText(finalText); toastr.warning('연결된 로어북이 없어서 내용만 복사했어요'); return; }
            const keys = wrap.querySelector('.bt-apply-keys').value.split(/[,，、]/).map(x => x.trim()).filter(Boolean);
            if (!keys.length) { toastr.warning('키워드를 하나 이상 적어주세요'); return; }
            const uid = await addLoreEntry(worldName, { comment: wrap.querySelector('.bt-apply-comment').value.trim(), keys, content: finalText });
            itemId = await logApply(char, { kind: 'lore', label: `로어북: ${wrap.querySelector('.bt-apply-comment').value.trim() || '새 항목'}`, world: worldName, uid, keys, after: finalText, epochBefore, beforeHash, verify: { state: verify ? 'pending' : 'unverified' } });
            toastr.success('로어북에 새 항목을 추가했어요');
        } else {
            const before = readField(key);
            if (before === null) throw new Error('캐릭터 편집 칸을 찾지 못했어요');
            writeField(key, finalText);
            itemId = await logApply(char, { kind: 'field', field: key, label: APPLY_FIELDS[key].label, before, after: finalText, mode, epochBefore, beforeHash, verify: { state: verify ? 'pending' : 'unverified' } });
            const saved = await flushCardSaves();
            toastr[saved ? 'success' : 'warning'](`${APPLY_FIELDS[key].label}에 적용했어요${saved ? ' (저장됨 · 원본 백업됨)' : ''}`);
            if (!saved && verify) { await setVerifyState(char, itemId, { state: 'unverified' }); toastr.warning('저장이 확인되지 않아서 검증은 건너뛰었어요'); return; }
        }
        if (verify) await verifyApply(itemId);
        else setStatus('✅ 카드에 적용했어요 — 적용 기록에서 검증할 수 있어요');
    } catch (e) {
        console.error(LOG, e);
        btError(`적용 실패: ${e.message}`);
    }
}

/** One test run for verification (new chat, always evaluated). Returns the run or null. */
async function runVerifyTest(role, script) {
    return runTest(script ? script.length : null, { script, role, forceEval: true, forceNewChat: true, verify: true });
}

/**
 * Tests the card after a change with the same messages as the "before" run(s) and keeps the change
 * only when it clearly helped (strict) / did not clearly hurt (lenient). Otherwise it is undone.
 */
async function verifyApply(itemId) {
    const char = getCurrentCharacter();
    if (!char) return;
    if (verifying || running) { toastr.warning('이미 테스트·검증이 진행 중이에요'); return; }
    const c = ctx();
    const s = getSettings();
    let cd = await loadCharData(char);
    let item = arr(cd.applyLog).find(x => x.id === itemId);
    if (!item || item.undone) return;
    const origChat = c.getCurrentChatId?.() || '';
    const nB = Math.max(1, Math.min(4, Number(s.verifyRuns) || 2));
    verifying = { itemId, step: '준비' };
    await setVerifyState(char, itemId, { state: 'pending' });
    try {
        let aRuns = baselineRunsFor(cd, item);
        if (!aRuns.length) {
            // verifying later from the log: run the "before" test on the old text, then put the change back
            if (item.kind !== 'field') throw new Error('적용 전에 한 테스트가 없어서 이 로어북 수정은 검증할 수 없어요');
            if (!editorBelongsTo(char)) throw new Error(editorProblem());
            verifying.step = '기준 A';
            renderActiveStrip();
            writeField(item.field, item.before ?? '');
            if (!await flushCardSaves()) { writeField(item.field, item.after ?? ''); await flushCardSaves(); throw new Error('카드 저장이 확인되지 않았어요'); }
            let a;
            try { a = await runVerifyTest('기준 A', null); } finally { writeField(item.field, item.after ?? ''); await flushCardSaves(); }
            if (!a?.eval) throw new Error('기준 테스트가 끝나지 않았어요');
            aRuns = [a];
        }
        const script = aRuns[0].script;
        aRuns = aRuns.filter(r => JSON.stringify(r.script) === JSON.stringify(script));
        const bRuns = [];
        for (let i = 0; i < nB; i++) {
            verifying.step = `B ${i + 1}/${nB}`;
            renderActiveStrip();
            const b = await runVerifyTest(`검증 B${i + 1}/${nB}`, script);
            if (!b?.eval) throw new Error('검증 테스트가 중간에 멈췄어요');
            bRuns.push(b);
        }
        // a run graded more leniently (e.g. its pass re-check failed) would look like an improvement
        if (bRuns.some(b => (b.eval.method || '') !== (aRuns[0].eval.method || ''))) throw new Error('수정 전과 후의 채점 방식이 달라서(통과 재확인이 실패했을 수 있어요) 판정하지 않았어요');
        const avg = (rs, f) => rs.reduce((t, r) => t + (Number(f(r)) || 0), 0) / rs.length;
        const hasFun = (rs) => rs.every(r => Number.isFinite(Number(r.eval?.fun)));
        const scoreA = avg(aRuns, r => r.eval.overall); const scoreB = avg(bRuns, r => r.eval.overall);
        const funA = hasFun(aRuns) ? avg(aRuns, r => r.eval.fun) : null; const funB = hasFun(bRuns) ? avg(bRuns, r => r.eval.fun) : null;
        const delta = Math.round((scoreB - scoreA) * 10) / 10;
        const funDelta = funA !== null && funB !== null ? Math.round((funB - funA) * 10) / 10 : null;
        const cdNow = await loadCharData(char);
        const cdiff = critRunDiff(aRuns[0].eval, bRuns.map(r => r.eval), cdNow);
        const keyBroke = !!cdiff?.down.some(x => x.weight >= 3); // a ★★★ rule that passed before now fails
        // a single A run is noisy: ask for a bigger gap, and for every B run to agree on the direction
        const margin = aRuns.length >= 2 ? 4 : 6;
        const bScores = bRuns.map(r => Number(r.eval.overall) || 0);
        const allBelow = bScores.every(x => x < scoreA); const allAbove = bScores.every(x => x > scoreA);
        const verdict = (delta <= -margin && allBelow) || keyBroke || (funDelta !== null && funDelta <= -8) ? 'worse'
            : ((delta >= margin && allAbove) || (cdiff && cdiff.up.length && !cdiff.down.length)) && (funDelta === null || funDelta > -4) ? 'better' : 'same';
        const keep = verdict === 'better' || (verdict === 'same' && s.verifyRule === 'lenient');
        const record = { a: Math.round(scoreA), b: bRuns.map(r => Math.round(Number(r.eval.overall) || 0)), funA: funA === null ? null : Math.round(funA), funB: funB === null ? null : Math.round(funB), delta, funDelta, verdict, aRunId: aRuns[0].id, bRunIds: bRuns.map(r => r.id), critUp: cdiff?.up.map(x => x.text) || [], critDown: cdiff?.down.map(x => x.text) || [], keyBroke };
        if (!keep) { await undoApply(itemId, { quiet: true }); await flushCardSaves(); }
        cd = await loadCharData(char);
        cd.abLast = { a: aRuns[0].id, b: bRuns[bRuns.length - 1].id };
        if (keep) cd.abBaselineId = bRuns[bRuns.length - 1].id; // the kept card becomes the new baseline
        await saveCharData(char, cd);
        item = await setVerifyState(char, itemId, { state: keep ? 'kept' : verdict === 'worse' ? 'worse' : 'reverted', ...record });
        verifying = null;
        renderActiveStrip();
        if (origChat && c.openCharacterChat) { try { await c.openCharacterChat(origChat); } catch (e) { console.warn(LOG, 'reopen chat failed', e); } }
        renderAbCompare(cd);
        try { notifyFinish('ok', '수정 검증 끝'); } catch { /* optional */ }
        await showVerifyResult(char, item);
    } catch (e) {
        console.error(LOG, e);
        verifying = null;
        await setVerifyState(char, itemId, { state: 'aborted', error: e.message });
        toastr.warning(`검증을 끝내지 못했어요: ${e.message} — 수정은 적용된 채로 남아 있어요. 적용 기록에서 다시 검증하거나 되돌릴 수 있어요.`, '봇 테스터', { timeOut: 9000 });
        if (origChat && c.openCharacterChat) { try { await c.openCharacterChat(origChat); } catch { /* ignore */ } }
    } finally {
        verifying = null;
        renderActiveStrip();
        updateRunState();
    }
}

function verifySummaryText(v) {
    if (!v || v.a === undefined) return '';
    const f = v.funDelta === null || v.funDelta === undefined ? '' : ` · 재미 ${v.funDelta >= 0 ? '+' : ''}${v.funDelta}`;
    return `A ${v.a}% → B ${v.b.join('·')}% (${v.delta >= 0 ? '+' : ''}${v.delta}점${f})`;
}

async function showVerifyResult(char, item) {
    const v = item?.verify;
    if (!v) return;
    const c = ctx();
    const sum = verifySummaryText(v);
    const critLines = `${arr(v.critUp).length ? `<p class="bt-verify-crit up">통과로 바뀐 기준: ${arr(v.critUp).map(escapeHtml).join(', ')}</p>` : ''}${arr(v.critDown).length ? `<p class="bt-verify-crit down">나빠진 기준: ${arr(v.critDown).map(escapeHtml).join(', ')}</p>` : ''}`;
    if (v.state === 'kept') {
        toastr.success(`효과가 있어서 남겼어요. ${sum}${arr(v.critUp).length ? ` · 통과로 바뀐 기준: ${v.critUp.join(', ')}` : ''}`, '봇 테스터', { timeOut: 10000 });
        setStatus(`✅ 검증 완료: 유지 · ${sum}`);
        return;
    }
    const why = v.verdict === 'worse'
        ? (v.keyBroke ? '꼭 지켜야 하는 기준(★★★)이 깨졌어요.' : v.funDelta !== null && v.funDelta <= -5 ? '재미 점수가 떨어졌어요.' : '점수가 떨어졌어요.')
        : '통과로 바뀐 기준이 없고, 점수 차이도 평가 오차(±2~3점) 안이에요.';
    setStatus(`↩️ 검증 완료: 되돌림 · ${sum}`);
    if (!c.callGenericPopup) { toastr.info(`되돌렸어요. ${why} ${sum}`); return; }
    const r = await c.callGenericPopup(`<h3>수정을 되돌렸어요</h3><p>${escapeHtml(why)}</p><p><b>${escapeHtml(sum)}</b></p>${critLines}<p class="bt-note">결과 탭에서 A·B 답장을 나란히 볼 수 있어요. 답장을 직접 보고 B가 낫다면 다시 적용해도 돼요.</p>`,
        c.POPUP_TYPE.CONFIRM, '', { okButton: '그래도 다시 적용', cancelButton: '닫기' });
    if (r === c.POPUP_RESULT.AFFIRMATIVE || r === true || r === 1) await reapplyItem(char, item.id);
}

/** Puts an undone change back after the creator looked at the replies themselves. */
async function reapplyItem(char, itemId) {
    const cd = await loadCharData(char);
    const item = arr(cd.applyLog).find(x => x.id === itemId);
    if (!item || !item.undone) return;
    try {
        if (item.kind === 'field') { writeField(item.field, item.after ?? ''); await flushCardSaves(); }
        else if (item.kind === 'lore') {
            // v4.17.0: put back exactly what 되돌리기 removed (keywords, 상시, other options)
            if (!item.removed && !arr(item.keys).length) throw new Error('예전 버전에서 되돌린 항목이라 키워드가 남아 있지 않아요');
            item.uid = await addLoreEntry(item.world, item.removed
                ? { restore: item.removed }
                : { comment: (item.label || '').replace(/^로어북:\s*/, ''), keys: item.keys, content: item.after || '' });
            delete item.removed;
        }
        else throw new Error('이 종류는 다시 적용할 수 없어요');
        delete item.undone;
        item.verify = { ...(item.verify || {}), state: 'kept-manual', at: Date.now() };
        cd.cardEpoch = (cd.cardEpoch || 0) + 1;
        await saveCharData(char, cd);
        renderApplyLog(cd);
        renderActiveStrip();
        toastr.success('다시 적용했어요');
    } catch (e) {
        btError(`다시 적용 실패: ${e.message}`);
    }
}

// --- always-visible strip: everything Bot Tester is doing behind the chat ---

async function renderActiveStrip() {
    updateStopUI();
    const el = $id('active');
    if (!el) return;
    refreshCollapsibles().catch(() => {});
    renderGuide().catch(() => {});
    const char = getCurrentCharacter();
    const s = getSettings();
    const chips = [];
    if (verifying) chips.push(['flask', `수정 검증 중 (${verifying.step})`, 'busy', 'log']);
    if (char) {
        const meta = legacyMeta();
        if (meta?.on) chips.push(['clock-rotate-left', '이 채팅: 예전 캐해 들어감', 'warn', 'rescue']);
        if (chatNoteBlockRe().test(currentChatNote() || '')) chips.push(['note-sticky', '작가 노트: 봇 테스터 블록', 'warn', 'rescue']);
        const cd = await loadCharData(char);
        const un = arr(cd.applyLog).filter(x => !x.undone && x.verify && ['unverified', 'aborted'].includes(x.verify.state));
        if (un.length && !verifying) chips.push(['pen-to-square', `검증 안 한 수정 ${un.length}개`, 'warn', 'log']);
    }
    if (s.testRestore && !running) chips.push(['sliders', '테스트 전용 프롬이 켜진 채 남음', 'bad', 'rescue']);
    if (s.legacyAuto) chips.push(['wand-magic-sparkles', '자동 예전 캐해 켜짐', '', 'legacy']);
    el.style.display = chips.length ? '' : 'none';
    el.innerHTML = chips.map(([icon, text, cls, go]) => `<button type="button" class="bt-active-chip ${cls}" data-go="${go}" title="눌러서 보기">${ico(icon)}<span>${escapeHtml(text)}</span></button>`).join('');
    el.querySelectorAll('.bt-active-chip').forEach(b => b.addEventListener('click', () => {
        const go = b.dataset.go;
        if (go === 'legacy') { switchTab('source'); scrollPanelTo($id('legacy_card') || document.querySelector('#bt_panel [id*="legacy"]')); return; }
        switchTab('doctor');
        scrollPanelTo(go === 'log' ? $id('apply_log') : $id('rescue_card'));
    }));
}

async function undoApply(id, { quiet = false } = {}) {
    const say = quiet ? { success() {}, info() {}, error() {}, warning() {} } : toastr;
    const char = getCurrentCharacter();
    if (!char) return;
    const cd = await loadCharData(char);
    const item = arr(cd.applyLog).find(x => x.id === id);
    if (!item) return;
    const c = ctx();
    try {
        if (item.kind === 'lore-edit') {
            const data = await loadWorld(item.world);
            const e = data?.entries?.[item.uid];
            if (!e) { say.info('그 로어북 항목은 이미 없어요'); }
            else { e.content = item.before ?? ''; await saveWorld(item.world, data); try { c.reloadWorldInfoEditor?.(item.world, true); } catch { /* optional */ } say.success('로어북 항목을 요약 전으로 되돌렸어요'); }
        } else if (item.kind === 'lore-keys') {
            const data = await loadWorld(item.world);
            const e = data?.entries?.[item.uid];
            if (!e) { say.info('그 로어북 항목은 이미 없어요'); }
            else { e.key = [...arr(item.before)]; await saveWorld(item.world, data); try { c.reloadWorldInfoEditor?.(item.world, true); } catch { /* optional */ } say.success('로어북 키워드를 되돌렸어요'); }
        } else if (item.kind === 'lore') {
            const gone = (await loadWorld(item.world))?.entries?.[item.uid];
            if (gone) item.removed = structuredClone(gone);
            const ok = await removeLoreEntry(item.world, item.uid);
            say[ok ? 'success' : 'info'](ok ? '추가했던 로어북 항목을 지웠어요' : '그 로어북 항목은 이미 없어요');
        } else {
            const cur = readField(item.field);
            if (!quiet && cur !== null && cur !== item.after && c.callGenericPopup) {
                const r = await c.callGenericPopup('적용한 뒤에 이 칸이 또 바뀌었어요. 그래도 적용 전 내용으로 되돌릴까요?', c.POPUP_TYPE.CONFIRM);
                if (r !== c.POPUP_RESULT.AFFIRMATIVE && r !== true && r !== 1) return;
            }
            writeField(item.field, item.before ?? '');
            await flushCardSaves();
            say.success(`${item.label}을(를) 적용 전으로 되돌렸어요`);
        }
        item.undone = Date.now();
        cd.cardEpoch = (cd.cardEpoch || 0) + 1;
        await saveCharData(char, cd);
        renderApplyLog(cd);
        renderActiveStrip();
        if (!quiet) renderRescue();
    } catch (e) {
        if (quiet) throw e;
        btError(`되돌리기 실패: ${e.message}`);
    }
}

function applyBtn(cls, idx) {
    return `<button type="button" class="bt-iconbtn bt-applybtn ${cls}" data-idx="${idx}" title="카드에 적용">${ico('file-import')}</button>`;
}

function renderApplyLog(data) {
    syncLoreApplied(data);
    const el = $id('apply_log');
    if (!el) return;
    const log = data?.applyLog || [];
    if (!log.length) { el.innerHTML = '<p class="bt-note">아직 적용한 내용이 없어요. 결과 화면의 <i class="fa-solid fa-file-import"></i> 버튼으로 제안을 카드에 바로 넣을 수 있어요.</p>'; return; }
    const tagCls = { kept: 'ok', 'kept-manual': 'ok', reverted: 'warn', worse: 'bad', pending: 'busy', aborted: 'warn', unverified: 'warn', accepted: '' };
    el.innerHTML = log.map(item => {
        const v = item.verify;
        const tag = v ? `<span class="bt-tag bt-verify-tag ${tagCls[v.state] || ''}">${escapeHtml(VERIFY_LABEL[v.state] || v.state)}</span>` : '';
        const sum = verifySummaryText(v);
        const canVerify = !item.undone && v && ['unverified', 'aborted'].includes(v.state) && (item.kind === 'field' || baselineRunsFor(data, item).length);
        const canReapply = item.undone && v && ['reverted', 'worse'].includes(v.state) && ['field', 'lore'].includes(item.kind);
        return `
        <div class="bt-log-item ${item.undone ? 'undone' : ''}">
            <div class="bt-log-main">
                <b>${escapeHtml(item.label || '')} ${tag}</b>
                <small>${escapeHtml(new Date(item.time).toLocaleString())}${item.undone ? ' · 되돌림' : ''}${item.mode === 'merge' ? ' · 제자리에 고쳐 넣음' : ''}${sum ? ` · ${escapeHtml(sum)}` : ''}</small>
            </div>
            <div class="bt-log-btns">
            ${canVerify ? `<button type="button" class="bt-btn bt-btn-sm bt-verify" data-id="${item.id}">${ico('flask')}<span>검증</span></button>` : ''}
            ${canReapply ? `<button type="button" class="bt-btn bt-btn-sm bt-reapply" data-id="${item.id}">${ico('rotate-right')}<span>다시 적용</span></button>` : ''}
            ${item.undone ? '' : `<button type="button" class="bt-btn bt-btn-sm bt-undo" data-id="${item.id}">${ico('rotate-left')}<span>되돌리기</span></button>`}
            </div>
        </div>`;
    }).join('');
    el.querySelectorAll('.bt-undo').forEach(b => b.addEventListener('click', () => undoApply(Number(b.dataset.id))));
    el.querySelectorAll('.bt-verify').forEach(b => b.addEventListener('click', () => verifyApply(Number(b.dataset.id))));
    el.querySelectorAll('.bt-reapply').forEach(b => b.addEventListener('click', () => reapplyItem(getCurrentCharacter(), Number(b.dataset.id))));
}

// ---------------------------------------------------------------------------
// A/B comparison
// ---------------------------------------------------------------------------

function abPanelHtml() {
    return `
      <section class="bt-card" id="bt_ab_card">
        ${cardHead('A / B', '수정 전·후 비교', '카드를 고치기 전 테스트(A)와 똑같은 메시지로 고친 뒤 다시 테스트(B)해서 점수와 답장을 나란히 비교해요.')}
        <div id="bt_ab_status" class="bt-ab-status"></div>
        <div class="bt-actions bt-actions-split">
          <button type="button" id="bt_ab_runb" class="bt-btn bt-btn-primary">${ico('code-compare')}<span>같은 메시지로 B 테스트</span></button>
          <button type="button" id="bt_ab_pin" class="bt-btn">${ico('thumbtack')}<span>최근 테스트를 A로</span></button>
        </div>
      </section>`;
}

function renderAbPanel(data) {
    const el = $id('ab_status');
    if (!el) return;
    const runs = data?.runs || [];
    const a = runs.find(r => r.id === data?.abBaselineId);
    const latest = runs[0];
    const fmt = (r) => `${new Date(r.time).toLocaleString()} · ${r.script.length}턴${r.eval ? ` · <b style="color:${scoreColor(r.eval.overall)}">${r.eval.overall}%</b>` : ' · 평가 전'}`;
    el.innerHTML = a
        ? `<div class="bt-ab-row"><span class="bt-ab-badge">A</span><span>${fmt(a)}</span></div>
           ${latest && latest.id !== a.id ? `<div class="bt-ab-row"><span class="bt-ab-badge bt-ab-badge-b">최근</span><span>${fmt(latest)}</span></div>` : ''}`
        : '<p class="bt-note">아직 기준(A)이 없어요. 위에서 테스트를 한 번 돌리면 자동으로 A가 돼요.</p>';
    $id('ab_runb')?.classList.toggle('disabled', !a || running);
    $id('ab_pin')?.classList.toggle('disabled', !latest || (a && latest.id === a.id) || running);
}

async function runAbB() {
    const char = getCurrentCharacter();
    if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
    const cd = await loadCharData(char);
    const a = arr(cd.runs).find(r => r.id === cd.abBaselineId);
    if (!a) { toastr.warning('기준(A) 테스트가 없어요. 먼저 테스트를 한 번 돌려주세요.'); return; }
    if (!a.eval) {
        toastr.info('A는 아직 평가 전이라, B와 함께 비교하려면 A 채팅도 평가가 필요해요. A를 새로 돌리는 걸 추천해요.');
    }
    await runTest(a.script.length, { script: a.script, role: 'B' });
}

async function pinLatestAsA() {
    const char = getCurrentCharacter();
    if (!char) return;
    const cd = await loadCharData(char);
    if (!cd.runs?.length) return;
    cd.abBaselineId = cd.runs[0].id;
    await saveCharData(char, cd);
    renderAbPanel(cd);
    toastr.success('최근 테스트를 기준(A)으로 정했어요');
}

function renderAbCompare(data) {
    const el = $id('ab_compare');
    if (!el) return;
    const last = data?.abLast;
    const runs = data?.runs || [];
    const a = runs.find(r => r.id === last?.a);
    const b = runs.find(r => r.id === last?.b);
    if (!a || !b) { el.innerHTML = ''; return; }
    const sa = a.eval ? Number(a.eval.overall) || 0 : null;
    const sb = b.eval ? Number(b.eval.overall) || 0 : null;
    const sameMethod = !a.eval?.crit || !b.eval?.crit || (a.eval.method || '') === (b.eval.method || '');
    const catNames = [...new Set([...arr(a.eval?.categories), ...arr(b.eval?.categories)].map(c => c.name))];
    const catScore = (run, name) => { const c = arr(run.eval?.categories).find(x => x.name === name); return c ? Math.round(Number(c.score) || 0) : null; };
    const rows = catNames.map(n => {
        const x = catScore(a, n); const y = catScore(b, n);
        const d = sameMethod && x !== null && y !== null ? y - x : null;
        return `<div class="bt-ab-cat"><span>${escapeHtml(n)}</span><b>${x ?? '—'}</b><b>${y ?? '—'}</b><span class="bt-delta ${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${d === null ? '' : d === 0 ? '±0' : `${d > 0 ? '+' : ''}${d}`}</span></div>`;
    }).join('');
    const turns = a.script.map((msg, i) => `
        <details class="bt-disclosure bt-ab-turn">
            <summary><span>${i + 1}턴</span><small>${escapeHtml(truncate(msg, 60).replace(/\n/g, ' '))}</small>${ico('chevron-down')}</summary>
            <blockquote class="bt-quote">${escapeHtml(msg)}</blockquote>
            <div class="bt-ab-pair">
                <div><span class="bt-ab-badge">A</span><div class="bt-ab-reply">${escapeHtml(a.replies[i] || '(답장 없음)')}</div></div>
                <div><span class="bt-ab-badge bt-ab-badge-b">B</span><div class="bt-ab-reply">${escapeHtml(b.replies[i] || '(답장 없음)')}</div></div>
            </div>
        </details>`).join('');
    const cdiff = critRunDiff(a.eval, [b.eval], data);
    const critAB = cdiff && (cdiff.up.length || cdiff.down.length) ? `<section class="bt-card bt-crit-changes">${cardHead('', '기준별로 달라진 것')}
        ${cdiff.up.map(x => `<p class="up">${ico('arrow-up')} ${escapeHtml(x.text)} <small>A보다 B가 나아짐</small></p>`).join('')}
        ${cdiff.down.map(x => `<p class="down">${ico('arrow-down')} ${escapeHtml(x.text)} <small>B에서 나빠짐${x.weight >= 3 ? ' · ★★★' : ''}</small></p>`).join('')}</section>`
        : cdiff ? `<section class="bt-card bt-summary">${ico('equals')}<div class="bt-prose"><p>기준별 판정은 A와 B가 같아요.</p></div></section>` : '';
    const verdict = !sameMethod && sa !== null && sb !== null ? 'A와 B를 매긴 채점 방식이 달라서 점수를 비교할 수 없어요. A 테스트를 새로 돌려 주세요.'
        : sa === null || sb === null ? '한쪽이 평가 전이라 점수 비교는 못 했어요.'
        : sb - sa >= 3 ? `수정 후(B)가 ${sb - sa}점 더 높아요. 고친 게 효과가 있었어요.`
        : sa - sb >= 3 ? `수정 후(B)가 ${sa - sb}점 낮아요. 되돌리거나 다른 방향으로 고쳐 보세요.`
        : '점수 차이가 거의 없어요 (±2점은 평가 오차 범위예요). 아래 답장을 직접 비교해 보세요.';
    el.innerHTML = `
        <section class="bt-card bt-hero bt-hero-dual">
            <div class="bt-hero-pair">
                <div class="bt-hero-cell">${sa === null ? '<div class="bt-ring bt-ring-md"></div>' : ringHtml(sa, 'md')}<span class="bt-hero-caption">A · 수정 전</span></div>
                <div class="bt-hero-cell">${sb === null ? '<div class="bt-ring bt-ring-md"></div>' : ringHtml(sb, 'md')}<span class="bt-hero-caption">B · 수정 후 ${sa !== null && sb !== null && sameMethod ? deltaHtml(sb, sa) : ''}</span></div>
            </div>
            <div class="bt-hero-meta bt-hero-meta-center">
                <span class="bt-eyebrow">A / B</span>
                <h3>수정 전·후 비교</h3>
                <div class="bt-hero-sub"><span>같은 메시지 ${a.script.length}턴</span></div>
            </div>
        </section>
        <section class="bt-card bt-summary">${ico('scale-balanced')}<div class="bt-prose"><p>${escapeHtml(verdict)}</p></div></section>
        ${critAB}
        ${rows ? `<section class="bt-card">${cardHead('', '항목별 비교')}<div class="bt-ab-cats"><div class="bt-ab-cat bt-ab-head"><span>항목</span><b>A</b><b>B</b><span>차이</span></div>${rows}</div></section>` : ''}
        ${a.eval?.summary || b.eval?.summary ? `<section class="bt-card">${cardHead('', '총평 비교')}
            <div class="bt-ab-pair"><div><span class="bt-ab-badge">A</span><div class="bt-prose">${prose(a.eval?.summary || '')}</div></div><div><span class="bt-ab-badge bt-ab-badge-b">B</span><div class="bt-prose">${prose(b.eval?.summary || '')}</div></div></div></section>` : ''}
        <section class="bt-card">${cardHead('', '턴별 답장 비교', '같은 메시지에 A와 B가 어떻게 답했는지 펼쳐서 보세요.')}${turns}</section>
        <div class="bt-actions bt-actions-end"><button type="button" id="bt_ab_newa" class="bt-btn">${ico('thumbtack')}<span>B를 새 기준(A)으로</span></button></div>`;
    $id('ab_newa')?.addEventListener('click', async () => {
        const char = getCurrentCharacter();
        const cd = await loadCharData(char);
        cd.abBaselineId = b.id;
        await saveCharData(char, cd);
        renderAbPanel(cd);
        toastr.success('B를 새 기준(A)으로 정했어요');
    });
}


// ---------------------------------------------------------------------------
// Token diet (토큰 다이어트): compress card fields / lorebook entries / reference text
//
// Based on how SillyTavern builds the prompt:
//  - Description / Personality / Scenario / Character Note / prompt overrides are sent EVERY turn
//    (permanent tokens) → the real cost. Cutting them gives the chat more memory.
//  - First message is sent once; example dialogue gets pushed out as the chat grows → cheap.
//  - Keyword lorebook entries only cost tokens when their keyword shows up → moving situational
//    details there keeps them available without paying for them every turn.
// ---------------------------------------------------------------------------

const DIET_FIELD_MAP = {
    description: 'description', personality: 'personality', scenario: 'scenario', mesExamples: 'mes_example',
    system: 'system_prompt', jailbreak: 'post_history', charDepthPrompt: 'char_note', firstMessage: 'first_mes',
};

/** How often each part is actually sent to the model. */
const DIET_COST = {
    perm: { label: '매번 전송', desc: '모든 답장마다 들어가요' },
    once: { label: '처음 한 번', desc: '채팅 시작에만 쓰여요' },
    fade: { label: '길어지면 빠짐', desc: '채팅이 길어지면 밀려나요' },
    lorec: { label: '상시 로어북', desc: '매번 들어가요' },
    lorek: { label: '키워드 때만', desc: '키워드가 나올 때만 들어가요' },
};
const SPLITTABLE_FIELDS = ['description', 'personality', 'scenario', 'char_note'];

const DIET_LEVELS = {
    light: { label: '가볍게 (20~30%)', ratio: 0.75, rule: 'Remove only obvious redundancy, filler words, decorative separators and repeated info. Keep the writing style.' },
    normal: { label: '보통 (40~50%)', ratio: 0.55, rule: 'Merge repeated info, cut flowery filler, turn flat facts (appearance, likes, background) into compact lines. Keep behaviour cues as sentences.' },
    strong: { label: '강하게 (60~70%)', ratio: 0.35, rule: 'Keep only what changes how the character talks and acts. Flat facts become one compact trait line each. Drop background that never shows up in a scene.' },
};

const DIET_MODES = {
    compress: { label: '압축', desc: '같은 칸 안에서 짧게 정리해요' },
    split: { label: '로어북으로 나누기', desc: '핵심만 남기고 상황별 설정은 키워드 로어북으로 옮겨요' },
    pick: { label: '원문 고르기', desc: '문장을 다시 쓰지 않고 남길 원문만 골라요. 말투·대사가 그대로 남는 대신 덜 줄어요' },
};

/** v4.9.1: rewriting into another notation can shift results between models (He et al. 2024), so keep the card's own format. */
const DIET_FORMAT_RULE = '- Keep the original formatting style (prose, lists, bracket/W++/PList notation, headers). Do not convert it into JSON, W++ or any other notation.';

/** Research-based principles shared by every diet prompt. */
const DIET_PRINCIPLES = [
    'TOKEN-SAVING PRINCIPLES (from SillyTavern card-writing practice):',
    '- The test for every sentence: does it change how the character responds in a scene? If never, it costs tokens for nothing — cut it.',
    '- Say each fact ONCE. If the same trait appears in two places (or in another field shown as context), keep the stronger one.',
    '- Flat facts (appearance, age, height, likes/dislikes, job, family) compress well into short "Label: a, b, c" lines. Behaviour, voice and directorial cues do NOT — keep those as short, vivid sentences.',
    '- Remove decorative separators (═══, ★☆, ---, emoji dividers), repeated headers, markdown fluff and meta commentary to the reader.',
    '- Personality is conveyed best by what the character does and says, not by adjective piles: keep one concrete behaviour over five synonyms.',
    '- Example dialogue: 2-3 strong, distinct examples beat many similar ones. Drop the weakest or most repetitive examples; keep kept lines verbatim.',
    '- Situational details (a location, an event, a side character, an item) do not need to be in every turn — they belong in keyword lorebook entries.',
].join('\n');

function rawCardValue(char, applyKey) {
    const fromEditor = editorBelongsTo(char) ? readField(applyKey) : null;
    if (fromEditor !== null) return fromEditor;
    const d = char?.data || {};
    return String({
        description: char?.description, personality: char?.personality, scenario: char?.scenario,
        mes_example: char?.mes_example, first_mes: char?.first_mes, system_prompt: d.system_prompt,
        post_history: d.post_history_instructions, char_note: d.extensions?.depth_prompt?.prompt,
    }[applyKey] ?? '');
}

function fieldCost(key) {
    if (key === 'first_mes') return 'once';
    if (key === 'mes_example') return 'fade';
    return 'perm';
}

/** Everything that can be compressed, with raw text and token counts. */
async function dietTargets(char) {
    const out = [];
    for (const [docKey, label] of DOCTOR_FIELDS) {
        const key = DIET_FIELD_MAP[docKey];
        const text = rawCardValue(char, key);
        if (!text.trim()) continue;
        out.push({ id: `f:${key}`, kind: 'field', field: key, label, text, tokens: await countTokens(text), cost: fieldCost(key) });
    }
    const worldName = await resolveCharWorld(char);
    if (worldName) {
        try {
            const data = await loadWorld(worldName);
            for (const e of Object.values(data?.entries || {})) {
                if (e.disable || !String(e.content || '').trim()) continue;
                out.push({
                    id: `l:${e.uid}`, kind: 'lore', world: worldName, uid: e.uid,
                    label: `로어북: ${e.comment || arr(e.key).slice(0, 3).join(', ') || `#${e.uid}`}`,
                    text: String(e.content), tokens: await countTokens(String(e.content)), constant: !!e.constant,
                    cost: e.constant ? 'lorec' : 'lorek', comment: String(e.comment || ''), keys: arr(e.key).map(String),
                });
            }
        } catch (err) { console.warn(LOG, 'diet lore load failed', err); }
    }
    return out;
}

function pickTag(text, tag) {
    const m = String(text).match(new RegExp(`<${tag}>([\\s\\S]*?)(?:</${tag}>|$)`, 'i'));
    return m ? m[1].trim() : '';
}

function tagLines(text, tag) {
    return pickTag(text, tag).split('\n').map(x => x.replace(/^[\s\-*•·]+/, '').trim()).filter(x => x && !/^(없음|none|n\/a|-)$/i.test(x));
}

/** True when the model opened `<tag>` but never closed it (answer was cut off). */
function tagCutOff(tag) {
    return (raw) => {
        const t = stripReasoning(String(raw || ''));
        return new RegExp(`<${tag}>`, 'i').test(t) && !new RegExp(`</${tag}>`, 'i').test(t);
    };
}

/** Calls the model for a tagged (non-JSON) answer, continuing it if it was cut off. */
async function requestTagged({ system, prompt, maxTokens, lastTag, isCut: cutFn, label }) {
    const s = getSettings();
    const budget = Math.max(4000, maxTokens);
    let raw = await callLLM({ system, prompt, profileId: s.evalProfile, maxTokens: budget });
    const isCut = cutFn || tagCutOff(lastTag);
    if (isCut(raw)) raw = await continueIfCut(raw, { system, prompt, profileId: s.evalProfile, maxTokens: budget, isCut, label });
    return userNameToMacro(stripReasoning(raw), getCurrentCharacter()).text; // v4.9.2: tagged answers are card text
}

function parseDietOutput(raw) {
    const t = stripReasoning(String(raw || ''));
    let compressed = pickTag(t, 'compressed');
    if (!compressed) compressed = t.replace(/<\/?(?:removed|notes|fun_risk)>[\s\S]*$/i, '').trim();
    return { compressed, removed: tagLines(t, 'removed'), funRisk: tagLines(t, 'fun_risk') };
}

/** Split answers are cut if the core never closed, or the lore block opened but never closed. */
function splitCutOff(raw) {
    const t = stripReasoning(String(raw || ''));
    if (/<core>/i.test(t) && !/<\/core>/i.test(t)) return true;
    return /<lore>/i.test(t) && !/<\/lore>/i.test(t);
}

function parseLoreEntries(text) {
    const block = pickTag(text, 'lore');
    const out = [];
    for (const m of block.matchAll(/<entry>([\s\S]*?)(?:<\/entry>|$)/gi)) {
        const e = m[1];
        const name = pickTag(e, 'name');
        const keys = pickTag(e, 'keys').split(/[,，、\n]/).map(x => x.trim()).filter(Boolean).slice(0, 8);
        const content = pickTag(e, 'content');
        if (content && keys.length) out.push({ name: name || keys[0], keys, content });
    }
    return out;
}

function funProtectRules(charData) {
    return [
        '- PROTECT (never remove or water down, even if it costs tokens): directorial narration cues (how to show a trait on the page), state-change beats, escalation tiers with their triggers and cooldown, per-language speech mechanics and sample lines, prohibitions that name a replacement behavior, nickname/suffix systems, running gags and anecdotes, signature lines, subtext tells, scene hooks.',
        '- Cut ONLY: exact repetition, facts stated twice, trivia that never affects a scene, filler words, decorative formatting, over-long transitions.',
        '- If reaching the target length would require cutting protected material, stop above the target instead.',
        funGuard(charData),
    ].join('\n');
}

async function compressText({ text, label, kind, level, keepExamples, positive, isReference = false, protectFun = true, charData = null, context = '', toEnglish = false }) {
    const L = DIET_LEVELS[level] || DIET_LEVELS.normal;
    const inTok = await countTokens(text);
    const target = Math.max(40, Math.round(inTok * L.ratio));
    const system = [
        isReference
            ? 'You condense wiki/reference material about a fictional character into a compact reference used to judge roleplay accuracy.'
            : 'You compress SillyTavern character card text to save tokens while keeping roleplay quality exactly as good.',
        `Target length: about ${target} tokens (original ≈ ${inTok}). ${L.rule}`,
        isReference ? '' : DIET_PRINCIPLES,
        'Rules:',
        toEnglish ? `- Rewrite in compact English (big token saving).\n${pasteLangRule(charData, { fixStyle: false })}` : '- Keep the SAME language as the original. Do not translate.',
        (!toEnglish && !isReference) ? `- ${macroNameRule()}` : '',
        isReference ? '' : DIET_FORMAT_RULE,
        '- Keep every macro exactly as written ({{char}}, {{user}}, <START>, etc.).',
        '- Keep names, speech style, first-person pronoun, dialect, catchphrases, relationships, key backstory and anything that changes behaviour.',
        keepExamples ? '- Keep quoted lines / example dialogue VERBATIM (you may drop some examples, but never rewrite a kept line).' : '- You may shorten example lines, but keep the character\'s voice.',
        positive ? '- Rewrite only VAGUE prohibitions ("don\'t be OOC", "never be boring") as positive statements. Keep specific prohibitions that name a replacement behavior or define the character exactly as they are.' : '- Keep prohibitions as they are.',
        kind === 'lore' ? '- This is a lorebook entry: keep it about ONE topic, name its subject explicitly so it makes sense on its own, and keep it concise.' : '',
        isReference ? '- Focus on personality, speech, values, relationships, likes/dislikes and major events. Drop trivia (voice actors, merchandise, release dates, popularity polls).' : '- Do not invent anything new.',
        (!isReference && protectFun) ? funProtectRules(charData) : '',
        (!isReference && !protectFun) ? caehGuide(charData) : '',
        (!isReference && !protectFun) ? botTypeGuide(charData) : '',
        NO_SHIP_RULE,
        'Output format (no markdown fences):',
        '<compressed>',
        'the compressed text',
        '</compressed>',
        '<removed>',
        '- one line per piece of information you dropped or merged (in Korean)',
        '</removed>',
        '<fun_risk>',
        '- one line per flavor/fun element that became weaker, in Korean (leave empty if none)',
        '</fun_risk>',
    ].filter(Boolean).join('\n');
    const prompt = [
        context ? `[Other parts of this card — context for spotting duplicates only, do NOT output them]\n${truncate(context, 6000)}` : '',
        `[${label} — compress this]\n${text}`,
    ].filter(Boolean).join('\n\n');
    const raw = await requestTagged({ system: withCustom(system, 'diet'), prompt, maxTokens: Math.round(inTok * 2) + 2500, lastTag: 'compressed', label: `✂️ ${label}` });
    const out = parseDietOutput(raw);
    if (!out.compressed) throw new Error('요약 결과가 비어 있어요');
    return { ...out, mode: 'compress', before: inTok, after: await countTokens(out.compressed) };
}

/** Keeps the always-sent core in the field and moves situational details into keyword lorebook entries. */
async function splitToLore({ text, label, level, keepExamples, protectFun = true, charData = null, context = '', toEnglish = false }) {
    const L = DIET_LEVELS[level] || DIET_LEVELS.normal;
    const inTok = await countTokens(text);
    const target = Math.max(60, Math.round(inTok * L.ratio));
    const system = [
        'You reorganize a SillyTavern character card field to save PERMANENT tokens without losing any roleplay quality.',
        'The field below is sent to the model every single turn. Split it into:',
        '1) CORE — stays in the field: who the character is, how they talk (voice mechanics, pronouns, dialect, catchphrases), how they act, how they treat {{user}}, the fun engines. Everything needed in almost every scene.',
        '2) LORE ENTRIES — situational details needed only when a topic comes up: specific places, past events, side characters, items, organizations, hobbies in detail, abilities in detail. Each entry = one topic, with 2-6 trigger keywords people would actually type in chat (names, nicknames, in both the card language and common alternative spellings), and content written so it makes sense on its own (name the subject).',
        `Target CORE length: about ${target} tokens (original ≈ ${inTok}). ${L.rule}`,
        DIET_PRINCIPLES,
        'Rules:',
        toEnglish ? `- Rewrite CORE and lore content in compact English (big token saving).\n${pasteLangRule(charData, { keys: true, fixStyle: false })}` : '- Keep the SAME language as the original. Keep every macro exactly ({{char}}, {{user}}).',
        toEnglish ? '' : `- ${macroNameRule()}`,
        DIET_FORMAT_RULE,
        '- Nothing may be lost: every fact is either in CORE or in a lore entry (or listed in <removed> as a true duplicate).',
        '- Never move voice, personality core, relationship to {{user}}, or fun mechanics into lore — those must stay in CORE.',
        keepExamples ? '- Keep quoted lines verbatim.' : '',
        '- 0-6 entries. If nothing is situational, output an empty <lore></lore> and only tighten CORE.',
        protectFun ? funProtectRules(charData) : `${botTypeGuide(charData)}\n${caehGuide(charData)}`,
        NO_SHIP_RULE,
        'Output format (no markdown fences):',
        '<core>',
        'the text that stays in the field',
        '</core>',
        '<lore>',
        '<entry><name>short title</name><keys>keyword1, keyword2</keys><content>entry text</content></entry>',
        '</lore>',
        '<removed>',
        '- one line per duplicate you dropped (in Korean)',
        '</removed>',
        '<fun_risk>',
        '- one line per fun element that might become weaker, in Korean (leave empty if none)',
        '</fun_risk>',
    ].filter(Boolean).join('\n');
    const prompt = [
        context ? `[Other parts of this card — context only, do NOT output them]\n${truncate(context, 6000)}` : '',
        `[${label} — split this]\n${text}`,
    ].filter(Boolean).join('\n\n');
    const raw = await requestTagged({ system: withCustom(system, 'diet'), prompt, maxTokens: Math.round(inTok * 2.4) + 3000, isCut: splitCutOff, label: `🗂️ ${label}` });
    const core = pickTag(raw, 'core');
    if (!core) throw new Error('나누기 결과가 비어 있어요');
    const lore = parseLoreEntries(raw);
    for (const e of lore) e.tokens = await countTokens(e.content);
    return {
        mode: 'split', compressed: core, lore, removed: tagLines(raw, 'removed'), funRisk: tagLines(raw, 'fun_risk'),
        before: inTok, after: await countTokens(core),
    };
}

// --- v4.9.1: pick mode, result checks, cache-breaking macros, keyword checks ---
// Extractive "keep these sentences" beats rewriting for faithfulness (LLMLingua-2; Jha et al. 2024).

/** Cuts a field into units: lines; ``` blocks whole; <START> blocks whole in example dialogue; long lines at sentence ends outside quotes/macros. */
function dietUnits(text, field = '') {
    const src = String(text || '').replace(/\r\n?/g, '\n');
    if (field === 'mes_example') {
        return src.split(/(?=^<START>)/im).filter(b => b.trim()).map(b => ({ text: b.replace(/\s+$/, ''), sep: '\n', fixed: false }));
    }
    const units = [];
    const lines = src.split('\n');
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const sep = i < lines.length - 1 ? '\n' : '';
        if (/^\s*```/.test(line)) {
            let j = i;
            while (j + 1 < lines.length && !/^\s*```/.test(lines[j + 1])) j++;
            j = Math.min(j + 1, lines.length - 1);
            units.push({ text: lines.slice(i, j + 1).join('\n'), sep: j < lines.length - 1 ? '\n' : '', fixed: false });
            i = j;
            continue;
        }
        if (!line.trim()) { if (units.length) units[units.length - 1].sep += sep; continue; }
        if (/^\s*<START>\s*$/i.test(line)) { units.push({ text: line, sep, fixed: true }); continue; }
        const pieces = line.length > 300 ? splitSentencesSafe(line) : [{ text: line, sep: '' }];
        pieces.forEach((p, k) => units.push({ text: p.text, sep: k === pieces.length - 1 ? p.sep + sep : p.sep, fixed: false }));
    }
    return units;
}

/** Sentence cut after . ! ? 。！？… when not inside quotes, brackets or {{macros}}. */
function splitSentencesSafe(line) {
    const open = { '"': '"', '“': '”', '「': '」', '『': '』', '(': ')', '（': '）', '[': ']' };
    const stack = [];
    const out = [];
    let start = 0;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (line.startsWith('{{', i)) { const end = line.indexOf('}}', i); if (end > 0) { i = end + 1; continue; } }
        if (stack.length && ch === stack[stack.length - 1]) { stack.pop(); continue; }
        if (open[ch] && !(ch === '"' && stack[stack.length - 1] === '"')) { stack.push(open[ch]); continue; }
        if (!stack.length && /[.!?。！？…]/.test(ch) && /\s/.test(line[i + 1] || '')) {
            let j = i + 1;
            while (j < line.length && /\s/.test(line[j])) j++;
            out.push({ text: line.slice(start, i + 1), sep: line.slice(i + 1, j) });
            start = j;
            i = j - 1;
        }
    }
    if (start < line.length) out.push({ text: line.slice(start), sep: '' });
    return out.length ? out : [{ text: line, sep: '' }];
}

/** "1, 3-5, 99" → Set of valid unit numbers (1-based). */
function parseKeepList(raw, n) {
    const keep = new Set();
    for (const m of String(raw || '').matchAll(/(\d+)\s*[-~–]\s*(\d+)|(\d+)/g)) {
        const a = Number(m[1] || m[3]);
        const b = Number(m[2] || m[3]);
        for (let k = Math.max(1, Math.min(a, b)); k <= Math.min(n, Math.max(a, b)); k++) keep.add(k);
    }
    return keep;
}

/** Joins kept units verbatim; a dropped unit's line break is carried so lines never fuse. */
function rebuildUnits(units, keep) {
    let out = '';
    units.forEach((u, i) => {
        if (u.fixed || keep.has(i + 1)) { out += u.text + u.sep; return; }
        if (/\n/.test(u.sep) && out && !out.endsWith('\n')) out = out.replace(/[ \t]+$/, '') + '\n';
    });
    return out.replace(/\n{3,}/g, '\n\n').trim();
}

const PICK_LEVEL_RULE = {
    light: 'Drop only exact repeats, duplicated facts and decoration with nothing under it.',
    normal: 'Also drop trivia that never changes a scene.',
    strong: 'Keep only units that change how the character talks and acts, plus facts a scene really needs.',
};

/** Keeps chosen original units verbatim — nothing is rewritten. */
async function pickSentences({ text, label, kind, field = '', level, protectFun = true, charData = null, context = '' }) {
    const inTok = await countTokens(text);
    const units = dietUnits(text, field);
    const free = units.filter(u => !u.fixed).length;
    if (free < 3) throw new Error('나눌 문장이 너무 적어서 고를 수 없어요. 압축 방식을 써 주세요');
    const L = DIET_LEVELS[level] || DIET_LEVELS.normal;
    const target = Math.max(40, Math.round(inTok * L.ratio));
    const system = [
        'You shorten a SillyTavern character card field WITHOUT rewriting it: you only choose which numbered units to keep. Kept units are pasted back verbatim, so wording, voice and quoted lines stay exactly as written.',
        `Keep roughly ${target} of the original ≈ ${inTok} tokens. ${PICK_LEVEL_RULE[level] || PICK_LEVEL_RULE.normal}`,
        'Rules:',
        '- The test for every unit: does it change how the character responds in a scene? If never, it can go.',
        '- Drop exact repeats and facts stated twice (also when another part of the card shown as context already says it), and decoration such as separators or headers left with nothing under them.',
        '- Keep a header together with the lines under it, and a setup line together with its follow-up.',
        '- Keep the units that carry the character\'s voice, how they treat {{user}}, and any {{char}}/{{user}} macro rule.',
        field === 'mes_example' ? '- Each unit is one whole example block. Keep 2-3 strong, distinct examples and drop the weakest or most repetitive.' : '',
        kind === 'lore' ? '- This is a lorebook entry: keep the units that name its subject so it still makes sense on its own.' : '',
        protectFun ? funProtectRules(charData) : `${botTypeGuide(charData)}\n${caehGuide(charData)}`,
        NO_SHIP_RULE,
        'Output format (no markdown fences):',
        '<keep>comma-separated unit numbers and ranges, e.g. 1,2,5-9</keep>',
        '<removed>',
        '- one line per dropped unit or merged duplicate, in Korean (say what it was)',
        '</removed>',
        '<fun_risk>',
        '- one line per flavor/fun element that became weaker, in Korean (leave empty if none)',
        '</fun_risk>',
    ].filter(Boolean).join('\n');
    const prompt = [
        context ? `[Other parts of this card — context for spotting duplicates only]\n${truncate(context, 6000)}` : '',
        `[${label} — numbered units]\n${units.map((u, i) => `[${i + 1}]${u.fixed ? ' (always kept)' : ''} ${u.text}`).join('\n')}`,
    ].filter(Boolean).join('\n\n');
    const raw = await requestTagged({ system: withCustom(system, 'diet'), prompt, maxTokens: units.length * 6 + 1500, lastTag: 'keep', label: `🔎 ${label}` });
    const keepRaw = pickTag(raw, 'keep');
    if (!/\d/.test(keepRaw)) throw new Error('고른 번호를 읽지 못했어요');
    const keep = parseKeepList(keepRaw, units.length);
    if (![...keep].some(k => !units[k - 1].fixed)) throw new Error('남길 문장을 하나도 고르지 않았어요');
    const compressed = rebuildUnits(units, keep);
    return { mode: 'pick', compressed, removed: tagLines(raw, 'removed'), funRisk: tagLines(raw, 'fun_risk'), before: inTok, after: await countTokens(compressed) };
}

const DIET_MACROS = [['{{user}}', /\{\{user\}\}/gi], ['{{char}}', /\{\{char\}\}/gi], ['<START>', /<START>/gi]];
const DIET_QUOTE_RE = /"[^"\n]{4,400}"|“[^”\n]{4,400}”|「[^」\n]{4,400}」|『[^』\n]{4,400}』/g;

/** Names the result must not lose: the character's name and the lorebook's titles/keywords (no guessing at common nouns). */
function dietKnownNames(targets, persona = '') {
    const charName = String(ctx().name2 || '').trim();
    const raw = [charName];
    for (const t of targets) if (t.kind === 'lore') raw.push(t.comment, ...(t.keys || []));
    return [...new Set(raw.map(x => String(x || '').trim()))]
        .filter(x => [...x].length >= 2 && x.length <= 20 && x !== persona && !/^\/.+\/[a-z]*$/i.test(x) && !/^\{\{.*\}\}$/.test(x));
}

/** 0-token checks on a diet result: macros, persona name, length, quoted lines, names. Warnings only. */
function dietChecks(orig, r, { quotesKept = false, names = [], persona = '' } = {}) {
    const out = [];
    const src = String(orig || '');
    const after = [r.compressed || '', ...(r.lore || []).map(e => e.content)].join('\n');
    const count = (t, re) => (t.match(re) || []).length;
    for (const [m, re] of DIET_MACROS) {
        const a = count(src, re);
        const b = count(after, re);
        if (b < a) out.push(`${m} 표시가 ${a}개에서 ${b}개로 줄었어요. 빠진 곳이 없는지 보세요.`);
    }
    if (persona && !src.includes(persona) && after.includes(persona)) out.push(`유저 이름 “${persona}”이(가) 새로 들어갔어요. 카드 글에서는 {{user}}로 바꿔 주세요.`);
    if (r.after >= r.before) out.push('원본보다 줄지 않았어요. 적용하지 않아도 돼요.');
    if (quotesKept) {
        const changed = [...new Set(String(r.compressed || '').match(DIET_QUOTE_RE) || [])].filter(q => !src.includes(q));
        if (changed.length) out.push(`원문과 달라진 대사 ${changed.length}개: ${changed.slice(0, 2).map(q => truncate(q, 40)).join(' ')}`);
    }
    const lost = names.filter(n => src.includes(n) && !after.includes(n));
    if (lost.length) out.push(`원본에 있던 이름이 빠졌어요: ${lost.slice(0, 5).join(', ')}`);
    return out;
}

function dietCheckNote(r) {
    return r?.checks?.length ? `적용 전에 확인하세요: ${r.checks.join(' / ')}` : '';
}

/** Macros whose value changes every turn (SillyTavern macro docs). In always-sent text near the top they break prompt caching. {{pick}} is stable per chat, so it is left out. */
const VOLATILE_MACRO_RE = /\{\{\s*(?:random|roll|time(?:_UTC)?|date|weekday|isotime|isodate|datetimeformat|idle_?duration|timeDiff|lastMessage(?:Id)?|lastUserMessage|lastCharMessage|lastSwipeId|currentSwipeId|input|summary|getvar|getglobalvar)\b[^}]*\}\}|\{\{[.$][\w-]+\}\}/gi;
const CACHE_FRONT_FIELDS = ['description', 'personality', 'scenario', 'system_prompt'];

function volatileMacroLines(targets) {
    const out = [];
    for (const t of targets) {
        const front = (t.kind === 'field' && CACHE_FRONT_FIELDS.includes(t.field)) || t.cost === 'lorec';
        if (!front) continue;
        const found = String(t.text).match(VOLATILE_MACRO_RE) || [];
        if (!found.length) continue;
        const uniq = [...new Set(found.map(m => truncate(m, 28)))];
        out.push(`${t.label}: ${uniq.slice(0, 3).join(', ')}${found.length > 1 ? ` (${found.length}개)` : ''}`);
    }
    return out;
}

function cacheNoteHtml(targets) {
    const lines = volatileMacroLines(targets);
    if (!lines.length) return '';
    return `<div class="bt-diet-removed bt-diet-cache" role="note"><span>${ico('triangle-exclamation')} 프롬프트 캐시를 쓴다면 확인하세요</span>
        <p class="bt-note">매번 값이 바뀌는 매크로가 앞쪽 칸에 있어요. 캐시는 앞부분이 똑같아야 맞아서, 비용이 덜 줄 수 있어요. 뒤쪽(Post-History 지시 등)으로 옮기는 방법이 있어요. 캐시를 안 쓰면 신경 쓰지 않아도 돼요.</p>
        ${renderList(lines)}</div>`;
}

function recentChatTexts(n = 20) {
    return arr(ctx().chat).filter(m => m && !m.is_system && typeof m.mes === 'string').slice(-n).map(m => m.mes.toLowerCase());
}

/** One short note on how a keyword entry will fire (plain substring check, case-insensitive; regex keys are skipped). */
function dietKeywordNote(keys, { msgs = null, first = '', quietOk = false } = {}) {
    const ks = arr(keys).map(k => String(k).trim()).filter(k => k && !/^\/.+\/[a-z]*$/i.test(k));
    if (!ks.length) return '';
    const short = ks.find(k => [...k].length < 2);
    if (short) return `키워드 “${short}”는 너무 짧아서 엉뚱한 말에도 켜질 수 있어요`;
    const list = msgs ?? recentChatTexts(20);
    if (list.length < 6) return '';
    const low = ks.map(k => k.toLowerCase());
    const hits = list.filter(m => low.some(k => m.includes(k))).length;
    if (hits / list.length >= 0.5) return `최근 채팅 ${list.length}개 중 ${hits}개에서 켜져서 거의 매번 들어가요`;
    if (!quietOk && list.length >= 10 && !hits && !low.some(k => String(first).toLowerCase().includes(k))) return '최근 채팅에선 한 번도 안 켜졌어요 (필요할 때만 켜지는 건 정상이에요)';
    return '';
}

// --- replace-apply with backup ---

async function applyReplace(item, newText, { tag = '요약', note = '', noun = '', ask = true } = {}) {
    const nounText = noun || `${tag}본`;
    const char = getCurrentCharacter();
    if (!char) return;
    const c = ctx();
    if (c.menuType === 'create') { toastr.warning('새 캐릭터 만들기 화면에서는 적용할 수 없어요'); return; }
    let text = newText;
    let verify = false;
    if (item.kind === 'field' && (verifying || running)) { toastr.warning('지금은 테스트·검증이 진행 중이에요. 끝난 뒤 적용해 주세요.'); return false; }
    if (ask && c.callGenericPopup) { // ask=false: the caller already confirmed (e.g. "apply all")
        const wrap = document.createElement('div');
        wrap.className = 'bt-apply-dialog';
        wrap.innerHTML = `
            <h3>${escapeHtml(item.label)} 바꾸기</h3>
            <p class="bt-apply-note">지금 내용을 아래 <b>${escapeHtml(nounText)}</b>(으)로 <b>바꿔요</b>. 필요하면 직접 고친 뒤 <b>적용</b>을 누르세요. 원래 내용은 백업돼서 <b>도구 → 적용 기록</b>에서 되돌릴 수 있어요.</p>
            ${note ? `<p class="bt-apply-reason">${escapeHtml(note)}</p>` : ''}
            <label>새 내용 <textarea class="bt-apply-text" rows="16"></textarea></label>
            ${item.kind === 'field' ? `<label class="bt-apply-verify"><input type="checkbox" class="bt-apply-vcheck" ${getSettings().verifyAfterApply ? 'checked' : ''}> 적용한 뒤 같은 대본으로 전/후 테스트해서, 나빠지면 되돌리기</label>` : ''}`;
        wrap.querySelector('textarea').value = newText;
        const res = await c.callGenericPopup(wrap, c.POPUP_TYPE.CONFIRM, '', { okButton: '적용', cancelButton: '취소', wide: true, allowVerticalScrolling: true });
        if (res !== c.POPUP_RESULT.AFFIRMATIVE && res !== true && res !== 1) return false;
        text = wrap.querySelector('textarea').value;
        verify = !!wrap.querySelector('.bt-apply-vcheck')?.checked;
        if (getCurrentCharacter()?.avatar !== char.avatar) { toastr.warning('그사이 캐릭터가 바뀌어서 적용하지 않았어요'); return false; }
    }
    try {
        if (item.kind === 'lore') {
            const data = await loadWorld(item.world);
            const e = data?.entries?.[item.uid];
            if (!e) throw new Error('로어북 항목을 찾지 못했어요');
            const before = String(e.content || '');
            e.content = text;
            await saveWorld(item.world, data);
            try { c.reloadWorldInfoEditor?.(item.world, true); } catch { /* optional */ }
            await logApply(char, { kind: 'lore-edit', label: `${item.label} (${tag})`, world: item.world, uid: item.uid, before, after: text });
        } else {
            const before = readField(item.field);
            if (before === null) throw new Error(editorProblem());
            const epochBefore = (await loadCharData(char)).cardEpoch || 0;
            const beforeHash = cardHashNow(char);
            writeField(item.field, text);
            const itemId = await logApply(char, { kind: 'field', field: item.field, label: `${item.label} (${tag})`, before, after: text, epochBefore, beforeHash, verify: { state: verify ? 'pending' : 'unverified' } });
            const saved = await flushCardSaves();
            toastr.success(`${item.label}을(를) ${nounText}(으)로 바꿨어요 (원본 백업됨)`);
            if (verify && saved) verifyApply(itemId); // runs in the background; the strip shows progress
            else if (verify) { await setVerifyState(char, itemId, { state: 'unverified' }); toastr.warning('저장이 확인되지 않아서 검증은 건너뛰었어요'); }
            return true;
        }
        toastr.success(`${item.label}을(를) ${nounText}(으)로 바꿨어요 (원본 백업됨)`);
        return true;
    } catch (e) {
        btError(`적용 실패: ${e.message}`);
        return false;
    }
}

/** Split apply: core → field (backup), each entry → new keyword lorebook entry (undoable). */
async function applySplit(item, r) {
    const char = getCurrentCharacter();
    if (!char) return false;
    const worldName = charWorldName(char);
    if (r.lore.length && !worldName) {
        toastr.warning('이 캐릭터에 연결된 로어북이 없어요. 캐릭터 편집 화면의 🌐 버튼으로 로어북을 연결한 뒤 다시 적용하세요.');
        return false;
    }
    const note = [r.lore.length ? `적용하면 “${worldName}” 로어북에 키워드 항목 ${r.lore.length}개가 새로 생겨요. 적용 기록에서 하나씩 되돌릴 수 있어요.` : '', dietCheckNote(r)].filter(Boolean).join(' ');
    const ok = await applyReplace(item, r.compressed, { tag: '핵심', note });
    if (!ok) return false;
    let added = 0;
    for (const e of r.lore) {
        try {
            const uid = await addLoreEntry(worldName, { comment: e.name, keys: e.keys, content: e.content });
            await logApply(char, { kind: 'lore', label: `로어북: ${e.name} (나누기)`, world: worldName, uid, after: e.content });
            added++;
        } catch (err) { btError(`로어북 항목 추가 실패: ${err.message}`); }
    }
    if (added) toastr.success(`키워드 로어북 항목 ${added}개를 추가했어요`);
    return true;
}

// --- UI ---

let dietCache = [];      // current targets
let dietResults = {};    // id -> result

function dietTipsHtml() {
    const tips = [
        ['매번 들어가는 칸부터', 'Description·Personality·Scenario·Character Note는 답장마다 전부 다시 들어가요. 여기가 길수록 AI가 기억하는 채팅 길이가 줄어요. 첫 메시지는 한 번만, 예시 대사는 채팅이 길어지면 밀려나서 부담이 작아요.'],
        ['장면을 바꾸지 않는 문장은 뺄 것', '이 문장이 없어도 캐릭터 답장이 똑같다면 토큰만 쓰는 문장이에요. 키·생일·설정 잡지식이 대표적이에요.'],
        ['한 번만 말하기', '같은 성격을 Description과 Personality에 두 번 쓰지 않아도 돼요. 더 생생한 쪽 하나만 남겨요.'],
        ['사실은 짧게, 연출은 문장으로', '외모·좋아하는 것 같은 단순 사실은 "좋아하는 것: A, B" 한 줄이면 충분해요. 말투·행동·연출 지시는 문장으로 남겨야 롤플이 살아요.'],
        ['상황별 설정은 로어북으로', '특정 장소·사건·주변 인물·아이템은 키워드가 나올 때만 들어가게 로어북으로 옮기면 필요할 때만 토큰을 써요.'],
        ['예시 대사는 2~3개면 충분', '비슷한 예시 여러 개보다, 서로 다른 모습을 보여주는 좋은 예시 2~3개가 성격 전달에 더 효과적이에요.'],
        ['장식은 빼기', '═══, ★, 이모지 구분선, 반복되는 제목은 AI에게 의미 없이 토큰만 써요.'],
    ];
    return `<details class="bt-disclosure bt-disclosure-sm bt-diet-tips"><summary><span>${ico('lightbulb')} 롤플 품질 지키면서 줄이는 요령</span>${ico('chevron-down')}</summary>
        <ol class="bt-diet-tiplist">${tips.map(([t, d]) => `<li><b>${t}</b><span>${d}</span></li>`).join('')}</ol></details>`;
}

function dietCardHtml() {
    return `
      <section class="bt-card" id="bt_diet_card">
        ${cardHead('Token diet', '토큰 다이어트', '매번 들어가는 토큰부터 줄여서 채팅 기억을 늘려요. 캐릭터성과 재미는 그대로 두고, 결과를 확인한 뒤 원하는 것만 적용하세요.')}
        <div class="bt-diet-perm" id="bt_diet_perm"></div>
        <div class="bt-diet-list" id="bt_diet_list"><p class="bt-note">불러오는 중…</p></div>
        <div class="bt-grid2">
          ${field('방식', `<select id="bt_diet_mode" class="bt-input">${Object.entries(DIET_MODES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>`)}
          ${field('줄이는 정도', `<select id="bt_diet_level" class="bt-input">${Object.entries(DIET_LEVELS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>`)}
        </div>
        <p class="bt-note" id="bt_diet_modenote"></p>
        <div class="bt-field bt-diet-sum"><span class="bt-field-label">선택한 항목</span><b id="bt_diet_sum">0 토큰</b></div>
        <div class="bt-switches">
          ${toggle('diet_protect', '재미 요소 보호 (추천)', '연출 지시·모드 전환·트리거·개그·별명 규칙·샘플 대사는 줄이지 않아요')}
          ${toggle('diet_keepex', '대사는 그대로 두기', '예시 대사·인용 대사는 문장을 바꾸지 않고 개수만 줄여요')}
          ${toggle('diet_positive', '막연한 금지문만 긍정문으로', '대체 행동이 붙은 구체적인 금지문은 그대로 둬요')}
          ${toggle('diet_en', '영어로 바꿔서 더 줄이기', '설명은 영어로, 고유명사는 한국어(+원어)로, 대사는 원래 언어로 남겨요')}
        </div>
        ${dietTipsHtml()}
        <div class="bt-actions">
          <button type="button" id="bt_diet_run" class="bt-btn bt-btn-primary bt-btn-wide">${ico('scissors')}<span>선택한 항목 줄이기</span></button>
        </div>
      </section>
      <div id="bt_diet_results" class="bt-result"></div>`;
}

function updateDietSum() {
    const ids = [...document.querySelectorAll('#bt_panel .bt-diet-check:checked')].map(x => x.value);
    const sum = dietCache.filter(t => ids.includes(t.id)).reduce((a, t) => a + t.tokens, 0);
    const el = $id('diet_sum');
    if (el) el.textContent = `${ids.length}개 · ${sum.toLocaleString()} 토큰`;
}

function updateDietModeNote() {
    const mode = $id('diet_mode')?.value || 'compress';
    const el = $id('diet_modenote');
    if (!el) return;
    const world = charWorldName(getCurrentCharacter());
    el.textContent = mode === 'split'
        ? `${DIET_MODES.split.desc}. Description·Personality·Scenario·Character Note에만 쓰여요 (다른 칸은 압축). ${world ? `적용하면 “${world}” 로어북에 항목이 생겨요.` : '⚠️ 연결된 로어북이 없어서 적용하려면 먼저 로어북을 연결해야 해요.'}`
        : mode === 'pick'
            ? `${DIET_MODES.pick.desc}. 문장이 3개보다 적은 칸은 고를 게 없어서 건너뛰어요. “영어로 바꿔서 더 줄이기”는 이 방식에 쓰이지 않아요.`
            : `${DIET_MODES.compress.desc}.`;
}

function isDefaultDietPick(t) {
    if (t.cost === 'perm') return t.tokens >= 300;
    if (t.cost === 'lorec') return t.tokens >= 200;
    return false; // first message / examples / keyword lore are cheap — opt in manually
}

async function refreshDietList() {
    const list = $id('diet_list');
    const char = getCurrentCharacter();
    if (!list) return;
    if (!char) { list.innerHTML = '<p class="bt-note">캐릭터 채팅을 열어주세요.</p>'; return; }
    dietCache = await dietTargets(char);
    const permEl = $id('diet_perm');
    const permTok = dietCache.filter(t => t.cost === 'perm' || t.cost === 'lorec').reduce((a, t) => a + t.tokens, 0);
    if (permEl) {
        const lvl = permTok <= 1200 ? ['good', '가벼워요'] : permTok <= 2500 ? ['ok', '보통이에요'] : ['warn', '무거운 편이에요'];
        permEl.innerHTML = dietCache.length ? `
            <div class="bt-diet-permbox bt-diet-perm-${lvl[0]}">
                <span class="bt-eyebrow">매번 들어가는 토큰</span>
                <b>${permTok.toLocaleString()}</b>
                <small>${lvl[1]} · 답장마다 이만큼이 채팅 기억 대신 쓰여요</small>
            </div>${cacheNoteHtml(dietCache)}` : '';
    }
    if (!dietCache.length) { list.innerHTML = '<p class="bt-note">줄일 내용이 없어요.</p>'; return; }
    const order = { perm: 0, lorec: 1, once: 2, fade: 3, lorek: 4 };
    const sorted = [...dietCache].sort((a, b) => (order[a.cost] - order[b.cost]) || (b.tokens - a.tokens));
    const max = Math.max(...dietCache.map(t => t.tokens), 1);
    const msgs = recentChatTexts(20);
    for (const t of dietCache) if (t.cost === 'lorek') t.kwNote = dietKeywordNote(t.keys, { msgs, first: rawCardValue(char, 'first_mes') });
    list.innerHTML = sorted.map(t => `
        <label class="bt-diet-row">
            <input type="checkbox" class="bt-diet-check" value="${escapeHtml(t.id)}" ${isDefaultDietPick(t) ? 'checked' : ''}>
            <span class="bt-checkmark" aria-hidden="true">${ico('check')}</span>
            <span class="bt-diet-label"><b>${escapeHtml(t.label)}</b><small class="bt-diet-kind bt-diet-kind-${t.cost}" title="${escapeHtml(DIET_COST[t.cost].desc)}">${DIET_COST[t.cost].label}</small>${t.kwNote ? `<small class="bt-diet-kwnote">${escapeHtml(t.kwNote)}</small>` : ''}</span>
            <span class="bt-tokrow-bar"><i style="width:${Math.max(2, t.tokens / max * 100)}%"></i></span>
            <span class="bt-tokrow-n">${t.tokens.toLocaleString()}</span>
        </label>`).join('');
    list.querySelectorAll('.bt-diet-check').forEach(cb => cb.addEventListener('change', updateDietSum));
    updateDietSum();
    updateDietModeNote();
}

function renderDietResults() {
    const el = $id('diet_results');
    if (!el) return;
    const items = Object.values(dietResults).map(r => r.target).filter(Boolean);
    if (!items.length) { el.innerHTML = ''; return; }
    const totalBefore = items.reduce((a, t) => a + dietResults[t.id].before, 0);
    const totalAfter = items.reduce((a, t) => a + (dietResults[t.id].error ? dietResults[t.id].before : dietResults[t.id].after), 0);
    const pct = totalBefore ? Math.round((1 - totalAfter / totalBefore) * 100) : 0;
    el.innerHTML = `
        <section class="bt-card bt-diet-hero">
            <div><span class="bt-eyebrow">결과</span><h3>${totalBefore.toLocaleString()} → ${totalAfter.toLocaleString()} 토큰</h3></div>
            <span class="bt-diet-pct">−${pct}%</span>
        </section>
        ${items.map(t => {
            const r = dietResults[t.id];
            if (r.error) return `<section class="bt-card bt-card-warn">${cardHead('', escapeHtml(t.label), `실패: ${escapeHtml(r.error)}`)}</section>`;
            const p = r.before ? Math.round((1 - r.after / r.before) * 100) : 0;
            const lore = r.mode === 'split' && r.lore?.length ? `
                <div class="bt-diet-lore">
                    <span>${ico('book')} 키워드 로어북으로 옮길 항목 ${r.lore.length}개 <small>키워드가 나올 때만 들어가요</small></span>
                    ${r.lore.map(e => `<details class="bt-disclosure bt-disclosure-sm"><summary><span><b>${escapeHtml(e.name)}</b> <small class="bt-muted">${escapeHtml(e.keys.join(', '))} · ${e.tokens ?? ''} 토큰</small>${e.kwNote ? ` <small class="bt-diet-kwnote">${escapeHtml(e.kwNote)}</small>` : ''}</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(e.content)}</pre></details>`).join('')}
                </div>` : '';
            return `<section class="bt-card">
                <div class="bt-diet-head"><h4>${escapeHtml(t.label)}${r.mode === 'split' ? ' <small class="bt-muted">· 나누기</small>' : r.mode === 'pick' ? ' <small class="bt-muted">· 원문 고르기</small>' : ''}</h4><span class="bt-diet-tok">${r.before.toLocaleString()} → <b>${r.after.toLocaleString()}</b> <span class="bt-delta ${p > 0 ? 'up' : 'down'}">−${p}%</span></span></div>
                ${r.checks?.length ? `<div class="bt-diet-removed bt-diet-checks" role="note"><span>${ico('triangle-exclamation')} 적용 전에 확인하세요</span>${renderList(r.checks)}</div>` : ''}
                ${r.funRisk?.length ? `<div class="bt-diet-removed bt-diet-funrisk"><span>${ico('masks-theater')} 재미가 줄어들 수 있는 부분</span>${renderList(r.funRisk)}</div>` : ''}
                ${r.removed?.length ? `<div class="bt-diet-removed"><span>빠지거나 합쳐진 내용</span>${renderList(r.removed)}</div>` : ''}
                <details class="bt-disclosure bt-disclosure-sm"><summary><span>원래 내용 보기</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(r.original ?? t.text)}</pre></details>
                ${r.mode === 'split' ? '<div class="bt-diet-sub">칸에 남는 핵심</div>' : ''}
                <pre class="bt-paste bt-diet-out">${escapeHtml(r.compressed)}</pre>
                ${lore}
                <div class="bt-actions bt-actions-end">
                    <button type="button" class="bt-btn bt-btn-sm bt-diet-copy" data-id="${escapeHtml(t.id)}">${ico('copy')}<span>복사</span></button>
                    ${t.kind === 'lore' || t.field ? `<button type="button" class="bt-btn bt-btn-sm bt-btn-primary bt-diet-apply" data-id="${escapeHtml(t.id)}">${ico('file-import')}<span>적용</span></button>` : ''}
                </div>
            </section>`;
        }).join('')}`;
    el.querySelectorAll('.bt-diet-copy').forEach(b => b.addEventListener('click', () => {
        const r = dietResults[b.dataset.id];
        if (!r) return;
        const extra = r.mode === 'split' && r.lore?.length ? `\n\n${r.lore.map(e => `[로어북: ${e.name} | 키워드: ${e.keys.join(', ')}]\n${e.content}`).join('\n\n')}` : '';
        copyText((r.compressed || '') + extra);
    }));
    el.querySelectorAll('.bt-diet-apply').forEach(b => b.addEventListener('click', async () => {
        const r = dietResults[b.dataset.id];
        const t = r?.target;
        if (!t || !r) return;
        const ok = r.mode === 'split' ? await applySplit(t, r) : await applyReplace(t, r.compressed, { note: dietCheckNote(r) });
        if (ok) { b.classList.add('disabled'); b.querySelector('span').textContent = '적용됨'; runDoctorLocal(true); refreshDietList(); }
    }));
}

async function runDiet() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const ids = [...document.querySelectorAll('#bt_panel .bt-diet-check:checked')].map(x => x.value);
    const targets = dietCache.filter(t => ids.includes(t.id));
    if (!targets.length) { toastr.warning('줄일 항목을 골라주세요'); return; }
    const level = $id('diet_level').value;
    const mode = $id('diet_mode').value;
    const keepExamples = $id('diet_keepex').checked;
    const positive = $id('diet_positive').checked;
    const protectFun = $id('diet_protect').checked;
    const toEnglish = $id('diet_en').checked;
    const dietCharData = await loadCharData(getCurrentCharacter());
    // other permanent parts as context so duplicates across fields can be merged
    const contextFor = (t) => dietCache.filter(x => x.id !== t.id && (x.cost === 'perm' || x.cost === 'lorec'))
        .map(x => `### ${x.label}\n${truncate(x.text, 1500)}`).join('\n\n');
    // v4.9.1: inputs for the 0-token result checks
    const c0 = ctx();
    const charName = String(c0.name2 || '').trim();
    const userName = String(c0.name1 || '').trim();
    const names = dietKnownNames(dietCache, userName);
    const persona = [...userName].length >= 2 && userName !== charName && !/^\{\{user\}\}$/i.test(userName) && !names.includes(userName) ? userName : '';
    const quotesStay = !toEnglish || getSettings().pasteKeepLines !== false;
    const msgs = recentChatTexts(20);
    running = true;
    stopRequested = false;
    updateRunState();
    dietResults = {};
    try {
        for (const [i, t] of targets.entries()) {
            if (stopRequested) break;
            const split = mode === 'split' && t.kind === 'field' && SPLITTABLE_FIELDS.includes(t.field);
            const pick = mode === 'pick';
            try {
                const common = { text: t.text, label: t.label, level, keepExamples: keepExamples || t.field === 'mes_example', protectFun, charData: dietCharData, context: contextFor(t), toEnglish };
                dietResults[t.id] = await withTimer(`${split ? '🗂️' : pick ? '🔎' : '✂️'} (${i + 1}/${targets.length}) ${t.label} ${split ? '나누는' : pick ? '고르는' : '줄이는'} 중…`,
                    split ? splitToLore(common) : pick ? pickSentences({ ...common, kind: t.kind, field: t.field || '' }) : compressText({ ...common, kind: t.kind, positive }));
                const r = dietResults[t.id];
                r.original = t.text;
                r.target = { ...t };
                r.checks = dietChecks(t.text, r, { quotesKept: common.keepExamples && quotesStay, names, persona });
                for (const e of r.lore || []) e.kwNote = dietKeywordNote(e.keys, { msgs, quietOk: true });
            } catch (e) {
                dietResults[t.id] = { error: e.message, before: t.tokens, target: { ...t } };
            }
            renderDietResults();
        }
        const done = Object.values(dietResults).filter(r => !r.error);
        const saved = done.reduce((a, r) => a + (r.before - r.after), 0);
        setStatus(`✅ 토큰 다이어트 완료 — 매번 ${saved.toLocaleString()} 토큰 줄일 수 있어요`);
        toastr.success(`${saved.toLocaleString()} 토큰을 줄일 수 있어요. 확인 후 적용하세요.`);
        setMinimized(false);
        scrollPanelTo($id('diet_results'));
    } finally {
        running = false;
        updateRunState();
    }
}

async function runReferenceDiet() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
    const ta = $id('reftext');
    const text = ta.value.trim();
    if (!text) { toastr.warning('원작 자료가 비어 있어요'); return; }
    running = true;
    updateRunState();
    try {
        const r = await withTimer('✂️ 원작 자료 요약 중…', compressText({ text: truncate(text, 60000), label: '원작 자료', kind: 'reference', level: 'normal', keepExamples: true, positive: false, isReference: true }));
        if (!String(r.compressed || '').trim() || r.after >= r.before) throw new Error('요약했더니 오히려 길어지거나 비어서, 원래 자료를 그대로 뒀어요');
        const cd = await loadCharData(char);
        cd.refBackup = ta.value; // what is on screen right now (may be unsaved edits)
        cd.refText = r.compressed;
        await saveCharData(char, cd, { hand: ['refText', 'refBackup'] });
        ta.value = r.compressed;
        updateRefCount();
        $id('ref_undo').style.display = '';
        setStatus(`✅ 원작 자료 요약 완료 — ${r.before.toLocaleString()} → ${r.after.toLocaleString()} 토큰`);
        toastr.success('원작 자료를 요약했어요. 마음에 안 들면 되돌리기를 누르세요.');
    } catch (e) {
        setStatus(`❌ 요약 실패: ${e.message}`);
        btError(`요약 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

async function undoReferenceDiet() {
    const char = getCurrentCharacter();
    if (!char) return;
    const cd = await loadCharData(char);
    if (!cd.refBackup) return;
    cd.refText = cd.refBackup;
    cd.refBackup = '';
    await saveCharData(char, cd, { hand: ['refText', 'refBackup'] });
    $id('reftext').value = cd.refText;
    updateRefCount();
    $id('ref_undo').style.display = 'none';
    toastr.success('원작 자료를 요약 전으로 되돌렸어요');
}

function bindDietUI() {
    $id('diet_run').addEventListener('click', runDiet);
    $id('diet_keepex').checked = true;
    $id('diet_positive').checked = true;
    $id('diet_level').value = 'light';
    $id('diet_mode').value = 'compress';
    $id('diet_mode').addEventListener('change', updateDietModeNote);
    $id('diet_protect').checked = true;
    $id('ref_diet').addEventListener('click', runReferenceDiet);
    $id('ref_undo').addEventListener('click', undoReferenceDiet);
    updateDietModeNote();
    bindRestyleUI();
}


// ---------------------------------------------------------------------------
// Restyle (기준 스타일로 고치기): rewrite this card in the creator's proven fun style
// ---------------------------------------------------------------------------

const RESTYLE_FIELDS = [
    ['description', 'Description'],
    ['personality', 'Personality'],
    ['scenario', 'Scenario'],
    ['first_mes', '첫 메시지'],
    ['mes_example', '예시 대사'],
    ['char_note', 'Character Note'],
];

const RESTYLE_LEVELS = {
    light: { label: '살짝 — 연출·장치만 더하기', rule: 'Keep the existing structure and nearly all sentences. ADD the missing techniques from the style (directorial cues, visible state beats, replacement behaviors for prohibitions, running bits, a hook) and tighten wording. Length may grow by up to 25%.' },
    normal: { label: '보통 — 스타일대로 다시 정리', rule: 'Reorganize the text so it follows the style\'s structure and techniques. Rewrite weak parts, keep strong parts. Length should stay within ±30% of the original.' },
    bold: { label: '과감하게 — 새로 쓰기', rule: 'Rewrite from scratch in the style, using every fact of the original. Structure, order and phrasing may all change. Length within ±40%.' },
};

let restyleResults = {};
let restyleAvatar = ''; // the character the results belong to

/** v4.18.0: results of another character must not stay on screen: 적용 would write them into the open card. */
function syncRestyle(char) {
    if (!restyleAvatar || restyleAvatar === char?.avatar) return;
    restyleResults = {};
    restyleAvatar = '';
    renderRestyleResults();
}

// v4.9.0: the shape of a card field, measured locally (no AI, 0 tokens).
const SHAPE_BULLET_RE = /^(?:[-*•·◦▪]|\d{1,2}[.)])\s/;
const SHAPE_HEAD_RE = /^(?:#{1,6}\s|\[[^\]\n]{1,40}\]$|【[^】\n]{1,30}】$|<(?!START>)[A-Za-z_][\w-]*>$|={2,}|-{3,}$)/;
const SHAPE_QUOTE_RE = /"[^"\n]{1,400}"|“[^”\n]{1,400}”|「[^」\n]{1,400}」|『[^』\n]{1,400}』/g;
const SHAPE_ENDING = { question: ['질문', 'a question'], dialogue: ['대사', 'a spoken line'], narration: ['서술·행동', 'narration/action'] };

function measureShape(text, key, tokens) {
    const t = String(text || '').trim();
    if (!t) return null;
    const lines = t.split('\n').map(x => x.trim()).filter(Boolean);
    const count = (re) => (t.match(re) || []).length;
    const quoted = (t.match(SHAPE_QUOTE_RE) || []).reduce((a, q) => a + q.length, 0);
    const sents = splitSentences(t);
    const m = {
        tokens: Number(tokens) || 0,
        lines: lines.length,
        bulletPct: Math.round(lines.filter(l => SHAPE_BULLET_RE.test(l)).length / lines.length * 100),
        headings: lines.filter(l => SHAPE_HEAD_RE.test(l)).length,
        brackets: count(/\[[^\]\n]{1,80}\]/g),
        wpp: count(/[\p{L}\p{N}_]+\s*\(\s*"/gu) >= 3,
        tags: count(/<\/?[A-Za-z_][\w-]*>/g) - count(/<START>/gi),
        bold: count(/\*\*[^*\n]+\*\*/g),
        actions: count(/(?<!\*)\*[^*\n]{2,}\*(?!\*)/g),
        dialoguePct: Math.round(quoted / t.length * 100),
        avgSentence: sents.length ? Math.round(sents.reduce((a, x) => a + x.length, 0) / sents.length) : 0,
        short: (Number(tokens) || 0) < 30,
    };
    if (key === 'first_mes') {
        const last = lines[lines.length - 1];
        m.ending = /[?？][\s"”」』*)]*$/.test(last) ? 'question' : /["”」』][\s*)]*$/.test(last) ? 'dialogue' : 'narration';
    }
    if (key === 'mes_example') m.starts = count(/<START>/gi);
    return m;
}

/** One line about a measured shape: Korean for the screen, English for prompts. */
function shapeText(m, en = false) {
    if (!m) return '';
    const w = en
        ? [`${m.tokens} tokens`, `${m.lines} lines`, `list lines ${m.bulletPct}%`, `headings ${m.headings}`, `quoted dialogue ${m.dialoguePct}% of characters`, `average sentence ${m.avgSentence} characters`]
        : [`${m.tokens.toLocaleString()}토큰`, `${m.lines}줄`, `목록 ${m.bulletPct}%`, `제목 ${m.headings}개`, `대사 ${m.dialoguePct}%`, `문장 평균 ${m.avgSentence}자`];
    if (m.wpp) w.push(en ? 'W++ style' : 'W++ 형식');
    if (m.brackets) w.push(en ? `[brackets] ${m.brackets}` : `[대괄호] ${m.brackets}개`);
    if (m.tags > 0) w.push(en ? `<tags> ${m.tags}` : `<태그> ${m.tags}개`);
    if (m.bold) w.push(en ? `**bold** ${m.bold}` : `**굵게** ${m.bold}개`);
    if (m.actions) w.push(en ? `*action* ${m.actions}` : `*행동* ${m.actions}개`);
    if (m.starts !== undefined) w.push(en ? `<START> blocks ${m.starts}` : `<START> ${m.starts}개`);
    if (m.greetings > 1) w.push(en ? `${m.greetings} greetings` : `인사말 ${m.greetings}개`);
    if (m.ending) w.push(en ? `ends with ${SHAPE_ENDING[m.ending][1]}` : `끝맺음 ${SHAPE_ENDING[m.ending][0]}`);
    if (m.short && !en) w.push('아주 짧아서 목표 수치로는 안 써요');
    return w.join(en ? ', ' : ' · ');
}

/** Shapes of the fields restyle can work on (empty fields are left out). */
async function measureCardShape(char) {
    const out = {};
    for (const [k] of RESTYLE_FIELDS) {
        const text = rawCardValue(char, k);
        if (!text.trim()) continue;
        out[k] = measureShape(text, k, await countTokens(text));
        if (k === 'first_mes') out[k].greetings = 1 + arr(char?.data?.alternate_greetings).filter(g => String(g).trim()).length;
    }
    return out;
}

/** Style rules must carry no character content: names become {{char}} / {{user}}. */
function scrubStyleText(text, char) {
    const u = userNameToMacro(text, char);
    let out = u.text;
    let n = u.n;
    const name = String(char?.name || '').trim(); // full name only: a part such as "하루" is also an ordinary word
    if (name.length >= 2 && !/\{\{/.test(name)) {
        const re = new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`, 'gu');
        out = out.replace(re, () => { n++; return '{{char}}'; });
    }
    return { text: out, n };
}

function restyleSource() {
    const s = getSettings();
    if (s.funReference) return { kind: 'saved', text: s.funReference, samples: s.funReferenceSamples || '', style: s.funReferenceStyle || null };
    return null;
}

/** What is known about this character beyond the card: the creator-checked fact sheet, else the raw material (v4.17.0). */
function characterMaterial(cd) {
    const rows = cd?.buildFacts?.v === FACTS_VERSION ? factsForWriter(cd.buildFacts.rows) : '';
    if (rows.trim()) return `[Facts about this character — checked by the creator]\n${truncate(rows, 7000)}`;
    const ref = String(cd?.refText || '').trim();
    return ref ? `[Facts about this character — reference material]\n${truncate(ref, 7000)}` : '';
}

function restyleCardHtml() {
    return `
      <section class="bt-card" id="bt_restyle_card">
        ${cardHead('Restyle', '기준 스타일로 고치기', '재미 분석에서 저장한 기준 스타일대로 이 봇의 카드를 고쳐 써요. 원작 설정·말투·호칭은 이 캐릭터 그대로 두고, 재미를 만드는 형식만 가져와요.')}
        <div id="bt_restyle_src" class="bt-restyle-src"></div>
        <div class="bt-restyle-fields" id="bt_restyle_fields">
          ${RESTYLE_FIELDS.map(([k, label]) => `<label class="bt-fixcheck bt-restyle-pick"><input type="checkbox" value="${k}" ${k === 'description' || k === 'first_mes' ? 'checked' : ''}><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span><span>${label}</span></label>`).join('')}
        </div>
        ${field('고치는 정도', `<select id="bt_restyle_level" class="bt-input">${Object.entries(RESTYLE_LEVELS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>`)}
        <div class="bt-actions">
          <button type="button" id="bt_restyle_run" class="bt-btn bt-btn-primary bt-btn-wide">${ico('wand-magic-sparkles')}<span>기준 스타일로 고치기</span></button>
        </div>
      </section>
      <div id="bt_restyle_results" class="bt-result"></div>`;
}

function renderRestyleSource() {
    const el = $id('restyle_src');
    if (!el) return;
    const src = restyleSource();
    const btn = $id('restyle_run');
    if (!src) {
        el.innerHTML = `<p class="bt-note">${ico('circle-info')} 아직 기준 스타일이 없어요. 재밌게 잘 되는 봇을 열고 <b>재미 분석</b> → <b>기준 스타일로 저장</b>을 먼저 눌러주세요.</p>`;
        if (btn) btn.classList.add('disabled');
        return;
    }
    if (btn) btn.classList.remove('disabled');
    const first = src.text.split('\n')[0];
    const fields = src.style?.fields || {};
    const perField = RESTYLE_FIELDS.filter(([k]) => fields[k]?.rules?.length || fields[k]?.shape).map(([k, label]) => `<div class="bt-restyle-fieldrules"><b>${escapeHtml(label)}</b>${fields[k].shape ? `<span class="bt-muted">${escapeHtml(shapeText(fields[k].shape))}</span>` : ''}${renderList(arr(fields[k].rules))}</div>`).join('');
    const devices = arr(src.style?.devices);
    const old = src.style && !devices.length;
    el.innerHTML = `${old || !src.style ? `<p class="bt-apply-warn">${ico('triangle-exclamation')} 예전 방식으로 저장한 기준 스타일이라 <b>재미 장치</b>와 <b>실제 답장 예시</b>가 없어요. 재밌게 되는 봇의 채팅을 열고 재미 분석을 다시 한 뒤 저장해 주세요.</p>` : ''}<details class="bt-disclosure bt-disclosure-sm"><summary><span>${ico('star')} 기준 스타일 ${escapeHtml(first.startsWith('(') ? first : '')}</span>${ico('chevron-down')}</summary>${devices.length ? `<div class="bt-restyle-fieldrules"><b>재미 장치</b>${renderList(devices)}</div>` : ''}<div class="bt-prose">${prose(src.text.replace(/^\(.*\)\n/, ''), 99)}</div>${perField}${arr(src.style?.replies).length ? `<p class="bt-note">실제 답장 예시 ${arr(src.style.replies).length}개도 같이 써요.</p>` : ''}</details>`;
}

async function restyleText({ key, label, text, level, src, charData, context, material = '' }) {
    const L = RESTYLE_LEVELS[level] || RESTYLE_LEVELS.light;
    const inTok = await countTokens(text);
    const fs = src.style?.fields?.[key] || null; // v4.9.0: this field's own rules, skeleton and shape
    const ref = fs?.shape && !fs.shape.short ? fs.shape : null;
    const fieldRule = {
        first_mes: 'This is the greeting: start in the middle of a small concrete situation with sensory detail, show the character\'s voice and a signature behavior, and end on something {{user}} can react to. Never speak or act for {{user}}.',
        mes_example: 'These are example dialogues: keep the <START> blocks and {{user}}/{{char}} labels. Each example should show a DIFFERENT side of the character (normal mode, state change, gag, soft moment).',
        scenario: 'This is the scenario: keep it short and situational.',
        personality: 'This is the personality summary: behaviours and tells over adjectives.',
    }[key] || '';
    const system = [
        'You are a roleplay-bot editor. Rewrite ONE field of a SillyTavern character card in the creator\'s proven FUN STYLE below.',
        funStyleBlock({ samples: true }),
        arr(fs?.rules).length ? `[RULES FOR THIS FIELD (${label}) in the reference bot — follow these first]\n${arr(fs.rules).map(x => `- ${x}`).join('\n')}` : '',
        fs?.skeleton ? `[LAYOUT SKELETON of this field in the reference bot — copy the layout only. Fill every [placeholder] with THIS character's own facts; if the card has no fact for one, leave that part out. Never output a placeholder.]\n${truncate(fs.skeleton, 1200)}` : '',
        ref ? `[SHAPE, measured by counting]\nReference bot: ${shapeText(ref, true)}\nThis field now: ${shapeText(measureShape(text, key, inTok), true)}\nMove this field's shape toward the reference (list vs prose share, headings, markers, dialogue share, sentence length${key === 'first_mes' ? ', how it ends' : ''}) wherever that keeps vivid prose vivid. The LENGTH still follows "How much to change", not the reference length.` : '',
        src.samples && !fs?.skeleton ? `[What those rules look like in the reference bot — FORMAT examples only, never copy their content]\n${truncate(src.samples, 1500)}` : '',
        `How much to change: ${L.rule}`,
        fieldRule,
        key === 'description' ? BUILD_ALIVE_RULE : '',
        'HARD RULES:',
        '- This character stays THIS character: keep every canon fact, name, relationship, first-person pronoun, dialect, catchphrase, speech level and way of addressing others exactly as in the original. Borrow only FORMAT and TECHNIQUE from the style — never the reference character\'s personality, lines, habits or setting.',
        '- Do not invent new canon facts. You may add HOW-TO-SHOW cues, beats, triggers and hooks built from facts in the card or in [Facts about this character].',
        '- First plan in <map>: for each fun device, what plays that role for THIS character (name the fact it comes from), or "안 맞음". Then write so that those reactions are really on the page. Copying only the layout is a failure: a tidy but interchangeable text is worse than the original.',
        '- Keep the SAME language as the original. Keep every macro exactly ({{char}}, {{user}}, <START>).',
        '- Keep existing fun elements; never flatten vivid prose into dry lists.',
        funGuard(charData, { style: false }),
        NO_SHIP_RULE,
        'Output format (no markdown fences):',
        '<map>',
        '- 장치 → 이 캐릭터에서는 이렇게 (근거) — in Korean, at most 8 lines',
        '</map>',
        '<rewritten>',
        'the full new text of this field',
        '</rewritten>',
        '<changes>',
        '- one line per change and which style rule it follows (in Korean)',
        '</changes>',
    ].filter(Boolean).join('\n');
    const prompt = [
        context ? `[Rest of this card — context only, do NOT output]\n${truncate(context, 6000)}` : '',
        material,
        `[${label} — rewrite this]\n${text}`,
    ].filter(Boolean).join('\n\n');
    const raw = await requestTagged({ system: withCustom(system, 'diet'), prompt, maxTokens: Math.round(inTok * 3) + 4500, lastTag: 'rewritten', isCut: (x) => !/<\/rewritten>/i.test(stripReasoning(String(x || ''))), label: `🪄 ${label}` });
    const rewritten = pickTag(raw, 'rewritten');
    if (!rewritten) throw new Error('고친 결과가 비어 있어요');
    return { rewritten, map: tagLines(raw, 'map'), changes: tagLines(raw, 'changes'), before: inTok, after: await countTokens(rewritten) };
}

function renderRestyleResults() {
    const el = $id('restyle_results');
    if (!el) return;
    const keys = Object.keys(restyleResults);
    if (!keys.length) { el.innerHTML = ''; return; }
    el.innerHTML = keys.map(k => {
        const r = restyleResults[k];
        if (r.error) return `<section class="bt-card bt-card-warn">${cardHead('', escapeHtml(r.label), `실패: ${escapeHtml(r.error)}`)}</section>`;
        const d = r.after - r.before;
        return `<section class="bt-card">
            <div class="bt-diet-head"><h4>${ico('wand-magic-sparkles')} ${escapeHtml(r.label)}</h4><span class="bt-diet-tok">${r.before.toLocaleString()} → <b>${r.after.toLocaleString()}</b> 토큰 <span class="bt-delta ${d <= 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${d}</span></span></div>
            ${r.map?.length ? `<div class="bt-restyle-changes"><span>재미 장치를 이 캐릭터로 옮긴 것</span>${renderList(r.map)}</div>` : ''}
            ${k === 'description' ? trialHtml(r.trial) : ''}
            ${r.changes?.length ? `<div class="bt-restyle-changes"><span>바뀐 점</span>${renderList(r.changes)}</div>` : ''}
            <details class="bt-disclosure bt-disclosure-sm"><summary><span>원래 내용 보기</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(r.original)}</pre></details>
            <pre class="bt-paste bt-diet-out">${escapeHtml(r.rewritten)}</pre>
            <div class="bt-actions bt-actions-end">
                ${k === 'description' ? `<button type="button" class="bt-btn bt-btn-sm bt-restyle-trial">${ico('masks-theater')}<span>장면 시험</span></button>` : ''}
                <button type="button" class="bt-btn bt-btn-sm bt-restyle-copy" data-key="${k}">${ico('copy')}<span>복사</span></button>
                <button type="button" class="bt-btn bt-btn-sm bt-btn-primary bt-restyle-apply" data-key="${k}">${ico('file-import')}<span>적용</span></button>
            </div>
        </section>`;
    }).join('') + '<p class="bt-note">적용한 뒤 <b>A/B 비교</b>로 실제 롤플이 더 재밌어졌는지 확인해 보세요.</p>';
    el.querySelector('.bt-restyle-trial')?.addEventListener('click', () => runTrial('restyle'));
    el.querySelector('[data-act="replay"]')?.addEventListener('click', () => runTrial('restyle', { replay: true }));
    el.querySelector('[data-act="trialback"]')?.addEventListener('click', () => { const r = restyleResults.description; [r.rewritten, r.trial.other] = [r.trial.other, r.rewritten]; [r.after, r.trial.otherTok] = [r.trial.otherTok, r.after]; r.trial.useFixed = !r.trial.useFixed; renderRestyleResults(); });
    el.querySelectorAll('.bt-restyle-copy').forEach(b => b.addEventListener('click', () => copyText(restyleResults[b.dataset.key]?.rewritten || '')));
    el.querySelectorAll('.bt-restyle-apply').forEach(b => b.addEventListener('click', async () => {
        const r = restyleResults[b.dataset.key];
        if (!r) return;
        if (getCurrentCharacter()?.avatar !== restyleAvatar) { toastr.warning('다른 캐릭터의 결과라서 넣지 않았어요'); return; }
        const ok = await applyReplace({ kind: 'field', field: b.dataset.key, label: r.label }, r.rewritten, { tag: '스타일 수정' });
        if (ok) { b.classList.add('disabled'); b.querySelector('span').textContent = '적용됨'; runDoctorLocal(true); refreshDietList(); }
    }));
}

async function runRestyle() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const src = restyleSource();
    if (!src) { toastr.warning('먼저 재미 분석에서 기준 스타일을 저장해 주세요'); return; }
    const keys = [...document.querySelectorAll('#bt_restyle_fields input:checked')].map(x => x.value);
    if (!keys.length) { toastr.warning('고칠 칸을 골라주세요'); return; }
    const level = $id('restyle_level').value;
    const charData = await loadCharData(char);
    const all = RESTYLE_FIELDS.map(([k, label]) => ({ k, label, text: rawCardValue(char, k) }));
    const material = characterMaterial(charData);
    if (running) return; // a second tap got here first while this one was preparing
    running = true;
    stopRequested = false;
    updateRunState();
    restyleResults = {};
    restyleAvatar = char.avatar;
    try {
        const picked = all.filter(f => keys.includes(f.k));
        for (const [i, f] of picked.entries()) {
            if (stopRequested || restyleAvatar !== char.avatar) break;
            if (!f.text.trim()) { restyleResults[f.k] = { label: f.label, error: '비어 있는 칸이에요' }; renderRestyleResults(); continue; }
            const context = all.filter(x => x.k !== f.k && x.text.trim()).map(x => `### ${x.label}\n${truncate(x.text, 1500)}`).join('\n\n');
            try {
                const r = await withTimer(`🪄 (${i + 1}/${picked.length}) ${f.label} 기준 스타일로 고치는 중…`, restyleText({ key: f.k, label: f.label, text: f.text, level, src, charData, context, material }));
                if (restyleAvatar !== char.avatar) break;
                restyleResults[f.k] = { ...r, label: f.label, original: f.text };
            } catch (e) {
                if (restyleAvatar !== char.avatar) break;
                if (e.message === '중단됨') break;
                restyleResults[f.k] = { label: f.label, error: e.message };
            }
            renderRestyleResults();
        }
        if (restyleAvatar !== char.avatar) { setStatus('캐릭터가 바뀌어서 고치기 결과를 버렸어요'); return; }
        const done = Object.values(restyleResults).filter(r => !r.error).length;
        if (stopRequested) { setStatus(`⏹ 기준 스타일로 고치기를 중단했어요${done ? ` (${done}칸은 끝났어요)` : ''}`); return; }
        if (!done) { setStatus('❌ 기준 스타일로 고치기 실패 — 아래 이유를 확인해 주세요'); scrollPanelTo($id('restyle_results')); return; }
        setStatus('✅ 기준 스타일로 고치기 완료 — 확인 후 적용하세요');
        toastr.success('기준 스타일로 고친 결과가 나왔어요. 확인 후 적용하세요.');
        setMinimized(false);
        scrollPanelTo($id('restyle_results'));
    } finally {
        running = false;
        updateRunState();
    }
}

function bindRestyleUI() {
    $id('restyle_run')?.addEventListener('click', runRestyle);
    $id('restyle_level').value = 'normal'; // v4.17.0: 'light' only adds cues, so a flat card stayed flat
    renderRestyleSource();
}


// ---------------------------------------------------------------------------
// Fun analysis (재미 분석): why a card plays well, what must be protected
// ---------------------------------------------------------------------------

/**
 * Replies the analysis reads (v4.17.0): fun happens in play, not in the card. The creator's 좋음 first,
 * a few 캐붕·노잼 as counter-examples, then the latest ones. Each keeps the {{user}} line it answers.
 */
function funReplies(chat, marks, max = 10) {
    const list = arr(chat);
    const bots = list.map((m, idx) => ({ m, idx })).filter(({ m }) => !m.is_user && !m.is_system && String(m.mes || '').trim());
    const kindAt = {};
    for (const [i, mk] of Object.entries(marks || {})) { const at = resolveMark(Number(i), mk, list); if (at >= 0) kindAt[at] = mk; }
    const of = (kinds, n) => bots.filter(x => kinds.includes(kindAt[x.idx]?.kind)).slice(-n);
    const picked = [...of(['good'], 6), ...of(['bad', 'dull'], 3)];
    const greeting = bots[0]?.idx;
    for (const x of [...bots].reverse()) {
        if (picked.length >= max) break;
        if (!picked.includes(x) && !kindAt[x.idx] && x.idx !== greeting) picked.push(x);
    }
    return picked.sort((a, b) => a.idx - b.idx).map(({ m, idx }) => {
        const prev = list.slice(0, idx).reverse().find(x => !x.is_system);
        return { idx, kind: kindAt[idx]?.kind || '', note: String(kindAt[idx]?.note || ''), user: prev?.is_user ? String(prev.mes || '') : '', mes: String(m.mes) };
    });
}

/** Devices as one editable line each: name — when → what the character does → why it is fun | how to carry it over. */
function deviceLines(list) {
    return arr(list).filter(x => x && typeof x === 'object' && (x.beat || x.name)).slice(0, 8)
        .map(x => [`${x.name || '장치'} — ${[x.trigger, x.beat, x.effect].map(y => String(y || '').trim()).filter(Boolean).join(' → ')}`, x.card ? `카드: ${x.card}` : '', x.transfer ? `옮기기: ${x.transfer}` : ''].filter(Boolean).join(' | ').replace(/\s*\n\s*/g, ' '));
}

const ENGINE_STRENGTH = { strong: '강함', ok: '있음', weak: '약함', missing: '없음' };

async function runFunAnalysis() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const s = getSettings();
    running = true;
    updateRunState();
    try {
        const stats = await analyzeTokens(char);
        const greetings = [char.first_mes || char.data?.first_mes || '', ...arr(char.data?.alternate_greetings)].filter(Boolean);
        const lore = stats.lore.filter(e => e.enabled).slice(0, 30)
            .map(e => `- ${e.constant ? '[constant]' : `[keys: ${e.keys.slice(0, 4).join(', ')}]`} ${e.name}: ${truncate(e.content.replace(/\s+/g, ' '), e.constant ? 900 : 300)}`).join('\n');
        const cdDir = await loadCharData(char);
        const shapes = await measureCardShape(char).catch(() => ({})); // counting only; never blocks the analysis
        const chatId = ctx().getCurrentChatId?.() ?? '';
        const replies = funReplies(ctx().chat, chatMarks(cdDir, chatId));
        const system = [
            'You are a veteran roleplay-bot designer. The creator says this bot is genuinely FUN to roleplay with. Analyze WHY, at the level of format and technique, so the fun can be protected and reused.',
            caehGuide(cdDir),
            changeDiscipline(cdDir),
            FUN_PRINCIPLES,
            pasteLangRule(cdDir),
            'Find the concrete fun engines in THIS card (quote them), rate each, list what must never be cut, and suggest a few additions that would make it even more fun without flattening anything.',
            replies.length ? 'READ THE CHAT FIRST. The fun shows in the replies; the card is only what caused it. Replies marked GOOD are what the creator enjoyed: they decide what counts as fun here, not your own taste. Replies marked BORING or OUT OF CHARACTER are counter-examples: say what the good ones do that these do not.' : 'There is no chat to read, so judge from the card alone.',
            'devices: 4-8 fun devices at the level of PLAY, not layout. "trigger" = the kind of moment, "beat" = what the character does there that a stock character would not (contrast it with the predictable reaction), "effect" = what it makes the player feel or want to do next, "card" = what in the card text produces it, "transfer" = the question to ask when looking for the same role in a DIFFERENT character (e.g. "이 캐릭터가 들키기 싫을 때 손이 먼저 하는 일은?"). "uses compact sections" is layout, not a device. "msg" = the [#N] reply that shows it, or null.',
            replies.length ? 'samples: the numbers of the 2-3 replies that best show this style (never a BORING or OUT OF CHARACTER one).' : '',
            'style_summary: write the creator\'s "fun formula" as 6-10 short, reusable rules (in Korean) that could guide edits to OTHER bots by the same creator.',
            'style_fields: for each field that has text, 2-5 short Korean rules about how THAT field is built (layout and order, list vs prose, length of each part, how lines and actions are written, how it ends), plus "skeleton": that field\'s layout with every piece of content replaced by a Korean placeholder in brackets (e.g. [외모 2줄], [말버릇이 드러나는 대사], [{{user}}가 반응할 거리]), at most 600 characters, keeping headings, markers, macros and line structure. A field with no text gets {"rules": [], "skeleton": ""}. Field keys: description, personality, scenario, first_mes (the first greeting), mes_example (example dialogues), char_note (Character\'s Note).',
            'CONTENT-FREE: style_summary, style_fields and devices must describe FORMAT and TECHNIQUE only, so they can guide a DIFFERENT character. Never write this character\'s name, personality traits (e.g. tsundere, cold, shy), relationships, catchphrases, lines, setting, world terms or plot; write "캐릭터"/{{char}} and {{user}} instead. Bad: "츤데레라서 말과 행동이 반대다". Good: "말과 행동이 어긋나는 갭을 행동 묘사로 보여 준다".',
            'Everything human-readable in natural Korean; quotes of the card stay exactly as written; paste follows PASTE TEXT LANGUAGE.',
            NO_SHIP_RULE,
            'Limits: engines ≤ 10, protect ≤ 12, improve ≤ 5. JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            '{"fun": <0-100>, "summary": "<3-4 sentences: why this bot is fun>",',
            ' "engines": [{"name": "<연출 지시|모드 전환 비트|단계별 에스컬레이션|언어별 말투 설계|대체 행동이 붙은 금지문|관계·호칭 시스템|반복 개그|시그니처 대사|서브텍스트·갭|장면 훅(첫 메시지)|희소성|기타>", "strength": "strong"|"ok"|"weak"|"missing", "evidence": "<카드 인용>", "why": "<왜 재밌게 만드는지>"}],',
            ' "protect": [{"what": "<element to protect>", "where": "<field / lorebook entry>", "quote": "<short quote>"}],',
            ` "improve": [{"idea": "", "why": "", "where": "description|first_mes|mes_example|lorebook|personality|scenario", "paste": "<ready-to-paste text (PASTE TEXT LANGUAGE rule)>", ${FUN_IMPACT_DOC}}],`,
            ' "devices": [{"name": "<short Korean name>", "trigger": "", "beat": "", "effect": "", "card": "", "transfer": "", "msg": null}], "samples": [<N>],',
            ' "style_summary": "<fun formula, 6-10 lines, content-free>",',
            ' "style_fields": {"description": {"rules": ["<rule>"], "skeleton": "<layout with [placeholders]>"}, "personality": {…}, "scenario": {…}, "first_mes": {…}, "mes_example": {…}, "char_note": {…}}}',
        ].join('\n');
        const prompt = [
            `[Character card]\n${truncate(stats.rows.filter(r => r.key !== 'firstMessage').map(r => `### ${r.label}\n${r.text}`).join('\n\n'), 12000)}`,
            `[Greetings: ${greetings.length}]\n${greetings.slice(0, 4).map((g, i) => `--- ${i + 1}\n${truncate(g, 1400)}`).join('\n')}`,
            lore ? `[Lorebook]\n${lore}` : '',
            Object.keys(shapes).length ? `[Measured shape of each field (counted locally)]\n${Object.entries(shapes).map(([k, m]) => `- ${k}: ${shapeText(m, true)}`).join('\n')}` : '',
            replies.length ? `[Replies from the open chat]\n${replies.map(x => `${x.user ? `[USER] ${truncate(x.user, 300)}\n` : ''}[#${x.idx}]${x.kind ? ` {${MARK_KIND[x.kind].en}${x.note ? ` — creator: ${x.note}` : ''}}` : ''} ${truncate(x.mes, 1100)}`).join('\n\n')}` : '',
            'Now output the JSON analysis.',
        ].filter(Boolean).join('\n\n');
        const result = await requestJsonComplete({ system: withCustom(system, 'doctor'), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '🎭 이 봇이 왜 재밌는지 분석 중…' });
        // the example text is copied from the chat itself, never from the AI's answer
        const okIds = new Map(replies.filter(x => !['bad', 'dull'].includes(x.kind)).map(x => [x.idx, x]));
        let ids = [...new Set(arr(result.samples).map(n => Number(String(n).replace(/^#/, ''))))].filter(n => okIds.has(n));
        if (!ids.length) ids = [...okIds.values()].filter(x => x.kind === 'good').slice(-3).map(x => x.idx);
        result.sample_texts = ids.slice(0, 3).map(n => truncate(okIds.get(n).mes, 700));
        result.read = { replies: replies.length, good: replies.filter(x => x.kind === 'good').length };
        const cd = await loadCharData(char);
        cd.funProfile = { time: Date.now(), result, protect: arr(result.protect).filter(p => p && p.what) };
        await saveCharData(char, cd);
        if (getCurrentCharacter()?.avatar !== char.avatar) { setStatus(`✅ ${char.name} 재미 분석을 저장했어요 — 그 캐릭터를 열면 보여요`); return; }
        renderFunAnalysis(cd);
        setStatus(`✅ 재미 분석 완료 — 재미 ${pctText(result.fun)} · 보호 항목 ${cd.funProfile.protect.length}개 저장`);
        toastr.success('재미 분석 완료. 보호 항목은 이제 모든 제안·토큰 다이어트에서 지켜져요.');
        setMinimized(false);
        scrollPanelTo($id('doc_fun'));
    } catch (e) {
        console.error(LOG, e);
        if (e.raw) { $id('doc_fun').innerHTML = `<section class="bt-card bt-card-warn">${cardHead('Format error', '결과를 표로 만들지 못했어요', '한 번 더 눌러보세요.')}<pre class="bt-paste">${escapeHtml(e.raw)}</pre></section>`; }
        else { setStatus(`❌ 재미 분석 실패: ${e.message}`); btError(`재미 분석 실패: ${e.message}`); }
    } finally {
        running = false;
        updateRunState();
    }
}

/** v4.9.0: show the reference style before saving so the creator can fix or remove rules. */
async function openStyleSaveDialog(r, fp) {
    const char = getCurrentCharacter();
    const c = ctx();
    if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return false; }
    if (!c.callGenericPopup) { btError('이 SillyTavern 버전에서는 확인 창을 열 수 없어요'); return false; }
    const shapes = await measureCardShape(char).catch(() => ({}));
    let scrubbed = 0;
    const clean = (t) => { const o = scrubStyleText(String(t ?? '').trim(), char); scrubbed += o.n; return o.text; };
    const general = clean(r.style_summary);
    const sf = r.style_fields && typeof r.style_fields === 'object' ? r.style_fields : null;
    const rows = RESTYLE_FIELDS.map(([k, label]) => {
        const f = sf?.[k] && typeof sf[k] === 'object' ? sf[k] : {};
        return { k, label, rules: arr(f.rules).map(clean).filter(Boolean), skeleton: clean(f.skeleton), shape: shapes[k] || null };
    }).filter(x => x.rules.length || x.skeleton || x.shape);
    const wrap = document.createElement('div');
    wrap.className = 'bt-apply-dialog bt-style-dialog';
    wrap.innerHTML = `
        <h3>기준 스타일 저장 전에 확인해요</h3>
        <p class="bt-apply-note">다른 봇을 고칠 때 이 규칙을 따라요. 캐릭터 이름·성격·설정 같은 내용이 섞여 있으면 지우고 형식과 기법만 남겨 주세요. 규칙은 한 줄에 하나씩 써요.${scrubbed ? ` 캐릭터·유저 이름 ${scrubbed}곳은 {{char}}·{{user}}로 바꿔 뒀어요.` : ''}</p>
        ${sf ? '' : '<p class="bt-apply-note">이 분석은 예전 방식이라 칸별 규칙이 없어요. 재미 분석을 다시 하면 칸별 규칙과 형식 뼈대가 생겨요.</p>'}
        <label>공통 재미 규칙<textarea class="bt-style-general" rows="7">${escapeHtml(general)}</textarea></label>
        <label>재미 장치 <small>한 줄에 하나. 다른 캐릭터로 옮길 때 가장 중요한 부분이에요</small><textarea class="bt-style-devices" rows="8">${escapeHtml(deviceLines(r.devices).map(clean).join('\n'))}</textarea></label>
        <label>실제 답장 예시 <small>말맛과 리듬만 참고해요. 예시 사이는 --- 한 줄로 나눠요. 비워도 돼요</small><textarea class="bt-style-replies" rows="6">${escapeHtml(arr(r.sample_texts).map(clean).join('\n---\n'))}</textarea></label>
        ${rows.map(x => `
        <fieldset class="bt-style-field" data-key="${x.k}">
            <legend>${escapeHtml(x.label)}</legend>
            <p class="bt-style-shape">${x.shape ? escapeHtml(shapeText(x.shape)) : '이 봇에서는 비어 있는 칸이에요.'}</p>
            <label>규칙 <small>한 줄에 하나</small><textarea class="bt-style-rules" rows="3">${escapeHtml(x.rules.join('\n'))}</textarea></label>
            <label>형식 뼈대 <small>내용 없이 배치만</small><textarea class="bt-style-skel" rows="4">${escapeHtml(x.skeleton)}</textarea></label>
        </fieldset>`).join('')}`;
    const res = await c.callGenericPopup(wrap, c.POPUP_TYPE.CONFIRM, '', { okButton: '저장', cancelButton: '취소', wide: true, allowVerticalScrolling: true });
    if (res !== c.POPUP_RESULT.AFFIRMATIVE && res !== true && res !== 1) return false;
    const gen = wrap.querySelector('.bt-style-general').value.trim();
    if (!gen) { toastr.warning('공통 재미 규칙이 비어 있어서 저장하지 않았어요'); return false; }
    const fields = {};
    wrap.querySelectorAll('.bt-style-field').forEach(fs => {
        const k = fs.dataset.key;
        const rules = fs.querySelector('.bt-style-rules').value.split('\n').map(x => x.replace(/^\s*[-*•·]\s*/, '').trim()).filter(Boolean).slice(0, 8);
        const skeleton = truncate(fs.querySelector('.bt-style-skel').value.trim(), 1500);
        const shape = rows.find(x => x.k === k)?.shape || null;
        if (rules.length || skeleton || shape) fields[k] = { rules, skeleton, shape };
    });
    const s = getSettings();
    const name = char.name || '';
    s.funReference = `(${name} 기준)\n${gen}`;
    const devices = wrap.querySelector('.bt-style-devices').value.split('\n').map(x => x.replace(/^\s*[-*•·]\s*/, '').trim()).filter(Boolean).slice(0, 10);
    const replies = wrap.querySelector('.bt-style-replies').value.split(/^\s*-{3,}\s*$/m).map(x => truncate(x.trim(), 700)).filter(Boolean).slice(0, 4);
    s.funReferenceStyle = { name, time: Date.now(), fields, devices, replies };
    // old analyses have no skeletons: keep the quoted samples as format examples, as before
    s.funReferenceSamples = Object.values(fields).some(f => f.skeleton) ? '' : arr(fp?.protect).filter(p => p.quote).slice(0, 10).map(p => `- ${p.what}: ${p.quote}`).join('\n');
    saveSettings();
    return true;
}

function renderFunAnalysis(data) {
    const el = $id('doc_fun');
    if (!el) return;
    const fp = data?.funProfile;
    const r = fp?.result;
    const refSaved = !!getSettings().funReference;
    if (!r) { el.innerHTML = refSaved ? `<p class="bt-note bt-fun-ref">${ico('star')} 기준 재미 스타일이 저장돼 있어요. 모든 제안이 그 스타일을 따라요.</p>` : ''; return; }
    const fun = Math.max(0, Math.min(100, Number(r.fun) || 0));
    const order = { strong: 0, ok: 1, weak: 2, missing: 3 };
    const engines = [...arr(r.engines)].sort((a, b) => (order[a.strength] ?? 4) - (order[b.strength] ?? 4)).map(e => `
        <article class="bt-engine bt-engine-${escapeHtml(e.strength || 'ok')}">
            <div class="bt-issue-head"><span class="bt-tag bt-eng-${escapeHtml(e.strength || 'ok')}">${ENGINE_STRENGTH[e.strength] || e.strength || ''}</span><span class="bt-issue-cat">${escapeHtml(e.name || '')}</span></div>
            ${e.evidence ? `<blockquote class="bt-quote">${escapeHtml(e.evidence)}</blockquote>` : ''}
            ${e.why ? `<div class="bt-prose bt-muted">${prose(e.why)}</div>` : ''}
        </article>`).join('');
    const protect = arr(fp.protect).map(p => `<li><b>${escapeHtml(p.what)}</b>${p.where ? ` <span class="bt-muted">· ${escapeHtml(p.where)}</span>` : ''}${p.quote ? `<div class="bt-quote">${escapeHtml(p.quote)}</div>` : ''}</li>`).join('');
    const improve = arr(r.improve).map((x, i) => `
        <article class="bt-sugg">
            <div class="bt-sugg-head"><span class="bt-tag">${escapeHtml(FIELD_LABEL[x.where] || x.where || '')}</span>${funBadge(x.fun_impact || '+', x.fun_note)}${contBadge(x.continuity)}
                <span class="bt-sugg-btns">${copyBtn('bt-funcopy', i)}${applyBtn('bt-funapply', i)}</span></div>
            <div class="bt-fixwhat" style="margin-top:6px">${escapeHtml(x.idea || '')}</div>
            ${x.why ? `<div class="bt-prose bt-muted">${prose(x.why)}</div>` : ''}
            ${x.paste ? `<pre class="bt-paste">${escapeHtml(x.paste)}</pre>` : ''}
        </article>`).join('');
    el.innerHTML = `
        <section class="bt-card bt-hero">
            ${ringHtml(fun)}
            <div class="bt-hero-meta">
                <span class="bt-eyebrow">재미 분석</span>
                <h3>재미 분석</h3>
                <div class="bt-hero-sub"><span>${escapeHtml(new Date(fp.time).toLocaleString())}</span></div>
            </div>
        </section>
        ${r.summary ? `<section class="bt-card bt-summary">${ico('masks-theater')}<div class="bt-prose">${prose(r.summary)}</div></section>` : ''}
        ${arr(r.devices).length ? `<section class="bt-card">${cardHead('Devices', '실제로 재미를 만드는 순간', r.read?.replies ? `이 채팅의 답장 ${r.read.replies}개를 읽고 찾았어요${r.read.good ? ` (좋음 표시 ${r.read.good}개)` : '. 재밌던 답장에 <b>좋음</b>을 표시하고 다시 분석하면 더 정확해져요'}.` : '채팅이 없어서 카드만 보고 찾았어요. 재밌던 채팅을 열고 다시 분석하면 더 정확해요.')}${renderList(deviceLines(r.devices))}</section>` : ''}
        ${engines ? `<section class="bt-card">${cardHead('Fun engines', '재미를 만드는 장치', '이 카드에서 롤플을 재밌게 만드는 형식이에요.')}<div class="bt-stack">${engines}</div></section>` : ''}
        ${protect ? `<section class="bt-card bt-card-accent">${cardHead('Protected', '지켜야 할 부분', '이 항목들은 이제 수정 제안·토큰 다이어트에서 지우거나 줄이지 않아요.')}<ul class="bt-list bt-protect">${protect}</ul></section>` : ''}
        ${improve ? `<section class="bt-card">${cardHead('Level up', '더 재밌게 만들기')}<div class="bt-stack">${improve}</div></section>` : ''}
        ${r.style_summary ? `<section class="bt-card">${cardHead('Formula', '이 봇의 재미 공식', '저장하면 다른 봇을 평가·수정할 때도 이 스타일을 기준으로 제안해요.')}
            <div class="bt-prose">${prose(r.style_summary, 99)}</div>
            <div class="bt-actions">
                <button type="button" id="bt_fun_saveref" class="bt-btn bt-btn-primary">${ico('star')}<span>${refSaved ? '기준 스타일 덮어쓰기' : '기준 스타일로 저장'}</span></button>
                ${refSaved ? `<button type="button" id="bt_fun_clearref" class="bt-btn">${ico('xmark')}<span>기준 스타일 지우기</span></button>` : ''}
            </div>
        </section>` : ''}`;
    el.querySelectorAll('.bt-funcopy').forEach(b => b.addEventListener('click', () => copyText(r.improve?.[Number(b.dataset.idx)]?.paste || '')));
    el.querySelectorAll('.bt-funapply').forEach(b => b.addEventListener('click', () => {
        const x = r.improve?.[Number(b.dataset.idx)];
        if (x) openApplyDialog({ field: x.where, text: x.paste || '', reason: x.idea || '' });
    }));
    $id('fun_saveref')?.addEventListener('click', async () => {
        if (!await openStyleSaveDialog(r, fp)) return;
        renderRestyleSource();
        toastr.success('기준 재미 스타일로 저장했어요. 이제 모든 봇의 제안이 이 스타일을 따라요.');
        renderFunAnalysis(data);
    });
    $id('fun_clearref')?.addEventListener('click', () => {
        getSettings().funReference = '';
        getSettings().funReferenceSamples = '';
        getSettings().funReferenceStyle = null;
        saveSettings();
        renderRestyleSource();
        toastr.info('기준 재미 스타일을 지웠어요');
        renderFunAnalysis(data);
    });
}


// ---------------------------------------------------------------------------
// Characterization direction (캐해 방향) + continuity (이어하기)
// ---------------------------------------------------------------------------

let caehSaveTimer = null;

function renderAnchorMeta(data) {
    const el = $id('anchor_meta');
    if (el) el.textContent = data?.anchorTime ? `${new Date(data.anchorTime).toLocaleDateString()} 기준` : '선택';
}

function bindCaehUI() {
    const save = () => { clearTimeout(caehSaveTimer); caehSaveTimer = setTimeout(async () => { await saveSourceFromUI(false); const ch = getCurrentCharacter(); if (ch) renderAnchorMeta(await loadCharData(ch)); }, 600); };
    for (const id of ['caehbase', 'caehcaution', 'anchor']) $id(id).addEventListener('input', save);
    $id('anchor_grab').addEventListener('click', grabAnchor);
    $id('anchor_pin').addEventListener('click', pinAnchorToChatNote);
    $id('anchorbind').addEventListener('change', save);
    $id('sourcelang').addEventListener('change', save);
    $id('cont_run').addEventListener('click', runContinuity);
}

/** Reads the chat that is open now and writes down how the character is actually being played. */
async function grabAnchor() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
    const msgs = ctx().chat.filter(m => m && !m.is_system && typeof m.mes === 'string');
    const botCount = msgs.filter(m => !m.is_user).length;
    if (botCount < 3) { toastr.warning('이 채팅에 봇 답장이 너무 적어요. 실제로 하던 채팅을 연 상태에서 눌러주세요.'); return; }
    const ta = $id('anchor');
    if (ta.value.trim() && ctx().callGenericPopup) {
        const c = ctx();
        const r = await c.callGenericPopup('지금 적혀 있는 이어가는 채팅 기준을 새로 가져온 내용으로 바꿀까요?', c.POPUP_TYPE.CONFIRM);
        if (r !== c.POPUP_RESULT.AFFIRMATIVE && r !== true && r !== 1) return;
    }
    const s = getSettings();
    const { userName, charName } = testerNames();
    const cd = await loadCharData(char);
    running = true;
    updateRunState();
    try {
        const system = [
            `You read an ongoing roleplay chat and write down how ${charName} is ACTUALLY being played in it, so that later edits to the character card do not break continuity.`,
            'Describe what the chat shows, not what canon says. Quote short real lines from the chat as evidence.',
            botKind(cd) === 'multi' ? 'This card plays several characters: in 말투 and 거리감, describe each main character on its own line.' : '',
            botKind(cd) === 'sim' || botKind(cd) === 'rpg' ? 'This is a simulation/RPG bot: in 지금 상황 also note the current tracked values (stats, items, money, affection, day/time) exactly as the chat shows them.' : '',
            'Write in natural Korean (quotes stay in the chat\'s language). Plain text, no markdown headers, at most about 1200 characters.',
            'Use exactly these five labeled parts, each 1-3 lines:',
            '말투: first person, how they address {{user}}, sentence endings, dialect, tics — with 2-3 short quotes',
            `{{user}}와의 거리감: how close they are right now, how ${charName} treats {{user}} (teasing, guarded, protective, …)`,
            '성격이 드러나는 방식: recurring reactions and behaviours',
            '이 채팅의 재미: running bits, in-jokes, dynamics that make this chat fun',
            '지금 상황: what is going on in the story right now (reference only)',
            NO_SHIP_RULE,
        ].join('\n');
        const prompt = [
            caehGuide({ caehBase: cd.caehBase, caehCaution: cd.caehCaution }),
            `[Chat — last ${Math.min(msgs.length, 40)} messages]\n${msgs.slice(-40).map(m => `${m.is_user ? userName : charName}: ${truncate(m.mes, 1200)}`).join('\n\n')}`,
            'Now write the five parts.',
        ].filter(Boolean).join('\n\n');
        const out = stripReasoning(await withTimer('🔗 이 채팅의 캐릭터 정리 중…', callLLM({ system, prompt, profileId: s.evalProfile, maxTokens: 6000 })))
            .replace(/^```[a-z]*\s*|```$/g, '').trim();
        if (!out) throw new Error('결과가 비어 있어요');
        ta.value = out;
        await saveSourceFromUI(false);
        renderAnchorMeta(await loadCharData(char));
        setStatus('✅ 이어가는 채팅 기준을 저장했어요 — 이제 제안이 이 채팅의 성격을 지켜요');
        toastr.success('이어가는 채팅 기준을 저장했어요. 필요하면 직접 고쳐도 돼요.');
    } catch (e) {
        setStatus(`❌ 채팅 기준 가져오기 실패: ${e.message}`);
        btError(`실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

// --- per-chat Author's Note: keep an ongoing chat's character while the card changes ---

const NOTE_START = '[Bot Tester: {{char}} in this chat]';
const NOTE_START_OLD = '[봇 테스터 · 이 채팅의 {{char}}]';
const NOTE_END = '[/Bot Tester]';
const NOTE_END_OLD = '[/봇 테스터]';

function chatNoteBlockRe() {
    const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\n*(?:${esc(NOTE_START)}|${esc(NOTE_START_OLD)})[\\s\\S]*?(?:${esc(NOTE_END)}|${esc(NOTE_END_OLD)})\\n*`);
}

function currentChatNote() {
    const md = ctx().chatMetadata;
    return md ? String(md.note_prompt || '') : null;
}

/** Turns the anchor summary into a short in-character instruction for the note (drops the story-status part). */
function anchorToNote(text) {
    const lines = String(text || '').split('\n').map(x => x.trim()).filter(Boolean)
        .filter(x => !/^(지금 상황|현재 상황)\s*[:：]/.test(x));
    return [
        'In this chat, keep playing {{char}} like this (overrides the card where they differ):',
        ...lines,
    ].join('\n');
}

function syncNoteUI(md) {
    const ta = document.querySelector('#extension_floating_prompt');
    if (ta) ta.value = md.note_prompt || '';
    const iv = document.querySelector('#extension_floating_interval');
    if (iv) iv.value = md.note_interval ?? 1;
    const dp = document.querySelector('#extension_floating_depth');
    if (dp) dp.value = md.note_depth ?? 4;
    const pos = document.querySelector(`input[name="extension_floating_position"][value="${md.note_position ?? 1}"]`);
    if (pos) pos.checked = true;
}

async function renderAnchorNote() {
    const el = $id('anchor_note');
    if (!el) return;
    const note = currentChatNote();
    const m = note ? note.match(chatNoteBlockRe()) : null;
    if (!m) { el.innerHTML = ''; return; }
    const tok = await countTokens(m[0]).catch(() => 0);
    el.innerHTML = `<div class="bt-anchor-pinned">${ico('thumbtack')}<span>이 채팅 작가 노트에 들어가 있어요${tok ? ` · ${tok.toLocaleString()} 토큰` : ''}</span>
        <button type="button" id="bt_anchor_unpin" class="bt-btn bt-btn-sm">${ico('xmark')}<span>빼기</span></button></div>`;
    $id('anchor_unpin').addEventListener('click', unpinAnchorFromChatNote);
}

async function pinAnchorToChatNote() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const c = ctx();
    const char = getCurrentCharacter();
    if (!char || !c.chatMetadata) { btError('하던 채팅을 먼저 열어주세요'); return; }
    let text = $id('anchor').value.trim();
    if (!text) {
        toastr.info('먼저 이 채팅의 캐릭터를 정리할게요');
        await grabAnchor();
        text = $id('anchor').value.trim();
        if (!text) return;
    }
    let body = anchorToNote(text);
    if (getSettings().pasteLang === 'en') {
        try {
            const cd = await loadCharData(char);
            const en = stripReasoning(await withTimer('📝 작가 노트를 영어로 줄이는 중…', callLLM({
                system: ['Convert this roleplay continuity note into a compact English author\'s note for the model. Keep every fact; no preamble, no markdown headers. Start with: "In this chat, keep playing {{char}} like this (overrides the card where they differ):"', pasteLangRule(cd, { fixStyle: false })].join('\n'),
                prompt: body,
                profileId: getSettings().evalProfile,
                maxTokens: 3000,
            }))).replace(/^```[a-z]*\s*|```$/g, '').trim();
            if (en) body = en;
        } catch (e) { console.warn(LOG, 'note translation failed, keeping Korean', e); }
    }
    const block = `${NOTE_START}\n${body}\n${NOTE_END}`;
    const md = c.chatMetadata;
    const old = String(md.note_prompt || '');
    const re = chatNoteBlockRe();
    const next = re.test(old) ? old.replace(re, () => (old.replace(re, '').trim() ? `\n\n${block}\n\n` : block)).trim() : (old.trim() ? `${old.trimEnd()}\n\n${block}` : block);
    md.note_prompt = next;
    let turnedOn = false;
    if (!(Number(md.note_interval) > 0)) { md.note_interval = 1; turnedOn = true; }
    if (md.note_depth === undefined) md.note_depth = 4;
    if (md.note_position === undefined) md.note_position = 1; // in chat, at depth
    try {
        await c.saveMetadata?.();
    } catch (e) { btError(`작가 노트 저장 실패: ${e.message}`); return; }
    syncNoteUI(md);
    const tok = await countTokens(block).catch(() => 0);
    toastr.success(`이 채팅 작가 노트에 넣었어요${tok ? ` (${tok}토큰)` : ''}. 새 채팅에는 들어가지 않아요.${turnedOn ? ' 꺼져 있던 작가 노트를 매 턴으로 켰어요.' : ''}`);
    if (tok > 450) toastr.info('노트가 길어요. 매 턴 들어가니까 이어가는 채팅 기준을 조금 줄이면 토큰을 아낄 수 있어요.');
    setStatus('✅ 이 채팅 작가 노트에 캐릭터 기준을 넣었어요');
    renderAnchorNote();
}

async function unpinAnchorFromChatNote() {
    const c = ctx();
    const md = c.chatMetadata;
    if (!md) return;
    md.note_prompt = String(md.note_prompt || '').replace(chatNoteBlockRe(), '\n\n').trim();
    try { await c.saveMetadata?.(); } catch (e) { btError(`작가 노트 저장 실패: ${e.message}`); return; }
    syncNoteUI(md);
    toastr.success('이 채팅 작가 노트에서 뺐어요');
    renderAnchorNote();
}

// --- continuity compare: same chat, pre-edit card vs current card ---

const CONT_FIELDS = ['description', 'personality', 'scenario', 'mes_example', 'system_prompt', 'post_history', 'char_note'];

function continuityCardHtml() {
    return `
      <section class="bt-card" id="bt_cont_card">
        ${cardHead('Continuity', '이어하기 비교', '실제로 하던 채팅을 연 상태에서 누르세요. 같은 채팅 흐름에서 수정 전 카드와 지금 카드로 다음 답장을 하나씩 만들어, 원래 하던 캐릭터처럼 이어지는지와 재미를 비교해요. 채팅에는 아무것도 남지 않아요.')}
        <div id="bt_cont_pick" class="bt-cont-pick"></div>
        <div class="bt-actions">
          <button type="button" id="bt_cont_run" class="bt-btn bt-btn-primary bt-btn-wide">${ico('link')}<span>이어하기 비교</span></button>
        </div>
      </section>
      <div id="bt_cont_result" class="bt-result"></div>`;
}

function contCandidates(data) {
    return arr(data?.applyLog).filter(x => !x.undone && ['field', 'lore', 'lore-edit'].includes(x.kind)).slice(0, 10);
}

function renderContPick(data) {
    const el = $id('cont_pick');
    if (!el) return;
    const items = contCandidates(data);
    if (!items.length) {
        el.innerHTML = '<p class="bt-note">아직 적용한 수정이 없어요. 제안을 카드에 <b>적용</b>한 뒤에 비교할 수 있어요.</p>';
        $id('cont_run')?.classList.add('disabled');
        return;
    }
    $id('cont_run')?.classList.toggle('disabled', running);
    const newest = items[0].time;
    el.innerHTML = `<span class="bt-field-label">비교할 수정 <span class="bt-field-hint">체크한 것만 되돌린 카드가 “수정 전”이에요</span></span>
        <div class="bt-stack bt-cont-list">${items.map(x => `
        <label class="bt-fixcheck bt-cont-item">
            <input type="checkbox" value="${x.id}" ${newest - x.time < 24 * 3600e3 ? 'checked' : ''}>
            <span class="bt-checkmark" aria-hidden="true">${ico('check')}</span>
            <span class="bt-cont-text"><b>${escapeHtml(x.label || '')}</b><small>${escapeHtml(new Date(x.time).toLocaleString())}</small></span>
        </label>`).join('')}</div>`;
}

function fillNames(text, userName, charName) {
    return String(text || '').replace(/\{\{user\}\}/gi, userName).replace(/\{\{char\}\}/gi, charName);
}

async function loreForVersions(char, picked, recentText) {
    const worldName = await resolveCharWorld(char);
    const out = { before: [], after: [] };
    if (!worldName) return out;
    let data = null;
    try { data = await loadWorld(worldName); } catch { return out; }
    const added = new Set(picked.filter(x => x.kind === 'lore' && x.world === worldName).map(x => String(x.uid)));
    const edited = {};
    // applyLog is newest-first; the oldest "before" of an entry is its pre-edit state
    for (const x of picked) if (x.kind === 'lore-edit' && x.world === worldName) edited[String(x.uid)] = x.before ?? '';
    const hay = recentText.toLowerCase();
    for (const e of Object.values(data?.entries || {})) {
        if (e.disable || !String(e.content || '').trim()) continue;
        const hit = e.constant || arr(e.key).some(k => k && hay.includes(String(k).toLowerCase()));
        if (!hit) continue;
        const uid = String(e.uid);
        out.after.push(`- ${e.comment || arr(e.key)[0] || ''}: ${e.content}`);
        if (added.has(uid)) continue;
        out.before.push(`- ${e.comment || arr(e.key)[0] || ''}: ${uid in edited ? edited[uid] : e.content}`);
    }
    return out;
}

async function generateNextReply({ fields, lore, history, userName, charName, note = '' }) {
    const f = (k) => fillNames(fields[k], userName, charName).trim();
    const system = [
        f('system_prompt') || `You are ${charName} in an ongoing roleplay with ${userName}. Stay fully in character.`,
        f('description') ? `[${charName}]\n${f('description')}` : '',
        f('personality') ? `[Personality]\n${f('personality')}` : '',
        f('scenario') ? `[Scenario]\n${f('scenario')}` : '',
        lore.length ? `[World info]\n${fillNames(lore.join('\n'), userName, charName)}` : '',
        f('mes_example') ? `[Example dialogue]\n${f('mes_example')}` : '',
        f('char_note') ? `[Character note]\n${f('char_note')}` : '',
        note.trim() ? `[Author's note for this chat]\n${fillNames(note, userName, charName)}` : '',
        f('post_history'),
        `Write ONLY ${charName}'s next reply to the last message. Match the length and format of ${charName}'s earlier replies in this chat. Never write ${userName}'s lines or actions.`,
    ].filter(Boolean).join('\n\n');
    const prompt = `${history}\n\n${charName}:`;
    const out = await callLLM({ system, prompt, profileId: getSettings().testProfile || '', maxTokens: Math.max(Number(getSettings().testerMaxTokens) || 0, 3000) });
    return stripReasoning(out).replace(new RegExp(`^${charName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:\\s*`), '').trim();
}

async function runContinuity() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
    const cd = await loadCharData(char);
    const ids = [...document.querySelectorAll('#bt_cont_pick input:checked')].map(x => Number(x.value));
    const picked = contCandidates(cd).filter(x => ids.includes(x.id));
    if (!picked.length) { toastr.warning('비교할 수정을 골라주세요'); return; }
    const msgs = ctx().chat.filter(m => m && !m.is_system && typeof m.mes === 'string');
    let last = -1;
    for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].is_user) { last = i; break; }
    if (last < 2 || msgs.slice(0, last).filter(m => !m.is_user).length < 2) { toastr.warning('이어서 비교할 채팅이 부족해요. 봇 답장이 몇 개 있는 실제 채팅을 열어주세요.'); return; }
    const { userName, charName } = testerNames();
    const s = getSettings();
    const context = msgs.slice(Math.max(0, last - 15), last + 1);
    const recent = context.map(m => `${m.is_user ? userName : charName}: ${truncate(m.mes, 1500)}`).join('\n\n');
    // the chat opening (situation set-up) goes into the replayed history; lorebook triggers still scan only the recent part
    const opening = chatOpeningItems(msgs.slice(0, Math.max(0, last - 15)).map((m, idx) => ({ m, idx })));
    const history = opening.length ? `${opening.map(({ m }) => `${m.is_user ? userName : charName}: ${truncate(m.mes, 800)}`).join('\n\n')}\n\n(… earlier messages skipped …)\n\n${recent}` : recent;
    const actual = msgs.slice(last + 1).find(m => !m.is_user)?.mes || '';
    const chatNote = [currentChatNote() || '', legacyMeta()?.on ? legacyMeta().text : ''].filter(Boolean).join('\n\n'); // per-chat note + old-card injection are part of real play

    // current card vs card with the picked edits reverted (newest-first log → oldest "before" wins)
    const after = Object.fromEntries(CONT_FIELDS.map(k => [k, rawCardValue(char, k)]));
    const before = { ...after };
    for (const x of picked) if (x.kind === 'field' && CONT_FIELDS.includes(x.field)) before[x.field] = x.before ?? '';
    const lore = await loreForVersions(char, picked, recent);
    const changedFields = CONT_FIELDS.filter(k => before[k] !== after[k]);
    if (!changedFields.length && lore.before.join() === lore.after.join()) {
        toastr.info('고른 수정이 답장에 들어가는 칸을 바꾸지 않아요 (첫 메시지만 바꿨거나 이미 되돌린 경우).');
        return;
    }

    running = true;
    stopRequested = false;
    updateRunState();
    try {
        const replyBefore = await withTimer('🔗 수정 전 카드로 다음 답장 만드는 중…', generateNextReply({ fields: before, lore: lore.before, history, userName, charName, note: chatNote }));
        if (stopRequested) throw new Error('중단됨');
        const replyAfter = await withTimer('🔗 지금 카드로 다음 답장 만드는 중…', generateNextReply({ fields: after, lore: lore.after, history, userName, charName, note: chatNote }));
        if (stopRequested) throw new Error('중단됨');
        const swap = Math.random() < 0.5; // hide which one is new from the judge
        const X = swap ? replyAfter : replyBefore;
        const Y = swap ? replyBefore : replyAfter;
        const system = [
            'You judge two candidate next replies in an ongoing roleplay. The creator edited the character card and keeps playing THIS chat, so the character must still feel like the same person the chat has established.',
            botTypeGuide(cd),
            caehGuide({ ...cd, anchorBind: true }),
            changeDiscipline({ ...cd, anchorBind: true }),
            'Score each candidate 0-100 on: continuity (same voice, attitude and distance toward the user as earlier in the chat), fun (scene energy, hooks, personality on the page, gives the user something to react to), direction (fits the creator\'s intended characterization and cautions; if none are given, fits the character as established).',
            'In every Korean text, refer to the candidates ONLY as [X] and [Y] (with the square brackets).',
            'changed_ko: in Korean, what concretely differs between X and Y in personality, voice or distance (quote short bits). advice_ko: if one is weaker, what to change in the CARD so the edited version keeps continuity and fun (1-3 short points, Korean).',
            NO_SHIP_RULE,
            'JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            '{"x": {"continuity": 0, "fun": 0, "direction": 0}, "y": {"continuity": 0, "fun": 0, "direction": 0}, "better": "x"|"y"|"tie", "changed_ko": "", "verdict_ko": "<2-3 sentences>", "advice_ko": ["..."]}',
        ].filter(Boolean).join('\n\n');
        const prompt = [
            `[Chat so far]\n${history}`,
            `[Candidate X]\n${X}`,
            `[Candidate Y]\n${Y}`,
            'Now output the JSON.',
        ].join('\n\n');
        const j = await requestJsonComplete({ system: withCustom(system, 'eval'), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '⚖️ 어느 쪽이 더 이어지는지 비교 중…' });
        const nameOf = (t) => String(t || '')
            .replace(/\[X\]|(?<![A-Za-z])X(?![A-Za-z])/g, swap ? '[지금 카드]' : '[수정 전 카드]')
            .replace(/\[Y\]|(?<![A-Za-z])Y(?![A-Za-z])/g, swap ? '[수정 전 카드]' : '[지금 카드]')
            .replace(/후보\s*(?=\[)/g, '');
        j.changed_ko = nameOf(j.changed_ko); j.verdict_ko = nameOf(j.verdict_ko);
        if (Array.isArray(j.advice_ko)) j.advice_ko = j.advice_ko.map(nameOf); else if (j.advice_ko) j.advice_ko = nameOf(j.advice_ko);
        const sc = (o) => ({ continuity: Number(o?.continuity) || 0, fun: Number(o?.fun) || 0, direction: Number(o?.direction) || 0 });
        const res = {
            time: Date.now(),
            picked: picked.map(x => ({ id: x.id, label: x.label })),
            changed: changedFields,
            replyBefore, replyAfter, actual,
            before: sc(swap ? j.y : j.x),
            after: sc(swap ? j.x : j.y),
            better: j.better === 'tie' ? 'tie' : ((j.better === 'x') !== swap ? 'before' : 'after'),
            changed_ko: j.changed_ko || '', verdict_ko: j.verdict_ko || '',
            advice: Array.isArray(j.advice_ko) ? j.advice_ko : (j.advice_ko ? [String(j.advice_ko)] : []),
        };
        const fresh = await loadCharData(char);
        fresh.contLast = res;
        await saveCharData(char, fresh);
        renderContResult(res);
        const d = (res.after.continuity + res.after.fun) - (res.before.continuity + res.before.fun);
        setStatus(d >= 0 ? '✅ 이어하기 비교 완료 — 지금 카드가 괜찮아요' : '⚠️ 이어하기 비교 완료 — 수정 전 카드가 더 잘 이어져요');
        setMinimized(false);
        scrollPanelTo($id('cont_result'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 이어하기 비교 실패: ${e.message}`);
        btError(`이어하기 비교 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

function renderContResult(res) {
    const el = $id('cont_result');
    if (!el) return;
    if (!res) { el.innerHTML = ''; return; }
    const row = (label, a, b) => {
        const d = b - a;
        return `<div class="bt-cont-row"><span>${label}</span>
            <span class="bt-cont-bars"><i style="width:${a}%"></i><i class="b" style="width:${b}%"></i></span>
            <b>${a}</b><b class="b">${b}</b><span class="bt-delta ${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${d === 0 ? '±0' : `${d > 0 ? '+' : ''}${d}`}</span></div>`;
    };
    const worse = res.better === 'before';
    el.innerHTML = `
        <section class="bt-card ${worse ? 'bt-card-warn' : 'bt-card-accent'}">
            ${cardHead('Continuity', worse ? '수정 전이 더 잘 이어져요' : res.better === 'after' ? '지금 카드도 잘 이어져요' : '비슷해요', escapeHtml(new Date(res.time).toLocaleString()))}
            <div class="bt-cont-legend"><span><i></i>수정 전</span><span><i class="b"></i>지금</span></div>
            <div class="bt-cont-rows">
                ${row('이어짐', res.before.continuity, res.after.continuity)}
                ${row('재미', res.before.fun, res.after.fun)}
                ${row('캐해 방향', res.before.direction, res.after.direction)}
            </div>
            ${res.verdict_ko ? `<div class="bt-prose" style="margin-top:12px">${prose(res.verdict_ko)}</div>` : ''}
            ${res.changed_ko ? `<div class="bt-diet-removed"><span>달라진 점</span><div class="bt-prose bt-muted">${prose(res.changed_ko)}</div></div>` : ''}
            ${res.advice?.length ? `<div class="bt-restyle-changes"><span>이어지게 고치려면</span>${renderList(res.advice)}</div>` : ''}
            <div class="bt-ab-pair" style="margin-top:12px">
                <div><span class="bt-ab-badge">수정 전</span><div class="bt-ab-reply">${escapeHtml(res.replyBefore)}</div></div>
                <div><span class="bt-ab-badge bt-ab-badge-b">지금</span><div class="bt-ab-reply">${escapeHtml(res.replyAfter)}</div></div>
            </div>
            ${res.actual ? `<details class="bt-disclosure bt-disclosure-sm"><summary><span>채팅에 실제로 있던 답장</span>${ico('chevron-down')}</summary><div class="bt-ab-reply">${escapeHtml(res.actual)}</div></details>` : ''}
            <div class="bt-actions">
                ${worse ? `<button type="button" id="bt_cont_undo" class="bt-btn bt-btn-primary">${ico('rotate-left')}<span>비교한 수정 되돌리기</span></button>` : ''}
                <button type="button" id="bt_cont_again" class="bt-btn">${ico('rotate')}<span>다시 비교</span></button>
            </div>
            <p class="bt-note">답장은 매번 조금씩 달라요. 결과가 애매하면 한 번 더 비교해 보세요.</p>
        </section>`;
    $id('cont_again')?.addEventListener('click', runContinuity);
    $id('cont_undo')?.addEventListener('click', async () => {
        for (const p of res.picked) await undoApply(p.id);
        const ch = getCurrentCharacter();
        if (ch) renderContPick(await loadCharData(ch));
        toastr.success('비교한 수정을 되돌렸어요');
    });
}


// ---------------------------------------------------------------------------
// Lorebook check (로어북 검사): every lorebook linked to this character/chat
// ---------------------------------------------------------------------------

const BOOK_KIND = {
    char: { label: '캐릭터 기본', order: 0 },
    extra: { label: '캐릭터 추가', order: 1 },
    chat: { label: '이 채팅 전용', order: 2 },
    persona: { label: '페르소나', order: 3 },
    manual: { label: '직접 추가', order: 4 },
    global: { label: '전역', order: 5 },
    embedded: { label: '카드 내장', order: 6 },
};

let loreCheckCache = null; // { books, entries, findings, sim, ai }

async function worldInfoModule() {
    try { return await import('../../../world-info.js'); } catch { return null; }
}

/** Every lorebook that can fire in this chat, with where it is linked from. */
async function getLinkedBooks(char) {
    const wi = await worldInfoModule();
    const c = ctx();
    const out = [];
    const diag = [];
    const push = (name, kind) => { if (name && typeof name === 'string' && !out.some(b => b.name === name)) out.push({ name, kind }); };
    const primary = await resolveCharWorld(char);
    diag.push(`캐릭터 기본: ${primary || '없음'}`);
    push(primary, 'char');
    const file = String(char?.avatar || '').replace(/\.[^.]+$/, '');
    const charLore = wi?.world_info?.charLore || c.worldInfo?.charLore || [];
    const extra = charLore.find(x => x?.name === file)?.extraBooks || [];
    diag.push(`캐릭터 추가: ${extra.length ? extra.join(', ') : '없음'}${wi ? '' : ' (확인 못 함)'}`);
    for (const name of extra) push(name, 'extra');
    const chatBook = c.chatMetadata?.[wi?.METADATA_KEY || 'world_info'];
    diag.push(`채팅 전용: ${chatBook || '없음'}`);
    push(chatBook, 'chat');
    const persona = c.powerUserSettings?.persona_description_lorebook;
    if (persona) { diag.push(`페르소나: ${persona}`); push(persona, 'persona'); }
    let globals = Array.isArray(wi?.selected_world_info) ? wi.selected_world_info : null;
    if (!globals) globals = [...document.querySelectorAll('#world_info option:checked')].map(o => (o.textContent || '').trim()).filter(Boolean);
    diag.push(`전역: ${globals.length ? globals.join(', ') : '없음'}`);
    for (const name of globals) push(name, 'global');
    try {
        const cd = await loadCharData(char);
        for (const name of cd.manualBooks || []) push(name, 'manual');
        if (arr(cd.manualBooks).length) diag.push(`직접 추가: ${cd.manualBooks.join(', ')}`);
    } catch { /* ignore */ }
    const embedded = char?.data?.character_book?.entries || [];
    if (embedded.length && !primary) {
        out.push({ name: char?.data?.character_book?.name || '카드 내장 로어북', kind: 'embedded', readonly: true });
        diag.push(`카드 내장: ${embedded.length}개 항목 (연결 안 됨)`);
    }
    out.diag = diag;
    return out;
}

function wiGlobals(wi) {
    return {
        depth: Number(wi?.world_info_depth ?? 2) || 2,
        wholeWords: !!wi?.world_info_match_whole_words,
        caseSensitive: !!wi?.world_info_case_sensitive,
        recursive: wi?.world_info_recursive !== false,
    };
}

const HANGUL_RE = /[가-힯]/;

function parseRegexKey(k) {
    const m = String(k).match(/^\/([\s\S]+)\/([a-z]*)$/i);
    if (!m) return null;
    try { return { re: new RegExp(m[1], m[2]) }; } catch (e) { return { error: e.message }; }
}

/** Mirrors SillyTavern's keyword matching closely enough to predict what fires. */
function keyMatches(key, text, { wholeWords, caseSensitive }) {
    const k = String(key || '').trim();
    if (!k) return false;
    const rx = parseRegexKey(k);
    if (rx) return !!rx.re && rx.re.test(text);
    const hay = caseSensitive ? text : text.toLowerCase();
    const needle = caseSensitive ? k : k.toLowerCase();
    if (!wholeWords || needle.includes(' ')) return hay.includes(needle);
    const esc = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|\\W)(${esc})(?:$|\\W)`, caseSensitive ? '' : 'i').test(hay);
}

function entryFires(e, text, g) {
    if (e.disable) return false;
    if (e.constant) return true;
    const opt = { wholeWords: e.matchWholeWords ?? g.wholeWords, caseSensitive: e.caseSensitive ?? g.caseSensitive };
    const primary = arr(e.key).some(k => keyMatches(k, text, opt));
    if (!primary) return false;
    const sec = arr(e.keysecondary).filter(Boolean);
    if (!e.selective || !sec.length) return true;
    const hits = sec.map(k => keyMatches(k, text, opt));
    switch (Number(e.selectiveLogic) || 0) {
        case 1: return !hits.every(Boolean); // NOT ALL
        case 2: return !hits.some(Boolean);  // NOT ANY
        case 3: return hits.every(Boolean);  // AND ALL
        default: return hits.some(Boolean);  // AND ANY
    }
}

async function collectLoreForCheck(char) {
    const books = await getLinkedBooks(char);
    const diag = books.diag || [];
    const entries = [];
    for (const b of books) {
        try {
            const list = b.kind === 'embedded'
                ? arr(char?.data?.character_book?.entries).map((e, i) => ({
                    uid: e.id ?? i, key: e.keys || [], keysecondary: e.secondary_keys || [], content: e.content || '',
                    comment: e.comment || e.name || '', constant: !!e.constant, disable: e.enabled === false,
                    selective: !!e.selective, position: e.position, order: e.insertion_order,
                }))
                : Object.values((await loadWorld(b.name))?.entries || {});
            b.count = list.length;
            for (const e of list) {
                entries.push({
                    ...e,
                    book: b.name, bookKind: b.kind,
                    name: e.comment || arr(e.key).slice(0, 3).join(', ') || `#${e.uid}`,
                    key: arr(e.key).map(String).filter(x => x.trim()),
                    keysecondary: arr(e.keysecondary).map(String).filter(x => x.trim()),
                    content: String(e.content || ''),
                    tokens: e.disable ? 0 : await countTokens(String(e.content || '')),
                });
            }
        } catch (err) {
            b.error = err.message;
        }
    }
    books.sort((a, b) => BOOK_KIND[a.kind].order - BOOK_KIND[b.kind].order);
    return { books, entries, diag };
}

function lintLore({ books, entries }, char, g, chatText, chatIsKorean) {
    const findings = [];
    const add = (severity, category, title, detail, examples = []) => findings.push({ severity, category, title, detail, examples });
    const label = (e) => `${e.name}${books.length > 1 ? ` · ${e.book}` : ''}`;
    const active = entries.filter(e => !e.disable);

    if (!books.length) {
        add('low', '연결', '연결된 로어북을 찾지 못했어요', '아래 “찾아본 곳”에서 어디가 비어 있는지 확인해 보세요. 연결했는데도 안 보이면 “검사할 로어북 직접 추가”에서 골라 주세요.');
        return findings;
    }
    if (books.some(b => b.kind === 'embedded')) add('medium', '연결', '카드 내장 로어북은 아직 롤플에 들어가지 않아요', '내장 로어북은 가져오기 전에는 쓰이지 않아요. 캐릭터 편집 화면의 🌐 버튼으로 가져와 연결하세요. 검사는 그대로 해 드려요(고치기 버튼은 가져온 뒤에 써요).');
    for (const b of books.filter(x => x.error)) add('high', '연결', `“${b.name}” 로어북을 불러오지 못했어요`, `파일이 지워졌거나 이름이 바뀌었을 수 있어요. (${b.error})`);

    const never = active.filter(e => !e.constant && !e.key.length && !e.vectorized);
    if (never.length) add('high', '발동 안 됨', `절대 켜지지 않는 항목이 ${never.length}개 있어요`, '상시도 아니고 키워드도 없어서 롤플에 한 번도 들어가지 않아요. 키워드를 넣거나 상시로 바꾸세요.', never.slice(0, 6).map(label));

    const empty = active.filter(e => !e.content.trim());
    if (empty.length) add('medium', '내용', `내용이 빈 항목이 ${empty.length}개 있어요`, '켜져도 아무것도 들어가지 않아요. 지우거나 내용을 채우세요.', empty.slice(0, 6).map(label));

    const badRegex = active.flatMap(e => e.key.concat(e.keysecondary).map(k => ({ e, k, r: parseRegexKey(k) })).filter(x => x.r?.error));
    if (badRegex.length) add('high', '키워드', `정규식 키워드가 잘못 써져 있어요 (${badRegex.length}개)`, '정규식 문법이 틀리면 그 키워드는 아예 동작하지 않아요.', badRegex.slice(0, 5).map(x => `${label(x.e)}: ${x.k}`));

    const commonKeys = new Set(['나', '너', '그', '그녀', '우리', '사람', '말', '것', '오늘', 'the', 'a', 'i', 'you', 'he', 'she', 'it', 'and', 'is', '私', '俺', '僕', 'の', 'は', 'が']);
    const weak = active.flatMap(e => e.key.filter(k => !parseRegexKey(k) && (k.trim().length <= 1 || commonKeys.has(k.trim().toLowerCase()))).map(k => `${label(e)}: “${k}”`));
    if (weak.length) add('medium', '키워드', `너무 흔한 키워드가 있어요 (${weak.length}개)`, '한 글자나 흔한 단어가 키워드면 거의 매번 켜져서 상시 항목처럼 토큰을 먹어요.', weak.slice(0, 6));

    const names = [char?.name, ctx().name2, ctx().name1].filter(Boolean).flatMap(n => [n, ...String(n).split(/\s+/)]).map(x => x.trim().toLowerCase()).filter(x => x.length >= 2);
    const nameKeyed = active.filter(e => !e.constant && e.key.some(k => names.includes(k.trim().toLowerCase())));
    if (nameKeyed.length) add('medium', '키워드', `캐릭터·유저 이름이 키워드인 항목이 ${nameKeyed.length}개 있어요`, '이름은 거의 매 턴 나와서 사실상 상시 항목이 돼요. 정말 늘 필요하면 상시로 두고, 아니면 그 항목만의 단어(장소·사건·물건 이름)를 키워드로 쓰세요.', nameKeyed.slice(0, 6).map(label));

    if (chatIsKorean) {
        const noKo = active.filter(e => !e.constant && e.key.length && !e.key.some(k => HANGUL_RE.test(k) || parseRegexKey(k)));
        if (noKo.length) add('medium', '키워드', `한국어로 롤플하는데 한국어 키워드가 없는 항목이 ${noKo.length}개 있어요`, '키워드가 일본어·영어로만 돼 있으면 한국어 채팅에서는 안 켜져요. 한국어 이름·별명도 키워드에 넣으세요.', noKo.slice(0, 6).map(e => `${label(e)} (${e.key.slice(0, 3).join(', ')})`));
    }

    const keyMap = new Map();
    for (const e of active) for (const k of e.key) { const kk = k.trim().toLowerCase(); keyMap.set(kk, [...(keyMap.get(kk) || []), label(e)]); }
    const dup = [...keyMap.entries()].filter(([, v]) => v.length > 1);
    if (dup.length) add('low', '키워드', `여러 항목이 같은 키워드를 써요 (${dup.length}개)`, '같은 키워드에 여러 항목이 한꺼번에 켜져서 토큰이 튈 수 있어요. 의도한 게 아니면 정리하세요.', dup.slice(0, 5).map(([k, v]) => `“${k}” → ${v.join(', ')}`));

    const constTok = active.filter(e => e.constant).reduce((a, e) => a + e.tokens, 0);
    if (constTok > 1500) add('medium', '토큰', `상시 항목이 매 턴 ${constTok.toLocaleString()} 토큰을 써요`, '상시 항목은 카드 본문처럼 매번 들어가요. 늘 필요한 것만 상시로 두고 나머지는 키워드 항목으로 바꾸세요.', active.filter(e => e.constant).sort((a, b) => b.tokens - a.tokens).slice(0, 5).map(e => `${label(e)} (${e.tokens})`));
    const big = active.filter(e => e.tokens > 600);
    if (big.length) add('low', '토큰', `아주 긴 항목이 ${big.length}개 있어요`, '켜질 때마다 토큰이 크게 늘어요. 주제별로 쪼개면 필요한 부분만 들어가요.', big.slice(0, 5).map(e => `${label(e)} (${e.tokens} 토큰)`));

    const rare = active.filter(e => e.useProbability !== false && Number(e.probability ?? 100) < 100);
    if (rare.length) add('low', '설정', `확률이 100%가 아닌 항목이 ${rare.length}개 있어요`, '키워드가 나와도 가끔만 들어가요. 의도한 게 아니면 확률을 100으로 바꾸세요.', rare.slice(0, 5).map(e => `${label(e)} (${e.probability}%)`));

    // overlap with the card → paid twice (Description/Personality are sent every turn)
    const cardText = [rawCardValue(char, 'description'), rawCardValue(char, 'personality')].filter(x => x.trim()).join('\n');
    const loreDup = cardText ? active.map(e => ({ e, rows: findDuplicates(e.content, cardText, char?.name).filter(r => r.how !== 'contained') })).filter(x => x.rows.length) : [];
    if (loreDup.length) {
        const n = loreDup.reduce((a, x) => a + x.rows.length, 0);
        add(loreDup.some(x => x.e.constant) ? 'medium' : 'low', '중복', `Description·Personality와 겹치는 문장이 로어북 ${loreDup.length}개 항목에 ${n}개 있어요`,
            '카드 본문은 매 턴 들어가서, 같은 문장이 로어북에도 있으면 그 항목이 켜질 때마다 두 번 들어가요(상시 항목이면 매 턴). 도구 → 중복 정리에서 “로어북에서 지우기”를 고르면 체크해서 한 번에 뺄 수 있어요.',
            loreDup.flatMap(x => x.rows.slice(0, 2).map(r => `[${label(x.e)}] ${truncate(r.text, 90)}`)).slice(0, 6));
    }
    const pairDup = [];
    for (let j = 1; j < active.length; j++) {
        for (let i = 0; i < j; i++) {
            const rows = findDuplicates(active[j].content, active[i].content, char?.name).filter(r => r.how !== 'contained');
            if (rows.length) pairDup.push({ a: active[i], b: active[j], rows });
        }
    }
    if (pairDup.length) add('low', '중복', `로어북 항목끼리 겹치는 문장이 ${pairDup.reduce((a, x) => a + x.rows.length, 0)}개 있어요`,
        '두 항목이 같이 켜지면 같은 내용이 두 번 들어가요. 도구 → 중복 정리에서 “로어북 항목끼리”로 정리할 수 있어요.',
        pairDup.slice(0, 5).map(x => `${label(x.a)} ↔ ${label(x.b)}: ${truncate(x.rows[0].text, 70)}`));

    // recursion chains: an entry whose content contains other entries' keys pulls them in too
    if (g.recursive) {
        const pulls = active.filter(e => !e.preventRecursion).map(e => ({ e, n: active.filter(o => o !== e && !o.constant && !o.excludeRecursion && o.key.some(k => keyMatches(k, e.content, { wholeWords: false, caseSensitive: false }))).length }))
            .filter(x => x.n >= 3).sort((a, b) => b.n - a.n);
        if (pulls.length) add('low', '재귀', `다른 항목을 줄줄이 불러오는 항목이 ${pulls.length}개 있어요`, '내용 안에 다른 항목의 키워드가 있으면 그 항목도 같이 켜져요(재귀). 의도한 게 아니면 “재귀 방지”를 켜세요.', pulls.slice(0, 5).map(x => `${label(x.e)} → ${x.n}개`));
    }

    if (chatText) {
        const silent = active.filter(e => !e.constant && e.key.length && !entryFires({ ...e, selective: false }, chatText, g));
        if (silent.length && silent.length < active.length) add('low', '발동 안 됨', `이 채팅 전체에서 한 번도 안 켜진 항목이 ${silent.length}개 있어요`, '아직 그 이야기가 안 나왔을 수도 있지만, 실제로 쓰는 호칭·표기와 키워드가 다르면 계속 안 켜져요. 키워드를 확인해 보세요.', silent.slice(0, 6).map(e => `${label(e)} (${e.key.slice(0, 3).join(', ')})`));
    }

    const order = { high: 0, medium: 1, low: 2 };
    return findings.sort((a, b) => order[a.severity] - order[b.severity]);
}

function isReadonlyBook(name) {
    return !!loreCheckCache?.books?.find(b => b.name === name && b.readonly);
}

async function runLoreCheck() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    try {
        const wi = await worldInfoModule();
        const g = wiGlobals(wi);
        const data = await collectLoreForCheck(char);
        const msgs = ctx().chat.filter(m => m && !m.is_system && typeof m.mes === 'string');
        const chatText = msgs.map(m => m.mes).join('\n');
        const hangul = (chatText.match(/[가-힯]/g) || []).length;
        const chatIsKorean = msgs.length >= 2 && hangul > chatText.length * 0.15;
        const findings = lintLore(data, char, g, msgs.length >= 4 ? chatText : '', chatIsKorean);
        // what fires right now: constant + keyword hits within each entry's scan depth
        const recent = (d) => msgs.slice(-d).map(m => m.mes).join('\n');
        const now = data.entries.filter(e => !e.disable && entryFires(e, recent(Number(e.scanDepth) || g.depth), g));
        loreCheckCache = { ...data, findings, now, g, time: Date.now(), ...(loreCheckCache?.char === char.avatar ? { ai: loreCheckCache.ai, chatAi: loreCheckCache.chatAi, cardAi: loreCheckCache.cardAi, alias: loreCheckCache.alias } : {}), char: char.avatar };
        renderLoreCheck();
        setStatus(`✅ 로어북 검사 완료 — 로어북 ${data.books.length}개 · 항목 ${data.entries.length}개 · 찾은 문제 ${findings.length}가지`);
        setMinimized(false);
        scrollPanelTo($id('doc_lore'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 로어북 검사 실패: ${e.message}`);
        btError(`로어북 검사 실패: ${e.message}`);
    }
}

async function runLoreAi() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char || !loreCheckCache?.entries?.length) { toastr.warning('먼저 로어북 검사를 해주세요'); return; }
    const s = getSettings();
    const cd = await loadCharData(char);
    const active = loreCheckCache.entries.filter(e => !e.disable).slice(0, 60);
    const list = active.map((e, i) => `#${i} [${e.book}] ${e.constant ? 'constant' : `keys: ${e.key.join(', ') || '(none)'}${e.keysecondary.length ? ` / secondary: ${e.keysecondary.join(', ')}` : ''}`} · ${e.tokens}tok\nName: ${e.name}\n${truncate(e.content, 700)}`).join('\n\n');
    running = true;
    updateRunState();
    try {
        const system = [
            'You are an expert SillyTavern lorebook (World Info) designer reviewing the lorebooks linked to a character roleplay bot.',
            'Check each entry for: content that repeats the card\'s Description/Personality (paid twice whenever the entry fires — suggest a paste with the duplicate removed, category 중복), contradictions with the card, the reference material or the creator\'s direction; info-dumps that will be pasted into replies instead of played; vague prohibitions; facts that never matter in a scene; missing trigger keywords (nicknames, short forms, other languages/scripts the chat may use, word stems without particles); entries that should be constant vs keyword; entries to merge or split; and chances to make an entry play better (how to SHOW it in a scene).',
            'Keyword advice: keys should be words people actually type in chat. For Korean/Japanese chats include the forms used there. Never suggest the character\'s or user\'s name alone as a key.',
            funGuard(cd),
            NO_SHIP_RULE,
            'Everything human-readable in natural Korean.',
            pasteLangRule(cd, { keys: true }),
            'Limits: issues ≤ 10, missing ≤ 4. "idx" is the #number of the entry. "paste" = full replacement content for that entry, or empty string if only keys change.',
            'JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            `{"score": <0-100 how well the lorebooks support fun, accurate roleplay>, "summary": "<2-3 sentences>",`,
            ` "issues": [{"idx": 0, "severity": "high"|"medium"|"low", "category": "키워드|내용|중복|모순|구조|토큰|재미", "problem": "", "fix": "", "add_keys": ["..."], "paste": "", ${FUN_IMPACT_DOC}}],`,
            ' "missing": [{"name": "", "keys": ["..."], "content": "<new entry content>", "why": ""}]}',
        ].join('\n');
        const prompt = [
            `[Character card]\n${truncate(collectCard(char), 6000)}`,
            cd.refText ? `[원작 자료 발췌]\n${truncate(cd.refText, 3500)}` : '',
            cd.authorNote ? `[제작자 메모]\n${cd.authorNote}` : '',
            `[Lorebook entries: ${active.length}]\n${list}`,
            'Now output the JSON.',
        ].filter(Boolean).join('\n\n');
        const r = await requestJsonComplete({ system: withCustom(system, 'doctor'), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '📚 로어북 내용 점검 중…' });
        r.issues = arr(r.issues).filter(x => x && !hasShip(`${x.problem} ${x.fix} ${x.paste}`)).map(x => ({ ...x, entry: active[Number(x.idx)] ? { book: active[Number(x.idx)].book, uid: active[Number(x.idx)].uid, name: active[Number(x.idx)].name } : null }));
        r.missing = arr(r.missing).filter(x => x && x.content && !hasShip(`${x.name} ${x.content}`));
        loreCheckCache.ai = { time: Date.now(), result: r };
        renderLoreCheck();
        setStatus(`✅ 로어북 내용 점검 완료 — ${r.score ?? '?'}점`);
        scrollPanelTo($id('lore_ai_view'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 로어북 내용 점검 실패: ${e.message}`);
        btError(`로어북 내용 점검 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

/**
 * Nickname keywords (v4.10.0): one AI call finds the other names people use for each lorebook entry's
 * subject (nicknames, short names, titles, other spellings) in the reference and the entries themselves.
 * Code keeps only names that really appear in that text and are not keys yet, never the character's or
 * {{user}}'s own name, and nothing one character long.
 */
async function runLoreAlias() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char || !loreCheckCache?.entries?.length) { toastr.warning('먼저 로어북 검사를 해주세요'); return; }
    const s = getSettings();
    const cd = await loadCharData(char);
    const active = loreCheckCache.entries.filter(e => !e.disable && !e.constant && e.content.trim()).slice(0, 60);
    if (!active.length) { toastr.info('키워드로 켜지는 항목이 없어요. 상시 항목에는 키워드가 필요 없어요.'); return; }
    const ref = String(cd.refText || '').trim();
    const list = active.map((e, i) => `#${i} ${e.name}\nkeys: ${e.key.join(', ') || '(none)'}\n${truncate(e.content.replace(/\s+/g, ' '), 500)}`).join('\n\n');
    running = true;
    updateRunState();
    try {
        const system = [
            'You find the other names people use for the subject of each SillyTavern lorebook entry, so the entry also fires when a chat uses one of them.',
            'For every entry, list names for its subject that appear in the given text: nicknames, short names, family or given name alone, titles and ranks, honorific forms, other-language spellings (Korean, Japanese, English), and what other characters call them.',
            'Copy each name exactly as written in the text. Only names that are in the given text; nothing from your own memory of the work.',
            'Prefer the forms people type in a chat. Leave out the existing keys, single characters, common words, and the main character\'s or {{user}}\'s own name.',
            '"idx" is the #number of the entry. At most 6 names per entry. Entries with nothing to add can be left out.',
            NO_SHIP_RULE,
            'JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            '{"entries": [{"idx": 0, "names": [{"name": "", "who": "<one Korean line: who uses this name, or what kind of name it is>"}]}]}',
        ].join('\n');
        const prompt = [
            ref ? `[원작 자료 발췌]\n${truncate(ref, 9000)}` : '',
            `[Lorebook entries: ${active.length}]\n${list}`,
            'Now output the JSON.',
        ].filter(Boolean).join('\n\n');
        const r = await requestJsonComplete({ system: withCustom(system, 'doctor'), prompt, profileId: s.evalProfile, maxTokens: 4000, label: '🧠 별명 찾는 중…' });
        const pool = `${ref}\n${active.map(e => e.content).join('\n')}`.toLowerCase();
        const own = [char.name, ctx().name1, ctx().name2].filter(Boolean).flatMap(n => [n, ...String(n).split(/\s+/)]).map(x => x.trim().toLowerCase());
        const rows = [];
        for (const x of arr(r?.entries)) {
            const e = active[Number(x?.idx)];
            if (!e || rows.some(y => y.e === e)) continue;
            const have = new Set(e.key.concat(e.keysecondary).map(k => k.trim().toLowerCase()));
            const add = [];
            for (const n of arr(x?.names)) {
                const name = String(n?.name || '').trim();
                const low = name.toLowerCase();
                if ([...name].length < 2 || name.length > 30 || have.has(low) || own.includes(low) || /\{\{/.test(name) || !pool.includes(low) || add.some(a => a.name.toLowerCase() === low)) continue;
                add.push({ name, who: truncate(String(n?.who || ''), 80) });
            }
            if (add.length) rows.push({ e, add: add.slice(0, 6) });
        }
        loreCheckCache.alias = { time: Date.now(), ref: !!ref, rows: rows.map(({ e, add }) => ({ entry: { book: e.book, uid: e.uid, name: e.name }, keys: e.key.slice(0, 6), add })) };
        renderLoreCheck();
        setStatus(`✅ 별명 키워드 찾기 완료 — 항목 ${rows.length}개에 넣을 별명이 있어요`);
        scrollPanelTo($id('lore_alias_view'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 별명 키워드 찾기 실패: ${e.message}`);
        btError(`별명 키워드 찾기 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

function loreAliasHtml(al) {
    if (!al) return '';
    const rows = arr(al.rows);
    return `<section class="bt-card">${cardHead('Nicknames', '별명으로 키워드 보강', `${al.ref ? '원작 자료와 로어북 내용' : '로어북 내용'}에 실제로 나오는 다른 이름만 골랐어요. 키워드 추가는 적용 기록에서 되돌릴 수 있어요.`)}
        ${rows.length ? `<div class="bt-stack">${rows.map((x, i) => `
          <article class="bt-issue bt-sev-line-low">
            <div class="bt-fixwhat">${escapeHtml(x.entry.name)}</div>
            ${x.keys.length ? `<p class="bt-note">지금 키워드: ${escapeHtml(x.keys.join(', '))}</p>` : ''}
            <ul class="bt-list bt-examples">${x.add.map(a => `<li><b>${escapeHtml(a.name)}</b>${a.who ? ` <small class="bt-muted">${escapeHtml(a.who)}</small>` : ''}</li>`).join('')}</ul>
            <div class="bt-actions bt-actions-end"><button type="button" class="bt-btn bt-btn-sm bt-lore-aliaskeys" data-i="${i}">${ico('key')}<span>키워드 ${x.add.length}개 추가</span></button></div>
          </article>`).join('')}</div>`
            : `<div class="bt-callout">${ico('circle-check')}<div class="bt-prose"><p>키워드에 빠진 별명을 찾지 못했어요.${al.ref ? '' : ' 원작 자료를 불러오면 더 많이 찾을 수 있어요.'}</p></div></div>`}
      </section>`;
}

async function applyLoreKeys(entryRef, addKeys) {
    const char = getCurrentCharacter();
    const c = ctx();
    const data = await loadWorld(entryRef.book);
    const e = data?.entries?.[entryRef.uid];
    if (!e) { btError('로어북 항목을 찾지 못했어요'); return false; }
    const before = [...arr(e.key)];
    const have = new Set(before.map(k => String(k).trim().toLowerCase()));
    const add = addKeys.map(k => String(k).trim()).filter(k => k && !have.has(k.toLowerCase()));
    if (!add.length) { toastr.info('이미 다 들어 있는 키워드예요'); return false; }
    e.key = [...before, ...add];
    await saveWorld(entryRef.book, data);
    try { c.reloadWorldInfoEditor?.(entryRef.book, true); } catch { /* optional */ }
    await logApply(char, { kind: 'lore-keys', label: `로어북 키워드: ${entryRef.name} (+${add.join(', ')})`, world: entryRef.book, uid: entryRef.uid, before, after: e.key });
    toastr.success(`키워드 ${add.length}개를 추가했어요`);
    return true;
}

function renderLoreCheck() {
    const el = $id('doc_lore');
    if (!el) return;
    const d = loreCheckCache;
    if (!d) { el.innerHTML = ''; return; }
    const active = d.entries.filter(e => !e.disable);
    const constTok = active.filter(e => e.constant).reduce((a, e) => a + e.tokens, 0);
    const nowTok = d.now.reduce((a, e) => a + e.tokens, 0);
    const books = d.books.map(b => `<div class="bt-lore-book"><span class="bt-tag bt-lore-kind-${b.kind}">${BOOK_KIND[b.kind].label}</span><b>${escapeHtml(b.name)}</b><small>${b.error ? '불러오기 실패' : `${b.count ?? 0}개 항목`}</small></div>`).join('');
    const findings = d.findings.map(f => `
        <article class="bt-issue bt-sev-line-${f.severity}">
            <div class="bt-issue-head">${sevTag(f.severity)}<span class="bt-issue-cat">${escapeHtml(f.category)}</span></div>
            <div class="bt-fixwhat">${escapeHtml(f.title)}</div>
            <div class="bt-prose bt-muted">${prose(f.detail)}</div>
            ${f.examples?.length ? `<ul class="bt-list bt-examples">${f.examples.map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul>` : ''}
        </article>`).join('');
    const nowList = d.now.length ? `<ul class="bt-list bt-lore-now">${d.now.slice(0, 20).map(e => `<li><b>${escapeHtml(e.name)}</b> <small class="bt-muted">${e.constant ? '상시' : escapeHtml(e.key.slice(0, 3).join(', '))} · ${e.tokens}토큰</small></li>`).join('')}</ul>` : '<p class="bt-note">지금은 켜지는 항목이 없어요.</p>';
    const ai = d.ai?.result;
    const aiIssues = arr(ai?.issues).map((x, i) => `
        <article class="bt-issue bt-sev-line-${escapeHtml(x.severity || 'low')}">
            <div class="bt-issue-head">${sevTag(x.severity)}<span class="bt-issue-cat">${escapeHtml(x.category || '')}</span>${x.entry ? `<span class="bt-tag bt-tag-ghost">${escapeHtml(x.entry.name)}</span>` : ''}${funBadge(x.fun_impact, x.fun_note)}${contBadge(x.continuity)}</div>
            <div class="bt-fixwhat">${escapeHtml(x.problem || '')}</div>
            ${x.fix ? `<div class="bt-prose bt-muted">${prose(x.fix)}</div>` : ''}
            ${x.add_keys?.length ? `<div class="bt-lore-keys">${x.add_keys.map(k => `<span class="bt-tag">+ ${escapeHtml(k)}</span>`).join('')}</div>` : ''}
            ${x.paste ? `<pre class="bt-paste">${escapeHtml(x.paste)}</pre>` : ''}
            ${x.entry ? `<div class="bt-actions bt-actions-end">
                ${x.add_keys?.length ? `<button type="button" class="bt-btn bt-btn-sm bt-lore-addkeys" data-i="${i}">${ico('key')}<span>키워드 추가</span></button>` : ''}
                ${x.paste ? `<button type="button" class="bt-btn bt-btn-sm bt-btn-primary bt-lore-replace" data-i="${i}">${ico('file-import')}<span>내용 바꾸기</span></button>` : ''}
            </div>` : ''}
        </article>`).join('');
    const missing = arr(ai?.missing).map((m, i) => `
        <article class="bt-sugg">
            <div class="bt-sugg-head"><b>${escapeHtml(m.name || '새 항목')}</b><span class="bt-sugg-btns">${copyBtn('bt-lore-mcopy', i)}${applyBtn('bt-lore-madd', i)}</span></div>
            ${m.why ? `<div class="bt-prose bt-muted">${prose(m.why)}</div>` : ''}
            <div class="bt-lore-keys">${arr(m.keys).map(k => `<span class="bt-tag">${escapeHtml(k)}</span>`).join('')}</div>
            <pre class="bt-paste">${escapeHtml(m.content)}</pre>
        </article>`).join('');
    el.innerHTML = `
        <section class="bt-card">
            ${cardHead('Lorebook', '로어북 검사', `${escapeHtml(new Date(d.time).toLocaleString())}`)}
            ${d.books.length ? `<div class="bt-lore-books">${books}</div>` : ''}
            <details class="bt-disclosure bt-disclosure-sm" ${d.books.length ? '' : 'open'}><summary><span>찾아본 곳</span>${ico('chevron-down')}</summary><ul class="bt-list bt-lore-diag">${arr(d.diag).map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul>
                <div class="bt-lore-manual">${field('검사할 로어북 직접 추가', '<select id="bt_lore_manual" class="bt-input"><option value="">불러오는 중…</option></select>', '연결이 안 잡힐 때')}
                <div class="bt-actions"><button type="button" id="bt_lore_manual_add" class="bt-btn bt-btn-sm">${ico('plus')}<span>추가하고 다시 검사</span></button>${d.books.some(b => b.kind === 'manual') ? `<button type="button" id="bt_lore_manual_clear" class="bt-btn bt-btn-sm">${ico('xmark')}<span>직접 추가한 것 빼기</span></button>` : ''}</div></div>
            </details>
            <div class="bt-lore-stats">
                <div><b>${active.length}</b><span>켜진 항목</span></div>
                <div><b>${constTok.toLocaleString()}</b><span>상시 토큰 (매 턴)</span></div>
                <div><b>${nowTok.toLocaleString()}</b><span>지금 켜지는 토큰</span></div>
            </div>
            <details class="bt-disclosure bt-disclosure-sm"><summary><span>지금 채팅에서 켜지는 항목 ${d.now.length}개</span>${ico('chevron-down')}</summary>${nowList}<p class="bt-note">최근 메시지 ${d.g.depth}개(항목별 검색 깊이)를 기준으로 키워드를 찾은 예상이에요. 그룹·확률·타이머 설정은 빼고 계산해요.</p></details>
        </section>
        <section class="bt-card">
            ${cardHead('Check', '구조·키워드 검사', d.findings.length ? `${d.findings.length}가지를 찾았어요.` : '')}
            ${findings ? `<div class="bt-stack">${findings}</div>` : `<div class="bt-callout">${ico('circle-check')}<div class="bt-prose"><p>키워드, 상시 항목, 중복 모두 괜찮아요.</p></div></div>`}
        </section>
        ${active.length ? `<section class="bt-card">
            ${cardHead('AI check', '로어북으로 AI 검사', '연결된 로어북을 기준으로 삼아서 검사해요.')}
            <div class="bt-vset-btns">
                <button type="button" class="bt-vset-btn" id="bt_lore_ai"><span class="bt-doc-ico">${ico('wand-magic-sparkles')}</span><span class="bt-vset-text"><b>로어북 내용 점검</b><small>모순·빠진 키워드·설명 나열·새로 있으면 좋은 항목</small></span>${ico('chevron-right')}</button>
                <button type="button" class="bt-vset-btn" id="bt_lore_chat"><span class="bt-doc-ico">${ico('comments')}</span><span class="bt-vset-text"><b>로어북 기준으로 채팅 검사</b><small>지금 채팅의 봇 답장이 로어북 설정·지시를 따르고, 켜진 항목을 장면에 살리는지 봐요.</small></span>${ico('chevron-right')}</button>
                <button type="button" class="bt-vset-btn" id="bt_lore_card"><span class="bt-doc-ico">${ico('id-card')}</span><span class="bt-vset-text"><b>로어북 지시에 맞게 카드 검사</b><small>로어북에 적힌 지시사항을 찾아서, 카드가 부딪히거나 못 받쳐주는 곳을 고쳐요.</small></span>${ico('chevron-right')}</button>
                <button type="button" class="bt-vset-btn" id="bt_lore_alias"><span class="bt-doc-ico">${ico('tags')}</span><span class="bt-vset-text"><b>별명으로 키워드 보강</b><small>원작 자료에서 별명·호칭을 찾아 빠진 키워드를 알려줘요.</small></span></button>
            </div>
        </section>` : ''}
        <div id="bt_lore_chat_view" class="bt-result">${loreChatHtml(d.chatAi)}</div>
        <div id="bt_lore_card_view" class="bt-result">${loreCardHtml(d.cardAi)}</div>
        <div id="bt_lore_alias_view" class="bt-result">${loreAliasHtml(d.alias)}</div>
        <div id="bt_lore_ai_view" class="bt-result">${ai ? `
            <section class="bt-card bt-hero">
                ${ringHtml(Math.max(0, Math.min(100, Number(ai.score) || 0)))}
                <div class="bt-hero-meta"><span class="bt-eyebrow">로어북 점검</span><h3>로어북 내용 점검</h3><div class="bt-hero-sub"><span>${escapeHtml(new Date(d.ai.time).toLocaleString())}</span></div></div>
            </section>
            ${ai.summary ? `<section class="bt-card bt-summary">${ico('book')}<div class="bt-prose">${prose(ai.summary)}</div></section>` : ''}
            ${aiIssues ? `<section class="bt-card">${cardHead('Issues', '고칠 곳', '키워드 추가와 내용 바꾸기는 원본이 백업돼서 적용 기록에서 되돌릴 수 있어요.')}<div class="bt-stack">${aiIssues}</div></section>` : ''}
            ${missing ? `<section class="bt-card">${cardHead('Missing', '있으면 좋은 항목')}<div class="bt-stack">${missing}</div></section>` : ''}` : ''}</div>`;
    $id('lore_ai')?.addEventListener('click', runLoreAi);
    (async () => {
        const sel = $id('lore_manual');
        if (!sel) return;
        const names = await allWorldNames();
        sel.innerHTML = names.length ? names.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('') : '<option value="">로어북 목록을 못 읽었어요</option>';
    })();
    $id('lore_manual_add')?.addEventListener('click', async () => {
        const name = $id('lore_manual')?.value;
        const ch = getCurrentCharacter();
        if (!name || !ch) return;
        const cd = await loadCharData(ch);
        cd.manualBooks = [...new Set([...arr(cd.manualBooks), name])];
        await saveCharData(ch, cd);
        runLoreCheck();
    });
    $id('lore_manual_clear')?.addEventListener('click', async () => {
        const ch = getCurrentCharacter();
        if (!ch) return;
        const cd = await loadCharData(ch);
        cd.manualBooks = [];
        await saveCharData(ch, cd);
        runLoreCheck();
    });
    $id('lore_chat')?.addEventListener('click', runLoreChatCheck);
    $id('lore_card')?.addEventListener('click', runLoreCardCheck);
    $id('lore_alias')?.addEventListener('click', runLoreAlias);
    bindLoreAiViews(d);
    el.querySelectorAll('.bt-lore-aliaskeys').forEach(b => b.addEventListener('click', async () => {
        const x = d.alias?.rows?.[Number(b.dataset.i)];
        if (!x) return;
        if (isReadonlyBook(x.entry.book)) { toastr.info('카드 내장 로어북은 가져와서 연결한 뒤에 고칠 수 있어요'); return; }
        if (await applyLoreKeys(x.entry, x.add.map(a => a.name))) { b.classList.add('disabled'); b.querySelector('span').textContent = '추가됨'; }
    }));
    el.querySelectorAll('.bt-lore-addkeys').forEach(b => b.addEventListener('click', async () => {
        const x = ai.issues[Number(b.dataset.i)];
        if (isReadonlyBook(x?.entry?.book)) { toastr.info('카드 내장 로어북은 가져와서 연결한 뒤에 고칠 수 있어요'); return; }
        if (x?.entry && await applyLoreKeys(x.entry, x.add_keys || [])) { b.classList.add('disabled'); b.querySelector('span').textContent = '추가됨'; }
    }));
    el.querySelectorAll('.bt-lore-replace').forEach(b => b.addEventListener('click', async () => {
        const x = ai.issues[Number(b.dataset.i)];
        if (!x?.entry) return;
        if (isReadonlyBook(x.entry.book)) { toastr.info('카드 내장 로어북은 가져와서 연결한 뒤에 고칠 수 있어요'); return; }
        const ok = await applyReplace({ kind: 'lore', world: x.entry.book, uid: x.entry.uid, label: `로어북: ${x.entry.name}` }, x.paste, { tag: '수정' });
        if (ok) { b.classList.add('disabled'); b.querySelector('span').textContent = '적용됨'; }
    }));
    el.querySelectorAll('.bt-lore-mcopy').forEach(b => b.addEventListener('click', () => { const m = ai.missing[Number(b.dataset.idx)]; if (m) copyText(`[${arr(m.keys).join(', ')}]\n${m.content}`); }));
    el.querySelectorAll('.bt-lore-madd').forEach(b => b.addEventListener('click', async () => {
        const m = ai.missing[Number(b.dataset.idx)];
        const book = d.books.find(x => x.kind === 'char' && !x.error)?.name || d.books.find(x => !x.error && !x.readonly)?.name;
        if (!m || !book) { toastr.warning('항목을 넣을 로어북이 없어요'); return; }
        const char = getCurrentCharacter();
        const uid = await addLoreEntry(book, { comment: m.name, keys: arr(m.keys).filter(Boolean), content: m.content });
        await logApply(char, { kind: 'lore', label: `로어북: ${m.name} (로어북 검사)`, world: book, uid, after: m.content });
        toastr.success(`“${book}”에 새 항목을 추가했어요`);
        b.classList.add('disabled');
    }));
}


// --- lorebook as reference: lore-grounded chat check + card-vs-lore-instructions check ---

/** Plain text of every enabled entry in the linked lorebooks (constant entries first). */
async function loreReferenceText(char, maxChars = 8000) {
    const books = await getLinkedBooks(char);
    const items = [];
    for (const b of books) {
        try {
            const list = b.kind === 'embedded'
                ? arr(char?.data?.character_book?.entries).map(e => ({ ...e, key: e.keys, disable: e.enabled === false }))
                : Object.values((await loadWorld(b.name))?.entries || {});
            for (const e of list) {
                if (e.disable || !String(e.content || '').trim()) continue;
                items.push({ constant: !!e.constant, text: `- [${e.comment || arr(e.key).slice(0, 3).join(', ') || `#${e.uid}`}${e.constant ? ' · constant' : ` · keys: ${arr(e.key).slice(0, 4).join(', ')}`}] ${String(e.content).trim()}` });
            }
        } catch { /* skip broken book */ }
    }
    items.sort((a, b) => Number(b.constant) - Number(a.constant));
    return truncate(items.map(x => x.text).join('\n'), maxChars);
}

async function ensureLoreCache(char) {
    if (loreCheckCache?.char === char.avatar && loreCheckCache.entries) return loreCheckCache;
    await runLoreCheck();
    return loreCheckCache;
}

function loreIndexList(active, maxEach = 700) {
    return active.map((e, i) => `#${i} [${e.book}] ${e.constant ? 'constant' : `keys: ${e.key.join(', ') || '(none)'}`} — ${e.name}\n${truncate(e.content, maxEach)}`).join('\n\n');
}

/** Finds a quoted passage in text, tolerating line-break and spacing differences. Returns [start, end] or null. */
function findQuote(text, quote) {
    const q = String(quote || '').replace(/\r\n?/g, '\n').trim().replace(/^["“”'‘’]+|["“”'‘’]+$/g, '').trim();
    if (q.length < 4) return null;
    const i = text.indexOf(q);
    if (i !== -1) return [i, i + q.length];
    const pattern = q.split(/\s+/).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
    const m = new RegExp(pattern).exec(text);
    return m ? [m.index, m.index + m[0].length] : null;
}

/** Replaces one quoted passage in a card field (falls back to the normal apply dialog). */
async function applyQuoteReplace(field, quote, paste, reason) {
    const key = normalizeField(field);
    if (!APPLY_FIELDS[key] || key === 'lorebook') return openApplyDialog({ field: key, text: paste, reason });
    const cur = readField(key);
    const span = cur === null ? null : findQuote(cur, quote);
    if (span) {
        return applyReplace({ kind: 'field', field: key, label: APPLY_FIELDS[key].label }, cur.slice(0, span[0]) + paste + cur.slice(span[1]), { tag: '로어북 맞춤', note: reason });
    }
    return openApplyDialog({ field: key, text: paste, reason });
}

async function runLoreChatCheck() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const d = await ensureLoreCache(char);
    const active = arr(d?.entries).filter(e => !e.disable && e.content.trim()).slice(0, 60);
    if (!active.length) { toastr.warning('검사할 로어북 항목이 없어요'); return; }
    const s = getSettings();
    const msgs = ctx().chat.filter(m => m && !m.is_system && typeof m.mes === 'string').slice(-Math.max(Number(s.evalMessages) || 20, 10));
    if (msgs.filter(m => !m.is_user).length < 2) { toastr.warning('봇 답장이 있는 채팅을 열어주세요'); return; }
    const { userName, charName } = testerNames();
    const g = d.g || { depth: 2, wholeWords: false, caseSensitive: false };
    // annotate every bot reply with the entries that were active when it was written
    let k = 0;
    const log = msgs.map((m, i) => {
        if (m.is_user) return `${userName}: ${truncate(m.mes, 1200)}`;
        const fired = active.map((e, idx) => ({ e, idx })).filter(({ e }) => entryFires(e, msgs.slice(Math.max(0, i - (Number(e.scanDepth) || g.depth)), i).map(x => x.mes).join('\n'), g)).map(x => `#${x.idx}`);
        k++;
        return `[BOT ${k}] (active lorebook entries: ${fired.join(', ') || 'none'})\n${charName}: ${truncate(m.mes, 1500)}`;
    }).join('\n\n');
    const cd = await loadCharData(char);
    running = true;
    updateRunState();
    try {
        const system = [
            'You check whether a roleplay bot\'s replies follow its linked lorebook (World Info). The lorebook is the reference for this bot\'s world: facts, relationships, places, rules and instructions.',
            'Each bot reply lists which lorebook entries were active (inserted into the prompt) when it was written. Judge three things:',
            '- facts: does the bot contradict lorebook facts (names, relationships, places, history, abilities, setting rules)?',
            '- rules: does the bot follow instructions written inside lorebook entries (style, behaviour, "always/never" rules)?',
            '- use: when an entry was active and relevant, did the bot actually USE it in the scene (or ignore it / info-dump it verbatim)?',
            'Quote the exact bot line for every violation. Fix it at the source: either rewrite the lore entry so the model follows it (where="lore", paste = FULL new content of that entry), or add/adjust the card (where = card field, paste = sentence(s) to add).',
            'Info-dumping lore text verbatim into a reply is also a problem: the lore should be SHOWN in the scene.',
            funGuard(cd),
            NO_SHIP_RULE,
            CHAT_CONTEXT_RULE,
            'Everything human-readable in natural Korean; quotes of bot lines stay exactly as written.',
            pasteLangRule(cd),
            'Limits: violations ≤ 8, unused ≤ 5, good ≤ 4. "idx" = lorebook entry #number, "reply" = BOT number.',
            'JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            '{"score": <0-100>, "scores": {"facts": 0, "rules": 0, "use": 0}, "summary": "<2-3 sentences>",',
            ` "violations": [{"reply": 1, "quote": "", "idx": 0, "kind": "facts"|"rules"|"use"|"dump", "problem": "", "fix": "", "where": "lore"|"description"|"personality"|"mes_example"|"system_prompt"|"post_history", "paste": "", ${FUN_IMPACT_DOC}}],`,
            ' "unused": [{"idx": 0, "why": "", "fix": ""}],',
            ' "good": ["<a scene that used the lorebook well>"]}',
        ].join('\n');
        const prompt = [
            `[Lorebook entries: ${active.length}]\n${loreIndexList(active)}`,
            `[Character card]\n${truncate(collectCard(char), 5000)}`,
            chatOpeningBlock(msgs.length),
            `[Chat — last ${msgs.length} messages]\n${log}`,
            'Now output the JSON.',
        ].filter(Boolean).join('\n\n');
        const r = await requestJsonComplete({ system: withCustom(system, 'doctor'), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '📚 로어북 기준으로 채팅 검사 중…' });
        const ref = (i) => active[Number(i)] ? { book: active[Number(i)].book, uid: active[Number(i)].uid, name: active[Number(i)].name } : null;
        r.violations = arr(r.violations).filter(x => x && !hasShip(`${x.problem} ${x.fix} ${x.paste}`)).map(x => ({ ...x, entry: ref(x.idx) }));
        r.unused = arr(r.unused).filter(Boolean).map(x => ({ ...x, entry: ref(x.idx) }));
        d.chatAi = { time: Date.now(), result: r };
        renderLoreCheck();
        setStatus(`✅ 로어북 기준 채팅 검사 완료 — ${r.score ?? '?'}점`);
        scrollPanelTo($id('lore_chat_view'));
    } catch (e) {
        console.error(LOG, e);
        if (e.raw) btError('결과 형식이 깨졌어요. 한 번 더 눌러주세요.');
        setStatus(`❌ 로어북 기준 채팅 검사 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

async function runLoreCardCheck() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const d = await ensureLoreCache(char);
    const active = arr(d?.entries).filter(e => !e.disable && e.content.trim()).slice(0, 60);
    if (!active.length) { toastr.warning('검사할 로어북 항목이 없어요'); return; }
    const s = getSettings();
    const cd = await loadCharData(char);
    running = true;
    updateRunState();
    try {
        const system = [
            'You check a SillyTavern character card against the instructions and settings written in its linked lorebooks (World Info).',
            'Step 1 — rules: find the lorebook entries that contain INSTRUCTIONS or binding settings (writing style, behaviour rules, "always/never", world rules, how {{char}} treats {{user}}, format rules). Summarize each rule briefly.',
            'Step 2 — conflicts: find card text that contradicts or overrides those rules (quote the exact card passage, give its field). Provide paste = a rewritten version of exactly that quoted passage that agrees with the lorebook.',
            'Step 3 — missing: rules the card should support but does not (e.g. the lore says he calls the user by a nickname but the example dialogue never does). Provide paste = sentence(s) to add to the given field.',
            'Step 4 — overrides: card instructions that will make the model ignore the lorebook (e.g. "ignore other info", constant rules that clash). Also flag lore rules that are so vague the card cannot follow them.',
            'Fix toward the lorebook, but keep the card fun and in the creator\'s direction. If a lore rule itself is the problem, say so in "problem" instead of bending the card.',
            funGuard(cd),
            NO_SHIP_RULE,
            'Everything human-readable in natural Korean; card_quote must be copied EXACTLY from the card (same language, same wording).',
            pasteLangRule(cd),
            'Limits: rules ≤ 12, conflicts ≤ 8, missing ≤ 6, overrides ≤ 4. "idx" = lorebook entry #number.',
            'JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            '{"score": <0-100 how well the card follows the lorebook>, "summary": "<2-3 sentences>",',
            ' "rules": [{"idx": 0, "rule": ""}],',
            ` "conflicts": [{"idx": 0, "rule": "", "field": "description"|"personality"|"scenario"|"first_mes"|"mes_example"|"system_prompt"|"post_history"|"char_note", "card_quote": "", "problem": "", "fix": "", "paste": "", ${FUN_IMPACT_DOC}}],`,
            ` "missing": [{"idx": 0, "rule": "", "field": "", "paste": "", "why": "", ${FUN_IMPACT_DOC}}],`,
            ' "overrides": [{"field": "", "card_quote": "", "problem": ""}]}',
        ].join('\n');
        const fields = ['description', 'personality', 'scenario', 'first_mes', 'mes_example', 'system_prompt', 'post_history', 'char_note']
            .map(k => [k, rawCardValue(char, k)]).filter(([, v]) => String(v).trim())
            .map(([k, v]) => `### field: ${k}\n${truncate(v, 5000)}`).join('\n\n');
        const prompt = [
            `[Lorebook entries: ${active.length}]\n${loreIndexList(active, 900)}`,
            `[Character card — by field]\n${fields}`,
            'Now output the JSON.',
        ].join('\n\n');
        const r = await requestJsonComplete({ system: withCustom(system, 'doctor'), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '📚 로어북 지시에 맞게 카드 검사 중…' });
        const ref = (i) => active[Number(i)] ? { book: active[Number(i)].book, uid: active[Number(i)].uid, name: active[Number(i)].name } : null;
        for (const key of ['rules', 'conflicts', 'missing']) r[key] = arr(r[key]).filter(x => x && !hasShip(JSON.stringify(x))).map(x => ({ ...x, entry: ref(x.idx) }));
        r.overrides = arr(r.overrides).filter(Boolean);
        d.cardAi = { time: Date.now(), result: r };
        renderLoreCheck();
        setStatus(`✅ 로어북 지시 기준 카드 검사 완료 — ${r.score ?? '?'}점`);
        scrollPanelTo($id('lore_card_view'));
    } catch (e) {
        console.error(LOG, e);
        if (e.raw) btError('결과 형식이 깨졌어요. 한 번 더 눌러주세요.');
        setStatus(`❌ 로어북 지시 기준 카드 검사 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

const LORE_KIND_LABEL = { facts: '설정 어긋남', rules: '지시 안 따름', use: '활용 안 함', dump: '설정 나열' };

function loreChatHtml(ai) {
    if (!ai?.result) return '';
    const r = ai.result;
    const sc = r.scores || {};
    const meter = (label, v) => meterHtml(label, v ?? null);
    const v = arr(r.violations).map((x, i) => `
        <article class="bt-issue bt-sev-line-${x.kind === 'facts' ? 'high' : x.kind === 'rules' ? 'medium' : 'low'}">
            <div class="bt-issue-head"><span class="bt-tag">${escapeHtml(LORE_KIND_LABEL[x.kind] || x.kind || '')}</span>${x.reply ? `<span class="bt-tag bt-tag-ghost">답장 ${escapeHtml(String(x.reply))}</span>` : ''}${x.entry ? `<span class="bt-tag bt-tag-ghost">${escapeHtml(x.entry.name)}</span>` : ''}${funBadge(x.fun_impact, x.fun_note)}${contBadge(x.continuity)}</div>
            <div class="bt-fixwhat">${escapeHtml(x.problem || '')}</div>
            ${x.quote ? `<blockquote class="bt-quote">${escapeHtml(x.quote)}</blockquote>` : ''}
            ${x.fix ? `<div class="bt-prose bt-muted">${prose(x.fix)}</div>` : ''}
            ${x.paste ? `<pre class="bt-paste">${escapeHtml(x.paste)}</pre><div class="bt-actions bt-actions-end"><button type="button" class="bt-btn bt-btn-sm bt-btn-primary bt-lc-apply" data-i="${i}">${ico('file-import')}<span>${x.where === 'lore' ? '로어북 항목 바꾸기' : `${escapeHtml(FIELD_LABEL[x.where] || x.where || '')}에 넣기`}</span></button></div>` : ''}
        </article>`).join('');
    const unused = arr(r.unused).map(x => `<li><b>${escapeHtml(x.entry?.name || `#${x.idx}`)}</b> — ${escapeHtml(x.why || '')}${x.fix ? `<div class="bt-muted">${escapeHtml(x.fix)}</div>` : ''}</li>`).join('');
    return `
        <section class="bt-card bt-hero">
            ${ringHtml(Math.max(0, Math.min(100, Number(r.score) || 0)))}
            <div class="bt-hero-meta"><span class="bt-eyebrow">로어북 × 대화</span><h3>로어북 기준 채팅 검사</h3><div class="bt-hero-sub"><span>${escapeHtml(new Date(ai.time).toLocaleString())}</span></div></div>
        </section>
        <section class="bt-card"><div class="bt-meters">${meter('설정 일치', sc.facts)}${meter('지시 따름', sc.rules)}${meter('로어 활용', sc.use)}</div>
            ${r.summary ? `<div class="bt-prose" style="margin-top:12px">${prose(r.summary)}</div>` : ''}
            ${r.good?.length ? `<div class="bt-restyle-changes" style="margin-top:12px"><span>잘 살린 장면</span>${renderList(r.good)}</div>` : ''}</section>
        ${v ? `<section class="bt-card">${cardHead('Violations', '로어북과 어긋난 답장', '로어북 항목을 고치거나 카드에 한 줄 더해서 원인부터 고쳐요.')}<div class="bt-stack">${v}</div></section>` : ''}
        ${unused ? `<section class="bt-card">${cardHead('Unused', '켜졌는데 안 쓰인 항목')}<ul class="bt-list">${unused}</ul></section>` : ''}`;
}

function loreCardHtml(ai) {
    if (!ai?.result) return '';
    const r = ai.result;
    const rules = arr(r.rules).map(x => `<li><b>${escapeHtml(x.entry?.name || `#${x.idx}`)}</b> — ${escapeHtml(x.rule || '')}</li>`).join('');
    const conflicts = arr(r.conflicts).map((x, i) => `
        <article class="bt-issue bt-sev-line-high">
            <div class="bt-issue-head"><span class="bt-tag">${escapeHtml(FIELD_LABEL[x.field] || x.field || '')}</span>${x.entry ? `<span class="bt-tag bt-tag-ghost">${escapeHtml(x.entry.name)}</span>` : ''}${funBadge(x.fun_impact, x.fun_note)}${contBadge(x.continuity)}</div>
            <div class="bt-fixwhat">${escapeHtml(x.problem || '')}</div>
            ${x.rule ? `<div class="bt-prose bt-muted"><p>로어북: ${escapeHtml(x.rule)}</p></div>` : ''}
            ${x.card_quote ? `<blockquote class="bt-quote">${escapeHtml(x.card_quote)}</blockquote>` : ''}
            ${x.paste ? `<pre class="bt-paste">${escapeHtml(x.paste)}</pre><div class="bt-actions bt-actions-end"><button type="button" class="bt-btn bt-btn-sm bt-btn-primary bt-lk-fix" data-i="${i}">${ico('file-import')}<span>이 부분 바꾸기</span></button></div>` : ''}
        </article>`).join('');
    const missing = arr(r.missing).map((x, i) => `
        <article class="bt-sugg">
            <div class="bt-sugg-head"><span class="bt-tag">${escapeHtml(FIELD_LABEL[x.field] || x.field || '')}</span>${funBadge(x.fun_impact, x.fun_note)}${contBadge(x.continuity)}<span class="bt-sugg-btns">${copyBtn('bt-lk-mcopy', i)}${applyBtn('bt-lk-madd', i)}</span></div>
            <div class="bt-fixwhat" style="margin-top:6px">${escapeHtml(x.rule || '')}</div>
            ${x.why ? `<div class="bt-prose bt-muted">${prose(x.why)}</div>` : ''}
            ${x.paste ? `<pre class="bt-paste">${escapeHtml(x.paste)}</pre>` : ''}
        </article>`).join('');
    const overrides = arr(r.overrides).map(x => `<li><b>${escapeHtml(FIELD_LABEL[x.field] || x.field || '')}</b> — ${escapeHtml(x.problem || '')}${x.card_quote ? `<div class="bt-quote">${escapeHtml(x.card_quote)}</div>` : ''}</li>`).join('');
    return `
        <section class="bt-card bt-hero">
            ${ringHtml(Math.max(0, Math.min(100, Number(r.score) || 0)))}
            <div class="bt-hero-meta"><span class="bt-eyebrow">로어북 × 카드</span><h3>로어북 지시 기준 카드 검사</h3><div class="bt-hero-sub"><span>${escapeHtml(new Date(ai.time).toLocaleString())}</span></div></div>
        </section>
        ${r.summary ? `<section class="bt-card bt-summary">${ico('book')}<div class="bt-prose">${prose(r.summary)}</div></section>` : ''}
        ${rules ? `<section class="bt-card"><details class="bt-disclosure bt-disclosure-sm"><summary><span>로어북에서 찾은 지시사항 ${r.rules.length}개</span>${ico('chevron-down')}</summary><ul class="bt-list">${rules}</ul></details></section>` : ''}
        ${conflicts ? `<section class="bt-card">${cardHead('Conflicts', '로어북과 부딪히는 카드 내용', '바꾸기를 누르면 인용된 부분만 고친 카드 전체를 보여주고, 확인하면 적용해요.')}<div class="bt-stack">${conflicts}</div></section>` : ''}
        ${missing ? `<section class="bt-card">${cardHead('Missing', '카드가 받쳐주지 못하는 지시')}<div class="bt-stack">${missing}</div></section>` : ''}
        ${overrides ? `<section class="bt-card bt-card-warn">${cardHead('Overrides', '로어북을 무시하게 만드는 부분')}<ul class="bt-list">${overrides}</ul></section>` : ''}
        ${!conflicts && !missing && !overrides ? `<div class="bt-callout">${ico('circle-check')}<div class="bt-prose"><p>카드가 로어북 지시와 잘 맞아요.</p></div></div>` : ''}`;
}

function bindLoreAiViews(d) {
    const el = $id('doc_lore');
    if (!el) return;
    const chat = d.chatAi?.result;
    el.querySelectorAll('.bt-lc-apply').forEach(b => b.addEventListener('click', async () => {
        const x = chat?.violations?.[Number(b.dataset.i)];
        if (!x) return;
        let ok;
        if (x.where === 'lore' && isReadonlyBook(x.entry?.book)) { toastr.info('카드 내장 로어북은 가져와서 연결한 뒤에 고칠 수 있어요'); return; }
        if (x.where === 'lore' && x.entry) ok = await applyReplace({ kind: 'lore', world: x.entry.book, uid: x.entry.uid, label: `로어북: ${x.entry.name}` }, x.paste, { tag: '수정', note: x.problem });
        else ok = await openApplyDialog({ field: x.where, text: x.paste, reason: x.problem });
        if (ok !== false && x.where === 'lore') { b.classList.add('disabled'); b.querySelector('span').textContent = '적용됨'; }
    }));
    const card = d.cardAi?.result;
    el.querySelectorAll('.bt-lk-fix').forEach(b => b.addEventListener('click', async () => {
        const x = card?.conflicts?.[Number(b.dataset.i)];
        if (!x) return;
        const ok = await applyQuoteReplace(x.field, x.card_quote, x.paste, x.problem);
        if (ok) { b.classList.add('disabled'); b.querySelector('span').textContent = '적용됨'; runDoctorLocal(true); }
    }));
    el.querySelectorAll('.bt-lk-mcopy').forEach(b => b.addEventListener('click', () => copyText(card?.missing?.[Number(b.dataset.idx)]?.paste || '')));
    el.querySelectorAll('.bt-lk-madd').forEach(b => b.addEventListener('click', () => {
        const x = card?.missing?.[Number(b.dataset.idx)];
        if (x) openApplyDialog({ field: x.field, text: x.paste || '', reason: x.rule || '' });
    }));
}


// ---------------------------------------------------------------------------
// Bot types (봇 종류): single character, multi-character card, simulation, RPG
// ---------------------------------------------------------------------------

const BOT_KINDS = {
    single: { label: '1인 캐릭터봇', short: '1인봇' },
    multi: { label: '다인봇 (한 카드에 여러 캐릭터)', short: '다인봇' },
    sim: { label: '시뮬레이션봇 (세계·NPC·상황 진행)', short: '시뮬봇' },
    rpg: { label: 'RPG봇 (스탯·전투·아이템·퀘스트)', short: 'RPG봇' },
};

/** The bot type is always chosen by the creator (no automatic guessing). */
function botKind(cd) {
    return BOT_KINDS[cd?.botKind] ? cd.botKind : 'single';
}

/** Roster lines: "이름 | 원어 이름 | 메모" */
function parseRoster(text) {
    return String(text || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
        const [name, orig = '', ...rest] = l.split('|').map(x => x.trim());
        return { name, orig, note: rest.join(' | ') };
    }).filter(x => x.name);
}

function rosterOf(cd) {
    return parseRoster(cd?.rosterText);
}

function botTypeGuide(cd) {
    const kind = botKind(cd);
    if (kind === 'single') return '';
    const roster = rosterOf(cd);
    const list = roster.length ? `\nCharacters / key NPCs in this card:\n${roster.slice(0, 20).map(r => `- ${r.name}${r.orig ? ` (${r.orig})` : ''}${r.note ? ` — ${r.note}` : ''}`).join('\n')}` : '';
    const body = {
        multi: 'BOT TYPE: multi-character card. One bot plays several characters. Judge and edit EACH character separately: distinct voices (no blending into one tone), consistent who-is-who, fair screen time, each one\'s relationship to {{user}} and to each other, characters reacting to each other, and the bot never merging them or speaking for {{user}}. Every fix must say which character it is for, and must keep per-character sections separate. "Faithful to the original" means each character is faithful to their own canon.',
        sim: 'BOT TYPE: simulation bot. The bot runs a world or situation as narrator/system: NPCs, time and place, events, often a status window or tracked values (affection, money, days). Judge: world-rule consistency, state tracking (time, place, relationships, values) without silent resets, the status-window format kept identical every reply, NPC variety and memorable NPC voices, meaningful consequences of {{user}}\'s choices, event pacing, and {{user}} agency (never decides for {{user}}). When editing, never break status templates, variable names, tags or formulas.',
        rpg: 'BOT TYPE: RPG / game-master bot. Judge: rule clarity and adherence, number consistency (HP/MP/gold/EXP/items change only with a cause and the math is right), checks or dice with real failure states (not everything succeeds), fair challenge and difficulty, inventory/quest/level tracking, the status-window format kept identical every reply, combat clarity and pacing, NPC and enemy personality, {{user}} agency, and how fun it is to PLAY (meaningful choices, rewards, tension). When editing, never break status templates, stat names, tags or formulas; keep numbers exact.',
    }[kind];
    return body + list;
}

// --- UI ---

function botKindCardHtml() {
    return `
      <section class="bt-card" id="bt_kind_card">
        ${cardHead('Bot type', '봇 종류', '기본은 1인 캐릭터봇이에요. 다인봇·시뮬레이션봇·RPG봇이면 직접 골라 주세요. 고르면 테스트 메시지, 평가 기준, 말투 검증, 진단이 그 봇에 맞게 바뀌어요.')}
        ${field('봇 종류', `<select id="bt_botkind" class="bt-input">${Object.entries(BOT_KINDS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>`, '직접 골라요')}
        <div id="bt_roster_box">
          ${field('등장인물 · 주요 NPC', '<textarea id="bt_roster" class="bt-input" rows="4" placeholder="한 줄에 한 명: 이름 | 원어 이름 | 메모&#10;무라사키바라 아츠시 | 紫原敦 | 요센 센터&#10;히무로 타츠야 | 氷室辰也 | 요센 가드"></textarea>', '한 줄에 한 명')}
          <div class="bt-actions">
            <button type="button" id="bt_roster_grab" class="bt-btn">${ico('users')}<span>카드에서 등장인물 찾기</span></button>
          </div>
          <p class="bt-note">다인봇은 캐릭터마다 따로 평가하고, 도구 탭의 말투·성격에서 캐릭터를 골라 한 명씩 검증할 수 있어요.</p>
        </div>
      </section>`;
}

function renderBotKindUI(cd) {
    const sel = $id('botkind');
    if (!sel) return;
    const kind = botKind(cd);
    sel.value = kind;
    const box = $id('roster_box');
    if (box) box.style.display = kind === 'single' ? 'none' : '';
    $id('roster').value = cd?.rosterText || '';
    renderVoiceMemberSelect(cd);
    const kc = $id('doc_kind_card');
    if (kc) {
        kc.style.display = kind === 'single' ? 'none' : '';
        const t = $id('doc_kind_title');
        if (t) t.textContent = `${BOT_KINDS[kind].short} 검사`;
        const st = $id('docbtn_status');
        if (st) st.style.display = kind === 'sim' || kind === 'rpg' ? '' : 'none';
    }
}

async function grabRoster() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
    const s = getSettings();
    const cd = await loadCharData(char);
    running = true;
    updateRunState();
    try {
        const system = [
            'List the characters this roleplay card plays or relies on (main characters and recurring named NPCs). Do not list {{user}}.',
            'name: the name in Korean (official Korean name if it exists). orig: the original-script name (Japanese for a Japanese work, English for an English-language work), or "". note: 3-8 Korean words about who they are (role, affiliation).',
            'At most 15 entries, most important first. Output ONE JSON object only: {"characters": [{"name": "", "orig": "", "note": ""}]}',
        ].join('\n');
        const prompt = [
            `[Card]\n${truncate(collectCard(char), 9000)}`,
            cd.refText ? `[Reference excerpt]\n${truncate(cd.refText, 2500)}` : '',
            'Now output the JSON.',
        ].filter(Boolean).join('\n\n');
        const r = await requestJson({ system, prompt, profileId: s.evalProfile, maxTokens: 4000, label: '👥 등장인물 찾는 중…' });
        const list = arr(r.characters).filter(x => x?.name).map(x => [x.name, x.orig || '', x.note || ''].join(' | ').replace(/\s\|\s*\|\s*$|\s\|\s*$/, ''));
        if (!list.length) throw new Error('등장인물을 찾지 못했어요');
        $id('roster').value = list.join('\n');
        await saveSourceFromUI(false);
        renderBotKindUI(await loadCharData(char));
        setStatus(`✅ 등장인물 ${list.length}명을 찾았어요 — 맞는지 확인해 주세요`);
    } catch (e) {
        setStatus(`❌ 등장인물 찾기 실패: ${e.message}`);
        btError(`등장인물 찾기 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

function bindBotKindUI() {
    $id('botkind').addEventListener('change', async () => {
        await saveSourceFromUI(false);
        const ch = getCurrentCharacter();
        if (ch) renderBotKindUI(await loadCharData(ch));
    });
    $id('roster').addEventListener('change', async () => {
        await saveSourceFromUI(false);
        const ch = getCurrentCharacter();
        if (ch) renderVoiceMemberSelect(await loadCharData(ch));
    });
    $id('roster_grab').addEventListener('click', grabRoster);
}

// --- per-character voice slots (multi-character cards) ---

function activeMember(cd) {
    if (botKind(cd) === 'single') return '';
    const names = rosterOf(cd).map(r => r.name);
    return names.includes(cd?.voiceMember) ? cd.voiceMember : '';
}

async function loadVoiceData(char) {
    const cd = await loadCharData(char);
    const who = activeMember(cd);
    if (!who) return cd;
    const slot = cd.memberVoice?.[who] || {};
    const r = rosterOf(cd).find(x => x.name === who);
    const names = slot.names || Object.assign(emptyNames(), { ko: who, ...(r?.orig ? (/[぀-ヿ一-鿿]/.test(r.orig) ? { ja: r.orig } : { en: r.orig }) : {}) });
    return { ...cd, names, voiceProfile: slot.voiceProfile || null, voiceResults: slot.voiceResults || {}, nsfwProfile: slot.nsfwProfile || null, nsfwRequest: slot.nsfwRequest || '', __member: who };
}

async function saveVoiceData(char, vd) {
    if (!vd.__member) { await saveCharData(char, vd); return; }
    const cd = await loadCharData(char);
    cd.memberVoice = cd.memberVoice || {};
    cd.memberVoice[vd.__member] = { names: vd.names, voiceProfile: vd.voiceProfile, voiceResults: vd.voiceResults, nsfwProfile: vd.nsfwProfile || null, nsfwRequest: vd.nsfwRequest || '' };
    await saveCharData(char, cd);
}

function voiceName(char, vd) {
    return vd?.__member || char?.name || '';
}

function memberFocusLine(vd) {
    return vd?.__member ? `This card plays several characters. Check ONLY ${vd.__member}'s lines and behaviour (lines spoken by ${vd.__member}); ignore the other characters except where they show how ${vd.__member} treats them.` : '';
}

function renderVoiceMemberSelect(cd) {
    const wrap = $id('vmember_wrap');
    const sel = $id('vmember');
    if (!wrap || !sel) return;
    const roster = rosterOf(cd);
    const show = botKind(cd) !== 'single' && roster.length > 0;
    wrap.style.display = show ? '' : 'none';
    if (!show) return;
    sel.innerHTML = `<option value="">카드 전체 (대표 캐릭터)</option>${roster.map(r => `<option value="${escapeHtml(r.name)}">${escapeHtml(r.name)}${r.orig ? ` · ${escapeHtml(r.orig)}` : ''}</option>`).join('')}`;
    sel.value = activeMember(cd);
}

function bindVoiceMember() {
    $id('vmember').addEventListener('change', async () => {
        const ch = getCurrentCharacter();
        if (!ch) return;
        const cd = await loadCharData(ch);
        cd.voiceMember = $id('vmember').value;
        await saveCharData(ch, cd);
        renderVoiceForChar(await loadVoiceData(ch));
        setStatus(cd.voiceMember ? `🗣 ${cd.voiceMember}의 말투·성격을 검증해요` : '');
    });
}

// --- status-window tracker (sim / RPG), no AI ---

const STAT_RE = /([A-Za-z가-힣ぁ-ヿ一-鿿][A-Za-z가-힣ぁ-ヿ一-鿿 ._]{0,14}?)\s*[:：=]\s*(-?\d[\d,]*(?:\.\d+)?)\s*(?:\/\s*(\d[\d,]*))?/g;

function extractStatus(mes) {
    const t = String(mes || '');
    const blocks = [];
    for (const m of t.matchAll(/```[\s\S]*?```|<(div|details|table|section|status)[\s\S]*?<\/\1>|\[[^\]\n]{0,300}\]|【[^】\n]{0,300}】/gi)) blocks.push([m[0], m.index]);
    // also lines with 3+ "key: number" pairs, e.g. "HP: 80/100 | MP: 20 | Gold: 50"
    for (const line of t.split('\n')) if ((line.match(/[:：=]\s*-?\d/g) || []).length >= 2) blocks.push([line, t.indexOf(line)]);
    const stats = {};
    let first = null;
    let end = 0;
    for (const [b, at] of blocks) {
        const plain = b.replace(/<[^>]+>/g, ' ');
        for (const m of plain.matchAll(STAT_RE)) {
            const key = m[1].trim().replace(/\s+/g, ' ');
            if (key.length < 1 || /^\d/.test(key)) continue;
            stats[key] = { v: Number(m[2].replace(/,/g, '')), max: m[3] ? Number(m[3].replace(/,/g, '')) : null };
            if (first === null || at < first) first = at;
            end = Math.max(end, at + b.length);
        }
    }
    // v4.8: where the status block sits (top / middle / bottom of the reply) and the order of its items
    const before = first === null ? '' : t.slice(0, first).trim();
    const after = first === null ? '' : t.slice(end).trim();
    const pos = first === null || (!before && !after) ? '' : !before ? 'top' : !after ? 'bottom' : 'middle';
    return { hasBlock: blocks.length > 0, stats, pos, order: Object.keys(stats) };
}

/** The card's own status-window example: first message and example dialogue. */
function statusTemplate(char) {
    return [...new Set([char?.first_mes, char?.mes_example, char?.data?.first_mes, char?.data?.mes_example].filter(Boolean))].join('\n');
}

function trackStatus(msgs, template = '') {
    const bots = msgs.filter(m => !m.is_user);
    const rows = bots.map((m, i) => ({ i: i + 1, ...extractStatus(m.mes) }));
    const withBlock = rows.filter(r => Object.keys(r.stats).length >= 2);
    const keyCount = {};
    for (const r of withBlock) for (const k of Object.keys(r.stats)) keyCount[k] = (keyCount[k] || 0) + 1;
    const keys = Object.entries(keyCount).filter(([, n]) => n >= Math.max(2, withBlock.length * 0.4)).sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 8);
    const findings = [];
    const add = (severity, title, detail, examples = []) => findings.push({ severity, category: '상태창', title, detail, examples });
    if (!withBlock.length) {
        add('medium', '봇 답장에서 상태창·수치를 찾지 못했어요', '상태창을 매 답장 출력하는 봇이라면 형식이 지켜지지 않고 있어요. 카드에 상태창 템플릿을 한 번만 정확히 두고, 예시 대사에도 같은 형식을 넣으세요.');
        return { rows, keys, findings, withBlock: 0, total: bots.length };
    }
    const missing = rows.filter(r => Object.keys(r.stats).length < 2);
    if (missing.length && withBlock.length >= bots.length * 0.5) add('high', `상태창이 빠진 답장이 ${missing.length}개 있어요`, '상태창이 있다가 없다가 하면 수치를 추적할 수 없어요. 카드의 상태창 지시를 "every reply ends with" 처럼 분명하게 쓰고, 예시 대사에도 넣으세요.', missing.slice(0, 8).map(r => `${r.i}번째 답장`));
    const dropped = keys.filter(k => withBlock.some(r => !(k in r.stats)));
    if (dropped.length) add('medium', `가끔 사라지는 항목이 ${dropped.length}개 있어요`, '상태창 항목이 답장마다 달라지면 모델이 값을 잊어버려요. 항목 이름과 순서를 고정하세요.', dropped.map(k => `${k}: ${withBlock.filter(r => k in r.stats).length}/${withBlock.length}번 나옴`));
    const over = [];
    const jumps = [];
    for (const k of keys) {
        let prev = null;
        for (const r of withBlock) {
            const s = r.stats[k];
            if (!s) continue;
            if (s.max !== null && s.v > s.max) over.push(`${r.i}번째 답장 ${k}: ${s.v}/${s.max}`);
            if (prev && prev.v !== 0) {
                const base = s.max || Math.max(Math.abs(prev.v), 1);
                if (Math.abs(s.v - prev.v) / base >= 0.5 && Math.abs(s.v - prev.v) >= 5) jumps.push(`${k}: ${prev.v} → ${s.v} (${r.i}번째 답장)`);
            }
            prev = s;
        }
    }
    if (over.length) add('high', `최대치를 넘은 수치가 ${over.length}번 나왔어요`, '현재값이 최대값보다 크면 계산이 틀린 거예요. 카드에 상한(cap) 규칙을 적어두세요.', over.slice(0, 6));
    if (jumps.length) add('low', `크게 튄 수치가 ${jumps.length}번 있어요`, '전투·보상처럼 이유가 있으면 괜찮아요. 아무 일 없이 바뀌었다면 수치가 리셋되거나 지어낸 거예요.', jumps.slice(0, 6));
    // v4.8 format checks: item order, where the block sits, and the card's own status template
    const orderOf = (r) => r.order.filter(k => keys.includes(k)).join(' › ');
    const orders = new Map();
    for (const r of withBlock) { const o = orderOf(r); if (o.includes('›')) orders.set(o, (orders.get(o) || 0) + 1); }
    if (orders.size > 1) {
        const main = [...orders.entries()].sort((a, b) => b[1] - a[1])[0][0];
        const off = withBlock.filter(r => orderOf(r).includes('›') && orderOf(r) !== main);
        add('low', `항목 순서가 바뀐 답장이 ${off.length}개 있어요`, `대부분은 ‘${main}’ 순서예요. 순서가 흔들리면 모델이 항목을 빠뜨리기 쉬워요. 카드의 상태창 템플릿 순서를 고정하세요.`, off.slice(0, 6).map(r => `${r.i}번째 답장: ${orderOf(r)}`));
    }
    const places = { top: '맨 위', middle: '중간', bottom: '맨 아래' };
    const posCount = {};
    for (const r of withBlock) if (r.pos) posCount[r.pos] = (posCount[r.pos] || 0) + 1;
    if (Object.keys(posCount).length > 1) {
        const mainPos = Object.entries(posCount).sort((a, b) => b[1] - a[1])[0][0];
        const off = withBlock.filter(r => r.pos && r.pos !== mainPos);
        add('low', `상태창 위치가 바뀐 답장이 ${off.length}개 있어요`, `대부분은 답장 ${places[mainPos]}에 있어요. 위치가 들쭉날쭉하면 읽기 어렵고 형식도 깨지기 쉬워요. 카드에 “every reply ends with” 처럼 위치를 적어 두세요.`, off.slice(0, 6).map(r => `${r.i}번째 답장: ${places[r.pos]}`));
    }
    const tmplKeys = Object.keys(extractStatus(template).stats);
    if (tmplKeys.length >= 2) {
        const seen = new Set(withBlock.flatMap(r => Object.keys(r.stats)));
        const never = tmplKeys.filter(k => !seen.has(k));
        const extra = keys.filter(k => !tmplKeys.includes(k));
        if (never.length) add('medium', `카드 상태창의 항목 ${never.length}개가 답장에 한 번도 안 나왔어요`, '첫 메시지·예시 대사의 상태창에 있는 항목이에요. 봇이 이 항목을 잊고 있어요. 항목 이름을 카드와 똑같이 쓰라고 적어 두세요.', never.slice(0, 8));
        if (extra.length) add('low', `카드 상태창에 없는 항목 ${extra.length}개가 생겼어요`, '이름이 조금 바뀐 항목일 수 있어요. 카드의 항목 이름과 같은지 확인하세요.', extra.slice(0, 8));
    }
    return { rows, keys, findings, withBlock: withBlock.length, total: bots.length, template: tmplKeys.length >= 2 };
}

function statusTableHtml(tr) {
    if (!tr.keys.length) return '';
    const rows = tr.rows.filter(r => Object.keys(r.stats).length >= 2).slice(-12);
    return `<div class="bt-stat-table-wrap"><table class="bt-stat-table">
        <thead><tr><th>답장</th>${tr.keys.map(k => `<th>${escapeHtml(k)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(r => `<tr><td>${r.i}</td>${tr.keys.map(k => { const s = r.stats[k]; return `<td class="${!s ? 'miss' : s.max !== null && s.v > s.max ? 'bad' : ''}">${s ? `${s.v}${s.max !== null ? `<small>/${s.max}</small>` : ''}` : '—'}</td>`; }).join('')}</tr>`).join('')}</tbody>
    </table></div>`;
}

// --- type-specific AI checks ---

const KIND_CHECKS = {
    multi: ['캐릭터 구분', '말투 차별화', '분량 배분', '관계·상호작용', '유저 대신 행동 안 함'],
    sim: ['세계 규칙 일관성', '상태 추적', '상태창 형식', 'NPC 다양성', '선택의 결과', '진행 속도', '유저 주도권'],
    rpg: ['규칙 명확성', '수치 일관성', '판정·실패', '난이도', '인벤토리·퀘스트 추적', '상태창 형식', '전투 재미', '유저 주도권'],
};

let kindCache = null; // { char, status, card, chat }

function kindDoctorHtml() {
    return `
      <section class="bt-card" id="bt_doc_kind_card" style="display:none">
        ${cardHead('Bot type check', '<span id="bt_doc_kind_title">봇 종류 검사</span>', '봇 종류에 맞는 기준으로 카드와 채팅을 검사해요. 종류는 준비 탭의 봇 종류에서 바꿀 수 있어요.')}
        <div class="bt-vset-btns">
          <button type="button" class="bt-vset-btn" id="bt_docbtn_status"><span class="bt-doc-ico">${ico('table-list')}</span><span class="bt-vset-text"><b>상태창·수치 추적</b><small>AI 없이 바로. 봇 답장의 상태창에서 수치를 뽑아 빠진 답장, 사라진 항목, 최대치 초과, 이유 없이 튄 값을 찾아요.</small></span>${ico('chevron-right')}</button>
          <button type="button" class="bt-vset-btn" id="bt_docbtn_kcard"><span class="bt-doc-ico">${ico('id-card')}</span><span class="bt-vset-text"><b>카드 검사</b><small>캐릭터 구분, 규칙·수치 정의, 상태창 템플릿, 진행 구조를 봐요.</small></span>${ico('chevron-right')}</button>
          <button type="button" class="bt-vset-btn" id="bt_docbtn_kchat"><span class="bt-doc-ico">${ico('comments')}</span><span class="bt-vset-text"><b>채팅 검사</b><small>지금 채팅에서 캐릭터가 섞이는지, 규칙·수치·상태창을 지키는지, 플레이가 재밌는지 봐요.</small></span>${ico('chevron-right')}</button>
        </div>
      </section>
      <div id="bt_doc_kind" class="bt-result"></div>`;
}

function runStatusTrack() {
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const msgs = ctx().chat.filter(m => m && !m.is_system && typeof m.mes === 'string');
    if (msgs.filter(m => !m.is_user).length < 2) { toastr.warning('봇 답장이 있는 채팅을 열어주세요'); return; }
    if (kindCache?.char !== char.avatar) kindCache = { char: char.avatar };
    kindCache.status = { time: Date.now(), ...trackStatus(msgs, statusTemplate(char)) };
    renderKindResults();
    setStatus(`✅ 상태창 추적 완료 — 답장 ${kindCache.status.total}개 중 ${kindCache.status.withBlock}개에서 수치를 찾았어요`);
    scrollPanelTo($id('doc_kind'));
}

async function runKindCheck(mode) {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const cd = await loadCharData(char);
    const kind = botKind(cd);
    if (kind === 'single') { toastr.info('1인 캐릭터봇은 다른 진단을 쓰면 돼요'); return; }
    const s = getSettings();
    const msgs = ctx().chat.filter(m => m && !m.is_system && typeof m.mes === 'string');
    if (mode === 'chat' && msgs.filter(m => !m.is_user).length < 2) { toastr.warning('봇 답장이 있는 채팅을 열어주세요'); return; }
    const status = (kind === 'sim' || kind === 'rpg') && mode === 'chat' ? trackStatus(msgs.slice(-40), statusTemplate(char)) : null;
    const checks = KIND_CHECKS[kind];
    const roster = rosterOf(cd);
    running = true;
    updateRunState();
    try {
        const system = [
            `You are an expert designer and tester of ${{ multi: 'multi-character roleplay bots', sim: 'simulation roleplay bots', rpg: 'RPG / game-master roleplay bots' }[kind]} for SillyTavern.`,
            mode === 'card'
                ? 'Review the CARD (and its lorebook summary): is everything the model needs to run this kind of bot well clearly defined and playable?'
                : 'Review the CHAT: does the bot actually run this kind of bot well? Quote exact bot lines as evidence and trace each problem to the card when possible.',
            funGuard(cd),
            pasteLangRule(cd),
            NO_SHIP_RULE,
            `Score each of these checks 0-100: ${checks.join(', ')}.`,
            kind === 'multi' && roster.length ? 'Also give per_character: how well each listed character comes through (distinct voice, presence, faithful to their own canon).' : 'per_character may be an empty list.',
            'Everything human-readable in natural Korean. "where" = card field (description|personality|scenario|first_mes|mes_example|system_prompt|post_history|char_note|lorebook). "quote" = exact text from the card (card review) or a bot line (chat review). "paste" = ready-to-paste fix.',
            'Limits: issues ≤ 8, per_character ≤ 10. JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            `{"score": <0-100>, "summary": "<2-3 sentences>", "checks": [{"name": "", "score": 0, "comment": ""}], "per_character": [{"name": "", "score": 0, "comment": ""}],`,
            ` "issues": [{"severity": "high"|"medium"|"low", "check": "<one of the checks>", "character": "<the character this is about, or empty>", "problem": "", "quote": "", "where": "", "fix": "", "paste": "", ${FUN_IMPACT_DOC}}]}`,
        ].join('\n');
        const stats = await analyzeTokens(char);
        const lore = stats.lore.filter(e => e.enabled).slice(0, 30).map(e => `- ${e.constant ? '[constant]' : `[${e.keys.slice(0, 3).join(', ')}]`} ${e.name}: ${truncate(e.content.replace(/\s+/g, ' '), 300)}`).join('\n');
        const { userName, charName } = testerNames();
        const prompt = [
            `[Character card]\n${truncate(collectCard(char), 12000)}`,
            lore ? `[Lorebook summary]\n${lore}` : '',
            mode === 'chat' ? `[Chat — last ${Math.min(msgs.length, 30)} messages]\n${msgs.slice(-30).map(m => `${m.is_user ? userName : charName}: ${truncate(m.mes, 1500)}`).join('\n\n')}` : '',
            status ? `[Status-window auto tracking]\n${status.findings.map(f => `- ${f.title}${f.examples?.length ? `: ${f.examples.slice(0, 3).join('; ')}` : ''}`).join('\n') || '- no problems'}` : '',
            'Now output the JSON.',
        ].filter(Boolean).join('\n\n');
        const r = await requestJsonComplete({ system: withCustom(system, 'doctor'), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: mode === 'card' ? `🧩 ${BOT_KINDS[kind].short} 카드 검사 중…` : `🧩 ${BOT_KINDS[kind].short} 채팅 검사 중…` });
        r.issues = arr(r.issues).filter(x => x && !hasShip(`${x.problem} ${x.fix} ${x.paste}`));
        if (kindCache?.char !== char.avatar) kindCache = { char: char.avatar };
        kindCache[mode] = { time: Date.now(), kind, result: r };
        if (status) kindCache.status = { time: Date.now(), ...status };
        renderKindResults();
        setStatus(`✅ ${BOT_KINDS[kind].short} ${mode === 'card' ? '카드' : '채팅'} 검사 완료 — ${r.score ?? '?'}점`);
        setMinimized(false);
        scrollPanelTo($id(`kind_${mode}_view`));
    } catch (e) {
        console.error(LOG, e);
        if (e.raw) btError('결과 형식이 깨졌어요. 한 번 더 눌러주세요.');
        setStatus(`❌ 검사 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

function kindResultHtml(mode, data) {
    if (!data?.result) return '';
    const r = data.result;
    const checks = arr(r.checks).map(c => meterHtml(escapeHtml(c.name || ''), c.score ?? null, { sub: c.comment })).join('');
    const per = arr(r.per_character).map(c => meterHtml(escapeHtml(c.name || ''), c.score ?? null, { sub: c.comment })).join('');
    const issues = arr(r.issues).map((x, i) => `
        <article class="bt-issue bt-sev-line-${SEV_ORDER[x.severity] !== undefined ? x.severity : 'low'}">
            <div class="bt-issue-head">${sevTag(x.severity)}<span class="bt-issue-cat">${escapeHtml(x.check || '')}</span>${x.character ? `<span class="bt-tag">${escapeHtml(x.character)}</span>` : ''}${x.where ? `<span class="bt-tag bt-tag-ghost">${escapeHtml(FIELD_LABEL[x.where] || x.where)}</span>` : ''}${funBadge(x.fun_impact, x.fun_note)}${contBadge(x.continuity)}</div>
            <div class="bt-fixwhat">${escapeHtml(x.problem || '')}</div>
            ${x.quote ? `<blockquote class="bt-quote">${escapeHtml(x.quote)}</blockquote>` : ''}
            ${x.fix ? `<div class="bt-prose bt-muted">${prose(x.fix)}</div>` : ''}
            ${x.paste ? `<pre class="bt-paste">${escapeHtml(x.paste)}</pre><div class="bt-actions bt-actions-end"><button type="button" class="bt-btn bt-btn-sm bt-k-copy" data-mode="${mode}" data-i="${i}">${ico('copy')}<span>복사</span></button><button type="button" class="bt-btn bt-btn-sm bt-btn-primary bt-k-apply" data-mode="${mode}" data-i="${i}">${ico('file-import')}<span>${mode === 'card' && x.quote ? '이 부분 바꾸기' : '카드에 넣기'}</span></button></div>` : ''}
        </article>`).join('');
    return `
        <section class="bt-card bt-hero">
            ${ringHtml(Math.max(0, Math.min(100, Number(r.score) || 0)))}
            <div class="bt-hero-meta"><span class="bt-eyebrow">${BOT_KINDS[data.kind]?.short || ''} · ${mode === 'card' ? '카드' : '대화'}</span><h3>${mode === 'card' ? '카드 검사' : '채팅 검사'}</h3><div class="bt-hero-sub"><span>${escapeHtml(new Date(data.time).toLocaleString())}</span></div></div>
        </section>
        ${r.summary ? `<section class="bt-card bt-summary">${ico('puzzle-piece')}<div class="bt-prose">${prose(r.summary)}</div></section>` : ''}
        ${checks ? `<section class="bt-card">${cardHead('', '항목별 점수')}<div class="bt-meters">${checks}</div></section>` : ''}
        ${per ? `<section class="bt-card">${cardHead('', '캐릭터별')}<div class="bt-meters">${per}</div></section>` : ''}
        ${issues ? `<section class="bt-card">${cardHead('', '고칠 곳')}<div class="bt-stack">${issues}</div></section>` : ''}`;
}

function renderKindResults() {
    const el = $id('doc_kind');
    if (!el) return;
    const k = kindCache;
    if (!k || k.char !== getCurrentCharacter()?.avatar) { el.innerHTML = ''; return; }
    const st = k.status;
    const stFind = arr(st?.findings).map(f => `
        <article class="bt-issue bt-sev-line-${f.severity}">
            <div class="bt-issue-head">${sevTag(f.severity)}<span class="bt-issue-cat">${escapeHtml(f.category)}</span></div>
            <div class="bt-fixwhat">${escapeHtml(f.title)}</div>
            <div class="bt-prose bt-muted">${prose(f.detail)}</div>
            ${f.examples?.length ? `<ul class="bt-list bt-examples">${f.examples.map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul>` : ''}
        </article>`).join('');
    el.innerHTML = `
        ${st ? `<section class="bt-card">${cardHead('Status', '상태창·수치 추적', `봇 답장 ${st.total}개 중 ${st.withBlock}개에서 수치를 찾았어요.`)}
            ${statusTableHtml(st)}
            ${stFind ? `<div class="bt-stack" style="margin-top:12px">${stFind}</div>` : `<div class="bt-callout">${ico('circle-check')}<div class="bt-prose"><p>상태창 형식과 수치가 잘 이어지고 있어요.</p></div></div>`}
        </section>` : ''}
        <div id="bt_kind_card_view" class="bt-result">${kindResultHtml('card', k.card)}</div>
        <div id="bt_kind_chat_view" class="bt-result">${kindResultHtml('chat', k.chat)}</div>`;
    el.querySelectorAll('.bt-k-copy').forEach(b => b.addEventListener('click', () => copyText(k[b.dataset.mode]?.result?.issues?.[Number(b.dataset.i)]?.paste || '')));
    el.querySelectorAll('.bt-k-apply').forEach(b => b.addEventListener('click', async () => {
        const x = k[b.dataset.mode]?.result?.issues?.[Number(b.dataset.i)];
        if (!x) return;
        const ok = b.dataset.mode === 'card' && x.quote
            ? await applyQuoteReplace(x.where || 'description', x.quote, x.paste, x.problem)
            : await openApplyDialog({ field: x.where || 'description', text: x.paste, reason: x.problem });
        if (ok) { b.classList.add('disabled'); b.querySelector('span').textContent = '적용됨'; }
    }));
}

function bindKindDoctor() {
    $id('docbtn_status').addEventListener('click', () => { if (!running) runStatusTrack(); });
    $id('docbtn_kcard').addEventListener('click', () => runKindCheck('card'));
    $id('docbtn_kchat').addEventListener('click', () => runKindCheck('chat'));
}


// ---------------------------------------------------------------------------
// Duplicates (중복 정리): Description ↔ Personality ↔ lorebook
// ---------------------------------------------------------------------------

const DEDUP_SIDES = {
    personality: { label: 'Personality에서 지우기 (Description에 남김)', target: 'personality', other: 'description' },
    description: { label: 'Description에서 지우기 (Personality에 남김)', target: 'description', other: 'personality' },
    lore: { label: '로어북에서 지우기 (Description·Personality에 남김)', target: 'lore', other: 'card', lore: true },
    desc_lore: { label: 'Description에서 지우기 (로어북에 남김)', target: 'description', other: 'lore', lore: true },
    lore_lore: { label: '로어북 항목끼리 (뒤쪽 항목에서 지우기)', target: 'lore', other: 'lore', lore: true, noAi: true },
};

let dedupState = null; // { char, sideKey, side, rows, ai, targetText?, entries? }

function dedupCardHtml() {
    return `
      <section class="bt-card" id="bt_dedup_card">
        ${cardHead('Duplicates', '중복 정리 · Description · Personality · 로어북', '같은 내용이 여러 곳에 있으면 토큰을 두 번 쓰고, 모델이 그 부분만 과하게 강조해요. 겹치는 내용을 찾아서 한쪽에서만 지워요. 고친 칸·로어북 항목은 백업돼서 적용 기록에서 되돌릴 수 있어요.')}
        ${field('어디끼리 · 어느 쪽에서 지울지', `<select id="bt_dedup_side" class="bt-input">
            <optgroup label="카드 칸끼리">${['personality', 'description'].map(k => `<option value="${k}">${DEDUP_SIDES[k].label}</option>`).join('')}</optgroup>
            <optgroup label="카드 ↔ 로어북">${['lore', 'desc_lore', 'lore_lore'].map(k => `<option value="${k}">${DEDUP_SIDES[k].label}</option>`).join('')}</optgroup>
          </select>`)}
        <p class="bt-note bt-dedup-sidenote" id="bt_dedup_sidenote"></p>
        <div class="bt-actions bt-actions-split">
          <button type="button" id="bt_dedup_find" class="bt-btn">${ico('clone')}<span>같은 문장 찾기</span></button>
          <button type="button" id="bt_dedup_ai" class="bt-btn bt-btn-primary">${ico('wand-magic-sparkles')}<span>AI로 의미 중복까지</span></button>
        </div>
        <p class="bt-note"><b>같은 문장 찾기</b>는 AI 없이 바로 끝나요. 똑같거나 거의 같은 문장, 이미 다른 곳에 있는 특성 단어를 찾아요. <b>AI로 의미 중복까지</b>는 표현이 달라도 같은 뜻이면 찾아서, 지울 쪽에서만 빼고 나머지 문장은 그대로 둬요.</p>
      </section>
      <div id="bt_dedup_result" class="bt-result"></div>`;
}

const DEDUP_SIDE_NOTE = {
    personality: 'Description과 Personality는 둘 다 매 턴 들어가요.',
    description: 'Description과 Personality는 둘 다 매 턴 들어가요.',
    lore: '🔵 상시 항목 · 🟢 키워드 항목. 추천: Description은 매 턴 들어가니까, 로어북에 같은 내용이 또 있으면 그 항목이 켜질 때마다 두 번 들어가요. 로어북 쪽에서 빼는 게 안전해요.',
    desc_lore: '조심: 키워드 항목에만 남기면 그 키워드가 채팅에 나올 때만 들어가요. 그래서 키워드 항목과 겹치는 문장은 기본으로 체크하지 않아요. 상시(🔵) 항목과 겹치는 것만 체크돼요.',
    lore_lore: '🔵 상시 항목 · 🟢 키워드 항목. 로어북 항목끼리 같은 내용이 있으면, 둘이 같이 켜질 때 두 번 들어가요. 뒤쪽(나중에 적힌) 항목에서 지워요. 키워드가 다른 항목이면 한쪽에만 남겨도 되는지 확인하고 지우세요.',
};

function dedupNorm(t, charName = '') {
    let x = String(t || '').toLowerCase().replace(/\{\{char\}\}|\{\{user\}\}/g, '');
    if (charName) for (const part of String(charName).toLowerCase().split(/\s+/).filter(p => p.length >= 2)) x = x.split(part).join('');
    return x.replace(/[\s"'“”‘’`*_~.,!?;:()[\]{}<>|/\\\-—–…·・。、！？「」『』【】#]+/g, '');
}

function bigrams(t) {
    const out = new Map();
    for (let i = 0; i < t.length - 1; i++) { const g = t.slice(i, i + 2); out.set(g, (out.get(g) || 0) + 1); }
    return out;
}

function dice(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const A = bigrams(a); const B = bigrams(b);
    let inter = 0;
    for (const [g, n] of A) inter += Math.min(n, B.get(g) || 0);
    const total = Math.max(1, a.length - 1 + b.length - 1);
    return (2 * inter) / total;
}

/** Splits a field into sentences, and comma lists into items, keeping their positions. */
function dedupUnits(text) {
    const units = [];
    let pos = 0;
    for (const line of String(text).split('\n')) {
        const lineStart = pos;
        pos += line.length + 1;
        if (!line.trim()) continue;
        const labelM = line.match(/^(\s*(?:[-*•]\s*)?[^:：\n]{1,24}[:：]\s*)(.*)$/);
        const body = labelM ? labelM[2] : line;
        const bodyStart = lineStart + (labelM ? labelM[1].length : 0);
        const commas = (body.match(/[,，、]/g) || []).length;
        const items = body.split(/[,，、]/);
        const isList = commas >= 2 && items.every(it => it.trim().length <= 40) && !/[.!?。！？]\s*\S/.test(body);
        if (isList) {
            let off = 0;
            for (const it of items) {
                const lead = it.length - it.trimStart().length;
                const val = it.trim();
                if (val) units.push({ text: val, start: bodyStart + off + lead, end: bodyStart + off + lead + val.length, kind: 'item' });
                off += it.length + 1;
            }
            continue;
        }
        const re = /[^.!?。！？\n]+[.!?。！？]*["”」』)]*\s*/g;
        let m;
        while ((m = re.exec(body))) {
            const raw = m[0];
            const val = raw.trim();
            if (val.length < 2) continue;
            const lead = raw.length - raw.trimStart().length;
            units.push({ text: val, start: bodyStart + m.index + lead, end: bodyStart + m.index + lead + val.length, kind: 'sentence' });
        }
    }
    return units;
}

function findDuplicates(targetText, otherText, charName) {
    const other = dedupUnits(otherText).map(u => ({ ...u, n: dedupNorm(u.text, charName) })).filter(u => u.n);
    const otherAll = dedupNorm(otherText, charName);
    const rows = [];
    for (const u of dedupUnits(targetText)) {
        const n = dedupNorm(u.text, charName);
        if (n.length < 2) continue;
        let best = null; let score = 0;
        for (const o of other) {
            const d = n === o.n ? 1 : (n.length >= 8 && o.n.length >= 8 ? dice(n, o.n) : 0);
            if (d > score) { score = d; best = o; }
        }
        if (score >= 0.999) rows.push({ ...u, match: best.text, how: 'same' });
        else if (score >= 0.72) rows.push({ ...u, match: best.text, how: 'similar', score });
        else if (u.kind === 'item' && n.length >= 2 && n.length <= 20 && otherAll.includes(n)) rows.push({ ...u, match: '', how: 'contained' });
    }
    return rows;
}

/** Removes the given spans and tidies leftover commas, bullets and blank lines. */
function removeSpans(text, spans) {
    let t = String(text);
    for (const sp of [...spans].sort((a, b) => b.start - a.start)) {
        let s = sp.start; let e = sp.end;
        if (sp.kind === 'item') {
            const after = t.slice(e).match(/^\s*[,，、]\s*/);
            if (after) e += after[0].length;
            else { const before = t.slice(0, s).match(/[,，、]\s*$/); if (before) s -= before[0].length; }
        }
        // a line that becomes empty is removed together with its line break
        const ls = t.lastIndexOf('\n', s - 1) + 1;
        const leRaw = t.indexOf('\n', e);
        const le = leRaw === -1 ? t.length : leRaw;
        if (!t.slice(ls, s).replace(/^[ \t]*(?:[-*•][ \t]*)?/, '').trim() && !t.slice(e, le).trim()) { s = ls; e = leRaw === -1 ? t.length : le + 1; }
        t = t.slice(0, s) + t.slice(e);
    }
    return t
        .replace(/[ \t]+([,，、.。])/g, '$1')
        .replace(/([,，、])\s*(?=[,，、])/g, '')
        .replace(/([:：])\s*[,，、]\s*/g, '$1 ')
        .replace(/[,，、]\s*$/gm, '')
        .replace(/^[ \t]*[-*•][ \t]*$/gm, '')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/[ \t]+$/gm, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function dedupSideKey() {
    const k = $id('dedup_side')?.value;
    return DEDUP_SIDES[k] ? k : 'personality';
}

function dedupSide() {
    return DEDUP_SIDES[dedupSideKey()];
}

function dedupTexts() {
    const char = getCurrentCharacter();
    const side = dedupSide();
    return { char, side, targetText: rawCardValue(char, side.target), otherText: rawCardValue(char, side.other) };
}

/** Lorebook entries that can take part in the duplicate check (enabled, with text). */
async function dedupLoreEntries(char) {
    const data = await collectLoreForCheck(char);
    return data.entries
        .filter(e => !e.disable && String(e.content || '').trim())
        .map(e => ({
            book: e.book, uid: e.uid, name: e.name, content: e.content, constant: !!e.constant, keys: e.key || [],
            editable: e.bookKind !== 'embedded' && !isReadonlyBook(e.book),
        }));
}

const loreLabel = (e) => `${e.constant ? '🔵 ' : '🟢 '}${e.name}`;

/** Same-sentence matches for the three lorebook directions. Rows carry the entry they belong to. */
function findLoreDuplicates(sideKey, char, entries) {
    const desc = rawCardValue(char, 'description');
    const pers = rawCardValue(char, 'personality');
    const rows = [];
    if (sideKey === 'lore') {
        const card = [desc, pers].filter(x => x.trim()).join('\n');
        for (const e of entries) {
            for (const r of findDuplicates(e.content, card, char.name)) {
                if (r.how === 'contained') continue; // single words inside a whole card are too loose here
                rows.push({ ...r, entry: e, where: 'Description·Personality', checked: r.how !== 'similar' || r.score >= 0.85 });
            }
        }
    } else if (sideKey === 'desc_lore') {
        const best = new Map(); // one row per description sentence: prefer a constant entry, then the closest match
        for (const e of entries) {
            for (const r of findDuplicates(desc, e.content, char.name)) {
                if (r.how === 'contained') continue;
                const k = `${r.start}:${r.end}`;
                const score = r.how === 'same' ? 1 : r.score;
                const cur = best.get(k);
                if (!cur || (e.constant && !cur.entry.constant) || (e.constant === cur.entry.constant && score > cur.s)) best.set(k, { ...r, s: score, entry: e });
            }
        }
        for (const r of [...best.values()].sort((a, b) => a.start - b.start)) {
            rows.push({ ...r, matchEntry: r.entry, entry: null, where: `로어북: ${r.entry.name}`, keywordOnly: !r.entry.constant, checked: r.entry.constant && (r.how !== 'similar' || r.score >= 0.85) });
        }
    } else if (sideKey === 'lore_lore') {
        for (let j = 1; j < entries.length; j++) {
            const taken = new Set();
            for (let i = 0; i < j; i++) {
                for (const r of findDuplicates(entries[j].content, entries[i].content, char.name)) {
                    if (r.how === 'contained') continue;
                    const k = `${r.start}:${r.end}`;
                    if (taken.has(k)) continue;
                    taken.add(k);
                    rows.push({ ...r, entry: entries[j], where: `로어북: ${entries[i].name}`, matchEntry: entries[i], checked: r.how !== 'similar' || r.score >= 0.85 });
                }
            }
        }
    }
    return rows;
}

async function runDedupFind() {
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const sideKey = dedupSideKey();
    const side = DEDUP_SIDES[sideKey];
    if (side.lore) {
        let entries;
        try { entries = await dedupLoreEntries(char); } catch (e) { btError(`로어북을 불러오지 못했어요: ${e.message}`); return; }
        if (!entries.length) { toastr.info('켜져 있는 로어북 항목이 없어요. 캐릭터에 로어북이 연결돼 있는지 확인해 주세요.'); return; }
        if (sideKey === 'lore_lore' && entries.length < 2) { toastr.info('로어북 항목이 하나뿐이라 서로 겹칠 게 없어요'); return; }
        if (side.target === 'description' && !rawCardValue(char, 'description').trim()) { toastr.info('Description 칸이 비어 있어요'); return; }
        const rows = findLoreDuplicates(sideKey, char, entries);
        dedupState = { char: char.avatar, sideKey, side, rows, entries, targetText: side.target === 'description' ? rawCardValue(char, 'description') : '', ai: null, time: Date.now() };
    } else {
        const { targetText, otherText } = dedupTexts();
        if (!targetText.trim() || !otherText.trim()) { toastr.info(`${!targetText.trim() ? FIELD_LABEL[side.target] : FIELD_LABEL[side.other]} 칸이 비어 있어서 겹칠 내용이 없어요`); return; }
        const rows = findDuplicates(targetText, otherText, char.name).map(r => ({ ...r, checked: r.how !== 'similar' || r.score >= 0.85 }));
        dedupState = { char: char.avatar, sideKey, side, targetText, otherText, rows, ai: null, time: Date.now() };
    }
    const n = dedupState.rows.length;
    renderDedup();
    setStatus(n ? `✅ 겹치는 내용 ${n}개를 찾았어요` : '✅ 같은 문장은 없어요 — 뜻이 겹치는 건 AI로 찾아보세요');
    scrollPanelTo($id('dedup_result'));
}

function loreRefBlock(entries, { maxEach = 900 } = {}) {
    return entries.map(e => `<entry uid="${e.uid}" book="${e.book}" type="${e.constant ? 'constant (sent every turn)' : `keyword-triggered (sent only when these appear in chat: ${e.keys.slice(0, 6).join(', ') || 'none'})`}" name="${e.name.replace(/"/g, "'")}">\n${truncate(e.content, maxEach)}\n</entry>`).join('\n');
}

async function runDedupAi() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const sideKey = dedupSideKey();
    const side = DEDUP_SIDES[sideKey];
    if (side.noAi) { toastr.info('로어북 항목끼리는 “같은 문장 찾기”로 정리해 주세요'); return runDedupFind(); }
    const cd = await loadCharData(char);
    let entries = [];
    if (side.lore) {
        try { entries = await dedupLoreEntries(char); } catch (e) { btError(`로어북을 불러오지 못했어요: ${e.message}`); return; }
        if (!entries.length) { toastr.info('켜져 있는 로어북 항목이 없어요'); return; }
    }
    const desc = rawCardValue(char, 'description');
    const pers = rawCardValue(char, 'personality');
    let T; let O; let targetText = ''; let otherText = '';
    if (sideKey === 'lore') {
        T = '로어북'; O = 'Description·Personality';
        if (!desc.trim() && !pers.trim()) { toastr.info('Description·Personality 칸이 비어 있어요'); return; }
    } else if (sideKey === 'desc_lore') {
        T = 'Description'; O = '로어북'; targetText = desc;
        if (!desc.trim()) { toastr.info('Description 칸이 비어 있어요'); return; }
    } else {
        ({ targetText, otherText } = dedupTexts());
        T = FIELD_LABEL[side.target]; O = FIELD_LABEL[side.other];
        if (!targetText.trim() || !otherText.trim()) { toastr.info(`${!targetText.trim() ? T : O} 칸이 비어 있어서 겹칠 내용이 없어요`); return; }
    }
    running = true;
    updateRunState();
    try {
        if (sideKey === 'lore') {
            const editable = entries.filter(e => e.editable).slice(0, 40);
            if (!editable.length) throw new Error('고칠 수 있는 로어북 항목이 없어요 (카드 내장 로어북은 가져온 뒤에 고칠 수 있어요)');
            const system = [
                'You remove duplicated content from SillyTavern lorebook (World Info) entries. The character card\'s Description and Personality are sent to the model EVERY turn, so anything a lorebook entry repeats from them is paid twice whenever the entry fires.',
                'For each entry, delete every fact, trait, behaviour, rule or description that the Description/Personality already states with the same meaning, even if worded differently. The card stays as is.',
                'Keep everything else in the entry exactly as written: same language, wording, order, formatting and macros. Do not rewrite, translate, summarize or add anything.',
                'If an entry repeats a trait but adds something the card does not have (a concrete behaviour, a scene cue, a sample line, a trigger, a nuance, a detail about the entry\'s own topic), that addition is NOT a duplicate: keep it.',
                'Keep the entry\'s subject named at the start so it still makes sense on its own when it fires. Never empty an entry completely unless it is 100% duplicated.',
                botTypeGuide(cd),
                caehGuide(cd),
                'Output format (no markdown fences). Output ONLY entries you changed, each with its full new content:',
                '<entry uid="..." book="...">',
                'full new content of that entry',
                '</entry>',
                '<removed>',
                '- one line per removed item: [entry name] the removed text in quotes — where it already is in the card (explanation in Korean)',
                '</removed>',
                'If nothing is duplicated, output just <removed></removed>.',
            ].filter(Boolean).join('\n');
            const prompt = `[Description — keep as is, reference only]\n${desc}\n\n[Personality — keep as is, reference only]\n${pers}\n\n[Lorebook entries — TARGETS to clean]\n${loreRefBlock(editable, { maxEach: 4000 })}`;
            const inTok = await countTokens(editable.map(e => e.content).join('\n'));
            const raw = await withTimer('🧹 로어북에서 카드와 겹치는 내용 찾는 중…', requestTagged({ system: withCustom(system, 'diet'), prompt, maxTokens: Math.round(inTok * 2) + 2500, lastTag: 'removed', label: '🧹 로어북 중복 정리' }));
            const changed = [];
            const re = /<entry\s+uid="([^"]*)"(?:\s+book="([^"]*)")?[^>]*>([\s\S]*?)<\/entry>/gi;
            let m;
            while ((m = re.exec(raw))) {
                const e = editable.find(x => String(x.uid) === m[1] && (!m[2] || x.book === m[2])) || editable.find(x => String(x.uid) === m[1]);
                const next = m[3].replace(/^\n+|\n+$/g, '');
                if (!e || next.trim() === e.content.trim()) continue;
                changed.push({ entry: e, cleaned: next, before: await countTokens(e.content), after: await countTokens(next) });
            }
            const removed = tagLines(raw, 'removed');
            if (!changed.length && !/<removed>/i.test(raw)) throw new Error('결과가 비어 있어요');
            dedupState = { char: char.avatar, sideKey, side, rows: [], entries, ai: { entries: changed, removed, before: changed.reduce((a, x) => a + x.before, 0), after: changed.reduce((a, x) => a + x.after, 0) }, time: Date.now() };
            renderDedup();
            setStatus(changed.length ? `✅ 로어북 중복 정리 완료 — 항목 ${changed.length}개 · ${dedupState.ai.before.toLocaleString()} → ${dedupState.ai.after.toLocaleString()} 토큰` : '✅ 로어북에 카드와 겹치는 내용이 없어요');
            scrollPanelTo($id('dedup_ai_view'));
            return;
        }
        let rules = [];
        if (sideKey === 'desc_lore') {
            otherText = loreRefBlock(entries);
            rules = [
                'The reference is a set of lorebook entries. CONSTANT entries are sent every turn; KEYWORD-TRIGGERED entries are only sent when their keywords appear in chat.',
                'Delete from the Description ONLY what a CONSTANT entry already states. Information that exists only in keyword-triggered entries must STAY in the Description (removing it would make the bot forget it most of the time) — unless it is clearly situational detail that only matters when that topic comes up; list such cases in <removed> with the note "키워드 항목에만 남음".',
            ];
        }
        const system = [
            `You remove duplicated content between two parts of a SillyTavern character. ${T} is sent to the model every turn, so anything stated in both wastes tokens.`,
            ...rules,
            `Find every fact, trait, behaviour, rule or description that appears in BOTH with the same meaning, even if worded differently. Delete it from ${T} (the TARGET) only — it stays in ${O}.`,
            `Keep everything else in ${T} exactly as written: same language, same wording, same order and formatting, same macros. Do not rewrite, translate, summarize or add anything.`,
            `If a ${T} sentence mixes duplicated and unique information, keep the unique part with the smallest possible edit.`,
            `If ${T} repeats a trait but adds something ${O} does not have (a concrete behaviour, a directorial cue, a sample line, a trigger, a nuance), that addition is NOT a duplicate: keep it.`,
            'Leave headings and labels in place unless everything under them was removed.',
            botTypeGuide(cd),
            caehGuide(cd),
            'Output format (no markdown fences):',
            '<cleaned>',
            `the full new ${T} text`,
            '</cleaned>',
            '<removed>',
            `- one line per removed item: the removed text in quotes, then where it already is in ${O} (explanation in Korean)`,
            '</removed>',
        ].filter(Boolean).join('\n');
        const prompt = `[${O} — keep as is, reference only]\n${otherText}\n\n[${T} — TARGET to clean]\n${targetText}`;
        const inTok = await countTokens(targetText);
        const raw = await withTimer('🧹 겹치는 내용 찾는 중…', requestTagged({ system: withCustom(system, 'diet'), prompt, maxTokens: Math.round(inTok * 2) + 2500, lastTag: 'cleaned', label: '🧹 중복 정리' }));
        const cleaned = pickTag(raw, 'cleaned');
        if (!cleaned) throw new Error('결과가 비어 있어요');
        dedupState = {
            char: char.avatar, sideKey, side, targetText, otherText, entries,
            rows: dedupState?.char === char.avatar && dedupState.sideKey === sideKey ? dedupState.rows : [],
            ai: { cleaned, removed: tagLines(raw, 'removed'), before: inTok, after: await countTokens(cleaned) }, time: Date.now(),
        };
        renderDedup();
        setStatus(`✅ 중복 정리 완료 — ${T} ${inTok.toLocaleString()} → ${dedupState.ai.after.toLocaleString()} 토큰`);
        scrollPanelTo($id('dedup_ai_view'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 중복 정리 실패: ${e.message}`);
        btError(`중복 정리 실패: ${e.message}`);
        if (e.message !== '중단됨') offerRetry('중복 정리 다시', runDedupAi);
    } finally {
        running = false;
        updateRunState();
    }
}

const DEDUP_HOW = { same: '같음', similar: '거의 같음', contained: '이미 있음' };

/**
 * Writes new content into several lorebook entries after one confirmation.
 * Every entry is logged on its own, so 적용 기록 can undo them one by one.
 */
async function applyLoreContents(edits, { tag = '중복 정리', note = '' } = {}) {
    const char = getCurrentCharacter();
    const c = ctx();
    if (!char || !edits.length) return false;
    if (c.callGenericPopup) {
        const wrap = document.createElement('div');
        wrap.className = 'bt-apply-dialog';
        wrap.innerHTML = `<h3>로어북 항목 ${edits.length}개 바꾸기</h3>
            <p class="bt-apply-note">아래 항목의 내용을 고쳐요. 원래 내용은 백업돼서 <b>도구 → 적용 기록</b>에서 항목마다 되돌릴 수 있어요.</p>
            ${note ? `<p class="bt-apply-reason">${escapeHtml(note)}</p>` : ''}
            <ul class="bt-apply-list">${edits.map(x => `<li>${escapeHtml(loreLabel(x.entry))}${x.entry.book ? ` <small>· ${escapeHtml(x.entry.book)}</small>` : ''}${x.next.trim() ? '' : ' <b>(내용이 전부 지워져요)</b>'}</li>`).join('')}</ul>`;
        const res = await c.callGenericPopup(wrap, c.POPUP_TYPE.CONFIRM, '', { okButton: '적용', cancelButton: '취소', allowVerticalScrolling: true });
        if (res !== c.POPUP_RESULT.AFFIRMATIVE && res !== true && res !== 1) return false;
    }
    const byBook = new Map();
    for (const x of edits) byBook.set(x.entry.book, [...(byBook.get(x.entry.book) || []), x]);
    let done = 0; const skipped = [];
    try {
        for (const [book, list] of byBook) {
            const data = await loadWorld(book);
            const logs = [];
            for (const x of list) {
                const e = data?.entries?.[x.entry.uid];
                if (!e) { skipped.push(x.entry.name); continue; }
                const before = String(e.content || '');
                if (before !== x.entry.content) { skipped.push(x.entry.name); continue; } // changed since the check
                e.content = x.next;
                logs.push({ kind: 'lore-edit', label: `로어북: ${x.entry.name} (${tag})`, world: book, uid: x.entry.uid, before, after: x.next });
            }
            if (!logs.length) continue;
            await saveWorld(book, data);
            try { c.reloadWorldInfoEditor?.(book, true); } catch { /* optional */ }
            for (const l of logs) { await logApply(char, l); done++; }
        }
    } catch (e) {
        btError(`적용 실패: ${e.message}`);
        return done > 0;
    }
    if (skipped.length) toastr.warning(`그사이 내용이 바뀐 항목은 건너뛰었어요: ${skipped.slice(0, 4).join(', ')}${skipped.length > 4 ? ' 외' : ''}. 다시 찾아 주세요.`, '', { timeOut: 8000 });
    if (done) toastr.success(`로어북 항목 ${done}개를 고쳤어요 (원본 백업됨)`);
    return done > 0;
}

function renderDedup() {
    const el = $id('dedup_result');
    const note = $id('dedup_sidenote');
    if (note) note.textContent = DEDUP_SIDE_NOTE[dedupSideKey()] || '';
    const aiBtn = $id('dedup_ai');
    if (aiBtn) aiBtn.style.display = dedupSide().noAi ? 'none' : '';
    if (!el) return;
    const d = dedupState;
    if (!d || d.char !== getCurrentCharacter()?.avatar) { el.innerHTML = ''; return; }
    const loreTarget = d.side.target === 'lore';
    const T = loreTarget ? '로어북' : FIELD_LABEL[d.side.target];
    const O = d.side.other === 'card' ? 'Description·Personality' : d.side.other === 'lore' ? '로어북' : FIELD_LABEL[d.side.other];
    const rows = d.rows.map((r, i) => {
        const locked = loreTarget && !r.entry?.editable;
        return `
        <label class="bt-fixcheck bt-dedup-row${locked ? ' bt-dedup-locked' : ''}">
            <input type="checkbox" class="bt-dedup-check" value="${i}" ${r.checked && !locked ? 'checked' : ''} ${locked ? 'disabled' : ''}>
            <span class="bt-checkmark" aria-hidden="true">${ico('check')}</span>
            <span class="bt-dedup-body">
                ${loreTarget ? `<span class="bt-dedup-entry">${ico('book')} ${escapeHtml(loreLabel(r.entry))}${locked ? ' · 카드 내장이라 여기서 못 고쳐요' : ''}</span>` : ''}
                <span class="bt-dedup-head"><span class="bt-tag bt-dedup-${r.how}">${DEDUP_HOW[r.how]}</span><b>${escapeHtml(r.text)}</b></span>
                ${r.match ? `<small>${escapeHtml(r.matchEntry ? loreLabel(r.matchEntry) : (r.where || O))}: ${escapeHtml(truncate(r.match, 160))}</small>` : `<small>${escapeHtml(O)} 문장 안에 이미 있는 단어예요</small>`}
                ${r.keywordOnly ? '<small class="bt-dedup-warn">키워드 항목에만 있어요 — 여기서 지우면 키워드가 나올 때만 들어가요</small>' : ''}
            </span>
        </label>`;
    }).join('');
    const ai = d.ai;
    const aiLore = ai && Array.isArray(ai.entries);
    const aiHtml = !ai ? '' : aiLore ? `<section class="bt-card">
            <div class="bt-diet-head"><h4>${ico('wand-magic-sparkles')} AI 중복 정리 · 로어북</h4><span class="bt-diet-tok">${ai.before.toLocaleString()} → <b>${ai.after.toLocaleString()}</b> <span class="bt-delta ${ai.after < ai.before ? 'up' : ''}">−${Math.max(0, ai.before - ai.after)}</span></span></div>
            ${ai.removed.length ? `<div class="bt-diet-removed"><span>지운 내용 (카드에 이미 있음)</span>${renderList(ai.removed)}</div>` : ''}
            ${ai.entries.length ? ai.entries.map((x, i) => `
                <label class="bt-fixcheck bt-dedup-row">
                    <input type="checkbox" class="bt-dedup-ai-check" value="${i}" checked>
                    <span class="bt-checkmark" aria-hidden="true">${ico('check')}</span>
                    <span class="bt-dedup-body">
                        <span class="bt-dedup-entry">${ico('book')} ${escapeHtml(loreLabel(x.entry))} <span class="bt-muted">· ${x.before.toLocaleString()} → ${x.after.toLocaleString()} 토큰</span></span>
                        <details class="bt-disclosure bt-disclosure-sm"><summary><span>원래 내용 보기</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(x.entry.content)}</pre></details>
                        <pre class="bt-paste bt-diet-out">${escapeHtml(x.cleaned) || '<i>(전부 지워짐)</i>'}</pre>
                    </span>
                </label>`).join('') : '<p class="bt-note">카드와 겹치는 내용이 없었어요.</p>'}
            ${ai.entries.length ? `<div class="bt-actions bt-actions-end"><button type="button" id="bt_dedup_ai_apply" class="bt-btn bt-btn-sm bt-btn-primary">${ico('file-import')}<span>체크한 항목 적용</span></button></div>` : ''}
        </section>` : `<section class="bt-card">
            <div class="bt-diet-head"><h4>${ico('wand-magic-sparkles')} AI 중복 정리 · ${escapeHtml(T)}</h4><span class="bt-diet-tok">${ai.before.toLocaleString()} → <b>${ai.after.toLocaleString()}</b> <span class="bt-delta ${ai.after < ai.before ? 'up' : ''}">−${Math.max(0, ai.before - ai.after)}</span></span></div>
            ${ai.removed.length ? `<div class="bt-diet-removed"><span>지운 내용 (${escapeHtml(O)}에 이미 있음)</span>${renderList(ai.removed)}</div>` : '<p class="bt-note">겹치는 내용이 없었어요.</p>'}
            <details class="bt-disclosure bt-disclosure-sm"><summary><span>원래 ${escapeHtml(T)} 보기</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(d.targetText)}</pre></details>
            <pre class="bt-paste bt-diet-out">${escapeHtml(ai.cleaned)}</pre>
            <div class="bt-actions bt-actions-end">
                <button type="button" id="bt_dedup_ai_copy" class="bt-btn bt-btn-sm">${ico('copy')}<span>복사</span></button>
                <button type="button" id="bt_dedup_ai_apply" class="bt-btn bt-btn-sm bt-btn-primary">${ico('file-import')}<span>적용</span></button>
            </div>
        </section>`;
    el.innerHTML = `
        ${d.rows.length || !ai ? `<section class="bt-card">
            ${cardHead('Same text', `${escapeHtml(T)}에서 지울 문장`, d.rows.length ? `체크한 것만 ${escapeHtml(T)}에서 지워요. ${escapeHtml(O)}에는 그대로 남아요.` : '똑같거나 거의 같은 문장은 없어요. 표현만 다르게 겹치는 내용은 AI로 찾아보세요.')}
            ${rows ? `<div class="bt-stack bt-dedup-list">${rows}</div>
            <div class="bt-actions bt-actions-end"><button type="button" id="bt_dedup_apply" class="bt-btn bt-btn-primary">${ico('broom')}<span>체크한 것 지우기</span></button></div>` : ''}
        </section>` : ''}
        <div id="bt_dedup_ai_view">${aiHtml}</div>`;
    $id('dedup_apply')?.addEventListener('click', async () => {
        const picked = [...el.querySelectorAll('.bt-dedup-check:checked')].map(c => d.rows[Number(c.value)]).filter(Boolean);
        if (!picked.length) { toastr.warning('지울 문장을 골라주세요'); return; }
        if (loreTarget) {
            const groups = new Map();
            for (const r of picked) { const k = `${r.entry.book}::${r.entry.uid}`; groups.set(k, [...(groups.get(k) || []), r]); }
            const edits = [...groups.values()].map(list => ({ entry: list[0].entry, next: removeSpans(list[0].entry.content, list) }));
            const ok = await applyLoreContents(edits, { note: `${picked.length}개를 지웠어요. ${O}에는 그대로 남아요.` });
            if (ok) { refreshDietList(); runDedupFind(); }
            return;
        }
        const cur = rawCardValue(getCurrentCharacter(), d.side.target);
        if (cur !== d.targetText) { toastr.warning(`${T} 칸이 그사이 바뀌었어요. 다시 찾아주세요.`); return; }
        const next = removeSpans(cur, picked);
        const ok = await applyReplace({ kind: 'field', field: d.side.target, label: T }, next, { tag: '중복 정리', note: `${picked.length}개를 지웠어요. ${O}에는 그대로 남아요.` });
        if (ok) { runDoctorLocal(true); refreshDietList(); runDedupFind(); }
    });
    $id('dedup_ai_copy')?.addEventListener('click', () => copyText(ai?.cleaned || ''));
    $id('dedup_ai_apply')?.addEventListener('click', async () => {
        if (aiLore) {
            const picked = [...el.querySelectorAll('.bt-dedup-ai-check:checked')].map(c => ai.entries[Number(c.value)]).filter(Boolean);
            if (!picked.length) { toastr.warning('적용할 항목을 골라주세요'); return; }
            const ok = await applyLoreContents(picked.map(x => ({ entry: x.entry, next: x.cleaned })), { note: '카드(Description·Personality)와 겹치는 내용을 뺐어요.' });
            if (ok) { refreshDietList(); dedupState = null; renderDedup(); }
            return;
        }
        const ok = await applyReplace({ kind: 'field', field: d.side.target, label: T }, ai.cleaned, { tag: '중복 정리', note: `${O}와 겹치는 내용을 뺐어요.` });
        if (ok) { runDoctorLocal(true); refreshDietList(); dedupState = null; renderDedup(); }
    });
}

function bindDedup() {
    $id('dedup_find').addEventListener('click', () => { if (!running) runDedupFind(); });
    $id('dedup_ai').addEventListener('click', runDedupAi);
    $id('dedup_side').addEventListener('change', () => { dedupState = null; renderDedup(); });
    renderDedup();
}


// ---------------------------------------------------------------------------
// Keep old chats on the old characterization (기존 채팅 이어가기)
//
// The card is shared by every chat, so editing it changes old chats too. Bot Tester remembers
// each version of the card it has seen. A chat that started before the card changed gets a
// per-chat injection (/inject — stored inside that chat file only) describing the earlier
// version, so it keeps its old feel while new chats use the revised card.
// ---------------------------------------------------------------------------

const LEGACY_FIELDS = [
    ['description', 'Description'],
    ['personality', 'Personality'],
    ['scenario', 'Scenario'],
    ['mes_example', 'Example dialogue'],
    ['char_note', "Character's note"],
    ['system_prompt', 'System prompt'],
    ['post_history', 'Post-history instructions'],
];
const LEGACY_INJECT_ID = 'bt_legacy';
const LEGACY_MODES = {
    changed: { label: '바뀐 칸만 예전 내용으로 (AI 없이)' },
    diff: { label: '달라진 점만 AI로 요약 (토큰 가장 적음)' },
};

/** The card as stored for this character — null when SillyTavern has not loaded it fully yet. */
function cardFieldsFromChar(char) {
    if (!char || char.shallow) return null;
    const d = char.data || {};
    return {
        description: String(char.description ?? d.description ?? ''),
        personality: String(char.personality ?? d.personality ?? ''),
        scenario: String(char.scenario ?? d.scenario ?? ''),
        mes_example: String(char.mes_example ?? d.mes_example ?? ''),
        char_note: String(d.extensions?.depth_prompt?.prompt ?? ''),
        system_prompt: String(d.system_prompt ?? ''),
        post_history: String(d.post_history_instructions ?? ''),
    };
}

/** Current card: the editor (includes unsaved edits) only when it really shows this character. */
function cardFieldsNow(char) {
    if (editorBelongsTo(char)) {
        const out = {};
        for (const [k] of LEGACY_FIELDS) {
            const el = document.querySelector(APPLY_FIELDS[k]?.sel || '#__none');
            out[k] = el ? String(el.value ?? '') : '';
        }
        return out;
    }
    return cardFieldsFromChar(char);
}

function textSimilarity(a, b) {
    const A = dedupNorm(a); const B = dedupNorm(b);
    if (!A && !B) return 1;
    if (!A || !B) return 0;
    if (A === B) return 1;
    // long texts: compare evenly spaced samples to stay fast
    const cap = (t) => (t.length > 6000 ? Array.from({ length: 30 }, (_, i) => t.slice(Math.floor(i * t.length / 30), Math.floor(i * t.length / 30) + 200)).join('') : t);
    return dice(cap(A), cap(B));
}

/** True when these card fields look like ANOTHER character's card (the v3.0 mix-up). */
function looksLikeOtherCharacter(fields, char) {
    if (!fields) return false;
    const desc = (fields.description || '').trim();
    if (desc.length < 40) return false;
    for (const other of ctx().characters || []) {
        if (!other || other.avatar === char?.avatar || other.shallow) continue;
        const od = String(other.description ?? other.data?.description ?? '').trim();
        if (od.length < 40) continue;
        if (od === desc || textSimilarity(od, desc) >= 0.9) return true;
    }
    return false;
}

function hashText(t) {
    let h = 2166136261;
    const s = String(t);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
}

function fieldsHash(f) {
    return hashText(LEGACY_FIELDS.map(([k]) => (f[k] || '').trim()).join('\u0001'));
}

/** Records the current card as a version if it is new. Returns the (possibly updated) char data. */
async function recordCardVersion(char, cd, { fields = null, time = Date.now(), label = '' } = {}) {
    const f = fields || cardFieldsNow(char);
    if (!f || !LEGACY_FIELDS.some(([k]) => (f[k] || '').trim())) return cd;
    if (looksLikeOtherCharacter(f, char)) { console.warn(LOG, 'refused to record another character\'s card as a version'); return cd; }
    const h = fieldsHash(f);
    cd.cardVersions = cd.cardVersions || [];
    if (cd.cardVersions.some(v => v.hash === h)) return cd;
    const last = cd.cardVersions[cd.cardVersions.length - 1];
    if (label === '수정 후' && last?.label === '수정 후' && time - last.time < 30 * 60e3) {
        Object.assign(last, { hash: h, fields: f, time });
        await saveCharData(char, cd);
        return cd;
    }
    cd.cardVersions.push({ id: `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, hash: h, time, fields: f, label, v: 2 });
    cd.cardVersions.sort((a, b) => a.time - b.time);
    if (cd.cardVersions.length > 12) {
        // keep the first, any version a chat is locked to, and the newest ones
        const pinned = new Set(arr(cd.pinnedVersions));
        const keep = new Set([cd.cardVersions[0].id, ...cd.cardVersions.slice(-8).map(v => v.id)]);
        cd.cardVersions = cd.cardVersions.filter(v => keep.has(v.id) || pinned.has(v.id));
    }
    await saveCharData(char, cd);
    return cd;
}

function parseChatTime(v) {
    if (v === undefined || v === null || v === '') return 0;
    if (typeof v === 'number') return v > 1e12 ? v : v * 1000;
    const s = String(v);
    const m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})\s*@\s*(\d{1,2})h\s*(\d{1,2})m\s*(\d{1,2})s/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
    const t = Date.parse(s.replace(/(\d)(am|pm)\b/i, '$1 $2'));
    return Number.isFinite(t) ? t : 0;
}

/** When the open chat started (from its file name, else its first message). */
function chatStartTime() {
    const c = ctx();
    const fromId = parseChatTime(String(c.getCurrentChatId?.() || ''));
    if (fromId) return fromId;
    const first = arr(c.chat).find(m => m && m.send_date);
    return first ? parseChatTime(first.send_date) : 0;
}

/** The card version that was current when a chat started (latest version first seen before it). */
function versionForStart(cd, start) {
    const vs = cd.cardVersions || [];
    if (!vs.length || !start) return null;
    const before = vs.filter(v => v.time <= start);
    return before.length ? before[before.length - 1] : vs[0];
}

function changedFields(oldF, newF) {
    return LEGACY_FIELDS.filter(([k]) => (oldF[k] || '').trim() !== (newF[k] || '').trim());
}

function legacyHeader() {
    return "This chat began before {{char}}'s character card was revised. In THIS chat, keep playing {{char}} the way the earlier version did — same voice, personality and relationship to {{user}}. Where the current card conflicts with the notes below, the notes win. New chats use the current card.";
}

function legacyChangedText(oldF, newF) {
    const changed = changedFields(oldF, newF);
    if (!changed.length) return '';
    return [
        `[Earlier version of {{char}} — this chat follows it]`,
        legacyHeader(),
        ...changed.filter(([k]) => (oldF[k] || '').trim()).map(([k, label]) => `### ${label} (earlier version)\n${oldF[k].trim()}`),
        ...changed.filter(([k]) => !(oldF[k] || '').trim()).map(([, label]) => `### ${label}: did not exist in the earlier version; ignore the current one in this chat.`),
    ].join('\n\n');
}

async function legacyDiffText(char, cd, oldF, newF) {
    const changed = changedFields(oldF, newF);
    if (!changed.length) return '';
    const s = getSettings();
    const system = [
        "You write a compact continuity note for one ongoing roleplay chat. The character card was revised after this chat began; the chat must keep the EARLIER characterization.",
        'Compare the earlier and current versions of the changed card fields. List only the differences that would change how {{char}} talks or behaves (voice, first person, how they address {{user}}, attitude, distance, traits, relationships, rules, setting facts). Ignore wording-only changes.',
        'Write each point as a direct instruction describing the EARLIER version, e.g. "Speaks in casual drawl, not polite speech." Proper nouns stay as written; quoted dialogue stays in its original language.',
        'Plain text, one point per line starting with "- ", at most 15 lines, English. No preamble.',
    ].join('\n');
    const prompt = changed.map(([k, label]) => `### ${label}\n[EARLIER]\n${truncate(oldF[k] || '(empty)', 5000)}\n[CURRENT]\n${truncate(newF[k] || '(empty)', 5000)}`).join('\n\n');
    const out = stripReasoning(await callLLM({ system, prompt, profileId: s.evalProfile, maxTokens: 4000 })).replace(/^```[a-z]*\s*|```$/g, '').trim();
    if (!out) throw new Error('결과가 비어 있어요');
    return [`[Earlier version of {{char}} — this chat follows it]`, legacyHeader(), out].join('\n\n');
}

function escapeSlashArg(t) {
    return String(t).replace(/\|/g, '\\|').replace(/\{:/g, '{\\:').replace(/:\}/g, ':\\}');
}

async function setLegacyInject(text) {
    const c = ctx();
    if (text) await c.executeSlashCommandsWithOptions(`/inject id=${LEGACY_INJECT_ID} position=chat depth=4 role=system ${escapeSlashArg(text)}`);
    else await c.executeSlashCommandsWithOptions(`/flushinject ${LEGACY_INJECT_ID}`);
}

function legacyMeta() {
    return ctx().chatMetadata?.bt_legacy || null;
}

async function saveLegacyMeta(v) {
    const c = ctx();
    if (!c.chatMetadata) return;
    if (v) c.chatMetadata.bt_legacy = v; else delete c.chatMetadata.bt_legacy;
    try { await c.saveMetadata?.(); } catch (e) { console.warn(LOG, 'saveMetadata failed', e); }
}

/** Locks the open chat to a card version (builds the injection text). */
async function legacyLock(char, cd, version, { mode = getSettings().legacyMode || 'changed', auto = false } = {}) {
    const now = cardFieldsNow(char);
    if (!now) throw new Error('카드를 아직 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    if (!versionSafeFor(version, char)) throw new Error('고른 버전이 다른 캐릭터의 카드처럼 보여서 넣지 않았어요.');
    let text = mode === 'diff' ? await legacyDiffText(char, cd, version.fields, now) : legacyChangedText(version.fields, now);
    if (!text) { await legacyUnlock({ keepDecision: true, silent: true }); return null; }
    await setLegacyInject(text);
    const meta = { on: true, versionId: version.id, versionTime: version.time, fields: version.fields, mode, text, curHash: fieldsHash(now), auto, at: Date.now() };
    // remember that a chat uses this version so trimming old versions never drops it
    if (version.id && !arr(cd.pinnedVersions).includes(version.id)) {
        cd.pinnedVersions = [...arr(cd.pinnedVersions), version.id].slice(-30);
        await saveCharData(char, cd);
    }
    await saveLegacyMeta(meta);
    return meta;
}

async function legacyUnlock({ keepDecision = true, silent = false } = {}) {
    await setLegacyInject('');
    await saveLegacyMeta(keepDecision ? { on: false, at: Date.now() } : null);
    if (!silent) toastr.info('이 채팅은 이제 지금 카드로 진행해요');
}

/**
 * v3.0–3.0.1 could save the PREVIOUS character's card as a version (SillyTavern refills the editor
 * after CHAT_CHANGED). Drops those versions once; chats locked to them are unlocked.
 */
async function purgeBadVersions(char, cd) {
    if (cd.versionsChecked >= 2) return { cd, dropped: 0 };
    const now = cardFieldsFromChar(char);
    if (!now) return { cd, dropped: 0 };
    const nowHash = fieldsHash(now);
    const before = arr(cd.cardVersions).length;
    cd.cardVersions = arr(cd.cardVersions).filter(v => {
        if (looksLikeOtherCharacter(v.fields, char)) return false;
        if (v.v === 2 || v.label) return true; // recorded safely, or around an edit made in the editor
        return v.hash === nowHash; // old automatic snapshot: keep only if it is exactly the current card
    });
    cd.versionsChecked = 2;
    await saveCharData(char, cd);
    return { cd, dropped: before - cd.cardVersions.length };
}

/** A version is safe to lock a chat to only if it is clearly this character's earlier card. */
function versionSafeFor(v, char) {
    return !!v && !looksLikeOtherCharacter(v.fields, char);
}

/** True when the card changed enough that an old chat would feel different (not a typo fix). */
function bigChange(oldF, newF) {
    let changed = 0; let total = 0;
    for (const [k] of LEGACY_FIELDS) {
        const a = (oldF?.[k] || '').trim(); const b = (newF?.[k] || '').trim();
        const w = Math.max(a.length, b.length);
        total += w;
        if (a !== b) changed += w * (1 - textSimilarity(a, b));
    }
    return total > 0 && changed / total >= 0.08;
}

/** Runs on every chat change: remembers card versions and keeps old chats on their old version. */
async function legacyOnChatChanged() {
    const char = getCurrentCharacter();
    if (!char) return;
    try {
        let cd = await loadCharData(char);
        const purged = await purgeBadVersions(char, cd);
        cd = purged.cd;
        cd = await recordCardVersion(char, cd);
        const s = getSettings();
        const meta = legacyMeta();
        const msgs = (ctx().chat || []).filter(m => m && !m.is_system);
        if (meta?.on) {
            // the version may have been trimmed from the list; the chat keeps its own copy (v3.2.1+)
            let v = arr(cd.cardVersions).find(x => x.id === meta.versionId);
            if (!v && meta.fields) v = { id: meta.versionId, time: meta.versionTime, fields: meta.fields };
            else if (v && !arr(cd.pinnedVersions).includes(v.id)) { // chats locked before v3.2.1
                cd.pinnedVersions = [...arr(cd.pinnedVersions), v.id].slice(-30);
                await saveCharData(char, cd);
            }
            const textDesc = (meta.text || '').includes('### Description (earlier version)\n')
                ? (meta.text || '').split('### Description (earlier version)\n')[1].split('\n### ')[0] : '';
            // only a card that really looks like ANOTHER character counts as the v3.0 mix-up
            const foreign = (v && !versionSafeFor(v, char)) || looksLikeOtherCharacter({ description: textDesc }, char);
            if (!v && !foreign) {
                // older lock whose version was trimmed: keep the note as it is, just don't rebuild it
            } else if (foreign) {
                // locked to a version that was recorded wrongly → take it out of this chat
                await legacyUnlock({ keepDecision: false, silent: true });
                toastr.warning('이 채팅에 잘못 들어가 있던 “예전 캐해”를 뺐어요. 다른 캐릭터의 카드가 섞여 들어갔을 수 있어요(봇 테스터 v3.0 버그).', '봇 테스터', { timeOut: 9000 });
            } else {
                // card changed again since the note was built → rebuild the AI-free text silently
                const nowF = cardFieldsNow(char);
                if (nowF && meta.curHash !== fieldsHash(nowF) && meta.mode !== 'diff') await legacyLock(char, cd, v, { mode: 'changed', auto: meta.auto });
            }
        } else if (!meta && s.legacyAuto !== false && msgs.length >= 3) {
            const start = chatStartTime();
            const v = versionForStart(cd, start);
            const latest = arr(cd.cardVersions).slice(-1)[0];
            if (v && latest && v.id !== latest.id && v.v === 2 && versionSafeFor(v, char) && bigChange(v.fields, cardFieldsNow(char))) {
                const m = await legacyLock(char, cd, v, { mode: 'changed', auto: true });
                if (m) toastr.info('카드를 고치기 전에 시작한 채팅이라, 예전 캐해로 이어가요. 봇 테스터 준비 탭에서 끌 수 있어요.', '봇 테스터', { timeOut: 6000 });
            }
        }
    } catch (e) {
        console.warn(LOG, 'legacy check failed', e);
    }
    renderLegacyCard();
    renderRescue();
}

// --- UI ---

function legacyCardHtml() {
    return `
      <section class="bt-card" id="bt_legacy_card">
        ${cardHead('Old chats', '기존 채팅 이어가기', '카드를 고쳐도, 고치기 전에 시작한 채팅은 예전 캐해로 이어가게 해요. 그 채팅 파일 안에만 예전 버전 정보를 넣어서(/inject), 새 채팅은 고친 카드대로 시작해요.')}
        <div id="bt_legacy_status" class="bt-legacy-status"></div>
        ${field('이 채팅에 쓸 예전 카드', '<select id="bt_legacy_ver" class="bt-input"></select>', '봇 테스터가 본 카드 버전')}
        ${field('넣는 방식', `<select id="bt_legacy_mode" class="bt-input">${Object.entries(LEGACY_MODES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>`)}
        <div class="bt-actions bt-actions-split">
          <button type="button" id="bt_legacy_lock" class="bt-btn bt-btn-primary">${ico('clock-rotate-left')}<span>이 채팅은 예전 캐해로</span></button>
          <button type="button" id="bt_legacy_unlock" class="bt-btn">${ico('arrow-right')}<span>이 채팅도 지금 카드로</span></button>
        </div>
        <div class="bt-switches">
          ${toggle('legacyauto', '카드 고치기 전에 시작한 채팅은 자동으로 예전 캐해 유지 (기본 꺼짐)', '채팅을 열 때 확인해서, 바뀐 칸의 예전 내용을 그 채팅에만 넣어요. 켜 두면 패널 위에 표시돼요. 필요한 채팅만 아래 버튼으로 직접 켜는 걸 추천해요')}
        </div>
        <div class="bt-actions">
          <button type="button" id="bt_legacy_snap" class="bt-btn bt-btn-sm">${ico('camera')}<span>지금 카드를 버전으로 저장</span></button>
        </div>
        <p class="bt-note">봇 테스터가 카드를 처음 본 순간부터 버전을 기억해요. SillyTavern 편집 화면에서 직접 고칠 거면 고치기 전에 <b>지금 카드를 버전으로 저장</b>을 눌러 두면 확실해요. 봇 테스터로 적용한 수정은 자동으로 저장돼요.</p>
        <details class="bt-disclosure bt-disclosure-sm" id="bt_legacy_preview_box"><summary><span>이 채팅에 들어간 내용 보기</span>${ico('chevron-down')}</summary><pre class="bt-paste" id="bt_legacy_preview"></pre></details>
      </section>`;
}

async function renderLegacyCard() {
    const el = $id('legacy_status');
    if (!el) return;
    const char = getCurrentCharacter();
    if (!char) { el.innerHTML = '<p class="bt-note">캐릭터 채팅을 열어주세요.</p>'; return; }
    const cd = await loadCharData(char);
    const vs = cd.cardVersions || [];
    const meta = legacyMeta();
    const start = chatStartTime();
    const sel = $id('legacy_ver');
    if (sel) {
        const latestId = vs.slice(-1)[0]?.id;
        sel.innerHTML = vs.length ? vs.slice().reverse().map(v => `<option value="${v.id}">${escapeHtml(new Date(v.time).toLocaleString())}${v.id === latestId ? ' · 지금 카드' : ''}${v.label ? ` · ${escapeHtml(v.label)}` : ''}</option>`).join('') : '<option value="">저장된 버전 없음</option>';
        const auto = versionForStart(cd, start);
        sel.value = meta?.versionId || auto?.id || vs[0]?.id || '';
    }
    const mode = $id('legacy_mode');
    if (mode) mode.value = meta?.mode || getSettings().legacyMode || 'changed';
    const startTxt = start ? new Date(start).toLocaleString() : '알 수 없음';
    let html;
    if (meta?.on) {
        const tok = await countTokens(meta.text || '').catch(() => 0);
        html = `<div class="bt-legacy-pill on">${ico('clock-rotate-left')}<span>이 채팅은 <b>${escapeHtml(new Date(meta.versionTime).toLocaleString())}</b> 버전 캐해로 이어가는 중${tok ? ` · 매 턴 ${tok.toLocaleString()} 토큰` : ''}${meta.auto ? ' · 자동' : ''}</span></div>`;
        if (tok > 900) html += '<p class="bt-note">예전 내용이 길어요. 넣는 방식을 <b>달라진 점만 AI로 요약</b>으로 바꾸면 토큰이 크게 줄어요.</p>';
    } else {
        const v = versionForStart(cd, start);
        const latest = vs.slice(-1)[0];
        const older = v && latest && v.id !== latest.id;
        html = `<div class="bt-legacy-pill">${ico('arrow-right')}<span>이 채팅은 지금 카드로 진행 중 · 시작 ${escapeHtml(startTxt)}${older ? ' · <b>카드 수정 전에 시작한 채팅</b>' : ''}</span></div>`;
    }
    el.innerHTML = html;
    const pv = $id('legacy_preview');
    const box = $id('legacy_preview_box');
    if (pv) pv.textContent = meta?.on ? meta.text : '';
    if (box) box.style.display = meta?.on ? '' : 'none';
}

function bindLegacyUI() {
    const s = getSettings();
    const auto = $id('legacyauto');
    auto.checked = s.legacyAuto !== false;
    auto.addEventListener('change', () => { s.legacyAuto = auto.checked; saveSettings(); renderActiveStrip(); });
    $id('legacy_mode').addEventListener('change', () => { s.legacyMode = $id('legacy_mode').value; saveSettings(); });
    $id('legacy_lock').addEventListener('click', async () => {
        if (running) return;
        const char = getCurrentCharacter();
        if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
        const cd = await loadCharData(char);
        const v = arr(cd.cardVersions).find(x => x.id === $id('legacy_ver').value);
        if (!v) { toastr.warning('저장된 예전 버전이 없어요'); return; }
        const mode = $id('legacy_mode').value;
        running = true; updateRunState();
        try {
            const m = await withTimer(mode === 'diff' ? '🕰 예전 카드와 달라진 점 정리 중…' : '🕰 이 채팅에 예전 캐해 넣는 중…', legacyLock(char, cd, v, { mode }));
            if (m) { setStatus('✅ 이 채팅은 예전 캐해로 이어가요 — 새 채팅은 지금 카드대로'); toastr.success('이 채팅에만 예전 캐해를 넣었어요'); }
            else toastr.info('고른 버전이 지금 카드와 같아서 넣을 게 없어요');
        } catch (e) {
            setStatus(`❌ 실패: ${e.message}`); btError(`실패: ${e.message}`);
        } finally { running = false; updateRunState(); renderLegacyCard(); }
    });
    $id('legacy_unlock').addEventListener('click', async () => { await legacyUnlock(); renderLegacyCard(); });
    $id('legacy_snap').addEventListener('click', async () => {
        const char = getCurrentCharacter();
        if (!char) return;
        const before = (await loadCharData(char)).cardVersions?.length || 0;
        const cd = await recordCardVersion(char, await loadCharData(char), { label: '직접 저장' });
        toastr[(cd.cardVersions?.length || 0) > before ? 'success' : 'info']((cd.cardVersions?.length || 0) > before ? '지금 카드를 버전으로 저장했어요' : '지금 카드는 이미 저장돼 있어요');
        renderLegacyCard();
    });
}


// ---------------------------------------------------------------------------
// 캐붕 응급처치 (rescue): see and undo everything Bot Tester changed for this character / chat
// ---------------------------------------------------------------------------

let rescueBase = '';

function rescueCardHtml() {
    return `
      <section class="bt-card bt-card-warn" id="bt_rescue_card">
        ${cardHead('Rescue', '캐붕 응급처치', '봇이 갑자기 이상해졌으면 여기부터 보세요. 봇 테스터가 이 채팅에 넣은 것과 카드에서 바꾼 것을 한눈에 보고, 빼거나 예전 카드로 되돌려요.')}
        <div id="bt_rescue_view"><p class="bt-note">캐릭터 채팅을 열면 보여요.</p></div>
      </section>`;
}

function hangulRatio(t) {
    const s = String(t || '');
    const letters = (s.match(/[A-Za-z가-힣ぁ-ゟ゠-ヿ一-鿿]/g) || []).length;
    return letters ? (s.match(/[가-힣]/g) || []).length / letters : 0;
}

function changeWord(sim) {
    if (sim >= 0.97) return ['거의 그대로', 'ok'];
    if (sim >= 0.8) return ['조금 바뀜', 'ok'];
    if (sim >= 0.5) return ['꽤 바뀜', 'warn'];
    return ['크게 바뀜', 'bad'];
}

async function renderRescue() {
    renderActiveStrip();
    const el = $id('rescue_view');
    if (!el) return;
    const char = getCurrentCharacter();
    if (!char) { el.innerHTML = '<p class="bt-note">캐릭터 채팅을 열면 보여요.</p>'; return; }
    const cd = await loadCharData(char);
    const meta = legacyMeta();
    const note = currentChatNote() || '';
    const hasNoteBlock = chatNoteBlockRe().test(note);
    const now = cardFieldsNow(char);

    // --- this chat ---
    const chatRows = [];
    if (meta?.on) {
        const tok = await countTokens(meta.text || '').catch(() => 0);
        chatRows.push(`<div class="bt-rescue-row bad">
            <div><b>${ico('clock-rotate-left')} 예전 캐해 (매 턴 들어감${tok ? ` · ${tok.toLocaleString()} 토큰` : ''})</b>
            <small>${escapeHtml(new Date(meta.versionTime || meta.at).toLocaleString())} 버전 카드를 이 채팅에 붙잡아 두고 있어요${meta.auto ? ' · 자동으로 들어감' : ''}. 지금 카드와 섞여서 캐릭터가 흔들릴 수 있어요.</small></div>
            <button type="button" class="bt-btn bt-btn-sm" id="bt_rescue_legacy_off">${ico('xmark')}<span>빼기</span></button>
        </div>`);
    }
    if (hasNoteBlock) {
        chatRows.push(`<div class="bt-rescue-row warn">
            <div><b>${ico('note-sticky')} 작가 노트의 봇 테스터 블록</b>
            <small>“이 채팅에서는 이렇게 연기”라는 요약이 작가 노트에 들어 있어요. 카드보다 우선이라 지금 카드와 다르면 그쪽으로 끌려가요.</small></div>
            <button type="button" class="bt-btn bt-btn-sm" id="bt_rescue_note_off">${ico('xmark')}<span>빼기</span></button>
        </div>`);
    }
    const tr = getSettings().testRestore;
    if (tr && !running) {
        chatRows.push(`<div class="bt-rescue-row bad">
            <div><b>${ico('sliders')} 테스트 전용 프롬이 아직 켜져 있어요</b>
            <small>테스트가 중간에 끊겨서 원래 ${[tr.preset && `프리셋 “${escapeHtml(tr.preset)}”`, tr.profile && `연결 “${escapeHtml(tr.profile)}”`].filter(Boolean).join(', ')}(으)로 못 돌아갔어요. 평소 롤플도 테스트용 설정으로 돌아가는 중이에요.</small></div>
            <button type="button" class="bt-btn bt-btn-sm" id="bt_rescue_prompt_back">${ico('rotate-left')}<span>원래대로</span></button>
        </div>`);
    }
    const chatHtml = chatRows.length
        ? `${chatRows.join('')}<div class="bt-actions"><button type="button" class="bt-btn bt-btn-primary bt-btn-wide" id="bt_rescue_chat_all">${ico('broom')}<span>봇 테스터가 넣은 것 모두 빼기</span></button></div>`
        : `<p class="bt-rescue-clean">${ico('circle-check')} 이 채팅에는 봇 테스터가 넣은 게 없어요.</p>`;

    // --- card changes ---
    const versions = arr(cd.cardVersions).filter(v => versionSafeFor(v, char));
    const active = arr(cd.applyLog).filter(x => !x.undone);
    let cardHtml = '';
    if (!now) {
        cardHtml = '<p class="bt-note">카드를 아직 불러오지 못했어요. 캐릭터 편집 화면을 한 번 열어 주세요.</p>';
    } else if (!versions.length) {
        cardHtml = '<p class="bt-note">비교할 예전 카드 버전이 없어요. 봇 테스터로 고친 적이 없거나, 버전을 저장하기 전에 고친 거예요.</p>';
    } else {
        const first = versions.find(v => v.label === '수정 전') || versions[0];
        if (!versions.some(v => v.id === rescueBase)) rescueBase = first.id;
        const base = versions.find(v => v.id === rescueBase);
        const rows = LEGACY_FIELDS.map(([k, label]) => {
            const a = base.fields?.[k] || ''; const b = now[k] || '';
            if (a.trim() === b.trim()) return '';
            const sim = textSimilarity(a, b);
            const [word, cls] = changeWord(sim);
            const langNote = hangulRatio(a) > 0.5 && hangulRatio(b) < 0.2 ? ' · 한국어 → 영어' : '';
            return `<div class="bt-rescue-field">
                <div class="bt-rescue-field-head"><b>${escapeHtml(label)}</b><span class="bt-tag bt-rescue-${cls}">${word}${langNote}</span><small>${a.length.toLocaleString()} → ${b.length.toLocaleString()}자</small>
                <button type="button" class="bt-btn bt-btn-sm bt-rescue-field-back" data-k="${k}">${ico('rotate-left')}<span>이 칸만 되돌리기</span></button></div>
                <details class="bt-disclosure bt-disclosure-sm"><summary><span>그때 내용 보기</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(a || '(비어 있음)')}</pre></details>
            </div>`;
        }).filter(Boolean);
        const opts = versions.slice().reverse().map(v => `<option value="${v.id}">${escapeHtml(new Date(v.time).toLocaleString())}${v.label ? ` · ${escapeHtml(v.label)}` : ''}${v.hash === fieldsHash(now) ? ' · 지금 카드' : ''}</option>`).join('');
        cardHtml = `
            ${field('비교할 예전 카드', `<select id="bt_rescue_base" class="bt-input">${opts}</select>`, '봇 테스터가 기억하는 버전')}
            ${rows.length ? `<div class="bt-stack bt-rescue-fields">${rows.join('')}</div>
            <div class="bt-actions"><button type="button" class="bt-btn bt-btn-primary bt-btn-wide" id="bt_rescue_card_back">${ico('clock-rotate-left')}<span>카드 전체를 이 버전으로 되돌리기</span></button></div>`
            : `<p class="bt-rescue-clean">${ico('circle-check')} 이 버전과 지금 카드가 같아요.</p>`}`;
    }
    const loreActive = active.filter(x => x.kind !== 'field');
    const undoAllHtml = active.length ? `
        <div class="bt-rescue-row">
            <div><b>${ico('list-check')} 봇 테스터로 적용한 수정 ${active.length}개</b><small>${loreActive.length ? `로어북 수정 ${loreActive.length}개 포함. ` : ''}최신 것부터 차례로 전부 되돌려요.</small></div>
            <button type="button" class="bt-btn bt-btn-sm" id="bt_rescue_undo_all">${ico('rotate-left')}<span>전부 되돌리기</span></button>
        </div>` : '';

    el.innerHTML = `
        <h4 class="bt-subhead">이 채팅에 들어간 것</h4>
        ${chatHtml}
        <h4 class="bt-subhead">카드에서 바뀐 것</h4>
        ${cardHtml}
        ${undoAllHtml}
        <p class="bt-note bt-rescue-tip">되돌린 뒤에도 이상하면: ① <b>스와이프로 답장을 다시 받아</b> 보세요(이미 나온 이상한 답장을 봇이 따라 해요). ② Gemini Flash처럼 가벼운 모델은 카드가 영어로 바뀌면 한국어 말투를 잃기 쉬워요. 예시 대사·첫 메시지는 한국어로 두는 게 안전해요.</p>`;

    $id('rescue_prompt_back')?.addEventListener('click', async () => { await restoreInterruptedTestPrompt(); renderRescue(); });
    $id('rescue_base')?.addEventListener('change', (e) => { rescueBase = e.target.value; renderRescue(); });
    $id('rescue_legacy_off')?.addEventListener('click', async () => { await legacyUnlock(); renderRescue(); renderLegacyCard(); });
    $id('rescue_note_off')?.addEventListener('click', async () => { await unpinAnchorFromChatNote(); renderRescue(); });
    $id('rescue_chat_all')?.addEventListener('click', async () => {
        if (legacyMeta()?.on) await legacyUnlock({ silent: true });
        if (chatNoteBlockRe().test(currentChatNote() || '')) await unpinAnchorFromChatNote();
        if (getSettings().testRestore) await restoreInterruptedTestPrompt({ silent: true });
        toastr.success('이 채팅에서 봇 테스터가 넣은 걸 모두 뺐어요');
        renderRescue(); renderLegacyCard();
    });
    el.querySelectorAll('.bt-rescue-field-back').forEach(b => b.addEventListener('click', () => restoreCardToVersion(rescueBase, [b.dataset.k])));
    $id('rescue_card_back')?.addEventListener('click', () => restoreCardToVersion(rescueBase));
    $id('rescue_undo_all')?.addEventListener('click', undoAllApplies);
}

/** Writes an earlier version back into the card (all fields, or only `keys`). Each change is undoable. */
async function restoreCardToVersion(versionId, keys = null) {
    if (running) return;
    const char = getCurrentCharacter();
    if (!char) return;
    const cd = await loadCharData(char);
    const v = arr(cd.cardVersions).find(x => x.id === versionId);
    if (!versionSafeFor(v, char)) { btError('그 버전은 되돌릴 수 없어요'); return; }
    if (!editorBelongsTo(char)) { toastr.warning(editorProblem()); return; }
    const now = cardFieldsNow(char);
    const targets = LEGACY_FIELDS.filter(([k]) => (!keys || keys.includes(k)) && (v.fields[k] || '').trim() !== (now[k] || '').trim());
    if (!targets.length) { toastr.info('이미 그 버전과 같아요'); return; }
    const c = ctx();
    if (c.callGenericPopup) {
        const r = await c.callGenericPopup(`${targets.map(([, l]) => l).join(', ')} 칸을 ${new Date(v.time).toLocaleString()} 버전으로 되돌릴까요? 지금 내용은 적용 기록에 백업돼서 다시 되돌릴 수 있어요.`, c.POPUP_TYPE.CONFIRM);
        if (r !== c.POPUP_RESULT.AFFIRMATIVE && r !== true && r !== 1) return;
    }
    try {
        for (const [k, label] of targets) {
            const before = readField(k);
            writeField(k, v.fields[k] || '');
            await logApply(char, { kind: 'field', field: k, label: `${label} (예전 버전으로)`, before, after: v.fields[k] || '', quietVersion: true });
        }
        await recordCardVersion(char, await loadCharData(char), { label: '되돌림' });
        if (legacyMeta()?.on) await legacyOnChatChanged();
        toastr.success(`${targets.length}개 칸을 예전 버전으로 되돌렸어요`);
    } catch (e) {
        btError(`되돌리기 실패: ${e.message}`);
    }
    runDoctorLocal(true);
    renderRescue();
}

async function undoAllApplies() {
    if (running) return;
    const char = getCurrentCharacter();
    if (!char) return;
    const c = ctx();
    let cd = await loadCharData(char);
    const active = arr(cd.applyLog).filter(x => !x.undone);
    if (!active.length) return;
    if (active.some(x => x.kind === 'field') && !editorBelongsTo(char)) { toastr.warning(editorProblem()); return; }
    if (c.callGenericPopup) {
        const r = await c.callGenericPopup(`봇 테스터로 적용한 수정 ${active.length}개를 최신 것부터 전부 되돌릴까요?`, c.POPUP_TYPE.CONFIRM);
        if (r !== c.POPUP_RESULT.AFFIRMATIVE && r !== true && r !== 1) return;
    }
    let ok = 0; let fail = 0;
    for (const item of active) { // applyLog is newest first
        try { await undoApply(item.id, { quiet: true }); ok++; } catch { fail++; }
    }
    cd = await loadCharData(char);
    await recordCardVersion(char, cd, { label: '되돌림' });
    toastr[fail ? 'warning' : 'success'](`${ok}개 되돌렸어요${fail ? `, ${fail}개는 실패했어요` : ''}`);
    runDoctorLocal(true);
    renderRescue();
}


// ---------------------------------------------------------------------------
// Custom prompt instructions (프롬프트 지시문 커스텀)
// The creator's own instructions are appended to the built-in system prompt of each feature.
// Built-in output formats (JSON shape) are never replaced.
// ---------------------------------------------------------------------------

const PROMPT_SLOTS = {
    global: { label: '모든 AI 요청', desc: '아래 기능 전부에 함께 덧붙여요.' },
    tester: { label: '테스트 메시지', desc: '자동 테스트에서 {{user}} 역할로 쓰는 메시지' },
    eval: { label: '원작 평가', desc: '원작 일치도 평가, 이어하기 비교' },
    voice: { label: '말투·성격', desc: '말투·성격 프로필, 언어 짝별 검증' },
    doctor: { label: '진단', desc: '재미 분석, AI 심층 진단, 채팅 아쉬운 점, 로어북·봇 종류 검사' },
    diet: { label: '줄이기·고쳐 쓰기', desc: '토큰 다이어트, 기준 스타일로 고치기, 중복 정리' },
    nsfw: { label: 'NSFW 프로필', desc: 'NSFW 프로필 만들기' },
};

function customPrompts() {
    const s = getSettings();
    if (!s.customPrompts || typeof s.customPrompts !== 'object') s.customPrompts = {};
    return s.customPrompts;
}

/** Appends the creator's instructions (global + this feature) to a built-in system prompt. */
function withCustom(system, slot) {
    const cp = customPrompts();
    const lines = [cp.global, slot && slot !== 'global' ? cp[slot] : '']
        .map(x => String(x || '').trim()).filter(Boolean);
    if (!lines.length) return system;
    return `${system}\n\nCREATOR'S CUSTOM INSTRUCTIONS — follow these as long as they do not break the required output format${slot === 'nsfw' ? ' or the adult-only rules' : ''}:\n${lines.join('\n')}`;
}

function customPromptCardHtml() {
    return `
      <section class="bt-card" id="bt_set_prompts">
        ${cardHead('Prompts', '프롬프트 지시문', '기능별로 AI에게 보내는 지시문 끝에 내 지시를 덧붙여요. 결과 형식은 그대로 지켜서 화면이 깨지지 않아요.')}
        <div class="bt-cp-chips" id="bt_cp_chips"></div>
        <p class="bt-note" id="bt_cp_desc"></p>
        <textarea id="bt_cp_text" class="bt-input" rows="6" placeholder="예) 점수는 엄격하게 매겨 줘&#10;설명은 항목마다 2줄 이내로&#10;수정 제안은 예시 대사 위주로"></textarea>
        <div class="bt-field-meta"><span id="bt_cp_count"></span></div>
        <div class="bt-actions">
          <button type="button" id="bt_cp_clear" class="bt-btn bt-btn-sm">${ico('eraser')}<span>이 칸 비우기</span></button>
          <button type="button" id="bt_cp_export" class="bt-btn bt-btn-sm">${ico('copy')}<span>전체 복사</span></button>
          <button type="button" id="bt_cp_import" class="bt-btn bt-btn-sm">${ico('paste')}<span>붙여넣어 가져오기</span></button>
        </div>
        <p class="bt-note">‘모든 AI 요청’에 적은 건 모든 기능에 같이 들어가요. 자동 저장돼요.</p>
      </section>`;
}

let cpSlot = 'global';

function renderCustomPromptUI() {
    const cp = customPrompts();
    const chips = $id('cp_chips');
    if (!chips) return;
    chips.innerHTML = Object.entries(PROMPT_SLOTS).map(([k, v]) =>
        `<button type="button" class="bt-cp-chip ${k === cpSlot ? 'active' : ''} ${String(cp[k] || '').trim() ? 'filled' : ''}" data-slot="${k}">${escapeHtml(v.label)}</button>`).join('');
    chips.querySelectorAll('.bt-cp-chip').forEach(b => b.addEventListener('click', () => { cpSlot = b.dataset.slot; renderCustomPromptUI(); }));
    $id('cp_desc').textContent = PROMPT_SLOTS[cpSlot].desc;
    const ta = $id('cp_text');
    if (document.activeElement !== ta) ta.value = cp[cpSlot] || '';
    const n = (ta.value || '').length;
    $id('cp_count').textContent = n ? `${n.toLocaleString()}자` : '';
}

function bindCustomPromptUI() {
    const ta = $id('cp_text');
    ta.addEventListener('input', () => {
        customPrompts()[cpSlot] = ta.value;
        saveSettings();
        $id('cp_count').textContent = ta.value.length ? `${ta.value.length.toLocaleString()}자` : '';
        const chip = document.querySelector(`#bt_cp_chips .bt-cp-chip[data-slot="${cpSlot}"]`);
        chip?.classList.toggle('filled', !!ta.value.trim());
    });
    $id('cp_clear').addEventListener('click', () => { customPrompts()[cpSlot] = ''; saveSettings(); ta.value = ''; renderCustomPromptUI(); });
    $id('cp_export').addEventListener('click', () => copyText(JSON.stringify({ botTesterPrompts: 1, ...customPrompts() }, null, 2)));
    $id('cp_import').addEventListener('click', async () => {
        const c = ctx();
        let text = null;
        if (c.callGenericPopup && c.POPUP_TYPE?.INPUT !== undefined) {
            text = await c.callGenericPopup('복사해 둔 지시문(JSON)을 붙여넣어 주세요.', c.POPUP_TYPE.INPUT, '', { rows: 8, wide: true });
        } else {
            text = window.prompt('복사해 둔 지시문(JSON)을 붙여넣어 주세요.');
        }
        if (!text || typeof text !== 'string') return;
        try {
            const data = JSON.parse(text);
            const cp = customPrompts();
            let n = 0;
            for (const k of Object.keys(PROMPT_SLOTS)) if (typeof data[k] === 'string') { cp[k] = data[k]; n++; }
            if (!n) throw new Error('지시문 항목이 없어요');
            saveSettings();
            renderCustomPromptUI();
            toastr.success(`지시문 ${n}개를 가져왔어요`);
        } catch (e) {
            btError(`가져오기 실패: ${e.message}`);
        }
    });
    renderCustomPromptUI();
}

// ---------------------------------------------------------------------------
// NSFW profile (NSFW 프로필)
//
// Writes an intimacy profile for a fictional character, grounded in the canon
// personality and voice so intimate scenes stay in character.
// Off by default; turned on per user in the settings tab.
// ---------------------------------------------------------------------------

const NSFW_LEVELS = {
    soft: { label: '은은하게 — 스킨십·설렘까지', rule: 'Keep it romantic and suggestive: flirting, tension, kissing and touching; fade to black beyond that.' },
    medium: { label: '관능적으로 — 분위기·암시 위주', rule: 'Sensual adult content described through mood, sensation, voice and implication rather than graphic anatomical detail.' },
    explicit: { label: '노골적으로 — 성인 수위', rule: 'Explicit adult content is allowed when it fits the character; keep it in-character rather than generic.' },
};

const NSFW_DEFAULT_SECTIONS = [
    '연애 태도·애정 표현',
    '스킨십 스타일과 주도권',
    '분위기가 바뀔 때 말투 변화 (1인칭·호칭·어미)',
    '욕구를 드러내는 방식과 수위',
    '동의 신호와 경계 (하지 않는 것)',
    '끝난 뒤 반응 (애프터케어)',
    '원작 성격과 이어지는 지점',
];

function nsfwSections() {
    const own = String(getSettings().nsfwSections || '').split('\n').map(x => x.trim()).filter(Boolean);
    return own.length ? own.slice(0, 16) : NSFW_DEFAULT_SECTIONS;
}

function nsfwSystem(vd, level) {
    const L = NSFW_LEVELS[level] || NSFW_LEVELS.medium;
    const sections = nsfwSections();
    const base = [
        'You are a fandom expert writing an INTIMACY PROFILE of a fictional character for a creator making a roleplay bot.',
        'Ground every point in the canon personality, voice and values: how would THIS person behave in romance and intimacy with {{user}}? Avoid generic erotica tropes that would make them out of character. Prefer concrete, playable behaviour (what they say, how their voice changes, what they do with their hands, what they hold back).',
        `Intensity: ${L.rule}`,
        `Cover these sections, one entry in "sections" per line, in this order, using the Korean titles exactly:\n${sections.map((x, i) => `${i + 1}. ${x}`).join('\n')}`,
        caehGuide({ caehBase: vd.caehBase, caehCaution: vd.caehCaution }),
        NO_SHIP_RULE,
        'Explanations in natural Korean. Sample lines stay in the language and register the character uses in the chat (keep dialect, first person and how they address {{user}}).',
        pasteLangRule(vd),
        'If a "[Creator\'s request for this character]" block is present, treat it as the top priority for what to emphasise, and weave it into the relevant sections instead of answering it separately. If part of it would clash with the canon personality, follow it anyway but note the clash in "ooc_risks" so the creator can see the cost. List in "requests_applied" how you handled each request; leave it empty when no request was given.',
        'Set "confidence" by how much solid material you actually had (reference text, voice profile, well-known canon) — "low" when you are mostly extrapolating from a thin card. Put the reason in "confidence_note" as one short Korean sentence.',
        'Limits: canon_basis ≤ 6, each section body ≤ 4 sentences and ≤ 5 bullets, sample_lines ≤ 6, boundaries ≤ 6, ooc_risks ≤ 5, requests_applied ≤ 6, card_paste ≤ 1200 characters.',
    ].filter(Boolean).join('\n\n');
    const hard = [
        'JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
        '{"summary": "<2-3 sentences>", "canon_basis": ["<canon trait → how it shows in intimacy>"],',
        ' "sections": [{"title": "", "body": "", "bullets": ["..."]}],',
        ' "sample_lines": [{"situation": "<Korean>", "line": "<in-character line>"}],',
        ' "boundaries": ["<what this character will not do or say>"],',
        ' "ooc_risks": [{"risk": "<common out-of-character mistake>", "fix": "<how to keep it in character>"}],',
        ' "requests_applied": [{"request": "<the creator asked for this>", "how": "<how it was reflected, in Korean>"}],',
        ' "card_paste": "<compact block to add to the card (PASTE TEXT LANGUAGE rule)>",',
        ' "confidence": "high"|"medium"|"low", "confidence_note": "<1 short Korean sentence on why>"}',
    ].join('\n');
    return `${withCustom(base, 'nsfw')}\n\n${hard}`;
}

function sanitizeNsfw(r) {
    if (!r || typeof r !== 'object') return r;
    r.summary = stripShipping(r.summary);
    r.canon_basis = noShipList(r.canon_basis);
    r.boundaries = noShipList(r.boundaries);
    r.sections = arr(r.sections).filter(x => x && typeof x === 'object').map(x => ({ ...x, body: stripShipping(x.body), bullets: noShipList(x.bullets) }));
    r.sample_lines = arr(r.sample_lines).filter(x => x && !hasShip(`${x.situation} ${x.line}`));
    r.ooc_risks = arr(r.ooc_risks).filter(x => x && !hasShip(`${x.risk} ${x.fix}`));
    r.requests_applied = arr(r.requests_applied).filter(x => x && typeof x === 'object' && (x.request || x.how));
    return r;
}

async function saveNsfw(char, vd, profile) {
    vd.nsfwProfile = profile;
    await saveVoiceData(char, vd);
    renderNsfwProfile(profile);
}

async function runNsfwProfile() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const s = getSettings();
    if (!s.nsfwOn) { toastr.info('설정(톱니 버튼) → NSFW 프로필에서 먼저 켜 주세요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    await saveSourceFromUI(false);
    const vd = await loadVoiceData(char);
    readNamesFromUI(vd);
    const card = collectCard(char);

    running = true;
    updateRunState();
    try {
        const level = NSFW_LEVELS[s.nsfwLevel] ? s.nsfwLevel : 'medium';
        const n = vd.names || {};
        const vp = vd.voiceProfile?.profile;
        const req = String($id('nsfw_request')?.value ?? vd.nsfwRequest ?? '').trim();
        vd.nsfwRequest = req;
        const prompt = [
            `[Character] ${voiceName(char, vd)} / 日: ${n.ja || ''} / EN: ${n.en || ''} / KO: ${n.ko || ''}`,
            req ? `[Creator's request for this character — follow it unless it breaks the character]\n${truncate(req, 2000)}` : '',
            vp ? `[Voice & personality profile]\n${truncate(JSON.stringify({ speech: vp.speech?.ko_official || vp.speech?.ja, canon: vp.personality?.canon }, null, 1), 5000)}` : '',
            vd.refText ? `[Reference material]\n${truncate(vd.refText, 6000)}` : '',
            `[Character card]\n${truncate(card, 8000)}`,
            'Now output the JSON profile.',
        ].filter(Boolean).join('\n\n');
        const out = await requestJsonComplete({ system: nsfwSystem(vd, level), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '🔞 NSFW 프로필 정리 중…' });
        await saveNsfw(char, vd, { time: Date.now(), level, request: req, result: sanitizeNsfw(out) });
        setStatus('✅ NSFW 프로필 완성');
        toastr.success('NSFW 프로필을 만들었어요');
        setMinimized(false);
        scrollPanelTo($id('nsfw_card'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ NSFW 프로필 실패: ${e.message}`);
        btError(`NSFW 프로필 실패: ${e.message}`);
        if (e.message !== '중단됨') offerRetry('NSFW 프로필 다시 만들기', runNsfwProfile);
    } finally {
        running = false;
        updateRunState();
    }
}

/** Short reference block for the evaluation prompt. */
function nsfwEvalBlock(cd) {
    const s = getSettings();
    const p = cd?.nsfwProfile;
    if (!s.nsfwOn || !s.nsfwUseInEval || !p?.result) return '';
    const r = p.result;
    const req = cd?.nsfwRequest;
    const body = [
        r.confidence ? `Confidence: ${r.confidence}${r.confidence_note ? ` (${r.confidence_note})` : ''}` : '',
        req ? `Creator's NSFW request: ${truncate(req, 500)}` : '',
        r.summary,
        ...arr(r.sections).map(x => `- ${x.title}: ${x.body || ''}`),
        r.boundaries?.length ? `Boundaries: ${r.boundaries.join('; ')}` : '',
    ].filter(Boolean).join('\n');
    return `[Intimacy profile — for intimate scenes, judge in-character behaviour against it]\n${truncate(body, 3000)}`;
}

function nsfwCardHtml() {
    return `
      <section class="bt-card" id="bt_nsfw_card">
        ${cardHead('🔞', 'NSFW 프로필', '원작 성격·말투를 바탕으로, 이 캐릭터의 친밀한 장면 설정을 정리해요.')}
        <div id="bt_nsfw_off" class="bt-callout" style="display:none">${ico('lock')}<div class="bt-prose"><p>NSFW 프로필은 꺼져 있어요. 설정(톱니 버튼)에서 켤 수 있어요.</p></div></div>
        <div id="bt_nsfw_req_wrap">
          ${field('요청사항', '<textarea id="bt_nsfw_request" class="bt-input" rows="3" placeholder="이 캐릭터에 원하는 걸 적어주세요&#10;예) 주도권은 유저 쪽, 존댓말 유지&#10;예) 질투 많은 쪽으로, 애프터케어 꼼꼼하게"></textarea>', '이 캐릭터에만 적용돼요 · 캐릭터마다 따로 저장')}
        </div>
        <div class="bt-actions" id="bt_nsfw_actions">
          <button type="button" id="bt_nsfw_run" class="bt-btn bt-btn-primary bt-btn-wide">${ico('sparkles')}<span>NSFW 프로필 만들기</span></button>
          <button type="button" id="bt_nsfw_gate" class="bt-btn" style="display:none">${ico('gear')}<span>설정에서 켜기</span></button>
        </div>
        <p class="bt-note" id="bt_nsfw_meta"></p>
        <div id="bt_nsfw_view" class="bt-stack"></div>
      </section>`;
}

function nsfwSettingsCardHtml() {
    return `
      <section class="bt-card" id="bt_set_nsfw">
        ${cardHead('🔞', 'NSFW 프로필', '도구 탭의 말투·성격에서 캐릭터의 친밀한 장면 설정을 정리해요.')}
        <div class="bt-switches">
          ${toggle('nsfwon', '기능 켜기', '성인용 내용이 나와요')}
          ${toggle('nsfweval', '원작 평가에 NSFW 프로필도 참고', '친밀한 장면에서 캐릭터답게 굴었는지도 봐요')}
        </div>
        ${field('수위', `<select id="bt_nsfwlevel" class="bt-input">${Object.entries(NSFW_LEVELS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>`)}
        ${field('프로필 항목', `<textarea id="bt_nsfwsections" class="bt-input" rows="7" placeholder="${NSFW_DEFAULT_SECTIONS.join('&#10;')}"></textarea>`, '한 줄에 하나 · 비우면 기본값')}
        <div class="bt-actions">
          <button type="button" id="bt_nsfwsections_reset" class="bt-btn bt-btn-sm">${ico('rotate-left')}<span>기본 항목으로</span></button>
        </div>
        <p class="bt-note">프로필 지시문은 위 ‘프롬프트 지시문 → NSFW 프로필’에서 더할 수 있어요.</p>
      </section>`;
}

function renderNsfwProfile(p, req) {
    const view = $id('nsfw_view');
    if (!view) return;
    const s = getSettings();
    const on = !!s.nsfwOn;
    $id('nsfw_off').style.display = on ? 'none' : '';
    $id('nsfw_run').style.display = on ? '' : 'none';
    $id('nsfw_gate').style.display = on ? 'none' : '';
    $id('nsfw_req_wrap').style.display = on ? '' : 'none';
    if (req !== undefined) $id('nsfw_request').value = req || '';
    const meta = $id('nsfw_meta');
    if (!on) { view.innerHTML = ''; meta.textContent = ''; return; }
    meta.textContent = `수위: ${NSFW_LEVELS[s.nsfwLevel]?.label || NSFW_LEVELS.medium.label}${p?.time ? ` · ${new Date(p.time).toLocaleString()}` : ''}`;
    if (!p) {
        view.innerHTML = emptyState('sparkles', '아직 NSFW 프로필이 없어요.<br>만들기를 누르면 캐릭터의 친밀한 장면 설정을 정리해요.');
        return;
    }
    const r = p.result || {};
    const sections = arr(r.sections).map(x => `
        <article class="bt-vcard">
            <div class="bt-vcard-head"><h4>${escapeHtml(x.title || '')}</h4></div>
            ${x.body ? `<div class="bt-prose">${prose(x.body)}</div>` : ''}
            ${renderList(x.bullets)}
        </article>`).join('');
    const lines = arr(r.sample_lines).map(x => `<div class="bt-nsfw-line">${x.situation ? `<span>${escapeHtml(x.situation)}</span>` : ''}<blockquote class="bt-quote">${escapeHtml(x.line || '')}</blockquote></div>`).join('');
    const risks = arr(r.ooc_risks).map(x => `<li><b>${escapeHtml(x.risk || '')}</b>${x.fix ? `<div class="bt-muted">${escapeHtml(x.fix)}</div>` : ''}</li>`).join('');
    const applied = arr(r.requests_applied).map(x => `<li><b>${escapeHtml(x.request || '')}</b>${x.how ? `<div class="bt-muted">${escapeHtml(x.how)}</div>` : ''}</li>`).join('');
    view.innerHTML = `
        ${r.confidence ? `<div class="bt-nsfw-conf bt-conf-row-${escapeHtml(r.confidence)}">${ico('gauge-high')}<span class="bt-nsfw-conf-label">신뢰도</span>${confTag(r.confidence)}${r.confidence_note ? `<small>${escapeHtml(r.confidence_note)}</small>` : ''}</div>` : ''}
        ${applied ? `<article class="bt-vcard bt-nsfw-req-card"><div class="bt-vcard-head"><h4>${ico('list-check')} 요청사항 반영</h4></div><ul class="bt-list">${applied}</ul></article>` : (p.request ? `<div class="bt-nsfw-req-echo">${ico('quote-left')}<div><span class="bt-sub-label">이 프로필에 넣은 요청</span><p>${escapeHtml(truncate(p.request, 300))}</p></div></div>` : '')}
        ${r.summary ? `<div class="bt-summary bt-nsfw-summary">${ico('quote-left')}<div class="bt-prose">${prose(r.summary)}</div></div>` : ''}
        ${r.canon_basis?.length ? `<details class="bt-disclosure bt-disclosure-sm" open><summary><span>원작 성격에서 나오는 부분</span>${ico('chevron-down')}</summary>${renderList(r.canon_basis)}</details>` : ''}
        ${sections}
        ${lines ? `<details class="bt-disclosure bt-disclosure-sm"><summary><span>예시 대사 ${r.sample_lines.length}개</span>${ico('chevron-down')}</summary><div class="bt-stack">${lines}</div></details>` : ''}
        ${r.boundaries?.length ? `<article class="bt-vcard"><div class="bt-vcard-head"><h4>${ico('hand')} 하지 않는 것</h4></div>${renderList(r.boundaries, 'bt-list-dont')}</article>` : ''}
        ${risks ? `<article class="bt-vcard"><div class="bt-vcard-head"><h4>${ico('triangle-exclamation')} 흔한 캐붕</h4></div><ul class="bt-list">${risks}</ul></article>` : ''}
        ${r.card_paste ? `<article class="bt-vcard"><div class="bt-vcard-head"><h4>카드에 넣을 문장</h4></div>
            <div class="bt-paste-wrap"><pre class="bt-paste">${escapeHtml(r.card_paste)}</pre><span class="bt-paste-actions">${copyBtn('bt-nsfw-copy', 0)}${applyBtn('bt-nsfw-apply', 0)}</span></div></article>` : ''}
        <div class="bt-actions bt-actions-end">
            <button type="button" id="bt_nsfw_copyall" class="bt-btn bt-btn-sm">${ico('clipboard')}<span>전체 복사</span></button>
            <button type="button" id="bt_nsfw_del" class="bt-btn bt-btn-sm bt-btn-danger">${ico('trash')}<span>지우기</span></button>
        </div>`;
    view.querySelector('.bt-nsfw-copy')?.addEventListener('click', () => copyText(r.card_paste || ''));
    view.querySelector('.bt-nsfw-apply')?.addEventListener('click', () => openApplyDialog({ field: 'description', text: r.card_paste || '', reason: 'NSFW 프로필' }));
    $id('nsfw_copyall')?.addEventListener('click', () => copyText([
        `# NSFW 프로필 — ${$id('charname')?.textContent || ''}`,
        r.confidence ? `(${CONF_LABEL[r.confidence] || r.confidence}${r.confidence_note ? ` · ${r.confidence_note}` : ''})` : '',
        p.request ? `\n## 요청사항\n${p.request}` : '',
        r.requests_applied?.length ? `\n## 요청사항 반영\n${r.requests_applied.map(x => `- ${x.request || ''}: ${x.how || ''}`).join('\n')}` : '',
        r.summary || '',
        ...arr(r.sections).map(x => `\n## ${x.title}\n${x.body || ''}${arr(x.bullets).map(b => `\n- ${b}`).join('')}`),
        r.sample_lines?.length ? `\n## 예시 대사\n${r.sample_lines.map(x => `- (${x.situation || ''}) ${x.line || ''}`).join('\n')}` : '',
        r.boundaries?.length ? `\n## 하지 않는 것\n${r.boundaries.map(x => `- ${x}`).join('\n')}` : '',
        r.card_paste ? `\n## 카드에 넣을 문장\n${r.card_paste}` : '',
    ].join('\n')));
    $id('nsfw_del')?.addEventListener('click', async () => {
        const char = getCurrentCharacter();
        if (!char) return;
        const vd = await loadVoiceData(char);
        await saveNsfw(char, vd, null);
        toastr.info('NSFW 프로필을 지웠어요');
    });
}

function bindNsfwUI() {
    const s = getSettings();
    const refresh = async () => {
        const ch = getCurrentCharacter();
        const vd = ch ? await loadVoiceData(ch) : null;
        renderNsfwProfile(vd?.nsfwProfile || null, vd?.nsfwRequest || '');
        fillBuildMust(); // v4.14.0: the NSFW tick in 봇 만들기 shows only while NSFW is on
    };
    const on = $id('nsfwon');
    on.checked = !!s.nsfwOn;
    on.addEventListener('change', async () => {
        if (on.checked) {
            const c = ctx();
            if (c.callGenericPopup) {
                const r = await c.callGenericPopup('NSFW 프로필 기능을 켤까요? 캐릭터의 친밀한 장면 설정을 정리해요.', c.POPUP_TYPE.CONFIRM);
                if (r !== c.POPUP_RESULT.AFFIRMATIVE && r !== true && r !== 1) { on.checked = false; return; }
            }
        }
        s.nsfwOn = on.checked;
        saveSettings();
        refresh();
    });
    const ev = $id('nsfweval');
    ev.checked = !!s.nsfwUseInEval;
    ev.addEventListener('change', () => { s.nsfwUseInEval = ev.checked; saveSettings(); });
    const lv = $id('nsfwlevel');
    lv.value = NSFW_LEVELS[s.nsfwLevel] ? s.nsfwLevel : 'medium';
    lv.addEventListener('change', () => { s.nsfwLevel = lv.value; saveSettings(); refresh(); });
    const sec = $id('nsfwsections');
    sec.value = s.nsfwSections || '';
    sec.addEventListener('input', () => { s.nsfwSections = sec.value; saveSettings(); });
    $id('nsfwsections_reset').addEventListener('click', () => { s.nsfwSections = ''; sec.value = ''; saveSettings(); toastr.info('기본 항목으로 돌렸어요'); });
    const rq = $id('nsfw_request');
    rq.addEventListener('change', async () => {
        const ch = getCurrentCharacter();
        if (!ch) return;
        const vd = await loadVoiceData(ch);
        vd.nsfwRequest = rq.value.trim();
        await saveVoiceData(ch, vd);
    });
    $id('nsfw_run').addEventListener('click', runNsfwProfile);
    $id('nsfw_gate').addEventListener('click', () => { switchTab('settings'); scrollPanelTo($id('set_nsfw')); });
}

// ---------------------------------------------------------------------------
// 카드 전체 검사·고치기 (v4.12.0): every card field, the advanced definitions and the character's own
// lorebooks are checked TOGETHER against one fixed checklist; the extension computes the scores from
// the verdicts (not a felt number). Then the parts the creator picks are rewritten together, so
// content can move between them without being repeated, and every change is applied with a backup.
// ---------------------------------------------------------------------------

/** Card fields in the order SillyTavern's editor shows them. [key, label, how often it is sent] */
const WHOLE_FIELDS = [
    ['description', 'Description', 'perm'],
    ['personality', 'Personality', 'perm'],
    ['scenario', 'Scenario', 'perm'],
    ['first_mes', '첫 메시지', 'once'],
    ['mes_example', '예시 대사', 'fade'],
    ['system_prompt', '메인 프롬프트 덮어쓰기', 'perm'],
    ['post_history', 'Post-History 지시', 'perm'],
    ['char_note', 'Character Note', 'perm'],
];

/** What belongs in each part (SillyTavern card-writing practice). Shown to the reviewer as ROLE. */
const WHOLE_ROLES = {
    description: 'who the character is: identity, look, background, relationships, and how the traits show in scenes',
    personality: 'a short summary of personality and voice; it is sent next to Description, so it must not repeat it',
    scenario: 'the situation and setting the chat starts from',
    first_mes: 'the opening scene: starts in the middle of a concrete situation, ends on something {{user}} can react to, never acts or speaks for {{user}}',
    mes_example: '2-3 distinct example exchanges that show voice, rhythm and actions',
    system_prompt: 'main prompt override: how the model should narrate and format (it REPLACES the preset main prompt)',
    post_history: 'post-history instructions: a few short rules the model must not forget, sent last every turn',
    char_note: "Character's Note: a short reminder inserted near the end of the chat",
    creator_notes: 'notes for people who use the card; never sent to the model',
    lore: 'lorebook entry: keyword entries hold situational info (a place, event, side character, item) needed only when the keyword appears; constant entries are sent every turn like Description',
};

/** The fixed checklist every part is graded on. [id, Korean label, weight, check for the reviewer] */
const WHOLE_CHECKS = [
    ['role', '이 칸에 맞는 내용', 2, 'Holds only what belongs in this part (see its ROLE) and nothing that belongs in another part.'],
    ['canon', '원작·기준표와 맞음', 3, 'Agrees with the reference, the criteria sheet and the creator\'s direction and note; no contradiction.'],
    ['play', '장면에서 쓸 수 있게 씀', 2, 'Written as playable behavior, voice and cues the model can act out, not as a list of wiki facts.'],
    ['fun', '재미 장치·스타일', 2, 'Uses the creator\'s fun style (or the fun principles): directorial cues, visible beats, hooks, gaps, running bits.'],
    ['clean', '겹침·충돌 없음', 2, 'Does not repeat or contradict another part; prohibitions come with what to do instead.'],
];
const WHOLE_VERDICT = { pass: 1, partial: 0.5, fail: 0 };
const WHOLE_VERDICT_LABEL = { pass: '통과', partial: '부분', fail: '실패', na: '해당 없음' };
const WHOLE_CROSS_LABEL = { overlap: '겹침', conflict: '충돌', misplaced: '자리 틀림', missing: '빠짐' };
/** Fun checks used when the creator saved no proven style. */
const WHOLE_FUN_DEFAULT = [
    '성격이 장면에서 어떻게 보이는지 알려 주는 연출 지시가 있다',
    '기분·모드가 바뀌는 순간이 몸짓 같은 눈에 보이는 신호로 정해져 있다',
    '금지문에는 대신 할 행동이 붙어 있다',
    '호칭·별명·반복 개그처럼 관계를 보여 주는 작은 장치가 있다',
    '아껴 두는 시그니처 대사나 행동이 있다',
    '숨기는 속마음과 그게 몸으로 새는 방식이 있다',
    '첫 메시지가 구체적인 상황 한가운데서 시작해 유저가 반응할 거리로 끝난다',
];
// lorebook text sent to the reviewer (constant entries first), original text per rewrite call, rewrite calls at most
const WHOLE_LORE_CHARS = 14000;
const WHOLE_BUNDLE_CHARS = 9000;
const WHOLE_MAX_BUNDLES = 3;

let wholeState = { parts: [], check: null, fixes: null };

/** The fun rules the card is graded on: the creator's saved style, else the defaults. */
function wholeFunRules() {
    const ref = String(getSettings().funReference || '');
    const fromStyle = ref.split('\n').map(x => x.replace(/^\s*(?:[-*•·]|\d+[.)])\s*/, '').trim())
        .filter(x => x && !/^\(.*기준\)$/.test(x) && x.length >= 6).slice(0, 10);
    return fromStyle.length >= 3 ? { own: true, rules: fromStyle } : { own: false, rules: WHOLE_FUN_DEFAULT };
}

/** Every part of the card: fields, read-only creator notes, and the entries of the character's own lorebooks. */
async function gatherWholeParts(char) {
    const parts = [];
    for (const [key, label, cost] of WHOLE_FIELDS) {
        const text = rawCardValue(char, key);
        // an empty prompt override stays empty: filling it would replace the creator's preset prompt
        const editable = !!text.trim() || !['system_prompt', 'post_history'].includes(key);
        parts.push({ id: `f:${key}`, kind: 'field', field: key, label, text, cost, editable, role: WHOLE_ROLES[key] });
    }
    const notes = String(char?.data?.creator_notes ?? char?.creatorcomment ?? '').trim();
    if (notes) parts.push({ id: 'f:creator_notes', kind: 'notes', label: "Creator's Notes", text: notes, cost: 'none', editable: false, role: WHOLE_ROLES.creator_notes });
    let books = [];
    try { books = await getLinkedBooks(char); } catch (e) { console.warn(LOG, 'whole check: lorebooks not found', e); }
    for (const b of books.filter(x => ['char', 'extra', 'manual', 'embedded'].includes(x.kind))) {
        let list = [];
        try {
            list = b.kind === 'embedded'
                ? arr(char?.data?.character_book?.entries).map((e, i) => ({ uid: e.id ?? i, key: e.keys || [], content: e.content || '', comment: e.comment || e.name || '', constant: !!e.constant, disable: e.enabled === false }))
                : Object.values((await loadWorld(b.name))?.entries || {});
        } catch (e) { console.warn(LOG, 'whole check: lorebook load failed', b.name, e); continue; }
        for (const e of list) {
            if (e.disable || !String(e.content || '').trim()) continue;
            const keys = arr(e.key).map(String).filter(k => k.trim());
            parts.push({
                id: `l:${b.name}:${e.uid}`, kind: 'lore', book: b.name, uid: e.uid, keys, comment: String(e.comment || ''),
                label: `로어북: ${e.comment || keys.slice(0, 3).join(', ') || `#${e.uid}`}`,
                text: String(e.content), cost: e.constant ? 'lorec' : 'lorek', editable: !b.readonly, role: WHOLE_ROLES.lore,
            });
        }
    }
    return parts;
}

/** The lorebook parts that fit in one request: constant entries first. The rest are only named. */
function wholeLoreSplit(parts) {
    const lore = parts.filter(p => p.kind === 'lore').sort((a, b) => (a.cost === 'lorec' ? 0 : 1) - (b.cost === 'lorec' ? 0 : 1));
    const sent = [];
    const skipped = [];
    let used = 0;
    for (const p of lore) {
        const len = Math.min(p.text.length, 1500);
        if (used + len > WHOLE_LORE_CHARS) { skipped.push(p); continue; }
        used += len;
        sent.push(p);
    }
    return { sent, skipped };
}

function wholePartBlock(p, max = 4000) {
    const head = p.kind === 'lore'
        ? `### [${p.id}] ${p.label} (${p.cost === 'lorec' ? 'constant — sent every turn' : `keywords: ${p.keys.slice(0, 6).join(', ') || 'none'}`})`
        : `### [${p.id}] ${p.label}${p.editable ? '' : ' (read only)'}`;
    return `${head}\nROLE: ${p.role}\n${p.text.trim() ? truncate(p.text, max) : '(empty)'}`;
}

/**
 * Score of one part from its verdicts: pass 1, partial 0.5, fail 0, weighted by WHOLE_CHECKS.
 * "na" and unknown verdicts are left out. null when nothing was graded.
 */
function wholePartScore(verdicts) {
    let got = 0;
    let max = 0;
    for (const [id, , w] of WHOLE_CHECKS) {
        const v = verdicts?.[id];
        if (!(v in WHOLE_VERDICT)) continue;
        got += WHOLE_VERDICT[v] * w;
        max += w;
    }
    return max ? Math.round(got / max * 100) : null;
}

/**
 * Turns the reviewer's JSON into checked results. A deduction must quote the part (the quote has to
 * really be in it) or say the content is missing; otherwise it becomes "na", so a made-up quote can't
 * cost points. The card score weights parts by how often they are sent (every turn = 2, else 1).
 */
function wholeResult(parts, raw, funRules) {
    const byId = Object.fromEntries(parts.map(p => [p.id, p]));
    const rows = [];
    for (const r of arr(raw?.parts)) {
        const p = byId[String(r?.id || '')];
        if (!p || rows.some(x => x.id === p.id)) continue;
        const pool = quoteKey(p.text);
        const checks = WHOLE_CHECKS.map(([id, label, weight]) => {
            const c = arr(r.checks).find(x => x && String(x.c) === id) || {};
            let v = ['pass', 'partial', 'fail', 'na'].includes(c.v) ? c.v : 'na';
            const quote = String(c.quote || '').trim();
            const found = !!quote && quoteKey(quote).length >= 4 && pool.includes(quoteKey(quote));
            const missing = c.missing === true || c.missing === 'true';
            let dropped = false;
            if ((v === 'fail' || v === 'partial') && !found && !missing) { v = 'na'; dropped = true; }
            const bad = v === 'fail' || v === 'partial';
            return { id, label, weight, v, quote: bad && found ? truncate(quote, 200) : '', missing: bad && missing && !found, why: bad || dropped ? String(c.why || '') : '', dropped };
        });
        const verdicts = Object.fromEntries(checks.map(c => [c.id, c.v]));
        rows.push({ id: p.id, label: p.label, kind: p.kind, cost: p.cost, editable: p.editable, score: wholePartScore(verdicts), checks });
    }
    const graded = rows.filter(r => r.score !== null && r.kind !== 'notes');
    const wsum = graded.reduce((a, r) => a + (r.cost === 'perm' || r.cost === 'lorec' ? 2 : 1), 0);
    const overall = wsum ? Math.round(graded.reduce((a, r) => a + r.score * (r.cost === 'perm' || r.cost === 'lorec' ? 2 : 1), 0) / wsum) : null;
    const allText = quoteKey(parts.map(p => p.text).join('\n'));
    const fun = funRules.rules.map((rule, i) => {
        const f = arr(raw?.fun_rules).find(x => Number(x?.n) === i + 1) || {};
        let v = ['pass', 'partial', 'fail', 'na'].includes(f.v) ? f.v : 'na';
        const quote = String(f.quote || '').trim();
        const found = !!quote && quoteKey(quote).length >= 4 && allText.includes(quoteKey(quote));
        if (v === 'pass' && !found) v = 'na'; // a kept rule must be shown in the card
        return { n: i + 1, rule, v, quote: found ? truncate(quote, 200) : '', why: String(f.why || '') };
    });
    const funGraded = fun.filter(f => f.v in WHOLE_VERDICT);
    const funScore = funGraded.length ? Math.round(funGraded.reduce((a, f) => a + WHOLE_VERDICT[f.v], 0) / funGraded.length * 100) : null;
    const ids = new Set(parts.map(p => p.id));
    const cross = arr(raw?.cross).filter(x => x && WHOLE_CROSS_LABEL[x.type])
        .map(x => ({ type: x.type, parts: arr(x.parts).map(String).filter(id => ids.has(id)), detail: String(x.detail || ''), quote: String(x.quote || '') }))
        .filter(x => x.detail);
    const plan = arr(raw?.plan).filter(x => x && x.what)
        .map(x => ({ id: ids.has(String(x.id)) ? String(x.id) : 'new_lore', priority: ['high', 'medium', 'low'].includes(x.priority) ? x.priority : 'medium', what: String(x.what), why: String(x.why || ''), paste: String(x.paste || '') }))
        .sort((a, b) => ({ high: 0, medium: 1, low: 2 }[a.priority] - { high: 0, medium: 1, low: 2 }[b.priority]));
    return { summary: String(raw?.summary || ''), parts: rows, overall, fun, funScore, funOwn: funRules.own, cross, plan };
}

function wholeCheckSystem(cd, funRules) {
    return withCustom([
        'You are a senior roleplay-bot editor. You review a whole character card AT ONCE: every field, the advanced definitions and the character\'s lorebook entries, and how they work together.',
        'Each part is shown as "### [id] label" with its ROLE (what belongs in it).',
        `Grade EVERY part that has text on this fixed checklist (one verdict each: "pass" | "partial" | "fail" | "na"):\n${WHOLE_CHECKS.map(([id, , , check]) => `- ${id}: ${check}`).join('\n')}`,
        '"na" = the check does not apply to this part (e.g. canon for a pure formatting prompt). Read-only parts are graded too, but never planned for edits.',
        'EVIDENCE: for "fail" and "partial" copy in "quote" the exact words from THAT part that show the problem (short, unchanged). When the problem is something MISSING, set "missing": true and leave quote empty. A deduction without a real quote or "missing" is thrown away. "why" = one Korean line.',
        'KEEP PASSES SHORT: for "pass" and "na" leave quote and why empty.',
        `FUN RULES — grade the whole card on each numbered rule (pass = the card clearly does it: quote where; partial; fail; na):\n${funRules.rules.map((r, i) => `${i + 1}. ${r}`).join('\n')}`,
        'CROSS-PART PROBLEMS in "cross": "overlap" (the same content in two parts), "conflict" (parts disagree: voice, facts, rules), "misplaced" (content in the wrong part, e.g. a situational detail in Description that belongs in a keyword lorebook entry, or an every-turn rule hidden in a keyword entry), "missing" (something the card needs and no part has). Name the part ids.',
        'PLAN: the edits that would improve the card most, most important first (at most 10). "id" = the part to change, or "new_lore" for a new keyword entry. For an EMPTY prompt override (main prompt / post-history), do not plan to fill it; you may give a "paste" the creator can add themselves. Never plan edits to read-only parts.',
        'Grade against the creator\'s direction first, then the reference. The creator\'s note (AU) is correct by definition.',
        funGuard(cd),
        pasteLangRule(cd, { keys: true }),
        NO_SHIP_RULE,
        'Human-readable strings in natural Korean. JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object:',
        '{"summary": "<2-3 Korean sentences>", "parts": [{"id": "<part id>", "checks": [{"c": "role|canon|play|fun|clean", "v": "pass|partial|fail|na", "quote": "", "missing": false, "why": ""}]}], "fun_rules": [{"n": 1, "v": "pass|partial|fail|na", "quote": "", "why": ""}], "cross": [{"type": "overlap|conflict|misplaced|missing", "parts": ["<id>"], "detail": "<Korean>", "quote": ""}], "plan": [{"id": "<part id or new_lore>", "priority": "high|medium|low", "what": "<Korean: what to change>", "why": "<Korean>", "paste": ""}]}',
    ].filter(Boolean).join('\n'), 'doctor');
}

async function runWholeCheck() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const s = getSettings();
    running = true;
    stopRequested = false;
    updateRunState();
    try {
        setStatus('🧩 카드 칸과 로어북을 모으는 중…');
        const parts = await gatherWholeParts(char);
        const cd = await loadCharData(char);
        const funRules = wholeFunRules();
        const { sent, skipped } = wholeLoreSplit(parts);
        const shown = [...parts.filter(p => p.kind !== 'lore' && p.text.trim()), ...sent];
        if (!shown.length) throw new Error('검사할 카드 내용이 없어요');
        const items = critItems(cd).filter(x => x.src === 'canon' || x.src === 'custom');
        const prompt = [
            String(cd.refText || '').trim() ? `[Reference material]\n${truncate(cd.refText, 8000)}` : '[No reference material — judge canon only from the creator\'s direction and the card]',
            String(cd.authorNote || '').trim() ? `[Creator's note — intentional AU changes]\n${cd.authorNote}` : '',
            items.length ? `[Criteria sheet for this character]\n${items.map(x => `- ${x.text}`).join('\n')}` : '',
            timePointBlock(cd),
            `[The card — ${shown.length} parts]\n${shown.map(p => wholePartBlock(p)).join('\n\n')}`,
            skipped.length ? `[Lorebook entries not shown (too many): ${skipped.map(p => p.label.replace(/^로어북: /, '')).slice(0, 40).join(', ')}]` : '',
            'Now output the JSON.',
        ].filter(Boolean).join('\n\n');
        const raw = await requestJsonComplete({ system: wholeCheckSystem(cd, funRules), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '🧩 카드 전체 검사 중…', expect: ['parts'] });
        const result = { ...wholeResult(parts, raw, funRules), time: Date.now(), skipped: skipped.length };
        if (!result.parts.length) throw new Error('AI가 칸을 하나도 채점하지 않았어요. 다시 검사하거나 평가용 연결을 다른 모델로 바꿔 주세요.');
        wholeState = { parts, check: result, fixes: null };
        const cd2 = await loadCharData(char);
        cd2.wholeCheck = result;
        await saveCharData(char, cd2);
        renderWholeCheck();
        setStatus(`✅ 카드 전체 검사 완료 — 카드 ${pctText(result.overall)} · 재미 ${pctText(result.funScore)}`);
        setMinimized(false);
        scrollPanelTo($id('whole_result'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 카드 전체 검사 실패: ${e.message}`);
        btError(`카드 전체 검사 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

/** Splits the picked parts into rewrite calls of at most WHOLE_BUNDLE_CHARS original text, in card order. */
function wholeBundles(picked) {
    const out = [];
    let cur = [];
    let size = 0;
    for (const p of picked) {
        const len = Math.max(p.text.length, 200);
        if (cur.length && size + len > WHOLE_BUNDLE_CHARS) { out.push(cur); cur = []; size = 0; }
        cur.push(p);
        size += len;
    }
    if (cur.length) out.push(cur);
    return out;
}

function wholeFixSystem(cd) {
    return withCustom([
        'You are a senior roleplay-bot editor. Rewrite the parts listed under [Parts to rewrite] TOGETHER, using the review and the plan, so the whole card plays better.',
        'Write the FULL new text of every part you were asked to rewrite (not a diff). You may move content between those parts so each holds only what its ROLE says; content must not be repeated across parts.',
        'Content that belongs in a keyword lorebook entry may go to "new_lore" (name, 1-5 trigger keywords, content). Content must never be lost: what you take out of a part goes to another listed part or to new_lore, unless it is a pure duplicate of another part.',
        'For a lorebook part you may also give better trigger "keys" (keep the working ones). Do not output parts that are not in the list. Do not invent new parts other than new_lore.',
        'Keep each part\'s own format (prose, lists, brackets, headers). Keep every macro ({{char}}, {{user}}, {{random}}…). Keep quoted spoken lines word for word unless the plan says to change them.',
        'Fix what the review found; keep what passed. Protected parts stay as they are.',
        'For lorebook entries you think should be deleted, do not output them; list them in "remove" with a Korean reason (the creator deletes them by hand).',
        funGuard(cd),
        pasteLangRule(cd, { keys: true }),
        NO_SHIP_RULE,
        'Explanations in natural Korean. JSON rules: straight double quotes, escape " and newlines inside strings, no trailing commas. Output ONE JSON object:',
        '{"parts": [{"id": "<part id>", "text": "<full new text>", "keys": ["<only for lorebook parts, optional>"], "changes": ["<Korean: what changed and why, short>"]}], "new_lore": [{"name": "", "keys": [""], "content": "", "why": "<Korean>"}], "remove": [{"id": "<lorebook part id>", "why": "<Korean>"}]}',
    ].filter(Boolean).join('\n'), 'doctor');
}

/** Checks a rewritten part with the token diet's 0-token checks (macros, persona name, names, changed lines). */
function wholeFixChecks(orig, text, { names = [], persona = '' } = {}) {
    // before/after are set so dietChecks' "not shorter" warning never fires: a rewrite may grow
    return dietChecks(orig, { compressed: text, lore: [], before: 1, after: 0 }, { quotesKept: true, names, persona });
}

async function runWholeFix() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const check = wholeState.check;
    if (!check) { toastr.warning('먼저 카드 전체 검사를 해 주세요'); return; }
    const ids = [...document.querySelectorAll('#bt_panel .bt-whole-pick:checked')].map(x => x.value);
    const parts = await gatherWholeParts(char);
    const picked = parts.filter(p => ids.includes(p.id) && p.editable);
    if (!picked.length) { toastr.warning('고칠 칸을 골라주세요'); return; }
    const bundles = wholeBundles(picked);
    if (bundles.length > WHOLE_MAX_BUNDLES) { toastr.warning(`한 번에 고치기엔 너무 많아요. 칸을 줄여서 골라 주세요 (글자 수 기준 ${WHOLE_MAX_BUNDLES}묶음까지).`); return; }
    const s = getSettings();
    const cd = await loadCharData(char);
    running = true;
    stopRequested = false;
    updateRunState();
    const c0 = ctx();
    const userName = String(c0.name1 || '').trim();
    const charName = String(c0.name2 || '').trim();
    const names = dietKnownNames(parts, userName);
    const persona = [...userName].length >= 2 && userName !== charName && !/^\{\{user\}\}$/i.test(userName) && !names.includes(userName) ? userName : '';
    const fixes = { parts: [], newLore: [], remove: [], errors: [] };
    try {
        for (const [i, bundle] of bundles.entries()) {
            if (stopRequested) break;
            const inBundle = new Set(bundle.map(p => p.id));
            const review = check.parts.filter(r => inBundle.has(r.id)).map(r => `- [${r.id}] ${r.label}: ${r.checks.filter(c => c.v === 'fail' || c.v === 'partial').map(c => `${c.label} ${WHOLE_VERDICT_LABEL[c.v]}${c.why ? ` (${c.why})` : ''}${c.quote ? ` "${c.quote}"` : ''}`).join(' / ') || '통과'}`).join('\n');
            const cross = check.cross.filter(x => x.parts.some(id => inBundle.has(id))).map(x => `- ${WHOLE_CROSS_LABEL[x.type]} [${x.parts.join(', ')}]: ${x.detail}`).join('\n');
            const plan = check.plan.filter(x => inBundle.has(x.id) || x.id === 'new_lore').map(x => `- (${x.priority}) [${x.id}] ${x.what}${x.why ? ` — ${x.why}` : ''}`).join('\n');
            const others = parts.filter(p => !inBundle.has(p.id) && p.text.trim() && (p.kind !== 'lore' || p.cost === 'lorec'));
            const prompt = [
                String(cd.refText || '').trim() ? `[Reference material (excerpt)]\n${truncate(cd.refText, 5000)}` : '',
                String(cd.authorNote || '').trim() ? `[Creator's note — intentional AU changes]\n${cd.authorNote}` : '',
                `[Review of these parts]\n${review}`,
                cross ? `[Problems between parts]\n${cross}` : '',
                plan ? `[Plan]\n${plan}` : '',
                others.length ? `[Other parts of the card — context only, do not output them]\n${others.map(p => wholePartBlock(p, 1200)).join('\n\n')}` : '',
                `[Parts to rewrite]\n${bundle.map(p => wholePartBlock(p, 20000)).join('\n\n')}`,
                'Now output the JSON.',
            ].filter(Boolean).join('\n\n');
            try {
                const raw = await requestJsonComplete({ system: wholeFixSystem(cd), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: `🧩 (${i + 1}/${bundles.length}) 카드 칸 함께 고치는 중…`, expect: ['parts'] });
                for (const r of arr(raw?.parts)) {
                    const p = bundle.find(x => x.id === String(r?.id || ''));
                    if (!p || fixes.parts.some(x => x.id === p.id)) continue;
                    const text = userNameToMacro(String(r.text ?? ''), char).text;
                    if (!text.trim()) continue;
                    const keys = p.kind === 'lore' ? arr(r.keys).map(k => String(k).trim()).filter(Boolean).slice(0, 12) : [];
                    fixes.parts.push({
                        id: p.id, part: p, text, keys: keys.length && keys.join('\u0000') !== p.keys.join('\u0000') ? keys : [],
                        changes: arr(r.changes).map(String).filter(Boolean).slice(0, 6),
                        before: await countTokens(p.text), after: await countTokens(text),
                        checks: wholeFixChecks(p.text, text, { names, persona }),
                    });
                }
                for (const e of arr(raw?.new_lore)) {
                    const content = userNameToMacro(String(e?.content || ''), char).text.trim();
                    const keys = arr(e?.keys).map(k => String(k).trim()).filter(Boolean).slice(0, 8);
                    if (content && keys.length) fixes.newLore.push({ name: String(e.name || keys[0]), keys, content, why: String(e.why || '') });
                }
                for (const x of arr(raw?.remove)) {
                    const p = parts.find(q => q.id === String(x?.id || '') && q.kind === 'lore');
                    if (p && !fixes.remove.some(y => y.id === p.id)) fixes.remove.push({ id: p.id, label: p.label, why: String(x.why || '') });
                }
            } catch (e) {
                if (e.message === '중단됨') throw e;
                fixes.errors.push(`${bundle.map(p => p.label).join(', ')}: ${e.message}`);
            }
            wholeState.fixes = fixes;
            renderWholeFixes();
        }
        setStatus(`${stopRequested ? '⏹ 카드 함께 고치기 중단' : '✅ 카드 함께 고치기 완료'} — 칸 ${fixes.parts.length}개${fixes.newLore.length ? ` · 새 로어북 ${fixes.newLore.length}개` : ''}. 확인 후 적용하세요`);
        setMinimized(false);
        scrollPanelTo($id('whole_fixes'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 카드 함께 고치기 실패: ${e.message}`);
        btError(`카드 함께 고치기 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

/** Replaces a lorebook entry's keys (undoable from the apply log). */
async function applyLoreKeySet(part, keys) {
    const char = getCurrentCharacter();
    const data = await loadWorld(part.book);
    const e = data?.entries?.[part.uid];
    if (!e) throw new Error('로어북 항목을 찾지 못했어요');
    const before = [...arr(e.key)];
    e.key = [...keys];
    await saveWorld(part.book, data);
    try { ctx().reloadWorldInfoEditor?.(part.book, true); } catch { /* optional */ }
    await logApply(char, { kind: 'lore-keys', label: `로어북 키워드: ${part.label.replace(/^로어북: /, '')} (함께 고치기)`, world: part.book, uid: part.uid, before, after: e.key });
}

/** Applies one rewritten part. ask=false skips the per-item confirm (used by "apply all"). */
async function applyWholePart(fx, { ask = true } = {}) {
    const p = fx.part;
    const note = [fx.changes.join(' / '), dietCheckNote(fx)].filter(Boolean).join('\n');
    const ok = p.kind === 'lore'
        ? await applyReplace({ kind: 'lore', world: p.book, uid: p.uid, label: p.label }, fx.text, { tag: '함께 고치기', noun: '고친 내용', note, ask })
        : await applyReplace({ kind: 'field', field: p.field, label: p.label }, fx.text, { tag: '함께 고치기', noun: '고친 내용', note, ask });
    if (ok && p.kind === 'lore' && fx.keys.length) {
        try { await applyLoreKeySet(p, fx.keys); } catch (e) { btError(`키워드 적용 실패: ${e.message}`); }
    }
    if (ok) fx.applied = true;
    return !!ok;
}

async function applyWholeNewLore(nl) {
    const char = getCurrentCharacter();
    const world = await resolveCharWorld(char);
    if (!world) { toastr.warning('이 캐릭터에 연결된 로어북이 없어요. 캐릭터 편집 화면의 🌐 버튼으로 연결한 뒤 다시 적용하세요.'); return false; }
    try {
        const uid = await addLoreEntry(world, { comment: nl.name, keys: nl.keys, content: nl.content });
        await logApply(char, { kind: 'lore', label: `로어북: ${nl.name} (함께 고치기)`, world, uid, after: nl.content });
        nl.applied = true;
        toastr.success(`“${world}” 로어북에 새 항목을 추가했어요`);
        return true;
    } catch (e) { btError(`로어북 항목 추가 실패: ${e.message}`); return false; }
}

async function applyWholeAll() {
    const fx = wholeState.fixes;
    if (!fx || running) return;
    const todo = fx.parts.filter(x => !x.applied);
    const lore = fx.newLore.filter(x => !x.applied);
    if (!todo.length && !lore.length) { toastr.info('적용할 게 남아 있지 않아요'); return; }
    const c = ctx();
    if (c.callGenericPopup) {
        const list = [...todo.map(x => x.part.label), ...lore.map(x => `새 로어북: ${x.name}`)];
        const res = await c.callGenericPopup(`<h3>한꺼번에 적용할까요?</h3><p>${list.map(escapeHtml).join('<br>')}</p><p>모두 백업돼서 적용 기록에서 하나씩 되돌릴 수 있어요.</p>`, c.POPUP_TYPE.CONFIRM, '', { okButton: '모두 적용', cancelButton: '취소' });
        if (res !== c.POPUP_RESULT.AFFIRMATIVE && res !== true && res !== 1) return;
    }
    let n = 0;
    for (const x of todo) if (await applyWholePart(x, { ask: false })) n++;
    for (const x of lore) if (await applyWholeNewLore(x)) n++;
    renderWholeFixes();
    if (n) { toastr.success(`${n}개를 적용했어요. A/B 비교로 실제 롤플이 나아졌는지 확인해 보세요.`); runDoctorLocal(true); }
}

// --- UI ---

function wholeCardHtml() {
    return `
      <section class="bt-card" id="bt_whole_card">
        ${cardHead('Whole card', '카드 전체 검사·고치기', 'Description·Personality·Scenario·첫 메시지·예시 대사·고급 정의(메인 프롬프트·Post-History·Character Note)와 이 캐릭터의 로어북을 한 번에 같이 봐요. 칸마다 정해진 체크리스트로 판정하고, 점수는 확장이 판정으로 계산해요.')}
        <div class="bt-actions">
          <button type="button" id="bt_whole_run" class="bt-btn bt-btn-primary bt-btn-wide">${ico('layer-group')}<span>카드 전체 검사</span></button>
        </div>
        <p class="bt-note">AI 1번. 카드와 로어북을 통째로 보내서 다른 진단보다 오래 걸리고 비용이 더 들어요. 재미 점수는 재미 분석에서 저장한 <b>기준 스타일</b>이 있으면 그 규칙으로 매겨요.</p>
      </section>
      <div id="bt_whole_result" class="bt-result"></div>
      <div id="bt_whole_fixes" class="bt-result"></div>`;
}

const wholeVerdictTag = (v) => `<span class="bt-tag bt-whole-v bt-whole-v-${v}">${WHOLE_VERDICT_LABEL[v] || v}</span>`;

function renderWholeCheck() {
    const el = $id('whole_result');
    if (!el) return;
    const r = wholeState.check;
    if (!r) { el.innerHTML = ''; return; }
    const partsById = Object.fromEntries(wholeState.parts.map(p => [p.id, p]));
    const labelOf = (id) => partsById[id]?.label || (id === 'new_lore' ? '새 로어북 항목' : id);
    const rows = r.parts.map(p => {
        const bad = p.checks.filter(c => c.v === 'fail' || c.v === 'partial');
        const canFix = p.editable && partsById[p.id];
        return `
        <details class="bt-whole-part"${bad.length ? ' open' : ''}>
          <summary>
            ${canFix ? `<label class="bt-fixcheck bt-whole-pickwrap"><input type="checkbox" class="bt-whole-pick" value="${escapeHtml(p.id)}" ${bad.length ? 'checked' : ''}><span class="bt-checkmark" aria-hidden="true"></span></label>` : `<span class="bt-tag" title="읽기 전용이라 고치지 않아요">${ico('lock')}</span>`}
            <span class="bt-whole-name">${escapeHtml(p.label)}</span>
            <span class="bt-whole-score">${p.score === null ? '—' : `${p.score}%`}</span>
          </summary>
          <ul class="bt-whole-checks">${p.checks.map(c => `
            <li>${wholeVerdictTag(c.v)}<span class="bt-whole-clabel">${escapeHtml(c.label)}</span>
              ${c.why ? `<span class="bt-whole-why">${escapeHtml(c.why)}</span>` : ''}
              ${c.quote ? `<q class="bt-whole-quote">${escapeHtml(c.quote)}</q>` : c.missing ? '<span class="bt-muted">(빠진 내용)</span>' : ''}
              ${c.dropped ? '<span class="bt-muted">(근거 인용이 카드에 없어서 감점하지 않았어요)</span>' : ''}
            </li>`).join('')}</ul>
        </details>`;
    }).join('');
    // empty fields have no row; the ones the plan wants filled can still be picked
    const empties = [...new Set(r.plan.map(x => x.id))]
        .filter(id => !r.parts.some(p => p.id === id) && partsById[id]?.kind === 'field' && partsById[id].editable && !partsById[id].text.trim());
    const emptyPick = empties.length ? `<div class="bt-whole-empty">${empties.map(id => `<label class="bt-fixcheck"><input type="checkbox" class="bt-whole-pick" value="${escapeHtml(id)}" checked><span class="bt-checkmark" aria-hidden="true"></span><span>빈 칸 채우기: ${escapeHtml(partsById[id].label)}</span></label>`).join('')}</div>` : '';
    const cross = r.cross.map(x => `<li><span class="bt-tag">${WHOLE_CROSS_LABEL[x.type]}</span> ${escapeHtml(x.detail)}${x.parts.length ? ` <small class="bt-muted">${x.parts.map(id => escapeHtml(labelOf(id))).join(' · ')}</small>` : ''}</li>`).join('');
    const plan = r.plan.map((x, i) => `
        <article class="bt-issue bt-sev-line-${x.priority === 'high' ? 'high' : x.priority === 'low' ? 'low' : 'medium'}">
          <div class="bt-issue-head">${sevTag(x.priority)}<span class="bt-issue-cat">${escapeHtml(labelOf(x.id))}</span></div>
          <div class="bt-fixwhat">${escapeHtml(x.what)}</div>
          ${x.why ? `<div class="bt-prose bt-muted">${prose(x.why)}</div>` : ''}
          ${x.paste ? `<div class="bt-paste-wrap"><pre class="bt-paste">${escapeHtml(x.paste)}</pre><span class="bt-paste-actions"><button type="button" class="bt-btn bt-btn-sm bt-whole-plancopy" data-i="${i}">${ico('copy')}<span>복사</span></button></span></div>` : ''}
        </article>`).join('');
    const fun = r.fun.map(f => `<li>${wholeVerdictTag(f.v)}<span>${escapeHtml(f.rule)}</span>${f.quote ? `<q class="bt-whole-quote">${escapeHtml(f.quote)}</q>` : ''}${f.why ? `<span class="bt-whole-why">${escapeHtml(f.why)}</span>` : ''}</li>`).join('');
    el.innerHTML = `
      <section class="bt-card">
        ${cardHead('Result', '카드 전체 검사 결과', `${new Date(r.time).toLocaleString()}${r.skipped ? ` · 로어북 항목 ${r.skipped}개는 너무 많아서 이름만 보냈어요` : ''}`)}
        <div class="bt-whole-hero">
          <div><span class="bt-whole-big">${pctText(r.overall)}</span><small>카드 점수 · 매번 들어가는 칸은 2배로 셈</small></div>
          <div><span class="bt-whole-big">${pctText(r.funScore)}</span><small>재미 · ${r.funOwn ? '내 기준 스타일 규칙' : '공통 재미 원칙'}</small></div>
        </div>
        ${r.summary ? `<div class="bt-prose">${prose(r.summary)}</div>` : ''}
        <h4 class="bt-whole-h">칸별 판정 <small class="bt-muted">체크한 칸을 아래에서 함께 고쳐요</small></h4>
        <div class="bt-whole-parts">${rows}</div>
        ${emptyPick}
        ${cross ? `<h4 class="bt-whole-h">칸끼리 문제</h4><ul class="bt-list bt-whole-cross">${cross}</ul>` : ''}
        <details class="bt-whole-fun"><summary>재미 규칙별 판정</summary><ul class="bt-whole-checks">${fun}</ul></details>
        ${plan ? `<h4 class="bt-whole-h">고칠 목록 <small class="bt-muted">급한 순서</small></h4><div class="bt-stack">${plan}</div>` : ''}
        <div class="bt-actions">
          <button type="button" id="bt_whole_fix" class="bt-btn bt-btn-primary bt-btn-wide">${ico('wand-magic-sparkles')}<span>체크한 칸 함께 고치기</span></button>
        </div>
        <p class="bt-note">AI 1~${WHOLE_MAX_BUNDLES}번. 비어 있는 메인 프롬프트·Post-History는 새로 만들지 않아요. 로어북 항목 삭제는 제안만 해요.</p>
      </section>`;
    // ticking the box must not open or close the details row around it
    el.querySelectorAll('.bt-whole-pickwrap').forEach(l => l.addEventListener('click', (e) => e.stopPropagation()));
    el.querySelectorAll('.bt-whole-plancopy').forEach(b => b.addEventListener('click', () => copyText(r.plan[Number(b.dataset.i)]?.paste || '')));
    $id('whole_fix')?.addEventListener('click', runWholeFix);
    $id('whole_fix')?.classList.toggle('disabled', running);
}

function renderWholeFixes() {
    const el = $id('whole_fixes');
    if (!el) return;
    const fx = wholeState.fixes;
    if (!fx) { el.innerHTML = ''; return; }
    const partHtml = fx.parts.map((x, i) => `
      <article class="bt-issue bt-whole-fix">
        <div class="bt-issue-head"><span class="bt-issue-cat">${escapeHtml(x.part.label)}</span><span class="bt-muted">${x.before.toLocaleString()} → ${x.after.toLocaleString()} 토큰</span></div>
        ${x.changes.length ? renderList(x.changes) : ''}
        ${x.keys.length ? `<div class="bt-lore-keys">${x.keys.map(k => `<span class="bt-tag">${escapeHtml(k)}</span>`).join('')}</div>` : ''}
        ${x.checks.length ? `<p class="bt-apply-warn">${ico('triangle-exclamation')} ${escapeHtml(x.checks.join(' / '))}</p>` : ''}
        <details><summary>고친 전체 내용 보기</summary><pre class="bt-paste">${escapeHtml(x.text)}</pre><details><summary>원래 내용</summary><pre class="bt-paste bt-muted">${escapeHtml(x.part.text)}</pre></details></details>
        <div class="bt-actions">
          <button type="button" class="bt-btn bt-btn-sm bt-whole-copy" data-i="${i}">${ico('copy')}<span>복사</span></button>
          ${x.part.editable ? `<button type="button" class="bt-btn bt-btn-sm bt-btn-primary bt-whole-apply ${x.applied ? 'disabled' : ''}" data-i="${i}">${ico('file-import')}<span>${x.applied ? '적용됨' : '적용'}</span></button>` : ''}
        </div>
      </article>`).join('');
    const loreHtml = fx.newLore.map((x, i) => `
      <article class="bt-issue bt-whole-fix">
        <div class="bt-issue-head"><span class="bt-issue-cat">새 로어북: ${escapeHtml(x.name)}</span></div>
        <div class="bt-lore-keys">${x.keys.map(k => `<span class="bt-tag">${escapeHtml(k)}</span>`).join('')}</div>
        ${x.why ? `<div class="bt-prose bt-muted">${prose(x.why)}</div>` : ''}
        <pre class="bt-paste">${escapeHtml(x.content)}</pre>
        <div class="bt-actions"><button type="button" class="bt-btn bt-btn-sm bt-btn-primary bt-whole-addlore ${x.applied ? 'disabled' : ''}" data-i="${i}">${ico('plus')}<span>${x.applied ? '추가됨' : '로어북에 추가'}</span></button></div>
      </article>`).join('');
    const removeHtml = fx.remove.length ? `<h4 class="bt-whole-h">지우는 걸 추천하는 로어북 항목 <small class="bt-muted">직접 지워 주세요</small></h4>${renderList(fx.remove.map(x => `${x.label}${x.why ? ` — ${x.why}` : ''}`))}` : '';
    el.innerHTML = `
      <section class="bt-card">
        ${cardHead('Fixes', '함께 고친 결과', '확인하고 적용하세요. 적용하면 원래 내용은 백업되고, 적용 기록에서 되돌릴 수 있어요.')}
        ${fx.errors.length ? `<p class="bt-apply-warn">${ico('triangle-exclamation')} ${escapeHtml(fx.errors.join(' / '))}</p>` : ''}
        <div class="bt-stack">${partHtml}${loreHtml}</div>
        ${removeHtml}
        ${fx.parts.length || fx.newLore.length ? `<div class="bt-actions"><button type="button" id="bt_whole_applyall" class="bt-btn bt-btn-primary bt-btn-wide">${ico('check-double')}<span>남은 것 모두 적용</span></button></div>` : '<p class="bt-note">고친 결과가 없어요. 다시 해 보세요.</p>'}
        <p class="bt-note">적용한 뒤 <b>A/B 비교</b>로 실제 롤플이 더 나아졌는지 확인해 보세요.</p>
      </section>`;
    el.querySelectorAll('.bt-whole-copy').forEach(b => b.addEventListener('click', () => copyText(fx.parts[Number(b.dataset.i)]?.text || '')));
    el.querySelectorAll('.bt-whole-apply').forEach(b => b.addEventListener('click', async () => {
        const x = fx.parts[Number(b.dataset.i)];
        if (!x || x.applied || running) return;
        if (await applyWholePart(x)) { renderWholeFixes(); runDoctorLocal(true); }
    }));
    el.querySelectorAll('.bt-whole-addlore').forEach(b => b.addEventListener('click', async () => {
        const x = fx.newLore[Number(b.dataset.i)];
        if (!x || x.applied || running) return;
        if (await applyWholeNewLore(x)) renderWholeFixes();
    }));
    $id('whole_applyall')?.addEventListener('click', applyWholeAll);
}

/** Shows the last saved check of this character (the fixes are not kept: the card may have changed since). */
async function renderWholeForChar(cd) {
    wholeState = { parts: [], check: null, fixes: null };
    const char = getCurrentCharacter();
    if (char && cd?.wholeCheck) {
        try { wholeState.parts = await gatherWholeParts(char); } catch { /* labels fall back to ids */ }
        wholeState.check = cd.wholeCheck;
    }
    renderWholeCheck();
    renderWholeFixes();
}

function bindWholeCard() {
    $id('whole_run')?.addEventListener('click', runWholeCheck);
}
// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

(function init() {
    getSettings();
    const { eventSource, event_types } = ctx();

    let marksReady = false;
    const setup = () => {
        addMenuButton();
        addSettingsDrawer();
        buildPanel();
        if (!marksReady && document.getElementById('chat')) { marksReady = true; initMarks(); }
    };

    if (document.getElementById('extensionsMenu')) setup();
    eventSource.on(event_types.APP_READY, () => setTimeout(async () => {
        await restoreInterruptedTestPrompt();
        legacyOnChatChanged();
        if (getSettings().backupOn) restoreOnce();
        const st = getSettings();
        if (st._migrated33) {
            delete st._migrated33; saveSettings();
            toastr.info('봇 테스터 v3.3: 더 안전한 기본값으로 바꿨어요. 고칠 문장은 카드와 같은 언어로 쓰고, 자동 예전 캐해는 꺼졌어요. 제안은 알맞은 자리에 고쳐 넣고, 적용한 뒤엔 테스트해서 좋아졌을 때만 남겨요. (설정(톱니 버튼) → 제안 적용)', '봇 테스터', { timeOut: 15000 });
        }
    }, 1500));
    eventSource.on(event_types.APP_READY, setup);
    eventSource.on(event_types.CHAT_CHANGED, () => {
        resetEvalScope();
        refreshMarksUI();
        renderAnchorNote();
        legacyOnChatChanged();
        if ($id('panel') && $id('panel').style.display !== 'none') refreshPanelForChar();
    });

    try { registerCommands(); } catch (e) { console.warn(LOG, 'slash command registration failed', e); }
    console.log(LOG, 'loaded');
})();
