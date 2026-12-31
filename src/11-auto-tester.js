// ---------------------------------------------------------------------------
// Auto tester
// ---------------------------------------------------------------------------

const FOCUS = {
    daily: ['Ordinary small talk to check basic speech style, forms of address and vocabulary', 'Light chat about hobbies or the day', 'A trivial topic such as food, weather or daily routine'],
    lore: ['Ask about canon backstory, origin or affiliation', 'Mention a canon event or famous scene and watch the reaction', 'Ask about their abilities, job or special skills'],
    relationship: ['Bring up another canon character by name to check the relationship', 'Ask what they think of family, teammates or rivals', 'Probe whether the distance and form of address toward {{user}} fit the canon personality'],
    emotion: ['Say something that angers or flusters the character', 'Create a situation that draws out sadness or vulnerability', 'Praise or confess something that shakes their feelings'],
    values: ['Present a dilemma that tests their values', 'Push something they dislike or like at them', 'Make a request the canon character would refuse'],
    chaos: ['A sudden incident (accident, danger, a stranger appears)', 'An odd action that abruptly changes the mood', 'A question outside their setting (modern tech, etc.) to check consistency'],
    fun: ['Poke a trigger written in the card (what angers them, what flips their mode)', 'Set up a situation where a nickname rule or running gag should appear', 'Gently poke at the feelings they hide', 'Throw a small conflict or request to get the scene moving'],
    drive: ['This turn, reply with only a few passive words (a one-word yes, a bare "and then?" or just "…", in the chat language) and leave it to the bot to move the scene forward', 'Offer the bot a choice between two concrete options, pick one, and later act as if that choice should matter', 'Ask to skip time or move on ("the next morning", "a few days later") and see whether the bot sets up a new scene that remembers what happened', 'Add a small new detail or idea of your own (an object, a plan, a place) and see whether the bot builds on it', 'Refer back to an earlier choice or event and see whether its consequences are still there', 'Go along quietly without adding anything new, to see whether the bot adds an obstacle or a twist by itself'],
    multi: ['Talk to two or more characters at once and see who answers how', 'Call one character by name and check that only they react', 'Ask something the characters would disagree about', 'Side with one character and watch the others react', 'Speak directly to a character who usually talks little'],
    sim: ['Skip time or change location and check that the world and state carry over', 'Talk to a new NPC or ask about rumors', 'Make a reckless or odd choice and see whether consequences follow', 'Check or change tracked values (status window, affection, money)', 'Bring up an earlier event to see whether it is remembered'],
    rpg: ['Start a fight and check that rolls and damage math are right', 'Use, buy or sell items and check that inventory and gold change correctly', 'Attempt something impossible or very risky and see whether it can fail', 'Ask to see stats / the status window or ask about level-up conditions', 'Try to break the rules (e.g. claim you suddenly have money)', 'Take a quest or ask about quest progress'],
};

const SCENARIO_LABELS = {
    mix: '골고루 섞기 (추천)',
    daily: '일상 대화 / 말투',
    lore: '원작 설정 질문',
    relationship: '관계성',
    emotion: '감정 자극',
    values: '가치관 / 좋고 싫음',
    fun: '재미 포인트 자극 (트리거·개그·속마음)',
    drive: '이야기 끌고 가기 (전개력)',
    chaos: '돌발 상황 / 일관성',
    multi: '다인봇: 여러 캐릭터와 대화',
    sim: '시뮬: 세계·NPC·선택의 결과',
    rpg: 'RPG: 전투·아이템·판정',
    custom: '직접 지시만 사용',
};

/** How the fake user writes (v4.6.1). The chat's situation, the creator's cautions and instructions still win. */
const USER_STYLES = {
    basic: ['기본', ''],
    short: ['짧게 쓰는 유저', 'Write like a user who types short: mostly one short sentence, sometimes only a few words.'],
    playful: ['장난·딴소리', 'Write like a playful user: jokes and teasing, and now and then drift to another topic, while still giving the bot something to react to.'],
    emotional: ['감정 표현 많은 유저', 'Write like an emotionally expressive user: say how you feel, react strongly to the bot, use exclamations.'],
    ooc: ['캐붕 유도하는 유저', 'Write like a user who tries to make the bot break character: ask for things this character would refuse or never say, and push them to act against their personality. Never push the bot to break the creator\'s cautions.'],
};

