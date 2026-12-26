// ---------------------------------------------------------------------------
// 키워드 다국어 (v4.33.0): SillyTavern looks for a plain keyword as a piece of the chat text, so every spelling that
// people really type has to contain one of the keywords. The AI names words; the endings are made here by grammar.
//   Korean   endings merge into the stem (싸우다 → 싸워, 싸웠), particles stick to nouns, spaces are often left out
//   Japanese the stem changes before て/た (殴る → 殴って), long vowels and ・ vary
//   Chinese  verb-object words open up (吵架 → 吵了一架, 洗澡 → 洗个澡)
//   English  curly and straight apostrophes
// ---------------------------------------------------------------------------

const koSplit = (c) => { const n = c.charCodeAt(0) - 0xac00; return n < 0 || n > 11171 ? null : [Math.floor(n / 588), Math.floor((n % 588) / 28), n % 28]; };
const koJoin = (a, v, t = 0) => String.fromCharCode(0xac00 + a * 588 + v * 28 + t);
// vowel numbers: ㅏ0 ㅐ1 ㅑ2 ㅒ3 ㅓ4 ㅔ5 ㅕ6 ㅖ7 ㅗ8 ㅘ9 ㅙ10 ㅚ11 ㅛ12 ㅜ13 ㅝ14 ㅞ15 ㅟ16 ㅠ17 ㅡ18 ㅢ19 ㅣ20 · finals: ㄴ4 ㄷ7 ㄹ8 ㅂ17 ㅅ19 ㅆ20 ㅎ27
// stem vowel + 아/어 written as one syllable
const KO_FUSE = { 0: 0, 1: 1, 4: 4, 5: 5, 6: 6, 8: 9, 11: 10, 13: 14, 20: 6 };
const KO_REGULAR_B = '잡입씹뽑접집업좁꼽넓';
const KO_REGULAR_H = '좋낳놓넣쌓땋찧빻닿않많싫잃옳끓앓';

/** The pieces that catch every form of a Korean verb or adjective given in its dictionary form (싸우다). */
function koVerbForms(word) {
    const stem = String(word).trim().replace(/다$/, '');
    const head = stem.slice(0, -1);
    const last = stem.slice(-1);
    const p = koSplit(last);
    if (!p || stem === String(word).trim()) return [String(word).trim()];
    const [a, v, t] = p;
    const out = [];
    const add = (...xs) => out.push(...xs);
    const past = (s) => { const q = koSplit(s.slice(-1)); add(s, s.slice(0, -1) + koJoin(q[0], q[1], 20)); }; // 싸워, 싸웠
    const open = (s) => { const q = koSplit(s.slice(-1)); add(...[4, 8, 16, 17].map(f => s.slice(0, -1) + koJoin(q[0], q[1], f))); }; // 싸운 싸울 싸움 싸웁
    const bright = v === 0 || v === 8 || v === 2;
    if (last === '하') { add(`${head}하`, `${head}한`, `${head}할`, `${head}함`, `${head}합`); past(`${head}해`); return koTrim(out); }
    add(stem);
    if (!t) {
        if (last === '르' && head && !/(?:따|치|들|잠|다다)$/.test(head)) { // 모르 → 몰라, 부르 → 불러
            const h = koSplit(head.slice(-1));
            if (h && !h[2]) { past(head.slice(0, -1) + koJoin(h[0], h[1], 8) + ([0, 8].includes(h[1]) ? '라' : '러')); open(stem); return koTrim(out); }
        }
        if (v === 18) { // 아프 → 아파, 쓰 → 써
            const h = head && koSplit(head.slice(-1));
            past(head + koJoin(a, h && [0, 8].includes(h[1]) ? 0 : 4));
        } else if (KO_FUSE[v] !== undefined) {
            past(head + koJoin(a, KO_FUSE[v]));
            if ([8, 11, 13, 20].includes(v)) add(`${stem}${v === 8 ? '아' : '어'}`, `${stem}${v === 8 ? '았' : '었'}`);
        } else past(`${stem}어`);
        open(stem);
        return koTrim(out);
    }
    const base = head + koJoin(a, v); // the stem without its final
    const regular = () => { past(stem + (bright ? '아' : '어')); add(`${stem}은`, `${stem}을`, `${stem}으`); };
    if (t === 8) { past(stem + (bright ? '아' : '어')); open(base); add(...['는', '니', '네', '세', '시'].map(x => base + x)); return koTrim(out); } // 울 → 우는
    if (t === 17 && !KO_REGULAR_B.includes(last)) { // 무섭 → 무서워, 돕 → 도와
        past(base + (last === '돕' || last === '곱' ? '와' : '워'));
        add(`${base}우`, `${base}운`, `${base}울`, `${base}움`);
        if (last === '굽') regular();
    } else if (t === 7 && (/[걷듣묻싣긷붇컫]/.test(last) || stem.endsWith('깨닫'))) { // 듣 → 들어
        const s = head + koJoin(a, v, 8);
        past(s + (bright ? '아' : '어'));
        add(`${s}은`, `${s}을`, `${s}으`);
        if (last === '묻' || last === '걷') regular();
    } else if (t === 19 && /[짓낫붓잇긋젓]/.test(last)) { // 짓 → 지어
        past(base + (bright ? '아' : '어'));
        add(`${base}은`, `${base}을`, `${base}으`);
    } else if (t === 27 && !KO_REGULAR_H.includes(last)) { // 빨갛 → 빨개
        past(head + koJoin(a, last === '렇' ? 1 : { 0: 1, 2: 3, 4: 5, 6: 7 }[v] ?? v));
        open(base);
    } else regular();
    return koTrim(out);
}

