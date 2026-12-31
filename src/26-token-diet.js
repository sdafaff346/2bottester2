// ---------------------------------------------------------------------------
// Token diet (토큰 다이어트): compress card fields / lorebook entries / reference text
//
// Based on how SillyTavern builds the prompt:
//  - Description / Personality / Scenario / Character Note / prompt overrides are sent EVERY turn
//    (permanent tokens) → the real cost. Cutting them gives the chat more memory.
//  - First message is sent once; example dialogue gets pushed out as the chat grows → cheap.
//  - Keyword lorebook entries only cost tokens when their keyword shows up → moving situational
//    details there keeps them available without paying for them every turn.
// ---------------------------------------------------------------------------

const DIET_FIELD_MAP = {
    description: 'description', personality: 'personality', scenario: 'scenario', mesExamples: 'mes_example',
    system: 'system_prompt', jailbreak: 'post_history', charDepthPrompt: 'char_note', firstMessage: 'first_mes',
};

/** How often each part is actually sent to the model. */
const DIET_COST = {
    perm: { label: '매번 전송', desc: '모든 답장마다 들어가요' },
    once: { label: '처음 한 번', desc: '채팅 시작에만 쓰여요' },
    fade: { label: '길어지면 빠짐', desc: '채팅이 길어지면 밀려나요' },
    lorec: { label: '상시 로어북', desc: '매번 들어가요' },
    lorek: { label: '키워드 때만', desc: '키워드가 나올 때만 들어가요' },
};
const SPLITTABLE_FIELDS = ['description', 'personality', 'scenario', 'char_note'];

const DIET_LEVELS = {
    light: { label: '가볍게 (20~30%)', ratio: 0.75, rule: 'Remove only obvious redundancy, filler words, decorative separators and repeated info. Keep the writing style.' },
    normal: { label: '보통 (40~50%)', ratio: 0.55, rule: 'Merge repeated info, cut flowery filler, turn flat facts (appearance, likes, background) into compact lines. Keep behaviour cues as sentences.' },
    strong: { label: '강하게 (60~70%)', ratio: 0.35, rule: 'Keep only what changes how the character talks and acts. Flat facts become one compact trait line each. Drop background that never shows up in a scene.' },
};

const DIET_MODES = {
    compress: { label: '압축', desc: '같은 칸 안에서 짧게 정리해요' },
    split: { label: '로어북으로 나누기', desc: '핵심만 남기고 상황별 설정은 키워드 로어북으로 옮겨요' },
    pick: { label: '원문 고르기', desc: '문장을 다시 쓰지 않고 남길 원문만 골라요. 말투·대사가 그대로 남는 대신 덜 줄어요' },
};

/** v4.9.1: rewriting into another notation can shift results between models (He et al. 2024), so keep the card's own format. */
const DIET_FORMAT_RULE = '- Keep the original formatting style (prose, lists, bracket/W++/PList notation, headers). Do not convert it into JSON, W++ or any other notation.';

/** Research-based principles shared by every diet prompt. */
const DIET_PRINCIPLES = [
    'TOKEN-SAVING PRINCIPLES (from SillyTavern card-writing practice):',
    '- The test for every sentence: does it change how the character responds in a scene? If never, it costs tokens for nothing — cut it.',
    '- Say each fact ONCE. If the same trait appears in two places (or in another field shown as context), keep the stronger one.',
    '- Flat facts (appearance, age, height, likes/dislikes, job, family) compress well into short "Label: a, b, c" lines. Behaviour, voice and directorial cues do NOT — keep those as short, vivid sentences.',
    '- Remove decorative separators (═══, ★☆, ---, emoji dividers), repeated headers, markdown fluff and meta commentary to the reader.',
    '- Personality is conveyed best by what the character does and says, not by adjective piles: keep one concrete behaviour over five synonyms.',
    '- Example dialogue: 2-3 strong, distinct examples beat many similar ones. Drop the weakest or most repetitive examples; keep kept lines verbatim.',
    '- Situational details (a location, an event, a side character, an item) do not need to be in every turn — they belong in keyword lorebook entries.',
].join('\n');

function rawCardValue(char, applyKey) {
    const fromEditor = editorBelongsTo(char) ? readField(applyKey) : null;
    if (fromEditor !== null) return fromEditor;
    const d = char?.data || {};
    return String({
        description: char?.description, personality: char?.personality, scenario: char?.scenario,
        mes_example: char?.mes_example, first_mes: char?.first_mes, system_prompt: d.system_prompt,
        post_history: d.post_history_instructions, char_note: d.extensions?.depth_prompt?.prompt,
    }[applyKey] ?? '');
}

function fieldCost(key) {
    if (key === 'first_mes') return 'once';
    if (key === 'mes_example') return 'fade';
    return 'perm';
}

/** Everything that can be compressed, with raw text and token counts. */
async function dietTargets(char) {
    const out = [];
    for (const [docKey, label] of DOCTOR_FIELDS) {
        const key = DIET_FIELD_MAP[docKey];
        const text = rawCardValue(char, key);
        if (!text.trim()) continue;
        out.push({ id: `f:${key}`, kind: 'field', field: key, label, text, tokens: await countTokens(text), cost: fieldCost(key) });
    }
    const worldName = await resolveCharWorld(char);
    if (worldName) {
        try {
            const data = await loadWorld(worldName);
            for (const e of Object.values(data?.entries || {})) {
                if (e.disable || !String(e.content || '').trim()) continue;
                out.push({
                    id: `l:${e.uid}`, kind: 'lore', world: worldName, uid: e.uid,
                    label: `로어북: ${e.comment || arr(e.key).slice(0, 3).join(', ') || `#${e.uid}`}`,
                    text: String(e.content), tokens: await countTokens(String(e.content)), constant: !!e.constant,
                    cost: e.constant ? 'lorec' : 'lorek', comment: String(e.comment || ''), keys: arr(e.key).map(String),
                });
            }
        } catch (err) { console.warn(LOG, 'diet lore load failed', err); }
    }
    return out;
}

function pickTag(text, tag) {
    const m = String(text).match(new RegExp(`<${tag}>([\\s\\S]*?)(?:</${tag}>|$)`, 'i'));
    return m ? m[1].trim() : '';
}

function tagLines(text, tag) {
    return pickTag(text, tag).split('\n').map(x => x.replace(/^[\s\-*•·]+/, '').trim()).filter(x => x && !/^(없음|none|n\/a|-)$/i.test(x));
}

/** True when the model opened `<tag>` but never closed it (answer was cut off). */
function tagCutOff(tag) {
    return (raw) => {
        const t = stripReasoning(String(raw || ''));
        return new RegExp(`<${tag}>`, 'i').test(t) && !new RegExp(`</${tag}>`, 'i').test(t);
    };
}

/** Calls the model for a tagged (non-JSON) answer, continuing it if it was cut off. */
async function requestTagged({ system, prompt, maxTokens, lastTag, isCut: cutFn, label }) {
    const s = getSettings();
    const budget = Math.max(4000, maxTokens);
    let raw = await callLLM({ system, prompt, profileId: s.evalProfile, maxTokens: budget });
    const isCut = cutFn || tagCutOff(lastTag);
    if (isCut(raw)) raw = await continueIfCut(raw, { system, prompt, profileId: s.evalProfile, maxTokens: budget, isCut, label });
    return userNameToMacro(stripReasoning(raw), getCurrentCharacter()).text; // v4.9.2: tagged answers are card text
}

