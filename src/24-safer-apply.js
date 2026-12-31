// ---------------------------------------------------------------------------
// v3.3 safer applying
//  1) a suggestion is worked INTO the field (replacing what it contradicts) instead of appended
//  2) the dialog shows how much the field grows, what was replaced and what was dropped
//  3) after applying, the same test messages run on the old and the new card (see 24-verify-fix.js)
//  4) one change at a time: a new apply waits until the previous one is decided
// ---------------------------------------------------------------------------

let verifying = null; // { itemId, step } while a verification runs

const VERIFY_LABEL = {
    pending: '비교하는 중', review: '확정 기다림', confirmed: '확정함', undone: '수정 전으로 되돌림', kept: '효과 있음 · 유지', reverted: '효과 없음 · 되돌림', worse: '나빠짐 · 되돌림',
    'kept-manual': '직접 유지', accepted: '비교 없이 확정', unverified: '비교 안 함', aborted: '비교 중단',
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
    // v4.31.0: short lines ("반말을 쓴다") count too. They are compared line by line, because a few letters turn up inside other words
    const lines = new Set(String(newT || '').split('\n').map(norm));
    return String(oldT || '').split('\n').map(l => l.trim())
        .filter(l => { const n = norm(l); return n.length >= 2 && !lines.has(n) && !(n.length >= 12 && nt.includes(n)) && !replaced.some(r => r.includes(n) || (r.length >= 4 && n.includes(r))); });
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
        'ELSEWHERE: the other parts of the card are shown for reading only. When a sentence there says the opposite of the improvement, or already says the same, list it in "elsewhere"; do not copy it here.',
        'Output JSON only: {"text":"<the WHOLE field after editing>","changes":[{"before":"<sentence that was replaced or merged; empty string for a pure insertion>","after":"<the new or edited sentence>"}],"conflicts":["<Korean: a sentence in the card that contradicted the improvement, and what you did with it>"],"elsewhere":[{"where":"<part name>","quote":"<that sentence, copied>","why":"<Korean, short>"}],"note":"<Korean, one line: where you put it>"}',
    ].filter(Boolean).join('\n'), 'global');
    const rest = Object.keys(APPLY_FIELDS).filter(k => k !== 'lorebook' && k !== key).map(k => [k, rawCardValue(char, k)]).filter(([, v]) => v.trim()).map(([k, v]) => `### ${APPLY_FIELDS[k].label}\n${v}`).join('\n\n');
    const prompt = `${rest ? `[Other parts of the card — read only]\n${truncate(rest, 16000)}\n\n` : ''}[Field: ${label}]\n<<<CURRENT\n${current}\nCURRENT>>>\n\n[Improvement to work in]\n${suggestion}${reason ? `\n\n[Why]\n${reason}` : ''}`;
    const est = Math.ceil((current.length + suggestion.length) / 2);
    const data = await requestJson({ system, prompt, profileId: s.evalProfile, maxTokens: Math.min(32000, Math.max(4000, est * 2 + 1500)), label: '🧩 제안을 알맞은 자리에 고쳐 넣는 중…', quietTruncation: true });
    const text = String(data?.text ?? '').replace(/^\s*<<<CURRENT\s*|\s*CURRENT>>>\s*$/g, '');
    if (!text.trim() || data.__truncated) throw new Error('AI가 칸 전체를 돌려주지 않았어요');
    const changes = (Array.isArray(data.changes) ? data.changes : []).map(c => ({ before: String(c?.before || ''), after: String(c?.after || '') })).filter(c => c.after || c.before);
    const elsewhere = arr(data.elsewhere).filter(x => String(x?.quote || '').trim()).map(x => ({ where: String(x.where || ''), quote: String(x.quote), why: String(x.why || '') }));
    return { text, changes, elsewhere, conflicts: (Array.isArray(data.conflicts) ? data.conflicts : []).map(String).filter(Boolean), note: String(data.note || '') };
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
    const elsewhere = arr(merged?.elsewhere).length ? `<div class="bt-apply-conflicts"><b>${ico('triangle-exclamation')} 다른 칸에도 볼 문장이 있어요</b><ul>${merged.elsewhere.slice(0, 6).map(x => `<li><b>${escapeHtml(x.where)}</b> ${escapeHtml(truncate(x.quote, 200))}${x.why ? ` — ${escapeHtml(x.why)}` : ''}</li>`).join('')}</ul></div>` : '';
    const droppedHtml = dropped.length ? `<details class="bt-disclosure bt-disclosure-sm"><summary><span>빠지거나 바뀐 다른 문장 ${dropped.length}개</span>${ico('chevron-down')}</summary><ul class="bt-apply-dropped">${dropped.slice(0, 10).map(l => `<li>${escapeHtml(truncate(l, 200))}</li>`).join('')}</ul></details>` : '';
    return `
        <div class="bt-apply-stats ${warn.length ? 'warn' : ''}">
            <span>${before.length.toLocaleString()}자 → <b>${after.length.toLocaleString()}자</b> (${dc >= 0 ? '+' : ''}${dc.toLocaleString()}자${before.length ? `, ${pct >= 0 ? '+' : ''}${pct}%` : ''})</span>
            ${tb || ta ? `<span>토큰 ${tb.toLocaleString()} → <b>${ta.toLocaleString()}</b></span>` : ''}
        </div>
        ${warn.map(w => `<p class="bt-apply-warn">${ico('triangle-exclamation')} ${escapeHtml(w)}</p>`).join('')}
        ${merged?.note ? `<p class="bt-apply-note">${ico('location-dot')} ${escapeHtml(merged.note)}</p>` : ''}
        ${changes}${conflicts}${elsewhere}${droppedHtml}`;
}

