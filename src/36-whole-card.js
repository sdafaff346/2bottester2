// ---------------------------------------------------------------------------
// 카드 전체 검사·고치기 (v4.12.0): every card field, the advanced definitions and the character's own
// lorebooks are checked TOGETHER against one fixed checklist; the extension computes the scores from
// the verdicts (not a felt number). Then the parts the creator picks are rewritten together, so
// content can move between them without being repeated, and every change is applied with a backup.
// ---------------------------------------------------------------------------

/** Card fields in the order SillyTavern's editor shows them. [key, label, how often it is sent] */
const WHOLE_FIELDS = [
    ['description', 'Description', 'perm'],
    ['personality', 'Personality', 'perm'],
    ['scenario', 'Scenario', 'perm'],
    ['first_mes', '첫 메시지', 'once'],
    ['mes_example', '예시 대사', 'fade'],
    ['system_prompt', '메인 프롬프트 덮어쓰기', 'perm'],
    ['post_history', 'Post-History 지시', 'perm'],
    ['char_note', 'Character Note', 'perm'],
];

/** What belongs in each part (SillyTavern card-writing practice). Shown to the reviewer as ROLE. */
const WHOLE_ROLES = {
    description: 'who the character is: identity, look, background, relationships, and how the traits show in scenes',
    personality: 'a short summary of personality and voice; it is sent next to Description, so it must not repeat it',
    scenario: 'the situation and setting the chat starts from',
    first_mes: 'the opening scene: starts in the middle of a concrete situation, ends on something {{user}} can react to',
    mes_example: '2-3 distinct example exchanges that show voice, rhythm and actions',
    system_prompt: 'main prompt override: how the model should narrate and format (it REPLACES the preset main prompt)',
    post_history: 'post-history instructions: a few short rules the model must not forget, sent last every turn',
    char_note: "Character's Note: a short reminder inserted near the end of the chat",
    creator_notes: 'notes for people who use the card; never sent to the model',
    lore: 'lorebook entry: keyword entries hold situational info (a place, event, side character, item) needed only when the keyword appears; constant entries are sent every turn like Description',
};

/** The fixed checklist every part is graded on. [id, Korean label, weight, check for the reviewer] */
const WHOLE_CHECKS = [
    ['role', '이 칸에 맞는 내용', 2, 'Holds only what belongs in this part (see its ROLE) and nothing that belongs in another part.'],
    ['canon', '원작·기준표와 맞음', 3, 'Agrees with the reference, the criteria sheet and the creator\'s direction and note; no contradiction.'],
    ['play', '장면에서 쓸 수 있게 씀', 2, 'Written as playable behavior, voice and cues the model can act out, not as a list of wiki facts.'],
    ['fun', '재미 장치·스타일', 2, 'Uses the creator\'s fun style (or the fun principles): directorial cues, visible beats, hooks, gaps, running bits.'],
    ['clean', '겹침·충돌 없음', 2, 'Does not repeat or contradict another part; prohibitions come with what to do instead.'],
];
const WHOLE_VERDICT = { pass: 1, partial: 0.5, fail: 0 };
const WHOLE_VERDICT_LABEL = { pass: '통과', partial: '부분', fail: '실패', na: '해당 없음' };
const WHOLE_CROSS_LABEL = { overlap: '겹침', conflict: '충돌', misplaced: '자리 틀림', missing: '빠짐' };
/** Fun checks used when the creator saved no proven style. */
const WHOLE_FUN_DEFAULT = [
    '성격이 장면에서 어떻게 보이는지 알려 주는 연출 지시가 있다',
    '기분·모드가 바뀌는 순간이 몸짓 같은 눈에 보이는 신호로 정해져 있다',
    '금지문에는 대신 할 행동이 붙어 있다',
    '호칭·별명·반복 개그처럼 관계를 보여 주는 작은 장치가 있다',
    '아껴 두는 시그니처 대사나 행동이 있다',
    '숨기는 속마음과 그게 몸으로 새는 방식이 있다',
    '첫 메시지가 구체적인 상황 한가운데서 시작해 유저가 반응할 거리로 끝난다',
];
// lorebook text sent to the reviewer (constant entries first), original text per rewrite call, rewrite calls at most
const WHOLE_LORE_CHARS = 24000;
const WHOLE_LORE_ENTRY = 4000;
const WHOLE_BUNDLE_CHARS = 9000;
const WHOLE_MAX_BUNDLES = 3;

/** Fingerprint of everything that was checked: tells whether the card or a lorebook changed since. */
const wholeHash = (parts) => hashText(parts.map(p => `${p.id}\n${p.text.trim()}\n${arr(p.keys).join(',')}`).join('\n\n'));

let wholeState = { parts: [], check: null, fixes: null };

/** The fun rules the card is graded on: the creator's saved style, else the defaults. */
function wholeFunRules() {
    const ref = String(getSettings().funReference || '');
    const fromStyle = ref.split('\n').map(x => x.replace(/^\s*(?:[-*•·]|\d+[.)])\s*/, '').trim())
        .filter(x => x && !/^\(.*기준\)$/.test(x) && x.length >= 6).slice(0, 10);
    return fromStyle.length >= 3 ? { own: true, rules: fromStyle } : { own: false, rules: WHOLE_FUN_DEFAULT };
}