function parseDietOutput(raw) {
    const t = stripReasoning(String(raw || ''));
    let compressed = pickTag(t, 'compressed');
    if (!compressed) compressed = t.replace(/<\/?(?:removed|notes|fun_risk)>[\s\S]*$/i, '').trim();
    return { compressed, removed: tagLines(t, 'removed'), funRisk: tagLines(t, 'fun_risk') };
}

/** Split answers are cut if the core never closed, or the lore block opened but never closed. */
function splitCutOff(raw) {
    const t = stripReasoning(String(raw || ''));
    if (/<core>/i.test(t) && !/<\/core>/i.test(t)) return true;
    return /<lore>/i.test(t) && !/<\/lore>/i.test(t);
}

function parseLoreEntries(text) {
    const block = pickTag(text, 'lore');
    const out = [];
    for (const m of block.matchAll(/<entry>([\s\S]*?)(?:<\/entry>|$)/gi)) {
        const e = m[1];
        const name = pickTag(e, 'name');
        const keys = pickTag(e, 'keys').split(/[,，、\n]/).map(x => x.trim()).filter(Boolean).slice(0, 8);
        const content = pickTag(e, 'content');
        if (content && keys.length) out.push({ name: name || keys[0], keys, content });
    }
    return out;
}

function funProtectRules(charData) {
    return [
        '- PROTECT (never remove or water down, even if it costs tokens): directorial narration cues (how to show a trait on the page), state-change beats, escalation tiers with their triggers and cooldown, per-language speech mechanics and sample lines, prohibitions that name a replacement behavior, nickname/suffix systems, running gags and anecdotes, signature lines, subtext tells, scene hooks.',
        '- Cut ONLY: exact repetition, facts stated twice, trivia that never affects a scene, filler words, decorative formatting, over-long transitions.',
        '- If reaching the target length would require cutting protected material, stop above the target instead.',
        funGuard(charData),
    ].join('\n');
}

async function compressText({ text, label, kind, level, keepExamples, positive, isReference = false, protectFun = true, charData = null, context = '', toEnglish = false }) {
    const L = DIET_LEVELS[level] || DIET_LEVELS.normal;
    const inTok = await countTokens(text);
    const target = Math.max(40, Math.round(inTok * L.ratio));
    const system = [
        isReference
            ? 'You condense wiki/reference material about a fictional character into a compact reference used to judge roleplay accuracy.'
            : 'You compress SillyTavern character card text to save tokens while keeping roleplay quality exactly as good.',
        `Target length: about ${target} tokens (original ≈ ${inTok}). ${L.rule}`,
        isReference ? '' : DIET_PRINCIPLES,
        'Rules:',
        toEnglish ? `- Rewrite in compact English (big token saving).\n${pasteLangRule(charData, { fixStyle: false })}` : '- Keep the SAME language as the original. Do not translate.',
        (!toEnglish && !isReference) ? `- ${macroNameRule()}` : '',
        isReference ? '' : DIET_FORMAT_RULE,
        '- Keep every macro exactly as written ({{char}}, {{user}}, <START>, etc.).',
        '- Keep names, speech style, first-person pronoun, dialect, catchphrases, relationships, key backstory and anything that changes behaviour.',
        keepExamples ? '- Keep quoted lines / example dialogue VERBATIM (you may drop some examples, but never rewrite a kept line).' : '- You may shorten example lines, but keep the character\'s voice.',
        positive ? '- Rewrite only VAGUE prohibitions ("don\'t be OOC", "never be boring") as positive statements. Keep specific prohibitions that name a replacement behavior or define the character exactly as they are.' : '- Keep prohibitions as they are.',
        kind === 'lore' ? '- This is a lorebook entry: keep it about ONE topic, name its subject explicitly so it makes sense on its own, and keep it concise.' : '',
        isReference ? '- Focus on personality, speech, values, relationships, likes/dislikes and major events. Drop trivia (voice actors, merchandise, release dates, popularity polls).' : '- Do not invent anything new.',
        (!isReference && protectFun) ? funProtectRules(charData) : '',
        (!isReference && !protectFun) ? caehGuide(charData) : '',
        (!isReference && !protectFun) ? botTypeGuide(charData) : '',
        NO_SHIP_RULE,
        'Output format (no markdown fences):',
        '<compressed>',
        'the compressed text',
        '</compressed>',
        '<removed>',
        '- one line per piece of information you dropped or merged (in Korean)',
        '</removed>',
        '<fun_risk>',
        '- one line per flavor/fun element that became weaker, in Korean (leave empty if none)',
        '</fun_risk>',
    ].filter(Boolean).join('\n');
    const prompt = [
        context ? `[Other parts of this card — context for spotting duplicates only, do NOT output them]\n${truncate(context, 6000)}` : '',
        `[${label} — compress this]\n${text}`,
    ].filter(Boolean).join('\n\n');
    const raw = await requestTagged({ system: withCustom(system, 'diet'), prompt, maxTokens: Math.round(inTok * 2) + 2500, lastTag: 'compressed', label: `✂️ ${label}` });
    const out = parseDietOutput(raw);
    if (!out.compressed) throw new Error('요약 결과가 비어 있어요');
    return { ...out, mode: 'compress', before: inTok, after: await countTokens(out.compressed) };
}

/** Keeps the always-sent core in the field and moves situational details into keyword lorebook entries. */
async function splitToLore({ text, label, level, keepExamples, protectFun = true, charData = null, context = '', toEnglish = false }) {
    const L = DIET_LEVELS[level] || DIET_LEVELS.normal;
    const inTok = await countTokens(text);
    const target = Math.max(60, Math.round(inTok * L.ratio));
    const system = [
        'You reorganize a SillyTavern character card field to save PERMANENT tokens without losing any roleplay quality.',
        'The field below is sent to the model every single turn. Split it into:',
        '1) CORE — stays in the field: who the character is, how they talk (voice mechanics, pronouns, dialect, catchphrases), how they act, how they treat {{user}}, the fun engines. Everything needed in almost every scene.',
        '2) LORE ENTRIES — situational details needed only when a topic comes up: specific places, past events, side characters, items, organizations, hobbies in detail, abilities in detail. Each entry = one topic, with 2-6 trigger keywords people would actually type in chat (names, nicknames, in both the card language and common alternative spellings), and content written so it makes sense on its own (name the subject).',
        `Target CORE length: about ${target} tokens (original ≈ ${inTok}). ${L.rule}`,
        DIET_PRINCIPLES,
        'Rules:',
        toEnglish ? `- Rewrite CORE and lore content in compact English (big token saving).\n${pasteLangRule(charData, { keys: true, fixStyle: false })}` : '- Keep the SAME language as the original. Keep every macro exactly ({{char}}, {{user}}).',
        toEnglish ? '' : `- ${macroNameRule()}`,
        DIET_FORMAT_RULE,
        '- Nothing may be lost: every fact is either in CORE or in a lore entry (or listed in <removed> as a true duplicate).',
        '- Never move voice, personality core, relationship to {{user}}, or fun mechanics into lore — those must stay in CORE.',
        keepExamples ? '- Keep quoted lines verbatim.' : '',
        '- 0-6 entries. If nothing is situational, output an empty <lore></lore> and only tighten CORE.',
        protectFun ? funProtectRules(charData) : `${botTypeGuide(charData)}\n${caehGuide(charData)}`,
        NO_SHIP_RULE,
        'Output format (no markdown fences):',
        '<core>',
        'the text that stays in the field',
        '</core>',
        '<lore>',
        '<entry><name>short title</name><keys>keyword1, keyword2</keys><content>entry text</content></entry>',
        '</lore>',
        '<removed>',
        '- one line per duplicate you dropped (in Korean)',
        '</removed>',
        '<fun_risk>',
        '- one line per fun element that might become weaker, in Korean (leave empty if none)',
        '</fun_risk>',
    ].filter(Boolean).join('\n');
    const prompt = [
        context ? `[Other parts of this card — context only, do NOT output them]\n${truncate(context, 6000)}` : '',
        `[${label} — split this]\n${text}`,
    ].filter(Boolean).join('\n\n');
    const raw = await requestTagged({ system: withCustom(system, 'diet'), prompt, maxTokens: Math.round(inTok * 2.4) + 3000, isCut: splitCutOff, label: `🗂️ ${label}` });
    const core = pickTag(raw, 'core');
    if (!core) throw new Error('나누기 결과가 비어 있어요');
    const lore = parseLoreEntries(raw);
    for (const e of lore) e.tokens = await countTokens(e.content);
    return {
        mode: 'split', compressed: core, lore, removed: tagLines(raw, 'removed'), funRisk: tagLines(raw, 'fun_risk'),
        before: inTok, after: await countTokens(core),
    };
}

