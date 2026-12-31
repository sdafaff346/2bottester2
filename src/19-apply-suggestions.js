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

/** owner = the character this text is for: never written into another one opened meanwhile. */
function writeField(key, value, owner = null) {
    const sel = APPLY_FIELDS[key]?.sel;
    const el = sel ? document.querySelector(sel) : null;
    const char = getCurrentCharacter();
    if (owner && char?.avatar !== owner.avatar) throw new Error('그사이 다른 캐릭터로 바뀌었어요');
    if (!el || !editorBelongsTo(char)) throw new Error(editorProblem());
    el.value = value;
    // SillyTavern listens with jQuery; an input event triggers its (1 s debounced) character save
    if (window.jQuery) window.jQuery(el).trigger('input');
    else el.dispatchEvent(new Event('input', { bubbles: true }));
    // Opening another chat before that save lands refills the editor from the OLD card and the edit is
    // lost, so every write is tracked until SillyTavern has really saved it (see flushCardSaves).
    const id = `${char.avatar}\n${key}`;
    const p = { char, key, value: String(value ?? ''), failed: false };
    p.job = waitCardSaved(char, key, value).then(ok => {
        if (!ok) p.failed = true; // stays in the list: a later check must not call it saved
        else if (pendingCardSaves.get(id) === p) pendingCardSaves.delete(id);
        return ok;
    });
    pendingCardSaves.set(id, p); // a newer text for the same field replaces the older one
}

// avatar + field → the last text written there, until SillyTavern has saved it
const pendingCardSaves = new Map();

const cardHas = (char, key, value) => {
    const norm = (t) => String(t ?? '').replace(/\r\n?/g, '\n').trim();
    const ch = (ctx().characters || []).find(x => x?.avatar === char?.avatar);
    return !!ch && !ch.shallow && norm(savedFieldValue(ch, key)) === norm(value);
};

/** The saved value of one editor field in SillyTavern's character list. */
function savedFieldValue(ch, key) {
    const d = ch?.data || {};
    switch (key) {
        case 'first_mes': return String(ch?.first_mes ?? d.first_mes ?? '');
        default: return cardFieldsFromChar(ch)?.[key] ?? '';
    }
}

async function waitCardSaved(char, key, value, timeoutMs = 15000) {
    const start = Date.now();
    let kicked = false;
    while (Date.now() - start < timeoutMs) {
        if (cardHas(char, key, value)) return true;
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

/** One edit: saved? An edit that failed before is looked at again; one that is no longer in the editor is dropped after it was reported once. */
async function cardSaveOk([id, p]) {
    if (!p.failed) {
        const ok = await p.job;
        if (!ok) p.told = true;
        return ok;
    }
    const forget = () => { if (pendingCardSaves.get(id) === p) pendingCardSaves.delete(id); };
    if (cardHas(p.char, p.key, p.value)) { forget(); return true; }
    const el = document.querySelector(APPLY_FIELDS[p.key].sel);
    if (!el || !editorBelongsTo(p.char) || !sameText(el.value, p.value)) { forget(); return !!p.told; } // rewritten by hand or lost
    p.told = true;
    if (!await waitCardSaved(p.char, p.key, p.value)) return false;
    forget();
    return true;
}

/** Waits until the card edits made by Bot Tester (only this character's when given) are saved by SillyTavern. False if one was not confirmed. */
async function flushCardSaves(char = null) {
    const list = [...pendingCardSaves].filter(([, p]) => !char || p.char.avatar === char.avatar);
    if (!list.length) return true;
    setStatus('💾 카드 저장을 확인하는 중…');
    const ok = (await Promise.all(list.map(cardSaveOk))).every(Boolean);
    endProgress('💾 카드 저장을 확인하는 중…');
    if (!ok) toastr.warning('카드 저장이 확인되지 않았어요. 캐릭터 편집 화면에서 저장됐는지 한 번 확인해 주세요.', '봇 테스터', { timeOut: 8000 });
    return ok;
}

/** Writes one field and logs it. Without a log entry the old text would be gone, so then it goes back in. Returns the log id. */
async function writeLogged(char, key, value, item) {
    writeField(key, value, char);
    try { return await logApply(char, { kind: 'field', field: key, ...item }); } catch (e) {
        if (!isOpenChar(char) || !sameText(readField(key), value)) throw e;
        writeField(key, item.before, char);
        throw new Error('원래 글을 백업하지 못해서 카드를 바꾸지 않았어요. 브라우저 저장 공간을 확인해 주세요');
    }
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

/** Throws when the entry could not be kept: without it the change cannot be undone. */
async function logApply(char, item) {
    const cd = await loadCharData(char);
    const id = Date.now() * 1000 + Math.floor(Math.random() * 1000);
    cd.cardEpoch = (cd.cardEpoch || 0) + 1; // every change starts a new "card state" for A/B baselines
    cd.applyLog = trimApplyLog([{ id, time: Date.now(), ...item }, ...arr(cd.applyLog)]);
    if (await saveApplyLog(char, cd) === false) throw new Error('적용 기록을 저장하지 못했어요. 이 수정은 적용 기록에서 되돌릴 수 없어요');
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
    if (item.kind !== 'field' && !item.quietVersion) {
        try { await recordCardVersion(char, await loadCharData(char), { label: '수정 후' }); } catch (e) { console.warn(LOG, 'version record failed', e); }
    }
    return id;
}