/** Every part of the card: fields, read-only creator notes, and the entries of the character's own lorebooks. */
async function gatherWholeParts(char) {
    const parts = [];
    for (const [key, label, cost] of WHOLE_FIELDS) {
        const text = rawCardValue(char, key);
        // an empty prompt override stays empty: filling it would replace the creator's preset prompt
        const editable = !!text.trim() || !['system_prompt', 'post_history'].includes(key);
        parts.push({ id: `f:${key}`, kind: 'field', field: key, label, text, cost, editable, role: WHOLE_ROLES[key] });
    }
    const notes = String(char?.data?.creator_notes ?? char?.creatorcomment ?? '').trim();
    if (notes) parts.push({ id: 'f:creator_notes', kind: 'notes', label: "Creator's Notes", text: notes, cost: 'none', editable: false, role: WHOLE_ROLES.creator_notes });
    let books = [];
    try { books = await getLinkedBooks(char); } catch (e) { console.warn(LOG, 'whole check: lorebooks not found', e); }
    for (const b of books.filter(x => ['char', 'extra', 'manual', 'embedded'].includes(x.kind))) {
        let list = [];
        try {
            list = b.kind === 'embedded'
                ? arr(char?.data?.character_book?.entries).map((e, i) => ({ uid: e.id ?? i, key: e.keys || [], content: e.content || '', comment: e.comment || e.name || '', constant: !!e.constant, disable: e.enabled === false }))
                : Object.values((await loadWorld(b.name))?.entries || {});
        } catch (e) { console.warn(LOG, 'whole check: lorebook load failed', b.name, e); continue; }
        for (const e of list) {
            if (e.disable || !String(e.content || '').trim()) continue;
            const keys = arr(e.key).map(String).filter(k => k.trim());
            parts.push({
                id: `l:${b.name}:${e.uid}`, kind: 'lore', book: b.name, uid: e.uid, keys, comment: String(e.comment || ''),
                label: `로어북: ${e.comment || keys.slice(0, 3).join(', ') || `#${e.uid}`}`,
                text: String(e.content), cost: e.constant ? 'lorec' : 'lorek', editable: !b.readonly, role: WHOLE_ROLES.lore,
            });
        }
    }
    return parts;
}

/** The lorebook parts that fit in one request: constant entries first. The rest are only named. */
function wholeLoreSplit(parts) {
    const lore = parts.filter(p => p.kind === 'lore').sort((a, b) => (a.cost === 'lorec' ? 0 : 1) - (b.cost === 'lorec' ? 0 : 1));
    const sent = [];
    const skipped = [];
    let used = 0;
    for (const p of lore) {
        const len = Math.min(p.text.length, WHOLE_LORE_ENTRY);
        if (used + len > WHOLE_LORE_CHARS) { skipped.push(p); continue; }
        used += len;
        sent.push(p);
    }
    return { sent, skipped };
}

function wholePartBlock(p, max = p.kind === 'lore' ? WHOLE_LORE_ENTRY : 30000) {
    const head = p.kind === 'lore'
        ? `### [${p.id}] ${p.label} (${p.cost === 'lorec' ? 'constant — sent every turn' : `keywords: ${p.keys.slice(0, 6).join(', ') || 'none'}`})`
        : `### [${p.id}] ${p.label}${p.editable ? '' : ' (read only)'}`;
    return `${head}\nROLE: ${p.role}\n${p.text.trim() ? truncate(p.text, max) : '(empty)'}`;
}

/**
 * Score of one part from its verdicts: pass 1, partial 0.5, fail 0, weighted by WHOLE_CHECKS.
 * "na" and unknown verdicts are left out. null when nothing was graded.
 */
function wholePartScore(verdicts) {
    let got = 0;
    let max = 0;
    for (const [id, , w] of WHOLE_CHECKS) {
        const v = verdicts?.[id];
        if (!(v in WHOLE_VERDICT)) continue;
        got += WHOLE_VERDICT[v] * w;
        max += w;
    }
    return max ? Math.round(got / max * 100) : null;
}

/**
 * Turns the reviewer's JSON into checked results. A deduction must quote the part (the quote has to
 * really be in it) or say the content is missing; otherwise it becomes "na", so a made-up quote can't
 * cost points. The card score weights parts by how often they are sent (every turn = 2, else 1).
 */
function wholeResult(parts, raw, funRules) {
    const byId = Object.fromEntries(parts.map(p => [p.id, p]));
    const rows = [];
    for (const r of arr(raw?.parts)) {
        const p = byId[String(r?.id || '')];
        if (!p || rows.some(x => x.id === p.id)) continue;
        const pool = quoteKey(p.text);
        const checks = WHOLE_CHECKS.map(([id, label, weight]) => {
            const c = arr(r.checks).find(x => x && String(x.c) === id) || {};
            let v = ['pass', 'partial', 'fail', 'na'].includes(c.v) ? c.v : 'na';
            const quote = String(c.quote || '').trim();
            const found = !!quote && quoteKey(quote).length >= 4 && pool.includes(quoteKey(quote));
            const missing = c.missing === true || c.missing === 'true';
            let dropped = false;
            if ((v === 'fail' || v === 'partial') && !found && !missing) { v = 'na'; dropped = true; }
            const bad = v === 'fail' || v === 'partial';
            return { id, label, weight, v, quote: bad && found ? truncate(quote, 200) : '', missing: bad && missing && !found, why: bad || dropped ? String(c.why || '') : '', dropped };
        });
        const verdicts = Object.fromEntries(checks.map(c => [c.id, c.v]));
        rows.push({ id: p.id, label: p.label, kind: p.kind, cost: p.cost, editable: p.editable, score: wholePartScore(verdicts), checks });
    }
    const graded = rows.filter(r => r.score !== null && r.kind !== 'notes');
    const wsum = graded.reduce((a, r) => a + (r.cost === 'perm' || r.cost === 'lorec' ? 2 : 1), 0);
    const overall = wsum ? Math.round(graded.reduce((a, r) => a + r.score * (r.cost === 'perm' || r.cost === 'lorec' ? 2 : 1), 0) / wsum) : null;
    const allText = quoteKey(parts.map(p => p.text).join('\n'));
    const fun = funRules.rules.map((rule, i) => {
        const f = arr(raw?.fun_rules).find(x => Number(x?.n) === i + 1) || {};
        let v = ['pass', 'partial', 'fail', 'na'].includes(f.v) ? f.v : 'na';
        const quote = String(f.quote || '').trim();
        const found = !!quote && quoteKey(quote).length >= 4 && allText.includes(quoteKey(quote));
        if (v === 'pass' && !found) v = 'na'; // a kept rule must be shown in the card
        return { n: i + 1, rule, v, quote: found ? truncate(quote, 200) : '', why: String(f.why || '') };
    });
    const funGraded = fun.filter(f => f.v in WHOLE_VERDICT);
    const funScore = funGraded.length ? Math.round(funGraded.reduce((a, f) => a + WHOLE_VERDICT[f.v], 0) / funGraded.length * 100) : null;
    const ids = new Set(parts.map(p => p.id));
    const cross = arr(raw?.cross).filter(x => x && WHOLE_CROSS_LABEL[x.type])
        .map(x => ({ type: x.type, parts: arr(x.parts).map(String).filter(id => ids.has(id)), detail: String(x.detail || ''), quote: String(x.quote || '') }))
        .filter(x => x.detail);
    const plan = arr(raw?.plan).filter(x => x && x.what && !isStockNote(x.what))
        .map(x => ({ id: ids.has(String(x.id)) ? String(x.id) : 'new_lore', priority: ['high', 'medium', 'low'].includes(x.priority) ? x.priority : 'medium', what: String(x.what), why: String(x.why || ''), paste: String(x.paste || '') }))
        .sort((a, b) => ({ high: 0, medium: 1, low: 2 }[a.priority] - { high: 0, medium: 1, low: 2 }[b.priority]));
    return { summary: String(raw?.summary || ''), parts: rows, overall, fun, funScore, funOwn: funRules.own, cross, plan };
}

