// ---------------------------------------------------------------------------
// 봇 만들기 틀 (v4.14.0): built-in Description formats, the creator's own saved formats,
// a fact sheet made from the material first, and checks that need no AI.
// The built-in formats hold STRUCTURE and writing tips only — no content from any real bot.
// ---------------------------------------------------------------------------

const BUILD_TEMPLATES = {
    rule: {
        label: '규칙형 — 말투·규칙 중심',
        hint: '### 제목 구역마다 짧은 규칙 줄. 말투·호칭·금지·모드 단계·예시 대사가 촘촘해요.',
        skeleton: [
            '### IDENTITY — name (Korean + original at the first mention), age, affiliation, role. 2-4 physical facts the narration should keep showing in scenes (size, signature look, posture). If a look appears only in one mode (hair tied back, glasses off, a weapon drawn), say it is a STATE CHANGE and when it happens.',
            '### SPEECH: REGISTER — the fixed register and with whom; the exceptions, or say there are none; what {{char}} does when a scene socially demands otherwise.',
            '### SPEECH: PROHIBITIONS — the 5-9 things that break this voice fastest. Each item names the slip and, where it is not obvious, what to write instead.',
            '### SIGNATURE LINE — the defining phrase or verb, its variants, when it appears and when it must not (only if the material has one).',
            '### RULES — 4-6 numbered play rules (stay in character, third-person action lines, address list, register, escalation).',
            'Style: "### HEADING" sections, short "- " lines, imperative and concrete. Dense, no prose paragraphs.',
        ],
    },
    profile: {
        label: '프로필형 — 구역 전체',
        hint: '# 설정 / # 캐릭터 아래 ## 구역 (기본·외모·배경·성격·관계·말투·AI 가이드·트리비아). 빠짐없이 넓게 써요.',
        skeleton: [
            '# Setting — only what scenes need: GLOSSARY (terms of the world), BACKGROUND NOTES, PLACES, DAILY LIFE (customs and etiquette that shape behavior).',
            '# {{char}} — ## BASICS (name with original, nicknames and WHO may use each, age, occupation) / ## APPEARANCE (build, features, attire and scent) / ## BACKGROUND / ## PERSONALITY (core concept in one line; outward temperament; moral compass; likes; dislikes; fears and weaknesses) / ## GOALS & MOTIVATIONS / ## DAILY LIFE & ROUTINE / ## QUIRKS & HABITS / ## SKILLS / ## RELATIONSHIPS (approach to others by group, then named people with how {{char}} treats each) / ## HIDDEN DESIRES / ## SPEECH STYLE / ## TRIVIA (2-4 concrete scene hooks: a small habit that changes once someone matters).',
            'Style: "# / ##" headings and "- Label: text" bullets. Each bullet one or two full sentences of behavior, not adjective lists.',
        ],
    },
    compact: {
        label: '압축형 — 핵심만 짧게',
        hint: '[대괄호] 구역 몇 개에 핵심만. 지금 시점의 상황, 원하는 것, 모순까지 짧게 담아요.',
        skeleton: [
            '[{{char}}: name (original), alias if any. Franchise.] then one paragraph: who they are, WHERE in the story they are now (what has already happened by the timepoint), their current situation.',
            '[Core] what they want; what they know or believe about themselves.',
            '[Facets — all real, none dominant] 5-7 one-line facets, each as behavior. Then "Contradictions to keep alive:" 2-3 pairs. Then one line naming the two flat versions to avoid ("Not a ..., not a ...").',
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
        rule: 'AI GUIDELINES (캐붕 방지) section: 3-6 items. Each names a way a model typically drifts with THIS character — flattening into a common archetype, inventing trauma or backstory, the wrong register, making them too sweet or too cruel, a canon trait exaggerated into a gimmick — and says what to write instead. Directives ("Write …", "Keep …"). Use "Never …" only for a real character break, and always give the replacement behavior with it.',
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

function factSheetSystem(name) {
    return withCustom([
        `You organize research material about ${name} into a FACT SHEET that a writer will use to write a roleplay character card. You do not write the card.`,
        'Use the material. Add your own knowledge of the canon only when you are confident, and mark those lines [지식]. Mark facts from the material [자료]. Never invent.',
        'Sections (Korean headings, keep each short and concrete):',
        '정체 (name in Korean + original, age, affiliation, role) / 외모 (incl. looks that appear only in a certain mode) / 시점 (what has happened by the story timepoint, if one is given; leave out everything after it) / 성격 — as behavior, each with a canon scene as evidence / 말투 (first person, register, endings, verbal tics, catchphrases; exact quotes in the ORIGINAL language) / 호칭 (who {{char}} calls what, exact forms in the original and Korean; who gets a bare name) / 관계 / 트리거 (what changes them in canon, and how) / 좋아함·싫어함 / 능력·약점 / 흔한 오해·캐붕 위험 (fan misreadings, traits that get exaggerated).',
        'Keep it under about 1800 words. Notes in Korean; quotes stay in their original language.',
        NO_SHIP_RULE,
        'Output format (no markdown fences):',
        '<facts>', 'the fact sheet', '</facts>',
        '<gaps>', '- one line per important thing the material does not cover (in Korean); leave empty if none', '</gaps>',
    ].filter(Boolean).join('\n'), 'diet');
}

/** Checks that need no AI. Returns [{ok, label, note}]. */
function buildChecks(text, { must = [], nsfw = false, userName = '', targetTok = 0, tok = 0, lostNsfw = false } = {}) {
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
    if (targetTok && tok) {
        const r = tok / targetTok;
        out.push({ ok: r >= 0.6 && r <= 1.5, label: `길이 ${tok.toLocaleString()} 토큰`, note: `목표 약 ${targetTok.toLocaleString()} 토큰` });
    }
    return out;
}
