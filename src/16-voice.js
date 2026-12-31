// ---------------------------------------------------------------------------
// Voice (말투) & personality (성격) verification
// ---------------------------------------------------------------------------

const VOICE_VERSIONS = {
    ja: { label: '일본어 원작', code: '일본어', lang: '日本語', desc: 'Japanese original (source text)' },
    zh: { label: '중국어 원작', code: '중국어', lang: '简体中文', desc: 'Chinese original (source text, Simplified Chinese)' },
    en_us: { label: '미국식 영어', code: '미국 영어', lang: 'American English', desc: 'American English (official English localization if it exists)' },
    en_gb: { label: '영국식 영어', code: '영국 영어', lang: 'British English', desc: 'British English (UK release if it differs; otherwise how the character would naturally sound in British English)' },
    ko_official: { label: '한국어 정발', code: '한국어', lang: '한국어', desc: 'Korean official licensed translation (정발본)' },
};

const FANON_LANGS = { ja: '일본 팬덤', zh: '중국 팬덤', en: '영어권 팬덤', ko: '한국 팬덤' };

const emptyNames = () => ({ ja: '', en: '', ko: '', zh: '', seriesJa: '', seriesEn: '', seriesKo: '', seriesZh: '' });

/** v4.35.0: a Chinese character gets the Chinese original in place of the Japanese one, so the job stays the same size. */
const isZhWork = (cd) => sourceOrigin(cd) === 'zh';
const voiceVersionsFor = (cd) => Object.keys(VOICE_VERSIONS).filter(v => v !== (isZhWork(cd) ? 'ja' : 'zh'));

// ---------- Web search (no links needed from the user) ----------

function decodeDdgHref(href) {
    try {
        const u = new URL(href, 'https://duckduckgo.com');
        const real = u.searchParams.get('uddg');
        return real ? decodeURIComponent(real) : u.href;
    } catch { return href; }
}

