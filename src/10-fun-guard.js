// ---------------------------------------------------------------------------
// Character card collection
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Fun guard (재미 보호) — accuracy / token advice must never make roleplay boring
// ---------------------------------------------------------------------------

const FUN_PRINCIPLES = [
    'WHAT MAKES A ROLEPLAY BOT FUN — protect these; never trade them away for canon accuracy or fewer tokens:',
    '1. Directorial narration cues: lines that tell the narrator HOW to show a trait on the page (e.g. "never let the reader forget his size: he ducks through doorways, rests his elbow at other people\'s head height").',
    '2. State changes as visible beats: a physical signal that marks a mode shift (e.g. tying the hair back = limiter off), tiered escalation with concrete triggers, and a cooldown ritual.',
    '3. Voice mechanics: grammar / rhythm rules per language with sample lines and the reason behind them.',
    '4. Prohibitions paired with a replacement behavior ("surprise reads as a slow blink, not a gasp", "he asks about food") and refusals framed as characterization. These are NOT prohibition overload.',
    '5. Relationship texture in small systems: earned nicknames vs bare surnames, running gags, recurring bits with side characters, anecdotes that generate comedy.',
    '6. Signature cues with payoff: a line or verb reserved for key moments so its appearance lands.',
    '7. Subtext and gap: what the character hides and how the body betrays it (eyes off, wrapper crushed, answers shorter).',
    '8. Scene hooks: greetings that start in the middle of a small concrete problem with sensory detail and end on something {{user}} can react to.',
    '9. Scarcity: rare modes / reveals kept rare so they stay exciting.',
    // v4.17.0: why a card can score well and still be dull (generic lines, no tension, everything resolved at once)
    '10. Only-this-character reactions: in an ORDINARY situation the character does something a stock version of the type would not. SWAP TEST: a line that would fit ten other characters ("cares in his own way", "cold but warm inside") is filler; replace it with the specific thing this one does, when, and what it looks like.',
    '11. Live tension: something the character wants, what stands in its way, and what they do instead of admitting it. It must be playable in small daily scenes, not only in big drama.',
    '12. Friction that lasts: left alone, models drift into agreeable, quickly warm, everything settled within one reply. Say what stays unresolved, what has to be earned, and how the character pushes back, dodges or changes the subject.',
    // v4.18.0
    '13. Variety: the same trait shows in different ways. A tic, catchphrase or gesture used in every reply stops being charming; vary it or hold it back.',
    '14. Initiative: the character starts things (asks, interrupts, leaves, brings something up) instead of only answering {{user}}.',
    'Rules for advice: prefer adding "how to show it" cues over wiki facts; never suggest deleting or flattening the items above; never turn vivid prose into dry lists; a change that is more canon-accurate but less playable is a bad change.',
].join('\n');

/**
 * v4.30.0: three notes that fit every bot (writing {{user}}'s part, echoing {{user}}, repeated wording) came up for every
 * card and crowded out the rest. The creator handles them; reviews must find what is wrong with THIS bot.
 */
