// ---------------------------------------------------------------------------
// v3.3 safer applying
//  1) a suggestion is worked INTO the field (replacing what it contradicts) instead of appended
//  2) the dialog shows how much the field grows, what was replaced and what was dropped
//  3) after applying, the same test messages run again; the change stays only if it clearly helped
//  4) one change at a time: a new apply waits until the previous one is verified or accepted
// ---------------------------------------------------------------------------

let verifying = null; // { itemId, step } while a verification runs

const VERIFY_LABEL = {
    pending: '검증 중', kept: '효과 있음 · 유지', reverted: '효과 없음 · 되돌림', worse: '나빠짐 · 되돌림',
    'kept-manual': '직접 유지', accepted: '검증 없이 확정', unverified: '검증 안 함', aborted: '검증 중단',
};

function cardHashNow(char) {
    const f = char ? cardFieldsNow(char) : null;
    return f ? fieldsHash(f) : '';
}

/** Lines of `oldT` that disappeared in `newT` without being listed as an intended change. */
function droppedLines(oldT, newT, changes = []) {
    const norm = (x) => dedupNorm(x);
    const nt = norm(newT);
    const replaced = changes.map(c => norm(c.before || '')).filter(Boolean);
    return String(oldT || '').split('\n').map(l => l.trim()).filter(l => l.length >= 12)
        .filter(l => { const n = norm(l); return n && !nt.includes(n) && !replaced.some(r => r.includes(n) || n.includes(r)); });
}

async function mergeSuggestion(key, current, suggestion, reason) {
    const char = getCurrentCharacter();
    const cd = await loadCharData(char);
    const s = getSettings();
    const label = APPLY_FIELDS[key]?.label || key;
    const system = withCustom([
        'You edit ONE field of a SillyTavern character card so that it includes a requested improvement. You are a careful copy editor, not a rewriter.',
        'Rules:',
        '- Put the improvement where it belongs: inside the paragraph, section or list about that topic. Add it at the end only when no fitting place exists.',
        '- If the current text already says something that contradicts the improvement, REPLACE that sentence instead of keeping both. If it already says the same thing, merge them into one sentence.',
        '- Everything else stays exactly as written: wording, order, line breaks, headings, formatting, macros ({{char}}, {{user}}, <START>), quoted dialogue.',
        `- ${macroNameRule()} This also applies to the improvement you work in.`,
        '- Use the same language, tone and format as the current field. Do not translate anything. Do not add rule lists, emphasis words (MUST, NEVER, 반드시, 절대, !!) or meta comments.',
        '- Add as few words as possible. Prefer showing behavior on the page over stating facts.',
        '- If the improvement would make the character blander, nicer or more generic, apply only its useful core.',
        NO_SHIP_RULE,
        funGuard(cd),
        'Output JSON only: {"text":"<the WHOLE field after editing>","changes":[{"before":"<sentence that was replaced or merged; empty string for a pure insertion>","after":"<the new or edited sentence>"}],"conflicts":["<Korean: a sentence in the card that contradicted the improvement, and what you did with it>"],"note":"<Korean, one line: where you put it>"}',
    ].filter(Boolean).join('\n'), 'global');
    const prompt = `[Field: ${label}]\n<<<CURRENT\n${current}\nCURRENT>>>\n\n[Improvement to work in]\n${suggestion}${reason ? `\n\n[Why]\n${reason}` : ''}`;
    const est = Math.ceil((current.length + suggestion.length) / 2);
    const data = await requestJson({ system, prompt, profileId: s.evalProfile, maxTokens: Math.min(32000, Math.max(4000, est * 2 + 1500)), label: '🧩 제안을 알맞은 자리에 고쳐 넣는 중…', quietTruncation: true });
    const text = String(data?.text ?? '').replace(/^\s*<<<CURRENT\s*|\s*CURRENT>>>\s*$/g, '');
    if (!text.trim() || data.__truncated) throw new Error('AI가 칸 전체를 돌려주지 않았어요');
    const changes = (Array.isArray(data.changes) ? data.changes : []).map(c => ({ before: String(c?.before || ''), after: String(c?.after || '') })).filter(c => c.after || c.before);
    return { text, changes, conflicts: (Array.isArray(data.conflicts) ? data.conflicts : []).map(String).filter(Boolean), note: String(data.note || '') };
}

