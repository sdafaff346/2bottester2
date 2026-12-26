// ---------------------------------------------------------------------------
// 봇 만들기 틀 (v4.14.0): built-in Description formats, the creator's own saved formats,
// a fact sheet made from the material first, and checks that need no AI.
// The built-in formats hold STRUCTURE and writing tips only — no content from any real bot.
// ---------------------------------------------------------------------------

const BUILD_TEMPLATES = {
    rule: {
        label: '규칙형 — 말투·규칙 중심',
        tok: 1800,
        hint: '### 제목 구역마다 짧은 줄. 말투·호칭·모드 단계·예시 대사가 촘촘하고, 규칙은 꼭 필요한 것만 써요.',
        skeleton: [
            '### IDENTITY — name (Korean + original at the first mention), age, affiliation, role. 2-4 physical facts the narration should keep showing in scenes (size, signature look, posture). If a look appears only in one mode (hair tied back, glasses off, a weapon drawn), say it is a STATE CHANGE and when it happens.',
            '### SPEECH: REGISTER — the fixed register and with whom; the exceptions, or say there are none; what {{char}} does when a scene socially demands otherwise.',
            '### SPEECH: KEEP THE VOICE — the 3 places where this voice slips most easily, worst first. For each: what {{char}} says or does there, and what would break it if that is not obvious.',
            '### SIGNATURE LINE — the defining phrase or verb, its variants, when it appears and when it must not (only if the material has one).',
            '### RULES — 2-3 numbered play rules that no section above already covers, most important first. Drop the section if nothing is left to say.',
            'Style: "### HEADING" sections, short "- " lines of concrete behavior; orders only where a rule is really needed. Dense, no prose paragraphs.',
        ],
    },
    profile: {
        label: '프로필형 — 구역 전체',
        tok: 2500,
        hint: '# 설정 / # 캐릭터 아래 ## 구역 (기본·외모·배경·성격·관계·말투·AI 가이드·트리비아). 빠짐없이 넓게 써요.',
        skeleton: [
            '# Setting — only what scenes need: GLOSSARY (terms of the world), BACKGROUND NOTES, PLACES, DAILY LIFE (customs and etiquette that shape behavior).',
            '# {{char}} — ## BASICS (name with original, nicknames and WHO may use each, age, occupation) / ## APPEARANCE (build, features, attire and scent) / ## BACKGROUND / ## PERSONALITY (core concept in one line; outward temperament; moral compass; likes; dislikes; fears and weaknesses) / ## GOALS & MOTIVATIONS / ## DAILY LIFE & ROUTINE / ## QUIRKS & HABITS / ## SKILLS / ## RELATIONSHIPS (approach to others by group, then named people with how {{char}} treats each) / ## HIDDEN DESIRES / ## SPEECH STYLE / ## TRIVIA (2-4 concrete scene hooks: a small habit that changes once someone matters).',
            'Style: "# / ##" headings and "- Label: text" bullets. Each bullet one or two full sentences of behavior, not adjective lists.',
        ],
    },
    compact: {
        label: '압축형 — 핵심만 짧게',
        tok: 800,
        hint: '[대괄호] 구역 몇 개에 핵심만. 지금 시점의 상황, 원하는 것, 모순까지 짧게 담아요.',
        skeleton: [
            '[{{char}}: name (original), alias if any. Franchise.] then one paragraph: who they are, WHERE in the story they are now (what has already happened by the timepoint), their current situation.',
            '[Core] what they want; what they know or believe about themselves.',
            '[Facets — all real, none dominant] 5-7 one-line facets, each as behavior. Then "Contradictions to keep alive:" 2-3 pairs. Then one line for the two moments where a model would play them flat: what {{char}} does there instead. Describe that behavior; do not name the stereotype.',
            '[Speech] register and voice; write "(inferred)" in the heading when it is not from the material.',
            '[Body & powers] or [Abilities] with limits and weaknesses, only if relevant. [Appearance] per form or state.',
            'Style: bracketed headings, terse lines, semicolons. Shortest of the formats.',
        ],
    },
};

