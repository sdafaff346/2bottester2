// ---------------------------------------------------------------------------
// v4.16.0 엄격한 채점: a pass must be proven like a deduction is.
// - canon passes need a quote that really is in a bot reply
// - passes get a second, strict look (the counterpart of recheckFails, which can only soften)
// - the total leans on the character criteria and cannot rise far above the voice score (v4.21.0: with fun, see 21-fun-score.js)
// ---------------------------------------------------------------------------

/** Results with another method are never compared: the same chat scores lower here than before v4.16.0, and lower with the pass re-check than without. */
const critMethod = (subq, passChecked, funRead) => `strict2-full${subq ? '-subq' : ''}${passChecked ? '-passcheck' : ''}${funRead ? '-fun' : ''}`;
const isStrictMethod = (m) => String(m || '').startsWith('strict2');

/** The re-checks see the whole card (v4.31.0; the first 5,000 characters before), so a new fix never repeats what stands further down. */
const RECHECK_CARD_CHARS = 30000;
const CRIT_VOICE_GROUP = '말투·어휘';
const VOICE_CAP_ROOM = 30;
const VOICE_GAP_MIN = 20;

/** Total score from the verdicts and the fun score (null = fun does not count), see combineTotal. */
function critOverall(items, verdicts, fun = null) {
    const char = critScore(items, verdicts, x => CRIT_GROUPS_CANON.includes(x.group));
    const play = critScore(items, verdicts, x => !CRIT_GROUPS_CANON.includes(x.group) && x.group !== CRIT_FUN_GROUP);
    const voice = critScore(items, verdicts, x => x.group === CRIT_VOICE_GROUP);
    return combineTotal({ char, play, voice, fun });
}

/** Message number → text of the bot replies whose numbers are in the graded log. */
function botReplyTexts(validMsgs) {
    const all = ctx().chat || []; // not arr(): message numbers are positions in the full list
    return new Map([...validMsgs].filter(n => all[n] && !all[n].is_user && typeof all[n].mes === 'string').map(n => [n, all[n].mes]));
}

/**
 * Number of the bot reply that contains the quote, or null. "…", line breaks and {{user}} may split a quote; every
 * piece has to be real. When the AI wrote a comment around the quote, the part in quotation marks is enough.
 */
function quoteInReplies(quote, replies) {
    const list = [...replies].map(([n, text]) => [n, quoteKey(text)]);
    const find = (q) => {
        const parts = q.split(/\{\{(?:user|char)\}\}|…|\.{3,}|\n|\s\/\s/).map(quoteKey).filter(Boolean);
        const long = parts.filter(p => p.length >= 4);
        const at = (long.length ? long : parts).map(p => list.find(([, key]) => key.includes(p))?.[0]);
        return at.length && at.every(n => n !== undefined) ? at[0] : null;
    };
    const text = String(quote || '');
    const inner = [...text.matchAll(/“([^”]+)”|"([^"]+)"|「([^」]+)」|『([^』]+)』/g)].map(m => m[1] || m[2] || m[3] || m[4]);
    for (const q of [text, ...inner]) {
        const n = find(q);
        if (n !== null) return n;
    }
    return null;
}

/** A canon pass whose quote is missing or not in any bot reply is at best "partial" until the strict check proves it. */
function verifyPasses(items, raw, replies) {
    if (!raw) return raw;
    const canon = new Set(items.filter(it => CRIT_GROUPS_CANON.includes(it.group)).map(it => String(it.id)));
    const criteria = arr(raw.criteria).map(c => {
        if (c?.verdict !== 'pass' || !canon.has(String(c.id))) return c;
        const n = quoteInReplies(c.evidence, replies);
        return n === null ? { ...c, verdict: 'partial', unproven: true } : { ...c, evidence_msg: n };
    });
    return { ...raw, criteria };
}