/** Preview of what an edit does to the field: size, replaced sentences, conflicts, dropped lines. */
async function applyPreviewHtml(before, after, merged) {
    const [tb, ta] = await Promise.all([countTokens(before).catch(() => 0), countTokens(after).catch(() => 0)]);
    const dc = after.length - before.length;
    const pct = before.length ? Math.round(dc / before.length * 100) : 100;
    const warn = [];
    if (before.length > 200 && pct >= 30) warn.push(`칸이 ${pct}% 길어져요. 길어진 만큼 원래 문장의 힘이 약해질 수 있어요.`);
    const dropped = merged ? droppedLines(before, after, merged.changes) : [];
    if (dropped.length) warn.push(`요청하지 않은 문장 ${dropped.length}개가 빠지거나 바뀌었어요. 아래에서 확인하세요.`);
    const added = merged ? merged.changes.map(c => c.after).join('\n') : (after.startsWith(before) ? after.slice(before.length) : after);
    if (hangulRatio(before) > 0.5 && added.trim().length > 20 && hangulRatio(added) < 0.35) warn.push('한국어 칸에 다른 언어 문장이 섞여요. 가벼운 모델은 말투가 흔들릴 수 있어요. 설정(톱니 버튼) → 고칠 문장 언어를 “카드와 같은 언어”로 두는 걸 추천해요.');
    const changes = merged?.changes?.length ? `<div class="bt-apply-changes">${merged.changes.slice(0, 12).map(c => `
        <div class="bt-apply-change">${c.before ? `<del>${escapeHtml(truncate(c.before, 300))}</del>` : '<span class="bt-tag">새 문장</span>'}<ins>${escapeHtml(truncate(c.after, 400))}</ins></div>`).join('')}</div>` : '';
    const conflicts = merged?.conflicts?.length ? `<div class="bt-apply-conflicts"><b>${ico('triangle-exclamation')} 원래 카드와 부딪히던 부분</b><ul>${merged.conflicts.slice(0, 6).map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul></div>` : '';
    const droppedHtml = dropped.length ? `<details class="bt-disclosure bt-disclosure-sm"><summary><span>빠지거나 바뀐 다른 문장 ${dropped.length}개</span>${ico('chevron-down')}</summary><ul class="bt-apply-dropped">${dropped.slice(0, 10).map(l => `<li>${escapeHtml(truncate(l, 200))}</li>`).join('')}</ul></details>` : '';
    return `
        <div class="bt-apply-stats ${warn.length ? 'warn' : ''}">
            <span>${before.length.toLocaleString()}자 → <b>${after.length.toLocaleString()}자</b> (${dc >= 0 ? '+' : ''}${dc.toLocaleString()}자${before.length ? `, ${pct >= 0 ? '+' : ''}${pct}%` : ''})</span>
            ${tb || ta ? `<span>토큰 ${tb.toLocaleString()} → <b>${ta.toLocaleString()}</b></span>` : ''}
        </div>
        ${warn.map(w => `<p class="bt-apply-warn">${ico('triangle-exclamation')} ${escapeHtml(w)}</p>`).join('')}
        ${merged?.note ? `<p class="bt-apply-note">${ico('location-dot')} ${escapeHtml(merged.note)}</p>` : ''}
        ${changes}${conflicts}${droppedHtml}`;
}

/** Latest change that is still waiting for a verdict (blocks stacking several unverified edits). */
function openUnverified(cd) {
    return arr(cd.applyLog).find(x => !x.undone && x.verify && ['unverified', 'pending', 'aborted'].includes(x.verify.state));
}

async function setVerifyState(char, itemId, patch) {
    const cd = await loadCharData(char);
    const item = arr(cd.applyLog).find(x => x.id === itemId);
    if (!item) return null;
    item.verify = { ...(item.verify || {}), ...patch, at: Date.now() };
    await saveCharData(char, cd);
    renderApplyLog(cd);
    renderActiveStrip();
    return item;
}

/** Evaluated test runs made on exactly the card this change started from. */
function baselineRunsFor(cd, item) {
    const sheet = getSettings().evalMode === 'classic' ? null : critHash(critItems(cd));
    const method = critMethod(getSettings().subQuestions && critItems(cd).some(x => arr(x.qs).length), getSettings().passRecheck);
    return arr(cd.runs).filter(r => r.eval && r.time < item.time
        && (r.epoch ?? -1) === item.epochBefore
        && (!item.beforeHash || !r.cardHash || r.cardHash === item.beforeHash)
        && (!sheet || !r.eval.sheet || (r.eval.sheet === sheet && (r.eval.method || '') === method)));
}

/** Criteria that got better in every B run / worse in any B run, compared with the A run. */
function critRunDiff(aEval, bEvals, cd) {
    if (!aEval?.crit || !bEvals.every(b => b?.crit && b.sheet === aEval.sheet && (b.method || '') === (aEval.method || ''))) return null;
    const val = (v) => CRIT_VERDICT[v]?.v;
    const items = cd?.criteria?.items || [];
    const name = (id) => items.find(x => x.id === id)?.text || id;
    const weight = (id) => items.find(x => x.id === id)?.weight || 1;
    const up = []; const down = [];
    for (const [id, av] of Object.entries(aEval.crit)) {
        const a = val(av);
        if (a === null || a === undefined) continue;
        const bs = bEvals.map(b => val(b.crit[id])).filter(x => x !== null && x !== undefined);
        if (!bs.length) continue;
        // symmetric: one unlucky run must not count as "broken" (that reverted good fixes)
        const mean = bs.reduce((t, x) => t + x, 0) / bs.length;
        if (mean < a - 0.3) down.push({ id, text: name(id), weight: weight(id) });
        else if (mean > a + 0.3) up.push({ id, text: name(id), weight: weight(id) });
    }
    return { up, down };
}

/** Opens an editable preview; the user confirms before anything is written. */
/**
 * v4.8.2 / v4.9.2: card text never names the user's persona; the persona name becomes {{user}}.
 * The full name, and each part of a two-part name (surname or given name alone), are replaced.
 * A part is replaced only as a whole word or before a Korean particle. Skipped for 1-letter names and
 * names that are part of the character's own name.
 */
