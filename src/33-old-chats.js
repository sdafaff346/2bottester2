// ---------------------------------------------------------------------------
// Keep old chats on the old characterization (하던 채팅 지키기)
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
    const s = String(t).replace(/[\x02\x03]/g, ''); // the marks of toInput are not content
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
}

function fieldsHash(f) {
    return hashText(LEGACY_FIELDS.map(([k]) => (f[k] || '').trim()).join('\u0001'));
}

/** Records the current card and its lorebook as a version if it is new. lore = its state when already known (null = unknown). Returns the (possibly updated) char data. */
async function recordCardVersion(char, cd, { fields = null, time = Date.now(), label = '', lore } = {}) {
    const f = fields || cardFieldsNow(char);
    if (!f || !LEGACY_FIELDS.some(([k]) => (f[k] || '').trim())) return cd;
    if (looksLikeOtherCharacter(f, char)) { console.warn(LOG, 'refused to record another character\'s card as a version'); return cd; }
    const h = fieldsHash(f);
    const book = lore === undefined ? await loreStateOf(char) : lore;
    cd.cardVersions = cd.cardVersions || [];
    if (cd.cardVersions.some(v => v.hash === h && (!book || v.loreHash === book.hash))) return cd;
    const last = cd.cardVersions[cd.cardVersions.length - 1];
    if (last?.hash === h && !last.loreHash) { // remembered before v4.37.0: it gets the lorebook it has now
        setVersionLore(cd, last, book);
        await saveCharData(char, cd);
        return cd;
    }
    const tested = arr(cd.runs).find(r => r.id === cd.abBaselineId); // a comparison needs this card again
    const isTested = (v) => !!tested?.cardHash && v.hash === tested.cardHash && (!tested.loreHash || v.loreHash === tested.loreHash);
    if (label === '수정 후' && last?.label === '수정 후' && time - last.time < 30 * 60e3 && !isTested(last)) {
        Object.assign(last, { hash: h, fields: f, time });
        setVersionLore(cd, last, book);
        trimLoreEntries(cd);
        await saveCharData(char, cd);
        return cd;
    }
    cd.cardVersions.push({ id: `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, hash: h, time, fields: f, label, v: 2 });
    setVersionLore(cd, cd.cardVersions[cd.cardVersions.length - 1], book);
    cd.cardVersions.sort((a, b) => a.time - b.time);
    if (cd.cardVersions.length > 12) {
        // keep the first, any version a chat is locked to, and the newest ones
        const pinned = new Set(arr(cd.pinnedVersions));
        const keep = new Set([cd.cardVersions[0].id, ...cd.cardVersions.slice(-8).map(v => v.id)]);
        cd.cardVersions = cd.cardVersions.filter(v => keep.has(v.id) || pinned.has(v.id) || isTested(v));
    }
    trimLoreEntries(cd);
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
    const prompt = changed.map(([k, label]) => `### ${label}\n[EARLIER]\n${truncate(oldF[k] || '(empty)', 30000)}\n[CURRENT]\n${truncate(newF[k] || '(empty)', 30000)}`).join('\n\n');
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

/** Which chat is open. The note must never land in a chat that was opened while we were waiting. */
const chatHere = () => `${getCurrentCharacter()?.avatar || ''}|${ctx().getCurrentChatId?.() || ''}`;

/** Locks the open chat to a card version (builds the injection text). */
async function legacyLock(char, cd, version, { mode = getSettings().legacyMode || 'changed', auto = false } = {}) {
    const here = chatHere();
    const now = cardFieldsNow(char);
    if (!now) throw new Error('카드를 아직 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    if (!versionSafeFor(version, char)) throw new Error('고른 버전이 다른 캐릭터의 카드처럼 보여서 넣지 않았어요.');
    let text = mode === 'diff' ? await legacyDiffText(char, cd, version.fields, now) : legacyChangedText(version.fields, now);
    if (chatHere() !== here) throw new Error('그사이 다른 채팅으로 바뀌어서 넣지 않았어요');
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
    const here = chatHere();
    try {
        let cd = await loadCharData(char);
        const purged = await purgeBadVersions(char, cd);
        cd = purged.cd;
        cd = await recordCardVersion(char, cd);
        if (chatHere() !== here) return; // another chat was opened meanwhile; its own check follows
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
        ${cardHead('Old chats', '하던 채팅 지키기', '카드를 고쳐도 하던 채팅은 예전 캐릭터 그대로 이어가요. 새 채팅은 고친 카드로 시작해요.')}
        <div id="bt_legacy_status" class="bt-legacy-status"></div>
        ${field('이 채팅에 쓸 예전 카드', '<select id="bt_legacy_ver" class="bt-input"></select>', '봇 테스터가 본 카드 버전')}
        ${field('넣는 방식', `<select id="bt_legacy_mode" class="bt-input">${Object.entries(LEGACY_MODES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>`)}
        <div class="bt-actions bt-actions-split">
          <button type="button" id="bt_legacy_lock" class="bt-btn bt-btn-primary">${ico('clock-rotate-left')}<span>이 채팅은 예전 카드로</span></button>
          <button type="button" id="bt_legacy_unlock" class="bt-btn">${ico('arrow-right')}<span>이 채팅도 지금 카드로</span></button>
        </div>
        <div class="bt-switches">
          ${toggle('legacyauto', '예전 채팅을 열면 자동으로 켜기', '필요한 채팅만 위 버튼으로 켜는 걸 추천해요')}
        </div>
        <div class="bt-actions">
          <button type="button" id="bt_legacy_snap" class="bt-btn bt-btn-sm">${ico('camera')}<span>지금 카드를 버전으로 저장</span></button>
        </div>
        <p class="bt-note">카드를 직접 고칠 때는 먼저 눌러 두세요. 로어북은 모든 채팅이 같이 써서, 고치면 예전 채팅에도 바뀐 내용이 들어가요.</p>
        <details class="bt-disclosure bt-disclosure-sm" id="bt_legacy_preview_box"><summary><span>이 채팅에 들어간 내용 보기</span>${ico('chevron-down')}</summary><pre class="bt-paste" id="bt_legacy_preview"></pre></details>
        <details class="bt-disclosure" id="bt_anchor_box"><summary><span>말투만 작가 노트로 지키기</span><small>선택</small>${ico('chevron-down')}</summary>
        ${field('이 채팅의 말투와 태도', '<textarea id="bt_anchor" class="bt-input" rows="5" placeholder="하던 채팅을 연 상태에서 아래 버튼을 누르면, 그 채팅에서 캐릭터가 실제로 어떤 말투·태도·거리감으로 굴러가는지 정리해 넣어요. 직접 적어도 돼요."></textarea>', '<span id="bt_anchor_meta"></span>')}
        <div class="bt-actions bt-actions-split">
          <button type="button" id="bt_anchor_grab" class="bt-btn">${ico('link')}<span>지금 채팅에서 가져오기</span></button>
          <button type="button" id="bt_anchor_pin" class="bt-btn bt-btn-primary">${ico('thumbtack')}<span>이 채팅 작가 노트에 넣기</span></button>
        </div>
        <div id="bt_anchor_note" class="bt-anchor-note"></div>
        <div class="bt-switches">
          ${toggle('anchorbind', '수정 제안도 이 기준에 맞추기', '끄면 카드 성격은 자유롭게 바꿀 수 있어요. 하던 채팅은 작가 노트가 붙잡아 줘요.')}
        </div>
        <p class="bt-note">지금 열린 채팅의 Author's Note에만 들어가요. 카드 전체가 아니라 말투와 거리감만 짧게 적어 두는 방법이에요.</p>
        </details>
      </section>`;
}

/** How a remembered version relates to the card as it is now, for the pickers. */
const versionNowText = (v, hash, lore) => (v.hash !== hash ? '' : v.loreHash && lore && v.loreHash !== lore ? ' · 로어북만 다름' : ' · 지금 카드');

async function renderLegacyCard() {
    const el = $id('legacy_status');
    if (!el) return;
    const char = getCurrentCharacter();
    if (!char) { el.innerHTML = '<p class="bt-note">캐릭터 채팅을 열어주세요.</p>'; return; }
    const here = chatHere();
    const cd = await loadCharData(char);
    const nowLore = (await loreStateOf(char))?.hash || '';
    if (chatHere() !== here) return; // another chat was opened meanwhile; it draws its own
    const vs = cd.cardVersions || [];
    const meta = legacyMeta();
    const start = chatStartTime();
    const now = cardFieldsNow(char);
    const sel = $id('legacy_ver');
    if (sel) {
        const nowHash = now ? fieldsHash(now) : '';
        // the version this chat uses may have been trimmed from the list; the chat keeps its own copy
        const own = meta?.on && meta.fields && !vs.some(v => v.id === meta.versionId) ? [{ id: meta.versionId, time: meta.versionTime, hash: '', label: '이 채팅에 보관된 버전' }] : [];
        sel.innerHTML = vs.length + own.length ? [...own, ...vs].reverse().map(v => `<option value="${v.id}">${escapeHtml(whenText(v.time))}${versionNowText(v, nowHash, nowLore)}${v.label ? ` · ${escapeHtml(v.label)}` : ''}</option>`).join('') : '<option value="">저장된 버전 없음</option>';
        const auto = versionForStart(cd, start);
        sel.value = meta?.versionId || auto?.id || vs[0]?.id || '';
    }
    const mode = $id('legacy_mode');
    if (mode) mode.value = meta?.mode || getSettings().legacyMode || 'changed';
    const startTxt = start ? whenText(start) : '알 수 없음';
    let html;
    if (meta?.on) {
        const tok = await countTokens(meta.text || '').catch(() => 0);
        html = `<div class="bt-legacy-pill on">${ico('clock-rotate-left')}<span>이 채팅은 <b>${escapeHtml(whenText(meta.versionTime))}</b> 버전 캐해로 이어가는 중${tok ? ` · 매 턴 ${tok.toLocaleString()} 토큰` : ''}${meta.auto ? ' · 자동' : ''}</span></div>`;
        if (meta.mode === 'diff' && now && meta.curHash && meta.curHash !== fieldsHash(now)) html += '<p class="bt-note">요약을 만든 뒤에 카드가 또 바뀌었어요. <b>이 채팅은 예전 카드로</b>를 다시 누르면 지금 카드에 맞춰 다시 요약해요.</p>';
        if (tok > 900) html += '<p class="bt-note">예전 내용이 길어요. 넣는 방식을 <b>달라진 점만 AI로 요약</b>으로 바꾸면 토큰이 크게 줄어요.</p>';
    } else {
        const v = versionForStart(cd, start);
        const older = v && now && v.hash !== fieldsHash(now);
        html = `<div class="bt-legacy-pill">${ico('arrow-right')}<span>이 채팅은 지금 카드로 진행 중 · 시작 ${escapeHtml(startTxt)}${older ? ' · <b>카드 수정 전에 시작한 채팅</b>' : ''}</span></div>`;
    }
    if (chatHere() !== here) return;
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
        const own = legacyMeta();
        const v = arr(cd.cardVersions).find(x => x.id === $id('legacy_ver').value)
            || (own?.fields && own.versionId === $id('legacy_ver').value ? { id: own.versionId, time: own.versionTime, fields: own.fields } : null);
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


