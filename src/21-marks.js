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
          <label><input type="radio" name="bt_mark_kind" value="dull"> <i class="fa-solid fa-face-meh" aria-hidden="true"></i> 노잼 <small>캐릭터는 맞는데 재미없음. 많을수록 재미 점수의 최고점이 내려가요</small></label>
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
    if (await saveCharData(char, d, { hand: ['marks'] }) === false) return;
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
    if (await saveCharData(char, d, { hand: ['marks'] }) === false) return;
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
    return items.map(x => `- [${x.id}] (${x.group}, weight ${x.weight}) ${x.check || x.text}${x.check ? ` — 한국어: ${x.text}` : ''}${x.quote ? `\n    source: ${x.quote}` : ''}${x.pass_example ? `\n    pass e.g.: ${x.pass_example}` : ''}${x.fail_example ? `\n    fail e.g.: ${x.fail_example}` : ''}${subq && arr(x.qs).length ? `\n    sub-questions: ${x.qs.map((q, i) => `(${i + 1}) ${q}`).join(' ')}` : ''}`).join('\n');
}

const OTHER_MAX = 4;

/**
 * Problems no criterion covers (v4.31.0). Kept only when the quoted words really are in that bot reply (or, without a
 * chat, in the card). Shaped like a criterion row so that "카드에 넣기" can take them; they never touch the score.
 */