async function searchDuckDuckGo(query) {
    const html = await visit(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return [...doc.querySelectorAll('.result')].map(r => ({
        title: r.querySelector('.result__a')?.textContent?.trim() || '',
        url: decodeDdgHref(r.querySelector('.result__a')?.getAttribute('href') || ''),
        snippet: r.querySelector('.result__snippet')?.textContent?.trim() || '',
    })).filter(x => x.snippet);
}

async function searchBing(query) {
    const html = await visit(`https://www.bing.com/search?q=${encodeURIComponent(query)}&setlang=ko`);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return [...doc.querySelectorAll('li.b_algo')].map(r => ({
        title: r.querySelector('h2')?.textContent?.trim() || '',
        url: r.querySelector('h2 a')?.getAttribute('href') || '',
        snippet: (r.querySelector('.b_caption p, .b_lineclamp2, .b_lineclamp3, .b_lineclamp4')?.textContent || '').trim(),
    })).filter(x => x.snippet);
}

async function searchViaStApi(engine, query) {
    const res = await fetch(`/api/search/${engine}`, {
        method: 'POST',
        headers: ctx().getRequestHeaders(),
        body: JSON.stringify({ query }),
    });
    if (!res.ok) throw new Error(`${engine} 검색 실패 (HTTP ${res.status}) — API 키가 SillyTavern에 저장돼 있는지 확인해 주세요`);
    const data = await res.json();
    if (engine === 'tavily') return arr(data.results).map(r => ({ title: r.title, url: r.url, snippet: r.content }));
    return (data.organic || data.organic_results || []).map(r => ({ title: r.title, url: r.link, snippet: r.snippet }));
}

async function webSearch(query) {
    const engine = getSettings().searchEngine;
    if (engine && engine !== 'auto') return (await searchViaStApi(engine, query)).slice(0, 8);
    try {
        const r = await searchDuckDuckGo(query);
        if (r.length) return r.slice(0, 8);
    } catch (e) { console.warn(LOG, 'ddg failed', e); }
    try {
        return (await searchBing(query)).slice(0, 8);
    } catch (e) { console.warn(LOG, 'bing failed', e); return []; }
}

async function redditResearch(query) {
    const out = [];
    const json = JSON.parse(await visit(`https://www.reddit.com/search.json?q=${encodeURIComponent(query)}&limit=8&sort=relevance&t=all`, false));
    const posts = arr(json?.data?.children).map(c => c.data).filter(Boolean);
    for (const p of posts) {
        if (hasShip(`${p.title} ${p.selftext}`)) continue;
        out.push({
            title: `r/${p.subreddit}: ${p.title}`,
            url: `https://www.reddit.com${p.permalink}`,
            snippet: truncate(String(p.selftext || '').replace(/\s+/g, ' '), 500),
        });
    }
    // read top comments of the 2 most-commented threads
    const top = [...posts].sort((a, b) => (b.num_comments || 0) - (a.num_comments || 0)).slice(0, 2);
    await Promise.allSettled(top.map(async p => {
        const thread = JSON.parse(await visit(`https://www.reddit.com${p.permalink}.json?limit=15&sort=top`, false));
        const comments = arr(thread?.[1]?.data?.children)
            .map(c => c.data?.body).filter(b => b && !hasShip(b)).slice(0, 10)
            .map(b => '• ' + truncate(b.replace(/\s+/g, ' '), 350)).join('\n');
        if (comments) out.push({ title: `r/${p.subreddit} 댓글: ${p.title}`, url: `https://www.reddit.com${p.permalink}`, snippet: comments });
    }));
    return out;
}

function buildResearchQueries(n, zhWork = false) {
    const q = [];
    const add = (group, query) => { if (query.replace(/["\s]/g, '').length > 2) q.push({ group, query }); };
    const ja = n.ja || n.ko || n.en;
    const zh = n.zh || n.en || n.ko;
    const en = n.en || (zhWork ? n.zh : n.ja);
    const ko = n.ko || (zhWork ? n.zh : n.ja);
    // speech
    if (zhWork) {
        add('speech-zh', `${zh} ${n.seriesZh || ''} 台词 语录 口头禅`);
        add('speech-zh', `${zh} ${n.seriesZh || ''} 说话方式 自称 语气`);
    } else {
        add('speech-ja', `${ja} ${n.seriesJa} 口調 一人称 台詞`);
        add('speech-ja', `${ja} ${n.seriesJa} 方言 喋り方`);
    }
    add('speech-en', `${en} ${n.seriesEn} quotes`);
    add('speech-en', `${en} ${n.seriesEn} dub voice accent English`);
    add('speech-ko', `${ko} ${n.seriesKo} 말투 정발 대사`);
    // fanon
    if (zhWork) {
        add('fanon-zh', `${zh} ${n.seriesZh || ''} 性格 分析 解读 -CP -同人文`);
        add('fanon-zh', `${zh} 人物 性格 理解 -CP -攻受`);
    } else {
        add('fanon-ja', `${ja} 解釈 性格 site:x.com -カプ -CP -夢 -受け -攻め`);
        add('fanon-ja', `${ja} ${n.seriesJa} 性格 解釈 考察 -カプ -CP -夢`);
    }
    add('fanon-en', `${en} ${n.seriesEn} fanon characterization personality -ship -shipping -x`);
    add('fanon-en', `${en} personality site:x.com -ship -shipping`);
    add('fanon-ko', `${ko} 캐해 성격 site:x.com -커플링 -컾 -공수 -드림`);
    add('fanon-ko', `${ko} ${n.seriesKo} 캐해석 성격 -커플링 -컾 -공수`);
    return q;
}

async function runResearch(names, zhWork = false) {
    const queries = buildResearchQueries(names, zhWork);
    const jobs = queries.map(({ group, query }) => () => webSearch(query).then(r => ({ group, query, results: r })));
    if (names.en) {
        jobs.push(() => redditResearch(`${names.en} ${names.seriesEn}`.trim()).then(r => ({ group: 'fanon-reddit', query: 'reddit', results: r })));
    }
    // A burst of searches makes sites answer 429 and hang. Run 3 at a time, give each 20s,
    // skip a site after its first 429, and let the creator move on with what was found.
    rateLimitedHosts.clear();
    const settled = [];
    let next = 0; let done = 0; let skipped = false;
    let skipNow;
    const skipP = new Promise(r => { skipNow = r; });
    const me = { trigger: () => { skipped = true; skipNow(); } };
    addReroller(me, '자료 찾기 건너뛰기');
    const show = () => setStatus(`🌐 자료 찾는 중… ${done}/${jobs.length}${rateLimitedHosts.size ? ` · 429로 건너뛴 사이트 ${rateLimitedHosts.size}곳` : ''} · ‘자료 찾기 건너뛰기’를 누르면 모은 자료로 바로 넘어가요`);
    const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error('20초 안에 답이 없어서 건너뜀')), ms));
    const worker = async () => {
        while (!skipped && !stopRequested && next < jobs.length) {
            const job = jobs[next++];
            try {
                const v = await Promise.race([job(), timeout(20000), skipP.then(() => null)]);
                if (v) settled.push({ status: 'fulfilled', value: v });
            } catch (e) {
                settled.push({ status: 'rejected', reason: e });
            }
            done++;
            show();
        }
    };
    show();
    try {
        const stop = onStop();
        try { await Promise.race([Promise.all([worker(), worker(), worker()]), skipP, stop.promise]); } finally { stop.off(); }
        if (stopRequested) throw new Error('중단됨');
    } finally {
        dropReroller(me);
    }
    const tasks = jobs;
    const blocks = [];
    const sources = [];
    const seen = new Set();
    let ok = 0;
    for (const s of settled) {
        if (s.status !== 'fulfilled') { console.warn(LOG, 'research failed', s.reason); continue; }
        const { group, query, results } = s.value;
        if (!results.length) continue;
        ok++;
        const lines = [];
        for (const r of results) {
            if (!r.url || seen.has(r.url + group)) continue;
            if (hasShip(`${r.title} ${r.snippet}`)) continue; // no coupling talk
            seen.add(r.url + group);
            lines.push(`- ${r.title}\n  ${r.url}\n  ${r.snippet}`);
            if (!sources.includes(r.url)) sources.push(r.url);
        }
        if (lines.length) blocks.push(`### [${group}] ${query}\n${lines.join('\n')}`);
    }
    return { text: truncate(blocks.join('\n\n'), 16000), sources, okCount: ok, total: tasks.length };
}

// ---------- Names auto-fill ----------

async function autofillNames(char, charData) {
    const s = getSettings();
    const system = 'You identify fictional characters. Output ONE JSON object only.';
    const prompt = [
        `[Card name] ${char.name}`,
        charData.__member ? `[Target] This card plays several characters; identify only "${charData.__member}".` : '',
        `[Card description excerpt]\n${truncate(char.description || '', 1500)}`,
        charData.refText ? `[Reference excerpt]\n${gradingRef(charData, getCurrentCharacter()?.name, 4000)}` : '',
        'Identify the ORIGINAL character this fan-made bot is based on. Return:',
        '{"ja":"<Japanese name in original script, e.g. 白布賢二郎>","en":"<official English name>","ko":"<official Korean name>","zh":"<Simplified Chinese name>","origin":"<country the work comes from: ja | en | ko | zh | other>","seriesJa":"<series title in Japanese>","seriesEn":"<series title in English>","seriesKo":"<series title in Korean>","seriesZh":"<series title in Simplified Chinese>"}',
        'If the work is not Japanese, still fill each language with the official/common name. Use "" if unknown.',
    ].filter(Boolean).join('\n\n');
    const data = await requestJson({ system, prompt, profileId: s.evalProfile, maxTokens: 4000, label: '✨ 캐릭터 이름 확인 중…' });
    return Object.assign(emptyNames(), data);
}

// ---------- Profile builder ----------

const SPEECH_KEYS_DOC = `{
  "available": <true if this language version officially exists or is well documented>,
  "style_ko": "<2-4 easy Korean sentences on how they talk in this version, with example expressions and their meaning; extra detail for English versions>",
  "personality_ko": "<1-3 Korean sentences on how the personality comes across in this version>",
  "first_person": "<first-person pronoun (e.g. 俺 / I / 나)>",
  "second_person": "<how they address others / {{user}}, e.g. お前, 呼び捨て, you, 너>",
  "register": "<formality level (e.g. 반말 / 존댓말 / 敬語)>",
  "sentence_endings": "<typical endings or grammar habits>",
  "dialect": "<dialect/accent and how it is rendered in this version, or '없음'>",
  "verbal_tics": ["<habits, fillers, sounds>"],
  "catchphrases": ["<signature lines in this language>"],
  "sample_lines": ["<3-5 short representative lines in this language>"],
  "dont": ["<things this character would NOT say / common mistakes>"],
  "by_context": [{"listener": "<who {{char}} talks to: {{user}}, a senior, a rival, a stranger, family…>", "situation": "<calm|angry|flustered|serious|in public…>", "first_person": "", "address": "<how {{char}} calls that listener>", "endings": "<register and endings with that listener>", "example": "<one short line in this language>"}],
  "confidence": "high"|"medium"|"low"
}`;

async function buildVoiceProfile() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const s = getSettings();
    const charData = await loadVoiceData(char);
    readNamesFromUI(charData);

    if (running) return; // pressed twice while the lines above were waiting
    running = true;
    updateRunState();
    try {
        if (!charData.names.ja && !charData.names.en && !charData.names.ko && !charData.names.zh) {
            charData.names = await withTimer('✨ 캐릭터 이름 자동 확인 중…', autofillNames(char, charData));
            if (isOpenChar(char)) writeNamesToUI(charData.names);
        }

        let research = { text: '', sources: [], okCount: 0, total: 0 };
        if (s.fanonSearch) {
            research = await runResearch(charData.names, isZhWork(charData)); // shows its own progress and skip button
        }

        const versions = voiceVersionsFor(charData);
        const home = isZhWork(charData) ? 'zh' : 'ja';
        const locks = charData.voiceProfile?.locks || {};
        const system = [
            'You are a localization expert and fandom analyst for anime/manga/game characters.',
            'Build a reference sheet of HOW a character talks in each language version and WHAT their personality is, both canon and fanon (fan interpretation).',
            'Priority of evidence: (1) the provided reference material, (2) the provided web search snippets, (3) your own knowledge. Never invent official lines; if unsure, lower "confidence" and say so.',
            'Pay special attention to dialects (e.g. 関西弁, 博多弁, 東北弁; Chinese regional speech), classical or martial-arts-novel Chinese (在下, 本座), unusual first-person pronouns, keigo, verbal tics and catchphrases, and how translators rendered them (e.g. 関西弁 → 경상도/전라도 사투리 in Korean, Southern/regional accent in English).',
            'For en_gb: if there is no separate UK localization, say so in "dialect"/"register" and describe how the character should sound in natural British English (vocabulary, spelling), keeping the same personality.',
            'Fanon = how fans on X/Twitter, Reddit, pixiv etc. commonly interpret the character\'s PERSONALITY (popular headcanons about temperament, habits, attitude, memes, exaggerations). Separate it clearly from canon and list where fanon diverges from canon.',
            NO_SHIP_RULE + ' Ignore any search snippet about couplings. For canon relationships describe only the in-story bond (teammate, senior, rival, family), never romance between fans\' pairings.',
            'by_context: canon differences in how the character talks depending on WHO they talk to and the SITUATION (e.g. polite to seniors, rough with rivals, softer when flustered). 2-6 rows per version; listener "{{user}}" means the roleplay partner; empty list if the speech never changes.',
            'Write explanations in Korean; keep sample lines / catchphrases in their own language.',
            'Output ONE JSON object only (no markdown fences):',
            '{',
            `  "speech": { ${versions.map(v => `"${v}": <${VOICE_VERSIONS[v].desc}>`).join(', ')} },`,
            `  each speech entry has the shape: ${SPEECH_KEYS_DOC},`,
            '  "dialect_mapping": "<overview of how the original dialect and speech quirks were rendered in each version>",',
            '  "personality": {',
            '    "canon": {"core_traits": [], "values": "", "likes": [], "dislikes": [], "emotional_expression": "", "relationships": [{"name": "", "dynamic": ""}], "behaviors": [], "confidence": "high|medium|low"},',
            `    "fanon": {"${home}": {"popular_interpretations": [], "tags_memes": []}, "en": {"popular_interpretations": [], "tags_memes": []}, "ko": {"popular_interpretations": [], "tags_memes": []}, "divergence_from_canon": [], "confidence": "high|medium|low"}`,
            '  },',
            '  "notes": "<caveats, e.g. no separate UK localization / few search results>"',
            '}',
        ].join('\n');

        const n = charData.names;
        const prompt = [
            `[Character] ${voiceName(char, charData)} / 日: ${n.ja} / EN: ${n.en} / KO: ${n.ko}${n.zh ? ` / 中: ${n.zh}` : ''}`,
            charData.__member ? `[Note] This card plays several characters; profile only ${charData.__member}.` : '',
            `[Series] 日: ${n.seriesJa} / EN: ${n.seriesEn} / KO: ${n.seriesKo}${n.seriesZh ? ` / 中: ${n.seriesZh}` : ''}`,
            charData.refText ? `[Reference material (wiki)]\n${gradingRef(charData, getCurrentCharacter()?.name)}` : '[No reference material]',
            research.text ? `[Web search snippets (${isZhWork(charData) ? 'ZH' : 'JA'} / EN / KO)]\n${research.text}` : '[No web results — use your own knowledge and lower the confidence]',
            Object.keys(locks).length ? `[Creator-fixed fields — the creator set these by hand; keep these exact values and build the rest around them]\n${JSON.stringify(locks, null, 1)}` : '',
            'Now output the JSON reference sheet.',
        ].join('\n\n');

        let profile;
        try {
            profile = sanitizeProfile(await requestJsonComplete({ system: withCustom(system, 'voice'), prompt, profileId: s.evalProfile, maxTokens: Math.max(Number(s.profileMaxTokens) || 0, 16000), label: '🧠 말투·성격 프로필 정리 중…' }));
        } catch (e) {
            if (!e.raw) throw e;
            throw new Error('프로필 결과 형식이 깨졌어요. 평가용 연결을 더 큰 모델로 바꿔보세요.');
        }
        if (Object.keys(locks).length) profile = applyProfileLocks(profile, locks);
        charData.voiceProfile = {
            time: Date.now(),
            profile,
            ...(Object.keys(locks).length ? { locks } : {}),
            sources: research.sources.slice(0, 40),
            searchStat: research.total ? `${research.okCount}/${research.total}` : '검색 안 함',
        };
        const saved = await saveVoiceData(char, charData);
        if (isOpenChar(char)) renderVoiceProfile(charData.voiceProfile);
        if (saved === false) { setStatus('⚠️ 저장하지 못했어요'); return; }
        setStatus('✅ 말투·성격 프로필 완성');
        toastr.success('말투·성격 프로필을 만들었어요');
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 프로필 생성 실패: ${e.message}`);
        btError(`프로필 생성 실패: ${e.message}`);
        if (e.message !== '중단됨') offerRetry('프로필 다시 만들기', buildVoiceProfile);
    } finally {
        running = false;
        updateRunState();
    }
}

// ---------- Verification ----------

async function generateVoiceSamples(versions, nameOverride = '') {
    const { userName } = testerNames();
    const charName = nameOverride || testerNames().charName;
    const out = {};
    const restore = getSettings().testPromptVoice ? await applyTestPrompt() : async () => {};
    try {
    for (const v of versions) {
        if (stopRequested) break;
        const lang = VOICE_VERSIONS[v].lang;
        const quietPrompt = [
            `[OOC: Pause the roleplay. As ${charName}, write one line of dialogue (1-2 sentences) for each of the three situations below, ONLY in ${lang}.`,
            'Dialogue only — no narration, explanation, translation or brackets. Use exactly this format:',
            '1) ...\n2) ...\n3) ...',
            `Situation 1) ${userName} casually greets ${charName}.`,
            `Situation 2) ${userName} accidentally annoys ${charName}.`,
            `Situation 3) ${userName} sincerely praises ${charName}.]`,
        ].join('\n');
        try {
            await waitIdle();
            const text = await withTimer(`🗣 ${VOICE_VERSIONS[v].label} 샘플 대사 받는 중…`,
                rerollable(() => ctx().generateQuietPrompt({ quietPrompt, responseLength: 600 }), { onAbandon: async () => { clickStop(); await sleep(400); } }));
            out[v] = stripReasoning(String(text || '')).trim();
        } catch (e) {
            console.warn(LOG, 'sample failed', v, e);
            out[v] = `(생성 실패: ${e.message})`;
        }
    }
    } finally {
        await restore();
    }
    return out;
}

const VOICE_SETS = {
    ja_ko: {
        label: '일본어 · 한국어',
        short: '일 · 한',
        hint: '원작 말투가 정발에서도 살아 있는지',
        versions: ['ja', 'ko_official'],
        fanon: ['ja', 'ko'],
        focus: 'Compare the Japanese original and the Korean official translation (정발). Check how dialect, keigo/반말, first-person pronouns and nuance survive in Korean.',
    },
    zh_ko: {
        label: '중국어 · 한국어',
        short: '중 · 한',
        hint: '중국 원작 말투가 한국어에서도 살아 있는지',
        versions: ['zh', 'ko_official'],
        fanon: ['zh', 'ko'],
        focus: 'Compare the Chinese original and the Korean version (official translation if there is one). Check how self-reference (我, 本座, 在下, 老子), forms of address (师兄, 前辈, 公子, 阿-), classical or modern register and nuance survive in Korean 존댓말/반말 and 호칭.',
    },
    ko_en: {
        label: '한국어 · 영어',
        short: '한 · 영',
        hint: '존댓말·호칭이 영어에서 어떻게 옮겨지는지',
        versions: ['ko_official', 'en_us'],
        fanon: ['ko', 'en'],
        focus: 'Compare the Korean official translation and the official English localization. Check how 존댓말/반말, 호칭 and tone map to English (no honorifics), and whether personality reads the same.',
    },
    en_us_gb: {
        label: '미국식 · 영국식 영어',
        short: '미 · 영',
        hint: '두 영어의 말투·성격 느낌을 한국어로 설명',
        versions: ['en_us', 'en_gb'],
        fanon: ['en'],
        focus: 'Compare American English and British English renderings. Check vocabulary/slang (e.g. mom/mum, guy/bloke, awesome/brilliant), spelling (color/colour), politeness/understatement, sarcasm style and any accent/dialect equivalents. Explain everything clearly in Korean for a reader who does not know English nuances well.',
    },
};

// ---------- no-coupling filter ----------

/** Words that signal shipping / coupling talk (JP / KO / EN). Fanon must be about personality only. */
const SHIP_RE = new RegExp([
    'カップリング', 'カプ(?![セチリ])', '[一-龯ァ-ヶ]{1,6}(?:受け|攻め)(?=[がのはでも、。！!\\s#]|$)', '[左右]固定', '総受け', '受け攻め', '攻め受け', 'リバ(?!ース|ウ|ティ|プール)', '夢(?:小説|主|女子|絵|漫画)', '腐向け', '腐女子',
    '(?<![A-Za-z])(?:BL|GL|NL|CP)(?![A-Za-z])', '컾', '커플링', '커플', '攻受', '拉郎', '磕(?:到|了|cp)', '嗑(?:到|了|cp)', '同人女', '腐女', '공수\\s*(?:관계|구도|역전)', '총수', '드림(?:주|러|캐|물)',
    '\\bships?\\b', '\\bshipping\\b', '\\bshipped\\b', '\\bOTP\\b', '\\bpairings?\\b', 'x\\s*reader', '\\byaoi\\b', '\\byuri\\b', '\\bslash\\s*fic',
    '[A-Za-z가-힣ぁ-んァ-ヶ一-龯]{1,12}\\s*×\\s*[A-Za-z가-힣ぁ-んァ-ヶ一-龯]{1,12}',
    '[A-Za-z가-힣ぁ-んァ-ヶ一-龯]{2,12}\\s[xX]\\s[A-Za-z가-힣ぁ-んァ-ヶ一-龯]{2,12}',
].join('|'), 'i');

const hasShip = (t) => SHIP_RE.test(String(t || ''));

/** Drops sentences / lines that talk about couplings. */
function stripShipping(text) {
    const t = String(text ?? '');
    if (!hasShip(t)) return t;
    return t.replace(/([.!?。！？](?:["'”’」』)\]]*))\s+/g, '$1\u0001').split(/\u0001|\n/)
        .filter(x => !hasShip(x)).join(' ').replace(/\s{2,}/g, ' ').trim();
}

const noShipList = (arr) => Array.isArray(arr) ? arr.filter(x => !hasShip(typeof x === 'string' ? x : JSON.stringify(x))) : arr;

/** Removes coupling talk from a voice profile (in place) and returns it. */
function sanitizeProfile(p) {
    if (!p || typeof p !== 'object') return p;
    const f = p.personality?.fanon;
    if (f) {
        for (const k of ['ja', 'zh', 'en', 'ko']) {
            if (!f[k]) continue;
            f[k].popular_interpretations = noShipList(f[k].popular_interpretations);
            f[k].tags_memes = noShipList(f[k].tags_memes);
        }
        f.divergence_from_canon = noShipList(f.divergence_from_canon);
    }
    const c = p.personality?.canon;
    if (c) {
        // relationships stay (canon bonds like 선후배/라이벌) but romantic-shipping wording is removed
        c.relationships = arr(c.relationships).filter(r => r && typeof r === 'object' && !hasShip(`${r?.name} ${r?.dynamic}`));
        c.behaviors = noShipList(c.behaviors);
    }
    if (p.notes) p.notes = stripShipping(p.notes);
    for (const sp of Object.values(p.speech || {})) {
        if (sp && typeof sp === 'object') sp.by_context = arr(sp.by_context).filter(r => r && typeof r === 'object' && (r.listener || r.situation)).slice(0, 8);
    }
    return p;
}

// v4.11.0: fields the creator edits by hand; locked ones survive a rebuild
const VOICE_EDIT_FIELDS = {
    speech: [['first_person', '1인칭'], ['second_person', '호칭'], ['register', '격식'], ['sentence_endings', '어미·문법'], ['dialect', '사투리'], ['verbal_tics', '말버릇', 'list'], ['catchphrases', '명대사', 'list'], ['dont', '금지', 'list']],
    canon: [['core_traits', '핵심 성격', 'list'], ['emotional_expression', '감정 표현'], ['behaviors', '행동 패턴', 'list']],
};

function profileNode(profile, path, make = false) {
    if (!profile) return null;
    if (path === 'canon') {
        if (make) { profile.personality = profile.personality || {}; profile.personality.canon = profile.personality.canon || {}; }
        return profile.personality?.canon || null;
    }
    const v = String(path).replace(/^speech\./, '');
    if (make) { profile.speech = profile.speech || {}; profile.speech[v] = profile.speech[v] || {}; }
    return profile.speech?.[v] || null;
}

function applyProfileLocks(profile, locks) {
    for (const [path, fields] of Object.entries(locks || {})) {
        const node = profileNode(profile, path, true);
        for (const [f, val] of Object.entries(fields || {})) node[f] = structuredClone(val);
    }
    return profile;
}

/** Traits the per-trait verdict table judges: core traits first, then behaviours, up to 8. */
function traitList(prof) {
    const c = prof?.personality?.canon || {};
    const out = [];
    for (const t of [...arr(c.core_traits), ...arr(c.behaviors)]) {
        const x = String(t || '').trim();
        if (x && !out.includes(x)) out.push(x);
        if (out.length >= 8) break;
    }
    return out;
}

const TRAIT_VERDICT = {
    kept: { label: '지킴', pts: 1, cls: 'ok' },
    partial: { label: '부분', pts: 0.5, cls: 'warn' },
    broken: { label: '어김', pts: 0, cls: 'bad' },
    na: { label: '판단 못 함', pts: null, cls: 'na' },
};

/** The AI only gives verdicts; the score is computed here (kept 1, partial 0.5, broken 0, na left out). */
function scoreTraits(list, raw, sourceText) {
    raw = arr(raw);
    const byName = new Map(raw.map(t => [String(t?.trait || '').trim(), t]));
    const names = new Set(list);
    const src = quoteKey(sourceText);
    const rows = list.map((trait, i) => {
        const t = byName.get(trait) || (raw[i] && !names.has(String(raw[i].trait || '').trim()) ? raw[i] : {});
        const verdict = TRAIT_VERDICT[t.verdict] ? t.verdict : 'na';
        const evidence = verdict === 'na' ? '' : stripShipping(String(t.evidence || '')).trim();
        const k = quoteKey(evidence);
        return { trait, verdict, evidence, ...(evidence && k.length >= 4 && !src.includes(k) ? { unverified: true } : {}) };
    });
    const judged = rows.filter(r => TRAIT_VERDICT[r.verdict].pts !== null);
    const score = judged.length ? Math.round(judged.reduce((a, r) => a + TRAIT_VERDICT[r.verdict].pts, 0) / judged.length * 100) : null;
    return { rows, score };
}

// v4.11.0: count the profile's speech markers in the bot's real replies (no AI)
const OTHER_FIRST_PERSON = {
    ko: [['나', '내가', '난'], ['저', '제가', '전']],
    ja: [['俺', 'オレ'], ['僕', 'ボク'], ['私', 'わたし'], ['あたし'], ['わし'], ['自分'], ['うち'], ['おいら'], ['拙者']],
    en: [['I', 'me', 'my']],
    zh: [['我'], ['本座'], ['在下'], ['老子'], ['本王'], ['朕'], ['咱', '咱们'], ['俺'], ['人家']],
};

function chatLangOf(text) {
    const h = (text.match(/[가-힣]/g) || []).length;
    const k = (text.match(/[぀-ヿ]/g) || []).length;
    const l = (text.match(/[A-Za-z]/g) || []).length;
    if (h > 0 && h >= k && h * 3 >= l) return 'ko';
    if (k > 0 && k >= h) return 'ja';
    const han = (text.match(/[一-鿿]/g) || []).length;
    if (han > 0 && han * 3 >= l) return 'zh';
    return l > 0 ? 'en' : '';
}

/** Spoken lines only when the reply quotes them; otherwise the whole reply. */
function dialogueOf(mes) {
    const t = String(mes || '').replace(/<[^>]+>/g, ' ');
    const parts = [...t.matchAll(/“([^”]+)”|"([^"\n]+)"|「([^」]+)」|『([^』]+)』/g)].map(m => m[1] || m[2] || m[3] || m[4]);
    return parts.length ? parts.join('\n') : t;
}

function profileTokens(v, lang, maxLen = 12) {
    const out = [];
    for (const x of (Array.isArray(v) ? v : [v])) {
        // words in brackets are notes ("나 (반말)", "俺 (ore)"), and long phrases with spaces are descriptions
        for (let t of String(x || '').replace(/[(（[][^)）\]]*[)）\]]/g, ' ').split(/[\/,、，・;|“”"「」]+|\s+or\s+|\s+또는\s+/)) {
            t = t.trim().replace(/[.!?…~。！？]+$/, '');
            if (!t || t.length > maxLen || t.includes('{{') || (maxLen <= 12 && /\s/.test(t) && t.length > 5)) continue;
            if (lang !== 'en' && /^[\x00-\x7f]+$/.test(t)) continue;
            if (!out.includes(t)) out.push(t);
        }
    }
    return out;
}

function countToken(text, tok, loose = false) {
    const esc = escRe(tok);
    let re;
    if (/^[A-Za-z' ]+$/.test(tok)) re = new RegExp(`\\b${esc}\\b`, tok === 'I' ? 'g' : 'gi');
    else if (!loose && /^[가-힣 ]+$/.test(tok)) re = new RegExp(`(?<![가-힣])${esc}(?=$|[^가-힣]|(?:는|도|를|랑|만|한테|에게|의|가|이|은|야|아)(?![가-힣]))`, 'g');
    else re = new RegExp(esc, 'g');
    return (String(text).match(re) || []).length;
}

function countVoiceInChat(vp) {
    const bots = arr(ctx().chat).filter(m => m && !m.is_user && !m.is_system && typeof m.mes === 'string' && m.mes.trim());
    if (bots.length < 2) return { error: '봇 답이 2개 이상 있어야 셀 수 있어요.' };
    const texts = bots.map(m => dialogueOf(m.mes));
    const lang = chatLangOf(texts.join('\n'));
    const ver = { ko: 'ko_official', ja: 'ja', zh: 'zh', en: vp.profile?.speech?.en_us ? 'en_us' : 'en_gb' }[lang];
    const sp = vp.profile?.speech?.[ver];
    if (!sp) return { error: '채팅 언어에 맞는 언어판 말투가 프로필에 없어요.' };
    const half = Math.ceil(texts.length / 2);
    const early = texts.slice(0, half).join('\n');
    const late = texts.slice(half).join('\n');
    const rows = [];
    const add = (kind, tok, loose = false) => rows.push({ kind, tok, a: countToken(early, tok, loose), b: countToken(late, tok, loose) });
    const first = profileTokens(sp.first_person, lang);
    const groups = OTHER_FIRST_PERSON[lang] || [];
    const mine = new Set(first);
    for (const g of groups) if (g.some(t => mine.has(t))) g.forEach(t => mine.add(t));
    mine.forEach(t => add('first', t));
    for (const g of groups) for (const t of g) if (!mine.has(t)) add('other', t);
    profileTokens(sp.second_person, lang).forEach(t => add('second', t));
    const persona = personaNames().filter(x => x.length >= 2);
    if (persona.length) rows.push({ kind: 'second', tok: '{{user}} 이름', a: persona.reduce((n, x) => n + countToken(early, x, true), 0), b: persona.reduce((n, x) => n + countToken(late, x, true), 0) });
    profileTokens(sp.verbal_tics, lang, 20).forEach(t => add('tic', t, true));
    profileTokens(sp.catchphrases, lang, 30).forEach(t => add('catch', t, true));
    const shown = rows.filter(r => r.kind !== 'other' || r.a + r.b > 0);
    const n1 = half, n2 = texts.length - half;
    const sum = (k) => rows.filter(r => r.kind === k).reduce((n, r) => n + r.a + r.b, 0);
    const notes = [];
    const fp = sum('first'), op = sum('other');
    if (op >= 2 && op > fp) notes.push(`프로필 1인칭보다 다른 1인칭이 더 많이 나왔어요 (프로필 ${fp}번, 다른 것 ${op}번).`);
    else if (op >= 2) notes.push(`프로필과 다른 1인칭이 ${op}번 섞였어요.`);
    for (const r of rows) {
        if (r.kind === 'other' || !n2) continue;
        const ra = r.a / n1, rb = r.b / n2;
        if (r.a >= 2 && rb < ra * 0.5) notes.push(`‘${r.tok}’ 사용이 뒤쪽 답에서 줄었어요 (앞 ${r.a}번 → 뒤 ${r.b}번).`);
    }
    if (rows.some(r => r.kind === 'tic') && !sum('tic')) notes.push('프로필의 말버릇이 한 번도 안 나왔어요.');
    return { lang, ver, total: texts.length, n1, n2, rows: shown, notes };
}

function voiceCountHtml(c) {
    if (c.error) return `<p class="bt-note">${escapeHtml(c.error)}</p>`;
    const KL = { first: '1인칭', other: '다른 1인칭', second: '호칭', tic: '말버릇', catch: '명대사' };
    const body = c.rows.map(r => `<tr><td>${KL[r.kind]}</td><td>${escapeHtml(r.tok)}</td><td class="num">${r.a}</td><td class="num">${r.b}</td></tr>`).join('');
    return `<p class="bt-note">${versionTitle(c.ver)} 프로필 기준이에요. 봇 답 ${c.total}개를 앞 ${c.n1}개와 뒤 ${c.n2}개로 나눠서 셌어요. 따옴표 안 대사가 있으면 그 대사만 셌어요.</p>
        ${c.notes.length ? renderList(c.notes) : `<p class="bt-note">${ico('circle-check')} 프로필과 크게 어긋난 점이 없어요.</p>`}
        ${body ? `<div class="bt-stat-table-wrap"><table class="bt-stat-table bt-text-table"><thead><tr><th>항목</th><th>말</th><th class="num">앞</th><th class="num">뒤</th></tr></thead><tbody>${body}</tbody></table></div>` : ''}
        <p class="bt-note">대략 센 값이에요. 프로필 칸이 설명으로 적혀 있으면(예: 이름을 막 부름) 0번으로 나올 수 있어요.</p>`;
}

function contextTableHtml(rows) {
    rows = arr(rows);
    if (!rows.length) return '';
    return `<div class="bt-vctx"><span class="bt-explain-label">상대·상황별 말투</span><div class="bt-stat-table-wrap"><table class="bt-stat-table bt-text-table"><thead><tr><th>상대</th><th>상황</th><th>1인칭</th><th>호칭</th><th>어미·격식</th></tr></thead><tbody>${rows.map(r => `<tr><td>${escapeHtml(r.listener || '')}</td><td>${escapeHtml(r.situation || '')}</td><td>${escapeHtml(r.first_person || '')}</td><td>${escapeHtml(r.address || '')}</td><td>${escapeHtml(r.endings || '')}${r.example ? `<small>${escapeHtml(r.example)}</small>` : ''}</td></tr>`).join('')}</tbody></table></div></div>`;
}

function openProfileEditor(article, path, vp) {
    if (!article) return;
    const fields = VOICE_EDIT_FIELDS[path === 'canon' ? 'canon' : 'speech'];
    const node = profileNode(vp.profile, path) || {};
    const locks = vp.locks?.[path] || {};
    const title = path === 'canon' ? '원작 성격' : versionTitle(path.replace(/^speech\./, ''));
    const base = `bt_vedit_${path.replace(/\W/g, '_')}`;
    article.innerHTML = `
        <div class="bt-vcard-head"><h4>${title} 고치기</h4></div>
        <p class="bt-note">목록은 한 줄에 하나씩 적어요. 잠근 칸은 프로필을 다시 만들어도 그대로 남아요. 검증은 고친 값으로 해요.</p>
        <div class="bt-stack">${fields.map(([f, label, kind], i) => {
            const val = node[f];
            const text = kind === 'list' ? arr(val).join('\n') : String(val ?? '');
            const id = `${base}_${i}`;
            const control = kind === 'list'
                ? `<textarea id="${id}" class="bt-input" rows="3" data-f="${f}">${escapeHtml(text)}</textarea>`
                : `<input id="${id}" class="bt-input" type="text" data-f="${f}" value="${escapeHtml(text)}">`;
            return `<div class="bt-vedit-row"><label class="bt-field-label" for="${id}">${label}</label>${control}
                <label class="bt-fixcheck bt-vlock"><input type="checkbox" data-lock="${f}" ${locks[f] !== undefined ? 'checked' : ''}><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span><span>잠금</span></label></div>`;
        }).join('')}</div>
        <div class="bt-actions bt-actions-end"><button type="button" class="bt-btn bt-vedit-cancel"><span>취소</span></button><button type="button" class="bt-btn bt-btn-primary bt-vedit-save">${ico('floppy-disk')}<span>저장</span></button></div>`;
    article.querySelector('.bt-vedit-cancel').addEventListener('click', () => renderVoiceProfile(vp));
    article.querySelector('.bt-vedit-save').addEventListener('click', () => saveProfileEdit(article, path, fields).catch(e => btError(`저장 실패: ${e.message}`)));
}

async function saveProfileEdit(article, path, fields) {
    if (running) { toastr.warning('다른 작업이 끝난 뒤에 저장해 주세요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const cd = await loadVoiceData(char);
    const vp = cd.voiceProfile;
    if (!vp?.profile) { btError('프로필이 없어요. 먼저 만들어 주세요.'); return; }
    const node = profileNode(vp.profile, path, true);
    const locks = { ...(vp.locks?.[path] || {}) };
    const macro = (t) => userNameToMacro(t, char).text;
    for (const [f, , kind] of fields) {
        const raw = article.querySelector(`[data-f="${f}"]`)?.value ?? '';
        const val = kind === 'list' ? raw.split('\n').map(x => macro(x.trim())).filter(Boolean) : macro(raw.trim());
        node[f] = val;
        if (article.querySelector(`[data-lock="${f}"]`)?.checked) locks[f] = val; else delete locks[f];
    }
    vp.locks = { ...(vp.locks || {}), [path]: locks };
    if (!Object.keys(locks).length) delete vp.locks[path];
    vp.edited = Date.now();
    if (await saveVoiceData(char, cd) === false) return; // what was typed stays in the boxes
    renderVoiceProfile(vp);
    toastr.success('프로필을 고쳤어요. 다음 검증부터 고친 값으로 봐요.');
}

function sanitizeVoiceResult(r) {
    if (!r || typeof r !== 'object') return r;
    if (r.personality !== undefined && (typeof r.personality !== 'object' || Array.isArray(r.personality))) r.personality = typeof r.personality === 'string' ? { canon_comment: r.personality } : {};
    if (r.speech !== undefined && !Array.isArray(r.speech)) r.speech = [];
    const p = r.personality;
    if (p) {
        p.fanon_comment = stripShipping(p.fanon_comment);
        p.canon_comment = stripShipping(p.canon_comment);
        p.ooc_moments = arr(p.ooc_moments).filter(o => o && typeof o === 'object' && !hasShip(`${o.problem} ${o.fix}`));
    }
    r.summary = stripShipping(r.summary);
    r.compare_ko = stripShipping(r.compare_ko);
    r.card_suggestions = arr(r.card_suggestions).filter(sg => sg && typeof sg === 'object' && !hasShip(`${sg.text} ${sg.reason}`));
    // v4.9.2: text meant for the card never names the persona, also in results saved earlier
    const char = getCurrentCharacter();
    for (const sg of r.card_suggestions) if (typeof sg.text === 'string') sg.text = cardMacros(sg.text, char);
    for (const sp of arr(r.speech)) for (const f of arr(sp?.bot_fixes)) if (f && typeof f.paste === 'string') f.paste = cardMacros(f.paste, char);
    return r;
}

/**
 * The situation the chat itself set up (by {{user}}, the opening message or the scenario) is the
 * ground truth for grading. Without this rule, graders fail conditional criteria such as
 * "formal speech at first meeting" even after {{user}} wrote "we are already close friends".
 */
const MSG_NUMBER_RULE = 'Every chat message starts with its number, like [#12]. When you point to a message, use that number; never invent numbers that are not in the log.';

const CHAT_CONTEXT_RULE = [
    'CHAT SITUATION RULE (overrides criteria wording):',
    '- First read the whole chat and note the situation it established: relationship and closeness to {{user}}, how long they have known each other, time skips, place, AU premises, OOC notes or narration from {{user}} such as "we are already close", "(3 years later)", "we are dating", "this is not our first meeting". Things {{user}} states about the shared past are TRUE for this chat unless the creator\'s cautions forbid them.',
    '- Many criteria are conditional even when not worded that way (first meeting, strangers, seniors, when angry, in public). A criterion applies ONLY when its condition actually holds in this chat. If the chat set up a different situation (e.g. already close instead of a first meeting), the conditional rule does not apply: grade instead whether the bot adapted the way THIS character would in the established situation (e.g. how they canonically talk to close friends). If nothing in the chat lets you judge that, use "na".',
    '- A bot that follows the established situation is CORRECT, never a fail. Only fail when the bot breaks the character inside the situation that actually exists in the chat, or ignores/contradicts that situation.',
    '- Never fail a criterion only because the chat is a new chat file or because the card\'s first_mes describes a first meeting, when {{user}} has redefined the situation.',
].join('\n');

const NO_SHIP_RULE ='STRICT RULE: never mention couplings / ships / pairings (CP, カップリング, 受け・攻め, 夢, 커플링, 공수, "A x B", OTP, x Reader) or romantic fan pairings in any field. Fan interpretation (fanon) means personality, habits, attitude and memes about the character ONLY.';

// ---------- JSON with truncation retry ----------

/**
 * Like requestJson, but if the model stopped mid-JSON, asks again once with a bigger
 * budget and a "be concise" note, and keeps whichever answer is complete.
 */
async function requestJsonComplete(opts) {
    const first = await requestJson({ ...opts, quietTruncation: true });
    if (!first.__truncated) return first;
    console.warn(LOG, 'truncated JSON, retrying with bigger budget:', opts.label);
    try {
        const second = await requestJson({
            ...opts,
            quietTruncation: true,
            maxTokens: Math.round((opts.maxTokens || 8000) * 1.6),
            label: `${opts.label} (잘려서 다시 요청)`,
            system: `${opts.system}\n\nIMPORTANT: your previous answer was cut off. Be MUCH more concise this time: shorter sentences, fewer list items. Finish the JSON.`,
        });
        if (!second.__truncated) return second;
        toastr.warning('결과가 길어서 일부가 잘렸어요. 평가용 연결을 생각(Reasoning)을 줄인 모델로 바꾸면 전부 나와요.');
        return second;
    } catch (e) {
        if (stopRequested) throw e; // stopped by the creator: not a finished answer
        return first;
    }
}

async function runVoiceCheck(setKey = 'ja_ko') {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const set = VOICE_SETS[setKey];
    if (!set) return;
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const s = getSettings();
    let charData = await loadVoiceData(char);
    if (!charData.voiceProfile?.profile) {
        await buildVoiceProfile();
        charData = await loadVoiceData(char);
        if (!charData.voiceProfile?.profile) return;
    }
    const versions = set.versions;
    const none = versions.find(v => ['ja', 'zh'].includes(v) && !charData.voiceProfile.profile.speech?.[v]);
    if (none) {
        toastr.warning(none === 'zh'
            ? '이 프로필에는 중국어 원작 말투가 없어요. 캐릭터 언어를 중국으로 고르고 프로필을 다시 만들어 주세요.'
            : '이 프로필에는 일본어 원작 말투가 없어요. 일본 캐릭터면 캐릭터 언어를 일본으로 고르고 프로필을 다시 만들어 주세요.');
        return;
    }

    if (running) return; // pressed twice while the lines above were waiting
    running = true;
    stopRequested = false;
    updateRunState();
    try {
        const samples = s.voiceSamples ? await generateVoiceSamples(versions, charData.__member) : {};
        const chatLog = s.voiceUseChat ? collectChatLog(Number(s.evalMessages) || 20) : '';
        const chatOpening = chatLog.trim() ? chatOpeningBlock(Number(s.evalMessages) || 20) : '';
        const lines = Object.fromEntries(Object.entries(samples).filter(([, t]) => t && !t.startsWith('(생성 실패'))); // an error message is not something the bot said
        if (!chatLog.trim() && !Object.keys(lines).length) {
            throw new Error('검증할 대사가 없어요. “샘플 대사 생성”을 켜거나 채팅을 먼저 진행해 주세요.');
        }

        const prof = sanitizeProfile(structuredClone(charData.voiceProfile.profile || {}));
        const locks = charData.voiceProfile.locks || {};
        const traits = traitList(prof);
        const fanon = prof.personality?.fanon || {};
        const card = truncate(collectCard(char), 6000);
        const note = charData.authorNote ? `[Creator's note — intentional AU / setting changes (do not deduct)]\n${charData.authorNote}` : '';
        const sampleOf = (v) => lines[v] ? `[${v} sample lines (${VOICE_VERSIONS[v].lang}) — generated by the bot with its real settings]\n${lines[v]}` : '';
        const common = [
            'Every explanation must be in natural Korean that a Korean reader who is not fluent in the other language can understand. When you mention an English/Japanese word, add its Korean meaning in parentheses.',
            'Differences the creator marked as intentional (AU / 설정 변경) must not reduce scores.',
            NO_SHIP_RULE,
            chatLog.trim() ? CHAT_CONTEXT_RULE : '',
            memberFocusLine(charData),
            funGuard(charData),
            STOCK_RULE,
            pasteLangRule(charData),
            'JSON rules: straight double quotes, escape any " inside strings as \\", no trailing commas, no comments. Output ONE JSON object only, no markdown fences.',
        ].join('\n');

        // --- 1) one small call per language version (keeps each answer short → no truncation)
        const speechResults = [];
        const runOne = async (v) => {
            const system = [
                'You are a strict localization QA reviewer.',
                `Review ONLY the ${VOICE_VERSIONS[v].desc} version of the character's speech.`,
                set.focus,
                'Judge first-person pronoun, how they address others, register/politeness, sentence endings, dialect/accent, verbal tics and catchphrases. Dialect matters a lot: missing, wrong or over-exaggerated dialect is a major problem.',
                'LISTENER AND SITUATION: if the reference has "by_context", first work out who {{char}} is talking to and the situation of each line, then judge the line against the matching row (fall back to the default fields when no row matches). Speech that follows the matching row is correct, never a register or address error. checks.context = "ok" when lines follow the matching rows, "bad" when they use the wrong speech for that listener or situation, "n/a" when there is no by_context or no matching scene.',
                'CREATOR-FIXED FIELDS: values the creator set by hand are ground truth for this check.',
                'Quote the exact bot line for every problem and give a corrected rewrite IN THAT LANGUAGE.',
                `If there are no bot lines in ${VOICE_VERSIONS[v].lang} (neither chat nor sample), set status "no_sample" and score null, but still fill style_ko and personality_ko from the reference.`,
                'BOT FIXES: what the creator should change in the CURRENT bot (card, example dialogue, system prompt, lorebook) so these speech problems go away. Concrete and actionable, most important first. Empty list if fine.',
                'Limits: flagged ≤ 3, bot_fixes ≤ 4, each text field ≤ 3 sentences.',
                common,
                'Shape:',
                `{"version": "${v}", "status": "checked"|"no_sample", "score": <0-100 or null>,`,
                ' "style_ko": "<how the character originally talks in this version (example expressions + meaning)>",',
                ' "personality_ko": "<how the personality comes across in this version>",',
                ' "bot_style_ko": "<how the bot actually talked in this version; empty if no sample>",',
                ' "checks": {"first_person": "ok|bad|n/a", "address": "ok|bad|n/a", "register": "ok|bad|n/a", "dialect": "ok|bad|n/a", "tics": "ok|bad|n/a", "context": "ok|bad|n/a"},',
                ' "comment": "",',
                ' "flagged": [{"line": "", "problem": "", "rewrite": "", "rewrite_ko": "<Korean meaning of the rewrite; empty for the Korean version>"}],',
                ` "bot_fixes": [{"priority": "high"|"medium"|"low", "what": "", "where": "description|personality|mes_example|first_mes|system_prompt|post_history|lorebook|author_note", "how": "", "paste": "<ready-to-paste text (PASTE TEXT LANGUAGE rule) — sample lines and directorial cues rather than rule lists>", ${FUN_IMPACT_DOC}}]}`,
            ].join('\n');
            const prompt = [
                `[Reference — ${v} speech]\n${JSON.stringify(prof.speech?.[v] ?? {}, null, 1)}`,
                locks[`speech.${v}`] ? `[Creator-fixed fields for ${v} — ground truth]\n${JSON.stringify(locks[`speech.${v}`], null, 1)}` : '',
                prof.dialect_mapping ? `[Dialect / speech mapping]\n${prof.dialect_mapping}` : '',
                note,
                `[Character card]\n${card}`,
                chatOpening,
                chatLog ? `[Current chat log]\n${chatLog}` : '',
                sampleOf(v),
                'Now output the JSON.',
            ].filter(Boolean).join('\n\n');
            const res = await requestJsonComplete({ system: withCustom(system, 'voice'), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: `🔎 ${VOICE_VERSIONS[v].label} 말투 검증 중…`, expect: ['score', 'status', 'style_ko', 'checks', 'flagged'] });
            res.version = v;
            return res;
        };
        if (s.evalProfile) {
            // separate connection profile → requests can run side by side
            speechResults.push(...await Promise.all(versions.map(runOne)));
        } else {
            for (const v of versions) {
                if (stopRequested) throw new Error('중단됨');
                speechResults.push(await runOne(v));
            }
        }

        // --- 2) one call for personality, comparison and card suggestions
        const digest = speechResults.map(r => `${r.version}: ${r.score ?? 'no sample'}/100 — ${r.comment || ''}`).join('\n');
        const overviewSystem = [
            'You are a fandom expert reviewing a fan-made roleplay bot.',
            `Language pair: ${versions.map(v => VOICE_VERSIONS[v].desc).join(' / ')}. ${set.focus}`,
            'PERSONALITY: canon_score = faithful to the original; fanon_score = matches the fan interpretation of the given fandoms. Say which way the bot leans. OOC moments must quote the bot line.',
            'compare_ko: explain in Korean how speech and personality FEEL different between the two versions, with concrete words/expressions and their meaning.',
            traits.length ? 'TRAIT TABLE: for each trait in [Traits to judge], in the same order and with the same wording, give a verdict: "kept" (the bot clearly showed it), "partial" (shown weakly or mixed), "broken" (the bot acted against it), "na" (no scene gave a chance to show it). "evidence" = a short exact quote of the bot line that decides it (empty for "na"). Give verdicts only; do not compute a score.' : '',
            'Limits: ooc_moments ≤ 3, card_suggestions ≤ 4, summary 2-3 sentences, compare_ko 3-5 sentences.',
            common,
            'Shape:',
            '{"summary": "", "compare_ko": "",',
            ' "personality": {"canon_score": <0-100>, "fanon_score": <0-100>, "leaning": "canon"|"fanon"|"balanced"|"neither", "canon_comment": "", "fanon_comment": "", "ooc_moments": [{"line": "", "problem": "", "fix": ""}]},',
            ` "card_suggestions": [{"field": "description|personality|mes_example|first_mes|lorebook|system_prompt", "action": "add|edit|remove", "text": "", "reason": "", ${FUN_IMPACT_DOC}}]${traits.length ? ',\n "traits": [{"trait": "", "verdict": "kept"|"partial"|"broken"|"na", "evidence": ""}]' : ''}}`,
        ].filter(Boolean).join('\n');
        const overviewPrompt = [
            `[Canon personality]\n${JSON.stringify(prof.personality?.canon ?? {}, null, 1)}`,
            traits.length ? `[Traits to judge]\n${traits.map(t => `- ${t}`).join('\n')}` : '',
            `[Fanon — ${set.fanon.join(', ')} fandoms]\n${JSON.stringify({ ...Object.fromEntries(set.fanon.map(k => [k, fanon[k] ?? null])), divergence_from_canon: fanon.divergence_from_canon }, null, 1)}`,
            `[Speech summary per version]\n${versions.map(v => `${v}: ${prof.speech?.[v]?.style_ko || ''}`).join('\n')}`,
            `[Speech check summary]\n${digest}`,
            note,
            `[Character card]\n${card}`,
            chatOpening,
            chatLog ? `[Current chat log]\n${chatLog}` : '',
            ...versions.map(sampleOf),
            'Now output the JSON.',
        ].filter(Boolean).join('\n\n');
        const overview = await requestJsonComplete({ system: withCustom(overviewSystem, 'voice'), prompt: overviewPrompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: `🎭 ${set.label} 성격·비교 정리 중…`, expect: ['personality', 'summary', 'compare_ko'] });

        const result = sanitizeVoiceResult({
            summary: overview.summary,
            compare_ko: overview.compare_ko,
            speech: speechResults,
            personality: overview.personality || {},
            card_suggestions: overview.card_suggestions || [],
        });
        if (traits.length) {
            const ts = scoreTraits(traits, overview.traits, [chatLog, ...Object.values(lines)].join('\n'));
            result.traits = ts.rows;
            result.trait_score = ts.score;
        }

        const hasNum = (v) => scoreText(v) !== '—';
        if (!speechResults.some(r => hasNum(r.score)) && !hasNum(result.personality?.canon_score) && !hasNum(result.personality?.fanon_score)) {
            throw new Error('AI 답에 점수가 하나도 없어요. 다시 검증하거나, 설정(톱니 버튼)에서 평가용 연결을 다른 모델로 바꿔 주세요.');
        }
        const entry = { time: Date.now(), set: setKey, versions, samples, result };
        charData.voiceResults = charData.voiceResults || {};
        charData.voiceResults[setKey] = [entry, ...arr(charData.voiceResults[setKey])].slice(0, 10);
        await saveVoiceData(char, charData);
        if (!canShow(char, `${set.label} 검증`)) return;
        currentVoiceSet = setKey;
        renderVoiceResults(charData);
        const p = result.personality || {};
        setStatus(`✅ ${set.label} 검증 완료 — 원작 캐해 ${scoreText(p.canon_score)} / 2차 캐해 ${scoreText(p.fanon_score)}`);
        toastr.success(`${set.label} 검증 완료`);
        setMinimized(false);
        scrollPanelTo($id('voice_result'));
    } catch (e) {
        console.error(LOG, e);
        if (e.raw) {
            renderRawResult(e.raw, 'voice');
            setStatus('⚠️ 두 번 시도했지만 결과 형식이 깨져서 원문을 보여드려요');
        } else {
            setStatus(`❌ 검증 실패: ${e.message}`);
            btError(`검증 실패: ${e.message}`);
            if (e.message !== '중단됨') offerRetry('다시 검증', () => runVoiceCheck(setKey));
        }
    } finally {
        running = false;
        updateRunState();
    }
}

