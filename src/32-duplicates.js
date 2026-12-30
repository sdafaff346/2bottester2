// ---------------------------------------------------------------------------
// Duplicates (중복 정리): Description ↔ Personality ↔ lorebook
// ---------------------------------------------------------------------------

const DEDUP_SIDES = {
    personality: { label: 'Personality에서 지우기 (Description에 남김)', target: 'personality', other: 'description' },
    description: { label: 'Description에서 지우기 (Personality에 남김)', target: 'description', other: 'personality' },
    lore: { label: '로어북에서 지우기 (Description·Personality에 남김)', target: 'lore', other: 'card', lore: true },
    desc_lore: { label: 'Description에서 지우기 (로어북에 남김)', target: 'description', other: 'lore', lore: true },
    lore_lore: { label: '로어북 항목끼리 (뒤쪽 항목에서 지우기)', target: 'lore', other: 'lore', lore: true, noAi: true },
};

let dedupState = null; // { char, sideKey, side, rows, ai, targetText?, entries? }

function dedupCardHtml() {
    return `
      <section class="bt-card" id="bt_dedup_card">
        ${cardHead('Duplicates', '중복 정리 · Description · Personality · 로어북', '같은 내용이 여러 곳에 있으면 토큰을 두 번 쓰고, 모델이 그 부분만 과하게 강조해요. 겹치는 내용을 찾아서 한쪽에서만 지워요. 고친 칸·로어북 항목은 백업돼서 적용 기록에서 되돌릴 수 있어요.')}
        ${field('어디끼리 · 어느 쪽에서 지울지', `<select id="bt_dedup_side" class="bt-input">
            <optgroup label="카드 칸끼리">${['personality', 'description'].map(k => `<option value="${k}">${DEDUP_SIDES[k].label}</option>`).join('')}</optgroup>
            <optgroup label="카드 ↔ 로어북">${['lore', 'desc_lore', 'lore_lore'].map(k => `<option value="${k}">${DEDUP_SIDES[k].label}</option>`).join('')}</optgroup>
          </select>`)}
        <p class="bt-note bt-dedup-sidenote" id="bt_dedup_sidenote"></p>
        <div class="bt-actions bt-actions-split">
          <button type="button" id="bt_dedup_find" class="bt-btn">${ico('clone')}<span>같은 문장 찾기</span></button>
          <button type="button" id="bt_dedup_ai" class="bt-btn bt-btn-primary">${ico('wand-magic-sparkles')}<span>AI로 의미 중복까지</span></button>
        </div>
        <p class="bt-note"><b>같은 문장 찾기</b>는 AI 없이 바로 끝나요. 똑같거나 거의 같은 문장, 이미 다른 곳에 있는 특성 단어를 찾아요. <b>AI로 의미 중복까지</b>는 표현이 달라도 같은 뜻이면 찾아서, 지울 쪽에서만 빼고 나머지 문장은 그대로 둬요.</p>
      </section>
      <div id="bt_dedup_result" class="bt-result"></div>`;
}

const DEDUP_SIDE_NOTE = {
    personality: 'Description과 Personality는 둘 다 매 턴 들어가요.',
    description: 'Description과 Personality는 둘 다 매 턴 들어가요.',
    lore: '🔵 상시 항목 · 🟢 키워드 항목. 추천: Description은 매 턴 들어가니까, 로어북에 같은 내용이 또 있으면 그 항목이 켜질 때마다 두 번 들어가요. 로어북 쪽에서 빼는 게 안전해요.',
    desc_lore: '조심: 키워드 항목에만 남기면 그 키워드가 채팅에 나올 때만 들어가요. 그래서 키워드 항목과 겹치는 문장은 기본으로 체크하지 않아요. 상시(🔵) 항목과 겹치는 것만 체크돼요.',
    lore_lore: '🔵 상시 항목 · 🟢 키워드 항목. 로어북 항목끼리 같은 내용이 있으면, 둘이 같이 켜질 때 두 번 들어가요. 뒤쪽(나중에 적힌) 항목에서 지워요. 키워드가 다른 항목이면 한쪽에만 남겨도 되는지 확인하고 지우세요.',
};