const STOCK_RULE = [
    'OFF THE TABLE — the creator already handles these three. Unless a criterion on the sheet asks exactly this, never report them, never lower a score for them, never mention them in a summary, and never suggest or add card text about them (existing lines about them stay as they are):',
    '(1) the bot writing, speaking, acting or deciding for {{user}}; (2) the bot echoing or restating {{user}}\'s words; (3) the same phrases, gestures, descriptions or sentence openings coming back across replies.',
    'BE SPECIFIC TO THIS BOT: every problem must name what THIS character, card or scene gets wrong, so that it would make no sense for another bot. Go through all of these and report every real problem you find, not just the biggest: voice (first person, address, register, endings), reactions that do not fit this personality, relationships and distance, canon or setting facts, things forgotten from earlier, feelings explained instead of shown, scenes that go nowhere or settle too easily, what the character never starts on their own, reply length and format, promises in the card that never show up. Do not invent or pad: an area without a problem is left out.',
].join('\n');
const STOCK_RE = [
    /(?:유저|사용자|\{\{user\}\})(?:의|가)?\s*(?:(?:말|대사|행동|감정|생각|속마음|반응|선택)(?:과|와|이나|까지|을|를|[\s·,/])*)*(?:대신|대변|조종)/,
    /(?:유저|사용자|\{\{user\}\})(?:의|가)?\s*(?:한\s*)?(?:말|대사|발언|행동|메시지)[을를]?\s*(?:그대로\s*|다시\s*|계속\s*|또\s*)*(?:반복|따라|되풀이|되묻|복창|앵무)/,
    /(?:표현|묘사|문구|문장 ?시작|문장 ?구조|문장 ?패턴|첫 ?문장|몸짓|동작|버릇|행동|어구|단어)[이가을를의도]?\s*(?:그대로\s*|계속\s*|자꾸\s*|자주\s*|여러 번\s*|매번\s*)*(?:반복|되풀이)/,
    /(?:반복되는|반복적인|반복된)\s*(?:같은\s*)?(?:표현|묘사|문구|문장|몸짓|동작|행동|어구|단어)/,
];
/** v4.31.0: words that make it a note about this character or this card: a habit that should come back, or a sentence written twice in the card. */
const STOCK_NOT_RE = /말버릇|입버릇|습관|시그니처|명대사|(?:반복|되풀이)(?:되|하|돼|해)?지\s*(?:않|못)|(?:반복|되풀이)(?:이|가)?\s*(?:없|안 )|(?:예시 대사|로어북|Description|Personality)(?:에|과|와)\s*(?:[^\s.!?]+\s+)?같은/i;
const isStockNote = (...texts) => texts.some(t => STOCK_RE.some((re, i) => re.test(String(t || '')) && (i < 2 || !STOCK_NOT_RE.test(String(t || '')))));

/** Edits must make play more fun and must not turn the character into someone else. */
const CHANGE_DISCIPLINE = [
    'CHANGE DISCIPLINE — every edit must make the roleplay MORE fun and keep the character recognizably the same person:',
    '- Keep what already plays well. Prefer small additive edits (a behaviour cue, a sample line, a trigger, a hook) over rewriting existing personality lines.',
    '- Never soften, sanitize or normalize the character (nicer, more polite, more reasonable, more emotionally open, more generic, more "balanced") unless the creator asked for it.',
    '- Never change voice (first person, how they address {{user}}, endings, dialect, tics), attitude toward {{user}} or relationship distance as a side effect of a canon fix.',
    '- Express every accuracy fix as playable behaviour (what the character does or says in a scene), not as a biography fact.',
    '- If canon disagrees with how the bot plays and the creator\'s characterization does not settle it, prefer the version that creates more scene energy (tension, comedy, gap) and state the trade-off.',
].join('\n');

function changeDiscipline(cd) {
    return cd?.anchorBind && String(cd?.anchorText || '').trim()
        ? `${CHANGE_DISCIPLINE}\n- A change that would make the character feel like a different person in the ongoing chat is a BAD change, even if it is more canon-accurate.`
        : `${CHANGE_DISCIPLINE}\n- The creator is allowed to change the character's personality on purpose. Do not refuse or water down a deliberate change; just make it play well.`;
}

/** The creator's own direction for this character — outranks canon, fanon and style rules. */
function caehGuide(cd) {
    const parts = [];
    if (String(cd?.caehBase || '').trim()) parts.push(`CREATOR'S INTENDED CHARACTERIZATION — highest priority, above canon and fanon. Whatever matches this is correct: never "fix" it toward canon, never deduct score for it, and build suggestions on top of it:\n${truncate(cd.caehBase, 2000)}`);
    if (String(cd?.caehCaution || '').trim()) parts.push(`CREATOR'S CAUTIONS — hard rules. No score, suggestion, rewrite, compression or test message may go against these:\n${truncate(cd.caehCaution, 1500)}`);
    if (cd?.anchorBind && String(cd?.anchorText || '').trim()) parts.push(`ESTABLISHED IN THE CREATOR'S ONGOING CHAT — they keep playing this chat after editing the card, so the character must stay recognizably the same there: same voice, same attitude and distance toward {{user}}, same running bits. Edits may sharpen or add, never re-characterize:\n${truncate(cd.anchorText, 1800)}`);
    return parts.join('\n\n');
}