// v4.11.2: more particles / copulas; several may follow each other ("에게도"). Longer ones first.
const NAME_PARTICLE = '(?:에게서|한테서|이라고|이라는|이에요|이었다|에게|한테|께서|처럼|보다|까지|부터|하고|이나|만큼|마저|조차|라고|라는|이야|예요|이다|였다|이랑|으로|이|가|은|는|을|를|의|에|와|과|랑|께|도|만|야|아|님|씨|로|쨩|짱|군|양|나|다|인|요|네|서)';
function userNameToMacro(text, char) {
    const charName = String(char?.name || ctx().name2 || '');
    const names = personaNames().filter(x => x.length >= 2 && !charName.includes(x)).sort((a, b) => b.length - a.length);
    const out = { text: String(text ?? ''), name: names.join(', '), n: 0 };
    const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const swap = (re) => { out.text = out.text.replace(re, () => { out.n++; return '{{user}}'; }); };
    // v4.11.2: a full name followed by Hangul is replaced only when that Hangul is particles ("하나에게도"),
    // not another word ("하나둘셋"). Followed by Japanese / Chinese it is still replaced ("さくらちゃん").
    for (const name of names) swap(new RegExp(`(?<![\\p{L}\\p{N}])${esc(name)}(?=$|[^A-Za-z0-9가-힣]|${NAME_PARTICLE}+(?![가-힣]))`, 'gu'));
    for (const name of names) {
        const parts = name.split(/[\s·・,]+/);
        if (parts.length > 1) for (const part of parts.filter(x => x.length >= 2 && !charName.includes(x))) swap(new RegExp(`(?<![\\p{L}\\p{N}{])${esc(part)}(?=$|[^\\p{L}\\p{N}]|${NAME_PARTICLE}+(?![\\p{L}\\p{N}]))`, 'gu'));
    }
    return out;
}

/**
 * v4.9.2: card text in any AI answer never names the persona. Walks the parsed JSON and swaps the persona
 * name for {{user}} in card-text keys (paste, fix_paste, card_paste, content, and text next to field/changes).
 * Quotes of the chat (line, quote, evidence) are left as they are.
 */
const CARD_TEXT_KEYS = new Set(['paste', 'fix_paste', 'card_paste', 'content', 'rewrite', 'after']); // v4.11.1: + 말투 수정 줄, 카드 진단 After 예시
function personaToMacroDeep(data) {
    if (!personaNames().length) return data;
    const char = getCurrentCharacter();
    const walk = (v, depth) => {
        if (depth > 8 || !v || typeof v !== 'object') return;
        const cardText = !Array.isArray(v) && ('field' in v || 'changes' in v);
        for (const k of Object.keys(v)) {
            const x = v[k];
            if (typeof x === 'string') { if (CARD_TEXT_KEYS.has(k) || (k === 'text' && cardText)) v[k] = userNameToMacro(x, char).text; }
            else walk(x, depth + 1);
        }
    };
    walk(data, 0);
    return data;
}