function dedupNorm(t, charName = '') {
    let x = String(t || '').toLowerCase().replace(/\{\{char\}\}|\{\{user\}\}/g, '');
    if (charName) for (const part of String(charName).toLowerCase().split(/\s+/).filter(p => p.length >= 2)) x = x.split(part).join('');
    return x.replace(/[\s"'“”‘’`*_~.,!?;:()[\]{}<>|/\\\-—–…·・。、！？「」『』【】#]+/g, '');
}

function bigrams(t) {
    const out = new Map();
    for (let i = 0; i < t.length - 1; i++) { const g = t.slice(i, i + 2); out.set(g, (out.get(g) || 0) + 1); }
    return out;
}

function dice(a, b, A = null, B = null) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    A = A || bigrams(a); B = B || bigrams(b);
    let inter = 0;
    for (const [g, n] of A) inter += Math.min(n, B.get(g) || 0);
    const total = Math.max(1, a.length - 1 + b.length - 1);
    return (2 * inter) / total;
}

/** Splits a field into sentences, and comma lists into items, keeping their positions. */
function dedupUnits(text) {
    const units = [];
    let pos = 0;
    for (const line of String(text).split('\n')) {
        const lineStart = pos;
        pos += line.length + 1;
        if (!line.trim()) continue;
        const labelM = line.match(/^(\s*(?:[-*•]\s*)?[^:：\n]{1,24}[:：]\s*)(.*)$/);
        const body = labelM ? labelM[2] : line;
        const bodyStart = lineStart + (labelM ? labelM[1].length : 0);
        const commas = (body.match(/[,，、]/g) || []).length;
        const items = body.split(/[,，、]/);
        const isList = commas >= 2 && items.every(it => it.trim().length <= 40) && !/[.!?。！？]\s*\S/.test(body);
        if (isList) {
            let off = 0;
            for (const it of items) {
                const lead = it.length - it.trimStart().length;
                const val = it.trim();
                if (val) units.push({ text: val, start: bodyStart + off + lead, end: bodyStart + off + lead + val.length, kind: 'item' });
                off += it.length + 1;
            }
            continue;
        }
        const re = /[^.!?。！？\n]+[.!?。！？]*["”」』)]*\s*/g;
        let m;
        while ((m = re.exec(body))) {
            const raw = m[0];
            const val = raw.trim();
            if (val.length < 2) continue;
            const lead = raw.length - raw.trimStart().length;
            units.push({ text: val, start: bodyStart + m.index + lead, end: bodyStart + m.index + lead + val.length, kind: 'sentence' });
        }
    }
    return units;
}

/** Almost the same words, but one says "not" or another number: likely the opposite, not a repeat (v4.31.0). */
function saysOtherwise(a, b) {
    const no = (t) => /\b(?:not|never|no|without|cannot|hardly|rarely|refuses?)\b|n['’]t\b|않|안\s|못\s|못하|없|아니|ない|ません|ず(?:に|、)|[不没沒]/i.test(String(t));
    const nums = (t) => (String(t).match(/\d+/g) || []).join(',');
    return no(a) !== no(b) || nums(a) !== nums(b);
}

/** Ticked from the start: the same text, or close enough and not saying something else. */
const dupTicked = (r) => r.how !== 'similar' || (r.score >= 0.85 && !r.differs);

/** Sentences of one text, ready to compare. Kept, because a lorebook check compares every entry with every other one (v4.35.2). */
const dupMemo = new Map();
function dupUnits(text, charName) {
    const key = `${charName || ''}\n${text}`;
    let list = dupMemo.get(key);
    if (!list) {
        if (dupMemo.size > 1500) dupMemo.clear();
        list = dedupUnits(text).map(u => { const n = dedupNorm(u.text, charName); return { u, n, g: n.length >= 8 ? bigrams(n) : null }; }).filter(x => x.n);
        dupMemo.set(key, list);
    }
    return list;
}

function findDuplicates(targetText, otherText, charName) {
    const other = dupUnits(otherText, charName);
    let otherAll = null;
    const rows = [];
    for (const { u, n, g } of dupUnits(targetText, charName)) {
        if (n.length < 2) continue;
        let best = null; let score = 0;
        for (const o of other) {
            const near = n.length >= 8 && o.n.length >= 8 && 2 * (Math.min(n.length, o.n.length) - 1) / (n.length + o.n.length - 2) >= 0.72; // too different in length to ever match
            const d = n === o.n ? 1 : (near ? dice(n, o.n, g, o.g) : 0);
            if (d > score) { score = d; best = o.u; }
        }
        if (score >= 0.999) rows.push({ ...u, match: best.text, how: 'same' });
        else if (score >= 0.72) rows.push({ ...u, match: best.text, how: 'similar', score, differs: saysOtherwise(u.text, best.text) });
        else if (u.kind === 'item' && n.length >= 2 && n.length <= 20 && (otherAll ??= dedupNorm(otherText, charName)).includes(n)) rows.push({ ...u, match: '', how: 'contained' });
    }
    return rows;
}

/** Removes the given spans and tidies what is left of those lines. Every other line stays exactly as it was (v4.31.0). */
function removeSpans(text, spans) {
    let t = String(text);
    let last = -1; // start of the line edited last (spans go from the end to the beginning)
    const tidy = (ls) => {
        if (ls < 0) return;
        const nl = t.indexOf('\n', ls);
        const le = nl === -1 ? t.length : nl;
        const line = t.slice(ls, le);
        const lead = line.match(/^[ \t]*/)[0];
        const next = line.slice(lead.length)
            .replace(/[ \t]+([,，、.。])/g, '$1')
            .replace(/([,，、])\s*(?=[,，、])/g, '')
            .replace(/([:：])\s*[,，、]\s*/g, '$1 ')
            .replace(/[,，、]\s*$/, '')
            .replace(/[ \t]{2,}/g, ' ')
            .replace(/[ \t]+$/, '');
        t = t.slice(0, ls) + (/^[-*•]?$/.test(next) ? '' : lead + next) + t.slice(le);
    };
    for (const sp of [...spans].sort((a, b) => b.start - a.start)) {
        const at = t.lastIndexOf('\n', sp.start - 1) + 1;
        if (last !== at) { tidy(last); last = at; }
        let s = sp.start; let e = sp.end;
        if (sp.kind === 'item') {
            const after = t.slice(e).match(/^\s*[,，、]\s*/);
            if (after) e += after[0].length;
            else { const before = t.slice(0, s).match(/[,，、]\s*$/); if (before) s -= before[0].length; }
        }
        // a line that becomes empty is removed together with its line break
        const ls = t.lastIndexOf('\n', s - 1) + 1;
        const leRaw = t.indexOf('\n', e);
        const le = leRaw === -1 ? t.length : leRaw;
        if (!t.slice(ls, s).replace(/^[ \t]*(?:[-*•][ \t]*)?/, '').trim() && !t.slice(e, le).trim()) {
            s = ls; e = leRaw === -1 ? t.length : le + 1;
            // the blank lines above and below the removed line become one
            if (/(?:^|\n)[ \t]*\n$/.test(t.slice(0, s))) { const gap = t.slice(e).match(/^[ \t]*\n/); if (gap) e += gap[0].length; }
            last = -1;
        }
        t = t.slice(0, s) + t.slice(e);
    }
    tidy(last);
    return t.trim();
}

/** Things to look at before an AI-cleaned text goes in: it was asked to delete only (v4.31.0). */
function cleanedChecks(orig, cleaned) {
    const have = quoteKey(orig);
    const added = mergeTokens(cleaned).map(x => x.trim()).filter(x => quoteKey(x).length >= 6 && !have.includes(quoteKey(x)));
    return [
        added.length ? `원문에 없던 문장 ${added.length}개가 생겼어요: ${added.slice(0, 2).map(x => `“${truncate(x, 60)}”`).join(', ')}` : '',
        ...DIET_MACROS.map(([m, re]) => { const n = (orig.match(re) || []).length - (cleaned.match(re) || []).length; return n > 0 ? `${m} 표시가 ${n}개 줄었어요` : ''; }),
    ].filter(Boolean);
}

function dedupSideKey() {
    const k = $id('dedup_side')?.value;
    return DEDUP_SIDES[k] ? k : 'personality';
}

function dedupSide() {
    return DEDUP_SIDES[dedupSideKey()];
}

function dedupTexts() {
    const char = getCurrentCharacter();
    const side = dedupSide();
    return { char, side, targetText: rawCardValue(char, side.target), otherText: rawCardValue(char, side.other) };
}

/** Lorebook entries that can take part in the duplicate check (enabled, with text). */
async function dedupLoreEntries(char) {
    const data = await collectLoreForCheck(char);
    return data.entries
        .filter(e => !e.disable && String(e.content || '').trim())
        .map(e => ({
            book: e.book, uid: e.uid, name: e.name, content: e.content, constant: !!e.constant, keys: e.key || [],
            editable: e.bookKind !== 'embedded' && !isReadonlyBook(e.book),
        }));
}

const loreLabel = (e) => `${e.constant ? '🔵 ' : '🟢 '}${e.name}`;

/** Same-sentence matches for the three lorebook directions. Rows carry the entry they belong to. */
function findLoreDuplicates(sideKey, char, entries) {
    const desc = rawCardValue(char, 'description');
    const pers = rawCardValue(char, 'personality');
    const rows = [];
    if (sideKey === 'lore') {
        const card = [desc, pers].filter(x => x.trim()).join('\n');
        for (const e of entries) {
            for (const r of findDuplicates(e.content, card, char.name)) {
                if (r.how === 'contained') continue; // single words inside a whole card are too loose here
                rows.push({ ...r, entry: e, where: 'Description·Personality', checked: dupTicked(r) });
            }
        }
    } else if (sideKey === 'desc_lore') {
        const best = new Map(); // one row per description sentence: prefer a constant entry, then the closest match
        for (const e of entries) {
            for (const r of findDuplicates(desc, e.content, char.name)) {
                if (r.how === 'contained') continue;
                const k = `${r.start}:${r.end}`;
                const score = r.how === 'same' ? 1 : r.score;
                const cur = best.get(k);
                if (!cur || (e.constant && !cur.entry.constant) || (e.constant === cur.entry.constant && score > cur.s)) best.set(k, { ...r, s: score, entry: e });
            }
        }
        for (const r of [...best.values()].sort((a, b) => a.start - b.start)) {
            rows.push({ ...r, matchEntry: r.entry, entry: null, where: `로어북: ${r.entry.name}`, keywordOnly: !r.entry.constant, checked: r.entry.constant && dupTicked(r) });
        }
    } else if (sideKey === 'lore_lore') {
        for (let j = 1; j < entries.length; j++) {
            const taken = new Set();
            for (let i = 0; i < j; i++) {
                for (const r of findDuplicates(entries[j].content, entries[i].content, char.name)) {
                    if (r.how === 'contained') continue;
                    const k = `${r.start}:${r.end}`;
                    if (taken.has(k)) continue;
                    taken.add(k);
                    rows.push({ ...r, entry: entries[j], where: `로어북: ${entries[i].name}`, matchEntry: entries[i], checked: dupTicked(r) });
                }
            }
        }
    }
    return rows;
}

async function runDedupFind() {
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const sideKey = dedupSideKey();
    const side = DEDUP_SIDES[sideKey];
    if (side.lore) {
        let entries;
        try { entries = await dedupLoreEntries(char); } catch (e) { btError(`로어북을 불러오지 못했어요: ${e.message}`); return; }
        if (!isOpenChar(char)) return; // another character was opened meanwhile
        if (!entries.length) { toastr.info('켜져 있는 로어북 항목이 없어요. 캐릭터에 로어북이 연결돼 있는지 확인해 주세요.'); return; }
        if (sideKey === 'lore_lore' && entries.length < 2) { toastr.info('로어북 항목이 하나뿐이라 서로 겹칠 게 없어요'); return; }
        if (side.target === 'description' && !rawCardValue(char, 'description').trim()) { toastr.info('Description 칸이 비어 있어요'); return; }
        const rows = findLoreDuplicates(sideKey, char, entries);
        dedupState = { char: char.avatar, sideKey, side, rows, entries, targetText: side.target === 'description' ? rawCardValue(char, 'description') : '', ai: null, time: Date.now() };
    } else {
        const { targetText, otherText } = dedupTexts();
        if (!targetText.trim() || !otherText.trim()) { toastr.info(`${!targetText.trim() ? FIELD_LABEL[side.target] : FIELD_LABEL[side.other]} 칸이 비어 있어서 겹칠 내용이 없어요`); return; }
        const rows = findDuplicates(targetText, otherText, char.name).map(r => ({ ...r, checked: dupTicked(r) }));
        dedupState = { char: char.avatar, sideKey, side, targetText, otherText, rows, ai: null, time: Date.now() };
    }
    const n = dedupState.rows.length;
    renderDedup();
    setStatus(n ? `✅ 겹치는 내용 ${n}개를 찾았어요` : '✅ 같은 문장은 없어요 — 뜻이 겹치는 건 AI로 찾아보세요');
    scrollPanelTo($id('dedup_result'));
}

/** Lorebook entries in groups that fit one request; nothing is cut inside an entry. */
function loreBatches(entries, max = 30000) {
    const out = [];
    let size = 0;
    for (const e of entries) {
        if (!out.length || size + e.content.length > max) { out.push([]); size = 0; }
        out.at(-1).push(e);
        size += e.content.length;
    }
    return out;
}
const DEDUP_BATCHES = 4;

function loreRefBlock(entries, { maxEach = 3000 } = {}) {
    return entries.map(e => `<entry uid="${e.uid}" book="${e.book}" type="${e.constant ? 'constant (sent every turn)' : `keyword-triggered (sent only when these appear in chat: ${e.keys.slice(0, 6).join(', ') || 'none'})`}" name="${e.name.replace(/"/g, "'")}">\n${truncate(e.content, maxEach)}\n</entry>`).join('\n');
}

async function runDedupAi() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const sideKey = dedupSideKey();
    const side = DEDUP_SIDES[sideKey];
    if (side.noAi) { toastr.info('로어북 항목끼리는 “같은 문장 찾기”로 정리해 주세요'); return runDedupFind(); }
    const cd = await loadCharData(char);
    let entries = [];
    if (side.lore) {
        try { entries = await dedupLoreEntries(char); } catch (e) { btError(`로어북을 불러오지 못했어요: ${e.message}`); return; }
        if (!entries.length) { toastr.info('켜져 있는 로어북 항목이 없어요'); return; }
    }
    const desc = rawCardValue(char, 'description');
    const pers = rawCardValue(char, 'personality');
    let T; let O; let targetText = ''; let otherText = '';
    if (sideKey === 'lore') {
        T = '로어북'; O = 'Description·Personality';
        if (!desc.trim() && !pers.trim()) { toastr.info('Description·Personality 칸이 비어 있어요'); return; }
    } else if (sideKey === 'desc_lore') {
        T = 'Description'; O = '로어북'; targetText = desc;
        if (!desc.trim()) { toastr.info('Description 칸이 비어 있어요'); return; }
    } else {
        ({ targetText, otherText } = dedupTexts());
        T = FIELD_LABEL[side.target]; O = FIELD_LABEL[side.other];
        if (!targetText.trim() || !otherText.trim()) { toastr.info(`${!targetText.trim() ? T : O} 칸이 비어 있어서 겹칠 내용이 없어요`); return; }
    }
    if (running) return; // pressed twice while the lines above were waiting
    running = true;
    updateRunState();
    try {
        if (sideKey === 'lore') {
            const editable = entries.filter(e => e.editable);
            if (!editable.length) throw new Error('고칠 수 있는 로어북 항목이 없어요 (카드 내장 로어북은 가져온 뒤에 고칠 수 있어요)');
            const system = [
                'You remove duplicated content from SillyTavern lorebook (World Info) entries. The character card\'s Description and Personality are sent to the model EVERY turn, so anything a lorebook entry repeats from them is paid twice whenever the entry fires.',
                'For each entry, delete every fact, trait, behaviour, rule or description that the Description/Personality already states with the same meaning, even if worded differently. The card stays as is.',
                'Keep everything else in the entry exactly as written: same language, wording, order, formatting and macros. Do not rewrite, translate, summarize or add anything.',
                'If an entry repeats a trait but adds something the card does not have (a concrete behaviour, a scene cue, a sample line, a trigger, a nuance, a detail about the entry\'s own topic), that addition is NOT a duplicate: keep it.',
                'Keep the entry\'s subject named at the start so it still makes sense on its own when it fires. Never empty an entry completely unless it is 100% duplicated.',
                botTypeGuide(cd),
                caehGuide(cd),
                'Output format (no markdown fences). Output ONLY entries you changed, each with its full new content:',
                '<entry uid="..." book="...">',
                'full new content of that entry',
                '</entry>',
                '<removed>',
                '- one line per removed item: [entry name] the removed text in quotes — where it already is in the card (explanation in Korean)',
                '</removed>',
                'If nothing is duplicated, output just <removed></removed>.',
            ].filter(Boolean).join('\n');
            const batches = loreBatches(editable);
            const todo = batches.slice(0, DEDUP_BATCHES);
            const left = batches.slice(DEDUP_BATCHES).flat().length;
            const changed = [];
            const removed = [];
            let answered = false;
            for (const [bi, batch] of todo.entries()) {
            if (stopRequested) throw new Error('중단됨');
            const prompt = `[Description — keep as is, reference only]\n${desc}\n\n[Personality — keep as is, reference only]\n${pers}\n\n[Lorebook entries — TARGETS to clean]\n${loreRefBlock(batch, { maxEach: Infinity })}`;
            const inTok = await countTokens(batch.map(e => e.content).join('\n'));
            const raw = await withTimer(`🧹 로어북에서 카드와 겹치는 내용 찾는 중…${todo.length > 1 ? ` (${bi + 1}/${todo.length})` : ''}`, requestTagged({ system: withCustom(system, 'diet'), prompt, maxTokens: Math.round(inTok * 2) + 2500, lastTag: 'removed', label: '🧹 로어북 중복 정리' }));
            const re = /<entry\s+uid="([^"]*)"(?:\s+book="([^"]*)")?[^>]*>([\s\S]*?)<\/entry>/gi;
            let m;
            while ((m = re.exec(raw))) {
                const e = batch.find(x => String(x.uid) === m[1] && (!m[2] || x.book === m[2])) || batch.find(x => String(x.uid) === m[1]);
                const next = m[3].replace(/^\n+|\n+$/g, '');
                if (!e || next.trim() === e.content.trim() || changed.some(x => x.entry === e)) continue;
                changed.push({ entry: e, cleaned: next, checks: cleanedChecks(e.content, next), before: await countTokens(e.content), after: await countTokens(next) });
            }
            removed.push(...tagLines(raw, 'removed'));
            answered = answered || /<removed>/i.test(raw);
            }
            if (!changed.length && !answered) throw new Error('결과가 비어 있어요');
            dedupState = { char: char.avatar, sideKey, side, rows: [], entries, ai: { entries: changed, removed, left, before: changed.reduce((a, x) => a + x.before, 0), after: changed.reduce((a, x) => a + x.after, 0) }, time: Date.now() };
            renderDedup();
            setStatus(changed.length ? `✅ 로어북 중복 정리 완료 — 항목 ${changed.length}개 · ${dedupState.ai.before.toLocaleString()} → ${dedupState.ai.after.toLocaleString()} 토큰` : '✅ 로어북에 카드와 겹치는 내용이 없어요');
            scrollPanelTo($id('dedup_ai_view'));
            return;
        }
        let rules = [];
        if (sideKey === 'desc_lore') {
            otherText = loreRefBlock(entries);
            rules = [
                'The reference is a set of lorebook entries. CONSTANT entries are sent every turn; KEYWORD-TRIGGERED entries are only sent when their keywords appear in chat.',
                'Delete from the Description ONLY what a CONSTANT entry already states. Information that exists only in keyword-triggered entries must STAY in the Description (removing it would make the bot forget it most of the time) — unless it is clearly situational detail that only matters when that topic comes up; list such cases in <removed> with the note "키워드 항목에만 남음".',
            ];
        }
        const system = [
            `You remove duplicated content between two parts of a SillyTavern character. ${T} is sent to the model every turn, so anything stated in both wastes tokens.`,
            ...rules,
            `Find every fact, trait, behaviour, rule or description that appears in BOTH with the same meaning, even if worded differently. Delete it from ${T} (the TARGET) only — it stays in ${O}.`,
            `Keep everything else in ${T} exactly as written: same language, same wording, same order and formatting, same macros. Do not rewrite, translate, summarize or add anything.`,
            `If a ${T} sentence mixes duplicated and unique information, keep the unique part with the smallest possible edit.`,
            `If ${T} repeats a trait but adds something ${O} does not have (a concrete behaviour, a directorial cue, a sample line, a trigger, a nuance), that addition is NOT a duplicate: keep it.`,
            'Leave headings and labels in place unless everything under them was removed.',
            botTypeGuide(cd),
            caehGuide(cd),
            'Output format (no markdown fences):',
            '<cleaned>',
            `the full new ${T} text`,
            '</cleaned>',
            '<removed>',
            `- one line per removed item: the removed text in quotes, then where it already is in ${O} (explanation in Korean)`,
            '</removed>',
        ].filter(Boolean).join('\n');
        const prompt = `[${O} — keep as is, reference only]\n${otherText}\n\n[${T} — TARGET to clean]\n${targetText}`;
        const inTok = await countTokens(targetText);
        const raw = await withTimer('🧹 겹치는 내용 찾는 중…', requestTagged({ system: withCustom(system, 'diet'), prompt, maxTokens: Math.round(inTok * 2) + 2500, lastTag: 'cleaned', label: '🧹 중복 정리' }));
        const cleaned = pickTag(raw, 'cleaned');
        if (!cleaned) throw new Error('결과가 비어 있어요');
        dedupState = {
            char: char.avatar, sideKey, side, targetText, otherText, entries,
            rows: dedupState?.char === char.avatar && dedupState.sideKey === sideKey ? dedupState.rows : [],
            ai: { cleaned, checks: cleanedChecks(targetText, cleaned), removed: tagLines(raw, 'removed'), before: inTok, after: await countTokens(cleaned) }, time: Date.now(),
        };
        renderDedup();
        setStatus(`✅ 중복 정리 완료 — ${T} ${inTok.toLocaleString()} → ${dedupState.ai.after.toLocaleString()} 토큰`);
        scrollPanelTo($id('dedup_ai_view'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 중복 정리 실패: ${e.message}`);
        btError(`중복 정리 실패: ${e.message}`);
        if (e.message !== '중단됨') offerRetry('중복 정리 다시', runDedupAi);
    } finally {
        running = false;
        updateRunState();
    }
}

const DEDUP_HOW = { same: '같음', similar: '거의 같음', contained: '이미 있음' };

/**
 * Writes new content into several lorebook entries after one confirmation.
 * Every entry is logged on its own, tied together by `group`: compared and confirmed as one change (v4.31.0).
 */
async function applyLoreContents(edits, { tag = '중복 정리', note = '' } = {}) {
    const char = getCurrentCharacter();
    const c = ctx();
    if (!char || !edits.length) return false;
    if (verifying || running) { toastr.warning('지금은 테스트·검증이 진행 중이에요. 끝난 뒤 적용해 주세요.'); return false; }
    let verify = false;
    if (c.callGenericPopup) {
        const wrap = document.createElement('div');
        wrap.className = 'bt-apply-dialog';
        wrap.innerHTML = `<h3>로어북 항목 ${edits.length}개 바꾸기</h3>
            <p class="bt-apply-note">아래 항목의 내용을 고쳐요. 원래 내용은 백업돼서 <b>도구 → 적용 기록</b>에서 항목마다 되돌릴 수 있어요.</p>
            ${note ? `<p class="bt-apply-reason">${escapeHtml(note)}</p>` : ''}
            <ul class="bt-apply-list">${edits.map(x => `<li>${escapeHtml(loreLabel(x.entry))}${x.entry.book ? ` <small>· ${escapeHtml(x.entry.book)}</small>` : ''}${x.next.trim() ? '' : ' <b>(내용이 전부 지워져요)</b>'}</li>`).join('')}</ul>
            <label class="bt-apply-verify"><input type="checkbox" class="bt-apply-vcheck" ${getSettings().verifyAfterApply ? 'checked' : ''}> 적용한 뒤 <b>수정 전·후를 한 번에 비교</b>하기</label>`;
        const res = await c.callGenericPopup(wrap, c.POPUP_TYPE.CONFIRM, '', { okButton: '적용', cancelButton: '취소', allowVerticalScrolling: true });
        if (res !== c.POPUP_RESULT.AFFIRMATIVE && res !== true && res !== 1) return false;
        verify = !!wrap.querySelector('.bt-apply-vcheck')?.checked;
        if (getCurrentCharacter()?.avatar !== char.avatar) { toastr.warning('그사이 캐릭터가 바뀌어서 적용하지 않았어요'); return false; }
    }
    const group = Date.now();
    const base = await changeBase(char);
    const byBook = new Map();
    for (const x of edits) byBook.set(x.entry.book, [...(byBook.get(x.entry.book) || []), x]);
    let done = 0; const skipped = [];
    try {
        for (const [book, list] of byBook) {
            const data = await loadWorld(book);
            const logs = [];
            for (const x of list) {
                const e = data?.entries?.[x.entry.uid];
                if (!e) { skipped.push(x.entry.name); continue; }
                const before = String(e.content || '');
                if (before !== x.entry.content) { skipped.push(x.entry.name); continue; } // changed since the check
                e.content = x.next;
                logs.push({ kind: 'lore-edit', label: `로어북: ${x.entry.name} (${tag})`, world: book, uid: x.entry.uid, before, after: x.next, group });
            }
            if (!logs.length) continue;
            await saveWorld(book, data);
            try { c.reloadWorldInfoEditor?.(book, true); } catch { /* optional */ }
            for (const l of logs) { await logApply(char, l); done++; }
        }
    } catch (e) {
        btError(`적용 실패: ${e.message}`);
        await tieGroup(char, group, base, { goal: 'same' });
        return done > 0;
    }
    if (skipped.length) toastr.warning(`그사이 내용이 바뀐 항목은 건너뛰었어요: ${skipped.slice(0, 4).join(', ')}${skipped.length > 4 ? ' 외' : ''}. 다시 찾아 주세요.`, '', { timeOut: 8000 });
    if (done) toastr.success(`로어북 항목 ${done}개를 고쳤어요 (원본 백업됨)`);
    await tieGroup(char, group, base, { verify, goal: 'same' });
    return done > 0;
}

function renderDedup() {
    const el = $id('dedup_result');
    const note = $id('dedup_sidenote');
    if (note) note.textContent = DEDUP_SIDE_NOTE[dedupSideKey()] || '';
    const aiBtn = $id('dedup_ai');
    if (aiBtn) aiBtn.style.display = dedupSide().noAi ? 'none' : '';
    if (!el) return;
    const d = dedupState;
    if (!d || d.char !== getCurrentCharacter()?.avatar) { el.innerHTML = ''; return; }
    const loreTarget = d.side.target === 'lore';
    const T = loreTarget ? '로어북' : FIELD_LABEL[d.side.target];
    const O = d.side.other === 'card' ? 'Description·Personality' : d.side.other === 'lore' ? '로어북' : FIELD_LABEL[d.side.other];
    const rows = d.rows.map((r, i) => {
        const locked = loreTarget && !r.entry?.editable;
        return `
        <label class="bt-fixcheck bt-dedup-row${locked ? ' bt-dedup-locked' : ''}">
            <input type="checkbox" class="bt-dedup-check" value="${i}" ${r.checked && !locked ? 'checked' : ''} ${locked ? 'disabled' : ''}>
            <span class="bt-checkmark" aria-hidden="true">${ico('check')}</span>
            <span class="bt-dedup-body">
                ${loreTarget ? `<span class="bt-dedup-entry">${ico('book')} ${escapeHtml(loreLabel(r.entry))}${locked ? ' · 카드 내장이라 여기서 못 고쳐요' : ''}</span>` : ''}
                <span class="bt-dedup-head"><span class="bt-tag bt-dedup-${r.how}">${DEDUP_HOW[r.how]}</span><b>${escapeHtml(r.text)}</b></span>
                ${r.match ? `<small>${escapeHtml(r.matchEntry ? loreLabel(r.matchEntry) : (r.where || O))}: ${escapeHtml(truncate(r.match, 160))}</small>` : `<small>${escapeHtml(O)} 문장 안에 이미 있는 단어예요</small>`}
                ${r.differs ? '<small class="bt-dedup-warn">숫자나 “아니다”가 서로 달라요. 뜻이 반대일 수 있으니 확인하고 체크하세요</small>' : ''}
                ${r.keywordOnly ? '<small class="bt-dedup-warn">키워드 항목에만 있어요 — 여기서 지우면 키워드가 나올 때만 들어가요</small>' : ''}
            </span>
        </label>`;
    }).join('');
    const ai = d.ai;
    const aiLore = ai && Array.isArray(ai.entries);
    const aiHtml = !ai ? '' : aiLore ? `<section class="bt-card">
            <div class="bt-diet-head"><h4>${ico('wand-magic-sparkles')} AI 중복 정리 · 로어북</h4><span class="bt-diet-tok">${ai.before.toLocaleString()} → <b>${ai.after.toLocaleString()}</b> <span class="bt-delta ${ai.after < ai.before ? 'up' : ''}">−${Math.max(0, ai.before - ai.after)}</span></span></div>
            ${ai.removed.length ? `<div class="bt-diet-removed"><span>지운 내용 (카드에 이미 있음)</span>${renderList(ai.removed)}</div>` : ''}
            ${ai.left ? `<p class="bt-apply-warn">${ico('triangle-exclamation')} 로어북이 아주 길어서 뒤쪽 항목 ${ai.left}개는 보지 못했어요. 적용한 뒤 다시 누르거나 “같은 문장 찾기”를 써 주세요.</p>` : ''}
            ${ai.entries.length ? ai.entries.map((x, i) => `
                <label class="bt-fixcheck bt-dedup-row">
                    <input type="checkbox" class="bt-dedup-ai-check" value="${i}" checked>
                    <span class="bt-checkmark" aria-hidden="true">${ico('check')}</span>
                    <span class="bt-dedup-body">
                        <span class="bt-dedup-entry">${ico('book')} ${escapeHtml(loreLabel(x.entry))} <span class="bt-muted">· ${x.before.toLocaleString()} → ${x.after.toLocaleString()} 토큰</span></span>
                        <details class="bt-disclosure bt-disclosure-sm"><summary><span>원래 내용 보기</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(x.entry.content)}</pre></details>
                        ${x.checks?.length ? `<small class="bt-dedup-warn">${escapeHtml(x.checks.join(' / '))}</small>` : ''}
                        <pre class="bt-paste bt-diet-out">${escapeHtml(x.cleaned) || '<i>(전부 지워짐)</i>'}</pre>
                    </span>
                </label>`).join('') : '<p class="bt-note">카드와 겹치는 내용이 없었어요.</p>'}
            ${ai.entries.length ? `<div class="bt-actions bt-actions-end"><button type="button" id="bt_dedup_ai_apply" class="bt-btn bt-btn-sm bt-btn-primary">${ico('file-import')}<span>체크한 항목 적용</span></button></div>` : ''}
        </section>` : `<section class="bt-card">
            <div class="bt-diet-head"><h4>${ico('wand-magic-sparkles')} AI 중복 정리 · ${escapeHtml(T)}</h4><span class="bt-diet-tok">${ai.before.toLocaleString()} → <b>${ai.after.toLocaleString()}</b> <span class="bt-delta ${ai.after < ai.before ? 'up' : ''}">−${Math.max(0, ai.before - ai.after)}</span></span></div>
            ${ai.removed.length ? `<div class="bt-diet-removed"><span>지운 내용 (${escapeHtml(O)}에 이미 있음)</span>${renderList(ai.removed)}</div>` : '<p class="bt-note">겹치는 내용이 없었어요.</p>'}
            <details class="bt-disclosure bt-disclosure-sm"><summary><span>원래 ${escapeHtml(T)} 보기</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(d.targetText)}</pre></details>
            ${ai.checks?.length ? `<p class="bt-apply-warn">${ico('triangle-exclamation')} ${escapeHtml(ai.checks.join(' / '))}</p>` : ''}
            <pre class="bt-paste bt-diet-out">${escapeHtml(ai.cleaned)}</pre>
            <div class="bt-actions bt-actions-end">
                <button type="button" id="bt_dedup_ai_copy" class="bt-btn bt-btn-sm">${ico('copy')}<span>복사</span></button>
                <button type="button" id="bt_dedup_ai_apply" class="bt-btn bt-btn-sm bt-btn-primary">${ico('file-import')}<span>적용</span></button>
            </div>
        </section>`;
    el.innerHTML = `
        ${d.rows.length || !ai ? `<section class="bt-card">
            ${cardHead('Same text', `${escapeHtml(T)}에서 지울 문장`, d.rows.length ? `체크한 것만 ${escapeHtml(T)}에서 지워요. ${escapeHtml(O)}에는 그대로 남아요.` : '똑같거나 거의 같은 문장은 없어요. 표현만 다르게 겹치는 내용은 AI로 찾아보세요.')}
            ${rows ? `<div class="bt-stack bt-dedup-list">${rows}</div>
            <div class="bt-actions bt-actions-end"><button type="button" id="bt_dedup_apply" class="bt-btn bt-btn-primary">${ico('broom')}<span>체크한 것 지우기</span></button></div>` : ''}
        </section>` : ''}
        <div id="bt_dedup_ai_view">${aiHtml}</div>`;
    $id('dedup_apply')?.addEventListener('click', async () => {
        const picked = [...el.querySelectorAll('.bt-dedup-check:checked')].map(c => d.rows[Number(c.value)]).filter(Boolean);
        if (!picked.length) { toastr.warning('지울 문장을 골라주세요'); return; }
        if (loreTarget) {
            const groups = new Map();
            for (const r of picked) { const k = `${r.entry.book}::${r.entry.uid}`; groups.set(k, [...(groups.get(k) || []), r]); }
            const edits = [...groups.values()].map(list => ({ entry: list[0].entry, next: removeSpans(list[0].entry.content, list) }));
            const ok = await applyLoreContents(edits, { note: `${picked.length}개를 지웠어요. ${O}에는 그대로 남아요.` });
            if (ok) { refreshDietList(); runDedupFind(); }
            return;
        }
        const cur = rawCardValue(getCurrentCharacter(), d.side.target);
        if (cur !== d.targetText) { toastr.warning(`${T} 칸이 그사이 바뀌었어요. 다시 찾아주세요.`); return; }
        const next = removeSpans(cur, picked);
        const ok = await applyReplace({ kind: 'field', field: d.side.target, label: T }, next, { tag: '중복 정리', note: `${picked.length}개를 지웠어요. ${O}에는 그대로 남아요.` });
        if (ok) { runDoctorLocal(true); refreshDietList(); runDedupFind(); }
    });
    $id('dedup_ai_copy')?.addEventListener('click', () => copyText(ai?.cleaned || ''));
    $id('dedup_ai_apply')?.addEventListener('click', async () => {
        if (aiLore) {
            const picked = [...el.querySelectorAll('.bt-dedup-ai-check:checked')].map(c => ai.entries[Number(c.value)]).filter(Boolean);
            if (!picked.length) { toastr.warning('적용할 항목을 골라주세요'); return; }
            const ok = await applyLoreContents(picked.map(x => ({ entry: x.entry, next: x.cleaned })), { note: '카드(Description·Personality)와 겹치는 내용을 뺐어요.' });
            if (ok) { refreshDietList(); dedupState = null; renderDedup(); }
            return;
        }
        const ok = await applyReplace({ kind: 'field', field: d.side.target, label: T }, ai.cleaned, { tag: '중복 정리', expect: d.targetText, note: `${O}${josa(O, '과/와')} 겹치는 내용을 뺐어요.` });
        if (ok) { runDoctorLocal(true); refreshDietList(); dedupState = null; renderDedup(); }
    });
}

function bindDedup() {
    $id('dedup_find').addEventListener('click', () => { if (!running) runDedupFind(); });
    $id('dedup_ai').addEventListener('click', runDedupAi);
    $id('dedup_side').addEventListener('change', () => { dedupState = null; renderDedup(); });
    renderDedup();
}


