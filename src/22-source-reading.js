// ---------------------------------------------------------------------------
// 원작 자료 끝까지 읽기 (v4.24.0): long material used to be cut to its first 15,000 characters and boiled down to
// one-line facts, so the writer never saw how the character really behaves. Now every part is read once, and moments
// are kept as "situation → reaction → real line". The readings are saved, so unchanged parts cost no AI call later.
// Retrieved conversations and experiences help role-play, pasted raw text barely does (CoSER, see README).
// ---------------------------------------------------------------------------

// characters per AI call; longer material gets bigger parts instead of more calls (v4.26.0: at most 4 calls, was 12)
const READ_PART = 45000;
const READ_PARTS_MAX = 4;
// part of the saved key: raise it when the reading prompt changes
const READ_REV = 1;
// scenes kept from the whole material, and how many are ticked at first
const SCENES_KEEP = 24;
const SCENES_PICK = 12;
const SCENE_SEC = '원작 장면';

/** Cuts a long text at line breaks into parts of about `size`. Nothing is dropped. */
function splitSource(text, size = READ_PART, maxParts = READ_PARTS_MAX) {
    const t = String(text || '').trim();
    if (!t) return [];
    const room = Math.max(size, Math.ceil(t.length / maxParts * 1.1));
    const out = [];
    let at = 0;
    while (t.length - at > room) {
        const nl = t.lastIndexOf('\n', at + room);
        const end = nl > at + room * 0.85 ? nl + 1 : at + room;
        out.push(t.slice(at, end));
        at = end;
    }
    out.push(t.slice(at));
    return out;
}

const readKey = (name, part) => hashText(`${READ_REV}|${name}|${part}`);

/** Parts of the material that still need an AI call. */
function unreadParts(cd, name) {
    return splitSource(cd?.refText).filter(p => !cd?.sourceRead?.[readKey(name, p)]);
}

function sourceReadSystem(name, count) {
    const most = Math.max(4, Math.ceil(SCENES_KEEP / count));
    return withCustom([
        `You read ONE part of the source material about ${name} for a writer who will never see it. Bring back two things: moments that show how ${name} behaves, and facts.`,
        `SCENES: up to ${most} moments where ${name} reacts to someone or something. Pick the ones that would surprise a person who only knows the stereotype, plus the ones that show the usual manner. Spread them: different people, different moods, small everyday moments as well as big ones, and at least one where ${name} is not nice if there is one. A summary of an event counts too when it says what ${name} did or said. Skip greetings and moments anyone would act the same in.`,
        `"situation" = what happened and who did it. "reaction" = what ${name} visibly does, how far it goes, what is dodged or left unsaid. Report behavior, never a label such as "shy", "cold" or "kind inside". "line" = what ${name} really says there, copied character for character from the material in its original language; leave it empty when the material quotes nothing. Never write a line from memory.`,
        `NOTES: every fact in this part that matters for playing ${name} (identity, looks, speech, forms of address, relationships and how each person is treated, likes, limits, places and terms). One fact per line, starting with its source: [원작] shown in the work itself, [공식] databook, interview or official profile, [팬덤] fan reading, meme or running joke, even when a wiki states it. Keep exact forms of address and speech habits. At most 30 short lines, the ones that change how the character is played first. Leave out cast lists, sales, merchandise, popularity polls and facts about other people that do not touch ${name}.`,
        'Use only this part. If it has nothing about the character, leave both blocks empty.',
        NO_SHIP_RULE,
        'Write in Korean, except copied lines. Output format (no markdown fences):',
        '<scene>', 'situation: ', 'reaction: ', 'line: ', '</scene>', '(one block per moment)', '<notes>', '- [원작] ...', '</notes>',
    ].join('\n'), 'diet');
}

/** Scenes and notes of one part. A line that is not really in the material is dropped, the behavior stays. */
function parseSourceRead(raw, part) {
    const text = String(raw || '');
    const pool = quoteKey(part);
    const scenes = [];
    for (const [, body] of text.matchAll(/<scene>([\s\S]*?)(?:<\/scene>|(?=<scene>|<notes>)|$)/gi)) {
        const get = (k) => (body.match(new RegExp(`^[ \\t]*${k}[ \\t]*[:：][ \\t]*(.*)$`, 'im'))?.[1] || '').trim();
        const line = get('line').replace(/^["“「『]+|["”」』]+$/g, '').trim();
        const key = quoteKey(line);
        const s = { situation: truncate(get('situation'), 400), reaction: truncate(get('reaction'), 400), line: key.length >= 2 && pool.includes(key) ? truncate(line, 300) : '' };
        if (s.situation && (s.reaction || s.line)) scenes.push(s);
    }
    return { scenes, notes: tagLines(text, 'notes') };
}

