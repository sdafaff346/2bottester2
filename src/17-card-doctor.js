// ---------------------------------------------------------------------------
// Card doctor (카드 진단): tokens, prohibition overload, model fit, roleplay weaknesses
// ---------------------------------------------------------------------------

const DOCTOR_FIELDS = [
    ['description', 'Description', true],
    ['personality', 'Personality', true],
    ['scenario', 'Scenario', true],
    ['mesExamples', '예시 대사', true],
    ['system', '시스템 프롬프트', true],
    ['jailbreak', 'Post-History 지시', true],
    ['charDepthPrompt', 'Character Note', true],
    ['firstMessage', '첫 메시지', false],
];

const MODEL_FAMILIES = {
    gpt: { label: 'GPT', icon: 'circle-nodes' },
    claude: { label: 'Claude', icon: 'feather' },
    gemini: { label: 'Gemini', icon: 'star' },
};

async function countTokens(text) {
    const t = String(text || '');
    if (!t) return 0;
    try {
        const n = await ctx().getTokenCountAsync(t);
        if (Number.isFinite(n)) return n;
    } catch { /* fall back */ }
    return Math.ceil(t.length / 2.2);
}

/** Lorebook entries attached to the character: linked world file first, else the embedded book. */
// ---------- lorebook access with fallbacks (works on older / newer SillyTavern) ----------

const worldNameCache = {};

/** The character's primary lorebook name, from every place SillyTavern may keep it. */
function charWorldName(char) {
    if (!char) return '';
    return char?.data?.extensions?.world
        || char?.extensions?.world
        || (editorBelongsTo(char) ? (document.querySelector('#character_world')?.value || '') : '')
        || (char.shallow || !char.data?.extensions ? worldNameCache[char.avatar] : '') // a full card knows it: no name means it was unlinked
        || '';
}

/** Like charWorldName, but asks the server for the full character when the local copy is incomplete. */
async function resolveCharWorld(char) {
    const quick = charWorldName(char);
    if (quick || !char?.avatar) return quick;
    try {
        const res = await fetch('/api/characters/get', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ avatar_url: char.avatar }) });
        if (res.ok) {
            const full = await res.json();
            const name = full?.data?.extensions?.world || '';
            worldNameCache[char.avatar] = name;
            return name;
        }
    } catch (e) { console.warn(LOG, 'character fetch failed', e); }
    return '';
}

async function loadWorld(name) {
    const c = ctx();
    if (typeof c.loadWorldInfo === 'function') {
        const d = await c.loadWorldInfo(name);
        if (d) return d;
    }
    const wi = await worldInfoModule();
    if (typeof wi?.loadWorldInfo === 'function') {
        const d = await wi.loadWorldInfo(name);
        if (d) return d;
    }
    const res = await fetch('/api/worldinfo/get', { method: 'POST', headers: c.getRequestHeaders(), body: JSON.stringify({ name }) });
    if (!res.ok) throw new Error(`로어북 “${name}”${josa(name, '을/를')} 불러오지 못했어요 (${res.status})`);
    return await res.json();
}

async function saveWorld(name, data) {
    const c = ctx();
    if (typeof c.saveWorldInfo === 'function') return c.saveWorldInfo(name, data, true);
    const wi = await worldInfoModule();
    if (typeof wi?.saveWorldInfo === 'function') return wi.saveWorldInfo(name, data, true);
    const res = await fetch('/api/worldinfo/edit', { method: 'POST', headers: c.getRequestHeaders(), body: JSON.stringify({ name, data }) });
    if (!res.ok) throw new Error(`로어북 저장 실패 (${res.status})`);
}

/** Every lorebook name SillyTavern knows (for the manual picker). */
async function allWorldNames() {
    const wi = await worldInfoModule();
    const fromModule = Array.isArray(wi?.world_names) ? wi.world_names : [];
    const fromDom = [...document.querySelectorAll('#world_editor_select option, #world_info option')].map(o => (o.textContent || '').trim()).filter(Boolean);
    return [...new Set([...fromModule, ...fromDom])].filter(n => n && !/^-+|^\s*$/.test(n)).sort((a, b) => a.localeCompare(b));
}

async function getLoreEntries(char) {
    const out = [];
    const worldName = await resolveCharWorld(char);
    if (worldName) {
        try {
            const data = await loadWorld(worldName);
            for (const e of Object.values(data?.entries || {})) {
                out.push({
                    name: e.comment || arr(e.key).slice(0, 3).join(', ') || `#${e.uid}`,
                    keys: arr(e.key).map(String).filter(Boolean),
                    content: String(e.content || ''),
                    constant: !!e.constant,
                    enabled: !e.disable,
                    source: worldName,
                });
            }
        } catch (err) { console.warn(LOG, 'loadWorldInfo failed', err); }
    }
    if (!out.length) {
        for (const e of char?.data?.character_book?.entries || []) {
            out.push({
                name: e.comment || e.name || arr(e.keys).slice(0, 3).join(', ') || '항목',
                keys: arr(e.keys).map(String).filter(Boolean),
                content: String(e.content || ''),
                constant: !!e.constant,
                enabled: e.enabled !== false,
                source: '카드 내장',
            });
        }
    }
    return out;
}

function tokenLevel(n) {
    if (n <= 1500) return { key: 'good', label: '가벼움' };
    if (n <= 3000) return { key: 'ok', label: '적당함' };
    if (n <= 5000) return { key: 'warn', label: '많은 편' };
    return { key: 'bad', label: '과함' };
}

async function analyzeTokens(char) {
    let f = {};
    try { f = ctx().getCharacterCardFields?.() ?? {}; } catch { /* ignore */ }
    const fallback = { description: char?.description, personality: char?.personality, scenario: char?.scenario, mesExamples: char?.mes_example, firstMessage: char?.first_mes };
    const rows = [];
    for (const [key, label, permanent] of DOCTOR_FIELDS) {
        const text = String(f[key] ?? fallback[key] ?? '').trim();
        if (!text) continue;
        rows.push({ key, label, permanent, text, tokens: await countTokens(text) });
    }
    const lore = await getLoreEntries(char);
    for (const e of lore) e.tokens = e.enabled ? await countTokens(e.content) : 0;
    const active = lore.filter(e => e.enabled);
    const loreConstant = active.filter(e => e.constant).reduce((a, e) => a + e.tokens, 0);
    const loreTriggered = active.filter(e => !e.constant);
    const cardPermanent = rows.filter(r => r.permanent).reduce((a, r) => a + r.tokens, 0);
    const permanent = cardPermanent + loreConstant;
    return {
        rows, lore, permanent, cardPermanent, loreConstant,
        loreTriggeredCount: loreTriggered.length,
        loreTriggeredTokens: loreTriggered.reduce((a, e) => a + e.tokens, 0),
        firstMes: rows.find(r => r.key === 'firstMessage')?.tokens || 0,
        maxContext: Number(ctx().maxContext) || 0,
        level: tokenLevel(permanent),
        regex: arr(char?.data?.extensions?.regex_scripts),
        charName: String(char?.name || ''),
    };
}

