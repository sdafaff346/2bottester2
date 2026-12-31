// ---------------------------------------------------------------------------
// v4.21.0 재미 채점: fun has to be shown, it is not "no rule was broken".
// - every bot reply is read for how predictable it is; an ordinary reply is worth 50
// - more than ordinary needs a real quote from that very reply
// - 노잼 marks and unseen criteria set a ceiling, the creator's own score replaces the AI's
// - fun is part of the total, and the verdict in words comes from the numbers
// The arithmetic is pure; only readFun() calls the AI.
// ---------------------------------------------------------------------------

const FUN_LEVEL = {
    flat: { v: 20, label: '뻔함' },
    plain: { v: 50, label: '무난함' },
    lively: { v: 75, label: '살아 있음' },
    great: { v: 100, label: '이 캐릭터만의 재미' },
};
// failed fun criteria take off up to 30 points; every reply marked 노잼 = at most 20
const FUN_FAULT_SHARE = 0.3;
const FUN_DULL_DROP = 80;
const FUN_UNSURE_CAP = 60;
// fun below FUN_LOW holds the total down to FUN_LOW_TOTAL
const FUN_LOW = 40;
const FUN_LOW_TOTAL = 60;
const FUN_GOOD = 65;
const FUN_READ_MAX = 30;
const FUN_TOTAL_SHARE = { char: 0.6, fun: 0.3, play: 0.1 };

/** Total: character 60%, fun 30%, common rules 10% (a missing part is left out), then the voice and fun ceilings. */
function combineTotal({ char = null, play = null, voice = null, fun = null }) {
    if (char === null && play === null) return { score: null, char, play, voice, fun, capped: false, funCapped: false };
    let w = 0; let got = 0;
    for (const [k, v] of Object.entries({ char, fun, play })) {
        if (v === null || v === undefined) continue;
        w += FUN_TOTAL_SHARE[k]; got += FUN_TOTAL_SHARE[k] * v;
    }
    const base = Math.round(got / w);
    const voiceCap = voice === null ? 100 : Math.min(100, voice + VOICE_CAP_ROOM);
    const funCap = fun !== null && fun !== undefined && fun < FUN_LOW ? FUN_LOW_TOTAL : 100;
    const score = Math.min(base, voiceCap, funCap);
    return { score, char, play, voice, fun, capped: score < base && voiceCap <= funCap, funCapped: score < base && funCap < voiceCap };
}

/**
 * Fun score of one grading. read = readFun()'s result, or null when no reply was read (card only, or it failed).
 * Returns { score, check, read, judged, total, dull, replies, cap, unsure }; null when the sheet has no fun criteria.
 */
function funScore(items, verdicts, { read = null, marks = [], replyCount = 0 } = {}) {
    const mine = items.filter(x => x.group === CRIT_FUN_GROUP);
    if (!mine.length) return null;
    const check = critScore(mine, verdicts);
    const judged = mine.filter(x => { const v = CRIT_VERDICT[verdicts[x.id]]?.v; return v !== null && v !== undefined; }).length;
    const rows = arr(read?.rows);
    if (check === null && !rows.length) return null;
    const mean = rows.length ? rows.reduce((t, x) => t + FUN_LEVEL[x.level].v, 0) / rows.length : null;
    const raw = mean === null ? check : mean - (100 - (check ?? 100)) * FUN_FAULT_SHARE;
    const dull = arr(marks).filter(m => m.kind === 'dull').length;
    const dullCap = dull && replyCount ? Math.round(100 - FUN_DULL_DROP * Math.min(1, dull / replyCount)) : 100;
    const unsure = mean === null || judged * 2 < mine.length;
    const cap = Math.min(dullCap, unsure ? FUN_UNSURE_CAP : 100);
    return { score: Math.max(0, Math.min(cap, Math.round(raw))), check, read: mean === null ? null : Math.round(mean), judged, total: mine.length, dull, replies: replyCount, cap: raw > cap ? (dullCap <= cap ? 'dull' : 'unsure') : '', unsure };
}