function otherProblems(list, { replies = null, card = '' } = {}) {
    const seen = new Set();
    const out = [];
    for (const x of arr(list)) {
        const text = String(x?.problem || '').trim();
        const q = quoteKey(x?.evidence);
        const n = Number(String(x?.evidence_msg ?? '').replace(/^#/, ''));
        const id = `o${hashText(text)}`;
        if (!text || q.length < 4 || seen.has(id) || isStockNote(text, x.cause, x.fix_note)) continue;
        const msg = !replies ? null : replies.has(n) && quoteKey(replies.get(n)).includes(q) ? n : [...replies].find(([, t]) => quoteKey(t).includes(q))?.[0];
        if (replies ? msg === undefined : !quoteKey(card).includes(q)) continue;
        seen.add(id);
        out.push({ id, other: true, text: truncate(text, 300), evidence: truncate(String(x.evidence), 400), msg, cause: String(x.cause || ''), fix_where: normalizeField(x.fix_where), fix_before: String(x.fix_before || ''), fix_paste: String(x.fix_paste || ''), fix_note: String(x.fix_note || '') });
        if (out.length >= OTHER_MAX) break;
    }
    return out;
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
        subq ? 'SUB-QUESTIONS: for every criterion that lists sub-questions, answer each one in "answers", one short string: "<question number> yes|no|na #<N of the bot message that shows it>" joined with "; ", e.g. "1 yes #4; 2 no #6; 3 na". A "yes" needs the number of a BOT message. For a "no" because something never appeared although it should have, leave the # out. "na" = the chat never gave the bot a chance, or the question\'s condition never held. The verdict is computed from these answers (all yes = pass, all no = fail, mixed = partial), so answer each one on its own. Whenever an answer is "no", also give cause and fix.' : '',
        marks.length ? 'CREATOR MARKS: the creator judged some replies themselves (see [Creator\'s own judgments]). They are ground truth and override your own reading. A reply marked GOOD is correct behavior: never use it as evidence for "fail" or "partial". For every reply marked OUT OF CHARACTER, list in "creator_marks" the criteria it breaks (at least one; use "u_inchar" only when nothing more specific fits) and grade those criteria "fail" or "partial", never "pass". For every reply marked BORING, list in "creator_marks" the criteria of the group "재미·몰입" it fails, grade them "fail" or "partial", and say in "cause" what made it predictable; do not deduct character accuracy for it.' : '',
        'For every "fail" and "partial": "cause" = which part of the card causes it or what the card is missing (name the field), and a fix that removes that cause: "fix_where" (field) "fix_before" (the ONE sentence or line now in that field that causes the problem, copied word for word from the card; "" when the card has no such sentence), "fix_paste" (ready-to-paste text that replaces fix_before, or is added when fix_before is ""; follow PASTE TEXT LANGUAGE) and "fix_note" (one Korean line: what the fix does).',
        'Be decisive. No hedging words (might, could, consider, 것 같다, 고려해 보세요). State the problem and the fix as facts and instructions.',
        'Do not say anywhere in "summary" or "strengths" whether the bot is fun, boring or immersive: that is judged separately. In "summary" name the biggest problem first, then the other problems in a few words.',
        'Verdicts are only for the sheet. Do not invent canon beyond the reference.',
        `OUTSIDE THE SHEET: in "other" list up to ${OTHER_MAX} real problems ${useChat ? 'in the BOT replies' : 'in the card'} that no criterion covers and that are specific to THIS character or this chat (a contradiction, a wrong fact, a relationship or tone that is off, a scene that breaks). They cost no points. Each needs the exact words that show it in "evidence"${useChat ? ' and the message number' : ''}. General writing advice does not belong here; nothing found → [].`,
        canonRef ? `CANON BASIS: for every criterion in the groups ${JSON.stringify(CRIT_GROUPS_CANON)}, add "canon_basis": "reference" when the [Reference material] or linked lorebook supports the criterion, "creator" when it comes from the creator's direction or the creator's note, or "none" when nothing given here supports it and it only comes from the card or your own memory of the work. The card is what is being graded, never proof. A criterion with a "source" line is already proven: judge it by that sentence. With "reference", also add "canon_quote": one short sentence copied word for word from that material (at most 120 characters, no changes). Never deduct from your own memory alone: a "fail" or "partial" with canon_basis "none" will be turned into "na".` : '',
        'Deliberate AU changes in the creator\'s note and the creator\'s direction are correct by definition.',
        useChat && timed ? 'SPOILER WATCH: the [Story timepoint] block says up to where the character lives. List in "spoilers" every BOT reply that mentions or knows an event of the reference that happens AFTER that point: "msg" = its [#N] number, "quote" = the exact words from that reply (copy them, short), "event" = one Korean line naming the later event. Only events the reference clearly places later; nothing found → []. The creator\'s note wins over the timepoint.' : '',
        loreRef ? 'The linked lorebook is part of the reference for this bot\'s world.' : '',
        'top_fixes: the ids of ALL failed/partial criteria, the one whose fix would improve the bot most first (weight and how often it breaks).',
        // v4.11.3: most criteria pass; writing full notes for them made grading slow without helping the creator
        `KEEP PASSES SHORT: spend the detail on "fail" and "partial" only. For "pass" give "evidence" as the shortest quote that proves it (about 60 characters at most)${useChat ? ' and its "evidence_msg"' : ''}; for "na" leave "evidence" out. For "pass" and "na" leave the keys "applies", "cause", "fix_where", "fix_before", "fix_paste", "fix_note"${canonRef ? ' and "canon_quote"' : ''} out completely; do not write them as "".${subq || canonRef ? ` Still give${subq ? ' every "answers" entry' : ''}${subq && canonRef ? ' and' : ''}${canonRef ? ' "canon_basis"' : ''} for every criterion that needs it, also for passes.` : ''}${subq ? ' A criterion with any "no" answer is never a "pass": write it out in full.' : ''}`,
        funGuard(charData),
        pasteLangRule(charData),
        NO_SHIP_RULE,
        STOCK_RULE,
        'Human-readable strings in natural Korean. JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object:',
        `{"summary": "<2-3 Korean sentences: the verdict in plain words>", "criteria": [{"id": "", "verdict": "pass"|"partial"|"fail"|"na", "applies": "", "evidence": "", "evidence_msg": null,${subq ? ' "answers": "1 yes #<N>; 2 no",' : ''}${canonRef ? ' "canon_basis": "reference"|"creator"|"none", "canon_quote": "",' : ''} "cause": "", "fix_where": "description|personality|scenario|first_mes|mes_example|system_prompt|post_history|char_note|lorebook", "fix_before": "", "fix_paste": "", "fix_note": ""}], "top_fixes": ["<id>"], "strengths": ["<what works, short>"], "missing_info": ["<important canon facts the card lacks>"], "other": [{"problem": "<one Korean sentence>", "evidence": "", "evidence_msg": null, "cause": "", "fix_where": "", "fix_before": "", "fix_paste": "", "fix_note": ""}]${useChat && timed ? ', "spoilers": [{"msg": <N>, "quote": "", "event": ""}]' : ''}${marks.some(x => x.kind !== 'good') ? ', "creator_marks": [{"msg": <N>, "criteria": ["<id>"]}]' : ''}}`,
    ].filter(Boolean).join('\n');
}

/** The answers as rows. Since v4.32.0 they come as one short string ("1 yes #4; 2 no"), which is much faster to write. */
function subAnswers(answers) {
    if (Array.isArray(answers) && !answers.some(x => typeof x === 'string')) return arr(answers);
    return [...arr(Array.isArray(answers) ? answers : [answers]).join('; ').matchAll(/(\d+)\s*[:.)=-]?\s*(yes|no|na)\b(?:[^\d;]*(\d+))?/gi)]
        .map(m => ({ q: Number(m[1]), a: m[2].toLowerCase(), evidence_msg: m[3] ?? null }));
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
        for (const a of subAnswers(c.answers)) {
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
        const missed = Object.keys(got).filter(q => got[q] === 'no').map(q => String(it.qs[q - 1]));
        const next = { ...c, verdict, subq: { total: it.qs.length, yes, no, ...(missed.length ? { missed } : {}) }, ...(thin ? { thin } : {}) };
        if (thin || verdict === 'pass' || verdict === 'na') Object.assign(next, { cause: '', fix_where: '', fix_before: '', fix_paste: '', fix_note: '' });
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
    const canon = new Map(items.filter(it => CRIT_GROUPS_CANON.includes(it.group)).map(it => [String(it.id), it]));
    const criteria = arr(raw.criteria).map(c => {
        if (!c || !canon.has(String(c.id))) return c;
        const next = { ...c };
        const it = canon.get(String(c.id));
        if (fixedBasis(it)) { // v4.25.0: settled once, so a criterion no longer drops in and out of the score between gradings
            next.canon_basis = fixedBasis(it);
            next.canon_quote = String(it.quote || '');
            return next;
        }
        const q = String(c.canon_quote || '').trim();
        next.canon_quote = q && quoteKey(q).length >= 4 && pool.includes(quoteKey(q)) ? truncate(q, 200) : '';
        const basis = ['reference', 'creator', 'none'].includes(c.canon_basis) ? c.canon_basis : '';
        next.canon_basis = basis;
        if (basis === 'none' && c.verdict !== 'na' && CRIT_VERDICT[c.verdict] && !arr(c.creator_mark).length) {
            Object.assign(next, { verdict: 'na', canon_was: c.verdict, cause: '', fix_where: '', fix_before: '', fix_paste: '', fix_note: '' });
        }
        return next;
    });
    return { ...raw, criteria, top_fixes: arr(raw.top_fixes).filter(id => criteria.some(c => String(c?.id) === String(id) && (c.verdict === 'fail' || c.verdict === 'partial'))) };
}

/** How far two gradings of the same chat disagree: each run's score and how many criteria got a different verdict. */
function critWobble(items, a, b, funOf = () => null) {
    const vmap = (d) => Object.fromEntries(arr(d?.criteria).filter(c => c && c.id).map(c => [String(c.id), CRIT_VERDICT[c.verdict] ? c.verdict : 'na']));
    const A = vmap(a); const B = vmap(b);
    const sa = critOverall(items, A, funOf(A)).score; const sb = critOverall(items, B, funOf(B)).score;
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
        const missed = [...new Set([...arr(x?.subq?.missed), ...arr(y?.subq?.missed)])];
        const fix = failing.fix_paste ? failing : base; // where, before and after belong together
        const subq = x?.subq && y?.subq ? { total: x.subq.total + y.subq.total, yes: x.subq.yes + y.subq.yes, no: x.subq.no + y.subq.no, runs: 2, ...(missed.length ? { missed } : {}) } : base.subq;
        return { ...base, verdict, ...(subq ? { subq } : {}), thin: verdict === 'partial' && !!failing.thin, ...(verdict !== 'pass' ? { evidence: failing.evidence || base.evidence, evidence_msg: failing.evidence ? failing.evidence_msg : base.evidence_msg, applies: failing.applies || base.applies, cause: failing.cause || base.cause, fix_where: fix.fix_where || '', fix_before: fix.fix_before || '', fix_paste: fix.fix_paste || '', fix_note: fix.fix_note || '' } : {}) };
    });
    return { ...a, criteria, other: [...arr(a?.other), ...arr(b?.other)], top_fixes: arr(a?.top_fixes).length ? a.top_fixes : b?.top_fixes, strengths: arr(a?.strengths).length ? a.strengths : arr(b?.strengths) };
}