async function openApplyDialog({ field, text, reason = '' }) {
    const char = getCurrentCharacter();
    if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
    const c = ctx();
    if (c.menuType === 'create') { toastr.warning('새 캐릭터 만들기 화면에서는 적용할 수 없어요'); return; }
    if (!c.callGenericPopup) { copyText(text); return; }
    if (verifying || running) { toastr.warning('지금은 테스트·검증이 진행 중이에요. 끝난 뒤 적용해 주세요.'); return; }
    const s = getSettings();
    const swapped = userNameToMacro(text, char);
    text = swapped.text;

    // one change at a time
    const cd0 = await loadCharData(char);
    const open = openUnverified(cd0);
    if (open) {
        const r = await c.callGenericPopup(`앞에 적용한 “${escapeHtml(open.label || '')}”을(를) 아직 검증하지 않았어요. 여러 수정을 한꺼번에 쌓으면 어떤 게 효과 있었는지 알 수 없고, 서로 부딪히기 쉬워요.<br><br><b>확인</b>: 그 수정을 검증 없이 확정하고 계속 · <b>취소</b>: 돌아가기 (적용 기록에서 검증할 수 있어요)`, c.POPUP_TYPE.CONFIRM, '', { okButton: '확정하고 계속', cancelButton: '취소' });
        if (r !== c.POPUP_RESULT.AFFIRMATIVE && r !== true && r !== 1) return;
        await setVerifyState(char, open.id, { state: 'accepted' });
    }

    let key = normalizeField(field);
    let mode = s.applyMode === 'append' ? 'append' : 'merge';
    const worldName = charWorldName(char);
    const mergeCache = {};
    const wrap = document.createElement('div');
    wrap.className = 'bt-apply-dialog';
    wrap.innerHTML = `
        <h3>카드에 적용하기</h3>
        ${reason ? `<p class="bt-apply-reason">${escapeHtml(reason)}</p>` : ''}
        ${swapped.n ? `<p class="bt-apply-note">제안에 있던 유저 이름 ${swapped.n}곳을 {{user}}로 바꿔 넣었어요.</p>` : ''}
        <details class="bt-disclosure bt-disclosure-sm"><summary><span>제안 원문</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(text)}</pre></details>
        <label>적용할 곳
            <select class="bt-apply-field">${Object.entries(APPLY_FIELDS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>
        </label>
        <div class="bt-apply-modes">
            <label><input type="radio" name="bt_apply_mode" value="merge"> 알맞은 자리에 고쳐 넣기 <small>(AI · 부딪히는 문장은 바꿔요)</small></label>
            <label><input type="radio" name="bt_apply_mode" value="append"> 끝에 붙이기</label>
        </div>
        <div class="bt-apply-lore">
            <label>항목 이름 <input class="bt-apply-comment" type="text" value="봇 테스터 제안"></label>
            <label>키워드 <small>(쉼표로 구분)</small> <input class="bt-apply-keys" type="text" placeholder="예) 검, 전설의 검"></label>
            <p class="bt-apply-note bt-apply-world"></p>
        </div>
        <div class="bt-apply-preview"></div>
        <label class="bt-apply-body-label">저장될 내용 <small class="bt-apply-hint"></small>
            <textarea class="bt-apply-text" rows="14"></textarea>
        </label>
        <label class="bt-apply-verify"><input type="checkbox" class="bt-apply-verify-on"> 적용한 뒤 같은 메시지로 테스트해서 <b>좋아졌을 때만 남기기</b>
            <small class="bt-apply-verify-cost"></small></label>`;
    const sel = wrap.querySelector('.bt-apply-field');
    const ta = wrap.querySelector('.bt-apply-text');
    const hint = wrap.querySelector('.bt-apply-hint');
    const loreBox = wrap.querySelector('.bt-apply-lore');
    const modes = wrap.querySelector('.bt-apply-modes');
    const preview = wrap.querySelector('.bt-apply-preview');
    const vOn = wrap.querySelector('.bt-apply-verify-on');
    vOn.checked = s.verifyAfterApply !== false;
    const baseRuns = arr(cd0.runs).filter(r => r.eval && (r.epoch ?? -1) === (cd0.cardEpoch || 0) && (!r.cardHash || r.cardHash === cardHashNow(char)));
    const turns = baseRuns[0]?.script?.length || Math.max(1, Number(s.turns) || 5);
    const nB = Math.max(1, Math.min(4, Number(s.verifyRuns) || 2));
    wrap.querySelector('.bt-apply-verify-cost').textContent = `${baseRuns.length ? '지금 카드로 한 테스트를 기준(A)으로 쓰고, ' : '먼저 지금 카드로 기준 테스트(A)를 1번 하고, '}고친 카드로 ${turns}턴 테스트를 ${nB}번 해서 평가해요. 각각 새 채팅에서 하고, 끝나면 지금 채팅으로 돌아와요.`;
    wrap.querySelectorAll('input[name="bt_apply_mode"]').forEach(r => { r.checked = r.value === mode; });

    let fillSeq = 0;
    const fill = async () => {
        const seq = ++fillSeq;
        key = sel.value;
        preview.innerHTML = '';
        if (key === 'lorebook') {
            loreBox.style.display = ''; modes.style.display = 'none';
            wrap.querySelector('.bt-apply-world').textContent = worldName
                ? `“${worldName}” 로어북에 새 항목으로 추가돼요.`
                : '이 캐릭터에 연결된 로어북이 없어요. 캐릭터 편집 화면의 🌐 버튼으로 로어북을 연결한 뒤 다시 시도해 주세요.';
            ta.value = text;
            hint.textContent = '새 항목의 내용';
            return;
        }
        loreBox.style.display = 'none'; modes.style.display = '';
        const cur = readField(key);
        if (cur === null) { ta.value = text; hint.textContent = '(편집 칸을 찾지 못함)'; return; }
        if (mode === 'append' || !cur.trim()) {
            ta.value = cur.trim() ? `${cur.replace(/\s+$/, '')}\n\n${text}` : text;
            hint.textContent = cur.trim() ? '현재 내용 끝에 제안을 붙였어요' : '비어 있던 칸이라 제안만 넣었어요';
            preview.innerHTML = await applyPreviewHtml(cur, ta.value, null);
            return;
        }
        ta.value = cur; ta.disabled = true;
        hint.textContent = '알맞은 자리를 찾는 중…';
        preview.innerHTML = `<p class="bt-apply-note">${ico('spinner')} AI가 제안을 카드의 알맞은 자리에 고쳐 넣고 있어요…</p>`;
        try {
            const m = mergeCache[key] || (mergeCache[key] = await mergeSuggestion(key, cur, text, reason));
            if (seq !== fillSeq) return;
            ta.value = m.text;
            hint.textContent = '고쳐 넣은 결과예요. 직접 고쳐도 돼요';
            preview.innerHTML = await applyPreviewHtml(cur, m.text, m);
        } catch (e) {
            if (seq !== fillSeq) return;
            delete mergeCache[key];
            console.warn(LOG, 'merge failed', e);
            ta.value = `${cur.replace(/\s+$/, '')}\n\n${text}`;
            hint.textContent = '고쳐 넣기에 실패해서 끝에 붙였어요';
            preview.innerHTML = `<p class="bt-apply-warn">${ico('triangle-exclamation')} 고쳐 넣기 실패: ${escapeHtml(e.message)} — 끝에 붙인 결과를 보여줘요.</p>${await applyPreviewHtml(cur, ta.value, null)}`;
        } finally {
            if (seq === fillSeq) ta.disabled = false;
        }
    };
    sel.value = key;
    sel.addEventListener('change', fill);
    wrap.querySelectorAll('input[name="bt_apply_mode"]').forEach(r => r.addEventListener('change', () => {
        mode = r.value; s.applyMode = mode; saveSettings(); fill();
    }));
    fill();

    const res = await c.callGenericPopup(wrap, c.POPUP_TYPE.CONFIRM, '', { okButton: '적용', cancelButton: '취소', wide: true, large: false, allowVerticalScrolling: true });
    fillSeq++; // ignore a merge that finishes after closing
    if (res !== c.POPUP_RESULT.AFFIRMATIVE && res !== true && res !== 1) return;
    if (ta.disabled) { toastr.warning('고쳐 넣기가 끝나기 전에 적용을 눌렀어요. 다시 시도해 주세요.'); return; }
    const verify = vOn.checked;
    if (s.verifyAfterApply !== verify) { s.verifyAfterApply = verify; saveSettings(); }
    const finalText = ta.value;

    try {
        // a fair "before" test has to run on the card BEFORE it is written
        if (verify && !baseRuns.length) {
            toastr.info('먼저 지금 카드로 기준 테스트(A)를 해요');
            const a = await runVerifyTest('기준 A', null);
            if (!a?.eval) { toastr.warning('기준 테스트가 끝나지 않아서 적용하지 않았어요'); return; }
        }
        let itemId;
        const cdB = await loadCharData(char);
        const epochBefore = cdB.cardEpoch || 0;
        const beforeHash = cardHashNow(char);
        if (key === 'lorebook') {
            if (!worldName) { copyText(finalText); toastr.warning('연결된 로어북이 없어서 내용만 복사했어요'); return; }
            const keys = wrap.querySelector('.bt-apply-keys').value.split(/[,，、]/).map(x => x.trim()).filter(Boolean);
            if (!keys.length) { toastr.warning('키워드를 하나 이상 적어주세요'); return; }
            const uid = await addLoreEntry(worldName, { comment: wrap.querySelector('.bt-apply-comment').value.trim(), keys, content: finalText });
            itemId = await logApply(char, { kind: 'lore', label: `로어북: ${wrap.querySelector('.bt-apply-comment').value.trim() || '새 항목'}`, world: worldName, uid, keys, after: finalText, epochBefore, beforeHash, verify: { state: verify ? 'pending' : 'unverified' } });
            toastr.success('로어북에 새 항목을 추가했어요');
        } else {
            const before = readField(key);
            if (before === null) throw new Error('캐릭터 편집 칸을 찾지 못했어요');
            writeField(key, finalText);
            itemId = await logApply(char, { kind: 'field', field: key, label: APPLY_FIELDS[key].label, before, after: finalText, mode, epochBefore, beforeHash, verify: { state: verify ? 'pending' : 'unverified' } });
            const saved = await flushCardSaves();
            toastr[saved ? 'success' : 'warning'](`${APPLY_FIELDS[key].label}에 적용했어요${saved ? ' (저장됨 · 원본 백업됨)' : ''}`);
            if (!saved && verify) { await setVerifyState(char, itemId, { state: 'unverified' }); toastr.warning('저장이 확인되지 않아서 검증은 건너뛰었어요'); return; }
        }
        if (verify) await verifyApply(itemId);
        else setStatus('✅ 카드에 적용했어요 — 적용 기록에서 검증할 수 있어요');
    } catch (e) {
        console.error(LOG, e);
        btError(`적용 실패: ${e.message}`);
    }
}