function wholeCheckSystem(cd, funRules) {
    return withCustom([
        'You are a senior roleplay-bot editor. You review a whole character card AT ONCE: every field, the advanced definitions and the character\'s lorebook entries, and how they work together.',
        'Each part is shown as "### [id] label" with its ROLE (what belongs in it).',
        `Grade EVERY part that has text on this fixed checklist (one verdict each: "pass" | "partial" | "fail" | "na"):\n${WHOLE_CHECKS.map(([id, , , check]) => `- ${id}: ${check}`).join('\n')}`,
        '"na" = the check does not apply to this part (e.g. canon for a pure formatting prompt). Read-only parts are graded too, but never planned for edits.',
        'EVIDENCE: for "fail" and "partial" copy in "quote" the exact words from THAT part that show the problem (short, unchanged). When the problem is something MISSING, set "missing": true and leave quote empty. A deduction without a real quote or "missing" is thrown away. "why" = one Korean line.',
        'KEEP PASSES SHORT: for "pass" and "na" leave quote and why empty.',
        `FUN RULES — grade the whole card on each numbered rule (pass = the card clearly does it: quote where; partial; fail; na):\n${funRules.rules.map((r, i) => `${i + 1}. ${r}`).join('\n')}`,
        'CROSS-PART PROBLEMS in "cross": "overlap" (the same content in two parts), "conflict" (parts disagree: voice, facts, rules), "misplaced" (content in the wrong part, e.g. a situational detail in Description that belongs in a keyword lorebook entry, or an every-turn rule hidden in a keyword entry), "missing" (something the card needs and no part has). Name the part ids.',
        'PLAN: the edits that would improve the card most, most important first (at most 15). "id" = the part to change, or "new_lore" for a new keyword entry. For an EMPTY prompt override (main prompt / post-history), do not plan to fill it; you may give a "paste" the creator can add themselves. Never plan edits to read-only parts.',
        'Grade against the creator\'s direction first, then the reference. The creator\'s note (AU) is correct by definition.',
        funGuard(cd),
        STOCK_RULE,
        pasteLangRule(cd, { keys: true }),
        NO_SHIP_RULE,
        'Human-readable strings in natural Korean. JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object:',
        '{"summary": "<2-3 Korean sentences>", "parts": [{"id": "<part id>", "checks": [{"c": "role|canon|play|fun|clean", "v": "pass|partial|fail|na", "quote": "", "missing": false, "why": ""}]}], "fun_rules": [{"n": 1, "v": "pass|partial|fail|na", "quote": "", "why": ""}], "cross": [{"type": "overlap|conflict|misplaced|missing", "parts": ["<id>"], "detail": "<Korean>", "quote": ""}], "plan": [{"id": "<part id or new_lore>", "priority": "high|medium|low", "what": "<Korean: what to change>", "why": "<Korean>", "paste": ""}]}',
    ].filter(Boolean).join('\n'), 'doctor');
}