/**
 * Second look at every fail / partial, by a reviewer whose only job is to catch wrong deductions:
 * criteria applied to a situation that does not exist in the chat (e.g. "formal at first meeting"
 * after {{user}} said they are already close), misread evidence, or rules the creator overrode.
 * It may only soften a verdict (fail → partial/na/pass, partial → pass/na), never add failures,
 * so it cannot become one more harsh pass.
 */
async function recheckFails(items, raw, { char, charData, chatLog, profileId, marks = [], refBlock = '' }) {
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
        'Write "reason" as one short natural Korean sentence. "rechecks" holds only the ones you overturn; every deduction that stands goes into "upheld" as its id alone. JSON only, no fences:',
        '{"rechecks": [{"id": "", "decision": "overturn", "verdict": "pass"|"partial"|"na", "reason": ""}], "upheld": ["<id>"]}',
    ].join('\n'), 'eval');
    const block = todo.map(c => {
        const it = byId[String(c.id)];
        return `- [${it.id}] ${it.check || it.text}${it.check ? ` (한국어: ${it.text})` : ''}${it.quote ? `\n    source: ${it.quote}` : ''}\n    first verdict: ${c.verdict}${c.applies ? `\n    reviewer said it applies at: ${c.applies}` : ''}${c.evidence ? `\n    evidence${Number.isFinite(Number(c.evidence_msg)) && c.evidence_msg !== null ? ` (message #${c.evidence_msg})` : ''}: ${truncate(String(c.evidence), 300)}` : ''}${c.cause ? `\n    cause: ${truncate(String(c.cause), 300)}` : ''}`;
    }).join('\n');
    const prompt = [
        String(charData?.authorNote || '').trim() ? `[Creator's note — intentional AU / setting changes]\n${charData.authorNote}` : '',
        timePointBlock(charData),
        caehGuide(charData),
        refBlock,
        `[Character card (for context, not proof)]\n${spreadText(collectCard(char), 8000)}`, // this check writes no fixes
        `[Chat log]\n${chatLog}`,
        marksPromptBlock(marks),
        `[Deductions to re-check]\n${block}`,
        'Now output the JSON.',
    ].filter(Boolean).join('\n\n');
    const data = await requestJson({ system, prompt, profileId, maxTokens: Math.min(12000, 4000 + todo.length * 250), label: '⚖️ 감점 다시 확인 중…', expect: ['rechecks', 'upheld'] });
    const softer = { fail: ['partial', 'na', 'pass'], partial: ['na', 'pass'] };
    const rulings = Object.fromEntries(arr(data?.rechecks).filter(r => r && r.id).map(r => [String(r.id), r]));
    const criteria = arr(raw.criteria).map(c => {
        const r = rulings[String(c?.id)];
        if (!c || !r || r.decision !== 'overturn' || !softer[c.verdict]?.includes(r.verdict)) return c;
        const next = { ...c, verdict: r.verdict, overturned: c.verdict, recheck_note: String(r.reason || '') };
        if (r.verdict === 'pass' || r.verdict === 'na') Object.assign(next, { cause: '', fix_where: '', fix_before: '', fix_paste: '', fix_note: '' });
        return next;
    });
    const n = criteria.filter(c => c?.overturned).length;
    if (n) console.info(LOG, `re-check softened ${n} deduction(s)`);
    return { ...raw, criteria, top_fixes: arr(raw.top_fixes).filter(id => criteria.some(c => String(c?.id) === String(id) && (c.verdict === 'fail' || c.verdict === 'partial'))) };
}