// --- v4.9.1: pick mode, result checks, cache-breaking macros, keyword checks ---
// Extractive "keep these sentences" beats rewriting for faithfulness (LLMLingua-2; Jha et al. 2024).

/** Cuts a field into units: lines; ``` blocks whole; <START> blocks whole in example dialogue; long lines at sentence ends outside quotes/macros. */
function dietUnits(text, field = '') {
    const src = String(text || '').replace(/\r\n?/g, '\n');
    if (field === 'mes_example') {
        return src.split(/(?=^<START>)/im).filter(b => b.trim()).map(b => ({ text: b.replace(/\s+$/, ''), sep: '\n', fixed: false }));
    }
    const units = [];
    const lines = src.split('\n');
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const sep = i < lines.length - 1 ? '\n' : '';
        if (/^\s*```/.test(line)) {
            let j = i;
            while (j + 1 < lines.length && !/^\s*```/.test(lines[j + 1])) j++;
            j = Math.min(j + 1, lines.length - 1);
            units.push({ text: lines.slice(i, j + 1).join('\n'), sep: j < lines.length - 1 ? '\n' : '', fixed: false });
            i = j;
            continue;
        }
        if (!line.trim()) { if (units.length) units[units.length - 1].sep += sep; continue; }
        if (/^\s*<START>\s*$/i.test(line)) { units.push({ text: line, sep, fixed: true }); continue; }
        const pieces = line.length > 300 ? splitSentencesSafe(line) : [{ text: line, sep: '' }];
        pieces.forEach((p, k) => units.push({ text: p.text, sep: k === pieces.length - 1 ? p.sep + sep : p.sep, fixed: false }));
    }
    return units;
}

/** Sentence cut after . ! ? 。！？… when not inside quotes, brackets or {{macros}}. */
function splitSentencesSafe(line) {
    const open = { '"': '"', '“': '”', '「': '」', '『': '』', '(': ')', '（': '）', '[': ']' };
    const stack = [];
    const out = [];
    let start = 0;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (line.startsWith('{{', i)) { const end = line.indexOf('}}', i); if (end > 0) { i = end + 1; continue; } }
        if (stack.length && ch === stack[stack.length - 1]) { stack.pop(); continue; }
        if (open[ch] && !(ch === '"' && stack[stack.length - 1] === '"')) { stack.push(open[ch]); continue; }
        if (!stack.length && /[.!?。！？…]/.test(ch) && /\s/.test(line[i + 1] || '')) {
            let j = i + 1;
            while (j < line.length && /\s/.test(line[j])) j++;
            out.push({ text: line.slice(start, i + 1), sep: line.slice(i + 1, j) });
            start = j;
            i = j - 1;
        }
    }
    if (start < line.length) out.push({ text: line.slice(start), sep: '' });
    return out.length ? out : [{ text: line, sep: '' }];
}

/** "1, 3-5, 99" → Set of valid unit numbers (1-based). */
function parseKeepList(raw, n) {
    const keep = new Set();
    for (const m of String(raw || '').matchAll(/(\d+)\s*[-~–]\s*(\d+)|(\d+)/g)) {
        const a = Number(m[1] || m[3]);
        const b = Number(m[2] || m[3]);
        for (let k = Math.max(1, Math.min(a, b)); k <= Math.min(n, Math.max(a, b)); k++) keep.add(k);
    }
    return keep;
}

/** Joins kept units verbatim; a dropped unit's line break is carried so lines never fuse. */
function rebuildUnits(units, keep) {
    let out = '';
    units.forEach((u, i) => {
        if (u.fixed || keep.has(i + 1)) { out += u.text + u.sep; return; }
        if (/\n/.test(u.sep) && out && !out.endsWith('\n')) out = out.replace(/[ \t]+$/, '') + '\n';
    });
    return out.replace(/\n{3,}/g, '\n\n').trim();
}

const PICK_LEVEL_RULE = {
    light: 'Drop only exact repeats, duplicated facts and decoration with nothing under it.',
    normal: 'Also drop trivia that never changes a scene.',
    strong: 'Keep only units that change how the character talks and acts, plus facts a scene really needs.',
};

/** Keeps chosen original units verbatim — nothing is rewritten. */
async function pickSentences({ text, label, kind, field = '', level, protectFun = true, charData = null, context = '' }) {
    const inTok = await countTokens(text);
    const units = dietUnits(text, field);
    const free = units.filter(u => !u.fixed).length;
    if (free < 3) throw new Error('나눌 문장이 너무 적어서 고를 수 없어요. 압축 방식을 써 주세요');
    const L = DIET_LEVELS[level] || DIET_LEVELS.normal;
    const target = Math.max(40, Math.round(inTok * L.ratio));
    const system = [
        'You shorten a SillyTavern character card field WITHOUT rewriting it: you only choose which numbered units to keep. Kept units are pasted back verbatim, so wording, voice and quoted lines stay exactly as written.',
        `Keep roughly ${target} of the original ≈ ${inTok} tokens. ${PICK_LEVEL_RULE[level] || PICK_LEVEL_RULE.normal}`,
        'Rules:',
        '- The test for every unit: does it change how the character responds in a scene? If never, it can go.',
        '- Drop exact repeats and facts stated twice (also when another part of the card shown as context already says it), and decoration such as separators or headers left with nothing under them.',
        '- Keep a header together with the lines under it, and a setup line together with its follow-up.',
        '- Keep the units that carry the character\'s voice, how they treat {{user}}, and any {{char}}/{{user}} macro rule.',
        field === 'mes_example' ? '- Each unit is one whole example block. Keep 2-3 strong, distinct examples and drop the weakest or most repetitive.' : '',
        kind === 'lore' ? '- This is a lorebook entry: keep the units that name its subject so it still makes sense on its own.' : '',
        protectFun ? funProtectRules(charData) : `${botTypeGuide(charData)}\n${caehGuide(charData)}`,
        NO_SHIP_RULE,
        'Output format (no markdown fences):',
        '<keep>comma-separated unit numbers and ranges, e.g. 1,2,5-9</keep>',
        '<removed>',
        '- one line per dropped unit or merged duplicate, in Korean (say what it was)',
        '</removed>',
        '<fun_risk>',
        '- one line per flavor/fun element that became weaker, in Korean (leave empty if none)',
        '</fun_risk>',
    ].filter(Boolean).join('\n');
    const prompt = [
        context ? `[Other parts of this card — context for spotting duplicates only]\n${truncate(context, 6000)}` : '',
        `[${label} — numbered units]\n${units.map((u, i) => `[${i + 1}]${u.fixed ? ' (always kept)' : ''} ${u.text}`).join('\n')}`,
    ].filter(Boolean).join('\n\n');
    const raw = await requestTagged({ system: withCustom(system, 'diet'), prompt, maxTokens: units.length * 6 + 1500, lastTag: 'keep', label: `🔎 ${label}` });
    const keepRaw = pickTag(raw, 'keep');
    if (!/\d/.test(keepRaw)) throw new Error('고른 번호를 읽지 못했어요');
    const keep = parseKeepList(keepRaw, units.length);
    if (![...keep].some(k => !units[k - 1].fixed)) throw new Error('남길 문장을 하나도 고르지 않았어요');
    const compressed = rebuildUnits(units, keep);
    return { mode: 'pick', compressed, removed: tagLines(raw, 'removed'), funRisk: tagLines(raw, 'fun_risk'), before: inTok, after: await countTokens(compressed) };
}

