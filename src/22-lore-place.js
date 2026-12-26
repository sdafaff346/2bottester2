// ---------------------------------------------------------------------------
// 로어북 위치·상시·순서·깊이 추천 (v4.33.0). The AI only says what an entry IS; this table turns that into settings, so the
// same kind of entry always gets the same place. Follows the SillyTavern World Info documentation: text nearer the end of
// the prompt acts more strongly, a larger order comes later and is kept first when the budget runs out, depth 0 is the bottom.
// ---------------------------------------------------------------------------

const LORE_POS = ['캐릭터 설정 앞', '캐릭터 설정 뒤', '작가 노트 위', '작가 노트 아래', '채팅 속 (깊이)', '예시 대화 앞', '예시 대화 뒤', '아웃렛'];
const LORE_AT_DEPTH = 4;
const LORE_KINDS = {
    world: { label: '세계관 규칙', position: 0, order: 100, why: '배경이 되는 규칙이라 캐릭터 설정보다 먼저 읽게 해요' },
    term: { label: '용어·조직', position: 0, order: 90, why: '알아 두면 되는 배경이라 캐릭터 설정 앞이면 충분해요' },
    place: { label: '장소', position: 1, order: 90, why: '캐릭터를 읽은 다음 참고할 정보예요' },
    object: { label: '물건', position: 1, order: 90, why: '캐릭터를 읽은 다음 참고할 정보예요' },
    past: { label: '지난 일', position: 1, order: 95, why: '캐릭터를 읽은 다음 참고할 정보예요' },
    person: { label: '인물', position: 1, order: 100, why: '장소나 물건보다 답장에 더 영향을 줘야 해서 뒤에 둬요' },
    relation: { label: '관계', position: 1, order: 110, why: '대하는 태도를 정하는 내용이라 인물 정보보다 뒤에 둬요' },
    scene: { label: '상황별 행동', position: 4, order: 100, depth: 4, why: '지금 장면의 행동을 정하는 내용이라 최근 대화 가까이에 둬요' },
    speech: { label: '말투·호칭', position: 4, order: 110, depth: 4, why: '답장 말투에 바로 드러나야 해서 최근 대화 가까이에 둬요' },
    state: { label: '지금 상태', position: 4, order: 120, depth: 2, why: '지금 꼭 지켜야 하는 내용이라 가장 가까이에 둬요' },
};
const LORE_KIND_RULE = '<kind> — what the entry is about; the extension places it by this. One of: world (a rule of the setting) | term (organization, ability, special word) | place | object | past (something that already happened) | person | relation (how two people stand to each other now) | scene (how {{char}} acts in a certain situation) | speech (how {{char}} talks or addresses someone) | state (a condition that holds right now).';

const loreKindOf = (text) => (String(text || '').toLowerCase().match(/world|term|place|object|past|person|relation|scene|speech|state/) || [''])[0];

/** The settings an entry has now, with SillyTavern's defaults filled in. */
function placeNow(e) {
    const num = (v, d) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
    return { constant: !!e?.constant, position: num(e?.position, 0), order: num(e?.order, 100), depth: num(e?.depth, 4), whole: e?.matchWholeWords ?? null };
}

/** Recommended settings. `now` = the entry already exists: what the creator set on purpose is kept. */
function placeFor(kind, constant, now = null) {
    const k = LORE_KINDS[kind];
    if (!k) return { ...(now || { position: 0, order: 100, depth: 4, whole: false }), constant };
    const rec = { constant, position: k.position, order: k.order, depth: k.depth ?? now?.depth ?? 4, whole: now ? now.whole : false };
    if (!now) return rec;
    if (![0, 1, LORE_AT_DEPTH].includes(now.position)) return { ...now, constant }; // author's note, examples, outlet: a deliberate choice
    if (now.position === rec.position) {
        if (now.order !== 100) rec.order = now.order;
        if (rec.position === LORE_AT_DEPTH && now.depth <= 4) rec.depth = now.depth;
    }
    return rec;
}

const samePlace = (a, b) => !a || !b || (a.constant === b.constant && a.position === b.position && a.order === b.order && a.whole === b.whole && (a.position !== LORE_AT_DEPTH || a.depth === b.depth));
const placeText = (p) => [p.constant ? '상시' : '키워드', LORE_POS[p.position] || '알 수 없는 위치', p.position === LORE_AT_DEPTH ? `깊이 ${p.depth}` : '', `순서 ${p.order}`, p.whole ? '낱말 전체 일치 켬' : ''].filter(Boolean).join(' · ');