/** One test run for verification (new chat, always evaluated). Returns the run or null. */
async function runVerifyTest(role, script) {
    return runTest(script ? script.length : null, { script, role, forceEval: true, forceNewChat: true, verify: true });
}

/**
 * Tests the card after a change with the same messages as the "before" run(s) and keeps the change
 * only when it clearly helped (strict) / did not clearly hurt (lenient). Otherwise it is undone.
 */
async function verifyApply(itemId) {
    const char = getCurrentCharacter();
    if (!char) return;
    if (verifying || running) { toastr.warning('이미 테스트·검증이 진행 중이에요'); return; }
    const c = ctx();
    const s = getSettings();
    let cd = await loadCharData(char);
    let item = arr(cd.applyLog).find(x => x.id === itemId);
    if (!item || item.undone) return;
    const origChat = c.getCurrentChatId?.() || '';
    const nB = Math.max(1, Math.min(4, Number(s.verifyRuns) || 2));
    verifying = { itemId, step: '준비' };
    await setVerifyState(char, itemId, { state: 'pending' });
    try {
        let aRuns = baselineRunsFor(cd, item);
        if (!aRuns.length) {
            // verifying later from the log: run the "before" test on the old text, then put the change back
            if (item.kind !== 'field') throw new Error('적용 전에 한 테스트가 없어서 이 로어북 수정은 검증할 수 없어요');
            if (!editorBelongsTo(char)) throw new Error(editorProblem());
            verifying.step = '기준 A';
            renderActiveStrip();
            writeField(item.field, item.before ?? '');
            if (!await flushCardSaves()) { writeField(item.field, item.after ?? ''); await flushCardSaves(); throw new Error('카드 저장이 확인되지 않았어요'); }
            let a;
            try { a = await runVerifyTest('기준 A', null); } finally { writeField(item.field, item.after ?? ''); await flushCardSaves(); }
            if (!a?.eval) throw new Error('기준 테스트가 끝나지 않았어요');
            aRuns = [a];
        }
        const script = aRuns[0].script;
        aRuns = aRuns.filter(r => JSON.stringify(r.script) === JSON.stringify(script));
        const bRuns = [];
        for (let i = 0; i < nB; i++) {
            verifying.step = `B ${i + 1}/${nB}`;
            renderActiveStrip();
            const b = await runVerifyTest(`검증 B${i + 1}/${nB}`, script);
            if (!b?.eval) throw new Error('검증 테스트가 중간에 멈췄어요');
            bRuns.push(b);
        }
        // a run graded more leniently (e.g. its pass re-check failed) would look like an improvement
        if (bRuns.some(b => (b.eval.method || '') !== (aRuns[0].eval.method || ''))) throw new Error('수정 전과 후의 채점 방식이 달라서(통과 재확인이 실패했을 수 있어요) 판정하지 않았어요');
        const avg = (rs, f) => rs.reduce((t, r) => t + (Number(f(r)) || 0), 0) / rs.length;
        const hasFun = (rs) => rs.every(r => Number.isFinite(Number(r.eval?.fun)));
        const scoreA = avg(aRuns, r => r.eval.overall); const scoreB = avg(bRuns, r => r.eval.overall);
        const funA = hasFun(aRuns) ? avg(aRuns, r => r.eval.fun) : null; const funB = hasFun(bRuns) ? avg(bRuns, r => r.eval.fun) : null;
        const delta = Math.round((scoreB - scoreA) * 10) / 10;
        const funDelta = funA !== null && funB !== null ? Math.round((funB - funA) * 10) / 10 : null;
        const cdNow = await loadCharData(char);
        const cdiff = critRunDiff(aRuns[0].eval, bRuns.map(r => r.eval), cdNow);
        const keyBroke = !!cdiff?.down.some(x => x.weight >= 3); // a ★★★ rule that passed before now fails
        // a single A run is noisy: ask for a bigger gap, and for every B run to agree on the direction
        const margin = aRuns.length >= 2 ? 4 : 6;
        const bScores = bRuns.map(r => Number(r.eval.overall) || 0);
        const allBelow = bScores.every(x => x < scoreA); const allAbove = bScores.every(x => x > scoreA);
        const verdict = (delta <= -margin && allBelow) || keyBroke || (funDelta !== null && funDelta <= -8) ? 'worse'
            : ((delta >= margin && allAbove) || (cdiff && cdiff.up.length && !cdiff.down.length)) && (funDelta === null || funDelta > -4) ? 'better' : 'same';
        const keep = verdict === 'better' || (verdict === 'same' && s.verifyRule === 'lenient');
        const record = { a: Math.round(scoreA), b: bRuns.map(r => Math.round(Number(r.eval.overall) || 0)), funA: funA === null ? null : Math.round(funA), funB: funB === null ? null : Math.round(funB), delta, funDelta, verdict, aRunId: aRuns[0].id, bRunIds: bRuns.map(r => r.id), critUp: cdiff?.up.map(x => x.text) || [], critDown: cdiff?.down.map(x => x.text) || [], keyBroke };
        if (!keep) { await undoApply(itemId, { quiet: true }); await flushCardSaves(); }
        cd = await loadCharData(char);
        cd.abLast = { a: aRuns[0].id, b: bRuns[bRuns.length - 1].id };
        if (keep) cd.abBaselineId = bRuns[bRuns.length - 1].id; // the kept card becomes the new baseline
        await saveCharData(char, cd);
        item = await setVerifyState(char, itemId, { state: keep ? 'kept' : verdict === 'worse' ? 'worse' : 'reverted', ...record });
        verifying = null;
        renderActiveStrip();
        if (origChat && c.openCharacterChat) { try { await c.openCharacterChat(origChat); } catch (e) { console.warn(LOG, 'reopen chat failed', e); } }
        renderAbCompare(cd);
        try { notifyFinish('ok', '수정 검증 끝'); } catch { /* optional */ }
        await showVerifyResult(char, item);
    } catch (e) {
        console.error(LOG, e);
        verifying = null;
        await setVerifyState(char, itemId, { state: 'aborted', error: e.message });
        toastr.warning(`검증을 끝내지 못했어요: ${e.message} — 수정은 적용된 채로 남아 있어요. 적용 기록에서 다시 검증하거나 되돌릴 수 있어요.`, '봇 테스터', { timeOut: 9000 });
        if (origChat && c.openCharacterChat) { try { await c.openCharacterChat(origChat); } catch { /* ignore */ } }
    } finally {
        verifying = null;
        renderActiveStrip();
        updateRunState();
    }
}