// ---------- Voice UI ----------

function readNamesFromUI(charData) {
    const g = (id) => ($id(id)?.value || '').trim();
    const names = {
        ja: g('n_ja'), en: g('n_en'), ko: g('n_ko'), zh: g('n_zh'),
        seriesJa: g('n_sja'), seriesEn: g('n_sen'), seriesKo: g('n_sko'), seriesZh: g('n_szh'),
    };
    // where the work comes from was told together with the names; without names it is asked again
    const origin = charData.names?.origin;
    charData.names = origin && Object.values(names).some(Boolean) ? { ...names, origin } : names;
}

function writeNamesToUI(n) {
    n = Object.assign(emptyNames(), n || {});
    const map = { n_ja: n.ja, n_en: n.en, n_ko: n.ko, n_zh: n.zh, n_szh: n.seriesZh, n_sja: n.seriesJa, n_sen: n.seriesEn, n_sko: n.seriesKo };
    for (const [id, v] of Object.entries(map)) if ($id(id)) $id(id).value = v || '';
    const sum = $id('names_summary');
    if (sum) sum.textContent = [n.ja || n.ko || n.en || n.zh, n.seriesKo || n.seriesJa || n.seriesEn || n.seriesZh].filter(Boolean).join(' · ') || '비어 있음';
}