const DIET_MACROS = [['{{user}}', /\{\{user\}\}/gi], ['{{char}}', /\{\{char\}\}/gi], ['<START>', /<START>/gi]];
const DIET_QUOTE_RE = /"[^"\n]{4,400}"|“[^”\n]{4,400}”|「[^」\n]{4,400}」|『[^』\n]{4,400}』/g;

/** Names the result must not lose: the character's name and the lorebook's titles/keywords (no guessing at common nouns). */
function dietKnownNames(targets, persona = '') {
    const charName = String(ctx().name2 || '').trim();
    const raw = [charName];
    for (const t of targets) if (t.kind === 'lore') raw.push(t.comment, ...(t.keys || []));
    return [...new Set(raw.map(x => String(x || '').trim()))]
        .filter(x => [...x].length >= 2 && x.length <= 20 && x !== persona && !/^\/.+\/[a-z]*$/i.test(x) && !/^\{\{.*\}\}$/.test(x));
}

/** 0-token checks on a diet result: macros, persona name, length, quoted lines, names. Warnings only. */
function dietChecks(orig, r, { quotesKept = false, names = [], persona = '' } = {}) {
    const out = [];
    const src = String(orig || '');
    const after = [r.compressed || '', ...(r.lore || []).map(e => e.content)].join('\n');
    const count = (t, re) => (t.match(re) || []).length;
    for (const [m, re] of DIET_MACROS) {
        const a = count(src, re);
        const b = count(after, re);
        if (b < a) out.push(`${m} 표시가 ${a}개에서 ${b}개로 줄었어요. 빠진 곳이 없는지 보세요.`);
    }
    if (persona && !src.includes(persona) && after.includes(persona)) out.push(`유저 이름 “${persona}”이(가) 새로 들어갔어요. 카드 글에서는 {{user}}로 바꿔 주세요.`);
    if (r.after >= r.before) out.push('원본보다 줄지 않았어요. 적용하지 않아도 돼요.');
    if (quotesKept) {
        const changed = [...new Set(String(r.compressed || '').match(DIET_QUOTE_RE) || [])].filter(q => !src.includes(q));
        if (changed.length) out.push(`원문과 달라진 대사 ${changed.length}개: ${changed.slice(0, 2).map(q => truncate(q, 40)).join(' ')}`);
    }
    const lost = names.filter(n => src.includes(n) && !after.includes(n));
    if (lost.length) out.push(`원본에 있던 이름이 빠졌어요: ${lost.slice(0, 5).join(', ')}`);
    return out;
}

function dietCheckNote(r) {
    return r?.checks?.length ? `적용 전에 확인하세요: ${r.checks.join(' / ')}` : '';
}

/** Macros whose value changes every turn (SillyTavern macro docs). In always-sent text near the top they break prompt caching. {{pick}} is stable per chat, so it is left out. */
const VOLATILE_MACRO_RE = /\{\{\s*(?:random|roll|time(?:_UTC)?|date|weekday|isotime|isodate|datetimeformat|idle_?duration|timeDiff|lastMessage(?:Id)?|lastUserMessage|lastCharMessage|lastSwipeId|currentSwipeId|input|summary|getvar|getglobalvar)\b[^}]*\}\}|\{\{[.$][\w-]+\}\}/gi;
const CACHE_FRONT_FIELDS = ['description', 'personality', 'scenario', 'system_prompt'];

function volatileMacroLines(targets) {
    const out = [];
    for (const t of targets) {
        const front = (t.kind === 'field' && CACHE_FRONT_FIELDS.includes(t.field)) || t.cost === 'lorec';
        if (!front) continue;
        const found = String(t.text).match(VOLATILE_MACRO_RE) || [];
        if (!found.length) continue;
        const uniq = [...new Set(found.map(m => truncate(m, 28)))];
        out.push(`${t.label}: ${uniq.slice(0, 3).join(', ')}${found.length > 1 ? ` (${found.length}개)` : ''}`);
    }
    return out;
}

function cacheNoteHtml(targets) {
    const lines = volatileMacroLines(targets);
    if (!lines.length) return '';
    return `<div class="bt-diet-removed bt-diet-cache" role="note"><span>${ico('triangle-exclamation')} 프롬프트 캐시를 쓴다면 확인하세요</span>
        <p class="bt-note">매번 값이 바뀌는 매크로가 앞쪽 칸에 있어요. 캐시는 앞부분이 똑같아야 맞아서, 비용이 덜 줄 수 있어요. 뒤쪽(Post-History 지시 등)으로 옮기는 방법이 있어요. 캐시를 안 쓰면 신경 쓰지 않아도 돼요.</p>
        ${renderList(lines)}</div>`;
}

function recentChatTexts(n = 20) {
    return arr(ctx().chat).filter(m => m && !m.is_system && typeof m.mes === 'string').slice(-n).map(m => m.mes.toLowerCase());
}

/** One short note on how a keyword entry will fire (plain substring check, case-insensitive; regex keys are skipped). */
function dietKeywordNote(keys, { msgs = null, first = '', quietOk = false } = {}) {
    const ks = arr(keys).map(k => String(k).trim()).filter(k => k && !/^\/.+\/[a-z]*$/i.test(k));
    if (!ks.length) return '';
    const short = ks.find(k => [...k].length < 2);
    if (short) return `키워드 “${short}”${josa(short, '은/는')} 너무 짧아서 엉뚱한 말에도 켜질 수 있어요`;
    const list = msgs ?? recentChatTexts(20);
    if (list.length < 6) return '';
    const low = ks.map(k => k.toLowerCase());
    const hits = list.filter(m => low.some(k => m.includes(k))).length;
    if (hits / list.length >= 0.5) return `최근 채팅 ${list.length}개 중 ${hits}개에서 켜져서 거의 매번 들어가요`;
    if (!quietOk && list.length >= 10 && !hits && !low.some(k => String(first).toLowerCase().includes(k))) return '최근 채팅에선 한 번도 안 켜졌어요 (필요할 때만 켜지는 건 정상이에요)';
    return '';
}