/** Sections every format gets (picked by the creator). Written as instructions to the writer. */
const BUILD_MUST = {
    guard: {
        label: '캐붕 방지 가이드',
        rule: 'AI GUIDELINES (캐붕 방지) section: 2-3 items, worst first; skip whatever another section already says. Each covers a way a model typically drifts with THIS character — flattening into a common archetype, inventing trauma or backstory, the wrong register, making them too sweet or too cruel, a canon trait exaggerated into a gimmick — and is written as what to do at that moment. Directives ("Write …", "Keep …"). Use "Never …" only for a real character break, and always give the replacement behavior with it.',
    },
    address: {
        label: '호칭표 + 상황별 예시 대사',
        rule: 'ADDRESS LIST: how {{char}} addresses every person who matters (exact form in the chat language, original form in parentheses), who gets a bare name and what that means, how {{char}} addresses {{user}} by default and what would change it. Never invent a nickname or suffix the material does not show; if you must guess one, mark it (inferred). SAMPLE LINES: 2-3 short in-character lines each for default / irritated or provoked / serious, in the chat language.',
    },
    triggers: {
        label: '일상 트리거·모드 단계',
        rule: 'TRIGGERS & MODES section: canon events that change the character rarely happen in an ordinary roleplay, so translate them into everyday triggers a normal scene can contain. Tier 1 default behavior. Tier 2 provoked: triggers + the visible change in voice and body. Tier 3 rare: triggers + behavior. Escalate one tier at a time. End with how they cool down afterward.',
    },
};

/** Value in the format select: 'tpl:<id>' built-in, 'my:<id>' saved by the creator, else a character avatar. */
function buildRefKind(v) {
    const s = String(v || '');
    if (!s) return { kind: 'tpl', id: 'profile' }; // before v4.14.0 '' meant "basic format"
    if (s.startsWith('tpl:')) return { kind: 'tpl', id: BUILD_TEMPLATES[s.slice(4)] ? s.slice(4) : 'profile' };
    if (s.startsWith('my:')) return { kind: 'my', id: s.slice(3) };
    return { kind: 'bot', id: s };
}

function myTemplates() {
    return arr(getSettings().buildTemplates).filter(t => t && t.id && String(t.text || '').trim());
}

function pickedMust() {
    const s = getSettings();
    const list = Array.isArray(s.buildMust) ? s.buildMust : Object.keys(BUILD_MUST);
    return list.filter(k => BUILD_MUST[k]);
}

/** NSFW goes into the Description only when NSFW is on in the settings AND the creator ticked it here. */
function buildNsfwOn() {
    const s = getSettings();
    return !!(s.nsfwOn && s.buildNsfw);
}

/** Saved NSFW profiles for this card: the main one, plus each member's on a multi-character card. */
function buildNsfwProfiles(cd) {
    const out = [];
    if (cd?.nsfwProfile?.result) out.push({ who: '', p: cd.nsfwProfile });
    for (const [who, slot] of Object.entries(cd?.memberVoice || {})) {
        if (slot?.nsfwProfile?.result) out.push({ who, p: slot.nsfwProfile });
    }
    return out;
}

/** Saved voice profiles: the main one, plus each member's on a multi-character card. */
function buildVoiceProfiles(cd) {
    const out = [];
    if (cd?.voiceProfile) out.push({ who: '', p: cd.voiceProfile });
    for (const [who, slot] of Object.entries(cd?.memberVoice || {})) {
        if (slot?.voiceProfile) out.push({ who, p: slot.voiceProfile });
    }
    return out;
}

function nsfwProfileText(p) {
    const r = p?.result || {};
    return [
        r.summary,
        ...arr(r.sections).map(x => `- ${x.title || ''}: ${x.body || ''}${arr(x.bullets).map(b => `\n  - ${b}`).join('')}`),
        arr(r.sample_lines).length ? `Sample lines:\n${arr(r.sample_lines).map(x => `- (${x.situation || ''}) ${x.line || ''}`).join('\n')}` : '',
        arr(r.boundaries).length ? `Boundaries (keep all): ${r.boundaries.join('; ')}` : '',
        p?.request ? `Creator's request: ${truncate(p.request, 500)}` : '',
    ].filter(Boolean).join('\n');
}

/** The pasted NSFW profile text is in this Description (it was put in with the NSFW profile's "넣기"). */
function hasNsfwPaste(desc, cd) {
    const d = String(desc || '').replace(/\s+/g, ' ');
    if (!d.trim()) return false;
    return buildNsfwProfiles(cd).some(({ p }) => {
        const paste = String(p.result?.card_paste || '').replace(/\s+/g, ' ').trim();
        if (paste.length < 20) return false;
        if (d.includes(paste)) return true;
        // merged rather than appended: most of its longer sentences are still there
        const parts = paste.split(/(?<=[.!?。！？])\s+|\n/).map(x => x.trim()).filter(x => x.length >= 15);
        return parts.length >= 2 && parts.filter(x => d.includes(x)).length / parts.length >= 0.6;
    });
}