/** Applies the strict check's rulings. A lower verdict needs a real quote, or "absent" (then "partial" at most). */
function applyPassRulings(raw, rechecks, replies, goodMsgs = new Set()) {
    const rulings = new Map(arr(rechecks).filter(r => r && r.id).map(r => [String(r.id), r]));
    const criteria = arr(raw.criteria).map(c => {
        const r = rulings.get(String(c?.id));
        if (!c || !r || !(c.verdict === 'pass' || c.unproven)) return c;
        const at = quoteInReplies(r.quote, replies);
        if (r.decision === 'keep') {
            if (!c.unproven || at === null) return c;
            return { ...c, unproven: false, verdict: 'pass', evidence: String(r.quote), evidence_msg: at };
        }
        const absent = r.absent === true;
        if (r.decision !== 'lower' || !String(r.reason || '').trim() || (at === null && !absent) || (at !== null && goodMsgs.has(at))) return c;
        return {
            ...c, unproven: false, verdict: r.verdict === 'fail' && at !== null ? 'fail' : 'partial', strict_note: String(r.reason),
            evidence: at === null ? '' : String(r.quote), evidence_msg: at,
            cause: String(r.cause || r.reason), fix_where: String(r.fix_where || ''), fix_before: String(r.fix_before || ''), fix_paste: String(r.fix_paste || ''), fix_note: String(r.fix_note || ''),
        };
    });
    return { ...raw, criteria };
}

/** Both re-checks started from `first`: what the pass check changed is put into the result of the other one. */
function joinRechecks(first, low, high) {
    if (!low || !high) return low || high || first;
    const before = new Map(arr(first.criteria).map(c => [String(c?.id), c]));
    const changed = new Map(arr(high.criteria).filter(c => c && c !== before.get(String(c.id))).map(c => [String(c.id), c]));
    return { ...low, criteria: arr(low.criteria).map(c => changed.get(String(c?.id)) || c) };
}

/** Second look at every character / fun pass by a reviewer whose only job is to catch undeserved passes. */
async function recheckPasses(items, raw, { char, charData, chatLog, replies, profileId, marks = [], voiceBlock = '', refBlock = '' }) {
    const byId = Object.fromEntries(items.map(it => [String(it.id), it]));
    const todo = arr(raw?.criteria).filter(c => c && byId[String(c.id)] && (c.verdict === 'pass' || c.unproven) && !c.overturned
        && (CRIT_GROUPS_CANON.includes(byId[String(c.id)].group) || byId[String(c.id)].group === CRIT_FUN_GROUP));
    if (!todo.length || !replies.size) return raw;
    const system = withCustom([
        'You are a strict second reviewer of a roleplay-bot grading. Another reviewer marked the criteria below as "pass" (or could not prove it). Your only job is to catch UNDESERVED passes.',
        CHAT_CONTEXT_RULE,
        'Read every BOT reply against each criterion, not just the quoted one. Lower a pass when ANY of these is true:',
        '- another reply where the criterion applied slips: wrong first person, address, speech level, ending, tic, or an attitude this character would not have;',
        '- the behavior shows only once or weakly although several replies called for it;',
        '- the reply is generic: any polite, pleasant bot could have said it, and nothing in it is this character\'s own way of speaking or reacting;',
        '- the quoted line does not actually show what the criterion asks.',
        'Keep the pass when the bot really did it throughout. Do not invent problems, and do not lower for a situation that never came up.',
        'Proof is required. "keep": "quote" = the bot line that proves it. "lower": "quote" = the bot line that shows the slip, copied word for word; when the problem is that something is missing everywhere, set "absent": true and leave "quote" empty. A ruling without a real quote (or "absent") is ignored.',
        'When you lower: "verdict" = "partial" (sometimes or weakly) or "fail" (clearly broken), "reason" = one short natural Korean sentence, "cause" = what in the card causes it or is missing (Korean), and a ready-to-paste fix in "fix_paste" with "fix_where" (field), "fix_before" (the sentence now in that field that it replaces, copied word for word, or "") and "fix_note" (one Korean line). ',
        'KEEP IT SHORT: "rechecks" holds only the ones you lower, and the ones whose first reviewer gave no real quote. Every other pass you looked at and keep goes into "kept" as its id alone, with nothing else.',
        pasteLangRule(charData),
        NO_SHIP_RULE,
        STOCK_RULE,
        'JSON only, no fences:',
        '{"rechecks": [{"id": "", "decision": "keep"|"lower", "verdict": "pass"|"partial"|"fail", "quote": "", "absent": false, "reason": "", "cause": "", "fix_where": "description|personality|scenario|first_mes|mes_example|system_prompt|post_history|char_note|lorebook", "fix_before": "", "fix_paste": "", "fix_note": ""}], "kept": ["<id>"]}',
    ].filter(Boolean).join('\n'), 'eval');
    const block = todo.map(c => {
        const it = byId[String(c.id)];
        return `- [${it.id}] (${it.group}) ${it.check || it.text}${it.check ? ` (한국어: ${it.text})` : ''}${it.quote ? `\n    source: ${it.quote}` : ''}\n    ${c.unproven ? 'first reviewer said pass but gave no real quote' : `evidence for the pass: ${truncate(String(c.evidence || '(none)'), 200)}`}`;
    }).join('\n');
    const prompt = [
        String(charData?.authorNote || '').trim() ? `[Creator's note — intentional AU / setting changes]\n${charData.authorNote}` : '',
        timePointBlock(charData),
        caehGuide(charData),
        refBlock,
        voiceBlock,
        `[Character card (for context, not proof)]\n${truncate(collectCard(char), RECHECK_CARD_CHARS)}`,
        `[Chat log]\n${chatLog}`,
        marksPromptBlock(marks),
        `[Passes to re-check]\n${block}`,
        'Now output the JSON.',
    ].filter(Boolean).join('\n\n');
    const data = await requestJson({ system, prompt, profileId, maxTokens: Math.min(16000, 4000 + todo.length * 300), label: '🔬 통과한 기준 엄격하게 다시 보는 중…', expect: ['rechecks', 'kept'] });
    return applyPassRulings(raw, data?.rechecks, replies, new Set(arr(marks).filter(m => m.kind === 'good').map(m => m.idx)));
}

