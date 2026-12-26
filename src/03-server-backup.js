// ---------------------------------------------------------------------------
// Server backup (v4.5): per-character data lives in this browser only, so it is copied to the
// creator's own SillyTavern server (data/<user>/user/files, SillyTavern's file API) within a minute
// after a change (v4.23.1: it copies every character, so doing it after each save froze the page). One rolling file + one file per day (7 kept). On start-up, anything newer on
// the server (another device, or a browser whose site data was cleared) is merged back in.
// Merge rule: per character, the copy with the newer _savedAt wins. Nothing is ever deleted locally.
// ---------------------------------------------------------------------------

const BACKUP_FILE = 'bot-tester-backup.json';
const BACKUP_DAY_PREFIX = 'bot-tester-backup-';
const BACKUP_KEEP_DAYS = 7;
const BACKUP_MAX_BYTES = 200 * 1024 * 1024;
const BACKUP_DELAY = 60000;
let backupTimer = null;
let backupBusy = null;
let backupErrorShown = false;
let backupTag = ''; // ETag of the server copy this page wrote last: unchanged = nothing new to download
let fetchedTag = ''; // ETag of the server copy downloaded last
// v4.32.0: remembered over a reload. SEEN = everything in the server file with this ETag is in this browser; DUE = something here is not backed up yet
const BACKUP_SEEN = 'bot_tester_backup_seen';
const BACKUP_DUE = 'bot_tester_backup_due';
const backupNote = (key) => { try { return localStorage.getItem(key) || ''; } catch { return ''; } };
const setBackupNote = (key, value) => { try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch { /* storage blocked: the backup is downloaded like before */ } };
const isPanelOpen = () => { const p = document.getElementById('bt_panel'); return !!p && p.style.display !== 'none'; };

function scheduleBackup() {
    setBackupNote(BACKUP_DUE, '1');
    if (!getSettings().backupOn || backupTimer) return; // one is coming: it will take this change too
    backupTimer = setTimeout(() => {
        backupTimer = null;
        if (running) { scheduleBackup(); return; } // never in the middle of a test or an AI job
        runBackup().catch(() => { /* reported in runBackup */ });
    }, BACKUP_DELAY);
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
    fetchedTag = res.headers?.get?.('etag') || '';
    let j;
    try { j = await res.json(); } catch { throw Object.assign(new Error('서버 백업 파일이 깨져 있어요'), { broken: true }); }
    return j && j.app === 'bot_tester' && j.data && typeof j.data === 'object' ? j : null;
}

/** For writing a new backup: a file that is still unreadable a moment later counts as none, or no backup would ever work again. */
async function backupToMerge() {
    for (let i = 0; ; i++) {
        try { return await fetchServerBackup(); } catch (e) {
            if (!e.broken) throw e;
            if (i) { console.warn(LOG, 'the server backup is broken; writing a new one'); return null; }
            await sleep(3000); // it may be in the middle of being written by another device
        }
    }
}

const savedAt = (v) => Number(v?._savedAt) || 0;

/** { tag, size } of the server copy without downloading it. Empty tag when the server does not say. */
async function serverBackupStamp() {
    try {
        const res = await fetch(`/user/files/${BACKUP_FILE}?t=${Date.now()}`, { method: 'HEAD', cache: 'no-store' });
        return res.ok ? { tag: res.headers.get('etag') || '', size: Number(res.headers.get('content-length')) || 0 } : { tag: '', size: 0 };
    } catch { return { tag: '', size: 0 }; }
}

/** The backup file, one character at a time so the page can breathe in between. */
async function backupBlob(local) {
    const keys = Object.keys(local);
    const parts = [`{"app":"bot_tester","version":${JSON.stringify(BT_VERSION)},"savedAt":${Date.now()},"count":${keys.length},"data":{`];
    for (const [i, k] of keys.entries()) {
        parts.push(`${i ? ',' : ''}${JSON.stringify(k)}:${JSON.stringify(local[k])}`);
        await new Promise(r => setTimeout(r, 0));
    }
    return new Blob([...parts, '}}']);
}

/** Base64 made by the browser outside the page's own thread. */
function blobBase64(blob) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).slice(String(r.result).indexOf(',') + 1));
        r.onerror = () => reject(r.error || new Error('백업 파일을 만들지 못했어요'));
        r.readAsDataURL(blob);
    });
}

async function uploadUserFile(name, base64) {
    const res = await fetch('/api/files/upload', { method: 'POST', headers: ctx().getRequestHeaders(), body: new Blob([`{"name":${JSON.stringify(name)},"data":"`, base64, '"}']) });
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
            // `local` was read before the download: something saved here meanwhile must not be written over
            const cur = await localforage.getItem(k);
            if (cur && savedAt(cur) >= savedAt(v)) { local[k] = cur; continue; }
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
            setBackupNote(BACKUP_DUE, ''); // a save made from here on asks for the next backup
            const local = await readLocalStore();
            // read first: never overwrite another device's newer copy (skipped when the file is still the one we wrote)
            const server = backupTag && (await serverBackupStamp()).tag === backupTag ? null : await backupToMerge();
            const pulled = await mergeServerIntoLocal(server, local);
            if (!Object.keys(local).length) { if (manual) toastr.info('아직 백업할 자료가 없어요'); return; }
            const blob = await backupBlob(local);
            const bytes = blob.size;
            if (bytes > BACKUP_MAX_BYTES) throw new Error(`자료가 너무 커서(${(bytes / 1048576).toFixed(0)}MB) 백업하지 못했어요. 이전 기록이 많은 캐릭터를 정리해 주세요.`);
            const base64 = await blobBase64(blob);
            backupTag = '';
            setBackupNote(BACKUP_SEEN, '');
            await uploadUserFile(BACKUP_FILE, base64);
            const stamp = await serverBackupStamp();
            if (stamp.size === bytes) backupTag = stamp.tag; // another size = another device wrote in between
            setBackupNote(BACKUP_SEEN, backupTag);
            const d = new Date();
            const day = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
            // the dated copy is written once a day (that day's first backup); the rolling file always has the latest
            if (!arr(s.backupDays).map(String).includes(day)) await uploadUserFile(`${BACKUP_DAY_PREFIX}${day}.json`, base64);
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
            setBackupNote(BACKUP_DUE, '1');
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

/** True when this browser has any character data (stops at the first one). */
async function hasLocalStore() {
    return !!await SillyTavern.libs.localforage.iterate((v, k) => (String(k).startsWith(STORE_PREFIX) && v && typeof v === 'object' ? true : undefined));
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
        const seen = manual ? '' : backupNote(BACKUP_SEEN);
        if (seen && await hasLocalStore() && (await serverBackupStamp()).tag === seen) { // nothing new there: no download
            backupTag = seen;
            if (backupNote(BACKUP_DUE)) scheduleBackup();
            return;
        }
        const server = await fetchServerBackup();
        const local = await readLocalStore();
        if (!server) {
            if (manual) toastr.info('ST 서버에 아직 백업이 없어요');
            if (Object.keys(local).length) scheduleBackup(); // first backup of the data this browser already has
            return;
        }
        const n = await mergeServerIntoLocal(server, local);
        setBackupNote(BACKUP_SEEN, fetchedTag);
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