// --- replace-apply with backup ---

/** Changes that only shorten: the comparison looks for "still the same", not "better". */
const SAME_GOAL_TAGS = ['요약', '핵심', '중복 정리'];

/**
 * expect = the text the new one was made from: when it changed since, the creator is told (ask) or the item is skipped.
 * group = one of several changes put in together; the caller closes them with tieGroup. Returns false or { id, verify }.
 */
async function applyReplace(item, newText, { tag = '요약', note = '', noun = '', ask = true, expect = null, group = 0 } = {}) {
    const nounText = noun || `${tag}본`;
    const char = getCurrentCharacter();
    if (!char) return;
    const c = ctx();
    if (c.menuType === 'create') { toastr.warning('새 캐릭터 만들기 화면에서는 적용할 수 없어요'); return; }
    let text = newText;
    let verify = false;
    if (verifying || running) { toastr.warning('지금은 테스트·검증이 진행 중이에요. 끝난 뒤 적용해 주세요.'); return false; }
    const nowText = async () => {
        if (item.kind === 'field') { const t = readField(item.field); if (t === null) throw new Error(editorProblem()); return t; }
        const e = (await loadWorld(item.world))?.entries?.[item.uid];
        if (!e) throw new Error('로어북 항목을 찾지 못했어요');
        return String(e.content || '');
    };
    let moved = false;
    try { const t = await nowText(); moved = expect !== null && !sameText(t.trim(), String(expect).trim()); } catch (e) { btError(`적용 실패: ${e.message}`); return false; }
    if (moved && !ask) { toastr.warning(`${item.label}: 그사이 내용이 바뀌어서 건너뛰었어요. 다시 만들어 주세요.`, '', { timeOut: 8000 }); return false; }
    if (ask && c.callGenericPopup) { // ask=false: the caller already confirmed (e.g. "apply all")
        const wrap = document.createElement('div');
        wrap.className = 'bt-apply-dialog';
        wrap.innerHTML = `
            <h3>${escapeHtml(item.label)} 바꾸기</h3>
            <p class="bt-apply-note">지금 내용을 아래 <b>${escapeHtml(nounText)}</b>(으)로 <b>바꿔요</b>. 필요하면 직접 고친 뒤 <b>적용</b>을 누르세요. 원래 내용은 백업돼서 <b>도구 → 적용 기록</b>에서 되돌릴 수 있어요.</p>
            ${moved ? `<p class="bt-apply-warn">${ico('triangle-exclamation')} 이 결과를 만든 뒤에 지금 내용이 바뀌었어요. 적용하면 그사이 고친 글이 빠져요.</p>` : ''}
            ${note ? `<p class="bt-apply-reason">${escapeHtml(note)}</p>` : ''}
            <label>새 내용 <textarea class="bt-apply-text" rows="16"></textarea></label>
            <label class="bt-apply-verify"><input type="checkbox" class="bt-apply-vcheck" ${getSettings().verifyAfterApply ? 'checked' : ''}> 적용한 뒤 <b>수정 전·후를 비교</b>하고 직접 확정하기</label>`;
        wrap.querySelector('textarea').value = newText;
        const res = await c.callGenericPopup(wrap, c.POPUP_TYPE.CONFIRM, '', { okButton: '적용', cancelButton: '취소', wide: true, allowVerticalScrolling: true });
        if (res !== c.POPUP_RESULT.AFFIRMATIVE && res !== true && res !== 1) return false;
        text = wrap.querySelector('textarea').value;
        verify = !!wrap.querySelector('.bt-apply-vcheck')?.checked;
        if (getCurrentCharacter()?.avatar !== char.avatar) { toastr.warning('그사이 캐릭터가 바뀌어서 적용하지 않았어요'); return false; }
    }
    try {
        const base = await changeBase(char);
        const own = group ? { group } : { ...base, verify: { state: verify ? 'pending' : 'unverified', ...(SAME_GOAL_TAGS.includes(tag) ? { goal: 'same' } : {}) } };
        let itemId;
        if (item.kind === 'lore') {
            const data = await loadWorld(item.world);
            const e = data?.entries?.[item.uid];
            if (!e) throw new Error('로어북 항목을 찾지 못했어요');
            const before = String(e.content || '');
            e.content = text;
            await saveWorld(item.world, data);
            try { c.reloadWorldInfoEditor?.(item.world, true); } catch { /* optional */ }
            itemId = await logApply(char, { kind: 'lore-edit', label: `${item.label} (${tag})`, world: item.world, uid: item.uid, before, after: text, ...own });
        } else {
            const before = readField(item.field);
            if (before === null) throw new Error(editorProblem());
            itemId = await writeLogged(char, item.field, text, { label: `${item.label} (${tag})`, before, after: text, ...own });
            const saved = await flushCardSaves(char);
            if (saved) toastr.success(`${item.label}을(를) ${nounText}(으)로 바꿨어요 (원본 백업됨)`);
            if (group) return { id: itemId, verify: verify && saved };
            if (verify && saved) verifyApply(itemId); // runs in the background; the strip shows progress
            else if (verify) { await setVerifyState(char, itemId, { state: 'unverified' }); toastr.warning('저장이 확인되지 않아서 비교는 건너뛰었어요'); }
            return { id: itemId, verify };
        }
        toastr.success(`${item.label}을(를) ${nounText}(으)로 바꿨어요 (원본 백업됨)`);
        if (verify && !group) verifyApply(itemId);
        return { id: itemId, verify };
    } catch (e) {
        btError(`적용 실패: ${e.message}`);
        return false;
    }
}

/** Split apply: core → field (backup), each entry → new keyword lorebook entry (undoable). */
async function applySplit(item, r) {
    const char = getCurrentCharacter();
    if (!char) return false;
    const worldName = charWorldName(char);
    if (r.lore.length && !worldName) {
        toastr.warning('이 캐릭터에 연결된 로어북이 없어요. 캐릭터 편집 화면의 🌐 버튼으로 로어북을 연결한 뒤 다시 적용하세요.');
        return false;
    }
    const note = [r.lore.length ? `적용하면 “${worldName}” 로어북에 키워드 항목 ${r.lore.length}개가 새로 생겨요. 비교와 확정은 한 번에 해요.` : '', dietCheckNote(r)].filter(Boolean).join(' ');
    const group = Date.now();
    const base = await changeBase(char);
    const ok = await applyReplace(item, r.compressed, { tag: '핵심', note, expect: r.original ?? null, group });
    if (!ok) return false;
    const lost = [];
    let added = 0;
    for (const e of r.lore) {
        try {
            const uid = await addLoreEntry(worldName, { comment: e.name, keys: e.keys, content: e.content });
            await logApply(char, { kind: 'lore', label: `로어북: ${e.name} (나누기)`, world: worldName, uid, keys: e.keys, after: e.content, group });
            added++;
        } catch (err) { lost.push(e.name); console.error(LOG, err); }
    }
    if (lost.length) btError(`로어북에 넣지 못한 항목이 있어요: ${lost.join(', ')}. 이 내용은 카드에서 빠진 상태예요. 결과에서 복사해 직접 넣거나, 적용 기록에서 되돌려 주세요.`);
    await tieGroup(char, group, base, { verify: ok.verify && !lost.length, goal: 'same' });
    if (added) toastr.success(`키워드 로어북 항목 ${added}개를 추가했어요`);
    return true;
}

