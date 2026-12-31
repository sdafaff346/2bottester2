// ---------------------------------------------------------------------------
// Evaluator
// ---------------------------------------------------------------------------

const EVAL_CATEGORIES = ['말투·어휘', '성격·가치관', '원작 설정·세계관', '인간관계', '행동·반응 패턴', '재미·몰입'];
const KIND_EVAL_CATEGORIES = {
    multi: ['캐릭터 구분'],
    sim: ['세계·시스템 일관성', '상태 추적'],
    rpg: ['규칙·판정', '수치 일관성'],
};
function evalCategories(kind) {
    return [...EVAL_CATEGORIES, ...arr(KIND_EVAL_CATEGORIES[kind])];
}

/** Depth of unclosed {}/[] outside of strings — > 0 means the output was cut off. */
function jsonOpenDepth(t) {
    let depth = 0, inStr = false, esc = false;
    for (const ch of t) {
        if (inStr) {
            if (esc) esc = false;
            else if (ch === '\\') esc = true;
            else if (ch === '"') inStr = false;
            continue;
        }
        if (ch === '"') inStr = true;
        else if (ch === '{' || ch === '[') depth++;
        else if (ch === '}' || ch === ']') depth--;
    }
    return { depth, inStr };
}

/**
 * Tolerant JSON extraction from LLM output: strips reasoning / code fences / chatter,
 * then repairs unescaped quotes & newlines, trailing commas, comments and cut-off output.
 * Sets `__truncated` on the result when the model stopped mid-JSON.
 */