function verifySummaryText(v) {
    if (!v || v.a === undefined) return '';
    const f = v.funDelta === null || v.funDelta === undefined ? '' : ` · 재미 ${v.funDelta >= 0 ? '+' : ''}${v.funDelta}`;
    return `A ${v.a}% → B ${v.b.join('·')}% (${v.delta >= 0 ? '+' : ''}${v.delta}점${f})`;
}

async function showVerifyResult(char, item) {
    const v = item?.verify;
    if (!v) return;
    const c = ctx();
    const sum = verifySummaryText(v);
    const critLines = `${arr(v.critUp).length ? `<p class="bt-verify-crit up">통과로 바뀐 기준: ${arr(v.critUp).map(escapeHtml).join(', ')}</p>` : ''}${arr(v.critDown).length ? `<p class="bt-verify-crit down">나빠진 기준: ${arr(v.critDown).map(escapeHtml).join(', ')}</p>` : ''}`;
    if (v.state === 'kept') {
        toastr.success(`효과가 있어서 남겼어요. ${sum}${arr(v.critUp).length ? ` · 통과로 바뀐 기준: ${v.critUp.join(', ')}` : ''}`, '봇 테스터', { timeOut: 10000 });
        setStatus(`✅ 검증 완료: 유지 · ${sum}`);
        return;
    }
    const why = v.verdict === 'worse'
        ? (v.keyBroke ? '꼭 지켜야 하는 기준(★★★)이 깨졌어요.' : v.funDelta !== null && v.funDelta <= -5 ? '재미 점수가 떨어졌어요.' : '점수가 떨어졌어요.')
        : '통과로 바뀐 기준이 없고, 점수 차이도 평가 오차(±2~3점) 안이에요.';
    setStatus(`↩️ 검증 완료: 되돌림 · ${sum}`);
    if (!c.callGenericPopup) { toastr.info(`되돌렸어요. ${why} ${sum}`); return; }
    const r = await c.callGenericPopup(`<h3>수정을 되돌렸어요</h3><p>${escapeHtml(why)}</p><p><b>${escapeHtml(sum)}</b></p>${critLines}<p class="bt-note">결과 탭에서 A·B 답장을 나란히 볼 수 있어요. 답장을 직접 보고 B가 낫다면 다시 적용해도 돼요.</p>`,
        c.POPUP_TYPE.CONFIRM, '', { okButton: '그래도 다시 적용', cancelButton: '닫기' });
    if (r === c.POPUP_RESULT.AFFIRMATIVE || r === true || r === 1) await reapplyItem(char, item.id);
}