/** Sentences of an entry that the Description already says, word for word or nearly. */
function descDupRows(text, desc) {
    const char = getCurrentCharacter();
    const other = desc ?? (char ? loreDescNow(char).text : '');
    return other ? findDuplicates(String(text || ''), other, char?.name).filter(r => r.how !== 'contained' && dupTicked(r)) : [];
}

const descDupNotes = (rows) => arr(rows).slice(0, 3).map(r => `Description에 이미 있는 말이에요: “${escapeHtml(truncate(r.text, 90))}”`);

/** "Match whole words" looks for spaces around a word: Korean particles, Japanese and Chinese have none there. */
const wholeWordsHurt = (keys) => arr(keys).some(k => k[0] !== '/' && !/\s/.test(k) && /[가-힣぀-ヿ㐀-鿿]/.test(k));

function placeWrite(e, p) {
    if (p.position === LORE_AT_DEPTH && e.position !== LORE_AT_DEPTH) e.role = e.role ?? 0;
    Object.assign(e, { constant: p.constant, position: p.position, order: p.order, depth: p.depth, matchWholeWords: p.whole });
}

/** Undo / redo from 적용 기록: only settings that are still as we left them; anything changed by hand since stays. */
function placeFlip(e, from, to) {
    const now = placeNow(e);
    const next = { ...now };
    for (const f of Object.keys(now)) if (from[f] !== to[f] && now[f] === from[f]) next[f] = to[f];
    placeWrite(e, next);
}

/** The settings of one entry, editable. rec = recommendation, was = what the lorebook has now (existing entries). */
function placeHtml(p, { kind = '', rec = null, was = null, readonly = false } = {}) {
    const off = readonly ? ' disabled' : '';
    const k = LORE_KINDS[kind];
    const free = LORE_POS.map((l, i) => [i, l]).filter(([i]) => i !== 7 || p.position === 7);
    return `<div class="bt-place-row">
            ${was ? `<label class="bt-dir-f"><span>켜지는 방식</span><select class="bt-input" data-act="pconst"${off}><option value="">🟢 키워드</option><option value="1"${p.constant ? ' selected' : ''}>🔵 상시</option></select></label>` : ''}
            <label class="bt-dir-f"><span>위치</span><select class="bt-input" data-act="pos"${off}>${free.map(([i, l]) => `<option value="${i}"${i === p.position ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
            ${p.position === LORE_AT_DEPTH ? `<label class="bt-dir-f"><span>깊이</span><input type="number" class="bt-input" data-act="depth" min="0" max="999" inputmode="numeric" value="${p.depth}"${off}></label>` : ''}
            <label class="bt-dir-f"><span>순서</span><input type="number" class="bt-input" data-act="order" min="0" max="9999" inputmode="numeric" value="${p.order}"${off}></label>
        </div>
        ${was && !samePlace(was, p) ? `<p class="bt-note">${readonly ? '바꾸기 전' : '지금'}: ${placeText(was)}<br><b>${readonly ? '바꾼 뒤' : '바꾸면'}: ${placeText(p)}</b></p>` : ''}
        ${k && rec ? `<p class="bt-note">${k.label}: ${k.why}${samePlace(rec, { ...p, constant: rec.constant }) ? '' : ` (추천: ${placeText(rec)})`}</p>` : ''}
        ${was && was.whole !== p.whole ? `<p class="bt-note">“낱말 전체 일치”를 ${readonly ? '껐어요' : '꺼요'}. 켜져 있으면 조사가 붙은 한국어와 일본어·중국어 키워드가 안 켜져요.</p>` : ''}
        ${readonly || !rec ? '' : `<div class="bt-place-btns">${samePlace(rec, was ? p : { ...p, constant: rec.constant }) ? '' : '<button type="button" class="bt-btn bt-btn-sm" data-act="prec"><span>추천대로</span></button>'}${was && !samePlace(was, p) ? '<button type="button" class="bt-btn bt-btn-sm" data-act="pwas"><span>지금 설정 그대로 두기</span></button>' : ''}</div>`}`;
}

/** Handles a change inside placeHtml. Returns the new settings, or null when the event was something else. */
function placeEdit(p, t) {
    const int = (d, max) => { const n = Math.round(Number(t.value)); return t.value !== '' && Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : d; };
    if (t.dataset.act === 'pos') return { ...p, position: int(p.position, 7) };
    if (t.dataset.act === 'depth') return { ...p, depth: int(p.depth, 999) };
    if (t.dataset.act === 'order') return { ...p, order: int(p.order, 9999) };
    if (t.dataset.act === 'pconst') return { ...p, constant: !!t.value };
    return null;
}