// --- UI ---

let dietCache = [];      // current targets
let dietResults = {};    // id -> result

function dietTipsHtml() {
    const tips = [
        ['매번 들어가는 칸부터', 'Description·Personality·Scenario·Character Note는 답장마다 전부 다시 들어가요. 여기가 길수록 AI가 기억하는 채팅 길이가 줄어요. 첫 메시지는 한 번만, 예시 대사는 채팅이 길어지면 밀려나서 부담이 작아요.'],
        ['장면을 바꾸지 않는 문장은 뺄 것', '이 문장이 없어도 캐릭터 답장이 똑같다면 토큰만 쓰는 문장이에요. 키·생일·설정 잡지식이 대표적이에요.'],
        ['한 번만 말하기', '같은 성격을 Description과 Personality에 두 번 쓰지 않아도 돼요. 더 생생한 쪽 하나만 남겨요.'],
        ['사실은 짧게, 연출은 문장으로', '외모·좋아하는 것 같은 단순 사실은 "좋아하는 것: A, B" 한 줄이면 충분해요. 말투·행동·연출 지시는 문장으로 남겨야 롤플이 살아요.'],
        ['상황별 설정은 로어북으로', '특정 장소·사건·주변 인물·아이템은 키워드가 나올 때만 들어가게 로어북으로 옮기면 필요할 때만 토큰을 써요.'],
        ['예시 대사는 2~3개면 충분', '비슷한 예시 여러 개보다, 서로 다른 모습을 보여주는 좋은 예시 2~3개가 성격 전달에 더 효과적이에요.'],
        ['장식은 빼기', '═══, ★, 이모지 구분선, 반복되는 제목은 AI에게 의미 없이 토큰만 써요.'],
    ];
    return `<details class="bt-disclosure bt-disclosure-sm bt-diet-tips"><summary><span>${ico('lightbulb')} 롤플 품질 지키면서 줄이는 요령</span>${ico('chevron-down')}</summary>
        <ol class="bt-diet-tiplist">${tips.map(([t, d]) => `<li><b>${t}</b><span>${d}</span></li>`).join('')}</ol></details>`;
}