const SOURCE_LANG = {
    auto: '자동 (작품을 보고 AI가 맞춰요)',
    ko: '한국 — 이름은 한국어',
    en: '영어권 — 이름은 English',
    ja: '일본 — 이름은 日本語',
    zh: '중국 — 이름은 中文(간체)',
    other: '기타 — 이름은 한국어',
};

/** Which country the character comes from; decides the script of names and proper nouns (properNounRule). */
function sourceOrigin(cd) {
    const sel = cd?.sourceLang || 'auto';
    if (sel !== 'auto') return sel;
    const n = cd?.names || {};
    if (n.origin && n.origin !== 'auto' && SOURCE_LANG[n.origin]) return n.origin; // v4.35.0: told by 자동 채우기
    const kana = /[\u3040-\u30ff]/;
    const foreign = /^[\u30a0-\u30ff\s=＝]+$/.test(String(n.ja || '')); // a name only in katakana is usually not a Japanese one
    if (!foreign && kana.test(`${n.ja || ''}${n.seriesJa || ''}`)) return 'ja';
    const ref = String(cd?.refText || '').slice(0, 6000);
    if (!foreign && (ref.match(/[\u3040-\u30ff]/g) || []).length > 40) return 'ja';
    return 'unknown'; // a Fandom link says nothing: Japanese and Chinese works have Fandom wikis too
}

/** v4.35.0: names and proper nouns are written in the character's own language, with the Korean form once for chats in Korean. */
function properNounRule(cd) {
    const form = (lang, how, ex) => `Names and proper nouns (people, places, schools, organizations, techniques, titles) are written in ${lang}${how}, whatever language the material uses. At the FIRST mention in a text add the Korean form in parentheses, e.g. ${ex}; after that ${lang} only.`;
    return {
        en: form('ENGLISH', ' in their official spelling', 'John Smith(존 스미스), Maple Street(메이플가)'),
        ja: form('JAPANESE', ' in their original script', '山田花子(야마다 하나코), 青葉高校(아오바 고교)'),
        zh: form('SIMPLIFIED CHINESE', '', '李明(리밍), 青云街(칭윈제)'),
        ko: 'Names and proper nouns are written in Korean only.',
        other: 'Names and proper nouns are written in Korean only.',
    }[sourceOrigin(cd)] || 'Names and proper nouns are written in the language of the country the character comes from. Work out from the work and the material which one it is: English-language → English, e.g. John Smith(존 스미스); Japanese → Japanese script, e.g. 山田花子(야마다 하나코); Chinese → Simplified Chinese, e.g. 李明(리밍). The Korean form goes in parentheses at the FIRST mention in a text only. Korean character → Korean only.';
}

/**
 * Language rule for ready-to-paste text (card / lorebook fixes). Explanations stay Korean;
 * paste text is compact English by default to save tokens, proper nouns stay Korean (+ original).
 */
/** Main language of the open character's card, from its letters ('' when unclear). */
function cardMainLanguage() {
    const char = getCurrentCharacter();
    const f = char ? cardFieldsNow(char) : null;
    const t = f ? [f.description, f.personality, f.scenario, f.mes_example].join('\n') : '';
    const count = (re) => (t.match(re) || []).length;
    const ko = count(/[가-힣]/g); const kana = count(/[ぁ-ゟ゠-ヿ]/g); const han = count(/[一-鿿]/g); const en = count(/[A-Za-z]/g) / 4; // ~4 letters per word vs 1 syllable
    // v4.35.2: Chinese characters count too: with real kana around them it is Japanese, otherwise Chinese
    const isJa = kana > han * 0.2;
    const ja = isJa ? kana + han : kana; const zh = isJa ? 0 : han;
    const total = ko + ja + zh + en;
    if (total < 20) return '';
    const [name, n] = [['Korean', ko], ['Japanese', ja], ['Chinese', zh], ['English', en]].sort((a, b) => b[1] - a[1])[0];
    return n / total >= 0.6 ? name : '';
}