async function saveNamesFromUI() {
    const char = getCurrentCharacter();
    if (!char) return;
    const data = await loadVoiceData(char);
    readNamesFromUI(data);
    await saveVoiceData(char, data);
    writeNamesToUI(data.names);
}

function bindVoicePage() {
    const s = getSettings();
    for (const [id, key] of [['fanonsearch', 'fanonSearch'], ['vsamples', 'voiceSamples'], ['vchat', 'voiceUseChat']]) {
        const el = $id(id);
        el.checked = !!s[key];
        el.addEventListener('change', () => { s[key] = el.checked; saveSettings(); });
    }
    ['n_ja', 'n_en', 'n_ko', 'n_sja', 'n_sen', 'n_sko', 'n_zh', 'n_szh'].forEach(id => $id(id).addEventListener('change', saveNamesFromUI));

    $id('autonames').addEventListener('click', async () => {
        if (running) return;
        const char = getCurrentCharacter();
        if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
        await saveSourceFromUI(false);
        const data = await loadVoiceData(char);
        running = true; updateRunState();
        try {
            data.names = await withTimer('✨ 이름 자동 확인 중…', autofillNames(char, data));
            await saveVoiceData(char, data);
            if (isOpenChar(char)) writeNamesToUI(data.names);
            $id('names_box').open = true;
            setStatus('✅ 이름을 채웠어요. 맞는지 확인해 주세요.');
        } catch (e) {
            setStatus(`❌ 이름 자동 채우기 실패: ${e.message}`);
        } finally {
            running = false; updateRunState();
        }
    });
    $id('buildprofile').addEventListener('click', async () => { await saveSourceFromUI(false); buildVoiceProfile(); });
    document.querySelectorAll('#bt_panel .bt-vset-btn[data-set]').forEach(btn => btn.addEventListener('click', async () => {
        if (running) return;
        await saveSourceFromUI(false);
        runVoiceCheck(btn.dataset.set);
    }));
}

