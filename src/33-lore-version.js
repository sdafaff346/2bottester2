// ---------------------------------------------------------------------------
// 로어북도 버전으로 기억하기 (v4.37.0). A card version keeps the linked lorebook too. Entries are stored once in
// cd.loreEntries and shared by every version, so changing one entry of a hundred adds one entry, not a hundred.
// ---------------------------------------------------------------------------

/** Values SillyTavern fills in by itself: an entry that spells them out equals one that leaves them out. */
const LORE_DEFAULTS = { order: 100, depth: 4, probability: 100, useProbability: true, groupWeight: 100, selective: true, addMemo: true };
/** false here is a choice; null means "as in the global settings". */
const LORE_TRISTATE = ['matchWholeWords', 'caseSensitive', 'useGroupScoring'];
const LORE_MAX_CHARS = 1500000; // a larger lorebook is not kept: every version is also part of the server backup

/** Short name of an entry's content and settings. Two entries with the same one are the same to the bot. */
function loreEntryKey(e) {
    const empty = (v) => v === undefined || v === null || v === '' || v === false || v === 0
        || (Array.isArray(v) ? !v.length : typeof v === 'object' && Object.values(v).every(empty));
    const out = Object.keys(e || {}).sort().filter(k => {
        const v = e[k];
        if (k === 'uid' || k === 'displayIndex' || k === 'addMemo' || v === undefined || v === null) return false;
        if (k === 'selective' && empty(e.keysecondary)) return false; // no secondary keywords: this switch does nothing
        if (Object.hasOwn(LORE_DEFAULTS, k)) return v !== LORE_DEFAULTS[k];
        return LORE_TRISTATE.includes(k) || !empty(v);
    }).map(k => [k, e[k]]);
    const text = JSON.stringify(out);
    return `${hashText(text)}${text.length.toString(36)}`;
}

/** The linked lorebook as it is now: { world, hash, list: { uid: key }, pool: { key: entry } }. null = could not be read. */
async function loreStateOf(char) {
    const world = charWorldName(char);
    if (!world) return !char || char.shallow ? null : { world: '', hash: 'none', list: {}, pool: {} };
    try {
        const entries = (await loadWorld(world))?.entries;
        if (!entries || typeof entries !== 'object' || JSON.stringify(entries).length > LORE_MAX_CHARS) return null;
        const list = {}; const pool = {};
        for (const [uid, e] of Object.entries(entries)) {
            const k = loreEntryKey(e);
            list[uid] = k;
            pool[k] = structuredClone(e);
        }
        return { world, list, pool, hash: hashText(JSON.stringify([world, Object.entries(list).sort(([a], [b]) => Number(a) - Number(b))])) };
    } catch (e) {
        console.warn(LOG, 'lorebook not read for the card version', e);
        return null;
    }
}

/** Puts a lorebook state into a version. */
function setVersionLore(cd, version, state) {
    if (!state) { delete version.lore; delete version.loreHash; return; }
    version.loreHash = state.hash;
    version.lore = { world: state.world, list: state.list };
    cd.loreEntries = { ...(cd.loreEntries || {}), ...state.pool };
}

/** Drops stored entries that no version uses any more. */
function trimLoreEntries(cd) {
    const used = new Set(arr(cd.cardVersions).flatMap(v => Object.values(v.lore?.list || {})));
    cd.loreEntries = Object.fromEntries(Object.entries(cd.loreEntries || {}).filter(([k]) => used.has(k)));
}

/**
 * What it takes to bring the lorebook back to a version: { rows: [{ uid, name, before: entry now, after: entry then }], otherWorld }.
 * null = the version does not know its lorebook. before null = deleted since then, after null = added since then.
 */
function loreRowsTo(cd, version, now) {
    if (!version?.lore || !now) return null;
    if (version.lore.world !== now.world) return { rows: [], otherWorld: version.lore.world || '없음' };
    const rows = [];
    for (const uid of new Set([...Object.keys(version.lore.list), ...Object.keys(now.list)])) {
        const then = version.lore.list[uid]; const cur = now.list[uid];
        if (then === cur) continue;
        const after = then ? cd.loreEntries?.[then] : null;
        if (then && !after) return null; // a stored entry is missing: never restore half a lorebook
        const before = cur ? now.pool[cur] : null;
        const e = before || after;
        rows.push({ uid, name: e.comment || arr(e.key).slice(0, 3).join(', ') || `#${uid}`, before, after });
    }
    return { rows, otherWorld: '' };
}

const loreRowWord = (r) => (!r.before ? '그 뒤에 지워짐' : !r.after ? '그 뒤에 새로 생김' : !sameText(r.before.content, r.after.content) ? '내용이 바뀜' : arr(r.before.key).join('\n') !== arr(r.after.key).join('\n') ? '키워드가 바뀜' : !!r.before.disable !== !!r.after.disable ? (r.before.disable ? '그 뒤에 꺼짐' : '그 뒤에 켜짐') : '설정이 바뀜');

/** Puts the rows into the lorebook (to = 'before' | 'after'). An entry changed by hand since then is left alone. Returns the names left. */
async function writeLoreRows(world, rows, to) {
    const data = await loadWorld(world);
    if (!data?.entries) throw new Error('로어북을 불러오지 못했어요');
    const key = (e) => (e ? loreEntryKey(e) : '');
    const left = []; let changed = 0;
    for (const r of rows) {
        const now = key(data.entries[r.uid]); const target = r[to];
        if (now === key(target)) continue;
        if (now !== key(r[to === 'after' ? 'before' : 'after'])) { left.push(r.name); continue; }
        if (target) data.entries[r.uid] = structuredClone(target); else delete data.entries[r.uid];
        changed++;
    }
    if (changed) {
        await saveWorld(world, data);
        try { ctx().reloadWorldInfoEditor?.(world, true); } catch { /* optional */ }
    }
    return left;
}

/** Which side of the rows is in the lorebook now: before | after | other. */
async function loreRowsSide(world, rows) {
    const entries = (await loadWorld(world))?.entries || {};
    const is = (side) => rows.every(r => (entries[r.uid] ? loreEntryKey(entries[r.uid]) : '') === (r[side] ? loreEntryKey(r[side]) : ''));
    return is('after') ? 'after' : is('before') ? 'before' : 'other';
}