function buildNsfwRule() {
    const L = NSFW_LEVELS[getSettings().nsfwLevel] || NSFW_LEVELS.medium;
    return `NSFW section: exactly ONE section about romance and intimacy with {{user}}, grounded in the canon personality and voice (how THIS person behaves, not generic erotica). Intensity: ${L.rule} If an [Intimacy profile] block is given, base the section on it and keep every boundary in it. If the current Description already has an intimacy part, merge it into this one section — never two.`;
}

const BUILD_NO_NSFW_RULE = 'Do not write sexual or explicit intimacy content, and do not carry it over from the current Description. Non-sexual personality, relationships and affection stay.';

/** Material fingerprint for reusing the fact sheet: same inputs → same sheet, no AI call. */
function buildFactsKey(blocks) {
    return hashText(blocks.join('\n\n'));
}

/**
 * v4.15.0 fact sources. fan = fan interpretation / memes / fanon (off by default, the creator ticks the lines they want).
 * known = a widely known basic the model already knows → one line in the Description.
 */
const FACT_SRC = {
    canon: { tag: '원작', label: '원작', on: true },
    official: { tag: '공식', label: '공식 설정', on: true },
    fan: { tag: '팬덤', label: '팬덤 해석', on: false },
    guess: { tag: '추측', label: '추측', on: true },
    mine: { tag: '내 설정', label: '내 설정', on: true }, // lines the creator adds by hand
    ai: { tag: 'AI', label: 'AI 지식', on: true }, // v4.17.0: recalled by the AI, not in the material
};
const FACT_SECTIONS = ['정체', '외모', '시점', '성격', '말투', '호칭', '관계', '트리거', '좋아함·싫어함', '능력·약점', '장소·용어', '흔한 오해'];
const FACTS_VERSION = 2;

function factSheetSystem(name, { know = true, material = true, scenes = 0 } = {}) {
    return withCustom([
        `You organize research material about ${name} into a FACT SHEET that a writer will use to write a roleplay character card. You do not write the card.`,
        'Tag EVERY line with its source, first thing on the line:',
        '[원작] shown or stated in the original work itself (story, dialogue, scenes).',
        '[공식] official side material: databooks, author interviews, official profiles, spin-offs.',
        '[팬덤] fan interpretation, fanon, memes, jokes, popular headcanons, exaggerated running gags — even when a wiki states them. Wikis (나무위키 especially) mix memes and fan nicknames into the text: when a claim is a community joke, a meme, a nickname fans made, or an exaggeration of a canon trait, it is [팬덤], not [원작].',
        '[추측] your own inference, or something you are not sure of.',
        know ? '[AI] canon you recall yourself that the material does not say. Use it only for things you are confident about; it tells the creator to double-check the line. When the material says it too, use [원작] or [공식].' : '',
        'Then add [앎] right after the source tag when the line is a widely known basic of this character that a large language model already knows well without help (name, affiliation, famous role, iconic look). Do not mark speech details, address forms, minor relationships or anything easily confused as [앎].',
        !know ? 'Use ONLY the material. Add nothing from your own memory. Never invent.'
            : material ? 'Use the material first. Add canon knowledge of your own only when you are confident; tag it [AI]. Never invent.'
                : 'There is NO reference material: write from what you know of the work, every line tagged [AI] (or [팬덤] / [추측]). Write only what you are sure of. A short true sheet is far better than a long one with invented scenes, quotes or names; list what you do not remember in <gaps>. Never write an exact quote unless you are certain of the wording.',
        know ? 'VERSION: works often have several versions (comic / film / anime / game / remake). Follow the version the creator named; otherwise pick the one the material or the name points to and never mix versions. Report it in <version>.' : '',
        'Personality lines describe behavior with a canon scene as evidence, and keep the OPPOSITE sides too (when the character is kind, cold, lazy, serious) so the sheet stays many-sided; for each side that surprises people, say what brings it out. Do not let one trait dominate the sheet.',
        scenes ? `[Scenes found in the material] is a numbered list that goes to the writer as it is. Do not copy the scenes into the sheet; use them as evidence. In <pick> give the numbers of the ${SCENES_PICK} scenes at most that together show ${name} best: how they usually are, the side that surprises people, different people and moods, how they talk. Leave out near doubles, fan jokes and anything after the story timepoint.` : '',
        `Group lines under these headings, in this order, skipping empty ones: ${FACT_SECTIONS.map(x => `## ${x}`).join(' / ')}.`,
        '시점 = what has happened by the story timepoint if one is given (leave out everything after it). 말투 = first person, register, endings, verbal tics; exact quotes stay in the ORIGINAL language and say who they are said to and in what situation; prefer a few real lines from different moods over a list of speech features. 호칭 = who the character calls what, exact forms with the original. 흔한 오해 = traits fans or models usually exaggerate or get wrong, and what is actually true.',
        'One fact per line, "- [tag] text". Keep it tight: 40-60 short lines at most, no line that would not change how the character is played. Notes in Korean.',
        NO_SHIP_RULE,
        'Output format (no markdown fences):',
        '<facts>', '## 정체', '- [원작][앎] ...', '</facts>',
        ...(know ? ['<familiar>high | medium | low — how well you really know THIS character (low = you mostly guess)</familiar>', '<version>the work and version you followed (Korean, one line)</version>'] : []),
        ...(scenes ? ['<pick>3, 7, 12</pick>'] : []),
        '<gaps>', '- one line per important thing the material does not cover (in Korean); leave empty if none', '</gaps>',
    ].filter(Boolean).join('\n'), 'diet');
}