/** The voice sheet from 말투·성격 검증, as the yardstick for voice and personality criteria. */
function voiceEvalBlock(charData, chatLog, testLang = '') {
    const lang = chatLangOf(String(chatLog || ''));
    const v = { ko: 'ko_official', ja: 'ja', zh: 'zh', en: 'en_us' }[lang] || 'ja';
    const parts = buildVoiceProfiles(charData).slice(0, 4).map(({ who, p }) => {
        const prof = p?.profile || {};
        const speech = testLang ? null : prof.speech?.[v] || prof.speech?.ja || prof.speech?.zh; // a language test already brings its own sheet
        const c = prof.personality?.canon || {};
        const traits = { core_traits: c.core_traits, emotional_expression: c.emotional_expression, behaviors: c.behaviors };
        const hasTraits = Object.values(traits).some(x => (Array.isArray(x) ? x.length : x));
        return speech || hasTraits ? `${who ? `${who}: ` : ''}${speech ? `speech ${truncate(JSON.stringify(speech), 1500)}` : ''}${hasTraits ? `\npersonality ${truncate(JSON.stringify(traits), 1000)}` : ''}` : '';
    }).filter(Boolean);
    return parts.length ? `[Voice sheet — yardstick for voice and personality criteria. The creator's direction and the reference win over it. A criterion only this sheet supports has canon_basis "creator".]\n${parts.join('\n')}` : '';
}

/** Compares this chat's voice score with the newest 말투·성격 검증; null when they roughly agree or there is none. */
function voiceGap(charData, chatVoice) {
    if (chatVoice === null || chatVoice === undefined) return null;
    const last = Object.values(charData?.voiceResults || {}).flatMap(arr).sort((a, b) => (b.time || 0) - (a.time || 0))[0];
    const scores = arr(last?.result?.speech).map(x => x.score).filter(x => x !== null && x !== undefined && x !== '' && Number.isFinite(Number(x))).map(Number);
    if (!scores.length) return null;
    const check = Math.round(scores.reduce((t, x) => t + x, 0) / scores.length);
    return Math.abs(check - chatVoice) >= VOICE_GAP_MIN ? { check, chat: chatVoice, time: last.time } : null;
}

