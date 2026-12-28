// ---------------------------------------------------------------------------
// {{user}} 이야기는 시킨 것만 (v4.35.0): card and lorebook text says nothing about {{user}} unless the creator wrote about
// {{user}} themself. The writer is told so, and what it writes anyway is turned into "the other person" or taken out here.
// ---------------------------------------------------------------------------

const USER_WORD = /\{\{user\}\}|유저|사용자|페르소나|드림주|\b(?:user|persona)\b/i;

/** What the creator typed by hand about {{user}} counts; what an AI wrote (readings, fact sheet, profiles) does not. */
function userAsked(cd, req = '') {
    const mine = arr(cd?.buildFacts?.rows).filter(r => r.src === 'mine' && r.on).map(r => r.text);
    return USER_WORD.test([req, cd?.caehBase, cd?.caehCaution, cd?.authorNote, ...mine].map(x => String(x || '')).join('\n'));
}

const USER_OFF_RULE = '{{user}} STAYS OUT, final word over every other rule: the creator gave no instruction about {{user}}. The card text you write has no line about {{user}} and never uses that macro: no relationship, shared past, first meeting, feelings, nickname, attitude or scene with them, and no stand-in for them. How {{char}} treats people is written about people in general ("strangers", "someone who cries in front of them") or about named characters of the work.';
const USER_ON_RULE = '{{user}}: the creator wrote something about {{user}}. Use exactly that and add nothing of your own about {{user}}: no further relationship, past, feelings, nickname or attitude.';
/** For edits in a card that is already there. */
const USER_EDIT_RULE = '{{user}} IN CARD TEXT: lines about {{user}} that are already in the card stay as they are. Do not add a new sentence, condition or example about {{user}} unless the creator\'s own direction or the task itself asks for text about {{user}}; write how {{char}} treats people in general or named characters instead.';

/** Our own writing rules without {{user}} in them, so they do not ask for what USER_OFF_RULE forbids. */
const withoutUser = (text) => String(text || '').replace(/\{\{user\}\}/g, 'the other person');

/** The rules of a writing job: as they are when the creator asked for {{user}}, otherwise without {{user}}. */
function userRules(off, text, { asked = true } = {}) {
    if (off) return `${withoutUser(text)}\n${USER_OFF_RULE}`;
    return `${text}\n${asked ? USER_ON_RULE : `OUTSIDE THE NSFW SECTION: ${USER_OFF_RULE}`}`;
}

/**
 * Finished text without {{user}}. A sentence that decides who {{user}} is goes; in any other, {{user}} becomes "the other person",
 * so the behavior stays. → { text, n } (n = sentences changed)
 */
function userOutOfText(text) {
    let n = 0;
    const U = '\\{\\{user\\}\\}';
    const defines = new RegExp(`^[\\s\\-*•>]*(?:\\*\\*[^*\\n]+\\*\\*:?\\s*)?${U}(?:'s)?\\s+(?:is|was|are|were|has|have|had|and)\\b|\\{\\{char\\}\\}(?:'s)?\\s+and\\s+${U}|${U}\\s+and\\s+\\{\\{char\\}\\}|\\b(?:relationship|history|past|met|married|dating|engaged)\\b[^.!?\\n]{0,40}${U}|${U}(?:'s)?\\s+(?:childhood|old|best|former|ex-?|boyfriend|girlfriend|lover|husband|wife|spouse|fianc|friend|sibling|brother|sister|classmate|coworker|colleague|teammate|partner|boss)|${U}(?:은|는|이|가|의|과|와)\\s[^.!?\\n]*(?:사이|관계|친구|연인|동료|가족)|(?:사이|관계|친구|연인|동료)[^.!?\\n]{0,20}${U}`, 'i');
    const lines = String(text || '').split('\n');
    const kept = lines.map(line => {
        if (!/\{\{user\}\}/i.test(line)) return line;
        const lead = /^[\s\-*•>#]*/.exec(line)[0];
        const parts = line.slice(lead.length).split(/(?<=[.!?。！？]["”」』)]?)\s+/);
        const out = parts.map(p => {
            if (!/\{\{user\}\}/i.test(p)) return p;
            n++;
            if (!/#/.test(lead) && defines.test(p)) return '';
            return p.replace(/"[^"\n]*"|“[^”\n]*”|「[^」\n]*」|『[^』\n]*』/g, q => q.replace(/\s*[,，、]\s*\{\{user\}\}(?=\s*[.!?…,"”」』])/gi, '').replace(/(["“「『])\{\{user\}\}\s*[,，、!！.…~]*\s*(?=[^"”」』])/gi, '$1').replace(/\{\{user\}\}/gi, '…'))
                .replace(/^\{\{user\}\}(?=[^가-힣]|$)/i, 'The other person')
                .replace(/\{\{user\}\}(?=[가-힣])/gi, '상대').replace(/\{\{user\}\}/gi, 'the other person');
        }).filter(Boolean);
        return out.length ? lead + out.join(' ') : null;
    });
    if (!n) return { text: String(text || ''), n };
    // a heading whose lines all went has nothing left to say
    const done = [];
    kept.forEach((line, i) => {
        if (line === null) return;
        if (/^\s*#{1,6}\s/.test(line)) {
            const next = lines.findIndex((l, j) => j > i && /^\s*#{1,6}\s/.test(l));
            const body = kept.slice(i + 1, next < 0 ? kept.length : next);
            if (body.some(l => l === null) && !body.some(l => l && l.trim())) return;
        }
        done.push(line);
    });
    return { text: done.join('\n').replace(/\n{3,}/g, '\n\n').trim(), n };
}

/** An edit may keep {{user}} where the old sentence had it; a new mention goes. */
const editUserOut = (after, before, asked) => (asked || !/\{\{user\}\}/i.test(after) || /\{\{user\}\}/i.test(String(before || '')) ? after : userOutOfText(after).text);