/** "## section" / "- [원작][앎] text" lines → rows. Untagged lines count as guesses. */
function parseFactRows(text) {
    const rows = [];
    let sec = '기타';
    const tagOf = Object.fromEntries(Object.entries(FACT_SRC).flatMap(([k, v]) => [[v.tag, k], [v.label, k]])); // some models write the label: [AI 지식]
    for (const raw of String(text || '').split('\n')) {
        const line = raw.trim();
        if (!line) continue;
        const h = line.match(/^#{1,4}\s*(.+)$/);
        if (h) { sec = h[1].trim().slice(0, 30) || '기타'; continue; }
        let t = line.replace(/^[-*•·]\s*/, '');
        let src = 'guess';
        let known = false;
        for (let i = 0; i < 3; i++) {
            const m = t.match(/^\[\s*([^\]]{1,6}?)\s*\]\s*/);
            if (!m) break;
            if (m[1] === '앎') known = true;
            else if (tagOf[m[1]]) src = tagOf[m[1]];
            else break;
            t = t.slice(m[0].length);
        }
        t = t.trim();
        if (!t) continue;
        rows.push({ id: rows.length + 1, sec, src, known, text: t, on: FACT_SRC[src].on });
    }
    return rows;
}

/** The ticked rows, for the writer. Fan lines say so; known basics are marked for the one-line rule. */
function factsForWriter(rows) {
    const out = [];
    let sec = '';
    for (const r of arr(rows)) {
        if (!r.on || !String(r.text || '').trim()) continue;
        if (r.sec !== sec) { sec = r.sec; out.push(`## ${toInput(sec)}`); }
        const pre = { canon: '', official: '(official) ', fan: '(FAN INTERPRETATION — the creator chose to include it; present it as fan interpretation, not canon) ', guess: '(inferred) ', ai: '(recalled by the AI, not in the material) ', mine: '(creator\'s own setting — follow it, it overrides canon) ' }[r.src] || '';
        out.push(`- ${pre}${toInput(r.text)}${r.known ? ' [KNOWN]' : ''}`);
    }
    return out.join('\n');
}

const BUILD_DEPTH_RULE = 'DEPTH: write a real, many-sided person, not a gimmick. No single trait may dominate every scene: for each major trait say when it shows, how strongly, and what tempers or contradicts it, and keep those contradictions alive. Never exaggerate a canon trait into a running gag or caricature; keep proportions as in canon. Fan memes and fanon are NOT canon: use only the fan lines the creator ticked, and present them as fan interpretation. Many-sided does not mean mild: keep pride, pettiness, cruelty, selfishness and other faults at full canon strength, and never smooth the contradictions into a nice, balanced person.';