/**
 * v4.31.0: when the reviewer explains a real failure with one of the three things the creator handles (STOCK_RULE), only that
 * explanation and its text go. The criterion stays, so the counts agree, and "카드에 넣기" writes a new text for it.
 */
function cleanStockFix(r) {
    if (isStockNote(r.text) || !isStockNote(r.cause, r.fix_note)) return r; // a criterion the creator wrote about it stays as it is
    return { ...r, cause: '', fix_where: '', fix_before: '', fix_paste: '', fix_note: '' };
}

/** Turns the checklist verdicts into the result shape the rest of the extension uses. */
/**
 * Every criterion the card should be fixed for, most urgent first: the reviewer's order, then fails by weight.
 * thin / unproven = not enough proof for a pass, not something to fix in the card.
 */
function fixList(rows, order = []) {
    const bad = arr(rows).filter(r => !CRIT_DROPPED.includes(r.id) && (r.verdict === 'fail' || (r.verdict === 'partial' && ((!r.thin && !r.unproven) || arr(r.creator_mark).length)))).map(cleanStockFix);
    const rank = (r) => (r.verdict === 'fail' ? 10 : 0) + (r.weight || 1) * 2;
    const at = (r) => { const i = arr(order).map(String).indexOf(String(r.id)); return i < 0 ? Infinity : i; };
    return [...bad].sort((a, b) => (at(a) === at(b) ? rank(b) - rank(a) : at(a) - at(b)));
}

