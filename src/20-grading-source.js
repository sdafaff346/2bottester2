// ---------------------------------------------------------------------------
// 채점 근거 (v4.25.0): the sheet used to be written from the first 12,000 characters plus the card itself, graded with 15,000
// and re-checked with 8,000 or nothing. So a wrong card could become its own answer key, and steps disagreed about canon.
// Now every step reads the same text, and each character criterion carries the sentence it comes from.
// ---------------------------------------------------------------------------

/** Lines that fit the budget, spread over the whole list instead of cut at the end. */
function thinLines(lines, budget) {
    const list = arr(lines);
    const total = list.reduce((n, x) => n + x.length + 1, 0);
    if (total <= budget) return list;
    const keep = Math.max(1, Math.floor(list.length * budget / total));
    const out = [];
    let used = 0;
    for (let i = 0; i < keep; i++) {
        const x = list[Math.floor(i * list.length / keep)];
        if (used + x.length + 1 > budget) continue;
        used += x.length + 1;
        out.push(x);
    }
    return out;
}

/** v4.31.0: long text cut to a budget: pieces from the beginning, the middle and the end, not just the beginning. */
function spreadText(text, max, pieces = 5) {
    const t = String(text || '').trim();
    if (t.length <= max) return t;
    const n = Math.max(2, Math.min(pieces, Math.floor(max / 500)));
    const size = Math.max(50, Math.floor(max / n) - 10);
    return Array.from({ length: n }, (_, i) => {
        let a = Math.floor(i * (t.length - size) / (n - 1));
        let b = a + size;
        // start and end at a line or sentence when one is near
        if (a > 0) { const m = /[\n.!?。！？]\s*/.exec(t.slice(a, a + size / 4)); if (m) a += m.index + m[0].length; }
        if (b < t.length) { const cut = Math.max(...['\n', '.', '。', '!', '?'].map(c => t.lastIndexOf(c, b))); if (cut > a + size / 2) b = cut + 1; }
        return t.slice(a, b).trim();
    }).join('\n[…]\n');
}

const refLimit = () => Number(getSettings().refMaxChars) || 15000;

// v4.38.0: with notes alone the reviewer never saw a word of a long source. Passages that hold a criterion's quote come
// first, then the ones that share rare words with the chat. Chosen here, without an AI call.
const PASSAGE_CHARS = 700;
const PASSAGE_SHARE = 0.45;

/** Passages of the source for this grading: { text, count, quotes } where quotes = passages that hold a criterion's quote. */
function sourcePassages(ref, { quotes = [], text = '' } = {}, room = 6000) {
    const parts = String(ref || '').split(/\n+/).reduce((out, line) => {
        const l = line.trim();
        if (!l) return out;
        const last = out.length - 1;
        // short lines stay together, so a line of dialogue keeps what was said before it
        if (last >= 0 && out[last].length + l.length < PASSAGE_CHARS) out[last] += `\n${l}`;
        else out.push(...(l.match(new RegExp(`[\\s\\S]{1,${PASSAGE_CHARS}}`, 'g')) || []));
        return out;
    }, []);
    const take = new Set();
    let left = room;
    const add = (i) => {
        if (take.has(i)) return true;
        if (parts[i].length + 8 > left) return false;
        take.add(i);
        left -= parts[i].length + 8;
        return true;
    };
    const keys = parts.map(quoteKey);
    let held = 0;
    for (const q of quotes.map(quoteKey).filter(k => k.length >= 4)) {
        let at = keys.findIndex(k => k.includes(q));
        let span = 1;
        if (at < 0) { at = keys.findIndex((k, i) => i + 1 < keys.length && (k + keys[i + 1]).includes(q)); span = 2; } // cut in two
        if (at >= 0 && add(at) && (span === 1 || add(at + 1))) held++;
    }
    const wanted = new Set(tessWords(text));
    const words = parts.map(p => tessWords(p).filter(w => wanted.has(w)));
    const seenIn = new Map();
    for (const list of words) for (const w of list) seenIn.set(w, (seenIn.get(w) || 0) + 1);
    // a word found all over the source (the character's own name) says nothing about which passage matters
    const worth = new Map([...seenIn].filter(([, n]) => n <= Math.max(2, parts.length / 4)).map(([w, n]) => [w, Math.log(1 + parts.length / n)]));
    for (const i of take) for (const w of words[i]) if (worth.has(w)) worth.set(w, worth.get(w) / 3);
    const pool = new Set(parts.keys());
    for (;;) {
        let best = -1;
        let top = 0;
        for (const i of pool) {
            if (take.has(i) || parts[i].length + 8 > left) { pool.delete(i); continue; }
            const v = words[i].reduce((n, w) => n + (worth.get(w) || 0), 0) / Math.sqrt(Math.max(200, parts[i].length));
            if (v > top) { top = v; best = i; }
        }
        if (best < 0 || left < 200) break;
        add(best);
        for (const w of words[best]) if (worth.has(w)) worth.set(w, worth.get(w) / 3); // the next one should bring something new
    }
    const list = [...take].sort((a, b) => a - b);
    return { text: list.map((i, n) => (n && list[n - 1] !== i - 1 ? `[…]\n${parts[i]}` : parts[i])).join('\n'), count: list.length, quotes: held };
}