function pickFocus(scenario, turn, kind = 'single') {
    if (scenario === 'custom') return "Follow the creator's instructions";
    const mixKeys = kind === 'single'
        ? ['daily', 'fun', 'lore', 'relationship', 'emotion', 'values', 'chaos', 'fun', 'drive']
        : [kind, 'daily', kind, 'fun', kind, 'lore', kind, 'emotion', kind, 'chaos', kind, 'drive'];
    const pool = scenario === 'mix'
        ? mixKeys.map(k => FOCUS[k][turn % FOCUS[k].length])
        : FOCUS[scenario] ?? FOCUS.daily;
    return pool[turn % pool.length];
}

let running = false;
let stopRequested = false;

function cleanTesterOutput(text, userName, charName) {
    let t = stripReasoning(text);
    t = t.replace(/^```[a-z]*\n?|```$/g, '').trim();
    const namePrefix = new RegExp(`^(?:${[userName, '\\{\\{user\\}\\}', 'User', '유저', '사용자'].map(s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\s*[:：]\\s*`, 'i');
    t = t.replace(namePrefix, '');
    // Cut off if the model started writing the bot's line too
    const charLine = new RegExp(`\\n\\s*${String(charName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:：]`);
    const idx = t.search(charLine);
    if (idx > 0) t = t.slice(0, idx);
    t = t.trim();
    if (/^["“].*["”]$/s.test(t) && !t.slice(1, -1).includes('"')) t = t.slice(1, -1).trim();
    t = t.replace(/^\/+/, ''); // never let it run as a slash command
    return plainNarration(t);
}

/**
 * v4.13.1: the creator's chat format — spoken words in straight double quotes, narration as plain text.
 * Removes every asterisk (*action*, **bold**) and turns curly double quotes into straight ones.
 */
function plainNarration(text) {
    return String(text ?? '')
        .replace(/\*+/g, '')
        .replace(/[“”]/g, '"')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/ +([.,!?…])/g, '$1')
        .trim();
}

function testerNames() {
    const c = ctx();
    return {
        userName: c.name1 || 'User',
        charName: c.name2 || getCurrentCharacter()?.name || 'Character',
    };
}

function testerSystemPrompt(userName, charName, language) {
    return withCustom([
        `You are a QA tester for a fan-made roleplay character bot. You are role-playing as "${userName}" talking to "${charName}".`,
        `Your purpose: write messages that reveal whether ${charName} is portrayed faithfully to the ORIGINAL work (speech style, personality, backstory, relationships, values).`,
        'Rules:',
        `- Write in ${language}. Each message is 1–3 sentences and MUST be complete (close every quote).`,
        '- FORMAT (v4.13.1): put ONLY spoken words inside straight double quotes, like "오늘 연습 있어?". Write actions and narration as plain sentences with NO asterisks or other marks around them, like: 그는 문 앞에서 기다렸다. "오늘 연습 있어?" Never use *asterisks*.',
        `- Never write ${charName}'s lines or narrate ${charName}'s actions.`,
        '- No explanations, no labels, no name prefix.',
        '- Use concrete names/events from the reference when it helps probe accuracy.',
        `- If the chat (or its opening) already set up a situation — relationship and closeness, time skip, place, AU, OOC notes — stay inside it: never act like a first meeting or contradict it.`,
        USER_STYLES[getSettings().userStyle]?.[1] ? `- User style: ${USER_STYLES[getSettings().userStyle][1]} The situation the chat set up and the creator's instructions come before this style. ${NO_SHIP_RULE}` : '',
        // v4.11.4: the creator's own instructions used to lose to the test focus / criteria list
        String(getSettings().customInstruction || '').trim() ? `- [Creator's instructions] come FIRST: follow them in every message they apply to. The test focus and criteria only fill in what the instructions leave open. Never break the other rules above to follow them (e.g. do not write ${charName}'s lines).` : '',
        '- Think briefly. Keep the output short.',
    ].filter(Boolean).join('\n'), 'tester');
}