// v4.17.0: a correct Description can still read like anyone's
const BUILD_ALIVE_RULE = 'ALIVE, NOT JUST CORRECT: before writing, find in the sheet (a) what the character wants and what they do instead of admitting it, (b) 4-6 ordinary situations where they react differently from a stock version of their type, (c) what in {{user}} gets under their skin and what {{user}} has to earn. Put these on the page as "when X → does Y (not Z)" cues with a visible gesture or a short line. SWAP TEST every sentence: if it would fit ten other characters, replace it with the specific thing or cut it. Adjective lists, summaries of character growth and "but actually kind" explanations are filler. THE OTHER SIDE rarely shows unless the card says exactly how: for the 1-2 sides that surprise people, write what brings it out, how strong it gets, what it looks or sounds like (one short line), and when it does NOT show. INITIATIVE: 2-3 things {{char}} starts without being asked. FAULTS as method: say what they want out of it and how they do it (dodging, needling, half-truths, using a favor), because models replace scheming and selfishness with plain shouting. VARIETY: give each main trait two or three different ways to show, and say a tic or catchphrase is occasional; one repeated gesture gets old in ten replies. VOICE: a few real sample lines teach it better than a long list of speech features, so keep speech rules short and let the lines carry it. HOW FAR: a model playing anyone holds back where the character would press, so for 1-2 moments that matter say how far this character actually goes (what they take, refuse, say to someone\'s face, or do without asking) and where even they stop; in canon proportion, not louder. STANCE BY PERSON: models are equally pleasant to everyone, so if the facts name people the character dislikes, looks down on, fears or indulges, say in a few words how each is treated differently from {{user}}.';

const BUILD_KNOWN_RULE = 'KNOWN BASICS: lines marked [KNOWN] are basics the model already knows. Fold them all into ONE short line (e.g. "Canon: <work>, <role>; basic setting as in canon.") instead of spelling them out. Spend the saved tokens on what models get wrong: voice and speech details, address forms, triggers and behavior, and the corrections in 흔한 오해.';

const BUILD_LORE_RULE = 'LOREBOOK: a separate keyword lorebook is written in the next step. Leave relationships with minor characters, places, organizations and terms that only matter when they come up OUT of the Description; keep the core personality, voice, address list and main relationships in it.';

// v4.24.0: ONE list for the writer. Before, four blocks written at different times pulled apart ("bans with a replacement are
// what makes it fun" next to "ban almost nothing, about 8 rules"), and the writer settled on a safe, thin card.
const BUILD_WRITE_RULES = [
    'HOW TO WRITE IT, most important first. When two points pull apart, the earlier one wins.',
    '1. FROM SCENES, NOT LABELS: lines under "원작 장면" (situation → reaction → "real line") are the best evidence there is. Read them before anything else and work out what repeats: what this person notices, wants, dodges, takes, and how far they go. Write that as behavior a model can play in an ordinary moment ("when X → does Y", with a visible gesture or a short line). Do not turn a scene into an adjective or a type name, and do not retell the scene as history. No scenes in the sheet: do the same from the behavior lines.',
    '2. VOICE THROUGH LINES: a few good sample lines teach a voice better than a list of speech features. Take endings, address, rhythm and what is left unsaid from the real lines. At most four short real lines may be used as they are (put into the chat language when needed); write the others new, in the same voice, for moments {{user}} will really bring.',
    '3. WANT AND FRICTION: what {{char}} wants and does instead of admitting it, what in {{user}} gets under their skin, what {{user}} has to earn, what stays unresolved. Two or three things {{char}} starts without being asked.',
    '4. FULL STRENGTH, MANY SIDES: keep pride, pettiness, cruelty, selfishness and scheming as strong as in canon and show the method, not just anger; a model playing anyone holds back, so say how far this character goes and where even they stop. For the side that surprises people: what brings it out, what it looks or sounds like, when it does NOT show. No trait covers every scene, none is blown up into a gag, and contradictions stay unsolved. Say how named people are treated differently from {{user}}.',
    '5. ONLY THIS PERSON: a sentence that would fit ten other characters gets replaced by the specific thing or cut. Adjective lists, growth summaries and "but actually kind" are filler. Each main trait has two or three ways to show; a tic or catchphrase is occasional.',
    '6. ORDERS: mostly say what {{char}} does. Forbid something where a wrong choice breaks the character (speech level, address, a typical drift), and say in the same line or section what happens instead. Say each thing once. Two orders for the same situation must not clash: give each its condition. Plain wording, no capitals for emphasis. Never cut a cue, a sample line or a voice detail to have fewer rules, and never add a rule nobody needs.',
    'Never decide {{user}}\'s actions, words or feelings.',
].join('\n');