function dietCardHtml() {
    return `
      <section class="bt-card" id="bt_diet_card">
        ${cardHead('Token diet', '토큰 다이어트', '매번 들어가는 토큰부터 줄여서 채팅 기억을 늘려요. 캐릭터성과 재미는 그대로 두고, 결과를 확인한 뒤 원하는 것만 적용하세요.')}
        <div class="bt-diet-perm" id="bt_diet_perm"></div>
        <div class="bt-diet-list" id="bt_diet_list"><p class="bt-note">불러오는 중…</p></div>
        <div class="bt-grid2">
          ${field('방식', `<select id="bt_diet_mode" class="bt-input">${Object.entries(DIET_MODES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>`)}
          ${field('줄이는 정도', `<select id="bt_diet_level" class="bt-input">${Object.entries(DIET_LEVELS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>`)}
        </div>
        <p class="bt-note" id="bt_diet_modenote"></p>
        <div class="bt-field bt-diet-sum"><span class="bt-field-label">선택한 항목</span><b id="bt_diet_sum">0 토큰</b></div>
        <div class="bt-switches">
          ${toggle('diet_protect', '재미 요소 보호 (추천)', '연출 지시·모드 전환·트리거·개그·별명 규칙·샘플 대사는 줄이지 않아요')}
          ${toggle('diet_keepex', '대사는 그대로 두기', '예시 대사·인용 대사는 문장을 바꾸지 않고 개수만 줄여요')}
          ${toggle('diet_positive', '막연한 금지문만 긍정문으로', '대체 행동이 붙은 구체적인 금지문은 그대로 둬요')}
          ${toggle('diet_en', '영어로 바꿔서 더 줄이기', '설명은 영어로, 이름·고유명사는 캐릭터 언어로, 대사는 원래 언어로 남겨요')}
        </div>
        ${dietTipsHtml()}
        <div class="bt-actions">
          <button type="button" id="bt_diet_run" class="bt-btn bt-btn-primary bt-btn-wide">${ico('scissors')}<span>선택한 항목 줄이기</span></button>
        </div>
      </section>
      <div id="bt_diet_results" class="bt-result"></div>`;
}

function updateDietSum() {
    const ids = [...document.querySelectorAll('#bt_panel .bt-diet-check:checked')].map(x => x.value);
    const sum = dietCache.filter(t => ids.includes(t.id)).reduce((a, t) => a + t.tokens, 0);
    const el = $id('diet_sum');
    if (el) el.textContent = `${ids.length}개 · ${sum.toLocaleString()} 토큰`;
}

function updateDietModeNote() {
    const mode = $id('diet_mode')?.value || 'compress';
    const el = $id('diet_modenote');
    if (!el) return;
    const world = charWorldName(getCurrentCharacter());
    el.textContent = mode === 'split'
        ? `${DIET_MODES.split.desc}. Description·Personality·Scenario·Character Note에만 쓰여요 (다른 칸은 압축). ${world ? `적용하면 “${world}” 로어북에 항목이 생겨요.` : '⚠️ 연결된 로어북이 없어서 적용하려면 먼저 로어북을 연결해야 해요.'}`
        : mode === 'pick'
            ? `${DIET_MODES.pick.desc}. 문장이 3개보다 적은 칸은 고를 게 없어서 건너뛰어요. “영어로 바꿔서 더 줄이기”는 이 방식에 쓰이지 않아요.`
            : `${DIET_MODES.compress.desc}.`;
}

function isDefaultDietPick(t) {
    if (t.cost === 'perm') return t.tokens >= 300;
    if (t.cost === 'lorec') return t.tokens >= 200;
    return false; // first message / examples / keyword lore are cheap — opt in manually
}

async function refreshDietList() {
    const list = $id('diet_list');
    const char = getCurrentCharacter();
    if (!list) return;
    if (!char) { list.innerHTML = '<p class="bt-note">캐릭터 채팅을 열어주세요.</p>'; return; }
    const targets = await dietTargets(char);
    if (!isOpenChar(char)) return; // another character was opened meanwhile
    dietCache = targets;
    const permEl = $id('diet_perm');
    const permTok = dietCache.filter(t => t.cost === 'perm' || t.cost === 'lorec').reduce((a, t) => a + t.tokens, 0);
    if (permEl) {
        const lvl = permTok <= 1200 ? ['good', '가벼워요'] : permTok <= 2500 ? ['ok', '보통이에요'] : ['warn', '무거운 편이에요'];
        permEl.innerHTML = dietCache.length ? `
            <div class="bt-diet-permbox bt-diet-perm-${lvl[0]}">
                <span class="bt-eyebrow">매번 들어가는 토큰</span>
                <b>${permTok.toLocaleString()}</b>
                <small>${lvl[1]} · 답장마다 이만큼이 채팅 기억 대신 쓰여요</small>
            </div>${cacheNoteHtml(dietCache)}` : '';
    }
    if (!dietCache.length) { list.innerHTML = '<p class="bt-note">줄일 내용이 없어요.</p>'; return; }
    const order = { perm: 0, lorec: 1, once: 2, fade: 3, lorek: 4 };
    const sorted = [...dietCache].sort((a, b) => (order[a.cost] - order[b.cost]) || (b.tokens - a.tokens));
    const max = Math.max(...dietCache.map(t => t.tokens), 1);
    const msgs = recentChatTexts(20);
    for (const t of dietCache) if (t.cost === 'lorek') t.kwNote = dietKeywordNote(t.keys, { msgs, first: rawCardValue(char, 'first_mes') });
    list.innerHTML = sorted.map(t => `
        <label class="bt-diet-row">
            <input type="checkbox" class="bt-diet-check" value="${escapeHtml(t.id)}" ${isDefaultDietPick(t) ? 'checked' : ''}>
            <span class="bt-checkmark" aria-hidden="true">${ico('check')}</span>
            <span class="bt-diet-label"><b>${escapeHtml(t.label)}</b><small class="bt-diet-kind bt-diet-kind-${t.cost}" title="${escapeHtml(DIET_COST[t.cost].desc)}">${DIET_COST[t.cost].label}</small>${t.kwNote ? `<small class="bt-diet-kwnote">${escapeHtml(t.kwNote)}</small>` : ''}</span>
            <span class="bt-tokrow-bar"><i style="width:${Math.max(2, t.tokens / max * 100)}%"></i></span>
            <span class="bt-tokrow-n">${t.tokens.toLocaleString()}</span>
        </label>`).join('');
    list.querySelectorAll('.bt-diet-check').forEach(cb => cb.addEventListener('change', updateDietSum));
    updateDietSum();
    updateDietModeNote();
}

function renderDietResults() {
    const el = $id('diet_results');
    if (!el) return;
    const items = Object.values(dietResults).map(r => r.target).filter(Boolean);
    if (!items.length) { el.innerHTML = ''; return; }
    const totalBefore = items.reduce((a, t) => a + dietResults[t.id].before, 0);
    const totalAfter = items.reduce((a, t) => a + (dietResults[t.id].error ? dietResults[t.id].before : dietResults[t.id].after), 0);
    const pct = totalBefore ? Math.round((1 - totalAfter / totalBefore) * 100) : 0;
    el.innerHTML = `
        <section class="bt-card bt-diet-hero">
            <div><span class="bt-eyebrow">결과</span><h3>${totalBefore.toLocaleString()} → ${totalAfter.toLocaleString()} 토큰</h3></div>
            <span class="bt-diet-pct">${pct >= 0 ? '−' : '+'}${Math.abs(pct)}%</span>
        </section>
        ${items.map(t => {
            const r = dietResults[t.id];
            if (r.error) return `<section class="bt-card bt-card-warn">${cardHead('', escapeHtml(t.label), `실패: ${escapeHtml(r.error)}`)}</section>`;
            const p = r.before ? Math.round((1 - r.after / r.before) * 100) : 0;
            const lore = r.mode === 'split' && r.lore?.length ? `
                <div class="bt-diet-lore">
                    <span>${ico('book')} 키워드 로어북으로 옮길 항목 ${r.lore.length}개 <small>키워드가 나올 때만 들어가요</small></span>
                    ${r.lore.map(e => `<details class="bt-disclosure bt-disclosure-sm"><summary><span><b>${escapeHtml(e.name)}</b> <small class="bt-muted">${escapeHtml(e.keys.join(', '))} · ${e.tokens ?? ''} 토큰</small>${e.kwNote ? ` <small class="bt-diet-kwnote">${escapeHtml(e.kwNote)}</small>` : ''}</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(e.content)}</pre></details>`).join('')}
                </div>` : '';
            return `<section class="bt-card">
                <div class="bt-diet-head"><h4>${escapeHtml(t.label)}${r.mode === 'split' ? ' <small class="bt-muted">· 나누기</small>' : r.mode === 'pick' ? ' <small class="bt-muted">· 원문 고르기</small>' : ''}</h4><span class="bt-diet-tok">${r.before.toLocaleString()} → <b>${r.after.toLocaleString()}</b> <span class="bt-delta ${p > 0 ? 'up' : 'down'}">${p >= 0 ? '−' : '+'}${Math.abs(p)}%</span></span></div>
                ${r.checks?.length ? `<div class="bt-diet-removed bt-diet-checks" role="note"><span>${ico('triangle-exclamation')} 적용 전에 확인하세요</span>${renderList(r.checks)}</div>` : ''}
                ${r.funRisk?.length ? `<div class="bt-diet-removed bt-diet-funrisk"><span>${ico('masks-theater')} 재미가 줄어들 수 있는 부분</span>${renderList(r.funRisk)}</div>` : ''}
                ${r.removed?.length ? `<div class="bt-diet-removed"><span>빠지거나 합쳐진 내용</span>${renderList(r.removed)}</div>` : ''}
                <details class="bt-disclosure bt-disclosure-sm"><summary><span>원래 내용 보기</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(r.original ?? t.text)}</pre></details>
                ${r.mode === 'split' ? '<div class="bt-diet-sub">칸에 남는 핵심</div>' : ''}
                <pre class="bt-paste bt-diet-out">${escapeHtml(r.compressed)}</pre>
                ${lore}
                <div class="bt-actions bt-actions-end">
                    <button type="button" class="bt-btn bt-btn-sm bt-diet-copy" data-id="${escapeHtml(t.id)}">${ico('copy')}<span>복사</span></button>
                    ${t.kind === 'lore' || t.field ? `<button type="button" class="bt-btn bt-btn-sm bt-btn-primary bt-diet-apply" data-id="${escapeHtml(t.id)}">${ico('file-import')}<span>적용</span></button>` : ''}
                </div>
            </section>`;
        }).join('')}`;
    el.querySelectorAll('.bt-diet-copy').forEach(b => b.addEventListener('click', () => {
        const r = dietResults[b.dataset.id];
        if (!r) return;
        const extra = r.mode === 'split' && r.lore?.length ? `\n\n${r.lore.map(e => `[로어북: ${e.name} | 키워드: ${e.keys.join(', ')}]\n${e.content}`).join('\n\n')}` : '';
        copyText((r.compressed || '') + extra);
    }));
    el.querySelectorAll('.bt-diet-apply').forEach(b => b.addEventListener('click', async () => {
        const r = dietResults[b.dataset.id];
        const t = r?.target;
        if (!t || !r) return;
        const ok = r.mode === 'split' ? await applySplit(t, r) : await applyReplace(t, r.compressed, { note: dietCheckNote(r), expect: r.original ?? null });
        if (ok) { b.classList.add('disabled'); b.querySelector('span').textContent = '적용됨'; runDoctorLocal(true); refreshDietList(); }
    }));
}

async function runDiet() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const ids = [...document.querySelectorAll('#bt_panel .bt-diet-check:checked')].map(x => x.value);
    const targets = dietCache.filter(t => ids.includes(t.id));
    if (!targets.length) { toastr.warning('줄일 항목을 골라주세요'); return; }
    const level = $id('diet_level').value;
    const mode = $id('diet_mode').value;
    const keepExamples = $id('diet_keepex').checked;
    const positive = $id('diet_positive').checked;
    const protectFun = $id('diet_protect').checked;
    const toEnglish = $id('diet_en').checked;
    const dietChar = getCurrentCharacter();
    const still = () => getCurrentCharacter()?.avatar === dietChar?.avatar;
    const dietCharData = await loadCharData(dietChar);
    // other permanent parts as context so duplicates across fields can be merged
    const contextFor = (t) => dietCache.filter(x => x.id !== t.id && (x.cost === 'perm' || x.cost === 'lorec'))
        .map(x => `### ${x.label}\n${truncate(x.text, 1500)}`).join('\n\n');
    // v4.9.1: inputs for the 0-token result checks
    const c0 = ctx();
    const charName = String(c0.name2 || '').trim();
    const userName = String(c0.name1 || '').trim();
    const names = dietKnownNames(dietCache, userName);
    const persona = [...userName].length >= 2 && userName !== charName && !/^\{\{user\}\}$/i.test(userName) && !names.includes(userName) ? userName : '';
    const quotesStay = !toEnglish || getSettings().pasteKeepLines !== false;
    const msgs = recentChatTexts(20);
    if (running) return; // pressed twice while the lines above were waiting
    running = true;
    stopRequested = false;
    updateRunState();
    dietResults = {};
    try {
        for (const [i, t] of targets.entries()) {
            if (stopRequested || !still()) break;
            const split = mode === 'split' && t.kind === 'field' && SPLITTABLE_FIELDS.includes(t.field);
            const pick = mode === 'pick';
            try {
                const common = { text: t.text, label: t.label, level, keepExamples: keepExamples || t.field === 'mes_example', protectFun, charData: dietCharData, context: contextFor(t), toEnglish };
                const got = await withTimer(`${split ? '🗂️' : pick ? '🔎' : '✂️'} (${i + 1}/${targets.length}) ${t.label} ${split ? '나누는' : pick ? '고르는' : '줄이는'} 중…`,
                    split ? splitToLore(common) : pick ? pickSentences({ ...common, kind: t.kind, field: t.field || '' }) : compressText({ ...common, kind: t.kind, positive }));
                if (!still()) break;
                const r = dietResults[t.id] = got;
                r.original = t.text;
                r.target = { ...t };
                r.checks = dietChecks(t.text, r, { quotesKept: common.keepExamples && quotesStay, names, persona });
                for (const e of r.lore || []) e.kwNote = dietKeywordNote(e.keys, { msgs, quietOk: true });
            } catch (e) {
                if (stopRequested || !still()) break; // stopped by the creator, not a failure of this item
                dietResults[t.id] = { error: e.message, before: t.tokens, target: { ...t } };
            }
            renderDietResults();
        }
        const done = Object.values(dietResults).filter(r => !r.error);
        const cut = (list) => list.reduce((a, r) => a + (r.before - r.after), 0);
        if (!still()) { setStatus('⏹ 다른 캐릭터로 바뀌어서 토큰 다이어트를 멈췄어요'); return; }
        if (!done.length) {
            setStatus(stopRequested ? '⏹ 토큰 다이어트를 중단했어요' : '❌ 토큰 다이어트 실패: 줄인 항목이 없어요');
            if (!stopRequested) { btError('한 항목도 줄이지 못했어요. 항목마다 이유를 적어 뒀어요.'); setMinimized(false); scrollPanelTo($id('diet_results')); }
            return;
        }
        // only what is sent every turn is saved every turn
        const each = cut(done.filter(r => ['perm', 'lorec'].includes(r.target.cost)));
        const some = cut(done.filter(r => !['perm', 'lorec'].includes(r.target.cost)));
        const text = [each > 0 ? `매번 ${each.toLocaleString()} 토큰` : '', some > 0 ? `가끔 들어가는 곳에서 ${some.toLocaleString()} 토큰` : ''].filter(Boolean).join(', ');
        const left = targets.length - done.length;
        setStatus(`${stopRequested ? '⏹ 토큰 다이어트 중단' : '✅ 토큰 다이어트 완료'} — ${text ? `${text} 줄일 수 있어요` : '줄어든 항목이 없어요'}${left ? ` (${left}개는 못 줄였어요)` : ''}`);
        if (text) toastr.success(`${text}을 줄일 수 있어요. 확인 후 적용하세요.`);
        setMinimized(false);
        scrollPanelTo($id('diet_results'));
    } finally {
        running = false;
        updateRunState();
    }
}

const REF_DIET_PART = 40000;

async function runReferenceDiet() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
    const ta = $id('reftext');
    const text = ta.value.trim();
    if (!text) { toastr.warning('원작 자료가 비어 있어요'); return; }
    running = true;
    updateRunState();
    try {
        // v4.31.0: long material is summarized piece by piece; everything after 60,000 characters used to be dropped
        const parts = splitSource(text, REF_DIET_PART, Math.ceil(text.length / REF_DIET_PART) + 1);
        const got = [];
        for (const [i, p] of parts.entries()) {
            if (stopRequested) throw new Error('중단됨');
            got.push(await withTimer(`✂️ 원작 자료 요약 중…${parts.length > 1 ? ` (${i + 1}/${parts.length})` : ''}`, compressText({ text: p, label: '원작 자료', kind: 'reference', level: 'normal', keepExamples: true, positive: false, isReference: true })));
        }
        const r = { compressed: got.map(x => x.compressed).join('\n\n'), before: got.reduce((a, x) => a + x.before, 0), after: got.reduce((a, x) => a + x.after, 0) };
        if (getCurrentCharacter()?.avatar !== char.avatar) throw new Error('그사이 다른 캐릭터로 바뀌어서 저장하지 않았어요');
        if (!String(r.compressed || '').trim() || r.after >= r.before) throw new Error('요약했더니 오히려 길어지거나 비어서, 원래 자료를 그대로 뒀어요');
        const cd = await loadCharData(char);
        cd.refBackup = ta.value; // what is on screen right now (may be unsaved edits)
        cd.refText = r.compressed;
        if (await saveCharData(char, cd, { hand: ['refText', 'refBackup'] }) === false) throw new Error('저장하지 못해서 원래 자료를 그대로 뒀어요');
        ta.value = r.compressed;
        updateRefCount();
        $id('ref_undo').style.display = '';
        setStatus(`✅ 원작 자료 요약 완료 — ${r.before.toLocaleString()} → ${r.after.toLocaleString()} 토큰`);
        toastr.success('원작 자료를 요약했어요. 마음에 안 들면 되돌리기를 누르세요.');
    } catch (e) {
        setStatus(`❌ 요약 실패: ${e.message}`);
        btError(`요약 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

async function undoReferenceDiet() {
    const char = getCurrentCharacter();
    if (!char) return;
    const cd = await loadCharData(char);
    if (!cd.refBackup) return;
    cd.refText = cd.refBackup;
    cd.refBackup = '';
    if (await saveCharData(char, cd, { hand: ['refText', 'refBackup'] }) === false) return;
    $id('reftext').value = cd.refText;
    updateRefCount();
    $id('ref_undo').style.display = 'none';
    toastr.success('원작 자료를 요약 전으로 되돌렸어요');
}

function bindDietUI() {
    $id('diet_run').addEventListener('click', runDiet);
    $id('diet_keepex').checked = true;
    $id('diet_positive').checked = true;
    $id('diet_level').value = 'light';
    $id('diet_mode').value = 'compress';
    $id('diet_mode').addEventListener('change', updateDietModeNote);
    $id('diet_protect').checked = true;
    $id('ref_diet').addEventListener('click', runReferenceDiet);
    $id('ref_undo').addEventListener('click', undoReferenceDiet);
    updateDietModeNote();
    bindRestyleUI();
}