const sceneText = (s) => [s.situation, s.reaction, s.line ? `"${s.line}"` : ''].filter(Boolean).join(' → ');

/** Reads every part not read before and saves after each one, so a stopped or failed run goes on where it was. */
async function readSource(char, ref, onStep) {
    const parts = splitSource(ref);
    const keys = parts.map(p => readKey(char.name, p));
    let have = (await loadCharData(char)).sourceRead || {};
    const queue = parts.map((part, i) => [i, part]).filter(([i]) => !have[keys[i]]);
    if (!queue.length) return keys.map(k => have[k]).filter(Boolean);
    let saving = Promise.resolve();
    let bad = false;
    const readOne = async (i, part) => {
        if (stopRequested) throw new Error('중단됨');
        onStep?.(i, parts.length);
        const raw = await requestTagged({
            system: sourceReadSystem(char.name, parts.length),
            prompt: `[Character: ${char.name}]\n\n[Source material — part ${i + 1} of ${parts.length}]\n${part}\n\nNow write the scenes and the notes.`,
            maxTokens: 7000, lastTag: 'notes', label: `📖 원작 자료 읽는 중 (${i + 1}/${parts.length})…`,
        });
        if (stopRequested) throw new Error('중단됨');
        if (!/<(?:scene|notes)>/i.test(raw)) throw new Error('원작 자료를 읽은 결과가 비어 있어요. 다시 시도하면 읽은 데까지는 건너뛰어요');
        saving = saving.then(async () => { // one save at a time: each adds its part to what is stored
            const cd = await loadCharData(char);
            have = { ...(cd.sourceRead || {}), [keys[i]]: parseSourceRead(raw, part) };
            cd.sourceRead = Object.fromEntries(Object.entries(have).filter(([k]) => keys.includes(k))); // parts of older material go
            await saveCharData(char, cd, { hand: ['sourceRead'] });
        });
        await saving;
    };
    // v4.32.0: up to three parts at the same time; after a failure no new part is started, but the ones under way are kept
    const worker = async () => {
        while (queue.length && !bad) {
            const [i, part] = queue.shift();
            try { await readOne(i, part); } catch (e) { bad = true; throw e; }
        }
    };
    const count = () => `📖 원작 자료 읽는 중 ${parts.filter((_, i) => have[keys[i]]).length}/${parts.length}`;
    const failed = (await together(count, Array.from({ length: Math.min(3, queue.length) }, () => worker))).find(x => x.e);
    if (failed) throw failed.e;
    return keys.map(k => have[k]).filter(Boolean);
}

/** All parts together: scenes without doubles, evenly from every part, and the notes. */
function mergeReadings(readings) {
    const seen = new Set();
    const lists = arr(readings).map(r => arr(r.scenes).filter(s => {
        const k = quoteKey(s.line) || quoteKey(s.situation);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
    }));
    const each = Math.max(4, Math.ceil(SCENES_KEEP / Math.max(1, lists.length)));
    return { scenes: lists.flatMap(l => l.slice(0, each)), notes: [...new Set(arr(readings).flatMap(r => arr(r.notes)))] };
}

/** The scene numbers the fact sheet picked; without a usable answer, scenes spread over the whole material. */
function pickedScenes(raw, count, spread = true) {
    const nums = [...new Set((pickTag(raw, 'pick').match(/\d+/g) || []).map(Number))].filter(n => n >= 1 && n <= count).slice(0, SCENES_PICK);
    if (nums.length || !spread) return new Set(nums);
    const n = Math.min(count, SCENES_PICK);
    return new Set(Array.from({ length: n }, (_, i) => Math.floor(i * count / n) + 1));
}

/** Scenes as fact-sheet rows, so ticking, editing, the reviewer and the lorebook treat them like any other line. */
function sceneRows(scenes, picked, firstId) {
    return arr(scenes).map((s, i) => ({ id: firstId + i, sec: SCENE_SEC, src: 'canon', known: false, scene: true, text: sceneText(s), on: picked.has(i + 1) }));
}
