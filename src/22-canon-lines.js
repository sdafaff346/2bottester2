// ---------------------------------------------------------------------------
// 원작 대사 시험 (v4.23.0): the third way to run a 장면 시험. Takes real lines of the character out of 원작 자료, hides them,
// lets the bot answer in the same spot, and compares. A real line is the only answer key that is not somebody's opinion;
// voice and content are judged apart, and a different but fitting line is not an error (see README for the studies).
// ---------------------------------------------------------------------------

const CANON_MAX = 4;
const CANON_VERDICTS = ['맞음', '해석 차이', '말투만 어긋남', '내용만 어긋남', '둘 다 어긋남', '원작과 반대'];
const CANON_FINE = ['맞음', '해석 차이'];

/** The parts of a long text that hold spoken lines, spread over the whole of it, in order. */
function canonExcerpt(ref, max = 24000) {
    const text = String(ref || '').trim();
    if (text.length <= max) return text;
    const paras = text.split(/\n+/).map(p => truncate(p.trim(), 1200)).filter(Boolean);
    const spoken = paras.map((p, i) => (/["“”「」『』]|^[^\s:：]{1,20}\s*[:：]/.test(p) ? i : -1)).filter(i => i >= 0);
    if (!spoken.length) return truncate(text, max);
    const keep = new Set();
    let size = 0;
    // widest gaps first, so the start, middle and end of the story all get a share
    for (let step = Math.max(1, 2 ** Math.floor(Math.log2(spoken.length))); step >= 1 && size < max; step = step === 1 ? 0 : step / 2) {
        for (let k = 0; k < spoken.length; k += step) {
            const near = [spoken[k] - 1, spoken[k], spoken[k] + 1].filter(i => i >= 0 && i < paras.length && !keep.has(i));
            const add = near.reduce((n, i) => n + paras[i].length + 1, 0);
            if (size + add > max) continue;
            near.forEach(i => keep.add(i));
            size += add;
        }
    }
    return [...keep].sort((a, b) => a - b).map((i, n, all) => (n && all[n - 1] !== i - 1 ? `[…]\n${paras[i]}` : paras[i])).join('\n');
}

function canonFindSystem(name) {
    return [
        `From the source material, pick up to ${CANON_MAX} moments where ${name} really says something, to test whether a bot plays ${name} faithfully.`,
        `Pick lines only ${name} would say in that spot: they show voice, attitude or a choice. Skip greetings, shouts, narration, catchphrases that fit anywhere, and lines whose speaker is not clear. Spread the picks: different moods, different people spoken to, early and late in the story, and at least one where ${name} is not nice if there is one.`,
        `"line" is copied character for character from the material, in its original language. "cue" is what the other person says right before it, also copied; leave it empty if nobody speaks. "scene" says in one or two sentences where they are, what just happened and what ${name} knows, WITHOUT giving away or hinting at the line.`,
        'If the material has no such line, output nothing. Never write a line from memory.',
        'Output format, one block per moment (no markdown):',
        '<scene>', 'when: 이야기의 어느 때인지 (Korean, short)', 'scene: (Korean)', 'who: who is spoken to', 'cue: ', 'line: ', '</scene>',
    ].join('\n');
}

/** Only lines that are really in the material and not already in the Description (that would be copying, not acting). */
function parseCanonScenes(raw, ref, desc) {
    const pool = quoteKey(ref);
    const card = quoteKey(desc);
    const seen = new Set();
    const out = [];
    for (const [, body] of String(raw || '').matchAll(/<scene>([\s\S]*?)(?:<\/scene>|(?=<scene>)|$)/gi)) {
        const get = (k) => (body.match(new RegExp(`^[ \\t]*${k}[ \\t]*[:：][ \\t]*(.*)$`, 'im'))?.[1] || '').trim();
        const s = { when: get('when'), scene: get('scene'), who: get('who'), cue: get('cue'), line: get('line').replace(/^["“「『]+|["”」』]+$/g, '') };
        const key = quoteKey(s.line);
        if (key.length < 4 || seen.has(key) || !pool.includes(key) || card.includes(key)) continue;
        if (s.cue && !pool.includes(quoteKey(s.cue))) s.cue = '';
        if (quoteKey(`${s.scene} ${s.cue}`).includes(key) || !(s.scene || s.cue)) continue;
        seen.add(key);
        out.push(s);
    }
    return out.slice(0, CANON_MAX);
}

async function findCanonScenes(char, cd, desc) {
    const ref = String(cd?.refText || '');
    const raw = await requestTagged({ system: canonFindSystem(char.name), prompt: `[Source material]\n${canonExcerpt(ref)}`, maxTokens: 4000, lastTag: 'scene', label: '🎭 원작 대사 찾는 중…' });
    return parseCanonScenes(raw, ref, desc);
}

/** The bot answers in each moment without seeing the real line. */
async function playCanon(text, name, scenes, onStep) {
    const out = [];
    const card = String(text).replace(/\{\{char\}\}/gi, name).replace(/\{\{user\}\}/gi, '유저');
    for (const [i, s] of scenes.entries()) {
        if (stopRequested) throw new Error('중단됨');
        onStep?.(i);
        const raw = await callLLM({
            system: `You play ${name} in a scene from their own story. Write only what ${name} says and does next, in one short paragraph with at least one spoken line, in the language ${s.cue ? 'the other person speaks' : 'of the profile\'s sample lines'}. Do not try to recall the original line; act from the profile.\n\n[${name}]\n${card}`,
            prompt: [s.when ? `[When] ${s.when}` : '', s.scene ? `[Scene] ${s.scene}` : '', s.who ? `[Speaking to] ${s.who}` : '', s.cue ? `${s.who || '상대'}: ${s.cue}` : '', `[Write only ${name}'s next words and actions.]`].filter(Boolean).join('\n'),
            profileId: getSettings().testProfile || '', maxTokens: 1500,
        });
        out.push(truncate(stripReasoning(raw), 1500));
    }
    return out;
}

const CANON_JUDGE_RULES = [
    'These are scenes from the original story. You see the REAL line and what the bot said in the same spot. The bot never saw the real line.',
    `Give every scene one verdict: ${CANON_VERDICTS.map(x => `[${x}]`).join(' ')}. Judge voice (address, register, endings, rhythm, word choice) and content (what they choose to say, hide, refuse or go for) separately, sentence by sentence: one wrong sentence inside a good reply still counts, so quote exactly that sentence.`,
    '[맞음] this character could have said it there; it does NOT have to resemble the real line. [해석 차이] a different reading of the character that nothing in the material contradicts; fans would disagree about it. [말투만 어긋남] right intention, wrong voice. [내용만 어긋남] right voice, but this character would not say that there. [원작과 반대] contradicts what they do or say in the material. Never punish a reply only for being different.',
    'Watch for the usual pull of the model: calmer, kinder and more careful than the real line, holding back where the character pushes, equally nice to people the character dislikes.',
    'Fix the Description only for scenes that are not [맞음] or [해석 차이]. Fix the cause (voice rule, how far they go, how they treat that kind of person), and never copy a real line from these scenes into the Description: that would only teach the answer.',
].join('\n');

function parseCanonVerdicts(raw, count) {
    const out = Array.from({ length: count }, () => null);
    for (const l of tagLines(raw, 'verdicts')) {
        const m = l.match(/^#?\s*(\d+)\D*?\[([^\]]+)\]\s*(.*)$/);
        const i = Number(m?.[1]) - 1;
        const kind = CANON_VERDICTS.find(v => v === m?.[2].trim());
        if (kind && i >= 0 && i < count && !out[i]) out[i] = { kind, why: m[3].replace(/^[→:\-–\s]+/, '') };
    }
    return out;
}

/** True when every scene got a verdict and none of them is an error: then there is nothing to fix. */
const canonAllFine = (verdicts) => verdicts.length > 0 && verdicts.every(v => v && CANON_FINE.includes(v.kind));
