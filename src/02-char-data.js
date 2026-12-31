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

/** Lists that grow by one entry per job: two copies that each added one keep both (v4.40.2). Value = how they are sorted by time. */
const GROWING = { history: -1, runs: -1, funRatings: -1, cardVersions: 1 };
const rowKey = (x) => (x && typeof x === 'object' ? String(x.id ?? x.key ?? `${x.time}|${x.chatId || ''}|${x.mode || ''}`) : JSON.stringify(x));

/** was = the list both copies started from. Entries added or changed on either side stay, entries removed on either side go. Null when it cannot be told apart. */
function mergeRows(was, mine, theirs, order) {
    const maps = [was, mine, theirs].map(l => new Map(arr(l).map(x => [rowKey(x), x])));
    if (maps.some((m, i) => m.size !== arr([was, mine, theirs][i]).length)) return null;
    const [w, m, t] = maps;
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const out = [];
    for (const [k, x] of m) {
        if (t.has(k)) out.push(w.has(k) && same(x, w.get(k)) ? t.get(k) : x);
        else if (!w.has(k) || !same(x, w.get(k))) out.push(x);
    }
    const added = [...t].filter(([k]) => !m.has(k) && !w.has(k)).map(([, x]) => x);
    return added.length ? [...out, ...added].sort((a, b) => order * ((Number(a?.time) || 0) - (Number(b?.time) || 0))) : out;
}

const saveQueues = new Map(); // charKey → the save before this one: two at once would each miss what the other wrote

/** Resolves to false when nothing was stored (the error is already shown). hand = the HAND_KEYS this save changes on purpose (they are written as given). */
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
        return false;
    }
    try {
        const cur = (await localforage.getItem(key)) || {};
        if (data._was && cur._savedAt !== data._savedAt) {
            // saved by someone else since this copy was read: fields this copy did not change keep the newer value
            for (const k of Object.keys(cur)) {
                if (k === '_savedAt' || hand.includes(k)) continue;
                const was = data._was.get(k);
                if (JSON.stringify(cur[k]) === was) continue;
                if (JSON.stringify(data[k]) === was) data[k] = cur[k];
                else if (GROWING[k] && Array.isArray(data[k]) && Array.isArray(cur[k])) data[k] = mergeRows(was ? JSON.parse(was) : [], data[k], cur[k], GROWING[k]) || data[k];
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
        return true;
    } catch (e) {
        console.error(LOG, 'save failed', e);
        btError('봇 테스터: 데이터 저장 실패 (콘솔 확인)');
        return false;
    }
}