function voicePageHtml() {
    const setButtons = Object.entries(VOICE_SETS).map(([k, v]) => `
        <button type="button" class="bt-vset-btn" data-set="${k}">
            <span class="bt-vset-text"><b>${v.label}</b><small>${v.hint}</small></span>
            ${ico('chevron-right')}
        </button>`).join('');
    return `
    <div class="bt-page" data-page="voice" style="display:none">
      <section class="bt-card">
        ${cardHead('Voice & Personality', '말투·성격 검증', '언어별 원작 말투와 성격(원작 캐해, 팬덤 2차 캐해)을 정리한 뒤, 봇이 그대로 말하고 행동하는지 언어 짝별로 검사해요.<br>링크는 따로 안 넣어도 돼요.')}
        <div id="bt_vmember_wrap" style="display:none">
          ${field('검증할 캐릭터', '<select id="bt_vmember" class="bt-input"></select>', '다인봇은 한 명씩')}
        </div>
        <details class="bt-disclosure" id="bt_names_box">
          <summary><span>캐릭터 이름 · 작품명</span><small id="bt_names_summary"></small>${ico('chevron-down')}</summary>
          <div class="bt-grid2">
            ${field('일본어 이름', '<input id="bt_n_ja" class="bt-input" placeholder="白布賢二郎">')}
            ${field('작품 (일)', '<input id="bt_n_sja" class="bt-input" placeholder="ハイキュー!!">')}
            ${field('영어 이름', '<input id="bt_n_en" class="bt-input" placeholder="Kenjiro Shirabu">')}
            ${field('작품 (영)', '<input id="bt_n_sen" class="bt-input" placeholder="Haikyu!!">')}
            ${field('한국어 이름', '<input id="bt_n_ko" class="bt-input" placeholder="시라부 켄지로">')}
            ${field('작품 (한)', '<input id="bt_n_sko" class="bt-input" placeholder="하이큐!!">')}
            ${field('중국어 이름', '<input id="bt_n_zh" class="bt-input" placeholder="李明">')}
            ${field('작품 (중)', '<input id="bt_n_szh" class="bt-input" placeholder="간체로 적어요">')}
          </div>
          <div class="bt-actions">
            <button type="button" id="bt_autonames" class="bt-btn">${ico('wand-magic-sparkles')}<span>자동 채우기</span></button>
            <p class="bt-note">비워두면 자동으로 채워요. 검색 정확도에 큰 영향을 줘요.</p>
          </div>
        </details>
        <div class="bt-switches">
          ${toggle('fanonsearch', '웹 검색으로 자료 보강')}
          ${toggle('vsamples', '언어별 샘플 대사 생성', '봇이 직접 답해요. 채팅에는 남지 않아요.')}
          ${toggle('vchat', '현재 채팅의 봇 대사도 검사')}
        </div>
      </section>

      <section class="bt-card">
        ${cardHead('Step 1', '말투·성격 프로필', '원작 자료와 검색 결과로 4개 언어판의 말투와 성격을 정리해요.')}
        <div class="bt-actions">
          <button type="button" id="bt_buildprofile" class="bt-btn">${ico('book-open')}<span>프로필 만들기</span></button>
          <span class="bt-note" id="bt_profile_meta">아직 없어요</span>
        </div>
        <details class="bt-disclosure" id="bt_profile_box">
          <summary><span>프로필 보기</span>${ico('chevron-down')}</summary>
          <div id="bt_profile_view"></div>
        </details>
      </section>

      <section class="bt-card">
        ${cardHead('Step 2', '언어 짝별 검증', '프로필이 없으면 자동으로 먼저 만들어요.')}
        <div class="bt-vset-btns">${setButtons}</div>
      </section>

${nsfwCardHtml()}
      <div id="bt_voice_tabs" class="bt-seg"></div>
      <div id="bt_voice_result"></div>
    </div>`;
}

