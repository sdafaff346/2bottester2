// ---------------------------------------------------------------------------
// 고칠 것 한꺼번에 넣기 (v4.31.0)
//  - one AI call reads the WHOLE card and the linked lorebook, and turns every picked problem into exact edits:
//    "this sentence → that sentence", in any field or in an existing lorebook entry
//  - the extension puts the edits in itself, so nothing else in the card can change
//  - everything put in together is one change: compared once, confirmed or undone together
// ---------------------------------------------------------------------------

/** Lorebook text the planner reads, and what one entry may take of it. */
const FIX_LORE_CHARS = 16000;
const FIX_LORE_ENTRY = 2500;

/**
 * Where a quoted sentence stands in a text: { at, len } or null. Line breaks, spaces and quotation marks may
 * differ, and a macro counts as the name it stands for (the grader saw the card with the names filled in).
 */
function cardSpot(text, quote, names = {}) {
    const q = String(quote ?? '').trim();
    if (!q) return null;
    const at = String(text).indexOf(q);
    if (at >= 0) return { at, len: q.length };
    const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const either = (macro, name) => (name ? `(?:\\{\\{${macro}\\}\\}|${esc(name)})` : `\\{\\{${macro}\\}\\}`);
    const cut = [names.char, names.user].filter(Boolean).map(esc);
    const re = new RegExp(`(\\{\\{(?:char|user)\\}\\}|\\s+|["“”]|['‘’]${cut.length ? `|${cut.join('|')}` : ''})`, 'i');
    const src = q.split(re).filter(Boolean).map(p => {
        if (/^\{\{char\}\}$/i.test(p) || p === names.char) return either('char', names.char);
        if (/^\{\{user\}\}$/i.test(p) || p === names.user) return either('user', names.user);
        if (/^\s+$/.test(p)) return '\\s+';
        if (/^["“”]$/.test(p)) return '["“”]';
        if (/^['‘’]$/.test(p)) return "['‘’]";
        return esc(p);
    }).join('');
    const m = new RegExp(src, 'i').exec(String(text));
    return m && m[0] ? { at: m.index, len: m[0].length } : null;
}

const quoteNames = () => ({ char: String(getCurrentCharacter()?.name || ''), user: String(ctx().name1 || '') });

/** Puts edits into one text, one after another. An edit whose sentence is not there any more is left out and reported. */
function applyEdits(text, edits, names = {}) {
    let out = String(text ?? '');
    const missed = [];
    for (const e of edits) {
        const add = String(e.after ?? '');
        if (e.how === 'append') { out = out.trim() ? `${out.replace(/\s+$/, '')}\n${add}` : add; continue; }
        const hit = cardSpot(out, e.before, names);
        if (!hit) { missed.push(e); continue; }
        const end = hit.at + hit.len;
        if (e.how === 'insert') out = `${out.slice(0, end)}${/^\s*(?:\n|$)/.test(out.slice(end)) ? '\n' : ' '}${add}${out.slice(end)}`;
        else if (add.trim()) out = out.slice(0, hit.at) + add + out.slice(end);
        else { // a sentence taken out leaves no empty line or double space behind
            const head = out.slice(0, hit.at); const tail = out.slice(end);
            out = /(?:^|\n)[ \t]*$/.test(head) ? head.replace(/[ \t]*$/, '') + tail.replace(/^[ \t]*\n?/, '') : head.replace(/[ \t]+$/, '') + tail;
        }
    }
    return { text: out, missed };
}

/** The planner's answer → edits that can really be made. Every "before" is checked against the card first. */
function readFixPlan(data, { rows, texts, lore, names = {}, canAdd = false }) {
    const known = new Map(rows.map(r => [String(r.id), r]));
    const edits = [];
    for (const e of arr(data?.edits)) {
        const ids = [...new Set(arr(e?.ids).map(String).filter(id => known.has(id)))];
        const after = String(e?.after ?? '').trim();
        const before = String(e?.before ?? '').trim();
        const where = String(e?.where || '').trim().toLowerCase();
        if (!ids.length || (!after && !before) || after === before) continue;
        const base = { ids, after, note: truncate(String(e.note || ''), 300), on: true };
        if (/^lore[_ -]?new$/.test(where)) {
            if (!canAdd || !after) continue;
            edits.push({ ...base, kind: 'lore', how: 'new', before: '', name: truncate(String(e.name || '새 항목'), 80), keys: aiKeyList(e.keys) });
            continue;
        }
        const n = Number(/^lore\D*(\d+)$/.exec(where)?.[1]);
        const entry = n ? lore.find(x => x.id === n) : null;
        if (n && !entry) continue;
        const key = entry ? '' : normalizeField(where);
        if (!entry && key === 'lorebook') continue;
        const text = entry ? entry.before : String(texts[key] ?? '');
        let how = e.how === 'insert' ? 'insert' : before ? 'replace' : 'append';
        const hit = before ? cardSpot(text, before, names) : null;
        if (how === 'insert' && !hit) how = 'append';
        if (how !== 'replace' && !after) continue;
        // the sentence to replace is not in the card: offered as an addition, but the creator has to tick it
        const lost = how === 'replace' && !hit;
        if (lost && !after) continue;
        edits.push({
            ...base, ...(entry ? { kind: 'lore-edit', world: entry.book, uid: entry.uid, name: entry.name } : { kind: 'field', field: key }),
            how: lost ? 'append' : how, before: hit && how !== 'append' ? text.slice(hit.at, hit.at + hit.len) : '', on: !lost, lost,
        });
    }
    const done = new Set(edits.flatMap(e => e.ids));
    const why = new Map(arr(data?.skipped).map(x => [String(x?.id), String(x?.why || '')]));
    return { edits, skipped: rows.filter(r => !done.has(String(r.id))).map(r => ({ id: r.id, text: r.text, why: truncate(why.get(String(r.id)) || '', 200) })) };
}

function fixPlanSystem(cd, { hasLore, canAdd }) {
    const wheres = [...Object.keys(APPLY_FIELDS).filter(k => k !== 'lorebook'), ...(hasLore ? ['lore#<number>'] : []), ...(canAdd ? ['lore_new'] : [])];
    return withCustom([
        'You edit a SillyTavern character card. A reviewer found the problems listed below in real replies of the bot. Fix ALL of them together with the smallest set of exact edits. You are a careful copy editor, not a rewriter.',
        'HOW:',
        '- First find what in the card causes each problem. Prefer changing the sentence that causes it over adding a new one. Look in every part: the example dialogue and the lorebook often show the opposite of what the description says, and the bot copies what it is shown.',
        '- When several parts say the wrong thing, edit each of them. The card must not contradict itself afterwards. When one edit solves several problems, list all their ids.',
        '- "how": "replace" = "before" is swapped for "after" ("after" may be "" to take a sentence out). "insert" = "after" is put right behind the sentence in "before". "append" = "after" goes at the end of the part, "before" is "": only when no place fits.',
        '- "before" is copied character by character from that part, macros included: one sentence or one line, long enough to occur only once. Never join lines, shorten or correct it. Two edits never use the same "before".',
        '- "after" is one or two sentences in the same style and formatting as the lines around it: what sets the reaction off, what the character does or says then, and how strong it is. No rule lists, no emphasis words (MUST, NEVER, 반드시, 절대), no comments.',
        '- The reviewer\'s draft text is only a hint. The creator\'s direction and the quoted sources win over it.',
        '- Keep the character\'s flaws at full strength. Never make them nicer, blander or more talkative to please {{user}}.',
        hasLore ? '- An existing lorebook entry that is wrong or says the opposite is edited in place with "where": "lore#<its number>".' : '',
        canAdd ? '- "lore_new" only for something needed when a certain place, person or thing comes up; give "name" and 2-6 "keys" people really type in the chat. How the character speaks or feels belongs in the card.' : '',
        '- A problem the card cannot solve (it comes from the model or the preset) goes in "skipped" with one plain Korean sentence why.',
        `- ${macroNameRule()}`,
        pasteLangRule(cd, { keys: canAdd }), caehGuide(cd), botTypeGuide(cd), NO_SHIP_RULE, funGuard(cd), STOCK_RULE,
        '"note": one short plain Korean sentence: what changes in the bot\'s replies.',
        `JSON only, no fences: {"edits": [{"ids": ["<problem id>"], "where": "${wheres.join('|')}", "how": "replace"|"insert"|"append", "before": "", "after": "", "note": ""${canAdd ? ', "name": "", "keys": []' : ''}}], "skipped": [{"id": "", "why": ""}]}`,
    ].filter(Boolean).join('\n'), 'global');
}

/** One AI call: the picked problems → edits over the whole card and the linked lorebooks. */
async function planFixes(char, cd, rows) {
    const found = await loreFitEntries(char).catch(() => ({ items: [] }));
    let room = FIX_LORE_CHARS;
    const lore = found.items.filter(x => { const n = Math.min(x.before.length, FIX_LORE_ENTRY) + 80; if (n > room) return false; room -= n; return true; });
    const texts = Object.fromEntries(Object.keys(APPLY_FIELDS).filter(k => k !== 'lorebook').map(k => [k, rawCardValue(char, k)]));
    const canAdd = !!charWorldName(char);
    const sheet = new Map(critItems(cd).map(x => [String(x.id), x]));
    const line = (label, v) => (String(v || '').trim() ? `\n  ${label}: ${truncate(String(v).trim(), 600)}` : '');
    const prompt = [
        `[Character: ${char.name}]`,
        String(cd.authorNote || '').trim() ? `[Creator's note — deliberate settings, they win]\n${truncate(cd.authorNote, 3000)}` : '',
        timePointBlock(cd), chosenDirectionBlock(cd),
        `[The card, part by part]\n${Object.entries(texts).map(([k, v]) => `<<<${k}\n${v.trim() ? v : '(empty)'}\n${k}>>>`).join('\n\n')}`,
        lore.length ? `[Lorebook entries]\n${lore.map(x => `lore#${x.id} ${x.name} (${x.constant ? 'always on' : `keywords: ${x.beforeKeys.slice(0, 12).join(', ')}`})\n${truncate(x.before, FIX_LORE_ENTRY)}`).join('\n\n')}` : '',
        `[Problems to fix]\n${rows.map(r => {
            const it = sheet.get(String(r.id)) || {};
            return `- [${r.id}] ${it.check || r.text}${it.check ? ` (한국어: ${r.text})` : ''}${line('source', r.canon_quote || it.quote)}${line('where it showed', r.applies)}${line('the bot\'s line', r.evidence)}${line('failed checks', arr(r.subq?.missed).join(' / '))}${line('cause', r.cause || r.strict_note)}${line('reviewer\'s draft', r.fix_paste && `${r.fix_where || ''}: ${r.fix_paste}`)}`;
        }).join('\n')}`,
        'Now output the JSON.',
    ].filter(Boolean).join('\n\n');
    const data = await requestJson({ system: fixPlanSystem(cd, { hasLore: lore.length > 0, canAdd }), prompt, profileId: getSettings().evalProfile, maxTokens: Math.min(16000, 6000 + rows.length * 500), label: `🧩 고칠 문장 ${rows.length}개를 카드에 맞추는 중…`, expect: ['edits', 'skipped'] });
    const plan = readFixPlan(data, { rows, texts, lore, names: quoteNames(), canAdd });
    const asked = userAsked(cd);
    plan.edits = plan.edits.map(e => ({ ...e, after: editUserOut(e.after, e.how === 'replace' ? e.before : '', asked) })).filter(e => e.after || (e.how === 'replace' && e.before));
    return { ...plan, loreLeft: found.items.length - lore.length };
}

/** True once nothing waits for a decision; asks when an earlier change does. */
async function settleOpenChange(char) {
    const c = ctx();
    const cd = await loadCharData(char);
    const open = openUnverified(cd);
    if (!open) return true;
    const ok = saidYes(await c.callGenericPopup(`앞에 적용한 “<span class="bt-long-name">${escapeHtml(open.verify.label || open.label || '')}</span>” 수정이 아직 확정되지 않았어요. 확정하지 않고 또 고치면 어떤 게 효과 있었는지 알 수 없어요.<br><br><b>확정하고 계속</b>: 앞 수정을 그대로 두고 계속 · <b>취소</b>: 돌아가기 (도구 → 적용 기록에서 비교하고 고를 수 있어요)`, c.POPUP_TYPE.CONFIRM, '', { okButton: '확정하고 계속', cancelButton: '취소' }));
    if (!ok) return false;
    // a comparison cut off halfway may have left the old text in the card
    try { if ((await restoreAfterSide(groupOf(cd, open))).unknown.length) throw new Error(editorProblem()); } catch (e) { btError(`앞 수정을 확정하지 못했어요: ${e.message}`); return false; }
    await setVerifyState(char, open.id, { state: open.verify.result ? 'confirmed' : 'accepted', a: undefined, b: undefined });
    return true;
}

/** What a comparison will cost, in tests and AI calls. */
function verifyCostText(cd, char, targets = []) {
    const s = getSettings();
    const runs = arr(cd.runs).filter(r => r.eval && !r.before && !r.lang && (r.epoch ?? -1) === (cd.cardEpoch || 0) && (!r.cardHash || r.cardHash === cardHashNow(char)));
    const n = verifyCount();
    const unseen = targets.filter(t => runs.length && runs.every(r => (r.eval.crit?.[t.id] || 'na') === 'na'));
    const noScene = targets.length > 0 && unseen.length * 2 > targets.length;
    const reuse = noScene ? 0 : Math.min(n, runs.filter(r => JSON.stringify(r.script) === JSON.stringify(runs[0].script)).length);
    const turns = (runs[0]?.script?.length || Math.max(1, Number(s.turns) || 5)) + (noScene ? Math.min(2, unseen.length) : 0);
    const tests = 2 * n - reuse;
    const grade = s.evalMode === 'classic' ? 1 : (s.evalTwice ? 2 : 1) + (s.failRecheck ? 1 : 0) + (s.passRecheck ? 1 : 0) + 1;
    return `같은 메시지로 수정 전 ${n}번, 수정 후 ${n}번 테스트해요. ${noScene ? '지금까지 한 테스트에는 이 문제가 드러날 장면이 없어서 장면을 더 넣어요. ' : ''}${reuse ? `이미 한 테스트 ${reuse}번은 다시 써요. ` : ''}새로 할 테스트는 ${turns}턴짜리 ${tests}번이고, AI를 약 ${tests * (turns + grade)}번 불러요. 끝나면 지금 채팅으로 돌아와요.`;
}

const editPlace = (e) => (e.kind === 'field' ? APPLY_FIELDS[e.field].label : e.kind === 'lore' ? '로어북 새 항목' : `로어북: ${e.name}`);

function fixPlanHtml(plan, rows, cost, on) {
    const name = new Map(rows.map(r => [String(r.id), r.text]));
    return `
        <h3>바꿀 곳 ${plan.edits.length}군데</h3>
        <p class="bt-apply-note">빼고 싶은 것은 체크를 풀고, 문장은 바로 고쳐도 돼요. 여기 없는 문장은 하나도 안 바뀌어요.</p>
        ${plan.edits.map((e, i) => `
        <section class="bt-plan-edit" data-i="${i}">
            <label class="bt-plan-head"><input type="checkbox" class="bt-plan-on" ${e.on ? 'checked' : ''}><b>${escapeHtml(editPlace(e))}</b><small>${e.lost ? '끝에 넣기' : !e.after ? '빼기' : e.how === 'replace' ? '바꾸기' : '새로 넣기'}</small></label>
            <p class="bt-apply-note">${e.ids.map(id => escapeHtml(name.get(id) || id)).join(' · ')}</p>
            ${e.lost ? `<p class="bt-apply-warn">${ico('triangle-exclamation')} AI가 바꾸려던 문장을 카드에서 못 찾았어요. 체크하면 칸 끝에 새로 넣어요.</p>` : ''}
            ${e.how === 'replace' ? `<div class="bt-plan-now"><span>지금</span><p>${escapeHtml(e.before)}</p></div>` : e.before ? `<div class="bt-plan-now"><span>이 문장 뒤에</span><p>${escapeHtml(truncate(e.before, 200))}</p></div>` : ''}
            ${e.kind === 'lore' ? `<label>항목 이름 <input type="text" class="bt-plan-name" value="${escapeHtml(e.name)}"></label><label>키워드 <small>(쉼표로 구분)</small> <input type="text" class="bt-plan-keys" value="${escapeHtml(e.keys.join(', '))}"></label>` : ''}
            <label class="bt-plan-new"><span>${e.how === 'replace' ? '바꾼 뒤' : '넣을 문장'}</span><textarea class="bt-plan-after" rows="${Math.min(8, Math.max(2, Math.ceil(e.after.length / 45)))}" ${e.how === 'replace' ? 'placeholder="비워 두면 위 문장을 빼요"' : ''}>${escapeHtml(e.after)}</textarea></label>
            ${e.note ? `<p class="bt-apply-note">${escapeHtml(e.note)}</p>` : ''}
        </section>`).join('')}
        ${plan.skipped.length ? `<div class="bt-apply-conflicts"><b>카드에서 못 고친 것 ${plan.skipped.length}개</b><ul>${plan.skipped.map(x => `<li>${escapeHtml(x.text)}${x.why ? ` — ${escapeHtml(x.why)}` : ''}</li>`).join('')}</ul></div>` : ''}
        ${plan.loreLeft ? `<p class="bt-apply-note">로어북이 길어서 항목 ${plan.loreLeft}개는 AI가 못 봤어요.</p>` : ''}
        <label class="bt-apply-verify"><input type="checkbox" class="bt-apply-verify-on" ${on ? 'checked' : ''}> 넣은 뒤 <b>수정 전·후를 한 번에 비교</b>하기<small>${escapeHtml(cost)}</small></label>`;
}

let planBusy = false; // from the press to the end of the window: a second press must not start another one

/** rows = failed / partial criteria the creator picked. Shows every edit first; nothing is written before 넣기. */
async function openFixPlan(rows) {
    const char = getCurrentCharacter();
    const c = ctx();
    if (planBusy || !rows.length) return;
    if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
    if (!c.callGenericPopup) { copyText(rows.map(r => r.fix_paste).filter(Boolean).join('\n')); return; }
    if (c.menuType === 'create') { toastr.warning('새 캐릭터 만들기 화면에서는 적용할 수 없어요'); return; }
    if (verifying || running) { toastr.warning('지금 하는 작업이 끝난 뒤에 눌러 주세요'); return; }
    if (!editorBelongsTo(char)) { toastr.warning(editorProblem()); return; }
    planBusy = true;
    try {
        if (!await settleOpenChange(char)) return;
        const cd = await loadCharData(char);
        running = true;
        stopRequested = false;
        updateRunState();
        let plan = null;
        try {
            plan = await planFixes(char, cd, rows);
            if (getCurrentCharacter()?.avatar !== char.avatar) throw new Error('그사이 다른 캐릭터로 바뀌었어요');
            setStatus(plan.edits.length ? `✅ 바꿀 곳 ${plan.edits.length}군데를 찾았어요` : '⚠️ 카드에서 바꿀 곳을 못 찾았어요');
        } catch (e) {
            console.error(LOG, e);
            setStatus(`❌ 고칠 문장 만들기 실패: ${e.message}`);
            btError(`고칠 문장 만들기 실패: ${e.message}`);
            return;
        } finally {
            running = false;
            updateRunState();
        }
        if (!plan.edits.length) {
            await c.callGenericPopup(`<h3>카드에서 바꿀 곳을 못 찾았어요</h3><ul>${plan.skipped.map(x => `<li>${escapeHtml(x.text)}${x.why ? ` — ${escapeHtml(x.why)}` : ''}</li>`).join('')}</ul><p>카드보다 모델이나 프리셋 때문일 수 있어요.</p>`, c.POPUP_TYPE.CONFIRM, '', { okButton: '확인', cancelButton: '닫기' });
            return;
        }
        const s = getSettings();
        const wrap = document.createElement('div');
        wrap.className = 'bt-apply-dialog bt-plan-dialog';
        wrap.innerHTML = fixPlanHtml(plan, rows, verifyCostText(cd, char, rows), s.verifyAfterApply !== false);
        for (;;) {
            if (!saidYes(await c.callGenericPopup(wrap, c.POPUP_TYPE.CONFIRM, '', { okButton: '카드에 넣기', cancelButton: '취소', wide: true, allowVerticalScrolling: true }))) return;
            if (getCurrentCharacter()?.avatar !== char.avatar) { toastr.warning('그사이 캐릭터가 바뀌어서 넣지 않았어요'); return; }
            const picked = readPlanForm(wrap, plan.edits, char);
            // the window opens again with everything typed so far still in it
            if (!picked.length) { toastr.warning('넣을 것을 하나 이상 체크해 주세요'); continue; }
            if (picked.some(e => e.kind === 'lore' && !e.keys.length)) { toastr.warning('로어북 새 항목에 키워드를 하나 이상 적어 주세요'); continue; }
            const verify = wrap.querySelector('.bt-apply-verify-on').checked;
            if (s.verifyAfterApply !== verify) { s.verifyAfterApply = verify; saveSettings(); }
            await commitEdits(char, picked, rows, verify);
            return;
        }
    } catch (e) {
        console.error(LOG, e);
        btError(`적용 실패: ${e.message}`);
    } finally { planBusy = false; }
}

/** The ticked edits with what the creator typed in the window. */
function readPlanForm(wrap, edits, char) {
    return [...wrap.querySelectorAll('.bt-plan-edit')].filter(el => el.querySelector('.bt-plan-on').checked).map(el => {
        const e = edits[Number(el.dataset.i)];
        const after = userNameToMacro(el.querySelector('.bt-plan-after').value.trim(), char).text;
        return { ...e, after, ...(e.kind === 'lore' ? { name: el.querySelector('.bt-plan-name').value.trim() || '새 항목', keys: el.querySelector('.bt-plan-keys').value.split(/[,，、]/).map(x => x.trim()).filter(Boolean) } : {}) };
    }).filter(e => e.after || e.how === 'replace');
}

/** Takes changes that could not be logged out again, so no original text is lost. Text changed since stays. */
async function putBack(char, logs) {
    for (const x of logs) {
        try {
            if (x.kind === 'field') { if (isOpenChar(char) && sameText(readField(x.field), x.after)) writeField(x.field, x.before, char); }
            else if (x.kind === 'lore') await removeLoreEntry(x.world, x.uid);
            else await writeLoreEntry(x, (e) => { if (sameText(e.content, x.after)) e.content = x.before; });
        } catch (e) { console.error(LOG, 'not put back', x.label, e); }
    }
    await flushCardSaves(char);
}

/** Writes the edits: one log entry per field / lorebook entry, tied together by `group`, compared as one change. */
async function commitEdits(char, edits, rows, verify, { crit = true, tag = '' } = {}) {
    const names = quoteNames();
    const cd = await loadCharData(char);
    const epochBefore = cd.cardEpoch || 0;
    const beforeHash = cardHashNow(char);
    const fieldsBefore = cardFieldsNow(char);
    const loreBefore = await loreStateOf(char);
    const text = new Map(rows.map(r => [String(r.id), r.text]));
    const crits = (list) => [...new Set(list.flatMap(e => e.ids))].map(id => ({ id, text: text.get(id) || '' }));
    const logs = []; const put = []; let missed = 0; let failed = null;
    const took = (list, bad, log) => { missed += bad.length; const ok = list.filter(e => !bad.includes(e)); put.push(...ok); logs.push({ ...log, crits: crits(ok) }); };
    try {
        for (const field of new Set(edits.filter(e => e.kind === 'field').map(e => e.field))) {
            const list = edits.filter(e => e.kind === 'field' && e.field === field);
            const before = readField(field);
            if (before === null) throw new Error(editorProblem());
            const r = applyEdits(before, list, names);
            if (sameText(r.text, before)) { missed += list.length; continue; }
            writeField(field, r.text, char);
            took(list, r.missed, { kind: 'field', field, label: `${APPLY_FIELDS[field].label}${tag ? ` (${tag})` : ''}`, before, after: r.text, quietVersion: true });
        }
        const saved = await flushCardSaves(char);
        if (!saved) verify = false;
        for (const id of new Set(edits.filter(e => e.kind === 'lore-edit').map(e => `${e.world}\n${e.uid}`))) {
            const list = edits.filter(e => e.kind === 'lore-edit' && `${e.world}\n${e.uid}` === id);
            const { world, uid, name } = list[0];
            const data = await loadWorld(world);
            const entry = data?.entries?.[uid];
            if (!entry) { missed += list.length; continue; }
            const before = String(entry.content || '');
            const r = applyEdits(before, list, names);
            if (sameText(r.text, before)) { missed += list.length; continue; }
            entry.content = r.text;
            await saveWorld(world, data);
            try { ctx().reloadWorldInfoEditor?.(world, true); } catch { /* optional */ }
            took(list, r.missed, { kind: 'lore-edit', world, uid, label: `로어북: ${name}${tag ? ` (${tag})` : ''}`, before, after: r.text });
        }
        for (const e of edits.filter(x => x.kind === 'lore')) {
            const world = charWorldName(char);
            const uid = await addLoreEntry(world, { comment: e.name, keys: e.keys, content: e.after });
            took([e], [], { kind: 'lore', world, uid, keys: e.keys, label: `로어북: ${e.name}`, after: e.after });
        }
    } catch (e) { failed = e; } // what was written so far still has to be in the log
    if (!logs.length) { if (failed) throw failed; toastr.warning('그사이 카드가 바뀌어서 넣을 자리를 못 찾았어요. 다시 눌러 주세요.'); return; }
    const group = Date.now();
    const label = logs.length > 1 ? `${logs[0].label} 외 ${logs.length - 1}곳` : logs[0].label;
    let lead = 0;
    const newestLast = [...logs].reverse();
    for (const [i, log] of newestLast.entries()) {
        const last = i === logs.length - 1; // the newest entry carries the comparison for all of them
        try {
            lead = await logApply(char, { ...log, quietVersion: true, mode: 'merge', group, epochBefore, beforeHash, ...(last ? { verify: { state: verify && !failed ? 'pending' : 'unverified', label, targets: crit ? crits(put) : [] } } : {}) });
        } catch (e) {
            await putBack(char, newestLast.slice(i));
            throw new Error('원래 글을 백업하지 못해서, 백업하지 못한 수정은 다시 뺐어요. 브라우저 저장 공간을 확인해 주세요', { cause: e });
        }
    }
    try {
        const now = cardFieldsNow(char);
        if (now && fieldsBefore) {
            await recordCardVersion(char, await loadCharData(char), { fields: fieldsBefore, lore: loreBefore, time: Date.now() - 1, label: '수정 전' });
            await recordCardVersion(char, await loadCharData(char), { fields: now, time: Date.now(), label: '수정 후' });
            await legacyOnChatChanged();
        }
    } catch (e) { console.warn(LOG, 'version record failed', e); }
    if (missed) toastr.warning(`${missed}군데는 카드에서 자리를 못 찾아서 넣지 못했어요`, '봇 테스터', { timeOut: 8000 });
    if (failed) throw new Error(`${put.length}군데만 넣고 멈췄어요. ${failed.message}`);
    toastr.success(`${put.length}군데를 ${put.some(e => e.kind === 'field') ? '카드에' : '로어북에'} 넣었어요 (원본 백업됨)`);
    if (verify) await verifyApply(lead);
    else setStatus('✅ 넣었어요. 적용 기록에서 수정 전·후를 비교할 수 있어요');
}

// --- "넣었어요" on the result ---

let shownFixes = null; // { avatar, time } of the result on screen

/** Criteria whose fix went into the card after this result was made and is still there. */
function fixedCrits(cd, time) {
    return new Set(arr(cd?.applyLog).filter(x => isApplied(x) && x.time > time)
        .flatMap(x => (arr(x.crits).length ? x.crits : arr(x.verify?.targets).length ? x.verify.targets : [x.verify?.target])).filter(Boolean).map(x => String(x.id)));
}

function markFixesApplied(cd) {
    const el = $id('result');
    if (!el || !shownFixes || shownFixes.avatar !== getCurrentCharacter()?.avatar) return;
    const done = fixedCrits(cd, shownFixes.time);
    el.querySelectorAll('[data-crit]').forEach(x => {
        const is = done.has(x.dataset.crit);
        if (x.classList.contains('applied') === is) return;
        x.classList.toggle('applied', is);
        x.querySelector('.bt-fix-done').hidden = !is;
        x.querySelector('.bt-fix-pick').checked = !is;
    });
    countPickedFixes();
}

const pickedFixes = () => [...($id('result')?.querySelectorAll('.bt-fix-pick:checked') || [])].filter(x => !x.closest('.bt-fix-out')).map(x => x.value); // what a filter hides is not put in

function countPickedFixes() {
    const b = $id('fix_put');
    if (!b) return;
    const n = pickedFixes().length;
    b.classList.toggle('disabled', !n);
    b.querySelector('span').textContent = n ? `${$id('result')?.querySelector('.bt-fix-out') ? '보이는 것 중 ' : ''}고른 ${n}개 카드에 넣기` : '넣을 것을 골라 주세요';
}