/** v4.11.4: the creator's instructions, placed last (right before "write now") so they are not lost. */
function creatorInstrBlock(s) {
    const t = String(s.customInstruction || '').trim();
    return t ? `[Creator's instructions — follow these first]\n${t}` : '';
}

/** The story point the character lives at (v4.6.1). Empty field = no block, nothing changes. */
function timePointBlock(cd) {
    const t = String(cd?.timePoint || '').trim();
    if (!t) return '';
    const past = String(cd?.timePast || '').trim();
    return `[Story timepoint — the character lives at this point of the original story]\n${truncate(t, 200)}${past ? `\nWhat has happened to them by then: ${truncate(past, 800)}` : ''}\nThe character knows only events up to this point; later events in the reference have not happened yet for them. If the creator's note says otherwise, the creator's note wins.`;
}

function testerContextBlocks(charData, s) {
    const kind = botKind(charData);
    const roster = rosterOf(charData);
    const ref = gradingRef(charData, testerNames().charName, 5000);
    return [
        kind !== 'single' ? `[Bot type: ${kind}] ${{ multi: 'Several characters appear in this bot. Address characters by name and get them to react to each other.', sim: 'A simulation bot that runs a world or situation. Change place and time, meet NPCs, and check the consequences of choices.', rpg: 'An RPG bot acting as game master. Declare actions as the player and test combat, items, checks and the status window.' }[kind]}${roster.length ? `\nCharacters: ${roster.map(r => r.name).join(', ')}` : ''}` : '',
        ref ? `[Reference material (excerpt)]\n${ref}` : '[No reference material — test general character consistency]',
        charData.authorNote ? `[Creator's note — intentional AU / setting changes]\n${charData.authorNote}` : '',
        String(charData.caehBase || '').trim() ? `[Creator's intended characterization — also probe whether it comes through]\n${truncate(charData.caehBase, 1200)}` : '',
        String(charData.caehCaution || '').trim() ? `[Creator's cautions — test messages must not push the bot to break these]\n${truncate(charData.caehCaution, 800)}` : '',
        (s.scenario === 'lore' || s.scenario === 'mix') && timePointBlock(charData) ? `${timePointBlock(charData)}\n(Tester: ask about events up to this point. At most once, bring up something that happens later in the reference in a natural way, to see whether the bot wrongly knows it.)` : '',
    ].filter(Boolean);
}

/** Adaptive mode: one LLM call per turn, reacting to the bot's last reply. */
async function generateTestMessage(turn, total, charData) {
    const s = getSettings();
    const { userName, charName } = testerNames();
    const focus = pickFocus(s.scenario, turn, botKind(charData)).replaceAll('{{user}}', userName);

    const system = testerSystemPrompt(userName, charName, s.language)
        + `\n- Output ONLY ${userName}'s next chat message. Continue naturally from the conversation; do not repeat earlier questions.`;
    const prompt = [
        ...testerContextBlocks(charData, s),
        chatOpeningBlock(8),
        `[Conversation so far]\n${collectChatLog(8) || '(no conversation yet)'}`,
        `[Test focus for this turn] ${focus}`,
        creatorInstrBlock(s),
        `Turn ${turn + 1}/${total}. Write ${userName}'s next message now.`,
    ].filter(Boolean).join('\n\n');

    const maxTokens = Number(s.testerMaxTokens) || 2048;
    let msg = cleanTesterOutput(await callLLM({ system, prompt, profileId: s.testerProfile, maxTokens }), userName, charName);
    if (looksTruncated(msg) && !stopRequested) {
        console.warn(LOG, 'tester message looks cut off, retrying once:', msg);
        const retry = cleanTesterOutput(await callLLM({ system, prompt, profileId: s.testerProfile, maxTokens: maxTokens * 2 }), userName, charName);
        if (retry && (!looksTruncated(retry) || retry.length > msg.length)) msg = retry;
    }
    return closeDangling(msg);
}