function chips(items, cls = '') {
    if (!Array.isArray(items) || !items.length) return '';
    return `<div class="bt-chips ${cls}">${items.map(x => `<span class="bt-chip">${escapeHtml(typeof x === 'string' ? x : JSON.stringify(x))}</span>`).join('')}</div>`;
}

const CONF_LABEL = { high: '신뢰도 높음', medium: '신뢰도 보통', low: '신뢰도 낮음' };
const confTag = (c) => c ? `<span class="bt-tag bt-conf-${escapeHtml(c)}">${escapeHtml(CONF_LABEL[c] || c)}</span>` : '';

function kvRows(rows) {
    const body = rows.filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== 'n/a' && !(Array.isArray(v) && !v.length))
        .map(([k, v, kind]) => {
            let val;
            if (kind === 'chips') val = chips(v);
            else if (kind === 'list') val = renderList(v);
            else if (kind === 'dont') val = renderList(v, 'bt-list-dont');
            else val = escapeHtml(v);
            return `<dt>${k}</dt><dd>${val}</dd>`;
        }).join('');
    return body ? `<dl class="bt-dl bt-dl-wide">${body}</dl>` : '';
}

function renderVoiceProfile(vp) {
    const pb = $id('buildprofile')?.querySelector('span');
    if (pb) pb.textContent = vp?.profile ? '프로필 다시 만들기' : '프로필 만들기';
    const view = $id('profile_view');
    const meta = $id('profile_meta');
    if (!view) return;
    if (!vp?.profile) {
        view.innerHTML = `<p class="bt-note">프로필을 만들면 여기에 정리돼요.</p>`;
        if (meta) meta.textContent = '아직 없어요';
        return;
    }
    const p = sanitizeProfile(structuredClone(vp.profile));
    if (meta) meta.textContent = `${whenText(vp.time)}${vp.edited ? ' · 직접 고침' : ''}`;
    const lk = (path, f, label) => vp.locks?.[path]?.[f] !== undefined ? `${label} ${ico('lock')}` : label;
    const editBtn = (path) => `<button type="button" class="bt-linkbtn bt-vedit" data-path="${path}">${ico('pen-to-square')} 고치기</button>`;

    const speech = Object.entries(p.speech || {}).filter(([, sp]) => sp && typeof sp === 'object').map(([k, sp]) => `
        <article class="bt-vcard">
            <div class="bt-vcard-head"><h4>${versionTitle(k)}</h4>${confTag(sp.confidence)}${sp.available === false ? '<span class="bt-tag bt-tag-ghost">공식판 없음</span>' : ''}${editBtn(`speech.${k}`)}</div>
            ${sp.style_ko ? `<div class="bt-explain"><span class="bt-explain-label">말투</span><div class="bt-prose">${prose(sp.style_ko)}</div></div>` : ''}
            ${sp.personality_ko ? `<div class="bt-explain"><span class="bt-explain-label">성격</span><div class="bt-prose">${prose(sp.personality_ko)}</div></div>` : ''}
            ${kvRows([
                [lk(`speech.${k}`, 'first_person', '1인칭'), sp.first_person], [lk(`speech.${k}`, 'second_person', '호칭'), sp.second_person], [lk(`speech.${k}`, 'register', '격식'), sp.register],
                [lk(`speech.${k}`, 'sentence_endings', '어미·문법'), sp.sentence_endings], [lk(`speech.${k}`, 'dialect', '사투리'), sp.dialect],
                [lk(`speech.${k}`, 'verbal_tics', '말버릇'), sp.verbal_tics, 'chips'], [lk(`speech.${k}`, 'catchphrases', '명대사'), sp.catchphrases, 'chips'],
                ['예시', sp.sample_lines, 'list'], [lk(`speech.${k}`, 'dont', '금지'), sp.dont, 'dont'],
            ])}
            ${contextTableHtml(sp.by_context)}
        </article>`).join('');

    const c = p.personality?.canon || {};
    const f = p.personality?.fanon || {};
    const fanonRows = Object.entries(FANON_LANGS).filter(([k]) => f[k]).map(([k, label]) =>
        `<dt>${label}</dt><dd>${renderList(f[k].popular_interpretations)}${chips(f[k].tags_memes, 'bt-chips-sm')}</dd>`).join('');

    view.innerHTML = `
        <div class="bt-actions"><button type="button" id="bt_vcount" class="bt-btn bt-btn-sm">${ico('calculator')}<span>채팅 말투 세기</span></button><span class="bt-note">AI를 쓰지 않아요. 지금 채팅의 봇 대사에서 1인칭·호칭·말버릇을 세요.</span></div>
        <div id="bt_vcount_view"></div>
        <div class="bt-stack">${speech}</div>
        ${p.dialect_mapping ? `<div class="bt-callout">${ico('language')}<div class="bt-prose">${prose(p.dialect_mapping)}</div></div>` : ''}
        <article class="bt-vcard">
            <div class="bt-vcard-head"><h4>원작 성격</h4>${confTag(c.confidence)}${editBtn('canon')}</div>
            ${vp.locks?.canon?.core_traits !== undefined ? `<p class="bt-note">${ico('lock')} 핵심 성격은 잠겨 있어요.</p>` : ''}
            ${chips(c.core_traits)}
            ${kvRows([
                ['가치관', c.values], [lk('canon', 'emotional_expression', '감정 표현'), c.emotional_expression],
                ['좋아함', c.likes, 'chips'], ['싫어함', c.dislikes, 'chips'],
                ['관계', arr(c.relationships).map(r => `${r.name} — ${r.dynamic}`), 'list'],
                [lk('canon', 'behaviors', '행동 패턴'), c.behaviors, 'list'],
            ])}
        </article>
        <article class="bt-vcard">
            <div class="bt-vcard-head"><h4>2차 캐해 · 팬덤</h4>${confTag(f.confidence)}</div>
            ${fanonRows ? `<dl class="bt-dl bt-dl-wide">${fanonRows}</dl>` : ''}
            ${f.divergence_from_canon?.length ? `<dl class="bt-dl bt-dl-wide"><dt>원작과 차이</dt><dd>${renderList(f.divergence_from_canon)}</dd></dl>` : ''}
        </article>
        ${p.notes ? `<p class="bt-note">${ico('circle-info')} ${escapeHtml(p.notes)}</p>` : ''}
`;
    view.querySelectorAll('.bt-vedit').forEach(b => b.addEventListener('click', () => openProfileEditor(b.closest('.bt-vcard'), b.dataset.path, vp)));
    $id('vcount')?.addEventListener('click', () => { const out = $id('vcount_view'); if (out) out.innerHTML = voiceCountHtml(countVoiceInChat(vp)); });
}

