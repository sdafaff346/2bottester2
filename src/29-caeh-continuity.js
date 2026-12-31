// ---------------------------------------------------------------------------
// Characterization direction (캐해 방향) + continuity (이어하기)
// ---------------------------------------------------------------------------

let caehSaveTimer = null;

function renderAnchorMeta(data) {
    const el = $id('anchor_meta');
    if (el) el.textContent = data?.anchorTime ? `${new Date(data.anchorTime).toLocaleDateString()} 기준` : '선택';
}

async function saveCaehNow() {
    clearTimeout(caehSaveTimer);
    caehSaveTimer = null;
    const data = await saveSourceFromUI(false, sourceFor); // the character being typed about, even if another is open by now
    if (data && isOpenChar(sourceFor)) renderAnchorMeta(data);
}

function bindCaehUI() {
    const save = () => { clearTimeout(caehSaveTimer); caehSaveTimer = setTimeout(saveCaehNow, 1000); };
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
    if (running) return; // pressed twice while the lines above were waiting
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
        if (!isOpenChar(char)) { // another character was opened meanwhile
            const data = await loadCharData(char);
            data.anchorText = out;
            data.anchorTime = Date.now();
            const saved = await saveCharData(char, data, { hand: ['anchorText', 'anchorTime'] });
            setStatus(saved === false ? '⚠️ 저장하지 못했어요' : `✅ ${char.name}의 이어가는 채팅 기준을 저장했어요. 그 캐릭터를 열면 보여요`);
            return;
        }
        ta.value = out;
        if (await saveSourceFromUI(false) === null) return;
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
    if (currentChatNote() !== note) return; // another chat was opened, or the note changed
    el.innerHTML = `<div class="bt-anchor-pinned">${ico('thumbtack')}<span>이 채팅 작가 노트에 들어가 있어요${tok ? ` · ${tok.toLocaleString()} 토큰` : ''}</span>
        <button type="button" id="bt_anchor_unpin" class="bt-btn bt-btn-sm">${ico('xmark')}<span>빼기</span></button></div>`;
    $id('anchor_unpin').addEventListener('click', unpinAnchorFromChatNote);
}

async function pinAnchorToChatNote() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const c = ctx();
    const char = getCurrentCharacter();
    if (!char || !c.chatMetadata) { btError('하던 채팅을 먼저 열어주세요'); return; }
    const here = chatHere();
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
    if (chatHere() !== here) { toastr.warning('그사이 다른 채팅을 열어서 작가 노트에 넣지 않았어요'); return; }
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
        ${cardHead('Continuity', '다음 답장 비교', '하던 채팅을 연 상태에서 눌러요. 고치기 전 카드와 지금 카드로 다음 답장을 하나씩 만들어 비교해요. 채팅에는 남지 않아요.')}
        <div id="bt_cont_pick" class="bt-cont-pick"></div>
        <div class="bt-actions">
          <button type="button" id="bt_cont_run" class="bt-btn bt-btn-primary bt-btn-wide">${ico('link')}<span>다음 답장 비교</span></button>
        </div>
      </section>
      <div id="bt_cont_result" class="bt-result"></div>`;
}

function contCandidates(data) {
    return arr(data?.applyLog).filter(x => isApplied(x) && ['field', 'lore', 'lore-edit'].includes(x.kind)).slice(0, 10);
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
        ${items.length > 1 ? '<div class="bt-fixbar-all"><button type="button" class="bt-linkbtn" data-contall="1">모두 선택</button><button type="button" class="bt-linkbtn" data-contall="">모두 해제</button></div>' : ''}
        <div class="bt-stack bt-cont-list">${items.map(x => `
        <label class="bt-fixcheck bt-cont-item">
            <input type="checkbox" value="${x.id}" ${newest - x.time < 24 * 3600e3 ? 'checked' : ''}>
            <span class="bt-checkmark" aria-hidden="true">${ico('check')}</span>
            <span class="bt-cont-text"><b>${escapeHtml(x.label || '')}</b><small>${escapeHtml(whenText(x.time))}</small></span>
        </label>`).join('')}</div>`;
    el.querySelectorAll('[data-contall]').forEach(b => b.addEventListener('click', () => el.querySelectorAll('input[type=checkbox]').forEach(x => { x.checked = !!b.dataset.contall; })));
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

    if (running) return; // pressed twice while the lines above were waiting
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
        if (!canShow(char, '다음 답장 비교')) return;
        renderContResult(res);
        const d = (res.after.continuity + res.after.fun) - (res.before.continuity + res.before.fun);
        setStatus(d >= 0 ? '✅ 다음 답장 비교 완료 — 지금 카드가 괜찮아요' : '⚠️ 다음 답장 비교 완료 — 수정 전 카드가 더 잘 이어져요');
        setMinimized(false);
        scrollPanelTo($id('cont_result'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 다음 답장 비교 실패: ${e.message}`);
        btError(`다음 답장 비교 실패: ${e.message}`);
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
            ${cardHead('Continuity', worse ? '수정 전이 더 잘 이어져요' : res.better === 'after' ? '지금 카드도 잘 이어져요' : '비슷해요', escapeHtml(whenText(res.time)))}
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
        const r = await undoMany(arr(res.picked));
        const ch = getCurrentCharacter();
        if (ch) renderContPick(await loadCharData(ch));
        if (r.failed) toastr.warning(`“${r.failed.label || ''}”에서 멈췄어요: ${r.error}. 적용 기록에서 직접 되돌려 주세요.`);
        else if (r.done) toastr.success('비교한 수정을 되돌렸어요');
        renderRescue();
    });
}


