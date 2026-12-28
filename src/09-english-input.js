// ---------------------------------------------------------------------------
// 화면은 한국어, AI에는 영어 (v4.27.0): the fact sheet is read and edited in Korean but sent in English.
// toInput() marks the Korean lines; callLLM, which every request passes, swaps them for English just before sending.
// Each line is translated once and kept with the character, so later jobs cost no extra call and an edit costs one line.
// What the creator types as a memo, direction or caution is sent as written.
// ---------------------------------------------------------------------------

// lines per translation call, and translated lines kept per character
const INPUT_LINES = 90;
const INPUT_KEEP = 500;
const INPUT_HEADS = { 정체: 'Identity', 외모: 'Looks', 시점: 'Timepoint', 성격: 'Personality', 말투: 'Speech', 호칭: 'Forms of address', 관계: 'Relationships', 트리거: 'Triggers', '좋아함·싫어함': 'Likes and dislikes', '능력·약점': 'Abilities and weaknesses', '장소·용어': 'Places and terms', '흔한 오해': 'Common misreadings', '원작 장면': 'Scenes from the work', '내 설정': 'Creator\'s own settings', 기타: 'Other' };
const INPUT_MARK = /\x02([^\x02\x03\n]*)\x03?/g;

/** Marks every line that has Korean in it. The marks never leave callLLM and hashText ignores them. */
function toInput(text) {
    return String(text ?? '').split('\n').map(l => (/[가-힣]/.test(l) ? `\x02${l}\x03` : l)).join('\n');
}

/** Headings keep the Korean word: the writing rules point to it. */
const inputHead = (l) => (INPUT_HEADS[l] ? `${INPUT_HEADS[l]} (${l})` : '');

/** origin: a line translated with Korean names is not reused once the character's language says otherwise (v4.35.0). */
const inputKey = (l, origin = '') => `${hashText(l)}${l.length}${!origin || origin === 'ko' || origin === 'other' ? '' : `@${origin}`}`;

/** "3| text" lines → { 3: text }. */
function parseInputLines(raw) {
    return Object.fromEntries([...pickTag(raw, 'lines').matchAll(/^\s*(\d+)\s*\|[ \t]*(.+)$/gm)].map(m => [Number(m[1]), m[2].trim()]));
}

// two requests at once must not translate the same lines twice
let inputQueue = Promise.resolve();

/** The texts with every marked line in English. A line the AI left out goes as it is. */
function englishInput(texts) {
    const job = inputQueue.then(() => englishInputNow(texts));
    inputQueue = job.catch(() => {});
    return job;
}

async function englishInputNow(texts) {
    const lines = [...new Set(texts.flatMap(t => [...t.matchAll(INPUT_MARK)].map(m => m[1])))].filter(l => l && !inputHead(l));
    const char = getCurrentCharacter();
    const cd = char ? await loadCharData(char) : {};
    const keyOf = (l) => inputKey(l, sourceOrigin(cd));
    const have = { ...(cd.inputEn || {}) };
    const need = lines.filter(l => !have[keyOf(l)]);
    for (let at = 0; at < need.length; at += INPUT_LINES) {
        const part = need.slice(at, at + INPUT_LINES);
        const raw = stripReasoning(await withTimer('🌐 사실표를 AI에 넣을 영어로 바꾸는 중…', callLLM({
            system: ['Translate these notes about a fictional character into English for another AI. One output line per input line, same number. Keep every detail, strength and hedge; add nothing, merge nothing, explain nothing.',
                englishTextRule(cd, 'every line'),
                'A Korean speech term keeps the Korean word in parentheses: informal speech (반말). A line that is only names or a quote is copied as it is.',
                'Output: <lines>, then "number| text" lines, then </lines>'].join('\n'),
            prompt: part.map((l, i) => `${i + 1}| ${l}`).join('\n'), profileId: getSettings().evalProfile, maxTokens: 9000,
        })));
        if (stopRequested) throw new Error('중단됨');
        const got = parseInputLines(raw);
        const fresh = {};
        part.forEach((l, i) => { if (got[i + 1] && !koreanLines(got[i + 1]).length) fresh[keyOf(l)] = got[i + 1]; });
        Object.assign(have, fresh);
        if (char && Object.keys(fresh).length) {
            const saved = await loadCharData(char);
            saved.inputEn = Object.fromEntries(Object.entries({ ...(saved.inputEn || {}), ...fresh }).slice(-INPUT_KEEP));
            await saveCharData(char, saved, { hand: ['inputEn'] });
        }
    }
    return texts.map(t => t.replace(INPUT_MARK, (_, l) => inputHead(l) || have[keyOf(l)] || l));
}