/** Keeps the shortest pieces: 싸우 already finds 싸우는. */
function koTrim(list) {
    const all = [...new Set(list)];
    return all.filter(x => !all.some(y => y !== x && x.startsWith(y)));
}

const KO_NEXT = '고는은을지자던면네니기다데게까요서도야라줘봐버어아았었음으려든거구';

/** One verb = one keyword: 싸우다 → /싸(?:우|워|웠|운|울|웁)/. A one-syllable stem must start a word and be followed by an ending. */
function koVerbKey(word) {
    const forms = koVerbForms(word);
    const short = forms.every(x => [...x].length < 3) && forms.some(x => [...x].length < 2);
    if (short) return `/(?<![가-힣])(?:${forms.join('|')})(?:[${KO_NEXT}]|(?![가-힣]))/`;
    if (forms.length < 2) return forms[0];
    let n = 0;
    while (forms.every(x => x[n] && x[n] === forms[0][n])) n++;
    n = Math.min(n, ...forms.map(x => x.length - 1));
    return `/${forms[0].slice(0, n).replace(/\s+/g, '\\s?')}(?:${forms.map(x => x.slice(n)).join('|')})/`;
}

const JA_GODAN = { う: 'わいうえおっ', く: 'かきくけこい', ぐ: 'がぎぐげごい', す: 'さしすせそ', つ: 'たちつてとっ', ぬ: 'なにぬねのん', ぶ: 'ばびぶべぼん', む: 'まみむめもん', る: 'らりるれろっ' };
const JA_ICHIDAN_END = /[いきしちにひみりぎじびぴえけせてねへめれげぜでべぺ]$/;
// one kanji + る, but not godan
const JA_ICHIDAN_ONE = /[見寝着出得似煮経診観射鋳]$/;

/** A Japanese verb or い-adjective in dictionary form → one keyword for all its forms. */
function jaVerbForms(word) {
    const w = String(word).trim();
    const end = w.slice(-1);
    const stem = w.slice(0, -1);
    if (/する$/.test(w)) return [[...w].length > 3 ? w.slice(0, -2) : w];
    if (!stem || /(?:来る|くる)$/.test(w)) return [w];
    if (end === 'い') return [[...stem].length > 1 ? stem : `/${stem}[いくかけさ]/`];
    if (!JA_GODAN[end]) return [w];
    if (end === 'る' && (JA_ICHIDAN_END.test(stem) || JA_ICHIDAN_ONE.test(stem))) return [[...stem].length > 1 ? stem : `/${stem}[るたてなまよられろちず]/`];
    return [`/${stem}[${/(?:行|い)く$/.test(w) ? 'かきくけこっ' : JA_GODAN[end]}]/`];
}

/** 吵架 → also 吵了一架, 吵过好几次架, 吵吵架: the two halves with a few characters between them. */
function zhVerbForms(word) {
    const w = String(word).trim();
    return [...w].length === 2 ? [`/${w[0]}[^\\s，。！？、,.!?]{0,5}${w[1]}/`] : [w];
}

const KO_TAIL = /(?:에서|에게|한테|으로|까지|부터|처럼|이랑)$/;