/** Latest change that is still waiting for a verdict (blocks stacking several unverified edits). */
function openUnverified(cd) {
    return arr(cd.applyLog).find(x => !x.undone && x.verify && ['unverified', 'pending', 'aborted', 'review'].includes(x.verify.state));
}

async function setVerifyState(char, itemId, patch) {
    const cd = await loadCharData(char);
    const item = arr(cd.applyLog).find(x => x.id === itemId);
    if (!item) return null;
    item.verify = { ...(item.verify || {}), ...patch, at: Date.now() };
    const saved = await saveApplyLog(char, cd);
    renderApplyLog(cd);
    renderFixReview(cd);
    renderActiveStrip();
    return saved === false ? null : item;
}

/** Evaluated test runs made on exactly the card this change started from. */
function baselineRunsFor(cd, item) {
    const sheet = getSettings().evalMode === 'classic' ? null : critHash(critItems(cd));
    const method = critMethod(getSettings().subQuestions && critItems(cd).some(x => arr(x.qs).length), getSettings().passRecheck, critItems(cd).some(x => x.group === CRIT_FUN_GROUP));
    return arr(cd.runs).filter(r => r.eval && !r.before && !r.lang && r.time < item.time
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

// ordinary English words that are also names: never replaced on their own
const NAME_WORDS = new Set('Will Mark Grace Hope Rose May June April August Summer Autumn Joy Faith Art Drew Grant Chase Ray Dawn Sky Angel King Prince Frank Rich Bill Jack Max Miles Lane Reed Stone Young Long Little White Black Brown Green Gray Wolf Fox Lily Ivy Ash Star Luna Winter Snow Rain Storm'.split(' '));
// capitalized words that may stand before a name without being part of it
const NAME_LEAD = /(?:^|[^\p{L}])(?:When|If|While|Once|After|Before|Because|Since|Although|Though|Until|Unless|The|This|That|And|But|Or|So|Then|Yet|With|Without|For|To|In|On|At|As|By|From|Of|About|Around|Even|Only|Let|Make|Keep|Have|Show|Write|Does|Where|What|How|Why|Like|Unlike|Both|Not|Never|Always)\s+$/u;
const NAME_LINE = /^[\s#>*\-•[(<]*(?:\{\{char\}\}\s*[:：]|(?:full |real |korean |japanese |original |english )?names?\b|이름|본명)/i;
const NICK_LINE = /nick-?name|alias|호칭|별명|애칭|\baddress|\bcall(?:s|ed)?\b/i;

/**
 * v4.32.0: card text calls the character {{char}}, not by name. The full name is replaced everywhere, a surname or given name
 * only in English text, where a Korean name cannot be another word. Left alone: spoken lines in quotes, the line that states the
 * name, relatives ("포터 가문") and other people who share the surname. whole = a full Description: "이름(原名)" may stay once.
 */
function charNameToMacro(text, char, { whole = false } = {}) {
    const src = String(text ?? '');
    const known = charNames.get(char?.avatar || char?.name);
    if (known?.multi) return src;
    const full = [...new Set([String(char?.name || '').split(/[(（[|/]/)[0], ...arr(known?.list)].map(x => String(x).trim()))]
        .filter(x => x.length >= 2 && !/\{\{/.test(x)).sort((a, b) => b.length - a.length);
    if (!full.length) return src;
    // v4.35.0: "John Smith(존 스미스)" where only one of the two is known: the other is the same person
    for (const m of src.matchAll(/((?:\p{Lu}[\p{L}'.-]*\s+){0,3}\p{Lu}[\p{L}'.-]*|[\p{Script=Han}ぁ-ゟ゠-ヿ]{2,12}|[가-힣]+(?: [가-힣]+){0,2})\s?[(（]([^()（）\n]{2,40})[)）]/gu)) {
        const lead = m[1].split(/\s+/);
        while (lead.length > 1 && (NAME_WORDS.has(lead[0]) || NAME_LEAD.test(`${lead[0]} `))) lead.shift();
        const [a, b] = [lead.join(' '), m[2].trim()];
        const other = full.includes(b) && !full.includes(a) ? a : full.includes(a) && !full.includes(b) && /^[가-힣]+(?: [가-힣]+){0,2}$/.test(b) && !/[가-힣]/.test(a) ? b : '';
        if (other.length >= 2 && !NAME_WORDS.has(other)) full.push(other);
    }
    full.sort((a, b) => b.length - a.length);
    const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const count = (re) => (src.match(re) || []).length;
    const english = count(/[A-Za-z]/g) > count(/[가-힣ぁ-ゟ゠-ヿ]/g) * 2;
    const parts = !english ? [] : [...new Set(full.flatMap(n => {
        const p = n.split(/[\s·・]+/);
        return p.length > 1 ? p : /^[가-힣]{3}$/.test(n) ? [n.slice(1)] : [];
    }))].filter(p => (/^[A-Za-z]/.test(p) ? p.length >= 3 && !NAME_WORDS.has(p) : p.length >= 2) && !full.includes(p));
    const origin = (p) => { // "(原名)" right after the name goes with it, "(leader)" stays
        const t = p.replace(/^\s*[(（]|[)）]$/g, '').trim();
        return full.includes(t) || (/[\p{Script=Han}ぁ-ゟ゠-ヿ]/u.test(t) && !/[가-힣A-Za-z]/.test(t)) || /^\p{Lu}[\p{L}'.-]*(?:\s+\p{Lu}[\p{L}'.-]*)+$/u.test(t);
    };
    const reFull = new RegExp(`(?<![\\p{L}\\p{N}{])(?:${full.map(esc).join('|')})(\\s*[(（][^()（）\\n]{1,40}[)）])?(?=$|[^A-Za-z0-9가-힣]|${NAME_PARTICLE}+(?![가-힣]))`, 'gu');
    const rePart = parts.length ? new RegExp(`(?<![\\p{L}\\p{N}{-])(?:${parts.map(esc).join('|')})(?![\\p{L}\\p{N}]|-\\p{L}|\\s+(?:[가-힣]|family|clan|household|residence|brothers|sisters|siblings))`, 'gu') : null;
    let stated = !whole;
    return src.split('\n').map(line => {
        if (NAME_LINE.test(line)) { if (full.some(n => line.includes(n))) stated = true; return line; }
        return line.split(/("[^"]*"|“[^”]*”|「[^」]*」|『[^』]*』)/).map((piece, i) => {
            if (i % 2) return piece;
            let t = piece.replace(reFull, (m, paren) => {
                if (paren && origin(paren)) { if (!stated) { stated = true; return m; } return '{{char}}'; }
                return `{{char}}${paren || ''}`;
            });
            if (rePart && !NICK_LINE.test(line)) t = t.replace(rePart, (m, at, all) => {
                const lead = all.slice(0, at);
                // "릴리 포터", "Lily Potter" = someone else; "When Potter" is not
                if (/[가-힣]\s+$/.test(lead) || (/^[A-Za-z]/.test(m) && (/\p{Lu}\p{L}*\s+$/u.test(lead) && !NAME_LEAD.test(lead) || /^\s+\p{Lu}/u.test(all.slice(at + m.length))))) return m;
                return '{{char}}';
            });
            return t;
        }).join('');
    }).join('\n');
}

/** Card text as it should be stored: the user is {{user}}, the character is {{char}}. */
const cardMacros = (text, char, opts) => charNameToMacro(userNameToMacro(text, char).text, char, opts);

/**
 * v4.9.2: card text in any AI answer never names the persona. Walks the parsed JSON and swaps the persona
 * name for {{user}} in card-text keys (paste, fix_paste, card_paste, content, and text next to field/changes).
 * Quotes of the chat (line, quote, evidence) are left as they are.
 */
const CARD_TEXT_KEYS = new Set(['paste', 'fix_paste', 'card_paste', 'content', 'rewrite', 'after']); // v4.11.1: + 말투 수정 줄, 카드 진단 After 예시
function personaToMacroDeep(data) {
    const char = getCurrentCharacter();
    const walk = (v, depth) => {
        if (depth > 8 || !v || typeof v !== 'object') return;
        const cardText = !Array.isArray(v) && ('field' in v || 'changes' in v);
        for (const k of Object.keys(v)) {
            const x = v[k];
            if (typeof x === 'string') { if (CARD_TEXT_KEYS.has(k) || (k === 'text' && cardText)) v[k] = cardMacros(x, char); }
            else walk(x, depth + 1);
        }
    };
    walk(data, 0);
    return data;
}

/** target = { id, text } of the criterion this fix is for, when it came from the grading. */
async function openApplyDialog({ field, text, reason = '', target = null }) {
    const char = getCurrentCharacter();
    if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
    const c = ctx();
    if (c.menuType === 'create') { toastr.warning('새 캐릭터 만들기 화면에서는 적용할 수 없어요'); return; }
    if (!c.callGenericPopup) { copyText(text); return; }
    if (verifying || running) { toastr.warning('지금은 테스트·검증이 진행 중이에요. 끝난 뒤 적용해 주세요.'); return; }
    const s = getSettings();
    const swapped = userNameToMacro(text, char);
    text = charNameToMacro(swapped.text, char);

    // one change at a time
    if (!await settleOpenChange(char)) return;
    const cd0 = await loadCharData(char);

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
        <label class="bt-apply-verify"><input type="checkbox" class="bt-apply-verify-on"> 적용한 뒤 <b>수정 전·후를 비교</b>하고 직접 확정하기
            <small class="bt-apply-verify-cost"></small></label>`;
    const sel = wrap.querySelector('.bt-apply-field');
    const ta = wrap.querySelector('.bt-apply-text');
    const hint = wrap.querySelector('.bt-apply-hint');
    const loreBox = wrap.querySelector('.bt-apply-lore');
    const modes = wrap.querySelector('.bt-apply-modes');
    const preview = wrap.querySelector('.bt-apply-preview');
    const vOn = wrap.querySelector('.bt-apply-verify-on');
    vOn.checked = s.verifyAfterApply !== false;
    wrap.querySelector('.bt-apply-verify-cost').textContent = verifyCostText(cd0, char, target?.id ? [target] : []);
    wrap.querySelectorAll('input[name="bt_apply_mode"]').forEach(r => { r.checked = r.value === mode; });

    let fillSeq = 0;
    let merging = 0;
    const busy = (n) => { merging += n; running = merging > 0; updateRunState(); }; // so that closing the window can stop the request
    const fill = async () => {
        const seq = ++fillSeq;
        key = sel.value;
        preview.innerHTML = '';
        ta.disabled = false; // an unfinished merge locked it, and its result is not wanted any more
        const show = (html) => { if (seq === fillSeq) preview.innerHTML = html; };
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
            show(await applyPreviewHtml(cur, ta.value, null));
            return;
        }
        ta.value = cur; ta.disabled = true;
        hint.textContent = '알맞은 자리를 찾는 중…';
        preview.innerHTML = `<p class="bt-apply-note">${ico('spinner')} AI가 제안을 카드의 알맞은 자리에 고쳐 넣고 있어요…</p>`;
        busy(1);
        try {
            const m = mergeCache[key] || (mergeCache[key] = await mergeSuggestion(key, cur, text, reason));
            if (seq !== fillSeq) return;
            ta.value = m.text;
            hint.textContent = '고쳐 넣은 결과예요. 직접 고쳐도 돼요';
            show(await applyPreviewHtml(cur, m.text, m));
        } catch (e) {
            if (seq !== fillSeq) return;
            delete mergeCache[key];
            console.warn(LOG, 'merge failed', e);
            ta.value = `${cur.replace(/\s+$/, '')}\n\n${text}`;
            hint.textContent = '고쳐 넣기에 실패해서 끝에 붙였어요';
            show(`<p class="bt-apply-warn">${ico('triangle-exclamation')} 고쳐 넣기 실패: ${escapeHtml(e.message)} — 끝에 붙인 결과를 보여줘요.</p>${await applyPreviewHtml(cur, ta.value, null)}`);
        } finally {
            busy(-1);
            if (seq === fillSeq) ta.disabled = false;
        }
    };
    sel.value = key;
    sel.addEventListener('change', fill);
    wrap.querySelectorAll('input[name="bt_apply_mode"]').forEach(r => r.addEventListener('change', () => {
        mode = r.value; s.applyMode = mode; saveSettings(); fill();
    }));
    fill();

    const loreKeys = () => wrap.querySelector('.bt-apply-keys').value.split(/[,，、]/).map(x => x.trim()).filter(Boolean);
    for (;;) { // v4.31.0: when something is missing the window opens again, with everything typed so far still in it
        const res = await c.callGenericPopup(wrap, c.POPUP_TYPE.CONFIRM, '', { okButton: '적용', cancelButton: '취소', wide: true, large: false, allowVerticalScrolling: true });
        if (!saidYes(res)) {
            fillSeq++; // ignore a merge that finishes after closing
            if (merging) stopTest();
            return;
        }
        if (ta.disabled) { toastr.warning('아직 알맞은 자리를 찾는 중이에요. 끝난 뒤에 적용을 눌러 주세요.'); continue; }
        if (key === 'lorebook' && worldName && !loreKeys().length) { toastr.warning('키워드를 하나 이상 적어 주세요'); continue; }
        break;
    }
    fillSeq++;
    if (merging) { stopTest(); while (merging) await sleep(50); } // a request left over from another field
    if (getCurrentCharacter()?.avatar !== char.avatar) { toastr.warning('그사이 캐릭터가 바뀌어서 적용하지 않았어요'); return; }
    const verify = vOn.checked;
    if (s.verifyAfterApply !== verify) { s.verifyAfterApply = verify; saveSettings(); }
    const finalText = ta.value;

    try {
        const vInfo = { state: verify ? 'pending' : 'unverified', ...(target?.id ? { target: { id: target.id, text: target.text } } : {}) };
        let itemId;
        const cdB = await loadCharData(char);
        const epochBefore = cdB.cardEpoch || 0;
        const beforeHash = cardHashNow(char);
        if (key === 'lorebook') {
            if (!worldName) { copyText(finalText); toastr.warning('연결된 로어북이 없어서 내용만 복사했어요'); return; }
            const keys = loreKeys();
            const uid = await addLoreEntry(worldName, { comment: wrap.querySelector('.bt-apply-comment').value.trim(), keys, content: finalText });
            itemId = await logApply(char, { kind: 'lore', label: `로어북: ${wrap.querySelector('.bt-apply-comment').value.trim() || '새 항목'}`, world: worldName, uid, keys, after: finalText, epochBefore, beforeHash, verify: vInfo });
            toastr.success('로어북에 새 항목을 추가했어요');
        } else {
            const before = readField(key);
            if (before === null) throw new Error('캐릭터 편집 칸을 찾지 못했어요');
            itemId = await writeLogged(char, key, finalText, { label: APPLY_FIELDS[key].label, before, after: finalText, mode, epochBefore, beforeHash, verify: vInfo });
            const saved = await flushCardSaves(char);
            toastr[saved ? 'success' : 'warning'](`${APPLY_FIELDS[key].label}에 적용했어요${saved ? ' (저장됨 · 원본 백업됨)' : '. 저장됐는지는 확인하지 못했어요'}`);
            if (!saved && verify) { await setVerifyState(char, itemId, { state: 'unverified' }); toastr.warning('저장이 확인되지 않아서 비교는 건너뛰었어요'); return; }
        }
        if (verify) await verifyApply(itemId);
        else setStatus('✅ 카드에 적용했어요 — 적용 기록에서 수정 전·후를 비교할 수 있어요');
    } catch (e) {
        console.error(LOG, e);
        btError(`적용 실패: ${e.message}`);
    }
}

// --- always-visible strip: everything Bot Tester is doing behind the chat ---

/** data = the open character's record when the caller already has it (reading it again is slow once a lot is saved). */
async function renderActiveStrip(data = null) {
    updateStopUI();
    const el = $id('active');
    if (!el) return;
    const char = getCurrentCharacter();
    const cd = char ? data || await loadCharData(char) : emptyCharData();
    if (char && !isOpenChar(char)) return; // another character was opened meanwhile
    refreshCollapsibles(cd).catch(() => {});
    renderGuide(cd).catch(() => {});
    const s = getSettings();
    const chips = [];
    if (verifying) chips.push(['flask', `수정 전·후 비교 중 (${verifying.step})`, 'busy', 'log']);
    if (char) {
        const meta = legacyMeta();
        if (meta?.on) chips.push(['clock-rotate-left', '이 채팅: 예전 캐해 들어감', 'warn', 'rescue']);
        if (chatNoteBlockRe().test(currentChatNote() || '')) chips.push(['note-sticky', '작가 노트: 봇 테스터 블록', 'warn', 'rescue']);
        const un = arr(cd.applyLog).filter(x => !x.undone && x.verify && ['unverified', 'aborted'].includes(verifyStateOf(x)));
        const wait = arr(cd.applyLog).filter(x => !x.undone && verifyStateOf(x) === 'review');
        if (wait.length && !verifying) chips.push(['scale-balanced', `확정 기다리는 수정 ${wait.length}개`, 'warn', `fix:${wait[0].id}`]);
        if (un.length && !verifying) chips.push(['pen-to-square', `비교 안 한 수정 ${un.length}개`, 'warn', 'log']);
    }
    if (s.testRestore && !running) chips.push(['sliders', '테스트 전용 프롬이 켜진 채 남음', 'bad', 'rescue']);
    if (s.legacyAuto) chips.push(['wand-magic-sparkles', '자동 예전 캐해 켜짐', '', 'legacy']);
    el.style.display = chips.length ? '' : 'none';
    el.innerHTML = chips.map(([icon, text, cls, go]) => `<button type="button" class="bt-active-chip ${cls}" data-go="${go}" title="눌러서 보기">${ico(icon)}<span>${escapeHtml(text)}</span>${ico('chevron-right')}</button>`).join('');
    el.querySelectorAll('.bt-active-chip').forEach(b => b.addEventListener('click', () => {
        const go = b.dataset.go;
        if (go.startsWith('fix:')) { openFixReview(Number(go.slice(4))); return; }
        if (go === 'legacy') { switchTab('source'); scrollPanelTo($id('legacy_card') || document.querySelector('#bt_panel [id*="legacy"]')); return; }
        switchTab('doctor');
        scrollPanelTo(go === 'log' ? $id('apply_log') : $id('rescue_card'));
    }));
}

function applyBtn(cls, idx) {
    return `<button type="button" class="bt-iconbtn bt-applybtn ${cls}" data-idx="${idx}" title="카드에 적용">${ico('file-import')}</button>`;
}
