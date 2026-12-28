// ---------------------------------------------------------------------------
// 원작 자료와 비교해서 고치기 (v4.35.0)
//  - the whole source material is read next to the Description, in up to 4 parts at the same time
//  - every finding names the sentence of the Description and the sentence of the material; the extension looks both up itself,
//    so a finding whose proof is not in the material is shown unticked instead of being believed
//  - the lorebook entries are compared the same way, every finding inside its own entry
//  - only the ticked sentences change (same edits, backup and undo as "카드에 넣기")
// ---------------------------------------------------------------------------

const CMP_KINDS = {
    틀림: 'the Description says something the material contradicts (fact, name, age, relationship, way of speaking, who did what, order of events)',
    과장: 'a trait or habit is much stronger, milder, or shown more often or to more people than the material shows',
    팬덤: 'a fan meme, joke or fan reading is written as if it were canon, while the material marks it as fan talk or shows otherwise',
    빠짐: 'something the material shows clearly that changes how the character is played, and the Description does not say at all',
};
const CMP_NONE = '자료에 없음';
const CMP_MISSING_MAX = 8;
const CMP_NONE_MAX = 12;

/** What is compared: the Description, or the lorebook entries. */
const CMP_AT = {
    desc: { save: 'canonCompare', run: 'cmp_run', apply: 'cmp_apply', result: 'cmp_result', label: 'Description' },
    lore: { save: 'canonCompareLore', run: 'cmp_lore_run', apply: 'cmp_lore_apply', result: 'cmp_lore_result', label: '로어북' },
};
const CMP_LORE_CHARS = 24000; // entries in one request
const CMP_LORE_CALLS = 8;     // AI calls per press; a bigger lorebook goes on with "이어서"

/** Per place: { avatar, items, time, parts, read, lost } of the character on screen; lore also { seen, rest }. */
const cmpView = { desc: null, lore: null };

function compareSystem(cd, name, count, lore = false) {
    const it = lore ? 'the entry' : 'the Description';
    const kinds = Object.entries(CMP_KINDS).map(([k, v]) => `- ${k}: ${v.replace(/the Description/g, it)}`).join('\n');
    return withCustom([
        `You compare ${lore ? 'the lorebook entries' : 'the Description'} of a roleplay bot of ${name} with the source material of the original work, and write exact edits that make ${lore ? 'them' : 'it'} true to the material. You are a careful copy editor, not a rewriter: a sentence that agrees with the material is not touched.`,
        `Go through ${lore ? 'every entry' : it} sentence by sentence and look each one up in the material. Then go through the material and look for what ${it} lacks. Kinds (use the Korean word):\n${kinds}`,
        lore ? 'ENTRIES: each one starts with "#number name". It is about its own subject (a person, place, group, event, term), and only that subject belongs in it. An entry about an invented person, place or AU rule is the creator\'s own setting: leave it alone. Two entries with the same mistake need one <item> each. Do not write new entries.' : '',
        count > 1 ? 'You see only ONE part of the material. Report 틀림, 과장 or 팬덤 only when this part itself shows it. What this part does not mention is not wrong.' : '',
        `MATERIAL IS NOT ALL CANON: a wiki mixes story facts with jokes, memes and fan nicknames. Fan talk is never a reason to change ${it} or to add something.`,
        'NOT A FINDING: a different wording of the same thing; an example line, gesture or everyday situation that fits the character; a translation or spelling choice; anything the creator decided (note, direction, cautions, own settings below); something that happens after the story timepoint, when one is given.',
        lore ? `빠짐: at most ${CMP_MISSING_MAX} in all, and only a fact about the subject of that very entry that changes a scene when the entry comes up. No trivia, no plot summary.` : `빠짐: at most ${CMP_MISSING_MAX}, the most important first: how they speak and address people, what sets them off, a side that surprises people, a relationship that steers behavior. No trivia, no plot summary.`,
        `${lore ? '<id>: the number of the entry.\n' : ''}<now>: the ONE sentence or line of ${it}, copied character by character, macros included, long enough to occur only once. For 빠짐: the line of ${it} the new sentence should come right after.`,
        '<canon>: the ONE sentence of the material that proves it, copied character by character in its own language. Not a summary, not joined from two places. No such sentence means no finding.',
        '<after>: for 틀림, 과장, 팬덤 the corrected <now>, changing only what is wrong and keeping its format and length; empty when the sentence should simply go. For 빠짐 one or two new sentences in the style of the lines around it: what sets it off, what {{char}} does or says, how strong it is. Never a retold scene, never a label such as "shy". Keep faults at the strength the material shows; do not make the character nicer.',
        '<why>: one short plain Korean sentence: what differs.',
        `<none>: statements of ${it} about concrete facts, events, people, habits or tastes that this material does not mention anywhere, copied character by character, one per line${lore ? ' as "#number | statement"' : ''}, at most ${CMP_NONE_MAX}. Not general behavior, not example lines, not the creator's own settings. Empty if there are none.`,
        pasteLangRule(cd), caehGuide(cd), botTypeGuide(cd), NO_SHIP_RULE, userAsked(cd) ? USER_EDIT_RULE : USER_OFF_RULE,
        'Nothing to report: leave the blocks empty. Output format (no markdown fences, no JSON):',
        '<found>', '<item>', lore ? '<id></id>' : '', '<kind></kind>', '<now></now>', '<canon></canon>', '<why></why>', '<after></after>', '</item>', '</found>', '<none>', lore ? '#number | statement' : '- one statement per line', '</none>',
    ].filter(Boolean).join('\n'), 'global');
}

