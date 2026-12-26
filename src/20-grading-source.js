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

/** The reference every grading step reads: all of it when it fits, else the notes and scenes read from the whole of it. */
function gradingRef(cd, name, max = refLimit()) {
    const ref = String(cd?.refText || '').trim();
    if (ref.length <= max) return ref;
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