/** Puts an undone change back after the creator looked at the replies themselves. */
async function reapplyItem(char, itemId) {
    const cd = await loadCharData(char);
    const item = arr(cd.applyLog).find(x => x.id === itemId);
    if (!item || !item.undone) return;
    try {
        if (item.kind === 'field') { writeField(item.field, item.after ?? ''); await flushCardSaves(); }
        else if (item.kind === 'lore') {
            // v4.17.0: put back exactly what 되돌리기 removed (keywords, 상시, other options)
            if (!item.removed && !arr(item.keys).length) throw new Error('예전 버전에서 되돌린 항목이라 키워드가 남아 있지 않아요');
            item.uid = await addLoreEntry(item.world, item.removed
                ? { restore: item.removed }
                : { comment: (item.label || '').replace(/^로어북:\s*/, ''), keys: item.keys, content: item.after || '' });
            delete item.removed;
        }
        else throw new Error('이 종류는 다시 적용할 수 없어요');
        delete item.undone;
        item.verify = { ...(item.verify || {}), state: 'kept-manual', at: Date.now() };
        cd.cardEpoch = (cd.cardEpoch || 0) + 1;
        await saveCharData(char, cd);
        renderApplyLog(cd);
        renderActiveStrip();
        toastr.success('다시 적용했어요');
    } catch (e) {
        btError(`다시 적용 실패: ${e.message}`);
    }
}

// --- always-visible strip: everything Bot Tester is doing behind the chat ---

async function renderActiveStrip() {
    updateStopUI();
    const el = $id('active');
    if (!el) return;
    refreshCollapsibles().catch(() => {});
    renderGuide().catch(() => {});
    const char = getCurrentCharacter();
    const s = getSettings();
    const chips = [];
    if (verifying) chips.push(['flask', `수정 검증 중 (${verifying.step})`, 'busy', 'log']);
    if (char) {
        const meta = legacyMeta();
        if (meta?.on) chips.push(['clock-rotate-left', '이 채팅: 예전 캐해 들어감', 'warn', 'rescue']);
        if (chatNoteBlockRe().test(currentChatNote() || '')) chips.push(['note-sticky', '작가 노트: 봇 테스터 블록', 'warn', 'rescue']);
        const cd = await loadCharData(char);
        const un = arr(cd.applyLog).filter(x => !x.undone && x.verify && ['unverified', 'aborted'].includes(x.verify.state));
        if (un.length && !verifying) chips.push(['pen-to-square', `검증 안 한 수정 ${un.length}개`, 'warn', 'log']);
    }
    if (s.testRestore && !running) chips.push(['sliders', '테스트 전용 프롬이 켜진 채 남음', 'bad', 'rescue']);
    if (s.legacyAuto) chips.push(['wand-magic-sparkles', '자동 예전 캐해 켜짐', '', 'legacy']);
    el.style.display = chips.length ? '' : 'none';
    el.innerHTML = chips.map(([icon, text, cls, go]) => `<button type="button" class="bt-active-chip ${cls}" data-go="${go}" title="눌러서 보기">${ico(icon)}<span>${escapeHtml(text)}</span></button>`).join('');
    el.querySelectorAll('.bt-active-chip').forEach(b => b.addEventListener('click', () => {
        const go = b.dataset.go;
        if (go === 'legacy') { switchTab('source'); scrollPanelTo($id('legacy_card') || document.querySelector('#bt_panel [id*="legacy"]')); return; }
        switchTab('doctor');
        scrollPanelTo(go === 'log' ? $id('apply_log') : $id('rescue_card'));
    }));
}