async function runWholeCheck() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const s = getSettings();
    running = true;
    stopRequested = false;
    updateRunState();
    try {
        setStatus('🧩 카드 칸과 로어북을 모으는 중…');
        const parts = await gatherWholeParts(char);
        const cd = await loadCharData(char);
        const funRules = wholeFunRules();
        const { sent, skipped } = wholeLoreSplit(parts);
        const shown = [...parts.filter(p => p.kind !== 'lore' && p.text.trim()), ...sent];
        if (!shown.length) throw new Error('검사할 카드 내용이 없어요');
        const items = critItems(cd).filter(x => x.src === 'canon' || x.src === 'custom');
        const prompt = [
            String(cd.refText || '').trim() ? `[Reference material]\n${gradingRef(cd, char.name, refLimit(), gradingFocus(cd, shown.map(p => p.text).join('\n')))}` : '[No reference material — judge canon only from the creator\'s direction; the card is not proof]',
            String(cd.authorNote || '').trim() ? `[Creator's note — intentional AU changes]\n${cd.authorNote}` : '',
            items.length ? `[Criteria sheet for this character]\n${items.map(x => `- ${x.text}`).join('\n')}` : '',
            timePointBlock(cd),
            `[The card — ${shown.length} parts]\n${shown.map(p => wholePartBlock(p)).join('\n\n')}`,
            skipped.length ? `[Lorebook entries not shown (too many): ${skipped.map(p => p.label.replace(/^로어북: /, '')).slice(0, 40).join(', ')}]` : '',
            'Now output the JSON.',
        ].filter(Boolean).join('\n\n');
        const raw = await requestJsonComplete({ system: wholeCheckSystem(cd, funRules), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '🧩 카드 전체 검사 중…', expect: ['parts'] });
        const result = { ...wholeResult(parts, raw, funRules), time: Date.now(), hash: wholeHash(parts), skipped: skipped.length, hasRef: String(cd.refText || '').trim().length >= 100 };
        if (!result.parts.length) throw new Error('AI가 칸을 하나도 채점하지 않았어요. 다시 검사하거나 평가용 연결을 다른 모델로 바꿔 주세요.');
        const cd2 = await loadCharData(char);
        cd2.wholeCheck = result;
        await saveCharData(char, cd2);
        if (getCurrentCharacter()?.avatar !== char.avatar) { setStatus('✅ 카드 전체 검사를 끝내고 저장했어요. 그 캐릭터를 열면 보여요'); return; }
        wholeState = { parts, check: result, fixes: null };
        renderWholeCheck();
        setStatus(`✅ 카드 전체 검사 완료 — 카드 ${scoreText(result.overall)} · 재미 ${scoreText(result.funScore)}`);
        setMinimized(false);
        scrollPanelTo($id('whole_result'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 카드 전체 검사 실패: ${e.message}`);
        btError(`카드 전체 검사 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

/** Splits the picked parts into rewrite calls of at most WHOLE_BUNDLE_CHARS original text, in card order. */
function wholeBundles(picked) {
    const out = [];
    let cur = [];
    let size = 0;
    for (const p of picked) {
        const len = Math.max(p.text.length, 200);
        if (cur.length && size + len > WHOLE_BUNDLE_CHARS) { out.push(cur); cur = []; size = 0; }
        cur.push(p);
        size += len;
    }
    if (cur.length) out.push(cur);
    return out;
}

function wholeFixSystem(cd) {
    return withCustom([
        'You are a senior roleplay-bot editor. Rewrite the parts listed under [Parts to rewrite] TOGETHER, using the review and the plan, so the whole card plays better.',
        'Write the FULL new text of every part you were asked to rewrite (not a diff). You may move content between those parts so each holds only what its ROLE says; content must not be repeated across parts.',
        'Content that belongs in a keyword lorebook entry may go to "new_lore" (name, 1-5 trigger keywords, content). Content must never be lost: what you take out of a part goes to another listed part or to new_lore, unless it is a pure duplicate of another part.',
        'For a lorebook part you may also give better trigger "keys" (keep the working ones). Do not output parts that are not in the list. Do not invent new parts other than new_lore.',
        'Keep each part\'s own format (prose, lists, brackets, headers). Keep every macro ({{char}}, {{user}}, {{random}}…). Keep quoted spoken lines word for word unless the plan says to change them.',
        'Fix what the review found; keep what passed. Protected parts stay as they are.',
        'For lorebook entries you think should be deleted, do not output them; list them in "remove" with a Korean reason (the creator deletes them by hand).',
        funGuard(cd),
        pasteLangRule(cd, { keys: true }),
        NO_SHIP_RULE,
        'Explanations in natural Korean. JSON rules: straight double quotes, escape " and newlines inside strings, no trailing commas. Output ONE JSON object:',
        '{"parts": [{"id": "<part id>", "text": "<full new text>", "keys": ["<only for lorebook parts, optional>"], "changes": ["<Korean: what changed and why, short>"]}], "new_lore": [{"name": "", "keys": [""], "content": "", "why": "<Korean>"}], "remove": [{"id": "<lorebook part id>", "why": "<Korean>"}]}',
    ].filter(Boolean).join('\n'), 'doctor');
}

/** Checks a rewritten part with the token diet's 0-token checks (macros, persona name, names, changed lines). */
function wholeFixChecks(orig, text, { names = [], persona = '' } = {}) {
    // before/after are set so dietChecks' "not shorter" warning never fires: a rewrite may grow
    return dietChecks(orig, { compressed: text, lore: [], before: 1, after: 0 }, { quotesKept: true, names, persona });
}

async function runWholeFix() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const check = wholeState.check;
    if (!check) { toastr.warning('먼저 카드 전체 검사를 해 주세요'); return; }
    const ids = [...document.querySelectorAll('#bt_panel .bt-whole-pick:checked')].map(x => x.value);
    const parts = await gatherWholeParts(char);
    const picked = parts.filter(p => ids.includes(p.id) && p.editable);
    if (!picked.length) { toastr.warning('고칠 칸을 골라주세요'); return; }
    const bundles = wholeBundles(picked);
    if (bundles.length > WHOLE_MAX_BUNDLES) { toastr.warning(`한 번에 고치기엔 너무 많아요. 칸을 줄여서 골라 주세요 (글자 수 기준 ${WHOLE_MAX_BUNDLES}묶음까지).`); return; }
    const s = getSettings();
    const cd = await loadCharData(char);
    if (running) return; // pressed twice while the lines above were waiting
    running = true;
    stopRequested = false;
    updateRunState();
    const c0 = ctx();
    const userName = String(c0.name1 || '').trim();
    const charName = String(c0.name2 || '').trim();
    const names = dietKnownNames(parts, userName);
    const persona = [...userName].length >= 2 && userName !== charName && !/^\{\{user\}\}$/i.test(userName) && !names.includes(userName) ? userName : '';
    const fixes = { parts: [], newLore: [], remove: [], errors: [] };
    try {
        for (const [i, bundle] of bundles.entries()) {
            if (stopRequested) break;
            const inBundle = new Set(bundle.map(p => p.id));
            const review = check.parts.filter(r => inBundle.has(r.id)).map(r => `- [${r.id}] ${r.label}: ${r.checks.filter(c => c.v === 'fail' || c.v === 'partial').map(c => `${c.label} ${WHOLE_VERDICT_LABEL[c.v]}${c.why ? ` (${c.why})` : ''}${c.quote ? ` "${c.quote}"` : ''}`).join(' / ') || '통과'}`).join('\n');
            const cross = check.cross.filter(x => x.parts.some(id => inBundle.has(id))).map(x => `- ${WHOLE_CROSS_LABEL[x.type]} [${x.parts.join(', ')}]: ${x.detail}`).join('\n');
            const plan = check.plan.filter(x => inBundle.has(x.id) || x.id === 'new_lore').map(x => `- (${x.priority}) [${x.id}] ${x.what}${x.why ? ` — ${x.why}` : ''}`).join('\n');
            const others = parts.filter(p => !inBundle.has(p.id) && p.text.trim() && (p.kind !== 'lore' || p.cost === 'lorec'));
            const prompt = [
                String(cd.refText || '').trim() ? `[Reference material]\n${gradingRef(cd, char.name, refLimit(), gradingFocus(cd, bundle.map(p => p.text).join('\n')))}` : '',
                String(cd.authorNote || '').trim() ? `[Creator's note — intentional AU changes]\n${cd.authorNote}` : '',
                `[Review of these parts]\n${review}`,
                cross ? `[Problems between parts]\n${cross}` : '',
                plan ? `[Plan]\n${plan}` : '',
                others.length ? `[Other parts of the card — context only, do not output them]\n${others.map(p => wholePartBlock(p, 2500)).join('\n\n')}` : '',
                `[Parts to rewrite]\n${bundle.map(p => wholePartBlock(p, Infinity)).join('\n\n')}`,
                'Now output the JSON.',
            ].filter(Boolean).join('\n\n');
            try {
                const raw = await requestJsonComplete({ system: wholeFixSystem(cd), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: `🧩 (${i + 1}/${bundles.length}) 카드 칸 함께 고치는 중…`, expect: ['parts'] });
                for (const r of arr(raw?.parts)) {
                    const p = bundle.find(x => x.id === String(r?.id || ''));
                    if (!p || fixes.parts.some(x => x.id === p.id)) continue;
                    const text = cardMacros(String(r.text ?? ''), char, { whole: true });
                    if (!text.trim()) continue;
                    const keys = p.kind === 'lore' ? aiKeyList(r.keys).slice(0, 12) : [];
                    fixes.parts.push({
                        id: p.id, part: p, text, keys: keys.length && keys.join('\u0000') !== p.keys.join('\u0000') ? keys : [],
                        changes: arr(r.changes).map(String).filter(Boolean).slice(0, 6),
                        before: await countTokens(p.text), after: await countTokens(text),
                        checks: wholeFixChecks(p.text, text, { names, persona }),
                    });
                }
                for (const e of arr(raw?.new_lore)) {
                    const content = cardMacros(String(e?.content || ''), char).trim();
                    const keys = aiKeyList(e?.keys).slice(0, 8);
                    if (content && keys.length) fixes.newLore.push({ name: String(e.name || keys[0]), keys, content, why: String(e.why || '') });
                }
                for (const x of arr(raw?.remove)) {
                    const p = parts.find(q => q.id === String(x?.id || '') && q.kind === 'lore');
                    if (p && !fixes.remove.some(y => y.id === p.id)) fixes.remove.push({ id: p.id, label: p.label, why: String(x.why || '') });
                }
            } catch (e) {
                if (e.message === '중단됨') throw e;
                fixes.errors.push(`${bundle.map(p => p.label).join(', ')}: ${e.message}`);
            }
            if (getCurrentCharacter()?.avatar !== char.avatar) throw new Error('그사이 다른 캐릭터로 바뀌었어요');
            wholeState.fixes = fixes;
            renderWholeFixes();
        }
        setStatus(`${stopRequested ? '⏹ 카드 함께 고치기 중단' : '✅ 카드 함께 고치기 완료'} — 칸 ${fixes.parts.length}개${fixes.newLore.length ? ` · 새 로어북 ${fixes.newLore.length}개` : ''}. 확인 후 적용하세요`);
        setMinimized(false);
        scrollPanelTo($id('whole_fixes'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 카드 함께 고치기 실패: ${e.message}`);
        btError(`카드 함께 고치기 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

/** Replaces a lorebook entry's keys (undoable from the apply log). */
async function applyLoreKeySet(part, keys, group = 0) {
    const char = getCurrentCharacter();
    const data = await loadWorld(part.book);
    const e = data?.entries?.[part.uid];
    if (!e) throw new Error('로어북 항목을 찾지 못했어요');
    const before = [...arr(e.key)];
    const { keys: tested } = testLoreKeys(keys.filter(k => !before.includes(k)), loreNames());
    const next = keys.map(k => (before.includes(k) ? k : '')).filter(Boolean).concat(tested);
    if (!next.length) return;
    e.key = next;
    await saveWorld(part.book, data);
    try { ctx().reloadWorldInfoEditor?.(part.book, true); } catch { /* optional */ }
    await logApply(char, { kind: 'lore-keys', label: `로어북 키워드: ${part.label.replace(/^로어북: /, '')} (함께 고치기)`, world: part.book, uid: part.uid, before, after: e.key, ...(group ? { group } : {}) });
}

/** Applies one rewritten part. ask=false skips the per-item confirm (used by "apply all"). */
async function applyWholePart(fx, { ask = true, group = 0 } = {}) {
    const p = fx.part;
    // new text and new keywords of one entry are one change
    const char = getCurrentCharacter();
    const own = !group && p.kind === 'lore' && fx.keys.length ? Date.now() : 0;
    const base = own ? await changeBase(char) : null;
    const opts = { tag: '함께 고치기', noun: '고친 내용', ask, expect: p.text, group: group || own };
    const note = [fx.changes.join(' / '), dietCheckNote(fx)].filter(Boolean).join('\n');
    const ok = p.kind === 'lore'
        ? await applyReplace({ kind: 'lore', world: p.book, uid: p.uid, label: p.label }, fx.text, { ...opts, note })
        : await applyReplace({ kind: 'field', field: p.field, label: p.label }, fx.text, { ...opts, note });
    if (ok && p.kind === 'lore' && fx.keys.length) {
        try { await applyLoreKeySet(p, fx.keys, group || own); } catch (e) { btError(`키워드 적용 실패: ${e.message}`); }
    }
    if (ok) fx.applied = true;
    if (ok && own) await tieGroup(char, own, base, { verify: ok.verify });
    return !!ok;
}

async function applyWholeNewLore(nl, group = 0) {
    const char = getCurrentCharacter();
    const world = await resolveCharWorld(char);
    if (!world) { toastr.warning('이 캐릭터에 연결된 로어북이 없어요. 캐릭터 편집 화면의 🌐 버튼으로 연결한 뒤 다시 적용하세요.'); return false; }
    try {
        const uid = await addLoreEntry(world, { comment: nl.name, keys: nl.keys, content: nl.content });
        await logApply(char, { kind: 'lore', label: `로어북: ${nl.name} (함께 고치기)`, world, uid, keys: nl.keys, after: nl.content, ...(group ? { group } : {}) });
        nl.applied = true;
        toastr.success(`“${world}” 로어북에 새 항목을 추가했어요`);
        return true;
    } catch (e) { btError(`로어북 항목 추가 실패: ${e.message}`); return false; }
}

async function applyWholeAll() {
    const fx = wholeState.fixes;
    if (!fx || running) return;
    const todo = fx.parts.filter(x => !x.applied);
    const lore = fx.newLore.filter(x => !x.applied);
    if (!todo.length && !lore.length) { toastr.info('적용할 게 남아 있지 않아요'); return; }
    const c = ctx();
    const char = getCurrentCharacter();
    const s = getSettings();
    let verify = false;
    if (c.callGenericPopup) {
        if (!await settleOpenChange(char)) return;
        const list = [...todo.map(x => x.part.label), ...lore.map(x => `새 로어북: ${x.name}`)];
        const wrap = document.createElement('div');
        wrap.className = 'bt-apply-dialog';
        wrap.innerHTML = `<h3>한꺼번에 적용할까요?</h3><p>${list.map(escapeHtml).join('<br>')}</p><p class="bt-apply-note">원래 내용은 전부 백업돼요. 비교, 확정, 되돌리기는 한 번에 해요. 적용 기록에서는 하나씩 되돌릴 수도 있어요.</p>
            <label class="bt-apply-verify"><input type="checkbox" class="bt-apply-vcheck" ${s.verifyAfterApply !== false ? 'checked' : ''}> 넣은 뒤 <b>수정 전·후를 한 번에 비교</b>하기<small>${escapeHtml(verifyCostText(await loadCharData(char), char))}</small></label>`;
        if (!saidYes(await c.callGenericPopup(wrap, c.POPUP_TYPE.CONFIRM, '', { okButton: '모두 적용', cancelButton: '취소', allowVerticalScrolling: true }))) return;
        verify = wrap.querySelector('.bt-apply-vcheck').checked;
        if (getCurrentCharacter()?.avatar !== char.avatar) { toastr.warning('그사이 캐릭터가 바뀌어서 적용하지 않았어요'); return; }
    }
    const group = Date.now();
    const base = await changeBase(char);
    let n = 0;
    for (const x of todo) if (await applyWholePart(x, { ask: false, group })) n++;
    for (const x of lore) if (await applyWholeNewLore(x, group)) n++;
    renderWholeFixes();
    renderWholeStale();
    if (n) {
        toastr.success(`${n}개를 적용했어요 (원본 백업됨)`);
        runDoctorLocal(true);
        await tieGroup(char, group, base, { verify });
    }
}

// --- UI ---

function wholeCardHtml() {
    return `
      <section class="bt-card" id="bt_whole_card">
        ${cardHead('Whole card', '카드 전체 검사·고치기', '카드의 모든 칸과 로어북을 한 번에 보고, 고칠 곳을 알려 줘요.')}
        <div class="bt-actions">
          <button type="button" id="bt_whole_run" class="bt-btn bt-btn-primary bt-btn-wide">${ico('layer-group')}<span>카드 전체 검사</span></button>
        </div>
        <p class="bt-note">AI를 한 번 써요. 전부 보내서 다른 진단보다 오래 걸리고 비용이 더 들어요.</p>
      </section>
      <div id="bt_whole_result" class="bt-result"></div>
      <div id="bt_whole_fixes" class="bt-result"></div>`;
}

/** Says so when the card on screen is not the one that was checked any more. */
async function renderWholeStale() {
    const el = $id('whole_stale');
    const char = getCurrentCharacter();
    const r = wholeState.check;
    if (!el || !char || !r) return;
    const parts = await gatherWholeParts(char).catch(() => null);
    if (!parts || wholeState.check !== r || getCurrentCharacter()?.avatar !== char.avatar) return;
    const changed = r.hash ? r.hash !== wholeHash(parts) : r.parts.length > 0;
    el.innerHTML = !changed ? '' : `<div class="bt-callout bt-crit-stale">${ico('triangle-exclamation')}<div class="bt-prose"><p>${r.hash ? '검사한 뒤에 카드나 로어북이 바뀌었어요. 아래 점수와 고칠 목록은 바뀌기 전 내용이에요.' : '예전 버전에서 한 검사라, 그 뒤에 카드가 바뀌었는지 알 수 없어요.'} 다시 검사하면 지금 카드로 봐요.</p></div></div>`;
}

const wholeVerdictTag = (v) => `<span class="bt-tag bt-whole-v bt-whole-v-${v}">${WHOLE_VERDICT_LABEL[v] || v}</span>`;

function renderWholeCheck() {
    const el = $id('whole_result');
    if (!el) return;
    const r = wholeState.check;
    if (!r) { el.innerHTML = ''; return; }
    const partsById = Object.fromEntries(wholeState.parts.map(p => [p.id, p]));
    const labelOf = (id) => partsById[id]?.label || (id === 'new_lore' ? '새 로어북 항목' : id);
    const rows = r.parts.map(p => {
        const bad = p.checks.filter(c => c.v === 'fail' || c.v === 'partial');
        const canFix = p.editable && partsById[p.id];
        return `
        <details class="bt-whole-part"${bad.length ? ' open' : ''}>
          <summary>
            ${canFix ? `<label class="bt-fixcheck bt-whole-pickwrap"><input type="checkbox" class="bt-whole-pick" value="${escapeHtml(p.id)}" ${bad.length ? 'checked' : ''}><span class="bt-checkmark" aria-hidden="true"></span></label>` : `<span class="bt-tag" title="읽기 전용이라 고치지 않아요">${ico('lock')}</span>`}
            <span class="bt-whole-name">${escapeHtml(p.label)}</span>
            <span class="bt-whole-score">${scoreText(p.score)}</span>
          </summary>
          <ul class="bt-whole-checks">${p.checks.map(c => `
            <li>${wholeVerdictTag(c.v)}<span class="bt-whole-clabel">${escapeHtml(c.label)}</span>
              ${c.why ? `<span class="bt-whole-why">${escapeHtml(c.why)}</span>` : ''}
              ${c.quote ? `<q class="bt-whole-quote">${escapeHtml(c.quote)}</q>` : c.missing ? '<span class="bt-muted">(빠진 내용)</span>' : ''}
              ${c.dropped ? '<span class="bt-muted">(근거 인용이 카드에 없어서 감점하지 않았어요)</span>' : ''}
            </li>`).join('')}</ul>
        </details>`;
    }).join('');
    // empty fields have no row; the ones the plan wants filled can still be picked
    const empties = [...new Set(r.plan.map(x => x.id))]
        .filter(id => !r.parts.some(p => p.id === id) && partsById[id]?.kind === 'field' && partsById[id].editable && !partsById[id].text.trim());
    const emptyPick = empties.length ? `<div class="bt-whole-empty">${empties.map(id => `<label class="bt-fixcheck"><input type="checkbox" class="bt-whole-pick" value="${escapeHtml(id)}" checked><span class="bt-checkmark" aria-hidden="true"></span><span>빈 칸 채우기: ${escapeHtml(partsById[id].label)}</span></label>`).join('')}</div>` : '';
    const cross = r.cross.map(x => `<li><span class="bt-tag">${WHOLE_CROSS_LABEL[x.type]}</span> ${escapeHtml(x.detail)}${x.parts.length ? ` <small class="bt-muted">${x.parts.map(id => escapeHtml(labelOf(id))).join(' · ')}</small>` : ''}</li>`).join('');
    const plan = r.plan.map((x, i) => `
        <article class="bt-issue bt-sev-line-${x.priority === 'high' ? 'high' : x.priority === 'low' ? 'low' : 'medium'}">
          <div class="bt-issue-head">${sevTag(x.priority)}<span class="bt-issue-cat">${escapeHtml(labelOf(x.id))}</span></div>
          <div class="bt-fixwhat">${escapeHtml(x.what)}</div>
          ${x.why ? `<div class="bt-prose bt-muted">${prose(x.why)}</div>` : ''}
          ${x.paste ? `<div class="bt-paste-wrap"><pre class="bt-paste">${escapeHtml(x.paste)}</pre><span class="bt-paste-actions"><button type="button" class="bt-btn bt-btn-sm bt-whole-plancopy" data-i="${i}">${ico('copy')}<span>복사</span></button></span></div>` : ''}
        </article>`).join('');
    // 원작 비교 covers the Description and the lorebook, nothing else
    const canonBad = r.hasRef && r.parts.some(p => (p.id === 'f:description' || p.kind === 'lore') && p.checks.some(c => c.id === 'canon' && (c.v === 'fail' || c.v === 'partial')));
    const fun = r.fun.map(f => `<li>${wholeVerdictTag(f.v)}<span>${escapeHtml(f.rule)}</span>${f.quote ? `<q class="bt-whole-quote">${escapeHtml(f.quote)}</q>` : ''}${f.why ? `<span class="bt-whole-why">${escapeHtml(f.why)}</span>` : ''}</li>`).join('');
    el.innerHTML = `
      <section class="bt-card">
        ${cardHead('Result', '카드 전체 검사 결과', `${whenText(r.time)}${r.skipped ? ` · 로어북 항목 ${r.skipped}개는 너무 많아서 이름만 보냈어요` : ''}`)}
        <div id="bt_whole_stale"></div>
        <div class="bt-whole-hero">
          <div><span class="bt-whole-big">${scoreText(r.overall)}</span><small>카드 점수 · 매번 들어가는 칸은 2배로 셈</small></div>
          <div><span class="bt-whole-big">${scoreText(r.funScore)}</span><small>재미 · ${r.funOwn ? '내 기준 스타일 규칙' : '공통 재미 원칙'}</small></div>
        </div>
        ${r.summary ? `<div class="bt-prose">${prose(r.summary)}</div>` : ''}
        <h4 class="bt-whole-h">칸별 판정 <small class="bt-muted">체크한 칸을 아래에서 함께 고쳐요</small></h4>
        <div class="bt-whole-parts">${rows}</div>
        ${emptyPick}
        ${cross ? `<h4 class="bt-whole-h">칸끼리 문제</h4><ul class="bt-list bt-whole-cross">${cross}</ul>` : ''}
        ${canonBad ? `<p class="bt-note bt-whole-tocmp">원작과 안 맞는 곳이 있어요. <button type="button" class="bt-linkbtn" id="bt_whole_tocmp">원작 비교</button>에서 한 문장씩 맞춰 보고 고칠 수 있어요.</p>` : ''}
        <details class="bt-whole-fun"><summary>재미 규칙별 판정</summary><ul class="bt-whole-checks">${fun}</ul></details>
        ${plan ? `<h4 class="bt-whole-h">고칠 목록 <small class="bt-muted">급한 순서</small></h4><div class="bt-stack">${plan}</div>` : ''}
        <div class="bt-actions">
          <button type="button" id="bt_whole_fix" class="bt-btn bt-btn-primary bt-btn-wide">${ico('wand-magic-sparkles')}<span>체크한 칸 함께 고치기</span></button>
        </div>
        <p class="bt-note">AI 1~${WHOLE_MAX_BUNDLES}번. 비어 있는 메인 프롬프트·Post-History는 새로 만들지 않아요. 로어북 항목 삭제는 제안만 해요.</p>
      </section>`;
    // ticking the box must not open or close the details row around it
    el.querySelectorAll('.bt-whole-pickwrap').forEach(l => l.addEventListener('click', (e) => e.stopPropagation()));
    el.querySelectorAll('.bt-whole-plancopy').forEach(b => b.addEventListener('click', () => copyText(r.plan[Number(b.dataset.i)]?.paste || '')));
    $id('whole_tocmp')?.addEventListener('click', () => { openDoctorPart('bt_cmp_card'); scrollPanelTo($id('cmp_card')); });
    $id('whole_fix')?.addEventListener('click', runWholeFix);
    $id('whole_fix')?.classList.toggle('disabled', running);
    renderWholeStale();
}

function renderWholeFixes() {
    const el = $id('whole_fixes');
    if (!el) return;
    const fx = wholeState.fixes;
    if (!fx) { el.innerHTML = ''; return; }
    const partHtml = fx.parts.map((x, i) => `
      <article class="bt-issue bt-whole-fix">
        <div class="bt-issue-head"><span class="bt-issue-cat">${escapeHtml(x.part.label)}</span><span class="bt-muted">${x.before.toLocaleString()} → ${x.after.toLocaleString()} 토큰</span></div>
        ${x.changes.length ? renderList(x.changes) : ''}
        ${x.keys.length ? `<div class="bt-lore-keys">${x.keys.map(k => `<span class="bt-tag">${escapeHtml(k)}</span>`).join('')}</div>` : ''}
        ${x.checks.length ? `<p class="bt-apply-warn">${ico('triangle-exclamation')} ${escapeHtml(x.checks.join(' / '))}</p>` : ''}
        <details><summary>고친 전체 내용 보기</summary><pre class="bt-paste">${escapeHtml(x.text)}</pre><details><summary>원래 내용</summary><pre class="bt-paste bt-muted">${escapeHtml(x.part.text)}</pre></details></details>
        <div class="bt-actions">
          <button type="button" class="bt-btn bt-btn-sm bt-whole-copy" data-i="${i}">${ico('copy')}<span>복사</span></button>
          ${x.part.editable ? `<button type="button" class="bt-btn bt-btn-sm bt-btn-primary bt-whole-apply ${x.applied ? 'disabled' : ''}" data-i="${i}">${ico('file-import')}<span>${x.applied ? '적용됨' : '적용'}</span></button>` : ''}
        </div>
      </article>`).join('');
    const loreHtml = fx.newLore.map((x, i) => `
      <article class="bt-issue bt-whole-fix">
        <div class="bt-issue-head"><span class="bt-issue-cat">새 로어북: ${escapeHtml(x.name)}</span></div>
        <div class="bt-lore-keys">${x.keys.map(k => `<span class="bt-tag">${escapeHtml(k)}</span>`).join('')}</div>
        ${x.why ? `<div class="bt-prose bt-muted">${prose(x.why)}</div>` : ''}
        <pre class="bt-paste">${escapeHtml(x.content)}</pre>
        <div class="bt-actions"><button type="button" class="bt-btn bt-btn-sm bt-btn-primary bt-whole-addlore ${x.applied ? 'disabled' : ''}" data-i="${i}">${ico('plus')}<span>${x.applied ? '추가됨' : '로어북에 추가'}</span></button></div>
      </article>`).join('');
    const removeHtml = fx.remove.length ? `<h4 class="bt-whole-h">지우는 걸 추천하는 로어북 항목 <small class="bt-muted">직접 지워 주세요</small></h4>${renderList(fx.remove.map(x => `${x.label}${x.why ? ` — ${x.why}` : ''}`))}` : '';
    el.innerHTML = `
      <section class="bt-card">
        ${cardHead('Fixes', '함께 고친 결과', '확인하고 적용하세요. ‘모두 적용’은 한 번에 넣고 한 번에 비교해요. 원래 내용은 백업돼요.')}
        ${fx.errors.length ? `<p class="bt-apply-warn">${ico('triangle-exclamation')} ${escapeHtml(fx.errors.join(' / '))}</p>` : ''}
        <div class="bt-stack">${partHtml}${loreHtml}</div>
        ${removeHtml}
        ${fx.parts.length || fx.newLore.length ? `<div class="bt-actions"><button type="button" id="bt_whole_applyall" class="bt-btn bt-btn-primary bt-btn-wide">${ico('check-double')}<span>남은 것 모두 적용</span></button></div>` : '<p class="bt-note">고친 결과가 없어요. 다시 해 보세요.</p>'}
      </section>`;
    el.querySelectorAll('.bt-whole-copy').forEach(b => b.addEventListener('click', () => copyText(fx.parts[Number(b.dataset.i)]?.text || '')));
    el.querySelectorAll('.bt-whole-apply').forEach(b => b.addEventListener('click', async () => {
        const x = fx.parts[Number(b.dataset.i)];
        if (!x || x.applied || running) return;
        if (await applyWholePart(x)) { renderWholeFixes(); renderWholeStale(); runDoctorLocal(true); }
    }));
    el.querySelectorAll('.bt-whole-addlore').forEach(b => b.addEventListener('click', async () => {
        const x = fx.newLore[Number(b.dataset.i)];
        if (!x || x.applied || running) return;
        if (await applyWholeNewLore(x)) { renderWholeFixes(); renderWholeStale(); }
    }));
    $id('whole_applyall')?.addEventListener('click', applyWholeAll);
}

/** Shows the last saved check of this character (the fixes are not kept: the card may have changed since). */
async function renderWholeForChar(cd) {
    const mine = wholeState = { parts: [], check: null, fixes: null };
    const char = getCurrentCharacter();
    if (char && cd?.wholeCheck) {
        try { mine.parts = await gatherWholeParts(char); } catch { /* labels fall back to ids */ }
        if (wholeState !== mine) return; // another character was opened, or a new check ran meanwhile
        wholeState.check = cd.wholeCheck;
    }
    renderWholeCheck();
    renderWholeFixes();
}

function bindWholeCard() {
    $id('whole_run')?.addEventListener('click', runWholeCheck);
}