// --- local lint ---

const NEG_RE = /(\bdon'?t\b|\bdo not\b|\bnever\b|\bmust not\b|\bmustn'?t\b|\bshould not\b|\bshouldn'?t\b|\bavoid\b|\bforbidden\b|\bprohibited\b|\bnot allowed\b|\bno longer\b|금지|하지\s*마|하지\s*말|하지\s*않도록|해서는\s*안|하면\s*안|안\s*된다|말\s*것|않을\s*것|절대\s|없도록|삼가|禁止|厳禁|しないこと|するな|しないで|してはいけない|決して|べからず)/i;
const EMPH_RE = /(\bMUST\b|\bIMPORTANT\b|\bALWAYS\b|\bNEVER\b|\bCRITICAL\b|반드시|무조건|절대|필수|중요|必ず|絶対|重要|!!+)/g;

function splitSentences(text) {
    return String(text || '')
        .replace(/([.!?。！？])\s+/g, '$1\n')
        .split(/\n+/)
        .map(x => x.replace(/^[\s\-*•·>#\d.)]+/, '').trim())
        .filter(x => x.length >= 4);
}

function lintCard(stats, userName) {
    const findings = [];
    const add = (severity, category, title, detail, examples = []) => findings.push({ severity, category, title, detail, examples });
    const permTexts = [
        ...stats.rows.filter(r => r.permanent).map(r => ({ where: r.label, text: r.text })),
        ...stats.lore.filter(e => e.enabled && e.constant).map(e => ({ where: `로어북: ${e.name}`, text: e.content })),
    ];

    // 1) prohibition overload
    const sentences = permTexts.flatMap(p => splitSentences(p.text).map(s => ({ where: p.where, s })));
    // specific prohibitions that name a replacement behaviour are a good pattern — don't count them
    const REPLACEMENT_RE = /(대신|아니라|instead|rather than|reads as|, not |not an? |characterization|→|except|exception|예외|unless|하되|말고)/i;
    const negAll = sentences.filter(x => NEG_RE.test(x.s));
    const neg = negAll.filter(x => !REPLACEMENT_RE.test(x.s));
    const goodNeg = negAll.length - neg.length;
    const ratio = sentences.length ? neg.length / sentences.length : 0;
    if (neg.length >= 8 && ratio >= 0.2) {
        add('medium', '막연한 금지문', `대체 행동 없는 금지문이 많아요 (${neg.length}문장, 전체의 ${Math.round(ratio * 100)}%)`,
            `"~하지 마"만 있고 "대신 어떻게 하는지"가 없는 문장이 많으면 모델이 몸을 사려서 연기가 밋밋해질 수 있어요. 금지문을 지우지 말고 대체 행동을 붙여 주세요 (예: "놀라도 소리치지 않는다 → 느리게 눈만 깜빡인다").${goodNeg ? ` 대체 행동이 붙은 구체적인 금지문 ${goodNeg}개는 좋은 방식이라 세지 않았어요.` : ''}`,
            neg.slice(0, 5).map(x => `[${x.where}] ${x.s}`));
    } else if (neg.length >= 5 && ratio >= 0.12) {
        add('low', '막연한 금지문', `대체 행동 없는 금지문이 조금 있어요 (${neg.length}문장)`,
            '금지문은 지우지 말고, 그 대신 캐릭터가 무엇을 하는지를 한 구절 붙이면 연기가 더 살아나요.',
            neg.slice(0, 4).map(x => `[${x.where}] ${x.s}`));
    }

    // 2) shouting / emphasis spam
    // section headings like "### IDENTITY" are structure, not shouting
    const allPerm = permTexts.map(p => p.text).join('\n').split('\n').filter(l => !/^\s*(#{1,6}\s|\[[^\]]*\]\s*$|[A-Z][A-Z\s&:/-]{2,}$)/.test(l)).join('\n');
    const emph = allPerm.match(EMPH_RE) || [];
    const caps = allPerm.match(/\b[A-Z]{4,}\b/g) || [];
    if (emph.length >= 10 || caps.length >= 10) {
        add('medium', '강조어 남발', `강조어가 너무 많아요 (강조 ${emph.length}회, 대문자 단어 ${caps.length}개)`,
            '"반드시·절대·MUST·IMPORTANT·!!"가 많으면 무엇이 진짜 중요한지 흐려지고, 모델이 규칙 지키기에만 매달려 연기가 딱딱해져요. 정말 중요한 1~2개만 남기세요.',
            [...new Set([...emph, ...caps])].slice(0, 8));
    }

    // 3) duplicated sentences
    const seen = new Map();
    const dups = [];
    for (const x of sentences) {
        const k = x.s.replace(/\s+/g, ' ').toLowerCase();
        if (k.length < 10) continue;
        if (seen.has(k)) dups.push(seen.get(k) === x.where ? `[${x.where}] ${x.s}` : `[${seen.get(k)} ↔ ${x.where}] ${x.s}`);
        else seen.set(k, x.where);
    }
    if (dups.length) add('medium', '중복', `같은 문장이 여러 곳에 있어요 (${dups.length}개)`, '같은 내용이 반복되면 토큰만 늘고, 모델이 그 부분을 과하게 강조해서 받아들여요.', dups.slice(0, 4));

    // 5) sizes
    if (stats.level.key === 'bad') add('high', '토큰 과다', `항상 들어가는 토큰이 ${stats.permanent.toLocaleString()}개로 너무 많아요`, '매 응답마다 이만큼이 들어가서 비용·속도에 불리하고, 대화 기록이 들어갈 자리가 줄어요. 중요도가 낮은 설정은 키워드 로어북으로 옮기세요.');
    else if (stats.level.key === 'warn') add('medium', '토큰 과다', `항상 들어가는 토큰이 ${stats.permanent.toLocaleString()}개로 많은 편이에요`, '모든 대화에 꼭 필요한 정보만 카드에 남기고, 특정 상황에만 필요한 설정은 키워드 로어북으로 옮기면 좋아요.');
    if (stats.maxContext && stats.permanent / stats.maxContext > 0.25) add('high', '토큰 과다', `컨텍스트의 ${Math.round(stats.permanent / stats.maxContext * 100)}%를 카드가 차지해요`, '대화 기억이 금방 밀려나서 봇이 최근 대화를 잘 잊어요.');
    const fm = stats.rows.find(r => r.key === 'firstMessage');
    if (fm && fm.tokens > 700) add('medium', '첫 메시지', `첫 메시지가 길어요 (${fm.tokens.toLocaleString()} 토큰)`, '첫 메시지 길이와 문체를 모델이 그대로 따라해서, 이후 응답도 계속 길고 장황해지기 쉬워요.');
    const ex = stats.rows.find(r => r.key === 'mesExamples');
    if (ex && ex.tokens > 1500) add('medium', '예시 대사', `예시 대사가 길어요 (${ex.tokens.toLocaleString()} 토큰)`, '예시 대사가 길면 봇이 그 문장을 그대로 베끼거나 같은 표현을 반복하기 쉬워요. 말투가 드러나는 짧은 예시 3~5개면 충분해요.');

    // 6) lorebook
    const active = stats.lore.filter(e => e.enabled);
    const noKey = active.filter(e => !e.constant && !e.keys.length);
    if (noKey.length) add('medium', '로어북', `키워드가 없는 로어북 항목이 ${noKey.length}개 있어요`, '상시(constant)도 아니고 키워드도 없으면 절대 불러와지지 않아요.', noKey.slice(0, 5).map(e => e.name));
    const commonKeys = new Set(['나', '너', '그', '그녀', '우리', '사람', '말', 'the', 'a', 'i', 'you', 'he', 'she', 'it', 'and', '私', '俺', '僕', 'の', 'は']);
    const weakKeys = active.flatMap(e => e.keys.filter(k => k.trim().length <= 1 || commonKeys.has(k.trim().toLowerCase())).map(k => `${e.name}: "${k}"`));
    if (weakKeys.length) add('medium', '로어북', `너무 흔한 키워드가 있어요 (${weakKeys.length}개)`, '한 글자나 흔한 단어가 키워드면 거의 매번 발동해서, 상시 항목처럼 토큰을 먹어요.', weakKeys.slice(0, 6));
    const keyMap = new Map();
    for (const e of active) for (const k of e.keys) { const kk = k.trim().toLowerCase(); if (!kk) continue; keyMap.set(kk, [...(keyMap.get(kk) || []), e.name]); }
    const dupKeys = [...keyMap.entries()].filter(([, v]) => v.length > 1);
    if (dupKeys.length) add('low', '로어북', `여러 항목이 같은 키워드를 써요 (${dupKeys.length}개)`, '같은 키워드에 여러 항목이 한꺼번에 발동해서 토큰이 튈 수 있어요. 의도한 게 아니면 정리하세요.', dupKeys.slice(0, 5).map(([k, v]) => `"${k}" → ${v.join(', ')}`));
    const big = active.filter(e => e.tokens > 600);
    if (big.length) add('low', '로어북', `아주 긴 로어북 항목이 ${big.length}개 있어요`, '항목 하나가 길면 발동할 때마다 토큰이 크게 늘어요. 여러 항목으로 쪼개면 필요한 부분만 불러와져요.', big.slice(0, 5).map(e => `${e.name} (${e.tokens} 토큰)`));
    if (stats.loreConstant > 1500) add('medium', '로어북', `상시(constant) 로어북이 ${stats.loreConstant.toLocaleString()} 토큰이에요`, '상시 항목은 카드 본문처럼 매번 들어가요. 꼭 필요한 것만 상시로 두고 나머지는 키워드 항목으로 바꾸세요.');

    findings.push(...lintRegex(stats, userName), ...lintStatusRules(stats));
    const order = { high: 0, medium: 1, low: 2 };
    return findings.sort((a, b) => order[a.severity] - order[b.severity]);
}

const escRe = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "/pattern/flags" or a bare pattern → RegExp (throws on a broken pattern, like SillyTavern would fail). */
function cardRegexOf(sc, charName, userName) {
    let str = String(sc.findRegex || '');
    const mode = Number(sc.substituteRegex) || (sc.substituteRegex === true ? 1 : 0);
    if (mode) {
        const sub = (n) => (mode === 2 ? escRe(n) : n);
        str = str.replace(/\{\{char\}\}/gi, sub(charName || 'char')).replace(/\{\{user\}\}/gi, sub(userName || 'user'));
    }
    const m = str.match(/^\/([\s\S]+)\/([a-z]*)$/i);
    return m ? new RegExp(m[1], m[2]) : new RegExp(str);
}

/**
 * Card regex check (v4.10.0, no AI): scripts embedded in the card that do not compile, refer to a
 * capture group that does not exist, match an empty string, or never match the recent chat.
 * Only display-only / prompt-only scripts are tested on the chat, because other output scripts have
 * already rewritten the stored messages.
 */
function lintRegex(stats, userName) {
    const out = [];
    const add = (severity, title, detail, examples = []) => out.push({ severity, category: '카드 정규식', title, detail, examples });
    const scripts = arr(stats.regex).filter(sc => sc && !sc.disabled && String(sc.findRegex || '').trim());
    if (!scripts.length) return out;
    const chat = arr(ctx().chat).filter(m => m && !m.is_system && typeof m.mes === 'string').slice(-30);
    const name = (sc) => sc.scriptName || '이름 없는 정규식';
    const broken = []; const badGroup = []; const empty = []; const unused = [];
    for (const sc of scripts) {
        let re;
        try { re = cardRegexOf(sc, stats.charName, userName); } catch (e) { broken.push(`${name(sc)}: ${e.message}`); continue; }
        const groups = (new RegExp(`${re.source}|`).exec('') || []).length - 1;
        const refs = [...String(sc.replaceString || '').matchAll(/\$(\d{1,2})/g)].map(x => Number(x[1])).filter(n => n > groups);
        if (refs.length) badGroup.push(`${name(sc)}: $${refs[0]} (괄호 묶음 ${groups}개)`);
        const probe = new RegExp(re.source, re.flags.replace('g', '').replace('y', ''));
        if (probe.test('') && String(sc.replaceString || '')) empty.push(name(sc));
        if (sc.markdownOnly || sc.promptOnly) {
            const place = arr(sc.placement).map(Number);
            const pool = chat.filter(m => (m.is_user ? place.includes(1) : place.includes(2)));
            if (pool.length >= 5 && !pool.some(m => probe.test(m.mes))) unused.push(`${name(sc)} (최근 ${pool.length}개 메시지)`);
        }
    }
    if (broken.length) add('high', `작동하지 않는 정규식이 ${broken.length}개 있어요`, '패턴에 문법 오류가 있어서 SillyTavern이 이 정규식을 건너뛰어요. 확장 → 정규식에서 패턴을 고쳐 주세요.', broken.slice(0, 5));
    if (badGroup.length) add('medium', `없는 괄호 묶음을 쓰는 정규식이 ${badGroup.length}개 있어요`, '바꿀 글의 $숫자가 패턴의 괄호 묶음 개수보다 커서, 그 자리가 빈칸이나 글자 그대로 나와요.', badGroup.slice(0, 5));
    if (empty.length) add('medium', `빈 글에도 맞는 정규식이 ${empty.length}개 있어요`, '패턴이 아무 글자도 없는 자리에도 맞아서, 바꿀 글이 엉뚱한 곳에 여러 번 끼어들 수 있어요. 패턴에 꼭 있어야 하는 글자를 넣어 주세요.', empty.slice(0, 5));
    if (unused.length) add('low', `최근 채팅에서 한 번도 안 맞은 정규식이 ${unused.length}개 있어요`, '화면용·프롬프트용 정규식인데 최근 메시지 어디에도 안 맞았어요. 드문 장면용이면 괜찮고, 아니면 봇 답장 형식이 바뀌었는지 확인해 주세요.', unused.slice(0, 5));
    return out;
}

const STATUS_WORD_RE = /(상태\s*창|스테이터스|status\s*(?:window|bar|block|panel|board)|statusblock|<status|状态栏|状態欄|ステータス)/i;

/** One status-window instruction found in a card field or lorebook entry. */
function statusRuleOf(where, text) {
    const t = String(text || '');
    if (!STATUS_WORD_RE.test(t)) return null;
    const tags = [...new Set([...t.matchAll(/<([a-zA-Z_][\w-]*)[^>]*>[\s\S]*?<\/\1>/g)].map(x => x[1].toLowerCase()))];
    const keys = [...new Set([...t.matchAll(/^[ \t>*\-•|]*([^\s:：<>{}[\]|][^:：\n<>{}|]{0,18}?)\s*[:：]/gm)].map(x => x[1].trim().toLowerCase()).filter(k => k && !/^https?$/.test(k)))];
    const fence = /```/.test(t);
    if (!tags.length && keys.length < 3 && !fence) return null;
    return { where, tags, keys };
}

/**
 * Status-window rule conflicts (v4.10.0, no AI): the same status window defined in several places
 * (card fields, lorebook entries) means the model gets two templates and mixes them.
 */
function lintStatusRules(stats) {
    const out = [];
    const rules = [
        ...stats.rows.filter(r => r.key !== 'firstMessage' && r.key !== 'mesExamples').map(r => statusRuleOf(r.label, r.text)),
        ...stats.lore.filter(e => e.enabled).map(e => statusRuleOf(`로어북: ${e.name}`, e.content)),
    ].filter(Boolean);
    if (rules.length < 2) return out;
    const tagSets = rules.filter(r => r.tags.length);
    const tagClash = tagSets.length >= 2 && tagSets.some(a => tagSets.some(b => a !== b && !a.tags.some(t => b.tags.includes(t))));
    const keySets = rules.filter(r => r.keys.length >= 3);
    const keyClash = keySets.length >= 2 && keySets.some(a => keySets.some(b => {
        if (a === b) return false;
        const same = a.keys.filter(k => b.keys.includes(k)).length;
        return same / Math.min(a.keys.length, b.keys.length) < 0.5;
    }));
    if (tagClash || keyClash) {
        out.push({ severity: 'high', category: '상태창', title: `상태창 형식이 ${rules.length}곳에서 서로 달라요`,
            detail: `${tagClash ? '감싸는 태그 이름이' : '항목 이름이'} 서로 달라서, 봇이 두 형식을 섞거나 매번 다른 상태창을 쓸 수 있어요. 형식은 한 곳에만 두고, 나머지 곳에서는 그 형식을 따르라고만 적어 주세요.`,
            examples: rules.map(r => `${r.where}: ${r.tags.length ? `<${r.tags.slice(0, 3).join('>, <')}>` : r.keys.slice(0, 6).join(', ')}`).slice(0, 6) });
    } else {
        out.push({ severity: 'medium', category: '상태창', title: `상태창 규칙이 ${rules.length}곳에 있어요`,
            detail: '같은 상태창 규칙이 여러 곳에 있으면 토큰이 겹치고, 한 곳만 고쳤을 때 둘이 어긋나요. 한 곳에만 두는 것을 권해요.',
            examples: rules.map(r => r.where).slice(0, 6) });
    }
    return out;
}

// --- local chat stats ---

/**
 * v4.8: stock phrases AI roleplay overuses (Antislop 2025, Shaib 2025). Shown for reference only and never
 * scored: once or twice is fine, the same one in many replies reads as machine-made. [label, pattern]
 */
const CLICHE_PATTERNS = [
    ['입꼬리가 올라감', /입꼬리[가를]?\s*(?:살짝\s*)?(?:올라|올리|올렸|말려|말아)/],
    ['숨을 삼킴·들이켬', /숨을\s*(?:삼켰|삼키|들이켰|들이키|훅\s*들이)/],
    ['숨이 멎음', /숨이\s*(?:멎|막히|턱\s*막)/],
    ['눈을 가늘게 뜸', /눈을\s*가늘게/],
    ['낮게 웃음·낮은 웃음', /낮게\s*웃|낮은\s*웃음/],
    ['나지막이·나직이', /나지막(?:이|한)|나직(?:이|한|하게)/],
    ['옅은·희미한 미소', /(?:옅은|희미한|엷은)\s*미소/],
    ['심장이 쿵·두근', /심장이\s*(?:쿵|두근|철렁|빠르게\s*뛰)/],
    ['등골이 오싹', /등골이\s*(?:오싹|서늘)/],
    ['전류가 흐름', /전류가\s*(?:흐르|흘렀|통하)/],
    ['공기가 무거워짐·팽팽해짐', /공기가\s*(?:무거워|팽팽|달라|얼어)/],
    ['정적·침묵이 흐름', /(?:정적|침묵)이\s*(?:흘렀|흐르|감돌)/],
    ['시간이 멈춘 듯', /시간이\s*멈춘\s*(?:듯|것\s*같)/],
    ['눈동자가 흔들림', /눈동자가\s*(?:흔들|떨리)/],
    ['눈빛이 어두워짐', /눈빛이\s*(?:어두워|깊어|짙어)/],
    ['무언가가 스침', /무언가가?\s*스(?:쳤|치)/],
    ['알 수 없는 감정·묘한 감정', /(?:알\s*수\s*없는|묘한)\s*(?:감정|기분)/],
    ['턱에 힘이 들어감', /턱(?:에|이)\s*(?:힘이|굳)/],
    ['입술을 깨묾', /입술을\s*(?:깨물|짓씹)/],
    ['~하지 않을 수 없었다', /하지\s*않을\s*수\s*없었/],
    ['오존·라벤더 같은 냄새', /오존|라벤더|머스크\s*향|바닐라\s*향/],
    ['shiver down the spine', /shiver(?:s)?\s+(?:ran\s+|run\s+)?down/i],
    ['breath hitched', /breath\s+hitch/i],
    ['barely above a whisper', /barely\s+above\s+a\s+whisper/i],
    ['a mix of ~', /\ba\s+mix(?:ture)?\s+of\b/i],
    ['testament to', /testament\s+to/i],
    ['smirk', /\bsmirk/i],
    ['eyes darkened', /eyes\s+darken/i],
    ['ministrations', /ministrations/i],
];

/** How many bot replies use each stock phrase (only phrases that appear at least once). */
function clicheCounts(texts) {
    return CLICHE_PATTERNS.map(([label, re]) => [label, texts.filter(t => re.test(t)).length]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
}

function chatStats() {
    const bots = ctx().chat.filter(m => m && !m.is_user && !m.is_system && typeof m.mes === 'string').slice(-30);
    if (!bots.length) return null;
    const lens = bots.map(m => m.mes.length);
    const avg = Math.round(lens.reduce((a, b) => a + b, 0) / lens.length);
    const opener = (t) => t.replace(/^[\s*"「『“]+/, '').slice(0, 10);
    const opCount = new Map();
    for (const m of bots) { const o = opener(m.mes); if (o.length >= 4) opCount.set(o, (opCount.get(o) || 0) + 1); }
    const repeatedOpeners = [...opCount.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 4);

    // phrases (5-char windows over normalized text) repeated across ≥3 messages
    const grams = new Map();
    for (const [i, m] of bots.entries()) {
        const t = m.mes.replace(/\s+/g, ' ');
        const local = new Set();
        const words = t.split(' ');
        for (let j = 0; j + 3 <= words.length; j++) {
            const g = words.slice(j, j + 3).join(' ');
            if (g.replace(/[^\p{L}]/gu, '').length >= 6) local.add(g);
        }
        for (const g of local) grams.set(g, (grams.get(g) || new Set()).add(i));
    }
    const repeatedPhrases = [];
    const candidates = [...grams.entries()].map(([g, set]) => [g, set.size]).filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]);
    for (const [g, n] of candidates) {
        const w = g.split(' ');
        // skip windows that overlap a phrase we already picked (same sentence, shifted by one word)
        if (repeatedPhrases.some(([pg]) => { const pw = pg.split(' '); return w.filter(x => pw.includes(x)).length >= 2; })) continue;
        repeatedPhrases.push([g, n]);
        if (repeatedPhrases.length >= 6) break;
    }
    const endsQ = bots.filter(m => /[?？]\s*["」”]?\s*$/.test(m.mes.trim())).length;
    return { count: bots.length, avg, min: Math.min(...lens), max: Math.max(...lens), repeatedOpeners, repeatedPhrases, endsQuestionPct: Math.round(endsQ / bots.length * 100), cliches: clicheCounts(bots.map(m => m.mes)) };
}

// --- AI reviews ---

const MODEL_HEURISTICS = [
    'Model-family heuristics (use as hints, judge from the actual card):',
    '- Claude: follows natural prose and clear sections well; heavy lists of "never/don\'t" make it cautious, stiff or oddly fixated on the forbidden thing; long OOC rule blocks reduce immersion; strong at subtext when given motivation and inner logic.',
    '- GPT: follows explicit rules literally but may still drift into purple prose, clichés, moralizing or summarizing endings and ending every reply with a question; benefits from concrete example dialogue and clear speech rules; long prohibition lists get partially ignored.',
    '- Gemini: very instruction-sensitive and verbose; prone to repeating phrases/structures, over-describing, echoing card/lorebook text verbatim, and ballooning length; large constant lorebooks and long first messages amplify this.',
].join('\n');

/**
 * v4.38.0: this check only answers "will GPT, Claude and Gemini follow this card". Canon, contradictions, fun and overlap
 * belong to 전체 검사. The overall number is the mean of the model scores, and a problem whose quote is not in the card goes.
 */
function modelFitResult(raw, cardText) {
    const pool = quoteKey(cardText);
    const model_fit = Object.keys(MODEL_FAMILIES).map(k => arr(raw?.model_fit).find(x => String(x?.model).toLowerCase().includes(k)))
        .filter(x => x && Number.isFinite(Number(x.score)) && x.score !== null && x.score !== '')
        .map(x => ({ ...x, score: Math.max(0, Math.min(100, Math.round(Number(x.score)))) }));
    if (!model_fit.length) throw new Error('AI가 모델별 점수를 하나도 안 줬어요. 다시 눌러 주세요');
    const issues = arr(raw.issues).filter(x => x && String(x.problem || '').trim())
        .filter(x => { const q = quoteKey(x.evidence); return !q || pool.includes(q); });
    return { ...raw, fun: undefined, model_fit, issues, overall: Math.round(model_fit.reduce((n, x) => n + x.score, 0) / model_fit.length) };
}

/** What the latest grading of this chat already reported, so 롤플 채팅 does not say it a second time. */
function gradedAlready(cd, chatId, cardHash) {
    const last = arr(cd?.history).find(h => h?.mode === 'chat' && chatId && h.chatId === chatId);
    if (!last || last.cardHash !== cardHash) return [];
    const r = last.result || {};
    return [...arr(r.criteria).filter(x => x.verdict === 'fail' || x.verdict === 'partial'), ...arr(r.other)].map(x => String(x.text || '').trim()).filter(Boolean).slice(0, 20);
}

async function runCardDoctor() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const s = getSettings();
    running = true;
    updateRunState();
    try {
        const stats = await withTimer('🧮 토큰 세는 중…', analyzeTokens(char));
        const lint = lintCard(stats, ctx().name1);
        renderDoctorLocal(stats, lint);
        const charData = await loadCharData(char);
        const loreList = stats.lore.filter(e => e.enabled).slice(0, 40)
            .map(e => `- ${e.constant ? '[constant]' : `[keys: ${e.keys.slice(0, 5).join(', ')}]`} ${e.name} (${e.tokens} tok): ${truncate(e.content.replace(/\s+/g, ' '), e.constant ? 600 : 220)}`).join('\n');
        const system = [
            'You are an expert prompt engineer for character roleplay bots (SillyTavern character cards and lorebooks).',
            'Diagnose ONE thing: how GPT, Claude and Gemini models will read and follow this card as written. Look for vague prohibitions, instructions a model can take two ways, rules it cannot follow, structure and formatting that hide what matters, long samples or greetings it will copy, wording that makes it repeat itself or turn stiff.',
            'Another check already covers whether the card is true to the original, contradictions and overlap between fields, fun devices and lorebook design. Do not report those.',
            MODEL_HEURISTICS,
            funGuard(charData),
            STOCK_RULE,
            'Do NOT flag the fun engines above as problems. Specific prohibitions that come with a replacement behavior, per-language speech mechanics, escalation tiers, running gags and directorial cues are strengths even if they cost tokens. Only flag token cost when the text is redundant, wiki-like trivia, or never affects a scene.',
            'Rewrite examples: turn vague prohibitions or flat lines into vivid, concrete, playable instructions. Never make a line blander or shorter at the cost of flavor.',
            pasteLangRule(charData),
            'Everything human-readable in natural Korean (quotes of the card stay exactly as written; rewrites and paste follow PASTE TEXT LANGUAGE). Short, concrete sentences.',
            NO_SHIP_RULE,
            'Limits: issues ≤ 12, rewrite_examples ≤ 4. JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            '{"summary": "<2-3 sentences>",',
            ' "model_fit": [{"model": "gpt"|"claude"|"gemini", "score": <0-100>, "good": "<what fits well>", "risk": "<problems this model will have>", "tip": "<one-line tip for this model>"}],',
            ` "issues": [{"severity": "high"|"medium"|"low", "models": ["gpt"|"claude"|"gemini" (the ones that will trip over it)], "category": "막연한 금지문|두 가지로 읽히는 지시|따를 수 없는 지시|구조·형식|그대로 베낄 글|반복·딱딱함|기타", "where": "<field name or lorebook entry>", "problem": "", "evidence": "<the card's own words, copied exactly>", "fix": "", "paste": "<바꿔 넣을 문장, 없으면 빈 문자열>", ${FUN_IMPACT_DOC}}],`,
            ' "rewrite_examples": [{"before": "", "after": "", "why": ""}]}',
        ].join('\n');
        const prompt = [
            `[Tokens] always sent ${stats.permanent} (card ${stats.cardPermanent} + constant lore ${stats.loreConstant}), first message ${stats.firstMes}, keyword lore ${stats.loreTriggeredCount} entries / ${stats.loreTriggeredTokens} tok, max context ${stats.maxContext || 'unknown'}`,
            `[Tokens per field]\n${stats.rows.map(r => `- ${r.label}: ${r.tokens}`).join('\n')}`,
            lint.length ? `[Problems found by the automatic lint]\n${lint.map(f => `- (${f.severity}) ${f.title}`).join('\n')}` : '',
            charData.authorNote ? `[Creator's note — intentional settings]\n${charData.authorNote}` : '',
            `[Full character card]\n${truncate(stats.rows.map(r => `### ${r.label}\n${r.text}`).join('\n\n'), 40000)}`,
            loreList ? `[Lorebook]\n${loreList}` : '[No lorebook]',
            'Now output the JSON diagnosis.',
        ].filter(Boolean).join('\n\n');
        const raw = await requestJsonComplete({ system: withCustom(system, 'doctor'), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '🩺 GPT·Claude·Gemini 적합도 진단 중…' });
        const result = modelFitResult(raw, [...stats.rows.map(r => r.text), ...stats.lore.map(e => `${e.name}\n${e.content}`)].join('\n'));
        const cd = await loadCharData(char);
        cd.doctor = { ...(cd.doctor || {}), card: { time: Date.now(), result, permanent: stats.permanent, rev: 2 } };
        await saveCharData(char, cd);
        if (!canShow(char, '모델별 적합도')) return;
        renderDoctorCard(cd.doctor.card);
        setStatus(`✅ 모델별 적합도 완료 — 평균 ${scoreText(result.overall)}`);
        toastr.success('모델별 적합도 완료');
        setMinimized(false);
        scrollPanelTo($id('doc_card'));
    } catch (e) {
        console.error(LOG, e);
        if (e.raw) { $id('doc_card').innerHTML = `<section class="bt-card bt-card-warn">${cardHead('Format error', '결과를 표로 만들지 못했어요', '한 번 더 눌러보세요.')}<pre class="bt-paste">${escapeHtml(e.raw)}</pre></section>`; setStatus('⚠️ 결과 형식이 깨져서 원문을 보여드려요'); }
        else { setStatus(`❌ 모델별 적합도 실패: ${e.message}`); btError(`모델별 적합도 실패: ${e.message}`); }
    } finally {
        running = false;
        updateRunState();
    }
}

async function runChatDoctor() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const st = chatStats();
    if (!st || st.count < 3) { toastr.warning('봇 답장이 3개 이상 있어야 해요. 테스트 탭에서 자동 테스트를 먼저 돌려보세요.'); return; }
    const s = getSettings();
    running = true;
    updateRunState();
    try {
        const stats = await analyzeTokens(char);
        const cdFun = await loadCharData(char);
        const chatNow = collectChatLog(Math.min(40, Math.max(10, Number(s.evalMessages) || 20)));
        const already = gradedAlready(cdFun, ctx().getCurrentChatId?.() ?? '', cardHashNow(char));
        const system = [
            'You are an expert reviewer of AI roleplay quality.',
            'Read the bot\'s replies in this roleplay chat and find what is disappointing from a roleplayer\'s point of view, and trace each problem back to the card/lorebook when possible.',
            'Look for PATTERNS over the whole log: forgetting character traits or what happened earlier, reactions this character would not have, voice slips (first person, address, register), ignoring lorebook info, purple prose/over-description, replies too long or too short, OOC tone, clichés, ending every reply with a question, summarizing/moralizing endings, stiffness caused by prohibitions.',
            'Another check covers how fun the scenes are (hooks, tension, scenes that go nowhere). Do not report those.',
            'Judge the character by [Reference material] and the creator\'s direction, not by your own memory of the work. The card is the likely cause of a problem, never the proof of canon.',
            already.length ? '[Already reported] lists what the grading of this chat found. Do not report the same thing again in other words; report what it missed.' : '',
            funGuard(cdFun),
            STOCK_RULE,
            pasteLangRule(cdFun),
            MODEL_HEURISTICS,
            'Everything in natural Korean (quotes stay in the chat\'s language).',
            NO_SHIP_RULE,
            CHAT_CONTEXT_RULE,
            'Limits: patterns ≤ 12, evidence ≤ 2 quotes each. JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            '{"overall": <0-100 roleplay quality>, "summary": "<2-3 sentences>", "strengths": ["..."],',
            ' "patterns": [{"severity": "high"|"medium"|"low", "name": "<short name of the problem>", "evidence": ["<quoted bot line>"], "cause": "<which part of the card/lorebook causes it (empty if unknown)>", "fix": "<고치는 방법>", "fix_where": "description|personality|scenario|first_mes|mes_example|system_prompt|post_history|char_note|lorebook (the part that causes it, not always description)", "fix_before": "<the ONE sentence of that part that causes it, copied word for word, or empty>", "paste": "<카드에 넣을 문장, 없으면 빈 문자열>"}]}',
        ].join('\n');
        const statLine = `${st.count} bot replies, average ${st.avg} chars (min ${st.min}, max ${st.max}), ${st.endsQuestionPct}% end with a question` +
            (arr(st.cliches).some(([, n]) => n >= 2) ? `\nStock AI phrases (replies that use them): ${st.cliches.filter(([, n]) => n >= 2).map(([g, n]) => `${g} ×${n}`).join(', ')}` : '');
        const prompt = [
            String(cdFun.refText || '').trim() ? `[Reference material]\n${gradingRef(cdFun, char.name, refLimit(), gradingFocus(cdFun, chatNow))}` : '',
            String(cdFun.authorNote || '').trim() ? `[Creator's note — intentional AU changes]\n${cdFun.authorNote}` : '',
            timePointBlock(cdFun),
            `[Automatic stats]\n${statLine}`,
            `[Character card]\n${truncate(stats.rows.map(r => `### ${r.label}\n${r.text}`).join('\n\n'), 40000)}`,
            chatOpeningBlock(Math.min(40, Math.max(10, Number(s.evalMessages) || 20))),
            `[Roleplay chat log]\n${chatNow}`,
            already.length ? `[Already reported]\n${already.map(x => `- ${x}`).join('\n')}` : '',
            'Now output the JSON review.',
        ].filter(Boolean).join('\n\n');
        const result = await requestJsonComplete({ system: withCustom(system, 'doctor'), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '💬 롤플 채팅 아쉬운 점 찾는 중…' });
        const cd = await loadCharData(char);
        cd.doctor = { ...(cd.doctor || {}), chat: { time: Date.now(), result: { ...result, fun: undefined }, stats: st, already: already.length } };
        await saveCharData(char, cd);
        if (!canShow(char, '채팅 진단')) return;
        renderDoctorChat(cd.doctor.chat);
        setStatus(`✅ 채팅 진단 완료 — 롤플 품질 ${scoreText(result.overall)}`);
        toastr.success('채팅 진단 완료');
        setMinimized(false);
        scrollPanelTo($id('doc_chat'));
    } catch (e) {
        console.error(LOG, e);
        if (e.raw) { $id('doc_chat').innerHTML = `<section class="bt-card bt-card-warn">${cardHead('Format error', '결과를 표로 만들지 못했어요', '한 번 더 눌러보세요.')}<pre class="bt-paste">${escapeHtml(e.raw)}</pre></section>`; setStatus('⚠️ 결과 형식이 깨져서 원문을 보여드려요'); }
        else { setStatus(`❌ 채팅 진단 실패: ${e.message}`); btError(`채팅 진단 실패: ${e.message}`); }
    } finally {
        running = false;
        updateRunState();
    }
}

// --- first message / alternate greetings (v4.8) ---

const GREET_ASPECTS = [
    ['scene', '장면', 'a concrete place, moment and situation {{user}} can step into'],
    ['relationship', '관계', 'who {{user}} is to the character and how close they are is clear'],
    ['pov', '시점', 'narration person and tense are consistent and match the card'],
    ['pace', '속도', 'length and speed fit an opening: not a long prologue that tells everything, not a bare one-liner'],
    ['hook', '훅', 'ends on something {{user}} can react to right away (a line, an action, a choice, a problem)'],
];
// v4.39.0: asked only when there is source material; without it the AI would judge canon from its own memory
const GREET_CANON = ['canon', '원작과 맞음', 'voice, forms of address, attitude and facts agree with [Reference material]'];
const GREET_RATE = { ok: 'pass', weak: 'partial', bad: 'fail' };

/** The card's greetings: first message, then alternate greetings (empty ones dropped, at most 8). */
function cardGreetings(char) {
    const first = String(char?.first_mes || char?.data?.first_mes || '');
    return [first, ...arr(char?.data?.alternate_greetings).map(String)].map((t, i) => ({ i, text: t })).filter(g => g.text.trim()).slice(0, 8);
}

/** A canon deduction needs the sentence of the source it goes against. Without a real one it is taken back, and so is a rewrite made only for it. */
function checkGreetCanon(rows, sourceText) {
    const pool = quoteKey(sourceText);
    return arr(rows).map(g => {
        const c = g.aspects?.canon;
        if (!c || (c.r !== 'weak' && c.r !== 'bad')) return g;
        const q = quoteKey(c.source);
        if (q.length >= 4 && pool.includes(q)) return g;
        const aspects = { ...g.aspects, canon: { r: 'na', note: '원작 자료에서 근거 문장을 찾지 못해 감점하지 않았어요.' } };
        const other = GREET_ASPECTS.some(([k]) => aspects[k]?.r === 'bad');
        return { ...g, aspects, ...(other ? {} : { paste: '', fix_note: '' }) };
    });
}

async function runGreetDoctor() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const greets = cardGreetings(char);
    if (!greets.length) { toastr.warning('카드에 첫 메시지가 없어요'); return; }
    const s = getSettings();
    running = true;
    updateRunState();
    try {
        const cd = await loadCharData(char);
        const ref = String(cd.refText || '').trim() ? gradingRef(cd, char.name, refLimit(), gradingFocus(cd, greets.map(g => g.text).join('\n'))) : '';
        const asked = ref ? [...GREET_ASPECTS, GREET_CANON] : GREET_ASPECTS;
        const system = [
            'You review the OPENING MESSAGES of a roleplay bot: the first message and its alternate greetings. The opening decides whether a user keeps playing.',
            `Rate every greeting on ${asked.length} aspects, each "ok" | "weak" | "bad" with one short Korean note:\n${asked.map(([k, , d]) => `- ${k}: ${d}`).join('\n')}`,
            'Quote nothing you did not read. Judge each greeting on its own; alternate greetings may start very different situations on purpose.',
            ref ? 'canon: for "weak" or "bad" also copy "quote" (the words of the greeting that are off) and "source" (the sentence of [Reference material] they go against), both word for word. A deduction without a real source sentence is thrown away. A new situation, a place the material does not mention, or a fact it says nothing about is not an error; what the creator changed on purpose is right.' : '',
            `For a greeting with any "bad" aspect${ref ? ' or a "weak" canon' : ''}, give "paste": the whole greeting rewritten so those aspects become "ok", keeping the creator's voice, length range, formatting and the character's speech; otherwise "paste" is "". "fix_note" = one Korean line: what to change.`,
            '"best" = idx of the greeting that starts play best, "best_why" = one Korean line.',
            caehGuide(cd),
            funGuard(cd),
            STOCK_RULE,
            pasteLangRule(cd),
            NO_SHIP_RULE,
            'Human-readable strings in natural Korean. JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            `{"summary": "<1-2 Korean sentences>", "best": 0, "best_why": "", "greetings": [{"idx": 0, "aspects": {${asked.map(([k]) => `"${k}": {"r": "ok"|"weak"|"bad", "note": ""${k === 'canon' ? ', "quote": "", "source": ""' : ''}}`).join(', ')}}, "strength": "<what works, short>", "fix_note": "", "paste": ""}]}`,
        ].filter(Boolean).join('\n');
        const card = [['Description', char.description], ['Personality', char.personality], ['Scenario', char.scenario]].filter(([, v]) => String(v || '').trim()).map(([k, v]) => `### ${k}\n${String(v).trim()}`).join('\n\n');
        const prompt = [
            ref ? `[Reference material]\n${ref}` : '',
            String(cd.authorNote || '').trim() ? `[Creator's note — intentional AU changes]\n${cd.authorNote}` : '',
            timePointBlock(cd),
            card ? `[Character card (context${ref ? ', not proof of canon' : ''})]\n${truncate(card, 20000)}` : '',
            ...greets.map(g => `[Greeting idx ${g.i}${g.i === 0 ? ' — first message' : ` — alternate greeting ${g.i}`}]\n${truncate(g.text, 20000)}`),
            'Now output the JSON.',
        ].filter(Boolean).join('\n\n');
        const result = await requestJson({ system: withCustom(system, 'doctor'), prompt, profileId: s.evalProfile, maxTokens: Math.max(4000, 1500 * greets.length), label: '🚪 첫 메시지 진단 중…', expect: ['greetings'] });
        const valid = new Set(greets.map(g => g.i));
        const rows = checkGreetCanon(arr(result?.greetings).filter(g => valid.has(Number(g?.idx))), `${cd.refText || ''}\n${ref}`);
        if (!rows.length) throw new Error('AI가 인사말을 하나도 평가하지 않았어요. 다시 눌러 주세요');
        const cd2 = await loadCharData(char);
        cd2.doctor = { ...(cd2.doctor || {}), greet: { time: Date.now(), canon: !!ref, hash: hashText(greets.map(g => g.text).join('\n---\n')), lens: Object.fromEntries(greets.map(g => [g.i, g.text.length])), result: { ...result, greetings: rows } } };
        await saveCharData(char, cd2);
        if (!canShow(char, '첫 메시지 진단')) return;
        renderGreetDoctor(cd2.doctor.greet);
        setStatus(`✅ 첫 메시지 진단 완료 — 인사말 ${rows.length}개`);
        toastr.success('첫 메시지 진단 완료');
        setMinimized(false);
        scrollPanelTo($id('doc_greet'));
    } catch (e) {
        console.error(LOG, e);
        if (e.raw) { $id('doc_greet').innerHTML = `<section class="bt-card bt-card-warn">${cardHead('Format error', '결과를 표로 만들지 못했어요', '한 번 더 눌러보세요.')}<pre class="bt-paste">${escapeHtml(e.raw)}</pre></section>`; setStatus('⚠️ 결과 형식이 깨져서 원문을 보여드려요'); }
        else { setStatus(`❌ 첫 메시지 진단 실패: ${e.message}`); btError(`첫 메시지 진단 실패: ${e.message}`); }
    } finally {
        running = false;
        updateRunState();
    }
}

function renderGreetDoctor(entry) {
    const el = $id('doc_greet');
    if (!el) return;
    if (!entry?.result) { el.innerHTML = ''; return; }
    const r = entry.result;
    const char = getCurrentCharacter();
    const changed = char && entry.hash !== hashText(cardGreetings(char).map(g => g.text).join('\n---\n'));
    const name = (i) => (Number(i) === 0 ? '첫 메시지' : `대체 인사말 ${Number(i)}`);
    const rows = arr(r.greetings);
    el.innerHTML = `
        <section class="bt-card">
            ${cardHead('Greetings', '첫 메시지 진단', escapeHtml(whenText(entry.time)))}
            ${changed ? `<div class="bt-callout bt-crit-stale">${ico('triangle-exclamation')}<div class="bt-prose"><p>진단한 뒤에 인사말이 바뀌었어요. 다시 진단하면 지금 인사말로 봐요.</p></div></div>` : ''}
            ${r.summary ? `<div class="bt-prose">${prose(String(r.summary))}</div>` : ''}
            ${Number.isInteger(Number(r.best)) && rows.some(g => Number(g.idx) === Number(r.best)) ? `<p class="bt-crit-cause"><span>추천</span>${escapeHtml(name(r.best))}${r.best_why ? ` · ${escapeHtml(String(r.best_why))}` : ''}</p>` : ''}
        </section>
        ${rows.map((g, n) => `
        <section class="bt-card">
            ${cardHead('', escapeHtml(name(g.idx)), entry.lens?.[g.idx] ? `${Number(entry.lens[g.idx]).toLocaleString()}자` : '')}
            <div class="bt-stack">${[...GREET_ASPECTS, ...(entry.canon ? [GREET_CANON] : [])].map(([k, label]) => {
                const a = g.aspects?.[k] || {};
                const v = GREET_RATE[a.r] || 'na';
                return `<div class="bt-greet-row">${verdictTag(v)}<b>${label}</b>${a.note ? `<span>${escapeHtml(String(a.note))}</span>` : ''}</div>`;
            }).join('')}</div>
            ${entry.canon && ['weak', 'bad'].includes(g.aspects?.canon?.r) ? `${g.aspects.canon.quote ? `<p class="bt-crit-cause"><span>인사말</span>${escapeHtml(String(g.aspects.canon.quote))}</p>` : ''}<p class="bt-crit-cause"><span>원작</span>${escapeHtml(String(g.aspects.canon.source))}</p>` : ''}
            ${g.strength ? `<p class="bt-crit-cause"><span>좋은 점</span>${escapeHtml(String(g.strength))}</p>` : ''}
            ${g.fix_note ? `<p class="bt-crit-cause"><span>고치기</span>${escapeHtml(String(g.fix_note))}</p>` : ''}
            ${g.paste ? `<details class="bt-fix-more"><summary>${ico('chevron-down')}<span>고친 인사말 보기</span></summary><div class="bt-paste-wrap"><pre class="bt-paste">${escapeHtml(String(g.paste))}</pre><span class="bt-paste-actions">${copyBtn('bt-greetcopy', n)}${Number(g.idx) === 0 ? applyBtn('bt-greetapply', n) : ''}</span></div>${Number(g.idx) === 0 ? '' : '<p class="bt-note">대체 인사말은 복사해서 SillyTavern 캐릭터 화면의 Alt. Greetings에 붙여 넣어 주세요.</p>'}</details>` : ''}
            <div class="bt-actions"><button type="button" class="bt-btn bt-greettest" data-idx="${Number(g.idx)}"${changed ? ' disabled title="인사말이 바뀌었어요. 다시 진단해 주세요"' : ''}>${ico('flask')}<span>이 인사말로 3턴 테스트</span></button></div>
        </section>`).join('')}
        ${entry.canon ? '' : '<p class="bt-note">원작과 맞는지는 보지 않은 결과예요. 원작 자료를 넣고 다시 진단하면 같이 봐요.</p>'}
        <p class="bt-note">테스트는 새 채팅을 열고 이 인사말로 시작해요. 기준 대본은 쓰지 않아요.</p>`;
    el.querySelectorAll('.bt-greetcopy').forEach(b => b.addEventListener('click', () => copyText(String(rows[Number(b.dataset.idx)]?.paste || ''))));
    el.querySelectorAll('.bt-greetapply').forEach(b => b.addEventListener('click', async () => {
        const g = rows[Number(b.dataset.idx)];
        const ok = g && await applyReplace({ kind: 'field', field: 'first_mes', label: '첫 메시지' }, userNameToMacro(String(g.paste), getCurrentCharacter()).text, { tag: '첫 메시지 진단', noun: '고친 첫 메시지', note: [String(g.fix_note || ''), changed ? '진단한 뒤에 인사말이 바뀌었어요. 그사이 고친 글이 빠질 수 있어요.' : ''].filter(Boolean).join(' ') });
        if (ok) loadCharData(getCurrentCharacter()).then(d => renderGreetDoctor(d.doctor?.greet));
    }));
    el.querySelectorAll('.bt-greettest').forEach(b => b.addEventListener('click', () => {
        if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
        const i = Number(b.dataset.idx);
        runTest(3, { forceNewChat: true, noBench: true, ...(i > 0 ? { greeting: i } : {}) });
    }));
}

// --- doctor UI ---