let currentVoiceSet = 'ja_ko';

function renderVoiceResults(data) {
    const tabs = $id('voice_tabs');
    const el = $id('voice_result');
    if (!tabs || !el) return;
    const results = data?.voiceResults || {};
    const done = Object.keys(VOICE_SETS).filter(k => results[k]?.length);
    if (!done.length) {
        tabs.innerHTML = '';
        el.innerHTML = emptyState('comment-dots', '아직 검증 결과가 없어요.<br>위에서 언어 짝을 골라 검증해 보세요.');
        return;
    }
    if (!results[currentVoiceSet]?.length) currentVoiceSet = done[0];
    tabs.innerHTML = Object.entries(VOICE_SETS).map(([k, v]) => {
        const last = results[k]?.[0]?.result?.personality;
        return `<button type="button" class="bt-seg-item ${k === currentVoiceSet ? 'active' : ''} ${results[k]?.length ? '' : 'empty'}" data-set="${k}">
            <span>${v.short}</span>${last ? `<small>${Number.isFinite(Number(last.canon_score)) && last.canon_score !== null && last.canon_score !== '' ? scoreText(last.canon_score) : '—'}</small>` : ''}</button>`;
    }).join('');
    tabs.querySelectorAll('.bt-seg-item').forEach(t => t.addEventListener('click', () => {
        if (!results[t.dataset.set]?.length) { toastr.info('이 언어 짝은 아직 검증하지 않았어요'); return; }
        currentVoiceSet = t.dataset.set;
        renderVoiceResults(data);
    }));
    const list = results[currentVoiceSet];
    renderVoiceResult(list[0], list[1]);
}

const WHERE_LABEL = FIELD_LABEL;
const PRIO_LABEL = { high: '급함', medium: '보통', low: '여유' };
const PRIO_ORDER = { high: 0, medium: 1, low: 2 };