/** What a grading looks for in a long source: the sentences its criteria stand on, and the words of the chat. */
const gradingFocus = (cd, text) => ({ quotes: critItems(cd).map(x => x.quote).filter(Boolean), text: [text, ...critItems(cd).filter(x => x.src !== 'play').map(x => x.text)].join('\n') });

/** How the source reached the reviewer, for the result screen; null when it was sent whole. */
function refUseOf(cd, name, focus, max = refLimit()) {
    const ref = String(cd?.refText || '').trim();
    if (ref.length <= max) return null;
    const p = sourcePassages(ref, focus, max * PASSAGE_SHARE);
    return { chars: ref.length, passages: p.count, quotes: p.quotes, unread: unreadParts(cd, name).length };
}

/**
 * The reference every grading step reads: all of it when it fits, else the notes and scenes read from the whole of it.
 * With a focus, up to 45% of the room goes to passages copied from the source itself.
 */
function gradingRef(cd, name, max = refLimit(), focus = null) {
    const ref = String(cd?.refText || '').trim();
    if (ref.length <= max) return ref;
    if (focus) {
        const p = sourcePassages(ref, focus, max * PASSAGE_SHARE).text;
        if (p) {
            const head = '(Passages copied word for word from the material, picked for this review. Where they differ from the notes, the passages are right. The material holds more than this: something missing here is not proof that canon lacks it.)\n';
            return `${gradingRef(cd, name, max - p.length - head.length - 2)}\n\n${head}${p}`;
        }
    }
    const got = splitSource(ref).map(p => cd?.sourceRead?.[readKey(name, p)]);
    if (got.some(x => !x)) return spreadText(ref, max);
    const { scenes, notes } = mergeReadings(got);
    const s = thinLines(scenes.map(x => `- ${sceneText(x)}`), max * 0.45);
    const n = thinLines(notes.map(x => `- ${x}`), max * 0.95 - s.join('\n').length);
    return [n.length ? `(Notes from the whole material)\n${n.join('\n')}` : '', s.length ? `(Scenes: situation → reaction → real line)\n${s.join('\n')}` : ''].filter(Boolean).join('\n\n') || spreadText(ref, max);
}

/** AI calls needed before the sheet can be written from the whole material (0 = it fits, or was read before). */
const sheetReads = (cd, name) => (String(cd?.refText || '').trim().length > refLimit() ? unreadParts(cd, name).length : 0);

/** What the creator decided, in their own words and picks. */
function creatorBasisText(cd) {
    const d = cd?.buildPicks;
    const right = arr(d?.list).map(x => String(x.options?.[x.pick] || '').trim()).filter(Boolean);
    return [
        String(cd?.authorNote || '').trim(), String(cd?.caehBase || '').trim(), String(cd?.caehCaution || '').trim(),
        cd?.anchorBind ? String(cd?.anchorText || '').trim() : '',
        String(d?.note || '').trim(), ...right,
    ].filter(Boolean).join('\n');
}

const CORE_MAX = 10;
const CORE_MIN = 5;

/**
 * The AI's criteria → at most 10, each with a proven source. Where the quote is really found decides the basis, not what
 * the AI says. Criteria without a source are used only when fewer than 5 have one, and then stay open ("").
 */
function coreCriteria(list, { canon = '', creator = '' } = {}) {
    const canonPool = quoteKey(canon);
    const creatorPool = quoteKey(creator);
    const seen = new Set();
    const rows = arr(list).filter(c => {
        const k = quoteKey(c?.text);
        if (!k || seen.has(k)) return false;
        seen.add(k);
        return true;
    }).map(c => {
        const quote = String(c.quote || '').trim();
        const k = quoteKey(quote);
        const basis = k.length < 4 ? '' : creatorPool.includes(k) ? 'creator' : canonPool.includes(k) ? 'reference' : '';
        return { ...c, basis, quote: basis ? truncate(quote, 200) : '' };
    });
    const proven = rows.filter(r => r.basis);
    return (proven.length >= CORE_MIN ? proven : [...proven, ...rows.filter(r => !r.basis).slice(0, CORE_MIN - proven.length)]).slice(0, CORE_MAX);
}

/** Basis settled when the sheet was made; what the creator wrote is right by definition. '' = the reviewer has to find one. */
const fixedBasis = (it) => (it?.src === 'custom' ? 'creator' : ['reference', 'creator'].includes(it?.basis) ? it.basis : '');