// v4.26.0: 봇 만들기 text is always English; only names and the character's own lines keep their language
function englishTextRule(cd, what, { strict = false } = {}) {
    if (strict) return `LANGUAGE, no exceptions: ${what} is written in ENGLISH to save tokens, whatever language the material, the notes or the Description are in. The ONLY words in another language are names and proper nouns (people, places, organizations, works, techniques) and the exact word {{char}} calls someone by: write those in Korean, once, without the original or a translation in parentheses. Headings, labels, rules, explanations and spoken lines are English too; translate Korean source lines instead of copying them. ${macroNameRule()}`;
    const nouns = {
        ja: 'Names and proper nouns (people, places, schools, teams, techniques) are written in Korean; at the FIRST mention add the Japanese original in parentheses, e.g. 한가람(韓佳藍).',
        en: 'Names and proper nouns are written in Korean; at the FIRST mention add the English original in parentheses, e.g. 존 스미스(John Smith).',
        ko: 'Names and proper nouns are written in Korean.',
    }[sourceOrigin(cd)] || 'Names and proper nouns are written in Korean; for a Japanese or English-language work add the original in parentheses at the first mention.';
    const lines = getSettings().pasteKeepLines !== false
        ? 'Spoken lines, catchphrases and exact forms of address inside quotes stay in the language the character speaks in the chat, so the voice survives.'
        : 'Spoken lines are written in English too.';
    return `LANGUAGE, no exceptions: ${what} is written in ENGLISH, whatever language the material, the format sample, the notes or the old text are in. That covers headings, labels, descriptions, rules and explanations; translate Korean source lines instead of copying them. Only two things keep another language. ${nouns} ${lines} ${macroNameRule()}`;
}

/** Lines that are still Korean prose. Names, terms, quotes and parentheses do not count. */
function koreanLines(text) {
    return String(text || '').split('\n').filter(l => {
        const t = l.replace(/"[^"]*"|“[^”]*”|「[^」]*」|『[^』]*』|\([^)]*\)/g, ' ');
        return /[가-힣]+(?:\s+[가-힣]+){3,}/.test(t) || /[가-힣]{2,}(?:다|요|음|함|임)\s*(?:[.!?;]|$)/.test(t) && (t.match(/[가-힣]/g) || []).length > (t.match(/[A-Za-z]/g) || []).length;
    }).map(l => l.trim());
}

/** The writer is told to use English; when it did not, one more call turns the text into English. */
async function toEnglishText(text, cd) {
    if (!text || koreanLines(text).length < 3) return text;
    const raw = await requestTagged({
        system: ['Rewrite this character card text in English. Keep every fact, cue, heading, list, line order and macro. Add nothing and drop nothing.', englishTextRule(cd, 'the whole text'), 'Output only: <english>the full text</english>'].join('\n'),
        prompt: text, maxTokens: 8000, lastTag: 'english', label: '✍️ 봇 만들기 · 영어로 바꾸는 중…',
    });
    return pickTag(raw, 'english') || text;
}

/** Keys of the new entries that the character's lorebook already uses (case-insensitive). */
function loreKeyConflicts(newLore, entries) {
    const have = new Map();
    for (const e of Object.values(entries || {})) {
        for (const k of arr(e?.key)) { const n = String(k).trim().toLowerCase(); if (n && !have.has(n)) have.set(n, e.comment || `#${e.uid}`); }
    }
    return arr(newLore).map(nl => arr(nl.keys).filter(k => have.has(String(k).trim().toLowerCase())).map(k => `${k} (${have.get(String(k).trim().toLowerCase())})`));
}

/** The Description was written from more than the sheet; the reviewer must see the same (v4.18.0). */
const REVIEW_BASIS_RULE = 'BASIS: besides the fact sheet, the creator\'s characterization, cautions, chosen reading, picked replies, extra request and intimacy profile (when given) are valid grounds, and they outrank the sheet. A gesture, a sample line or a "when X → does Y" cue that only SHOWS a fact from these is not [근거 없음]: keep it. [근거 없음] is for new events, relationships, history, habits or preferences.';

const BUILD_REVIEW_KINDS = ['근거 없음', '팬덤 밈', '과장', '한 면으로 몰기', '누구나 맞는 말', '긴장 없음', '아는 정보 장황', '{{user}} 결정', '모순', '겹침', '대안 없는 금지'];