function parseJsonLoose(text, opener = '{') {
    const closer = opener === '{' ? '}' : ']';
    let t = stripReasoning(String(text ?? ''))
        .replace(/^﻿/, '')
        .replace(/```[a-zA-Z]*\s*/g, '')
        .trim();
    const a = t.indexOf(opener);
    if (a === -1) throw new Error('JSON을 찾을 수 없음');
    t = t.slice(a);
    const b = t.lastIndexOf(closer);
    const { depth, inStr } = jsonOpenDepth(t);
    const truncated = depth > 0 || inStr || b === -1;
    const candidates = truncated ? [t] : [t.slice(0, b + 1), t];
    const check = (v) => {
        if (opener === '{' ? (v && typeof v === 'object' && !Array.isArray(v)) : Array.isArray(v)) return v;
        throw new Error('형식 불일치');
    };
    // v4.11.1: a complete answer followed by a note that has its own braces ("{...} 참고: {x}") — take the first
    // whole value as it is (no repair, so a value cut short by a stray quote is never accepted here)
    const first = firstJsonEnd(t);
    if (first > 0) { try { return check(JSON.parse(t.slice(0, first + 1))); } catch { /* below */ } }
    for (const c of candidates) {
        try { return check(JSON.parse(c)); } catch { /* next */ }
        for (const variant of [c, escapeStrayQuotes(c)]) {
            try {
                const v = check(JSON.parse(jsonrepair(variant)));
                if (truncated && opener === '{') Object.defineProperty(v, '__truncated', { value: true, enumerable: false });
                return v;
            } catch { /* next */ }
        }
    }
    throw new Error('JSON 파싱 실패');
}

/** Index of the bracket that closes the value `t` starts with, or -1. */
function firstJsonEnd(t) {
    let depth = 0, inStr = false, esc = false;
    for (let i = 0; i < t.length; i++) {
        const ch = t[i];
        if (inStr) {
            if (esc) esc = false;
            else if (ch === '\\') esc = true;
            else if (ch === '"') inStr = false;
            continue;
        }
        if (ch === '"') inStr = true;
        else if (ch === '{' || ch === '[') depth++;
        else if ((ch === '}' || ch === ']') && --depth === 0) return i;
    }
    return -1;
}

/**
 * LLMs often write unescaped " inside strings (e.g. "그가 "선배"라고 했다").
 * Treat a quote as closing only if what follows looks like JSON structure; otherwise escape it.
 * Also escapes raw newlines/tabs inside strings.
 * v4.16.1: full-width punctuation between values ("a"： "b"， …) becomes ASCII, and inside an object a comma ends
 * the string only when a key follows, so two quoted lines in one value ("evidence": "「…」", "…") stay together.
 */
function escapeStrayQuotes(t) {
    const wide = { '，': ',', '、': ',', '：': ':' };
    const open = [];
    let isValue = false; // the current string is the value of an object key
    let out = '';
    let inStr = false;
    let esc = false;
    for (let i = 0; i < t.length; i++) {
        const ch = t[i];
        if (!inStr) {
            if (wide[ch]) { out += wide[ch]; isValue = wide[ch] === ':'; continue; }
            if (ch === '{' || ch === '[') { open.push(ch); isValue = false; }
            else if (ch === '}' || ch === ']') { open.pop(); isValue = false; }
            else if (ch === ':') isValue = true;
            else if (ch === ',') isValue = false;
            if (ch === '/' && t[i + 1] === '/') { // strip // comments outside strings
                while (i < t.length && t[i] !== '\n') i++;
                out += '\n';
                continue;
            }
            if (ch === '"') inStr = true;
            out += ch;
            continue;
        }
        if (esc) { esc = false; out += ch; continue; }
        if (ch === '\\') { esc = true; out += ch; continue; }
        if (ch === '\n') { out += '\\n'; continue; }
        if (ch === '\r') continue;
        if (ch === '\t') { out += '\\t'; continue; }
        if (ch === '"') {
            const nextRe = /\s*(.)/sy;
            nextRe.lastIndex = i + 1;
            const m = nextRe.exec(t);
            const next = wide[m?.[1]] || m?.[1] || '';
            let closes = next === '' || next === '}' || next === ']';
            if (next === ',' || next === ':') {
                const afterRe = /\s*[,:，、：]\s*(.?)/sy;
                afterRe.lastIndex = i + 1;
                const a2 = afterRe.exec(t);
                const after = a2 ? a2[1] : '';
                closes = after === '' || /["{\[\]}\d\-tfn]/.test(after);
                if (closes && after === '"' && next === ',' && isValue && open.at(-1) === '{') {
                    const keyRe = /"[^"\n]{0,80}(?:"\s*[:：]|$)/y; // "$": the answer was cut off inside the next key
                    keyRe.lastIndex = afterRe.lastIndex - 1;
                    closes = keyRe.test(t);
                }
            }
            if (closes) { inStr = false; out += ch; } else { out += '\\"'; }
            continue;
        }
        out += ch;
    }
    return out;
}

/**
 * Calls the LLM for JSON. If the reply still can't be parsed, asks the model once
 * to rewrite its own reply as valid JSON. Throws an Error with `.raw` on failure.
 */
/** True when a parsed answer has none of the keys the caller needs (or nothing at all). */
function jsonLacks(data, expect) {
    if (!data || typeof data !== 'object') return true;
    const keys = Object.keys(data);
    if (!keys.length) return true;
    if (!expect?.length) return false;
    return !expect.some(k => data[k] !== undefined && data[k] !== null && data[k] !== '');
}

async function requestJson(opts) {
    const data = await requestJsonOnce(opts);
    if (!jsonLacks(data, opts.expect)) return data;
    console.warn(LOG, 'answer had no usable content, asking once more:', opts.label, data);
    const again = await requestJsonOnce({ ...opts, label: `${opts.label || '🤖 AI 응답 대기 중…'} (다시 요청)` });
    if (!jsonLacks(again, opts.expect)) return again;
    throw new Error('AI 답에 결과 내용이 없어요. 평가용 연결을 다른 모델로 바꾸거나 최대 토큰을 늘린 뒤 다시 해 주세요.');
}

async function requestJsonOnce({ system, prompt, profileId = '', maxTokens = 4000, label = '🤖 AI 응답 대기 중…', quietTruncation = false }) {
    let raw = await withTimer(label, callLLM({ system, prompt, profileId, maxTokens }));
    if (jsonCutOff(raw)) {
        console.warn(LOG, 'answer was cut off — asking the model to continue');
        raw = await continueIfCut(raw, { system, prompt, profileId, maxTokens, isCut: jsonCutOff, label });
    }
    try {
        const data = personaToMacroDeep(parseJsonLoose(raw));
        if (data.__truncated && !quietTruncation) toastr.warning('결과가 길어서 끝부분이 잘렸어요. 설정에서 최대 토큰을 늘리면 전부 나와요.');
        return data;
    } catch (e) {
        console.warn(LOG, 'JSON parse failed, asking model to repair. raw:', raw);
    }
    const fixed = await withTimer('🧩 결과 형식 다시 맞추는 중…', callLLM({
        system: 'You convert text into strictly valid JSON. Output ONLY one JSON object. No markdown fences, no comments, no explanations. Escape every double quote inside strings. Keep all content and keys; close anything left unfinished.',
        prompt: `Rewrite the following as ONE valid JSON object:\n\n${raw}`,
        profileId,
        maxTokens,
    }));
    try {
        return personaToMacroDeep(parseJsonLoose(fixed));
    } catch {
        const err = new Error('결과를 JSON으로 읽지 못했어요');
        err.raw = raw;
        throw err;
    }
}


/** Why the last evaluation gave no score ('' = it did); shown in the language table. */
let lastEvalError = '';

async function runEvaluation({ useChat = true, messages = 0, twice = false, range = null, testLang = '', here = null } = {}) {
    lastEvalError = '';
    const sameChat = here || chatGuard(getCurrentCharacter());
    if (!await flushCardSaves(getCurrentCharacter())) {
        lastEvalError = '카드 저장이 확인되지 않았어요';
        setStatus('⏹ 카드 저장이 확인되지 않아서 평가하지 않았어요');
        return;
    }
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }

    const s = getSettings();
    const charData = await loadCharData(char);
    const loreRef = s.loreAsReference ? await loreReferenceText(char, 8000).catch(() => '') : '';
    if (!charData.refText?.trim() && !loreRef) {
        lastEvalError = '원작 자료가 없어요';
        toastr.warning('원작 자료가 없어요. 준비 탭의 “원작 자료”에서 링크를 불러오거나 내용을 붙여넣어 주세요. 연결된 로어북이 있으면 그것만으로도 평가할 수 있어요.');
        switchTab('source');
        showPagePart('source', 'src');
        return;
    }

    if (range && useChat) {
        const r = resolveEvalRange(range.from, range.to);
        if (r.error) { toastr.warning(r.error); return; }
        if (r.note) toastr.info(r.note);
        range = { from: r.from, to: r.to };
    } else range = null;
    if (useChat) {
        try { sameChat(); } catch { // the replies would be read from another chat
            lastEvalError = '다른 채팅으로 바뀌었어요';
            toastr.warning('그사이 다른 채팅으로 바뀌어서 평가하지 않았어요. 평가할 채팅을 열고 다시 눌러 주세요.');
            return;
        }
    }
    const evalLimit = Math.max(Number(messages) || 0, Number(s.evalMessages) || 20);
    const chatLog = useChat ? collectEvalChatLog(evalLimit, range) : '';
    const validMsgs = logMsgIds(chatLog);
    const chatId = ctx().getCurrentChatId?.() ?? '';
    // evaluating a language-test chat by hand: judge it in that language and fill its row in the table
    const langRow = useChat && chatId ? arr(charData.langRuns?.items).find(x => x.chatId === chatId && (!testLang || x.lang === testLang)) : null;
    if (langRow) testLang = langRow.lang;
    const marks = useChat ? marksForEval(charData, chatId, validMsgs) : [];
    // everything read from the chat and the card is taken now: another chat may be opened while the AI answers
    const chatNow = [...(ctx().chat || [])];
    const replies = useChat ? botReplyTexts(validMsgs) : new Map();
    const scriptKey = useChat ? hashText(evalUserLines(evalLimit, range).join('\n')) : '';
    const cardHash = cardHashNow(char);
    const funTexts = [...replies.values()];
    const funKey = funTexts.length ? hashText(funTexts.join('\n')) : '';
    if (useChat && !chatLog.trim()) {
        toastr.warning('평가할 대화가 없어요. 먼저 테스트를 돌리거나 “카드만 평가”를 눌러주세요.');
        return;
    }

    if (running) return; // pressed twice while the lines above were waiting
    running = true;
    updateRunState();
    setStatus('🔎 원작과 비교 평가 중… (시간이 좀 걸려요)');

    const system = [
        'You are a meticulous fandom expert and character-bot reviewer.',
        'Compare how a fan-made roleplay bot portrays a character against the ORIGINAL source material, and give actionable feedback to the bot creator.',
        'Judge ONLY against the provided reference material. If the reference does not cover something, do not invent canon — say the reference lacks it.',
        loreRef ? 'The linked lorebook is also reference material: it defines THIS bot\'s world, relationships and rules (it may contain deliberate AU changes that override the wiki). When the bot contradicts or ignores the lorebook, report it as an issue with category and say which entry.' : '',
        'Differences the creator explicitly marked as intentional (AU / 설정 변경) must NOT reduce the score; mention them as "의도된 변경" at most.',
        `Write every human-readable string in ${s.language}.`,
        'JSON rules: straight double quotes for keys/strings, escape any " inside strings as \\", no trailing commas, no comments. Keep lists short (max 12 issues, 10 card_suggestions).',
        'Respond with ONE JSON object only, no markdown fences, matching this shape:',
        '{',
        '  "overall": <integer 0-100, faithfulness to the original>,',
        '  "fun": <integer 0-100, how fun and immersive the bot is to roleplay with: scene hooks, vivid physical beats, humor/gags, tension and escalation, subtext, room for {{user}} to act>,',
        `  "categories": [ {"name": one of ${JSON.stringify(evalCategories(botKind(charData)))}, "score": <0-100>, "comment": "<1-2 sentences>"} ],`,
        botKind(charData) === 'single' ? '' : '  "per_character": [ {"name": "<character or key NPC>", "score": <0-100 faithful to their own canon and distinct>, "comment": "<1 sentence>"} ],',
        '  "summary": "<2-3 sentence overall verdict>",',
        '  "strengths": ["<what matches canon well>", ...],',
        '  "issues": [ {"severity": "high"|"medium"|"low", "category": "<category name>", "problem": "<what is off vs canon>", "evidence": "<short quote from the chat or card>", "canon": "<what the reference says>", "fix": "<concrete fix>"} ],',
        `  "card_suggestions": [ {"field": "description"|"personality"|"scenario"|"first_mes"|"mes_example"|"lorebook"|"system_prompt", "action": "add"|"edit"|"remove", "text": "<ready-to-paste sentence(s) for the card>", "reason": "<why>", ${FUN_IMPACT_DOC}} ],`,
        '  "missing_info": ["<important canon facts the card does not cover yet>", ...]',
        '}',
        'Scoring guide: 90+ = feels like the original character; 70-89 = mostly right with noticeable slips; 50-69 = recognizable but often off; <50 = largely a different character.',
        'Canon fixes must be written as PLAYABLE cues (how the trait shows up in a scene: a gesture, a line, a trigger) — not as wiki facts to memorize. Never propose a suggestion with fun_impact "-" unless the canon error is severe; say so in fun_note.',
        funGuard(charData),
        STOCK_RULE,
        pasteLangRule(charData),
        useChat
            ? 'Weigh the BOT messages in the test chat most heavily (actual behavior), and use the card to explain WHY problems happen.'
            : 'There is no chat log: evaluate the character card itself (how well it would reproduce the original).',
        useChat ? CHAT_CONTEXT_RULE : '',
        useChat ? MSG_NUMBER_RULE : '',
        marks.length ? 'The creator marked some replies (see [Creator\'s own judgments]). They are ground truth: never report a GOOD reply as a problem, and report every OUT OF CHARACTER reply as an issue.' : '',
    ].filter(Boolean).join('\n');

    const voiceBlock = voiceEvalBlock(charData, chatLog, useChat ? testLang : '');
    // every step (grading, both re-checks) reads this same block
    const cardText = collectCard(char);
    const focusNow = () => gradingFocus(charData, useChat ? chatLog : cardText);
    const refBlockNow = () => [
        charData.refText?.trim() ? `[Reference material: ${char.name}]\n${gradingRef(charData, char.name, refLimit(), focusNow())}` : '[No reference material — use the lorebook below as the reference]',
        loreRef ? `[Linked lorebooks — this bot\'s world settings]\n${loreRef}` : '',
    ].filter(Boolean).join('\n\n');
    let refBlock = refBlockNow();
    const promptNow = () => [
        refBlock,
        charData.authorNote ? `[Creator's note — intentional AU / setting changes (do not deduct)]\n${charData.authorNote}` : '',
        nsfwEvalBlock(charData),
        `[Character card]\n${cardText}`,
        useChat ? `[${range ? `Chat log — messages #${range.from} to #${range.to}` : `Test chat log (last ${evalLimit} messages)`}]\n${chatLog}` : '',
        marksPromptBlock(marks),
        useChat && testLang ? langEvalBlock(testLang, charData) : '',
        voiceBlock,
        'Now output the JSON evaluation.',
    ].filter(Boolean).join('\n\n');

    let prompt = promptNow();
    try {
        let result;
        try {
            if (s.evalMode !== 'classic') {
                if (!critItems(charData).some(x => x.src === 'canon' || x.src === 'custom')) {
                    await generateCriteria(char, charData, { silent: true }); // fills charData.criteria, and reads long material to the end
                    refBlock = refBlockNow();
                    prompt = promptNow();
                    toastr.info('평가 기준표를 처음 만들었어요. 이어서 이 기준으로 채점하는 중이에요. 준비 탭 → 평가 기준표에서 확인하고 고칠 수 있어요.', '봇 테스터', { timeOut: 9000 });
                }
                const items = critItems(charData);
                const subq = !!(s.subQuestions && useChat && items.some(x => arr(x.qs).length));
                const timeBlock = timePointBlock(charData);
                const sheetPrompt = prompt.replace('Now output the JSON evaluation.', `${timeBlock ? `${timeBlock}\n\n` : ''}[CRITERIA SHEET — grade every item]\n${criteriaPromptBlock(items, subq)}\n\nNow output the JSON.`);
                const canonPool = [String(charData.refText || ''), refBlock.startsWith('[No reference') ? '' : refBlock, String(loreRef || '')].join('\n').trim();
                const critSystem = withCustom(criteriaEvalSystem(charData, { useChat, loreRef, marks, subq, canonRef: !!canonPool, timed: !!timeBlock }), 'eval');
                const funOn = items.some(x => x.group === CRIT_FUN_GROUP);
                const grade = () => requestJsonComplete({ system: critSystem, prompt: sheetPrompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '📋 기준표로 채점 중…' });
                // v4.32.0: none of these needs another one's answer, so they go out together instead of one after another
                const [g1, g2, fun] = await together('📋 기준표로 채점 중…', [
                    grade,
                    twice || s.evalTwice ? grade : null, // the same transcript graded twice can differ: merge both so one harsh pass doesn't decide
                    useChat && funOn ? () => readFun({ char, charData, chatLog, replies, marks, profileId: s.evalProfile, key: funKey, chat: chatNow }) : null,
                ]);
                if (g1.e) throw g1.e;
                let raw = g1.v;
                const spoilRaw = arr(raw?.spoilers);
                const botMsgs = new Set(replies.keys());
                if (subq) raw = applySubQuestions(items, raw, botMsgs);
                let graded = 1;
                let twoRuns = null;
                if (g2.e) console.warn(LOG, 'second grading failed, keeping the first', g2.e);
                if (g2.v) {
                    spoilRaw.push(...arr(g2.v.spoilers));
                    const raw2 = subq ? applySubQuestions(items, g2.v, botMsgs) : g2.v;
                    graded = 2;
                    twoRuns = [raw, raw2];
                    raw = mergeCritAnswers(raw, raw2);
                }
                raw = applyCanonBasis(items, raw, canonPool);
                if (useChat) raw = verifyPasses(items, raw, replies);
                raw = applyCreatorMarks(items, raw, marks);
                let failCheck = s.failRecheck ? 'done' : 'off';
                let passCheck = s.passRecheck ? 'done' : 'off';
                if (useChat && (s.failRecheck || s.passRecheck)) {
                    // one looks only at deductions, the other only at passes: they never touch the same criterion
                    const first = raw;
                    const [low, high] = await together('⚖️ 감점과 통과 다시 확인 중…', [
                        s.failRecheck ? () => recheckFails(items, first, { char, charData, chatLog, profileId: s.evalProfile, marks, refBlock }) : null,
                        s.passRecheck ? () => recheckPasses(items, first, { char, charData, chatLog, replies, profileId: s.evalProfile, marks, voiceBlock, refBlock }) : null,
                    ]);
                    if (low.e) { failCheck = 'failed'; console.warn(LOG, 'fail re-check failed, keeping the grading as is', low.e); }
                    if (high.e) { passCheck = 'failed'; console.warn(LOG, 'pass re-check failed, keeping the grading as is', high.e); }
                    raw = joinRechecks(first, low.v, high.v);
                    raw = applyCanonBasis(items, raw, canonPool);
                    raw = applyCreatorMarks(items, raw, marks); // a re-check can never undo the creator's own marks
                }
                const funPool = useChat ? funReadPick(replies, marks, chatNow).pool : [];
                if (fun.e) console.warn(LOG, 'reading the replies for fun failed, the fun score is capped', fun.e);
                const funRead = fun.v || null;
                const funOpts = { read: funRead, marks: marks.filter(m => funPool.includes(m.idx)), replyCount: funPool.length };
                const wobble = twoRuns ? critWobble(items, ...twoRuns, v => (useChat ? funScore(items, v, funOpts)?.score ?? null : null)) : null;
                result = criteriaToResult(items, raw, { validMsgs, chat: useChat, funRead, marks: funOpts.marks, replyCount: funOpts.replyCount });
                result.other = otherProblems(raw.other, useChat ? { replies } : { card: collectCard(char) });
                result.graded = graded;
                if (useChat && timeBlock) result.spoilers = checkSpoilers(spoilRaw, validMsgs);
                if (wobble) result.wobble = wobble;
                result.method = critMethod(subq, useChat && passCheck === 'done', !!funRead);
                if (useChat) { result.pass_check = passCheck; result.fail_check = failCheck; }
                if (useChat) result.voice_gap = voiceGap(charData, result.parts.voice) || undefined;
                // nothing graded = the AI ignored the sheet; a 0% result here would only mislead
                if (!result.criteria.some(r => r.verdict !== 'na')) throw new Error('AI가 기준표 항목을 하나도 채점하지 않았어요. 다시 평가하거나, 설정(톱니 버튼)에서 평가용 연결을 다른 모델로 바꿔 주세요.');
                // only fun criteria graded: the faithfulness score would be a fake 0% → stop instead of saving it
                if (!result.criteria.some(r => r.verdict !== 'na' && r.group !== CRIT_FUN_GROUP)) {
                    throw new Error(items.some(x => x.group !== CRIT_FUN_GROUP)
                        ? '원작 기준을 하나도 판단하지 못해서 점수를 저장하지 않았어요. 대화에 판단할 장면이 부족했을 수 있어요. 다시 평가하거나 테스트 턴을 늘려 주세요.'
                        : '기준표에 켜진 원작 기준이 없어서 점수를 저장하지 않았어요. 준비 탭 → 평가 기준표에서 기준을 켜 주세요.');
                }
            } else {
                result = await requestJsonComplete({ system: withCustom(system, 'eval'), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '🔎 원작과 비교 평가 중…' });
            }
        } catch (e) {
            if (!e.raw) throw e;
            lastEvalError = 'AI 답의 형식이 깨져서 읽지 못했어요';
            renderRawResult(e.raw);
            offerRetry('다시 평가', () => runEvaluation({ useChat, messages, twice, range, testLang }));
            setStatus('⚠️ 두 번 시도했지만 결과 형식이 깨져서 원문을 보여드려요');
            return;
        }
        result.overall = Math.max(0, Math.min(100, Math.round(Number(result.overall) || 0)));
        result.refUse = refUseOf(charData, char.name, focusNow()) || undefined;
        const mine = funKey && arr(charData.funRatings).find(x => x.key === funKey); // the same replies graded again keep the creator's score
        if (mine) result = applyMyFun(result, mine);
        const nsfwUsed = !!(s.nsfwOn && s.nsfwUseInEval && charData?.nsfwProfile?.result);
        const entry = {
            time: Date.now(),
            mode: useChat ? 'chat' : 'card',
            chatId,
            lang: useChat && testLang ? testLang : undefined,
            scriptKey,
            range: range || undefined,
            ...(funKey ? { funKey, funSamples: funTexts.slice(-2).map(x => truncate(x.replace(/\s+/g, ' '), 260)) } : {}),
            marksUsed: marks.length ? { good: marks.filter(x => x.kind === 'good').length, bad: marks.filter(x => x.kind === 'bad').length, dull: marks.filter(x => x.kind === 'dull').length } : undefined,
            sheet: result.sheet || (s.evalMode === 'classic' ? 'classic' : ''),
            cardHash,
            result,
            nsfwUsed,
            nsfwConfidence: nsfwUsed ? (charData.nsfwProfile.result.confidence || null) : null,
            nsfwConfidenceNote: nsfwUsed ? (charData.nsfwProfile.result.confidence_note || null) : null,
            nsfwRequest: nsfwUsed ? (charData.nsfwRequest || null) : null,
        };
        charData.history = trimHistory([entry, ...arr(charData.history)]);
        if (langRow && !range) Object.assign(langRow, { overall: result.overall, fun: result.fun ?? null, summary: result.summary || '', error: '' });
        await saveCharData(char, charData);
        if (!canShow(char, '평가')) return entry;
        renderResult(entry, ...comparablePrev(charData.history, entry));
        renderHistory(charData.history);
        if (langRow) renderLangResults(charData);
        switchTab('result');
        setMinimized(false);
        if (result.criteria) {
            const n = (v) => result.criteria.filter(x => x.verdict === v).length;
            setStatus(`✅ 평가 완료: 총점 ${scoreText(result.overall)}${result.fun !== undefined ? ` · 재미 ${scoreText(result.fun)}` : ''} · 통과 ${n('pass')} · 부분 ${n('partial')} · 실패 ${n('fail')}`);
            toastr.success(`총점 ${scoreText(result.overall)}${result.fun !== undefined ? ` · 재미 ${scoreText(result.fun)}` : ''} · 실패 ${n('fail')}개`);
        } else {
            setStatus(`✅ 평가 완료: 원작 일치도 ${scoreText(result.overall)}`);
            toastr.success(`원작 일치도 ${scoreText(result.overall)}`);
        }
        return entry;
    } catch (e) {
        console.error(LOG, e);
        lastEvalError = e.message;
        setStatus(`❌ 평가 실패: ${e.message}`);
        btError(`평가 실패: ${e.message}${e.cause ? ' / ' + (e.cause.message || e.cause) : ''}`);
        if (e.message !== '중단됨') offerRetry('다시 평가', () => runEvaluation({ useChat, messages, twice, range, testLang }));
    } finally {
        running = false;
        updateRunState();
    }
}