/** The AI's per-reply calls, checked: real reply numbers only, no quote = ordinary at best, the creator's marks win. */
function checkFunRows(list, replies, marks = []) {
    const kind = new Map(arr(marks).map(m => [m.idx, m.kind]));
    const seen = new Map();
    for (const x of arr(list)) {
        const n = Number(String(x?.n ?? '').replace(/^#/, ''));
        if (!replies.has(n) || seen.has(n) || !Object.hasOwn(FUN_LEVEL, String(x.level))) continue;
        let level = x.level;
        const quote = String(x.quote || '').trim();
        const real = quoteKey(quote).length >= 4 && quoteInReplies(quote, new Map([[n, replies.get(n)]])) !== null;
        const unproven = !real && kind.get(n) !== 'dull' && (level === 'lively' || level === 'great');
        if (unproven) level = 'plain';
        if (kind.get(n) === 'dull') level = 'flat';
        else if (kind.get(n) === 'good' && level === 'flat') level = 'plain';
        seen.set(n, { n, level, quote: real ? truncate(quote, 160) : '', why: truncate(String(x.why || ''), 200), ...(unproven ? { unproven } : {}), ...(kind.get(n) === 'dull' ? { mine: true } : {}) });
    }
    return [...seen.values()].sort((a, b) => a.n - b.n);
}

/** Bot replies to read: answers to {{user}} only (the greeting is card text), marked ones first, then the latest. */
function funReadPick(replies, marks, chat) {
    const firstUser = arr(chat).length ? chat.findIndex(m => m?.is_user) : -1;
    const all = [...replies.keys()].filter(n => firstUser >= 0 && n > firstUser);
    const pool = all.length ? all : [...replies.keys()];
    const marked = new Set(arr(marks).map(m => m.idx));
    const keep = [...pool.filter(n => marked.has(n)), ...pool.filter(n => !marked.has(n)).reverse()].slice(0, FUN_READ_MAX);
    return { ids: keep.sort((a, b) => a - b), pool };
}

/**
 * v4.23.0: which replies to read when the whole chat matters: marked ones, the latest, and the rest spread evenly
 * from start to end. `idx` = bot replies after the first {{user}} message, in order.
 */
function funSpreadPick(idx, marked = [], max = FUN_READ_MAX) {
    if (idx.length <= max) return [...idx];
    const keep = new Set(idx.filter(n => marked.includes(n)).slice(-Math.floor(max * 0.6)));
    for (const n of idx.slice(-8)) if (keep.size < max) keep.add(n);
    const rest = idx.filter(n => !keep.has(n));
    const left = Math.min(rest.length, max - keep.size);
    for (let i = 0; i < left; i++) keep.add(rest[Math.floor((i + 0.5) * rest.length / left)]);
    return [...keep].sort((a, b) => a - b);
}

/** Numbered log of the picked replies, each with the two messages before it; the gaps say how much was left out. */
function funChatLog(chat, ids) {
    const ok = (m) => m && !m.is_system && typeof m.mes === 'string';
    const pick = new Set(ids);
    const show = new Set(ids);
    chat.forEach((m, i) => { if (ok(m) && m.is_user && show.size < ids.length + 3) show.add(i); }); // {{user}} sets up the situation at the start
    for (const n of ids) for (let i = n - 1, k = 0; i >= 0 && k < 2; i--) if (ok(chat[i])) { show.add(i); k++; }
    const out = []; let last = -1;
    const cap = msgCap(ids.map(n => String(chat[n]?.mes || '').length));
    for (const i of [...show].sort((a, b) => a - b)) {
        const gap = chat.slice(last + 1, i).filter(ok).length;
        if (gap) out.push(`[… ${gap} messages not shown …]`);
        out.push(evalLine({ m: chat[i], idx: i }, pick.has(i) ? cap : 500));
        last = i;
    }
    return out.join('\n\n');
}

/** Mean level of the first, middle and last third of the chat. null when too few replies were read to compare. */
function funByPart(rows, idx) {
    if (idx.length < 15) return null;
    const cut = [idx[Math.floor(idx.length / 3)], idx[Math.floor(idx.length * 2 / 3)]];
    const parts = [[], [], []];
    for (const x of arr(rows)) parts[x.n < cut[0] ? 0 : x.n < cut[1] ? 1 : 2].push(FUN_LEVEL[x.level].v);
    return parts.every(p => p.length >= 3) ? parts.map(p => Math.round(p.reduce((a, b) => a + b, 0) / p.length)) : null;
}

/** Earlier scores the creator gave this character, so the reader learns this creator's taste. */
function funTasteBlock(cd, exceptKey = '') {
    const list = arr(cd?.funRatings).filter(x => x.key !== exceptKey).slice(0, 6);
    if (!list.length) return '';
    return `[How the creator scored the fun of earlier chats — calibrate to this taste, it outranks yours]\n${list.map(x => `- creator ${x.score}/10${Number.isFinite(x.ai) ? ` (a reviewer had said ${Math.round(x.ai / 10)}/10${x.ai - x.score * 10 >= 20 ? ': far too generous' : x.score * 10 - x.ai >= 20 ? ': too harsh' : ''})` : ''}${x.note ? ` — ${x.note}` : ''}${arr(x.samples).length ? `\n  replies from that chat: ${x.samples.map(y => `«${y}»`).join(' ')}` : ''}`).join('\n')}`;
}

/** Reads every bot reply for predictability. Throws when the answer covers less than half of them. */
async function readFun({ char, charData, chatLog, replies, marks, profileId, key = '', chat = ctx().chat || [] }) {
    const { ids } = funReadPick(replies, marks, chat);
    if (!ids.length) return null;
    const system = withCustom([
        'You judge ONE thing: how much fun the bot\'s replies are to play with. You are a jaded roleplayer who has read thousands of bot replies. Correct, polite, well-written and in character is the MINIMUM, not fun.',
        CHAT_CONTEXT_RULE,
        'For each listed BOT reply, first write "expected": what any stock bot of this character type would do at that moment (a few words). Then compare the reply with it and give "level":',
        '- "flat": it is that expected reply, or it stalls, only agrees, explains feelings, or leaves {{user}} nothing to do.',
        '- "plain": fine, but ten other characters could have said it. THIS IS THE DEFAULT. When you hesitate, choose it.',
        '- "lively": one concrete thing here is specific to this character AND changes the scene or makes you want to answer.',
        '- "great": you did not see it coming, yet it could only be this character. Rare.',
        'SWAP TEST for "lively" and "great": put another character of the same type in. If the line still works, it is "plain".',
        'Quiet scenes can be great and loud ones flat: judge the surprise and the pull, not the amount of drama, length or pretty wording. If the creator\'s direction says the bot is soothing or quiet, judge within that.',
        '"lively" and "great" need "quote": the exact words of THAT reply that earn it, copied. Without a real quote they count as "plain".',
        'Marks and scores by the creator are ground truth: a BORING reply is "flat". Use replies marked GOOD and the creator\'s fun style as the yardstick for what this creator enjoys.',
        '"why": one plain, blunt Korean sentence. No praise padding, no hedging.',
        '"weak": one Korean sentence, the main thing about THIS character or scene that makes this chat dull (or "" if nothing). "strong": one Korean sentence, the best thing really there (or "" if nothing stands out; do not invent one).',
        STOCK_RULE,
        NO_SHIP_RULE,
        'JSON only, no fences: {"replies": [{"n": <message number>, "expected": "", "level": "flat"|"plain"|"lively"|"great", "quote": "", "why": ""}], "weak": "", "strong": ""}',
    ].filter(Boolean).join('\n'), 'eval');
    const prompt = [
        botTypeGuide(charData), caehGuide(charData), funStyleBlock({ samples: true }), funTasteBlock(charData, key),
        `[Character card (for context)]\n${truncate(collectCard(char), 5000)}`,
        `[Chat log]\n${chatLog}`,
        marksPromptBlock(marks),
        `[Judge these BOT replies, every one]\n${ids.map(n => `#${n}`).join(', ')}`,
        'Now output the JSON.',
    ].filter(Boolean).join('\n\n');
    const data = await requestJson({ system, prompt, profileId, maxTokens: Math.min(14000, 4000 + ids.length * 260), label: '🎭 답장마다 뻔한지 보는 중…', expect: ['replies'] });
    const rows = checkFunRows(data?.replies, new Map(ids.map(n => [n, replies.get(n)])), marks);
    if (rows.length * 2 < ids.length) throw new Error('재미를 읽은 답장이 절반도 안 돼요');
    return { rows, weak: isStockNote(data?.weak) ? '' : truncate(String(data?.weak || ''), 240), strong: truncate(String(data?.strong || ''), 240) };
}

// --- the verdict in words ---

const FUN_WORDS = /재미|재밌|재밋|흥미|몰입|지루|지겨|노잼|꿀잼|유쾌|즐겁|즐거/;

/** The AI's summary without its opinion on fun (that verdict comes from the score) and without the stock notes. */
function dropFunTalk(text) {
    return String(text || '').split(/(?<=[.!?。])\s+|\n+/).filter(x => x.trim() && !FUN_WORDS.test(x) && !isStockNote(x)).join(' ');
}

const funWord = (fun) => (fun < FUN_LOW ? '재미없어요' : fun < FUN_GOOD ? '재미는 평범해요' : '재밌어요');

/** One sentence that always agrees with the numbers. */
function verdictLine({ char, fun, unsure = false }) {
    const c = char === null || char === undefined ? '' : char >= 75 ? '캐릭터는 잘 지켜요' : char >= 50 ? '캐릭터가 자주 흔들려요' : '캐릭터가 많이 달라요';
    const f = fun === null || fun === undefined ? '' : unsure && fun >= FUN_LOW ? '재미는 아직 몰라요' : funWord(fun);
    return [c, f].filter(Boolean).join('. ') + (c || f ? '.' : '');
}

// --- the creator's own score ---

/** Puts the creator's score (0-10) into a result, or takes it out (null). The AI's numbers stay in result.ai. */
function applyMyFun(result, my) {
    const ai = result.ai || { overall: result.overall, fun: result.fun ?? null, parts: result.parts || null };
    const out = { ...result, overall: ai.overall, fun: ai.fun ?? undefined, ...(ai.parts ? { parts: ai.parts } : {}) };
    delete out.ai; delete out.my_fun;
    if (!my) return out;
    const fun = Math.max(0, Math.min(10, Math.round(Number(my.score) || 0))) * 10;
    const parts = ai.parts ? combineTotal({ ...ai.parts, fun }) : null;
    return { ...out, ai, my_fun: { score: fun / 10, note: String(my.note || '') }, fun, ...(parts ? { parts, overall: parts.score ?? ai.overall } : {}) };
}

/** Same kind of number on both sides: the creator's scores only when both results have one, else the AI's. */
function fairPair(now, prev, key) {
    const both = now?.my_fun && prev?.my_fun;
    const of = (r) => (both || !r?.ai ? r?.[key] : r.ai[key]);
    return [of(now), of(prev)];
}

const canRateFun = (entry) => entry?.mode === 'chat' && (!Array.isArray(entry.result?.criteria) || isStrictMethod(entry.result.method));

/** Saves (or with null removes) the creator's score for one evaluation. */
async function saveMyFun(entry, my) {
    if (running) { toastr.warning('다른 작업이 진행 중이에요. 끝난 뒤에 저장해 주세요.'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
    const cd = await loadCharData(char);
    const e = arr(cd.history).find(x => x.time === entry.time && x.chatId === entry.chatId);
    if (!e) { toastr.warning('이 평가 기록을 찾지 못했어요. 기록이 지워졌을 수 있어요.'); return; }
    e.result = applyMyFun(e.result, my);
    const key = e.funKey || `t${e.time}`;
    const rest = arr(cd.funRatings).filter(x => x.key !== key);
    const aiFun = e.result.ai?.fun;
    cd.funRatings = my ? [{ key, time: Date.now(), score: e.result.my_fun.score, note: e.result.my_fun.note, ...(Number.isFinite(aiFun) ? { ai: aiFun } : {}), samples: arr(e.funSamples) }, ...rest].slice(0, 12) : rest;
    const row = arr(cd.langRuns?.items).find(x => x.chatId === e.chatId);
    if (row && !e.range && arr(cd.history).find(x => x.chatId === e.chatId) === e) Object.assign(row, { overall: e.result.overall, fun: e.result.fun ?? null });
    if (await saveCharData(char, cd) === false) return;
    if (getCurrentCharacter()?.avatar !== char.avatar) return;
    renderResult(e, ...comparablePrev(cd.history, e));
    renderHistory(cd.history);
    if (row) renderLangResults(cd);
    toastr.success(my ? `내 재미 점수 ${e.result.my_fun.score * 10}점을 반영했어요` : '내 재미 점수를 지웠어요');
}

function myFunHtml(entry) {
    if (!canRateFun(entry)) return '';
    const my = entry.result.my_fun;
    const v = my ? my.score : 5;
    return foldCard('star', '내 재미 점수', my ? `${my.score * 10}점` : '직접 매기기', `
        <p class="bt-desc">${my ? `지금 <b>${my.score * 10}점</b>으로 계산했어요. AI가 준 재미 점수는 ${scoreText(entry.result.ai?.fun)}예요.` : 'AI 점수가 내 느낌과 다르면 직접 매겨 주세요. 이 점수가 재미 점수가 되고, 다음 평가 때 AI가 참고해요.'}</p>
        <div class="bt-myfun-row"><span>노잼</span><input type="range" class="bt-range" id="bt_myfun_range" min="0" max="100" step="10" value="${v * 10}" style="--bt-range:${v * 10}%" aria-label="내 재미 점수 0에서 100"><span>꿀잼</span><output id="bt_myfun_out">${v * 10}점</output></div>
        <input type="text" class="bt-input" id="bt_myfun_note" maxlength="200" aria-label="이유 한 줄" placeholder="이유 한 줄 (선택) 예) 자꾸 다정하게만 대답해서 심심함" value="${escapeHtml(my?.note || '')}">
        <div class="bt-actions"><button type="button" class="bt-btn bt-btn-primary" id="bt_myfun_save">${ico('check')}<span>${my ? '점수 바꾸기' : '내 점수로 반영'}</span></button>${my ? `<button type="button" class="bt-btn" id="bt_myfun_clear">${ico('xmark')}<span>내 점수 지우기</span></button>` : ''}</div>`, 'bt-myfun');
}

function bindMyFun(entry) {
    const range = $id('myfun_range');
    if (!range) return;
    range.addEventListener('input', () => { $id('myfun_out').textContent = `${range.value}점`; range.style.setProperty('--bt-range', `${range.value}%`); });
    $id('myfun_save').addEventListener('click', () => saveMyFun(entry, { score: Number(range.value) / 10, note: $id('myfun_note').value.trim() }));
    $id('myfun_clear')?.addEventListener('click', () => saveMyFun(entry, null));
}

/** One line per reply: number, level, the quote that earned it, why. */
function funRowsHtml(rows, chatId) {
    const goto = (n) => `<button type="button" class="bt-linkbtn bt-gotomsg" data-mes="${n}" data-chat="${escapeHtml(chatId || '')}" title="채팅에서 이 메시지로 이동">#${n}</button>`;
    return arr(rows).map(x => `<div class="bt-funrow ${x.level}"><div class="bt-funrow-head">${goto(x.n)}<b>${FUN_LEVEL[x.level].label}</b>${x.mine ? '<small>내 노잼 표시</small>' : ''}</div>${x.quote ? `<blockquote class="bt-quote">${escapeHtml(x.quote)}</blockquote>` : ''}${x.why && !x.unproven ? `<p>${escapeHtml(x.why)}</p>` : x.unproven ? '<p>재밌다는 근거 대사를 답장에서 찾지 못해서 무난함으로 뒀어요.</p>' : ''}</div>`).join('');
}

/** How the fun score was made, and each reply's level. */
function funReadHtml(entry) {
    const r = entry.result;
    const f = r.fun_info;
    if (!f) return '';
    const rows = arr(r.fun_read?.rows);
    const why = [
        f.cap === 'dull' ? `답장 ${f.replies}개 중 ${f.dull}개를 노잼으로 표시해서 최고점이 내려갔어요.` : '',
        f.cap === 'unsure' && f.read !== null ? `재미 기준 ${f.total}개 중 ${f.judged}개만 확인해서 ${FUN_UNSURE_CAP}점까지만 줬어요. 대화를 더 길게 해 보세요.` : '',
        f.read === null ? (entry.mode === 'card' ? '카드만 봐서는 재미를 알 수 없어요. 그래서 총점에 넣지 않았어요.' : `답장마다 보는 데 실패해서 ${FUN_UNSURE_CAP}점까지만 줬어요. 다시 평가해 보세요.`) : '',
    ].filter(Boolean);
    return `<details class="bt-card bt-fold-card bt-funread"><summary>${ico('masks-theater')}<span>재미 점수 근거</span><small>${rows.length ? `답장 ${rows.length}개` : ''}</small>${ico('chevron-down')}</summary>
        ${f.read !== null ? `<p class="bt-note">답장 평균 ${f.read}점${f.check !== null && f.check < 100 ? `에서 재미 기준 감점 ${Math.round((100 - f.check) * FUN_FAULT_SHARE)}점을 뺐어요` : '이에요'}. 무난한 답장은 50점이에요.${r.my_fun ? ' 지금 재미 점수는 내가 매긴 점수예요.' : ''}</p>` : ''}
        ${why.map(x => `<p class="bt-note bt-cmp-warn">${ico('circle-info')} ${escapeHtml(x)}</p>`).join('')}
        ${funRowsHtml(rows, entry.chatId)}
    </details>`;
}