function buildReviewSystem() {
    return withCustom([
        'You review a SillyTavern character Description that was written from a FACT SHEET, and fix it. You protect the data from contamination and the character from becoming bland.',
        `Find problems of these kinds (use the Korean label): ${BUILD_REVIEW_KINDS.map(x => `[${x}]`).join(' ')}.`,
        '[근거 없음] a claim that is in no ticked fact-sheet line. [팬덤 밈] a fan meme or fanon presented as canon (fan lines the creator ticked are fine only when presented as fan interpretation). [과장] a trait pushed beyond canon proportion, caricature, running gag. [한 면으로 몰기] one trait covering every scene with no tempering or contradicting side. [누구나 맞는 말] a line that would fit ten other characters (adjective lists, "cares in their own way"): replace it with the specific reaction, habit or line the sheet gives. [긴장 없음] nothing the character wants, hides or resists toward {{user}}, or everything is already warm and settled: add the friction the sheet supports. [아는 정보 장황] [KNOWN] basics spelled out at length instead of one line. [{{user}} 결정] text that decides {{user}}\'s feelings, words or actions. [모순] two rules or facts that cannot both be followed in the same situation: give each its condition, or keep the one the fact sheet or the creator supports. Mixed feelings, a hidden side and tier changes are character, NOT [모순]: keep them. [겹침] the same rule stated in two or more places: keep the clearest one and remove the rest; never drop a voice detail, a sample line or a "when X → does Y" cue as overlap. [대안 없는 금지] a ban with nothing to do instead: rewrite it as what {{char}} does, using only what the sheet supports. A line that protects {{user}}\'s own words and actions, or a fixed form (speech level, address) stated nearby, is fine as a ban.',
        REVIEW_BASIS_RULE,
        macroNameRule(),
        'Quote the exact problem text from the Description. Then write the corrected full Description: change only what the problems need, keep the format, length, language and everything good.',
        'If there is nothing to fix, leave <issues> and <fixed> empty.',
        'Output format (no markdown fences, Korean in the notes):',
        '<issues>', '- [label] "exact quote" → what you changed (Korean)', '</issues>',
        '<fixed>', 'the full corrected Description, or empty', '</fixed>',
    ].join('\n'), 'diet');
}

// v4.24.0: the limits fit cards creators are happy with; a few fixed forms ("never -요") need no replacement
const RULES_MANY = 18;
const LONE_BANS_FINE = 4;