/** One answer → { items, none, lost }. Every quote is looked up: the Description's in the Description, the proof in the material. */
function readCompare(raw, { desc, source, names = {}, asked = false }) {
    const pool = quoteKey(source);
    const items = []; let lost = 0;
    const block = pickTag(raw, 'found') || String(raw || '');
    for (const [, t] of block.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
        const kind = Object.keys(CMP_KINDS).find(k => pickTag(t, 'kind').includes(k));
        if (!kind) continue;
        const canon = pickTag(t, 'canon').replace(/^["“「『]+|["”」』]+$/g, '').trim();
        const hit = cardSpot(desc, pickTag(t, 'now'), names);
        const before = hit ? desc.slice(hit.at, hit.at + hit.len) : '';
        const missing = kind === '빠짐';
        const after = editUserOut(pickTag(t, 'after'), missing ? '' : before, asked).trim();
        if ((!missing && !hit) || (missing && !after) || (!missing && sameText(after, before))) { lost++; continue; }
        const key = quoteKey(canon);
        const proven = key.length >= 6 && pool.includes(key);
        items.push({ kind, before, at: hit ? hit.at : -1, how: missing ? (hit ? 'insert' : 'append') : 'replace', canon: truncate(canon, 400), proven, why: truncate(pickTag(t, 'why'), 300), after, on: proven });
    }
    const none = tagLines(raw, 'none').map(x => cardSpot(desc, x.replace(/^["“]+|["”]+$/g, ''), names)).filter(h => h && h.len >= 8).map(h => desc.slice(h.at, h.at + h.len));
    return { items, none, lost };
}

/** One answer about several entries → Map(entry id → the same as readCompare). A wrong number is put right when only one entry has the sentence. */
function readLoreCompare(raw, { batch, source, names = {}, asked = false }) {
    const own = new Map(batch.map(x => [x.id, { found: [], none: [] }]));
    const place = (id, quote, guess) => {
        const x = batch.find(b => b.id === id);
        if (x && (!guess || cardSpot(x.before, quote, names))) return x;
        const has = guess ? batch.filter(b => cardSpot(b.before, quote, names)) : [];
        return has.length === 1 ? has[0] : x;
    };
    let lost = 0;
    const block = pickTag(raw, 'found') || String(raw || '');
    for (const [whole, t] of block.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
        const x = place(Number((pickTag(t, 'id').match(/\d+/) || [])[0]), pickTag(t, 'now'), !!pickTag(t, 'now'));
        if (x) own.get(x.id).found.push(whole); else lost++;
    }
    for (const l of tagLines(raw, 'none')) {
        const m = /^#?\s*(\d+)\s*[|:：]\s*(.+)$/.exec(l);
        const x = m && place(Number(m[1]), m[2], true);
        if (x) own.get(x.id).none.push(m[2]);
    }
    const out = new Map();
    for (const x of batch) {
        const o = own.get(x.id);
        const r = readCompare(`<found>${o.found.join('\n')}</found>\n<none>\n${o.none.join('\n')}\n</none>`, { desc: x.before, source, names, asked });
        lost += r.lost;
        out.set(x.id, r);
    }
    return { entries: out, lost };
}