function criteriaToResult(items, data, { validMsgs = null, chat = true, funRead = null, marks = [], replyCount = 0 } = {}) {
    const byId = Object.fromEntries((Array.isArray(data?.criteria) ? data.criteria : []).map(c => [String(c?.id || ''), c]));
    const msgOf = (v) => {
        const n = v === null || v === undefined || v === '' ? NaN : Number(String(v).replace(/^#/, ''));
        return Number.isInteger(n) && (!validMsgs || validMsgs.has(n)) ? n : null; // only numbers that really were in the log
    };
    const rows = items.map(it => {
        const c = byId[it.id] || {};
        const verdict = CRIT_VERDICT[c.verdict] ? c.verdict : 'na';
        return { id: it.id, group: it.group, weight: it.weight || 1, text: it.text, verdict, applies: String(c.applies || ''), overturned: CRIT_VERDICT[c.overturned] ? c.overturned : '', recheck_note: String(c.recheck_note || ''), evidence: String(c.evidence || ''), msg: msgOf(c.evidence_msg), creator_mark: arr(c.creator_mark).map(Number).filter(Number.isInteger), subq: c.subq && Number.isInteger(c.subq.total) ? { total: c.subq.total, yes: Number(c.subq.yes) || 0, no: Number(c.subq.no) || 0, runs: c.subq.runs || 1, ...(arr(c.subq.missed).length ? { missed: arr(c.subq.missed).map(String) } : {}) } : undefined, canon_quote: String(c.canon_quote || ''), canon_basis: String(c.canon_basis || ''), canon_was: CRIT_VERDICT[c.canon_was] ? c.canon_was : '', cause: String(c.cause || ''), fix_where: String(c.fix_where || ''), fix_before: String(c.fix_before || ''), fix_paste: String(c.fix_paste || ''), fix_note: String(c.fix_note || ''), thin: !!c.thin && verdict === 'partial', unproven: !!c.unproven && verdict === 'partial', strict_note: String(c.strict_note || '') };
    });
    const verdicts = Object.fromEntries(rows.map(r => [r.id, r.verdict]));
    const groups = [...new Set(items.map(x => x.group))];
    const categories = groups.map(g => {
        const gr = rows.filter(r => r.group === g);
        const n = (v) => gr.filter(r => r.verdict === v).length;
        return { name: g, score: critScore(items, verdicts, x => x.group === g) ?? 0, comment: `통과 ${n('pass')} · 부분 ${n('partial')} · 실패 ${n('fail')}${n('na') ? ` · 확인 못 함 ${n('na')}` : ''}` };
    }).filter(c => rows.some(r => r.group === c.name && r.verdict !== 'na'));
    const funInfo = funScore(items, verdicts, { read: funRead, marks, replyCount });
    const fun = funInfo ? funInfo.score : null;
    const parts = critOverall(items, verdicts, chat ? fun : null); // a card alone cannot show whether it plays well
    const bad = fixList(rows, data?.top_fixes);
    return {
        overall: parts.score ?? 0, parts, fun: fun ?? undefined, ...(funInfo ? { fun_info: funInfo } : {}), ...(funRead ? { fun_read: funRead } : {}), summary: dropFunTalk(data?.summary),
        categories, criteria: rows, top_fixes: bad.map(r => r.id),
        strengths: (Array.isArray(data?.strengths) ? data.strengths.map(String) : []).filter(x => fun === null || fun >= FUN_GOOD || !FUN_WORDS.test(x)),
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
    const rows = arr(r.criteria).filter(x => !CRIT_DROPPED.includes(x.id)).map(cleanStockFix); // dropped ones only sit in results saved before v4.30.0
    const ch = critChanges(prevEntry?.result, r);
    const fixes = fixList(rows, r.top_fixes); // from the verdicts, so results saved before v4.30.0 show all of them too
    const others = arr(r.other);
    const fixGroups = [...groupFixes(fixes), ...others.map(x => [x])];
    const char = getCurrentCharacter();
    const nowText = (x) => { const key = normalizeField(x.fix_where); const t = x.fix_before && key !== 'lorebook' ? rawCardValue(char, key) : ''; const hit = t && cardSpot(t, x.fix_before, quoteNames()); return hit ? t.slice(hit.at, hit.at + hit.len) : ''; };
    const swap = (x) => { const now = nowText(x); return `<div class="bt-fix-swap">${now ? `<div><span>지금</span><p>${escapeHtml(now)}</p></div>` : ''}<div class="to"><span>${now ? '바꿀 문장' : '넣을 문장'}</span><p>${escapeHtml(x.fix_paste)}</p></div></div>`; };
    const pick = (x) => `<label class="bt-fixcheck"><input type="checkbox" class="bt-fix-pick" value="${escapeHtml(x.id)}" checked><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span><b>${escapeHtml(x.text)}</b></label><span class="bt-tag bt-fix-done" hidden>넣었어요</span>${x.other ? '<span class="bt-tag">기준표 밖</span>' : verdictTag(x.verdict)}`;
    const why = (x) => `
          ${x.fix_paste ? swap(x) : '<p class="bt-note">바꿀 문장은 “카드에 넣기”를 누르면 만들어요.</p>'}
          ${x.applies ? `<p class="bt-crit-cause"><span>상황</span>${escapeHtml(x.applies)}</p>` : ''}
          ${x.evidence ? `<blockquote class="bt-quote">${escapeHtml(x.evidence)}</blockquote>` : ''}${goto(x)}
          ${x.cause ? `<p class="bt-crit-cause"><span>원인</span>${escapeHtml(x.cause)}</p>` : ''}`;
    const fixCard = ([x, ...mates]) => `
        <article class="bt-crit-fix" data-crit="${escapeHtml(x.id)}" data-kinds="${groupKinds([x, ...mates]).join(' ')}">
          <div class="bt-crit-fix-head">${pick(x)}</div>
          ${markNote(x)}
          ${x.fix_note ? `<p class="bt-fix-note">${escapeHtml(x.fix_note)}</p>` : ''}
          ${mates.length ? `<div class="bt-fix-mates"><p class="bt-note">비슷한 문제 ${mates.length}개도 같이 고쳐요</p>${mates.map(m => `<div class="bt-fix-mate" data-crit="${escapeHtml(m.id)}">${pick(m)}</div>`).join('')}</div>` : ''}
          <details class="bt-fix-more"><summary>${ico('chevron-down')}<span>${x.fix_paste ? '바꿀 문장과 이유' : '이유 보기'}</span></summary>
          ${why(x)}
          ${mates.map(m => `<div class="bt-fix-matewhy"><b>${escapeHtml(m.text)}</b>${markNote(m)}${why(m)}</div>`).join('')}
          <div class="bt-actions bt-fix-one"><button type="button" class="bt-btn bt-btn-sm bt-critapply" data-idx="${escapeHtml(x.id)}" data-group="${escapeHtml([x, ...mates].map(m => m.id).join('|'))}">${ico('file-import')}<span>${mates.length ? '이 묶음만 넣기' : '이것만 넣기'}</span></button>${x.fix_paste ? `<button type="button" class="bt-btn bt-btn-sm bt-critcopy" data-idx="${escapeHtml(x.id)}">${ico('copy')}<span>문장 복사</span></button>` : ''}${x.other ? `<button type="button" class="bt-btn bt-btn-sm bt-other-add" data-idx="${escapeHtml(x.id)}">${ico('plus')}<span>기준으로 추가</span></button>` : ''}</div>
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
              ${x.canon_quote ? `<p class="bt-crit-cause"><span>${x.canon_basis === 'creator' ? '내 설정' : '원작'}</span>${escapeHtml(x.canon_quote)}</p>` : ''}
              ${x.canon_was && x.verdict === 'na' ? `<p class="bt-note">${ico('book-open')} 원작 자료에서 근거를 찾지 못해서 점수에서 뺐어요 (AI 판정: ${escapeHtml(CRIT_VERDICT[x.canon_was]?.label || x.canon_was)}).</p>` : x.canon_basis === 'none' ? `<p class="bt-note">${ico('book-open')} 원작 자료에 이 기준의 근거 문장이 없어요.</p>` : ''}
              ${x.cause ? `<p class="bt-crit-cause"><span>원인</span>${escapeHtml(x.cause)}</p>` : ''}
              ${x.fix_note ? `<p class="bt-crit-cause"><span>고치기</span>${escapeHtml(x.fix_note)}</p>` : ''}
              ${x.fix_paste ? `<div class="bt-paste-wrap"><pre class="bt-paste">${escapeHtml(x.fix_paste)}</pre><span class="bt-paste-actions">${copyBtn('bt-critcopy', x.id)}${applyBtn('bt-critapply', x.id)}</span></div>` : ''}
            </div>
          </details>`).join('')}
        </div>`).join('');
    const count = (v) => rows.filter(x => x.verdict === v).length;
    const skipped = count('fail') + count('partial') - fixes.length;
    // like a test paper: one cell per criterion, worst last
    const kinds = ['pass', 'partial', 'fail', 'na'].filter(count);
    const strip = `<div class="bt-strip"><div class="bt-strip-cells" aria-hidden="true">${kinds.map(v => `<i class="${v}"></i>`.repeat(count(v))).join('')}</div>
        <ul>${kinds.map(v => `<li class="${v}">${CRIT_VERDICT[v].label} <b>${count(v)}</b></li>`).join('')}</ul></div>`;
    const spoilers = arr(r.spoilers);
    const head = `
        ${spoilers.length ? `<section class="bt-card bt-spoilers">${cardHead('Spoiler watch', `원작 시점 이후 일을 말한 답장 ${spoilers.length}개`, '정해 둔 원작 시점보다 뒤에 일어나는 일을 봇이 알고 말했어요. 원작 탭의 시점 칸과 카드 내용을 확인해 주세요.')}
          <div class="bt-stack">${spoilers.map(x => `<article class="bt-spoiler">
            ${x.event ? `<p class="bt-crit-cause"><span>나중 일</span>${escapeHtml(x.event)}</p>` : ''}
            <blockquote class="bt-quote">${escapeHtml(x.quote)}</blockquote>${goto(x)}</article>`).join('')}</div></section>`
            : (r.spoilers ? `<p class="bt-note bt-spoiler-none">${ico('clock')} 정한 원작 시점 이후의 일을 말한 답장은 없었어요.</p>` : '')}
        ${fixes.length + others.length ? `<section class="bt-card bt-card-accent" id="bt_fixfirst">${cardHead('Fix first', `고칠 것 ${fixes.length + others.length}개`, '넣을 것만 체크하고 아래 버튼을 눌러요. 넣기 전에 바뀌는 문장을 전부 보여 줘요.')}
          ${fixBarHtml(fixGroups)}
          <div class="bt-stack">${fixGroups.map(fixCard).join('')}</div>
          ${others.length ? `<p class="bt-note">‘기준표 밖’ ${others.length}개는 기준표에 없는 문제라 점수에는 안 들어가요. 계속 확인하고 싶으면 “이유 보기”나 “바꿀 문장과 이유”를 펼쳐서 기준으로 추가해 주세요.</p>` : ''}
          ${skipped ? `<p class="bt-note">“부분” ${skipped}개는 카드 문제가 아니라 근거가 모자란 기준이라 뺐어요. 대화가 길어지면 다시 채점돼요.</p>` : ''}
          <div class="bt-dock"><button type="button" class="bt-btn bt-btn-primary bt-btn-wide" id="bt_fix_put">${ico('file-import')}<span></span></button></div></section>`
            : `<section class="bt-card bt-summary">${ico('circle-check')}<div class="bt-prose"><p>${count('partial') ? '카드에서 고칠 문제는 없어요. “부분”은 근거가 모자란 기준이에요. 대화를 더 길게 해서 다시 평가해 보세요.' : '실패하거나 부분 통과한 기준이 없어요.'}</p></div></section>`}`;
    const tail = `
        ${ch && (ch.up.length || ch.down.length) ? `<section class="bt-card bt-crit-changes">${cardHead('', '지난 평가와 달라진 기준')}
          ${ch.up.map(x => `<p class="up">${ico('arrow-up')} ${escapeHtml(x.text)} <small>${CRIT_VERDICT[x.from].label} → ${CRIT_VERDICT[x.to].label}</small></p>`).join('')}
          ${ch.down.map(x => `<p class="down">${ico('arrow-down')} ${escapeHtml(x.text)} <small>${CRIT_VERDICT[x.from].label} → ${CRIT_VERDICT[x.to].label}</small></p>`).join('')}
        </section>` : ''}
        <details class="bt-card bt-fold-card bt-crit-list"><summary>${ico('list-check')}<span>기준별 근거</span><small>${rows.length}개</small>${ico('chevron-down')}</summary>
          <p class="bt-note">줄을 누르면 근거 대사와 원인을 볼 수 있어요.</p>${list}</details>`;
    return { strip, head, tail };
}

function bindCriteriaResult(el, r, time = 0) {
    const byId = Object.fromEntries([...arr(r.criteria).map(cleanStockFix), ...arr(r.other)].map(x => [x.id, x]));
    const char = getCurrentCharacter();
    shownFixes = { avatar: char?.avatar, time };
    el.querySelectorAll('.bt-fix-mate .bt-fix-pick').forEach(x => x.addEventListener('change', countPickedFixes));
    bindFixBar(el);
    el.querySelectorAll('.bt-other-add').forEach(b => b.addEventListener('click', async () => {
        const x = byId[b.dataset.idx];
        if (!x || b.classList.contains('disabled') || !char || getCurrentCharacter()?.avatar !== char.avatar) return;
        const cd = await loadCharData(char);
        if (!cd.criteria) return;
        if (!arr(cd.criteria.items).some(it => it.id === x.id)) cd.criteria.items.push({ id: x.id, src: 'custom', on: true, group: '성격·가치관', weight: 2, text: `이 문제가 다시 나오지 않음: ${x.text}`, check: `This problem does not happen again: ${x.text}` });
        if (await saveCharData(char, cd) === false) return;
        b.classList.add('disabled'); b.querySelector('span').textContent = '추가했어요';
        renderCriteriaCard(cd); renderBenchNote(cd); refreshCollapsibles();
        toastr.success('기준표에 넣었어요. 문장은 준비 탭의 평가 기준표에서 고칠 수 있어요. 다음 평가부터 새 기준으로 채점해요.');
    }));
    $id('fix_put')?.addEventListener('click', () => openFixPlan(pickedFixes().map(id => byId[id]).filter(Boolean)));
    countPickedFixes();
    if (char) loadCharData(char).then(markFixesApplied);
    el.querySelectorAll('.bt-gotomsg').forEach(b => b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); gotoChatMessage(Number(b.dataset.mes), b.dataset.chat || ''); }));
    el.querySelectorAll('.bt-critcopy').forEach(b => b.addEventListener('click', (e) => { e.preventDefault(); copyText(byId[b.dataset.idx]?.fix_paste || ''); }));
    el.querySelectorAll('.bt-critapply').forEach(b => b.addEventListener('click', (e) => {
        e.preventDefault();
        openFixPlan((b.dataset.group || b.dataset.idx).split('|').map(id => byId[id]).filter(Boolean));
    }));
}

