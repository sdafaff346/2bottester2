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

const emptyCharData = () => ({ urls: [], refText: '', authorNote: '', history: [], names: null, voiceProfile: null, voiceResults: {}, doctor: null, runs: [], abBaselineId: null, abLast: null, applyLog: [], funProfile: null, caehBase: '', caehCaution: '', anchorText: '', anchorTime: 0, anchorBind: false, contLast: null, sourceLang: 'auto', botKind: 'single', rosterText: '', voiceMember: '', memberVoice: {}, nsfwProfile: null, nsfwRequest: '', timePoint: '', timePast: '', workTitle: '', funRatings: [] });

const charNames = new Map(); // avatar → { list: names from 말투·성격 검증, multi } for charNameToMacro, filled on every load

async function loadCharData(char) {
    if (!char) return emptyCharData();
    const { localforage } = SillyTavern.libs;
    const loadedAt = Date.now();
    try {
        let data;
        try { data = await localforage.getItem(charKey(char)); }
        catch { await sleep(300); data = await localforage.getItem(charKey(char)); } // a busy browser storage can fail once
        if (!data && getSettings().backupOn) {
            // nothing in this browser (new device / cleared site data): take the server backup first,
            // so a fresh empty record can never be saved over it
            await restoreOnce();
            data = await localforage.getItem(charKey(char));
        }
        const out = Object.assign(emptyCharData(), data || {});
        charNames.set(char.avatar || char.name, { list: [out.names?.ko, out.names?.en, out.names?.ja, out.names?.zh].filter(Boolean), multi: (out.botKind || 'single') !== 'single' });
        Object.defineProperty(out, '_loadedAt', { value: loadedAt, enumerable: false }); // not stored
        rememberFields(out);
        return out;
    } catch (e) {
        console.warn(LOG, 'load failed', e);
        return Object.defineProperty(emptyCharData(), '_failed', { value: true, enumerable: false }); // unread, not empty: must never be saved
    }
}

/**
 * v4.11.1: fields the creator edits by hand while a long job runs (source tab, reply marks). A job saves the
 * copy it loaded minutes earlier, so for these fields the stored value wins when it was saved after that load.
 */
const HAND_KEYS = ['urls', 'refText', 'refBackup', 'authorNote', 'timePoint', 'timePast', 'workTitle', 'buildFacts', 'buildDraft', 'caehDir', 'sourceRead', 'buildPicks', 'buildLoreSet', 'buildLoreFit', 'inputEn', 'caehBase', 'caehCaution', 'anchorBind', 'anchorText', 'anchorTime', 'sourceLang', 'botKind', 'rosterText', 'marks', 'applyLog', 'cardEpoch'];
const handSaved = new Map(); // charKey → { field: time of the last save that changed it on purpose }

/** What every field looked like when it was read, so a save can tell which ones this copy changed. */
function rememberFields(data) {
    Object.defineProperty(data, '_was', { value: new Map(Object.keys(data).map(k => [k, JSON.stringify(data[k])])), enumerable: false, configurable: true });
}

const saveQueues = new Map(); // charKey → the save before this one: two at once would each miss what the other wrote

/** hand = the HAND_KEYS this save changes on purpose (they are written as given). */
function saveCharData(char, data, opts = {}) {
    if (!char) return Promise.resolve();
    const key = charKey(char);
    const work = (saveQueues.get(key) || Promise.resolve()).then(() => writeCharData(key, data, opts));
    saveQueues.set(key, work);
    return work;
}

async function writeCharData(key, data, { hand = [] } = {}) {
    const { localforage } = SillyTavern.libs;
    if (data._failed) {
        btError('저장된 자료를 읽지 못한 상태라 저장하지 않았어요. 예전 자료를 지우지 않으려고 멈췄어요. 새로고침한 뒤 다시 해 주세요.');
        return;
    }
    try {
        const cur = (await localforage.getItem(key)) || {};
        if (data._was && cur._savedAt !== data._savedAt) {
            // saved by someone else since this copy was read: fields this copy did not change keep the newer value
            for (const k of Object.keys(cur)) {
                if (k === '_savedAt' || hand.includes(k)) continue;
                const was = data._was.get(k);
                if (JSON.stringify(data[k]) === was && JSON.stringify(cur[k]) !== was) data[k] = cur[k];
            }
        }
        const stamps = handSaved.get(key) || {};
        const stale = HAND_KEYS.filter(k => !hand.includes(k) && (stamps[k] || 0) > (data._loadedAt || 0));
        for (const k of stale) { if (Object.hasOwn(cur, k)) data[k] = cur[k]; else delete data[k]; }
        data._savedAt = Math.max(Date.now(), (cur._savedAt || 0) + 1); // newest copy wins when backups from two devices are merged
        await localforage.setItem(key, data);
        if (data._was) rememberFields(data); // the same copy may be saved again later
        if (hand.length) { const now = Date.now(); for (const k of hand) stamps[k] = now; handSaved.set(key, stamps); }
        scheduleBackup();
    } catch (e) {
        console.error(LOG, 'save failed', e);
        btError('봇 테스터: 데이터 저장 실패 (콘솔 확인)');
    }
}