/** How the total was made, and what kept it down or left it thin. */
/** warnOnly: true = only the warnings, false = only the plain notes, left out = all of them. */
function strictScoreNotes(entry, warnOnly) {
    const r = entry.result || {};
    if (!Array.isArray(r.criteria)) return '';
    const note = (icon, text, warn = false) => (warnOnly === undefined || warnOnly === warn ? `<p class="bt-note bt-cmp-note${warn ? ' bt-cmp-warn' : ''}">${ico(icon)} ${text}</p>` : '');
    if (!isStrictMethod(r.method)) return note('clock-rotate-left', '예전 채점 방식으로 매긴 점수예요. 지금 방식보다 후하게 나와서 새 점수와 비교할 수 없어요.', true);
    const p = r.parts || {};
    const out = [];
    if (p.char === null) out.push(note('triangle-exclamation', '캐릭터 기준을 하나도 확인하지 못했어요. 이 점수는 공통 규칙만의 점수라 캐릭터다움을 뜻하지 않아요.', true));
    else out.push(note('calculator', `캐릭터 ${p.char}점(60%)${p.fun !== null && p.fun !== undefined ? ` · 재미 ${p.fun}점(30%)` : ''}${p.play !== null && p.play !== undefined ? ` · 공통 규칙 ${p.play}점(10%)` : ''}${p.capped ? ` → 말투가 ${p.voice}점이라 총점을 ${p.voice + VOICE_CAP_ROOM}점까지만 줬어요` : p.funCapped ? ` → 재미가 ${FUN_LOW}점보다 낮아서 총점을 ${FUN_LOW_TOTAL}점까지만 줬어요` : ''}`));
    if (p.char !== null && p.voice === null && r.criteria.some(x => x.group === CRIT_VOICE_GROUP)) out.push(note('triangle-exclamation', '말투 기준을 하나도 채점하지 못해서 이 점수에는 말투가 안 들어갔어요. 점수가 높아도 말투가 좋다는 뜻은 아니에요.', true));
    const dropped = r.criteria.filter(x => x.canon_was && x.verdict === 'na').length;
    if (dropped) out.push(note('book-open', `원작 근거를 못 찾아 점수에서 빠진 기준 ${dropped}개`));
    const u = r.refUse;
    if (u) out.push(note('book-open', `원작 자료가 ${Number(u.chars).toLocaleString()}자로 길어서, ${u.unread ? '자료 곳곳에서 뽑은 부분' : '끝까지 읽어 둔 정리'}과 함께 이 채점에 맞는 원문 ${Number(u.passages)}곳을 읽고 채점했어요${u.quotes ? `(기준의 근거 문장이 있는 곳 ${Number(u.quotes)}개 포함)` : ''}.`));
    if (u?.unread) out.push(note('triangle-exclamation', `원작 자료에 아직 끝까지 안 읽은 부분이 있어요. 준비 탭 → 평가 기준에서 기준표를 다시 만들면 끝까지 읽어요(AI ${Number(u.unread) + 1}번).`, true));
    const lowered = r.criteria.filter(x => x.strict_note).length;
    if (lowered) out.push(note('magnifying-glass', `엄격한 재확인에서 통과가 취소된 기준 ${lowered}개`));
    if (r.fail_check === 'failed') out.push(note('triangle-exclamation', '감점을 다시 확인하는 데 실패했어요. 대화 상황과 안 맞는 감점이 남아 있을 수 있어요. 다시 평가해 보세요.', true));
    if (r.pass_check === 'failed') out.push(note('triangle-exclamation', '통과한 기준을 다시 보는 데 실패해서 점수가 후할 수 있어요. 다시 평가해 보세요.', true));
    else if (r.pass_check === 'off') out.push(note('circle-info', '“통과 엄격하게 다시 보기”가 꺼져 있어서 점수가 후할 수 있어요.'));
    const g = r.voice_gap;
    if (g) out.push(note('scale-unbalanced', `말투·성격 검증의 말투 점수는 ${Number(g.check)}점(${escapeHtml(new Date(g.time).toLocaleDateString())}), 이 채팅의 말투 점수는 ${Number(g.chat)}점이에요. 차이가 커서 둘 다 펼쳐 보는 게 좋아요. 검증한 뒤 카드를 고쳤다면 다시 검증해 주세요.`, true));
    return out.join('');
}