/** Entries in groups that fit one request. */
function loreCmpBatches(items) {
    const out = [];
    let size = 0;
    for (const x of items) {
        if (!out.length || size + x.before.length > CMP_LORE_CHARS) { out.push([]); size = 0; }
        out.at(-1).push(x);
        size += x.before.length + 40;
    }
    return out;
}

/** Is this edit in the text now? Also false again after an undo. */
function cmpIsIn(x, text, after = x.after.trim()) {
    if (!after) return !text.includes(x.before);
    return text.includes(after) && !(x.how === 'replace' && x.before.includes(after) && text.includes(x.before));
}

/** All parts together. One place in the Description gets one edit; "not in the material" counts only when every part says so. */
function mergeCompare(list, desc) {
    const taken = [];
    const clash = (a, b) => taken.some(([x, y]) => a < y && x < b);
    const found = list.flatMap(r => r.items);
    const rank = (x) => (x.proven ? 0 : 1);
    const fixes = found.filter(x => x.how === 'replace').sort((a, b) => rank(a) - rank(b)).filter(x => {
        if (clash(x.at, x.at + x.before.length)) return false;
        taken.push([x.at, x.at + x.before.length]);
        return true;
    });
    const seen = new Set();
    // a new sentence is anchored on a line; when that line itself changes, it goes to the end instead of missing its place
    const adds = found.filter(x => x.how !== 'replace').sort((a, b) => rank(a) - rank(b)).filter(x => {
        const k = quoteKey(x.canon) || quoteKey(x.after);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
    }).slice(0, CMP_MISSING_MAX).map(x => (x.how === 'insert' && clash(x.at, x.at + x.before.length) ? { ...x, how: 'append', before: '' } : x));
    const none = (list[0]?.none || []).filter(q => list.every(r => r.none.some(y => y.includes(q) || q.includes(y)))).filter((q, i, a) => a.indexOf(q) === i)
        .map(q => ({ kind: CMP_NONE, before: q, at: desc.indexOf(q), how: 'replace', canon: '', proven: false, why: '원작 자료 어디에도 안 나와요. 내가 정한 설정이면 그대로 두세요.', after: '', on: false }))
        .filter(x => x.at >= 0 && !clash(x.at, x.at + x.before.length));
    return [...fixes.sort((a, b) => a.at - b.at), ...adds, ...none].map((x, i) => ({ ...x, id: `cmp${i + 1}` }));
}

/** The material and the creator's own decisions, the same for both places. */
function cmpPrompt(cd, char, part, i, count, target) {
    const mine = arr(cd.buildFacts?.rows).filter(r => r.src === 'mine' && r.on).map(r => `- ${r.text}`).join('\n');
    return [
        `[Character: ${char.name}]`,
        cd.workTitle ? `[Work and version, named by the creator]\n${cd.workTitle}` : '',
        timePointBlock(cd),
        String(cd.authorNote || '').trim() ? `[Creator's note — deliberate settings, they win over the material]\n${truncate(cd.authorNote, 3000)}` : '',
        mine ? `[The creator's own settings — they win over the material]\n${truncate(mine, 3000)}` : '',
        `[Source material${count > 1 ? ` — part ${i + 1} of ${count}` : ''}]\n${part}`,
        target,
        'Now compare and write the output.',
    ].filter(Boolean).join('\n\n');
}

async function askCompare(system, prompt) {
    const raw = await requestTagged({ system, prompt, maxTokens: 9000, lastTag: 'none', label: '🔎 원작 자료와 비교하는 중…' });
    if (stopRequested) throw new Error('중단됨');
    if (!/<(?:found|item|none)>/i.test(raw)) throw new Error('비교 결과가 비어 있어요');
    return raw;
}