async function undoApply(id, { quiet = false } = {}) {
    const say = quiet ? { success() {}, info() {}, error() {}, warning() {} } : toastr;
    const char = getCurrentCharacter();
    if (!char) return;
    const cd = await loadCharData(char);
    const item = arr(cd.applyLog).find(x => x.id === id);
    if (!item) return;
    const c = ctx();
    try {
        if (item.kind === 'lore-edit') {
            const data = await loadWorld(item.world);
            const e = data?.entries?.[item.uid];
            if (!e) { say.info('그 로어북 항목은 이미 없어요'); }
            else { e.content = item.before ?? ''; await saveWorld(item.world, data); try { c.reloadWorldInfoEditor?.(item.world, true); } catch { /* optional */ } say.success('로어북 항목을 요약 전으로 되돌렸어요'); }
        } else if (item.kind === 'lore-keys') {
            const data = await loadWorld(item.world);
            const e = data?.entries?.[item.uid];
            if (!e) { say.info('그 로어북 항목은 이미 없어요'); }
            else { e.key = [...arr(item.before)]; await saveWorld(item.world, data); try { c.reloadWorldInfoEditor?.(item.world, true); } catch { /* optional */ } say.success('로어북 키워드를 되돌렸어요'); }
        } else if (item.kind === 'lore') {
            const gone = (await loadWorld(item.world))?.entries?.[item.uid];
            if (gone) item.removed = structuredClone(gone);
            const ok = await removeLoreEntry(item.world, item.uid);
            say[ok ? 'success' : 'info'](ok ? '추가했던 로어북 항목을 지웠어요' : '그 로어북 항목은 이미 없어요');
        } else {
            const cur = readField(item.field);
            if (!quiet && cur !== null && cur !== item.after && c.callGenericPopup) {
                const r = await c.callGenericPopup('적용한 뒤에 이 칸이 또 바뀌었어요. 그래도 적용 전 내용으로 되돌릴까요?', c.POPUP_TYPE.CONFIRM);
                if (r !== c.POPUP_RESULT.AFFIRMATIVE && r !== true && r !== 1) return;
            }
            writeField(item.field, item.before ?? '');
            await flushCardSaves();
            say.success(`${item.label}을(를) 적용 전으로 되돌렸어요`);
        }
        item.undone = Date.now();
        cd.cardEpoch = (cd.cardEpoch || 0) + 1;
        await saveCharData(char, cd);
        renderApplyLog(cd);
        renderActiveStrip();
        if (!quiet) renderRescue();
    } catch (e) {
        if (quiet) throw e;
        btError(`되돌리기 실패: ${e.message}`);
    }
}

function applyBtn(cls, idx) {
    return `<button type="button" class="bt-iconbtn bt-applybtn ${cls}" data-idx="${idx}" title="카드에 적용">${ico('file-import')}</button>`;
}

function renderApplyLog(data) {
    syncLoreApplied(data);
    const el = $id('apply_log');
    if (!el) return;
    const log = data?.applyLog || [];
    if (!log.length) { el.innerHTML = '<p class="bt-note">아직 적용한 내용이 없어요. 결과 화면의 <i class="fa-solid fa-file-import"></i> 버튼으로 제안을 카드에 바로 넣을 수 있어요.</p>'; return; }
    const tagCls = { kept: 'ok', 'kept-manual': 'ok', reverted: 'warn', worse: 'bad', pending: 'busy', aborted: 'warn', unverified: 'warn', accepted: '' };
    el.innerHTML = log.map(item => {
        const v = item.verify;
        const tag = v ? `<span class="bt-tag bt-verify-tag ${tagCls[v.state] || ''}">${escapeHtml(VERIFY_LABEL[v.state] || v.state)}</span>` : '';
        const sum = verifySummaryText(v);
        const canVerify = !item.undone && v && ['unverified', 'aborted'].includes(v.state) && (item.kind === 'field' || baselineRunsFor(data, item).length);
        const canReapply = item.undone && v && ['reverted', 'worse'].includes(v.state) && ['field', 'lore'].includes(item.kind);
        return `
        <div class="bt-log-item ${item.undone ? 'undone' : ''}">
            <div class="bt-log-main">
                <b>${escapeHtml(item.label || '')} ${tag}</b>
                <small>${escapeHtml(new Date(item.time).toLocaleString())}${item.undone ? ' · 되돌림' : ''}${item.mode === 'merge' ? ' · 제자리에 고쳐 넣음' : ''}${sum ? ` · ${escapeHtml(sum)}` : ''}</small>
            </div>
            <div class="bt-log-btns">
            ${canVerify ? `<button type="button" class="bt-btn bt-btn-sm bt-verify" data-id="${item.id}">${ico('flask')}<span>검증</span></button>` : ''}
            ${canReapply ? `<button type="button" class="bt-btn bt-btn-sm bt-reapply" data-id="${item.id}">${ico('rotate-right')}<span>다시 적용</span></button>` : ''}
            ${item.undone ? '' : `<button type="button" class="bt-btn bt-btn-sm bt-undo" data-id="${item.id}">${ico('rotate-left')}<span>되돌리기</span></button>`}
            </div>
        </div>`;
    }).join('');
    el.querySelectorAll('.bt-undo').forEach(b => b.addEventListener('click', () => undoApply(Number(b.dataset.id))));
    el.querySelectorAll('.bt-verify').forEach(b => b.addEventListener('click', () => verifyApply(Number(b.dataset.id))));
    el.querySelectorAll('.bt-reapply').forEach(b => b.addEventListener('click', () => reapplyItem(getCurrentCharacter(), Number(b.dataset.id))));
}