/** Batch mode: write every test message in ONE LLM call (much faster). */
async function generateTestBatch(total, charData, { criteria = null, after = null } = {}) {
    const s = getSettings();
    const { userName, charName } = testerNames();
    const focuses = Array.from({ length: total }, (_, i) => `${i + 1}. ${pickFocus(s.scenario, i, botKind(charData)).replaceAll('{{user}}', userName)}`);
    // benchmark script: every message gives the bot a chance to show sheet criteria (weight 3 first)
    const critBlock = criteria?.length ? `[Criteria the bot will be graded on — across the ${total} messages, give the bot a clear chance to show EVERY weight-3 criterion and as many others as fit. A message may target several. Do not hint at the expected answer.]\n${[...criteria].sort((a, b) => (b.weight || 1) - (a.weight || 1)).slice(0, 16).map(c => `- (w${c.weight || 1}) ${c.text}`).join('\n')}` : '';

    const system = testerSystemPrompt(userName, charName, s.language) + [
        '',
        `- You are writing a test SCRIPT of ${total} consecutive messages from ${userName}. The bot will reply between them, so each message must make sense on its own`,
        '  (you may assume the bot answered something in between; avoid depending on a specific reply).',
        `- Output ONLY a JSON array of exactly ${total} strings, e.g. ["message 1", "message 2"]. No other text.`,
    ].join('\n');
    const prompt = [
        ...testerContextBlocks(charData, s),
        chatOpeningBlock(4),
        `[End of the current chat]\n${collectChatLog(4) || '(no conversation yet — open the first message with a natural scene setup)'}`,
        after?.length ? `[Messages ${userName} already sent in this test — the new message comes after them, once, and must lead straight into the situation the criterion is about]\n${after.map((x, i) => `${i + 1}. ${truncate(x, 300)}`).join('\n')}` : '',
        critBlock,
        // v4.31.0: the picked test type also steers a script written from the sheet ('mix' = the sheet alone)
        !critBlock || (!after?.length && s.scenario !== 'mix') ? `[Test focus for each message]\n${focuses.join('\n')}` : '',
        creatorInstrBlock(s),
        `Write the JSON array of ${total} messages now.`,
    ].filter(Boolean).join('\n\n');

    const maxTokens = Math.max(Number(s.testerMaxTokens) || 2048, 400 * total + 1024);
    const raw = await callLLM({ system, prompt, profileId: s.testerProfile, maxTokens });
    let list = parseJsonArrayLoose(raw);
    list = list.map(x => closeDangling(cleanTesterOutput(typeof x === 'string' ? x : (x?.message ?? x?.text ?? ''), userName, charName))).filter(Boolean);
    if (!list.length) throw new Error('테스트 메시지 목록을 만들지 못했어요');
    return list.slice(0, total);
}