/** v4.8.2: card text says {{user}} and {{char}}, never the persona name the chat log shows on [USER] lines. */
/** v4.9.2: every name the user goes by here: the current persona, plus the names on the user's own chat messages. Read fresh each time. */
function personaNames() {
    const c = ctx();
    const char = String(c.name2 || '').trim();
    const names = [c.name1, ...arr(c.chat).filter(m => m?.is_user).map(m => m.name)].map(x => String(x ?? '').trim());
    return [...new Set(names)].filter(x => x && x !== char && !/\{\{/.test(x)).slice(0, 8);
}

function macroNameRule() {
    const names = personaNames();
    const named = names.length > 0;
    const charName = String(getCurrentCharacter()?.name || '').trim();
    return `MACROS IN CARD TEXT (overrides every proper-noun and language rule): in ready-to-paste card/lorebook text, refer to the user ONLY as {{user}}${named ? ` — never by the persona name${names.length > 1 ? 's' : ''} ${names.map(x => `"${x}"`).join(', ')} that the chat log shows, in any script, spelling or translation, and never by its surname or given name alone. The persona is not a canon name to keep or translate` : ''}. The character this card plays is ALWAYS written {{char}}, in every sentence, possessive, heading and rule ("{{char}} does X", "{{char}}\'s Y")${charName ? ` — never "${charName}", in any script, and never by surname or given name alone` : ''}. The name itself appears only in the one identity line that states it, and where a quoted line or an address list shows what others call {{char}}. Other people keep their own names (also the other characters of a multi-character card). Keep existing macros exactly: {{char}}, {{user}}, <START>.`;
}

/** How every fix the extension suggests is phrased: card-description style positive directives. */
const FIX_STYLE_RULE = [
    'FIX WRITING STYLE — every ready-to-paste fix ("paste", "fix_paste", "card_paste", "text", "content", "rewrite", "after") is written like a card description: positive directives that state what {{char}} does, how {{char}} talks and how {{char}} reacts (Korean: "~해라" / "~한다"; English: "{{char}} does X" or "Do X").',
    '- Describe the wanted behavior instead of banning the unwanted one. Instead of "Don\'t be too polite." write "{{char}} talks bluntly in short sentences and uses casual speech even with strangers."',
    '- Use a negative directive (Don\'t / never / ~하지 마라) ONLY for a real character break: something that contradicts who {{char}} is in canon or in the creator\'s intent. Even then, follow it with what {{char}} does instead.',
    '- Korean explanations of a fix ("fix", "how", "fix_note") also say what to write or add, not only what to remove.',
].join('\n');

function pasteLangRule(cd, { keys = false, fixStyle = true } = {}) {
    const s = getSettings();
    const fixRule = fixStyle ? FIX_STYLE_RULE : '';
    const orig = `${properNounRule(cd)} A name the card or lorebook already writes in one form keeps that form, so one card never mixes two.`;
    const lines = s.pasteKeepLines !== false
        ? 'Spoken lines inside quotes (sample dialogue, example messages, catchphrases, first-message dialogue) stay in the language the character speaks in the chat, so the voice and dialect are preserved.'
        : 'Spoken lines are written in English too.';
    const keyLine = keys ? 'Lorebook trigger KEYWORDS are an exception: they stay in the languages people actually type in chat (Korean names, nicknames, plus original-script names).' : '';
    if (s.pasteLang === 'card') {
        const lang = cardMainLanguage();
        return [
            `PASTE TEXT LANGUAGE: ready-to-paste card/lorebook text ("paste", "text", "content", "rewrite") is written in the SAME language and style as the card${lang ? ` (this card is written mainly in ${lang})` : ''}. When a paste goes into one specific field, match that field's language and formatting. Do not translate the card. Explanations stay in Korean.`,
            `- ${macroNameRule()}`,
            `- ${USER_EDIT_RULE}`,
            keyLine,
            fixRule,
        ].filter(Boolean).join('\n');
    }
    if (s.pasteLang === 'ko') return ['PASTE TEXT LANGUAGE: ready-to-paste card/lorebook text ("paste", "text", "content", "rewrite") is written in Korean. Explanations stay in Korean.', orig, `- ${macroNameRule()}`, `- ${USER_EDIT_RULE}`, keyLine, fixRule].filter(Boolean).join('\n');
    return [
        'PASTE TEXT LANGUAGE — overrides any other instruction about the language of ready-to-paste text ("paste", "text", "content", "rewrite", new lore entries):',
        '- Write it in concise English to save tokens: compact descriptive or imperative sentences, no filler, no Korean grammar. Explanations, problems and reasons stay in Korean.',
        `- ${orig}`,
        `- ${lines}`,
        `- ${macroNameRule()}`,
        `- ${USER_EDIT_RULE}`,
        keyLine ? `- ${keyLine}` : '',
        fixRule,
    ].filter(Boolean).join('\n');
}

/**
 * v4.17.0: the saved reference style as one prompt block — its rules, the devices that made it fun and, for
 * writing jobs (samples: true), real replies. Examples carry a style better than a description of it alone.
 */
function funStyleBlock({ samples = false } = {}) {
    const s = getSettings();
    if (!String(s.funReference || '').trim()) return '';
    const st = s.funReferenceStyle || {};
    const parts = [`CREATOR'S PROVEN FUN STYLE (their own bot that plays well — match this approach). These notes never decide the output language; follow the language rule of the task:\n${truncate(String(s.funReference).replace(/^\(.*기준\)\n/, ''), 2500)}`];
    const dev = arr(st.devices).map(x => String(x).trim()).filter(Boolean);
    if (dev.length) parts.push(`FUN DEVICES of that bot (what happens in play and why it is fun). TRANSLATE each one: find what plays the same role for THIS character in their own facts. Skip a device that does not suit them; never import the other character's traits, habits or lines:\n${truncate(dev.map(x => `- ${x}`).join('\n'), 3000)}`);
    const ex = arr(st.replies).map(x => String(x).trim()).filter(Boolean);
    if (samples && ex.length) parts.push(`REAL REPLIES the creator enjoyed, from ANOTHER character. Study rhythm, how much is left unsaid, how narration and lines trade off, where the surprise lands. NEVER reuse their content, names, props or phrases:\n${ex.map((x, i) => `<<${i + 1}>>\n${truncate(x, 700)}`).join('\n')}`);
    return parts.join('\n\n');
}

/** Extra guidance: the creator's direction + change discipline + proven style + protected parts. */
function funGuard(charData, { style: withStyle = true } = {}) {
    const parts = [botTypeGuide(charData), caehGuide(charData), changeDiscipline(charData), FUN_PRINCIPLES].filter(Boolean);
    const style = withStyle ? funStyleBlock() : ''; // false: the caller already sent it with samples
    if (style) parts.push(style);
    const dir = chosenDirectionBlock(charData);
    if (dir) parts.push(dir);
    const protect = charData?.funProfile?.protect || [];
    if (protect.length) {
        parts.push(`PROTECTED PARTS OF THIS CARD (do not remove, shorten or dilute):\n${protect.slice(0, 20).map(p => `- ${p.what}${p.quote ? `: "${truncate(p.quote, 160)}"` : ''}`).join('\n')}`);
    }
    const dull = arr(charData?.funProfile?.result?.dull).filter(x => x?.what).slice(0, 5); // v4.22.0
    if (dull.length) parts.push(`WHAT MAKES THIS BOT DULL RIGHT NOW (found in its own replies — do not add more of it, reduce it when you can):\n${dull.map(x => `- ${x.what}${x.cause ? ` (cause: ${x.cause})` : ''}`).join('\n')}`);
    return parts.join('\n\n');
}

const FUN_IMPACT_DOC = '"fun_impact": "+"|"0"|"-" (does this change make the roleplay MORE fun, neutral, or LESS fun?), "fun_note": "<one line: how it affects fun>", "continuity": "safe"|"risk" (risk = the character would feel noticeably different in an ongoing chat: voice, attitude or distance toward {{user}} changes)';

function contBadge(c) {
    return String(c ?? '').trim() === 'risk' ? `<span class="bt-tag bt-cont-risk" title="적용하면 하던 채팅에서 성격·말투가 달라진 게 티 날 수 있어요">${ico('link-slash')}하던 채팅 주의</span>` : '';
}

function funBadge(impact, note = '') {
    const k = String(impact ?? '').trim();
    if (k === '+') return `<span class="bt-tag bt-fun-up" title="${escapeHtml(note)}">${ico('face-smile')}재미 ↑</span>`;
    if (k === '-' || k === '−') return `<span class="bt-tag bt-fun-down" title="${escapeHtml(note)}">${ico('triangle-exclamation')}재미 ↓ 주의</span>`;
    return '';
}

function collectCard(char) {
    const c = ctx();
    let fields = {};
    try {
        fields = c.getCharacterCardFields?.() ?? {};
    } catch (e) {
        console.warn(LOG, 'getCharacterCardFields failed', e);
    }
    const parts = [];
    const add = (label, v) => { if (v && String(v).trim()) parts.push(`### ${label}\n${String(v).trim()}`); };
    add('Name', char?.name);
    add('Description', fields.description ?? char?.description);
    add('Personality', fields.personality ?? char?.personality);
    add('Scenario', fields.scenario ?? char?.scenario);
    add('First message', fields.firstMessage ?? char?.first_mes);
    add('Example dialogue', fields.mesExamples ?? char?.mes_example);
    add('System prompt', fields.system);
    add('Post-history instructions', fields.jailbreak);
    add("Character's note", fields.charDepthPrompt);

    if (getSettings().includeLorebook) {
        const entries = char?.data?.character_book?.entries ?? [];
        const lore = entries
            .filter(e => e && e.enabled !== false && e.content)
            .map(e => `- [${arr(e.keys).slice(0, 4).join(', ') || e.comment || 'entry'}] ${String(e.content).trim()}`)
            .join('\n');
        add('Embedded lorebook', truncate(lore, 8000));
    }
    return parts.join('\n\n');
}

/** Room for the chat in one request, and the least every message keeps when the chat is longer than that. */
const CHAT_LOG_CHARS = 60000;
const CHAT_MSG_MIN = 1500;

/** v4.31.0: characters each message may take so that all fit. Short messages leave their room to long ones; whole messages whenever possible. */
function msgCap(lengths, total = CHAT_LOG_CHARS, min = CHAT_MSG_MIN) {
    let left = total;
    const list = [...lengths].sort((a, b) => a - b);
    for (const [i, n] of list.entries()) {
        const share = Math.floor(left / (list.length - i));
        if (n > share) return Math.max(min, share);
        left -= n;
    }
    return Infinity;
}

/** Shortens a text in the middle: how a reply ends matters as much as how it starts. */
function clipMiddle(s, n) {
    s = String(s ?? '');
    if (s.length <= n) return s;
    const head = Math.ceil(n * 0.6);
    return `${s.slice(0, head)}\n…(${(s.length - n).toLocaleString()} characters left out here; do not judge them)…\n${s.slice(s.length - (n - head))}`;
}

function collectChatLog(limit) {
    const { chat } = ctx();
    const part = chat.filter(m => m && !m.is_system && typeof m.mes === 'string').slice(-limit);
    const cap = msgCap(part.map(m => m.mes.length));
    return part.map(m => `${m.is_user ? '[USER] ' : '[BOT] '}${m.name}: ${clipMiddle(m.mes, cap)}`).join('\n\n');
}

/**
 * The chat part that gets graded. Each item keeps its index in ctx().chat (= SillyTavern's
 * message number / mesid), so evidence can point back to the exact message.
 * range = { from, to } picks messages by number; otherwise the last `limit` messages.
 */
function evalSlice(limit, range = null) {
    const list = arr(ctx().chat).map((m, idx) => ({ m, idx })).filter(({ m }) => m && !m.is_system && typeof m.mes === 'string');
    if (range) return { list, part: list.filter(x => x.idx >= range.from && x.idx <= range.to), head: list.filter(x => x.idx < range.from) };
    const part = list.slice(-Math.max(1, Number(limit) || 20));
    return { list, part, head: list.slice(0, list.length - part.length) };
}

const evalLine = ({ m, idx }, n) => `[#${idx}] ${m.is_user ? '[USER] ' : '[BOT] '}${m.name}: ${clipMiddle(m.mes, n)}`;

/** Message numbers that appear in a numbered chat log. */
function logMsgIds(log) {
    return new Set([...String(log || '').matchAll(/^\[#(\d+)\]/gm)].map(x => Number(x[1])));
}

/**
 * Chat log for grading, every message numbered [#N]. When the graded part does not reach the
 * start of the chat, the opening (first bot message + the first few {{user}} messages) is added on
 * top, because that is where {{user}} usually sets up the situation ("we are already close", time skips…).
 */
function collectEvalChatLog(limit, range = null) {
    const { part, head } = evalSlice(limit, range);
    const cap = msgCap(part.map(x => x.m.mes.length));
    const tail = part.map(x => evalLine(x, cap)).join('\n\n');
    if (!head.length) return tail;
    const opening = chatOpeningItems(head);
    if (!opening.length) return tail;
    const openText = opening.map(x => evalLine(x, 800)).join('\n\n');
    return `[Chat opening — sets up the situation; earlier than the graded part]\n${openText}\n\n[… messages skipped …]\n\n[${range ? 'Chosen messages' : 'Recent messages'} — grade these]\n${tail}`;
}

/** From messages that come before the part a prompt shows: the first bot message + the first few {{user}} messages. */
function chatOpeningItems(head) {
    const opening = [];
    const firstBot = head.find(x => !x.m.is_user);
    if (firstBot && head.indexOf(firstBot) < 2) opening.push(firstBot);
    opening.push(...head.filter(x => x.m.is_user).slice(0, 3));
    return opening.sort((a, b) => a.idx - b.idx);
}

/**
 * The chat opening as its own prompt block when it lies before the last `limit` messages, else ''.
 * For prompts built on collectChatLog: {{user}} usually sets up the situation there.
 */
function chatOpeningBlock(limit) {
    const opening = chatOpeningItems(evalSlice(limit).head);
    if (!opening.length) return '';
    return `[Chat opening — sets up the situation (relationship, time, AU, OOC notes); context only, earlier than the messages below]\n${opening.map(({ m }) => `${m.is_user ? '[USER] ' : '[BOT] '}${m.name}: ${truncate(m.mes, 800)}`).join('\n\n')}`;
}

/**
 * Checks a message-number range against the open chat. Swaps a reversed range, clamps it to the
 * chat and returns { from, to, note } — or { error } when nothing in it can be graded.
 */
function resolveEvalRange(from, to) {
    const last = arr(ctx().chat).length - 1;
    if (last < 0) return { error: '채팅에 메시지가 없어요' };
    let a = Number.isFinite(Number(from)) && String(from).trim() !== '' ? Math.round(Number(from)) : 0;
    let b = Number.isFinite(Number(to)) && String(to).trim() !== '' ? Math.round(Number(to)) : last;
    if (a > b) [a, b] = [b, a];
    const ca = Math.max(0, Math.min(last, a));
    const cb = Math.max(0, Math.min(last, b));
    const { part } = evalSlice(0, { from: ca, to: cb });
    if (!part.some(x => !x.m.is_user)) return { error: `#${ca}~#${cb}에 봇 답장이 없어요. 범위를 넓혀 주세요.` };
    const note = (ca !== a || cb !== b) ? `채팅 범위에 맞춰 #${ca}~#${cb}${josa(cb, '으로/로')} 바꿨어요 (이 채팅은 #0~#${last})` : '';
    return { from: ca, to: cb, note };
}

