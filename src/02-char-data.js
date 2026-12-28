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
        let data = await localforage.getItem(charKey(char));
        if (!data && getSettings().backupOn) {
            // nothing in this browser (new device / cleared site data): take the server backup first,
            // so a fresh empty record can never be saved over it
            await restoreOnce();
            data = await localforage.getItem(charKey(char));
        }
        const out = Object.assign(emptyCharData(), data || {});
        charNames.set(char.avatar || char.name, { list: [out.names?.ko, out.names?.en, out.names?.ja, out.names?.zh].filter(Boolean), multi: (out.botKind || 'single') !== 'single' });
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
const HAND_KEYS = ['urls', 'refText', 'refBackup', 'authorNote', 'timePoint', 'timePast', 'workTitle', 'buildFacts', 'buildDraft', 'caehDir', 'sourceRead', 'buildPicks', 'buildLoreSet', 'buildLoreFit', 'inputEn', 'caehBase', 'caehCaution', 'anchorBind', 'anchorText', 'anchorTime', 'sourceLang', 'botKind', 'rosterText', 'marks', 'applyLog', 'cardEpoch'];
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