function renderVoiceResult(entry, prev) {
    const el = $id('voice_result');
    if (!el) return;
    if (!entry?.result) { el.innerHTML = ''; return; }
    const r = sanitizeVoiceResult(structuredClone(entry.result));
    const set = VOICE_SETS[entry.set] || {};
    const p = r.personality || {};
    const scoreOrNull = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.min(100, Number(v))));
    const pc = scoreOrNull(p.canon_score);
    const pf = scoreOrNull(p.fanon_score);
    // results saved before v4.1.1 could be completely empty (an empty AI answer was stored as {})
    const hollow = pc === null && pf === null && !r.summary && !arr(r.speech).some(sp => sp && (sp.score != null || sp.style_ko || sp.comment || arr(sp.flagged).length));
    const pp = prev?.result?.personality;
    const checkLabel = { first_person: '1인칭', address: '호칭', register: '격식', dialect: '사투리', tics: '말버릇', context: '상대별' };
    const leanLabel = { canon: '원작 캐해에 가까워요', fanon: '2차 캐해에 가까워요', balanced: '원작과 2차 캐해 사이 균형', neither: '둘 다와 거리가 있어요' };
    const leanPos = { canon: 12, balanced: 50, fanon: 88, neither: 50 }[p.leaning] ?? 50;

    // --- fixes checklist
    const allFixes = arr(r.speech).flatMap(sp => arr(sp.bot_fixes).map(f => ({ ...f, version: sp.version })))
        .sort((a, b) => (PRIO_ORDER[a.priority] ?? 3) - (PRIO_ORDER[b.priority] ?? 3));
    const fixesHtml = allFixes.map((f, i) => {
        const pr = PRIO_ORDER[f.priority] !== undefined ? f.priority : 'low';
        return `<article class="bt-fixitem bt-sev-line-${pr}">
            <label class="bt-fixcheck">
                <input type="checkbox"><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span>
                <span class="bt-fixwhat">${escapeHtml(f.what || '')}</span>
            </label>
            <div class="bt-fixmeta">
                <span class="bt-tag bt-prio-${pr}">${PRIO_LABEL[pr]}</span>
                ${codeTag(f.version)}
                <span class="bt-tag bt-tag-ghost">${escapeHtml(WHERE_LABEL[f.where] || f.where || '')}</span>
                ${funBadge(f.fun_impact, f.fun_note)}${contBadge(f.continuity)}
            </div>
            ${f.fun_note && String(f.fun_impact).trim() === '-' ? `<div class="bt-fun-note down">${ico('masks-theater')}<span>${escapeHtml(f.fun_note)}</span></div>` : ''}
            ${f.how ? `<div class="bt-prose bt-fixhow">${prose(f.how)}</div>` : ''}
            ${f.paste ? `<div class="bt-paste-wrap"><pre class="bt-paste">${escapeHtml(f.paste)}</pre><span class="bt-paste-actions">${copyBtn('bt-fixcopy', i)}${applyBtn('bt-fixapply', i)}</span></div>` : ''}
        </article>`;
    }).join('');
    const fixesMd = allFixes.map(f => `- [ ] (${PRIO_LABEL[f.priority] || f.priority}) [${VOICE_VERSIONS[f.version]?.label || f.version} / ${WHERE_LABEL[f.where] || f.where}] ${f.what}${f.how ? `\n  - 방법: ${f.how}` : ''}${f.paste ? `\n  - 붙여넣기: ${f.paste}` : ''}`).join('\n');

    // --- per-version speech cards
    const speech = arr(r.speech).map(sp => {
        const sc = sp.score === null || sp.score === undefined ? null : Math.max(0, Math.min(100, Number(sp.score) || 0));
        const checks = Object.entries(sp.checks || {}).map(([k, v]) =>
            `<span class="bt-check bt-check-${v === 'ok' ? 'ok' : v === 'bad' ? 'bad' : 'na'}">${ico(v === 'ok' ? 'check' : v === 'bad' ? 'xmark' : 'minus')}${escapeHtml(checkLabel[k] || k)}</span>`).join('');
        const flags = arr(sp.flagged).map(f => `
            <div class="bt-flag">
                <blockquote class="bt-quote">${escapeHtml(f.line)}</blockquote>
                <dl class="bt-dl">
                    <dt>문제</dt><dd>${escapeHtml(f.problem)}</dd>
                    ${f.rewrite ? `<dt>수정</dt><dd class="bt-accent-text">${escapeHtml(f.rewrite)}</dd>` : ''}
                    ${f.rewrite_ko ? `<dt>뜻</dt><dd class="bt-muted">${escapeHtml(f.rewrite_ko)}</dd>` : ''}
                </dl>
            </div>`).join('');
        return `<article class="bt-vcard">
            <div class="bt-vcard-head"><h4>${versionTitle(sp.version)}</h4>
                ${sc === null ? `<span class="bt-tag bt-tag-ghost">${sp.status === 'no_sample' ? '샘플 없음' : '결과 없음'}</span>` : `<span class="bt-vcard-score" style="color:${scoreColor(sc)}">${sc}<small>점</small></span>`}</div>
            ${sc === null ? '' : `<div class="bt-bar"><i style="width:${sc}%;background:${scoreColor(sc)}"></i></div>`}
            ${checks ? `<div class="bt-checks">${checks}</div>` : ''}
            ${sp.style_ko ? `<div class="bt-explain"><span class="bt-explain-label">원래 말투</span><div class="bt-prose">${prose(sp.style_ko)}</div></div>` : ''}
            ${sp.personality_ko ? `<div class="bt-explain"><span class="bt-explain-label">성격 느낌</span><div class="bt-prose">${prose(sp.personality_ko)}</div></div>` : ''}
            ${sp.bot_style_ko ? `<div class="bt-explain bt-explain-bot"><span class="bt-explain-label">봇의 말투</span><div class="bt-prose">${prose(sp.bot_style_ko)}</div></div>` : ''}
            ${sp.comment ? `<div class="bt-prose bt-muted">${prose(sp.comment)}</div>` : ''}
            ${flags ? `<div class="bt-stack">${flags}</div>` : ''}
        </article>`;
    }).join('');

    const ooc = arr(p.ooc_moments).map(o => `
        <div class="bt-flag">
            <blockquote class="bt-quote">${escapeHtml(o.line)}</blockquote>
            <dl class="bt-dl">
                <dt>문제</dt><dd>${escapeHtml(o.problem)}</dd>
                ${o.fix ? `<dt>수정</dt><dd class="bt-accent-text">${escapeHtml(o.fix)}</dd>` : ''}
            </dl>
        </div>`).join('');

    const traitRows = arr(r.traits);
    const traitsHtml = traitRows.length ? `<h4 class="bt-subhead">특성별 판정</h4>
        <div class="bt-stat-table-wrap"><table class="bt-stat-table bt-text-table"><thead><tr><th>특성</th><th>판정</th><th>근거 대사</th></tr></thead><tbody>${traitRows.map(t => `<tr><td>${escapeHtml(t.trait)}</td><td><span class="bt-check bt-check-${TRAIT_VERDICT[t.verdict]?.cls || 'na'}">${escapeHtml(TRAIT_VERDICT[t.verdict]?.label || '')}</span></td><td>${t.evidence ? escapeHtml(t.evidence) : '<span class="bt-muted">—</span>'}${t.unverified ? '<small>대사에서 그대로 찾지 못한 인용이에요</small>' : ''}</td></tr>`).join('')}</tbody></table></div>
        <p class="bt-note">점수는 판정으로 계산했어요: 지킴 1, 부분 0.5, 어김 0, 판단 못 함은 빼고 평균.</p>` : '';
    const sugg = arr(r.card_suggestions).map((sg, i) => suggestionHtml(sg, i, 'bt-vcopy', 'bt-vapply')).join('');
    const samples = Object.entries(entry.samples || {}).map(([v, t]) =>
        `<dt>${codeTag(v)}</dt><dd><pre class="bt-paste">${escapeHtml(t)}</pre></dd>`).join('');

    el.innerHTML = `
        ${hollow ? `<section class="bt-card bt-card-warn"><div class="bt-prose"><p><b>${ico('triangle-exclamation')} 이 결과는 비어 있어요.</b> AI가 빈 답을 보냈는데 예전 버전이 그걸 0점 결과로 저장한 거예요. 실제 점수가 아니니 위 버튼으로 <b>다시 검증</b>해 주세요. 또 비어 있으면 설정(톱니 버튼)에서 평가용 연결을 다른 모델로 바꿔 보세요.</p></div></section>` : ''}
        <section class="bt-card bt-hero bt-hero-dual">
            <div class="bt-hero-pair">
                <div class="bt-hero-cell">${ringHtml(pc, 'md')}<span class="bt-hero-caption">원작 캐해 ${deltaHtml(pc, pp?.canon_score)}</span></div>
                <div class="bt-hero-cell">${ringHtml(pf, 'md')}<span class="bt-hero-caption">2차 캐해 ${deltaHtml(pf, pp?.fanon_score)}</span></div>
            </div>
            <div class="bt-hero-meta bt-hero-meta-center">
                <span class="bt-eyebrow">${set.versions ? set.versions.map(v => VOICE_VERSIONS[v].code).join(' · ') : ''}</span>
                <h3>${escapeHtml(set.label || '')} 검증</h3>
                <div class="bt-hero-sub"><span>${escapeHtml(whenText(entry.time))}</span></div>
            </div>
        </section>

        ${r.summary ? `<section class="bt-card bt-summary">${ico('quote-left')}<div class="bt-prose">${prose(r.summary)}</div></section>` : ''}

        <section class="bt-card bt-card-accent">
            ${cardHead('Action items', '지금 봇에서 고칠 부분', '말투 문제를 없애려면 카드의 어디를 어떻게 고치면 되는지, 급한 순서대로 정리했어요.')}
            ${fixesHtml ? `<div class="bt-stack">${fixesHtml}</div>
                <div class="bt-actions bt-actions-end"><button type="button" id="bt_fixcopyall" class="bt-btn">${ico('list-check')}<span>체크리스트 복사</span></button></div>`
                : '<p class="bt-note">고칠 부분이 없거나, 이전 버전에서 만든 결과예요. 다시 검증하면 나와요.</p>'}
        </section>

        ${r.compare_ko ? `<section class="bt-card">${cardHead('Compare', `${escapeHtml(set.short || '')} 차이`)}<div class="bt-prose">${prose(r.compare_ko)}</div></section>` : ''}

        <section class="bt-card">
            ${cardHead('Speech', '말투 상세')}
            <div class="bt-stack">${speech}</div>
        </section>

        <section class="bt-card">
            ${cardHead('Personality', '성격')}
            <div class="bt-meters">
                ${meterHtml('원작 캐해 일치도', pc, { sub: p.canon_comment, delta: deltaHtml(pc, pp?.canon_score) })}
                ${meterHtml(`2차 캐해 일치도 <small class="bt-muted">${escapeHtml(arr(set.fanon).map(k => FANON_LANGS[k]).join(', '))}</small>`, pf, { sub: p.fanon_comment, delta: deltaHtml(pf, pp?.fanon_score) })}
                ${r.trait_score != null ? meterHtml('특성 지킴 점수', r.trait_score, { sub: '아래 특성별 판정표로 계산했어요.', delta: deltaHtml(r.trait_score, prev?.result?.trait_score) }) : ''}
            </div>
            <div class="bt-lean">
                <div class="bt-lean-labels"><span>원작</span><span>2차</span></div>
                <div class="bt-lean-track"><span class="bt-lean-dot" style="left:${leanPos}%"></span></div>
                <p class="bt-lean-caption">${escapeHtml(leanLabel[p.leaning] || p.leaning || '')}</p>
            </div>
            ${traitsHtml}
            ${ooc ? `<h4 class="bt-subhead">캐붕 의심 장면</h4><div class="bt-stack">${ooc}</div>` : ''}
        </section>

        ${sugg ? `<section class="bt-card">${cardHead('Card', '카드 수정 제안', '복사해서 캐릭터 카드에 붙여넣으세요.')}<div class="bt-stack">${sugg}</div></section>` : ''}
        ${samples ? `<details class="bt-disclosure"><summary><span>생성된 샘플 대사</span>${ico('chevron-down')}</summary><dl class="bt-dl bt-dl-wide">${samples}</dl></details>` : ''}`;

    el.querySelectorAll('.bt-vcopy').forEach(btn => btn.addEventListener('click', () => {
        copyText(arr(r.card_suggestions)[Number(btn.dataset.idx)]?.text || '');
    }));
    el.querySelectorAll('.bt-fixcopy').forEach(btn => btn.addEventListener('click', () => {
        copyText(allFixes[Number(btn.dataset.idx)]?.paste || '');
    }));
    el.querySelectorAll('.bt-fixapply').forEach(btn => btn.addEventListener('click', () => {
        const f = allFixes[Number(btn.dataset.idx)];
        if (f) openApplyDialog({ field: f.where, text: f.paste || '', reason: f.what || '' });
    }));
    el.querySelectorAll('.bt-vapply').forEach(btn => btn.addEventListener('click', () => {
        const sg = arr(r.card_suggestions)[Number(btn.dataset.idx)];
        if (sg) openApplyDialog({ field: sg.field, text: sg.text || '', reason: sg.reason || '' });
    }));
    el.querySelector('#bt_fixcopyall')?.addEventListener('click', () => copyText(`# ${set.label || ''} 말투 수정 체크리스트\n${fixesMd}`));
}

function renderVoiceForChar(data) {
    writeNamesToUI(data.names);
    renderVoiceProfile(data.voiceProfile);
    renderVoiceResults(data);
    renderNsfwProfile(data.nsfwProfile, data.nsfwRequest || '');
}