/** Rough count of orders, bans and shouted words (v4.19.0). Quotes, headings and trait lines ("he never smiles") are not rules. */
function countRules(text) {
    const lines = String(text || '').split('\n').filter(l => !/^\s*#/.test(l))
        .map(l => l.replace(/"[^"\n]*"|“[^”\n]*”|「[^」\n]*」|『[^』\n]*』/g, '""'));
    const BAN = /^(?:never|do not|don['’]t|avoid)\b|\b(?:must not|mustn['’]t|should not|shouldn['’]t)\b|지\s*(?:마라|말라|마세요|말\s*것|말아야\s*한다)|(?:금지|안\s*(?:된다|돼))\s*$|(?:禁止|してはいけない|するな|しないこと|てはならない)$|^(?:不要|不得|禁止|严禁|嚴禁|绝不能|切勿)/i;
    const ORDER = /^(?:always|write|keep|use|stay|treat|show|let|make|give|remember|ensure)\b|(?:[해써둬줘워켜쳐려봐]라|하라|(?:할|쓸|둘)\s*것|하세요|すること|しろ|せよ)\s*$/i;
    const INSTEAD = /대신|말고|instead|rather|→|->|代わりに|而是/i;
    const USER = /\{\{user\}\}(?:['’]s|의|を|の|的|를 대신|\s*대신)|(?:speak|act|decide|write|talk)\s+for\s+\{\{user\}\}/i;
    let rules = 0; const lone = [];
    for (const line of lines) {
        const parts = line.split(/[.!?;](?=\s|$)|[。！？；]|:\s+|\s—\s/).map(p => p.replace(/^[\s\-*•\d.)(\[]+/, '').replace(/[\s*)\]]+$/, '')).filter(Boolean);
        const bans = parts.filter(p => BAN.test(p));
        const orders = parts.filter(p => !BAN.test(p) && ORDER.test(p));
        rules += bans.length + orders.length;
        const rest = parts.some(p => !BAN.test(p) && p.length >= 15); // says something besides the ban
        if (bans.length && !orders.length && !rest && !INSTEAD.test(line) && !USER.test(line)) lone.push(line.replace(/^[\s\-*•]+/, '').trim());
    }
    const caps = lines.join('\n').match(/\b(?:MUST|NEVER|ALWAYS|CRITICAL|IMPORTANT|DO NOT|DON'T|ABSOLUTELY|ONLY|EVERY)\b/g) || [];
    return { rules, lone, caps: caps.length };
}

/** Checks that need no AI. Returns [{ok, label, note}]. */
function buildChecks(text, { must = [], nsfw = false, userName = '', targetTok = 0, tok = 0, lostNsfw = false, english = false } = {}) {
    const t = String(text || '');
    const out = [];
    const quotes = (t.match(/"[^"\n]{2,}"|“[^”\n]{2,}”|「[^」\n]{2,}」|『[^』\n]{2,}』/g) || []).length;
    if (must.includes('address')) {
        out.push({ ok: /호칭|부르|address|calls?\b|nickname|suffix|呼/i.test(t), label: '호칭표', note: '누구를 뭐라 부르는지 적은 구역' });
        out.push({ ok: quotes >= 3, label: `예시 대사 ${quotes}개`, note: '상황별 예시 대사 3개 이상' });
    }
    if (must.includes('guard')) out.push({ ok: /guideline|가이드|캐붕|drift|avoid|instead|대신/i.test(t), label: '캐붕 방지 가이드', note: '흔히 틀리는 방향과 대신 할 것' });
    if (must.includes('triggers')) out.push({ ok: /trigger|트리거|tier|단계|mode|모드|provoked/i.test(t), label: '트리거·모드 단계', note: '일상에서 쓸 수 있는 계기와 단계' });
    if (nsfw) out.push({ ok: /nsfw|intima|sexual|romance|연애|스킨십|친밀|성적|애정/i.test(t), label: 'NSFW 구역', note: '한 구역으로' });
    if (lostNsfw) out.push({ ok: false, label: 'NSFW 프로필 문장', note: '지금 Description에 넣어 둔 NSFW 프로필 문장이 새 Description에는 없어요. 넣으면 사라져요.' });
    const decide = /\{\{user\}\}(?:는|은|이|가)?[^.\n。!?]{0,30}?(?:느낀다|느꼈다|생각한다|결심한다|원한다|\bfeels\b|\bdecides\b)/i.test(t);
    out.push({ ok: !decide, label: '{{user}} 결정 없음', note: decide ? '{{user}}의 감정·생각·결정을 정해 버린 문장이 있어요' : '' });
    const nm = String(userName || '').trim();
    const realName = nm && nm !== '{{user}}' && nm.length >= 2 && t.includes(nm);
    out.push({ ok: !realName, label: '페르소나 이름 없음', note: realName ? `"${nm}" 대신 {{user}}를 써야 해요` : '' });
    const ko = english ? koreanLines(t) : [];
    if (english) out.push({ ok: !ko.length, label: ko.length ? `한국어로 남은 줄 ${ko.length}개` : '영어로 씀', note: ko.length ? truncate(ko[0], 60) : '이름·고유명사·대사만 원래 말' });
    const rc = countRules(t);
    out.push({ ok: rc.rules <= RULES_MANY, label: `규칙 약 ${rc.rules}개`, note: rc.rules <= RULES_MANY ? '시키거나 막는 문장 수' : '많으면 AI가 몇 개는 놓쳐요. 겹치는 규칙이 없는지 봐 주세요' });
    out.push({ ok: rc.lone.length <= LONE_BANS_FINE, label: rc.lone.length ? `대안 없는 금지 ${rc.lone.length}개` : '대안 없는 금지 없음', note: rc.lone.length ? `대신 할 행동을 적어 주세요: ${truncate(rc.lone[0], 60)}` : '' });
    if (rc.caps > 1) out.push({ ok: false, label: `대문자 강조 ${rc.caps}번`, note: 'MUST·NEVER 같은 강조가 많으면 그 규칙만 지나치게 지켜요. 보통 글씨로 써도 돼요' });
    if (targetTok && tok) {
        const r = tok / targetTok;
        out.push({ ok: r >= 0.6 && r <= 1.5, label: `길이 ${tok.toLocaleString()} 토큰`, note: `목표 약 ${targetTok.toLocaleString()} 토큰` });
    }
    return out;
}