/** One keyword as the AI wrote it → the keywords that really work in that language. "v:" marks a verb or adjective in dictionary form. */
function expandLoreKey(raw, lang) {
    const k = String(raw || '').trim();
    const verb = k.match(/^v\s*[:：]\s*(.+)$/i);
    const w = verb ? verb[1].trim() : k;
    if (w[0] === '/') return [lang === 'en' ? w.replace(/(^|[^[])['’](?!\])/g, "$1['’]") : w];
    const common = (x) => LORE_COMMON.has(x);
    if (lang === 'ko') {
        const noun = w.match(/^([가-힣]{2,})(?:하|되|당하|시키)다$/)?.[1] || (verb ? '' : KO_TAIL.test(w) && /^[가-힣]+$/.test(w) ? w.replace(KO_TAIL, '') : '');
        const list = noun && [...noun].length > 1 && !common(noun) ? [noun] : verb ? [/[가-힣]다$/.test(w) ? koVerbKey(w) : w] : [w];
        return [...new Set(list.flatMap(x => (x[0] !== '/' && /[가-힣] [가-힣]/.test(x) ? [x, x.replace(/\s+/g, '')] : [x])))]; // 화가 나 / 화가나
    }
    if (lang === 'ja') {
        const list = verb ? jaVerbForms(w) : [w];
        return [...new Set(list.flatMap(x => (x.includes('・') ? [x, x.replace(/・/g, '')] : [x])).map(x => (/^[ァ-ヺー]{4,}ー$/.test(x) ? x.slice(0, -1) : x)))]; // コンピューター / コンピュータ
    }
    return lang === 'zh' && verb ? zhVerbForms(w) : [w];
}

/** Language of one chat line, from its letters. Chinese characters without any kana count as Chinese or Japanese (see langs). */
function loreLineLang(text, langs = []) {
    const t = String(text || '');
    if (/[가-힣]/.test(t)) return 'ko';
    if (/[぀-ヿ]/.test(t)) return 'ja';
    if (/[㐀-鿿]/.test(t)) return langs.includes('zh') || !langs.includes('ja') ? 'zh' : 'ja';
    return /[A-Za-z]/.test(t) ? 'en' : '';
}

/** Test sentences that no keyword of the entry answers to. */
function silentLines(e, langs) {
    return arr(e.fire).filter(x => arr(langs).includes(loreLineLang(x, langs)) && !arr(e.keys).some(k => loreKeyFires(k, x)));
}

/**
 * A plain word that also fires inside another word becomes a regex that skips that word:
 * 그림 + "그림자가 길다" → /그림(?!자)/. Returns '' when the letters around it cannot tell the two apart.
 */
function guardLoreKey(key, nofire) {
    if (key[0] === '/' || !/[가-힣぀-ヿ㐀-鿿]/.test(key)) return '';
    const letter = /[가-힣぀-ヿ㐀-鿿]/;
    const before = new Set(); const after = new Set();
    for (const line of arr(nofire).map(String)) {
        for (let i = line.indexOf(key); i >= 0; i = line.indexOf(key, i + 1)) {
            const prev = line[i - 1] || ''; const next = line[i + key.length] || '';
            if (letter.test(next) && !/[은는이가을를의에도와과로랑야아여만요をがはにでともののへやかよねだ]/.test(next)) after.add(next);
            else if (letter.test(prev) && !/[をがはにでともののへや的了在是]/.test(prev)) before.add(prev);
            else return '';
        }
    }
    if (!before.size && !after.size) return '';
    const set = (s) => (s.size > 1 ? `[${[...s].join('')}]` : [...s][0]);
    return `/${before.size ? `(?<!${set(before)})` : ''}${key.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}${after.size ? `(?!${set(after)})` : ''}/`;
}

/** The words inside /\b(a|b(c|d)?|e)\b/i, or null for any other shape. */
function regexWords(key) {
    const m = String(key).match(/^\/\\b\((?:\?:)?([\s\S]+)\)\\b\/([a-z]*)$/);
    if (!m) return null;
    const out = ['']; let depth = 0; let set = false;
    for (let i = 0; i < m[1].length; i++) {
        const c = m[1][i];
        if (c === '\\') { out[out.length - 1] += c + (m[1][++i] || ''); continue; }
        if (c === '[') set = true; else if (c === ']') set = false;
        else if (!set && c === '(') depth++;
        else if (!set && c === ')') { if (--depth < 0) return null; }
        else if (!set && !depth && c === '|') { out.push(''); continue; }
        out[out.length - 1] += c;
    }
    return depth ? null : { words: out.filter(Boolean), flags: m[2] };
}

/** One bad word must not cost the whole regex: takes out only the words that are too common, a name, or fire wrongly. */
function trimRegexKey(key, bad) {
    const r = regexWords(key);
    if (!r || r.words.length < 2) return { key, cut: [] };
    const cut = [];
    const left = r.words.filter((w) => {
        const bare = w.replace(/\([^()]*\)\??/g, '').replace(/\[[^\]]*\]\??/g, '').toLowerCase();
        const why = LORE_COMMON.has(bare) ? '너무 흔한 말이라 자주 켜져요' : bad(`/\\b(${w})\\b/${r.flags}`);
        if (why) cut.push({ key: w, why });
        return !why;
    });
    return { key: left.length ? `/\\b(${left.join('|')})\\b/${r.flags}` : '', cut };
}

/** Keywords that also answer to two or more OTHER entries' test sentences say nothing about this entry. */
function dropCrossKeys(entries) {
    if (entries.length < 4) return entries;
    for (const e of entries) {
        for (const k of [...e.keys]) {
            if (k[0] === '/' || e.keys.length < 3) continue;
            const others = entries.filter(o => o !== e && arr(o.fire).some(x => loreKeyFires(k, x)));
            if (others.length < 2) continue;
            e.keys = e.keys.filter(x => x !== k);
            e.dropped.push({ key: k, why: `다른 항목(${others.slice(0, 2).map(o => o.name).join(', ')}) 이야기에서도 켜져요` });
        }
    }
    return entries;
}

/** Keywords that would have been on for most of the latest messages of this chat. */
function noisyKeys(keys) {
    const msgs = arr(ctx().chat).filter(m => m && !m.is_system && typeof m.mes === 'string').slice(-30);
    if (msgs.length < 10) return [];
    return arr(keys).map(key => ({ key, n: msgs.filter(m => loreKeyFires(key, m.mes)).length, of: msgs.length })).filter(x => x.n >= x.of * 0.6);
}