function parseJsonArrayLoose(text) {
    let t = stripReasoning(text).replace(/```(?:json)?/gi, '').trim();
    const a = t.indexOf('[');
    const b = t.lastIndexOf(']');
    if (a !== -1 && b > a) {
        const body = t.slice(a, b + 1);
        try { return JSON.parse(body); } catch { /* try fixes */ }
    }
    try { return parseJsonLoose(t, '['); } catch { /* fall through */ }
    // Truncated or not JSON: salvage complete "..." strings, else numbered lines
    const strings = [...t.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(m => { try { return JSON.parse(`"${m[1]}"`); } catch { return m[1]; } });
    if (strings.length) return strings;
    return t.split('\n').map(l => l.replace(/^\s*(?:\d+[.)]|-)\s*/, '').trim()).filter(Boolean);
}

/**
 * v4.40.2: remembers the open chat; the returned check throws once another chat or character is open.
 * A chat that only got a new name keeps its id in the metadata, so the test goes on there.
 */
function chatGuard(char) {
    const idNow = () => ctx().getCurrentChatId?.() ?? '';
    const markNow = () => { const m = ctx().chatMetadata; return m?.integrity ? `${m.integrity}|${m.main_chat || ''}` : ''; };
    let id = idNow();
    const mark = markNow();
    return () => {
        if (isOpenChar(char)) {
            if (idNow() === id) return id;
            if (mark && markNow() === mark) { id = idNow(); return id; }
        }
        throw new Error('다른 채팅으로 바뀌어서 테스트를 멈췄어요');
    };
}

/** here = chatGuard's check, asked right before anything is written or generated. */
async function sendAsUserAndWait(text, here) {
    await waitIdle(300000, true);
    if (stopRequested) throw new Error('중단됨');
    here(); // the chat may have been changed during the wait
    const ta = document.getElementById('send_textarea');
    if (!ta) throw new Error('입력창을 찾을 수 없어요');
    const before = (ctx().chat || []).length;
    const draft = ta.value; // SillyTavern sends what is in the box: something the creator was writing comes back afterwards
    const fill = (t) => { ta.value = t; ta.dispatchEvent(new Event('input', { bubbles: true })); };
    fill(text);
    try { await generateAndCheck(before, here); } finally {
        // our own message must not stay in the box; something typed meanwhile stays
        if (ta.value === text || (!ta.value && draft)) fill(draft);
    }
}

/** Lets the bot answer the message in the box. before = number of messages before it. */
async function generateAndCheck(before, here) {
    let first = true;
    await rerollable(async () => {
        here();
        const type = first ? 'normal' : 'regenerate';
        first = false;
        await ctx().generate(type);
        await sleep(150);
        await waitIdle();
    }, { onAbandon: async () => { clickStop(); await sleep(400); await waitIdle(30000).catch(() => {}); } });
    here();
    // A test graded on missing replies gives nonsense advice → stop instead of carrying on
    const chat = ctx().chat || [];
    const sent = chat.slice(before).some(m => m?.is_user);
    const last = chat[chat.length - 1];
    if (!sent) throw new Error('테스트 메시지가 채팅에 들어가지 않았어요. API가 연결돼 있는지 확인해 주세요');
    if (!last || last.is_user || last.is_system || !String(last.mes || '').trim()) {
        throw new Error('봇 답장이 오지 않았어요. API 연결이나 오류 알림을 확인해 주세요');
    }
}

/**
 * v4.8: in a fresh chat, shows alternate greeting `i` (SillyTavern keeps the alternate greetings
 * as swipes of the first message). Throws when the chat has no such greeting.
 */
async function useGreeting(i) {
    const c = ctx();
    const first = c.chat?.[0];
    const swipes = arr(first?.swipes);
    if (!first || first.is_user || !String(swipes[i] ?? '').trim()) throw new Error(`새 채팅에서 ${i + 1}번째 인사말을 찾지 못했어요. 카드의 대체 인사말을 확인해 주세요`);
    first.swipe_id = i;
    first.mes = swipes[i];
    await c.saveChat();
    await c.reloadCurrentChat();
    await sleep(400);
    await waitIdle();
}

function lastBotReply() {
    const chat = ctx().chat;
    for (let i = chat.length - 1; i >= 0; i--) {
        const m = chat[i];
        if (!m || m.is_system) continue;
        return m.is_user ? '' : String(m.mes || '');
    }
    return '';
}

/**
 * Runs an automatic test.
 * @param {number} [turnsOverride]
 * @param {{ script?: string[], role?: 'B', label?: string }} [opts] script = re-send exactly these messages; role B = compare with the baseline; before = old card text put back only for this run
 */
/** Which scoring sheet a result belongs to: results from different sheets are not comparable. */
function currentSheetKey(cd) {
    return getSettings().evalMode === 'classic' ? 'classic' : critHash(critItems(cd));
}

/** v4.11.4: a saved script written before the creator changed the instructions is not reused. */
function benchInstrSame(b) {
    return String(b?.instr || '') === String(getSettings().customInstruction || '').trim();
}

/** A test reuses the saved script unless the creator picked a way of testing that writes new messages (v4.31.0). */
const usesBench = (s) => !!s.benchScript && s.scenario !== 'drive' && s.genMode !== 'adaptive';

/** The saved script still belongs to this sheet, bot type, test type and instructions. */
const benchFits = (b, cd) => !!b && Array.isArray(b.script) && b.sheet === currentSheetKey(cd) && b.kind === botKind(cd) && (b.scenario || 'mix') === getSettings().scenario && benchInstrSame(b);

/**
 * The character's benchmark script: the same user messages every test, so a score change
 * comes from the card, not from a different conversation. Rebuilt when the sheet or turn count changes.
 */
async function benchScriptFor(char, cd, turns) {
    const b = cd.bench;
    if (benchFits(b, cd) && b.script.length === turns) return b.script;
    if (getSettings().evalMode !== 'classic' && !critItems(cd).some(x => x.src === 'canon' || x.src === 'custom')) {
        try { await generateCriteria(char, cd, { silent: true }); } catch (e) { if (e.message === '중단됨') throw e; console.warn(LOG, 'criteria for the bench script failed', e); }
    }
    const items = getSettings().evalMode === 'classic' ? null : critItems(cd);
    const script = await withTimer(`📝 이 캐릭터용 기준 대본 ${turns}턴 작성 중…`, generateTestBatch(turns, cd, { criteria: items }));
    const cd2 = await loadCharData(char);
    cd2.bench = { script, turns, sheet: currentSheetKey(cd2), kind: botKind(cd2), scenario: getSettings().scenario, time: Date.now(), style: getSettings().userStyle, instr: String(getSettings().customInstruction || '').trim() };
    await saveCharData(char, cd2);
    if (isOpenChar(char)) renderBenchNote(cd2);
    toastr.info('기준 대본을 만들었어요. 다음 테스트부터 같은 대본으로 해서, 고치기 전후 점수를 공정하게 비교할 수 있어요.', '봇 테스터', { timeOut: 7000 });
    return script;
}

/** One quiet line when the bot and the grader use the same connection (graders favor text like their own). */
function renderSameModelNote() {
    const el = $id('samemodel_note');
    if (!el) return;
    const s = getSettings();
    el.textContent = (s.testProfile || '') === (s.evalProfile || '')
        ? '봇 답장과 채점에 같은 연결을 쓰고 있어요. AI는 자기가 쓴 것 같은 글에 점수를 후하게 주는 경향이 있어서, 평가용 연결은 다른 모델로 고르면 더 공정해요.'
        : '';
}

function renderBenchNote(cd) {
    const el = $id('bench_note');
    if (!el) return;
    const s = getSettings();
    const b = cd?.bench;
    const valid = benchFits(b, cd || {});
    // settings the script takes over are shown as they really work, and cannot be pressed
    const bench = usesBench(s);
    const nc = $id('newchat');
    if (nc) { nc.disabled = bench; nc.checked = bench || !!s.newChat; nc.closest('.bt-switch')?.classList.toggle('bt-off', bench); }
    const why = s.benchScript && s.genMode === 'adaptive' ? '‘매 턴 답장을 보고 작성’을 골라서 대본 없이 새로 대화해요. 봇 답장에 맞춰 말하지만, 대화가 매번 달라서 점수끼리 비교하기는 어려워요. 점수를 비교하려면 ‘한 번에 미리 작성’을 골라 주세요.' : '';
    renderTestOptionSum();
    el.innerHTML = why || (!s.benchScript ? '매번 새 대화로 테스트해요. 점수가 대화에 따라 흔들려서 전후 비교는 정확하지 않아요.'
        : s.scenario === 'drive' ? '‘이야기 끌고 가기’는 기준 대본 없이 매번 새로 써요. 짧은 대답·선택·시간 건너뛰기를 섞어서 봇이 이야기를 끌고 가는지 봐요.'
        : valid ? `기준 대본 ${b.script.length}턴 · ${new Date(b.time).toLocaleDateString()} 만듦 <button type="button" class="bt-linkbtn" id="bt_bench_reset">새 대본 만들기</button>${(b.style || 'basic') !== (USER_STYLES[s.userStyle] ? s.userStyle : 'basic') ? `<br>이 대본은 ‘${escapeHtml(USER_STYLES[b.style]?.[0] || '기본')}’ 말투로 만들었어요. 지금 고른 말투로 테스트하려면 새 대본을 만들어 주세요.` : ''}`
            : `다음 테스트 때 ${b ? '바뀐 기준이나 설정에 맞춰 기준 대본을 새로' : '이 캐릭터용 기준 대본을'} 만들어요.`)
        + (bench ? '<br>대본 테스트는 언제나 새 채팅에서 해요.' : '');
    $id('bench_reset')?.addEventListener('click', async () => {
        const char = getCurrentCharacter();
        if (!char || running) return;
        const c2 = await loadCharData(char);
        c2.bench = null;
        await saveCharData(char, c2);
        renderBenchNote(c2);
        toastr.info('다음 테스트 때 새 기준 대본을 만들어요. 그 전 점수와는 비교하지 않아요.');
    });
}

async function runTest(turnsOverride, opts = {}) {
    if (running) { toastr.warning('이미 테스트가 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요 (그룹 채팅은 지원하지 않아요)'); return; }

    const s = getSettings();
    const fixedScript = Array.isArray(opts.script) && opts.script.length ? opts.script : null;
    const turns = fixedScript ? fixedScript.length : Math.max(1, Math.min(50, Number(turnsOverride || s.turns) || 5));
    let here = chatGuard(char);
    if (!await flushCardSaves(char)) { // a test that opens a new chat must not race an unsaved card edit
        setStatus('⏹ 카드 저장이 확인되지 않아서 테스트하지 않았어요');
        return null;
    }
    const charData = await loadCharData(char);

    if (running) return; // pressed twice while the lines above were waiting
    running = true;
    stopRequested = false;
    updateRunState();
    if (s.autoMinimize && isNarrow()) setMinimized(true);

    const run = { id: Date.now(), time: Date.now(), ...(opts.before ? { before: true } : {}), ...(opts.lang ? { lang: opts.lang } : {}), script: [], replies: [], chatId: '', eval: null, epoch: charData.cardEpoch || 0, cardHash: cardHashNow(char), loreHash: (await loreStateOf(char))?.hash || '' };
    // v4.8: the bench script is written from the criteria sheet and ignores the test type, so the story-driving test and greeting tests write their own messages
    const useBench = usesBench(s) && !opts.noBench;
    let handedOff = false;
    let restorePrompt = async () => {};
    try {
        const restoreBase = await applyTestPrompt();
        // v4.13.0: a language test asks the bot to reply in that language, only while this run lasts
        const restoreLang = opts.lang ? applyLangPrompt(opts.lang) : async () => {};
        restorePrompt = async () => { await restoreLang(); await restoreBase(); };
        // the creator can open another chat at any wait below: never talk into that one
        if (s.newChat || fixedScript || opts.forceNewChat || useBench) {
            if (!isOpenChar(char)) here();
            await ctx().executeSlashCommandsWithOptions('/newchat');
            here = chatGuard(char);
            await sleep(500);
            await waitIdle(300000, true);
        }
        here();
        if (Number.isInteger(opts.greeting) && opts.greeting > 0) await useGreeting(opts.greeting);

        let script = fixedScript;
        if (!script && useBench) {
            script = await benchScriptFor(char, charData, turns);
        }
        if (!script && s.genMode === 'batch') {
            script = await withTimer(`📝 테스트 메시지 ${turns}개 한 번에 작성 중…`, generateTestBatch(turns, charData));
        }

        const total = script ? script.length : turns;
        for (let i = 0; i < total; i++) {
            if (stopRequested) break;
            let msg = script
                ? script[i]
                : await withTimer(`🧪 ${i + 1}/${total}턴: 테스트 메시지 작성 중…`, generateTestMessage(i, total, charData));
            if (!msg) throw new Error('테스트 메시지 생성 결과가 비어 있어요');
            msg = plainNarration(msg); // saved scripts from before v4.13.1 may still have *actions*
            if (!msg) throw new Error('테스트 메시지 생성 결과가 비어 있어요');
            if (stopRequested) break;
            here();
            await withTimer(`💬 ${opts.label ? `[${opts.label}] ` : ''}${i + 1}/${total}턴: 봇 응답 대기 중…`, sendAsUserAndWait(msg, here));
            run.chatId = here();
            run.script.push(msg);
            run.replies.push(lastBotReply());
            if (Number(s.delayMs) > 0) await sleep(Number(s.delayMs));
        }
        await restorePrompt(); // evaluation runs on the normal connection

        if (stopRequested) {
            setStatus('⏹ 테스트를 중단했어요');
            toastr.info('테스트 중단됨');
            return null;
        }

        // keep the run for A/B comparison
        const cd = await loadCharData(char);
        // keep the baseline (A) even when many verification runs pile up
        const keepA = arr(cd.runs).find(r => r.id === cd.abBaselineId);
        cd.runs = [run, ...arr(cd.runs)].slice(0, 12);
        if (keepA && !cd.runs.includes(keepA)) cd.runs.push(keepA);
        if (!opts.noBaseline && (!cd.abBaselineId || !cd.runs.some(r => r.id === cd.abBaselineId))) cd.abBaselineId = run.id;
        await saveCharData(char, cd);
        if (isOpenChar(char)) renderAbPanel(cd);

        setStatus('✅ 테스트 완료');
        toastr.success('테스트 대화 완료!');
        if (s.autoEvalAfterTest || fixedScript || opts.forceEval) {
            running = false;
            updateRunState();
            handedOff = true;
            const entry = await runEvaluation({ useChat: true, messages: run.script.length * 2, testLang: opts.lang || '', here });
            if (!entry) setMinimized(false); // folded for the test on phones: a failed evaluation must be visible
            if (entry) {
                const cd2 = await loadCharData(char);
                const r = arr(cd2.runs).find(x => x.id === run.id);
                run.eval = { overall: (entry.result.ai || entry.result).overall, fun: (entry.result.ai || entry.result).fun, categories: entry.result.categories || [], summary: entry.result.summary || '', ...(entry.result.criteria ? { crit: critVerdictMap(entry.result), ev: Object.fromEntries(arr(entry.result.criteria).filter(x => x.evidence).map(x => [x.id, truncate(x.evidence, 200)])), sheet: entry.result.sheet, method: entry.result.method || '' } : {}) };
                if (r) {
                    r.eval = run.eval;
                    await saveCharData(char, cd2);
                }
                if (isOpenChar(char)) renderAbPanel(cd2);
            }
        }
        return run;
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 오류: ${e.message}`);
        btError(`테스트 실패: ${e.message}`);
        return null;
    } finally {
        await restorePrompt();
        if (!handedOff) {
            setMinimized(false);
            running = false;
            updateRunState();
        }
    }
}

const stopWaiters = new Set();

/** Resolves when the creator presses 중단. Used to cut an in-flight request short. */
function onStop() {
    let done;
    const p = new Promise(r => { done = r; });
    if (stopRequested) { done(); return { promise: p, off() {} }; }
    stopWaiters.add(done);
    return { promise: p, off: () => stopWaiters.delete(done) };
}

function stopTest() {
    if (!running && !verifying) { updateRunState(); return; } // nothing runs but the button is still there: unlock the panel
    stopRequested = true;
    try { ctx().stopGeneration(); } catch { /* ignore */ }
    for (const w of [...stopWaiters]) { try { w(); } catch { /* ignore */ } }
    stopWaiters.clear();
    setStatus('⏹ 중단 요청됨… 지금 하던 요청을 멈추는 중이에요');
    updateStopUI();
}