async function compareDesc(char, cd, parts) {
    const desc = rawCardValue(char, 'description');
    const asked = userAsked(cd);
    const system = compareSystem(cd, char.name, parts.length);
    const answers = await together('🔎 Description을 원작 자료와 비교하는 중…', parts.map((part, i) => async () => readCompare(
        await askCompare(system, cmpPrompt(cd, char, part, i, parts.length, `[Description of the bot]\n${desc}`)),
        { desc, source: part, names: quoteNames(), asked })));
    const got = answers.filter(x => x.v).map(x => x.v);
    if (!got.length) throw answers.find(x => x.e)?.e || new Error('비교 결과가 비어 있어요');
    if (got.length < parts.length) for (const r of got) r.none = []; // an unread part may hold it
    return { items: mergeCompare(got, desc).map(x => ({ ...x, after: charNameToMacro(x.after, char) })), parts: parts.length, read: got.length, lost: got.reduce((n, r) => n + r.lost, 0) };
}

/** → the result, or null when there is nothing to compare or the creator said no. old = the result this one goes on from. */
async function compareLore(char, cd, parts, old) {
    const found = await loreFitEntries(char);
    if (!found.items.length) {
        toastr.warning(found.embedded ? '로어북이 카드 안에만 들어 있어서 고칠 수 없어요. 실리태번 캐릭터 편집 화면의 🌐 버튼으로 가져와 연결한 뒤 다시 눌러 주세요.' : '이 캐릭터에 연결된 로어북 항목이 없어요.');
        return null;
    }
    const seen = new Set(arr(old?.seen));
    const todo = found.items.filter(x => !seen.has(fitId(x)));
    if (!todo.length) { toastr.info('남은 항목이 없어요. 모두 비교했어요.'); return { ...old, rest: 0 }; }
    const batches = loreCmpBatches(todo);
    const now = batches.slice(0, Math.max(1, Math.floor(CMP_LORE_CALLS / parts.length)));
    const c = ctx();
    if (!old && c.callGenericPopup) {
        const ok = saidYes(await c.callGenericPopup(`<h3>로어북을 원작과 비교할까요?</h3><p>항목 ${todo.length}개를 원작 자료와 비교해요. AI를 <b>${now.length * parts.length}번</b> 불러요${batches.length > now.length ? `(먼저 ${now.flat().length}개, 나머지는 이어서 할 수 있어요)` : ''}.</p><p>결과를 보여 주기만 하고, 로어북은 <b>넣기</b>를 눌러야 바뀌어요.</p>`, c.POPUP_TYPE.CONFIRM, '', { okButton: '비교하기', cancelButton: '그만두기' }));
        if (!ok) return null;
    }
    const asked = userAsked(cd);
    const system = compareSystem(cd, char.name, parts.length, true);
    const jobs = now.flatMap(batch => parts.map((part, i) => ({ batch, part, i })));
    const answers = await together('🔎 로어북을 원작 자료와 비교하는 중…', jobs.map(({ batch, part, i }) => async () => readLoreCompare(
        await askCompare(system, cmpPrompt(cd, char, part, i, parts.length, `[Lorebook entries]\n${batch.map(x => `#${x.id} ${x.name}\n${x.before}`).join('\n\n')}`)),
        { batch, source: part, names: quoteNames(), asked })));
    if (!answers.some(x => x.v)) throw answers.find(x => x.e)?.e || new Error('비교 결과가 비어 있어요');
    const items = [...arr(old?.items)];
    let lost = old?.lost || 0; let read = old?.read || 0; let calls = old?.parts || 0;
    let n = Math.max(0, ...items.map(x => Number(String(x.id).slice(4)) || 0));
    for (const batch of now) {
        const got = answers.filter((x, k) => jobs[k].batch === batch && x.v).map(x => x.v);
        if (!got.length) continue; // these entries stay for "이어서"
        calls += parts.length; read += got.length;
        lost += got.reduce((s, r) => s + r.lost, 0);
        for (const x of batch) {
            seen.add(fitId(x));
            const list = got.map(r => r.entries.get(x.id));
            if (got.length < parts.length) for (const r of list) r.none = [];
            for (const it of mergeCompare(list, x.before)) items.push({ ...it, id: `lore${++n}`, after: charNameToMacro(it.after, char), world: x.book, uid: x.uid, name: x.name });
        }
    }
    return { items, parts: calls, read, lost, seen: [...seen], rest: found.items.filter(x => !seen.has(fitId(x))).length };
}

async function runCompare(at = 'desc', { more = false } = {}) {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const A = CMP_AT[at];
    const old = more && cmpView[at]?.avatar === char.avatar ? cmpView[at] : null;
    running = true; // before the first wait: no second press meanwhile
    stopRequested = false;
    updateRunState();
    try {
        const cd = await loadCharData(char);
        const ref = String(cd.refText || '').trim();
        if (at === 'desc' && !rawCardValue(char, 'description').trim()) { toastr.warning('Description이 비어 있어요'); return; }
        if (ref.length < 100) {
            toastr.warning(arr(cd.urls).length ? '링크만 있고 본문이 없어요. 준비 탭의 원작 자료에서 본문을 먼저 가져와 주세요.' : '준비 탭의 원작 자료에 위키 링크나 글을 먼저 넣어 주세요.');
            return;
        }
        const parts = splitSource(ref);
        const got = at === 'lore' ? await compareLore(char, cd, parts, old) : await compareDesc(char, cd, parts);
        if (!got) return;
        const result = { ...got, time: Date.now() };
        delete result.avatar;
        const saved = await loadCharData(char);
        saved[A.save] = result;
        await saveCharData(char, saved);
        if (getCurrentCharacter()?.avatar !== char.avatar) { setStatus('✅ 원작 비교를 끝내고 저장했어요. 그 캐릭터를 열면 보여요'); return; }
        cmpView[at] = { avatar: char.avatar, ...result };
        await renderCompare();
        setStatus(result.items.length ? `✅ ${A.label} 원작 비교 끝 — 볼 곳 ${result.items.length}군데` : `✅ ${A.label} 원작 비교 끝 — 다른 곳을 못 찾았어요`);
        setMinimized(false);
        scrollPanelTo($id(A.result));
    } catch (e) {
        console.error(LOG, e);
        setStatus(e.message === '중단됨' ? '⏹ 원작 비교를 멈췄어요' : `❌ 원작 비교 실패: ${e.message}`);
        if (e.message !== '중단됨') btError(`원작 비교 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
        renderCompare();
    }
}

async function saveCompare(at) {
    const char = getCurrentCharacter();
    const v = cmpView[at];
    if (!v || v.avatar !== char?.avatar) return;
    const data = { ...v };
    delete data.avatar;
    const cd = await loadCharData(char);
    cd[CMP_AT[at].save] = data;
    await saveCharData(char, cd);
}

/** The text each of these edits belongs to, as it is now: item → text (null = the entry is gone). */
async function cmpTexts(char, at, items) {
    if (at === 'desc') { const d = rawCardValue(char, 'description'); return () => d; }
    const books = new Map();
    for (const w of new Set(items.map(x => x.world))) books.set(w, await loadWorld(w).catch(() => null));
    return (x) => { const e = books.get(x.world)?.entries?.[x.uid]; return e ? String(e.content || '') : null; };
}

const cmpAfter = (x, char) => userNameToMacro(x.after.trim(), char).text;

/** Puts the ticked edits into the Description or the lorebook as one change. */
async function applyCompare(at) {
    const char = getCurrentCharacter();
    const v = cmpView[at];
    if (!char || !v || v.avatar !== char.avatar) return;
    if (running || verifying || planBusy) { toastr.warning('지금 하는 작업이 끝난 뒤에 눌러 주세요'); return; }
    if (ctx().menuType === 'create') { toastr.warning('새 캐릭터 만들기 화면에서는 적용할 수 없어요'); return; }
    if (at === 'desc' && !editorBelongsTo(char)) { toastr.warning(editorProblem()); return; }
    const picked = v.items.filter(x => x.on && !x.done && (x.how === 'replace' || x.after.trim()));
    if (!picked.length) { toastr.warning('넣을 것을 하나 이상 체크해 주세요'); return; }
    planBusy = true;
    try {
        if (!await settleOpenChange(char)) return;
        if (getCurrentCharacter()?.avatar !== char.avatar) { toastr.warning('그사이 캐릭터가 바뀌어서 넣지 않았어요'); return; }
        try {
            // new sentences first: their anchor line may be next to one that changes
            const order = [...picked].sort((a, b) => (a.how === 'replace') - (b.how === 'replace'));
            const edits = order.map(x => ({ ids: [x.id], ...(at === 'lore' ? { kind: 'lore-edit', world: x.world, uid: x.uid, name: x.name } : { kind: 'field', field: 'description' }), how: x.how, before: x.before, after: cmpAfter(x, char) }));
            await commitEdits(char, edits, picked.map(x => ({ id: x.id, text: `원작 비교 · ${x.kind}: ${truncate(x.why || x.before, 80)}` })), false, { crit: false, tag: '원작 비교' });
        } finally { // also when it stopped halfway: what is in stays marked
            const textOf = await cmpTexts(char, at, picked);
            for (const x of picked) { const t = textOf(x); x.done = t !== null && cmpIsIn(x, t, cmpAfter(x, char)); }
        }
        runDoctorLocal(true);
    } catch (e) {
        console.error(LOG, e);
        btError(`적용 실패: ${e.message}`);
    } finally {
        planBusy = false;
        await saveCompare(at);
        renderCompare();
    }
}

// --- UI ---

function compareCardHtml() {
    return `
      <section class="bt-card" id="bt_cmp_card">
        ${cardHead('Canon', '원작과 비교해서 고치기', 'Description이나 로어북을 원작 자료와 한 문장씩 맞춰 봐요. 틀린 곳, 과장된 곳, 팬덤 밈, 빠진 것을 찾아서 고칠 문장까지 보여 줘요.')}
        <div class="bt-actions">
          <button type="button" id="bt_cmp_run" class="bt-btn bt-btn-primary">${ico('book-open')}<span>Description 비교</span></button>
          <button type="button" id="bt_cmp_lore_run" class="bt-btn bt-btn-primary">${ico('book')}<span>로어북 비교</span></button>
        </div>
        <p class="bt-note" id="bt_cmp_note"></p>
      </section>
      <div id="bt_cmp_result" class="bt-result"></div>
      <div id="bt_cmp_lore_result" class="bt-result"></div>`;
}

function compareItemHtml(x, i) {
    const lab = x.how === 'replace' ? '바꾼 뒤' : '넣을 문장';
    return `
      <article class="bt-cmp-item${x.done ? ' done' : ''}" data-i="${i}">
        <div class="bt-cmp-head">
          <label class="bt-fixcheck"><input type="checkbox" class="bt-cmp-on" ${x.on && !x.done ? 'checked' : ''} ${x.done ? 'disabled' : ''}><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span><b>${escapeHtml(x.kind)}</b></label>
          ${x.done ? '<small>넣었어요</small>' : x.how === 'append' ? '<small>맨 끝에 넣기</small>' : ''}
        </div>
        ${x.name ? `<p class="bt-cmp-entry">${ico('book')} ${escapeHtml(x.name)}</p>` : ''}
        ${x.why ? `<p>${escapeHtml(x.why)}</p>` : ''}
        ${x.canon ? `<div class="bt-cmp-row"><span>원작 자료</span><p>${escapeHtml(x.canon)}</p></div>` : ''}
        ${x.canon && !x.proven ? `<p class="bt-apply-warn">${ico('triangle-exclamation')} 이 근거 문장이 원작 자료에 그대로 있지 않아요. 맞는지 보고 체크해 주세요.</p>` : ''}
        ${x.before ? `<div class="bt-cmp-row"><span>${x.how === 'replace' ? '지금' : '이 문장 뒤에'}</span><p>${escapeHtml(x.before)}</p></div>` : ''}
        <label class="bt-cmp-row"><span>${lab}</span><textarea class="bt-input bt-cmp-after" rows="${Math.min(7, Math.max(2, Math.ceil(x.after.length / 50)))}" ${x.how === 'replace' ? 'placeholder="비워 두면 위 문장을 빼요"' : ''} ${x.done ? 'disabled' : ''}>${escapeHtml(x.after)}</textarea></label>
      </article>`;
}

async function renderCompare() {
    const note = $id('cmp_note');
    if (!note) return;
    const char = getCurrentCharacter();
    const cd = char ? await loadCharData(char) : null;
    if (getCurrentCharacter()?.avatar !== char?.avatar) return;
    const len = String(cd?.refText || '').trim().length;
    note.innerHTML = len >= 100 ? `원작 자료 ${len.toLocaleString()}자를 끝까지 봐요 · Description은 AI ${splitSource(cd.refText).length}번, 로어북은 누르면 횟수를 먼저 알려 줘요. 로어북은 이 캐릭터에 연결된 것만 봐요.`
        : '원작 자료가 비어 있어요. <button type="button" class="bt-linkbtn" data-bt-go="focus:bt_urls">원작 자료 넣으러 가기</button>';
    for (const at of Object.keys(CMP_AT)) await renderCompareAt(at, char);
}

async function renderCompareAt(at, char) {
    const A = CMP_AT[at];
    const el = $id(A.result);
    const v = cmpView[at];
    if (!el) return;
    if (!v || v.avatar !== char?.avatar) { el.innerHTML = ''; return; }
    // undone from the log (or rewritten by hand): it can be put in again
    const done = v.items.filter(x => x.done);
    if (done.length) {
        const textOf = await cmpTexts(char, at, done);
        for (const x of done) { const t = textOf(x); if (t !== null && !cmpIsIn(x, t, cmpAfter(x, char))) x.done = false; }
        if (getCurrentCharacter()?.avatar !== char.avatar || cmpView[at] !== v) return;
    }
    const left = v.items.filter(x => !x.done).length;
    const count = () => v.items.filter(x => x.on && !x.done).length;
    el.innerHTML = `
      <section class="bt-card">
        ${cardHead('Result', `${A.label}: ${v.items.length ? `볼 곳 ${v.items.length}군데` : '다른 곳을 못 찾았어요'}`, at === 'lore' ? `항목 ${arr(v.seen).length}개 비교 · ${new Date(v.time).toLocaleString()}` : new Date(v.time).toLocaleString())}
        ${v.read < v.parts ? `<p class="bt-apply-warn">${ico('triangle-exclamation')} ${at === 'lore' ? `비교 ${v.parts}번 중 ${v.read}번만 끝나서` : `자료 ${v.parts}부분 중 ${v.read}부분만 비교해서`} 놓친 곳이 있을 수 있어요. 비교 버튼을 다시 누르면 처음부터 다시 봐요.</p>` : ''}
        ${v.items.length ? '<p class="bt-lead">근거를 자료에서 찾은 것만 미리 체크해 뒀어요. 문장은 바로 고쳐도 돼요. 체크 안 한 문장은 안 바뀌어요.</p>' : ''}
        <div class="bt-cmp-list">${v.items.map(compareItemHtml).join('')}</div>
        ${v.lost ? `<p class="bt-note">${A.label}에서 자리를 못 찾은 지적 ${v.lost}개는 뺐어요.</p>` : ''}
        ${left ? `<div class="bt-actions"><button type="button" id="bt_${A.apply}" class="bt-btn bt-btn-primary bt-btn-wide">${ico('file-import')}<span></span></button></div>
        <p class="bt-note">원래 글은 백업돼요. <b>적용 기록</b>에서 되돌리거나 고치기 전·후를 비교할 수 있어요.</p>` : ''}
        ${v.rest ? `<div class="bt-actions"><button type="button" class="bt-btn bt-btn-wide bt-cmp-more">${ico('forward')}<span>남은 항목 ${v.rest}개 이어서 비교</span></button></div>` : ''}
      </section>`;
    const btn = $id(A.apply);
    const label = () => { if (btn) { btn.querySelector('span').textContent = `체크한 ${count()}개 ${A.label}에 넣기`; btn.classList.toggle('disabled', running || !count()); } };
    label();
    el.querySelectorAll('.bt-cmp-item').forEach(row => {
        const x = v.items[Number(row.dataset.i)];
        row.querySelector('.bt-cmp-on').addEventListener('change', (e) => { x.on = e.target.checked; label(); saveCompare(at); });
        const ta = row.querySelector('.bt-cmp-after');
        ta.addEventListener('input', () => { x.after = ta.value; });
        ta.addEventListener('change', () => saveCompare(at));
    });
    btn?.addEventListener('click', () => applyCompare(at));
    el.querySelector('.bt-cmp-more')?.addEventListener('click', () => runCompare(at, { more: true }));
}

function renderCompareForChar(cd) {
    const char = getCurrentCharacter();
    for (const [at, A] of Object.entries(CMP_AT)) cmpView[at] = char && cd?.[A.save] ? { avatar: char.avatar, ...cd[A.save] } : null;
    renderCompare();
}

function bindCompare() {
    for (const [at, A] of Object.entries(CMP_AT)) $id(A.run)?.addEventListener('click', () => runCompare(at));
}
