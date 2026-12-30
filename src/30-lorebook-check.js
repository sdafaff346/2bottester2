// ---------------------------------------------------------------------------
// Lorebook check (로어북 검사): every lorebook linked to this character/chat
// ---------------------------------------------------------------------------

const BOOK_KIND = {
    char: { label: '캐릭터 기본', order: 0 },
    extra: { label: '캐릭터 추가', order: 1 },
    chat: { label: '이 채팅 전용', order: 2 },
    persona: { label: '페르소나', order: 3 },
    manual: { label: '직접 추가', order: 4 },
    global: { label: '전역', order: 5 },
    embedded: { label: '카드 내장', order: 6 },
};

let loreCheckCache = null; // { books, entries, findings, sim, ai }

async function worldInfoModule() {
    try { return await import('../../../world-info.js'); } catch { return null; }
}

/** Every lorebook that can fire in this chat, with where it is linked from. */
async function getLinkedBooks(char) {
    const wi = await worldInfoModule();
    const c = ctx();
    const out = [];
    const diag = [];
    const push = (name, kind) => { if (name && typeof name === 'string' && !out.some(b => b.name === name)) out.push({ name, kind }); };
    const primary = await resolveCharWorld(char);
    diag.push(`캐릭터 기본: ${primary || '없음'}`);
    push(primary, 'char');
    const file = String(char?.avatar || '').replace(/\.[^.]+$/, '');
    const charLore = wi?.world_info?.charLore || c.worldInfo?.charLore || [];
    const extra = charLore.find(x => x?.name === file)?.extraBooks || [];
    diag.push(`캐릭터 추가: ${extra.length ? extra.join(', ') : '없음'}${wi ? '' : ' (확인 못 함)'}`);
    for (const name of extra) push(name, 'extra');
    const chatBook = c.chatMetadata?.[wi?.METADATA_KEY || 'world_info'];
    diag.push(`채팅 전용: ${chatBook || '없음'}`);
    push(chatBook, 'chat');
    const persona = c.powerUserSettings?.persona_description_lorebook;
    if (persona) { diag.push(`페르소나: ${persona}`); push(persona, 'persona'); }
    let globals = Array.isArray(wi?.selected_world_info) ? wi.selected_world_info : null;
    if (!globals) globals = [...document.querySelectorAll('#world_info option:checked')].map(o => (o.textContent || '').trim()).filter(Boolean);
    diag.push(`전역: ${globals.length ? globals.join(', ') : '없음'}`);
    for (const name of globals) push(name, 'global');
    try {
        const cd = await loadCharData(char);
        for (const name of cd.manualBooks || []) push(name, 'manual');
        if (arr(cd.manualBooks).length) diag.push(`직접 추가: ${cd.manualBooks.join(', ')}`);
    } catch { /* ignore */ }
    const embedded = char?.data?.character_book?.entries || [];
    if (embedded.length && !primary) {
        out.push({ name: char?.data?.character_book?.name || '카드 내장 로어북', kind: 'embedded', readonly: true });
        diag.push(`카드 내장: ${embedded.length}개 항목 (연결 안 됨)`);
    }
    out.diag = diag;
    return out;
}

function wiGlobals(wi) {
    return {
        depth: Number(wi?.world_info_depth ?? 2) || 2,
        wholeWords: !!wi?.world_info_match_whole_words,
        caseSensitive: !!wi?.world_info_case_sensitive,
        recursive: !!wi?.world_info_recursive,
    };
}

const HANGUL_RE = /[가-힯]/;

function parseRegexKey(k) {
    const m = String(k).match(/^\/([\s\S]+)\/([a-z]*)$/i);
    if (!m) return null;
    try { return { re: new RegExp(m[1], m[2]) }; } catch (e) { return { error: e.message }; }
}

/** Mirrors SillyTavern's keyword matching closely enough to predict what fires. */
function keyMatches(key, text, { wholeWords, caseSensitive }) {
    const k = String(key || '').trim();
    if (!k) return false;
    const rx = parseRegexKey(k);
    if (rx) return !!rx.re && rx.re.test(text);
    const hay = caseSensitive ? text : text.toLowerCase();
    const needle = caseSensitive ? k : k.toLowerCase();
    if (!wholeWords || needle.includes(' ')) return hay.includes(needle);
    const esc = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|\\W)(${esc})(?:$|\\W)`, caseSensitive ? '' : 'i').test(hay);
}

function entryFires(e, text, g) {
    if (e.disable) return false;
    if (e.constant) return true;
    const opt = { wholeWords: e.matchWholeWords ?? g.wholeWords, caseSensitive: e.caseSensitive ?? g.caseSensitive };
    const primary = arr(e.key).some(k => keyMatches(k, text, opt));
    if (!primary) return false;
    const sec = arr(e.keysecondary).filter(Boolean);
    if (!e.selective || !sec.length) return true;
    const hits = sec.map(k => keyMatches(k, text, opt));
    switch (Number(e.selectiveLogic) || 0) {
        case 1: return !hits.every(Boolean); // NOT ALL
        case 2: return !hits.some(Boolean);  // NOT ANY
        case 3: return hits.every(Boolean);  // AND ALL
        default: return hits.some(Boolean);  // AND ANY
    }
}

async function collectLoreForCheck(char) {
    const books = await getLinkedBooks(char);
    const diag = books.diag || [];
    const entries = [];
    for (const b of books) {
        try {
            const list = b.kind === 'embedded'
                ? arr(char?.data?.character_book?.entries).map((e, i) => ({
                    uid: e.id ?? i, key: e.keys || [], keysecondary: e.secondary_keys || [], content: e.content || '',
                    comment: e.comment || e.name || '', constant: !!e.constant, disable: e.enabled === false,
                    selective: !!e.selective, position: e.position, order: e.insertion_order,
                }))
                : Object.values((await loadWorld(b.name))?.entries || {});
            b.count = list.length;
            for (const e of list) {
                entries.push({
                    ...e,
                    book: b.name, bookKind: b.kind,
                    name: e.comment || arr(e.key).slice(0, 3).join(', ') || `#${e.uid}`,
                    key: arr(e.key).map(String).filter(x => x.trim()),
                    keysecondary: arr(e.keysecondary).map(String).filter(x => x.trim()),
                    content: String(e.content || ''),
                    tokens: e.disable ? 0 : await countTokens(String(e.content || '')),
                });
            }
        } catch (err) {
            b.error = err.message;
        }
    }
    books.sort((a, b) => BOOK_KIND[a.kind].order - BOOK_KIND[b.kind].order);
    return { books, entries, diag };
}

function lintLore({ books, entries }, char, g, chatText, chatIsKorean) {
    const findings = [];
    const add = (severity, category, title, detail, examples = []) => findings.push({ severity, category, title, detail, examples });
    const label = (e) => `${e.name}${books.length > 1 ? ` · ${e.book}` : ''}`;
    const active = entries.filter(e => !e.disable);

    if (!books.length) {
        add('low', '연결', '연결된 로어북을 찾지 못했어요', '아래 “찾아본 곳”에서 어디가 비어 있는지 확인해 보세요. 연결했는데도 안 보이면 “검사할 로어북 직접 추가”에서 골라 주세요.');
        return findings;
    }
    if (books.some(b => b.kind === 'embedded')) add('medium', '연결', '카드 내장 로어북은 아직 롤플에 들어가지 않아요', '내장 로어북은 가져오기 전에는 쓰이지 않아요. 캐릭터 편집 화면의 🌐 버튼으로 가져와 연결하세요. 검사는 그대로 해 드려요(고치기 버튼은 가져온 뒤에 써요).');
    for (const b of books.filter(x => x.error)) add('high', '연결', `“${b.name}” 로어북을 불러오지 못했어요`, `파일이 지워졌거나 이름이 바뀌었을 수 있어요. (${b.error})`);

    const never = active.filter(e => !e.constant && !e.key.length && !e.vectorized);
    if (never.length) add('high', '발동 안 됨', `절대 켜지지 않는 항목이 ${never.length}개 있어요`, '상시도 아니고 키워드도 없어서 롤플에 한 번도 들어가지 않아요. 키워드를 넣거나 상시로 바꾸세요.', never.slice(0, 6).map(label));

    const empty = active.filter(e => !e.content.trim());
    if (empty.length) add('medium', '내용', `내용이 빈 항목이 ${empty.length}개 있어요`, '켜져도 아무것도 들어가지 않아요. 지우거나 내용을 채우세요.', empty.slice(0, 6).map(label));

    const badRegex = active.flatMap(e => e.key.concat(e.keysecondary).map(k => ({ e, k, r: parseRegexKey(k) })).filter(x => x.r?.error));
    if (badRegex.length) add('high', '키워드', `정규식 키워드가 잘못 써져 있어요 (${badRegex.length}개)`, '정규식 문법이 틀리면 그 키워드는 아예 동작하지 않아요.', badRegex.slice(0, 5).map(x => `${label(x.e)}: ${x.k}`));

    const commonKeys = new Set(['나', '너', '그', '그녀', '우리', '사람', '말', '것', '오늘', 'the', 'a', 'i', 'you', 'he', 'she', 'it', 'and', 'is', '私', '俺', '僕', 'の', 'は', 'が']);
    const weak = active.flatMap(e => e.key.filter(k => !parseRegexKey(k) && (k.trim().length <= 1 || commonKeys.has(k.trim().toLowerCase()))).map(k => `${label(e)}: “${k}”`));
    if (weak.length) add('medium', '키워드', `너무 흔한 키워드가 있어요 (${weak.length}개)`, '한 글자나 흔한 단어가 키워드면 거의 매번 켜져서 상시 항목처럼 토큰을 먹어요.', weak.slice(0, 6));

    const names = [char?.name, ctx().name2, ctx().name1].filter(Boolean).flatMap(n => [n, ...String(n).split(/\s+/)]).map(x => x.trim().toLowerCase()).filter(x => x.length >= 2);
    const nameKeyed = active.filter(e => !e.constant && e.key.some(k => names.includes(k.trim().toLowerCase())));
    if (nameKeyed.length) add('medium', '키워드', `캐릭터·유저 이름이 키워드인 항목이 ${nameKeyed.length}개 있어요`, '이름은 거의 매 턴 나와서 사실상 상시 항목이 돼요. 정말 늘 필요하면 상시로 두고, 아니면 그 항목만의 단어(장소·사건·물건 이름)를 키워드로 쓰세요.', nameKeyed.slice(0, 6).map(label));

    if (chatIsKorean) {
        const noKo = active.filter(e => !e.constant && e.key.length && !e.key.some(k => HANGUL_RE.test(k) || parseRegexKey(k)));
        if (noKo.length) add('medium', '키워드', `한국어로 롤플하는데 한국어 키워드가 없는 항목이 ${noKo.length}개 있어요`, '키워드가 일본어·영어로만 돼 있으면 한국어 채팅에서는 안 켜져요. 한국어 이름·별명도 키워드에 넣으세요.', noKo.slice(0, 6).map(e => `${label(e)} (${e.key.slice(0, 3).join(', ')})`));
    }

    const keyMap = new Map();
    for (const e of active) for (const k of e.key) { const kk = k.trim().toLowerCase(); keyMap.set(kk, [...(keyMap.get(kk) || []), label(e)]); }
    const dup = [...keyMap.entries()].filter(([, v]) => v.length > 1);
    if (dup.length) add('low', '키워드', `여러 항목이 같은 키워드를 써요 (${dup.length}개)`, '같은 키워드에 여러 항목이 한꺼번에 켜져서 토큰이 튈 수 있어요. 의도한 게 아니면 정리하세요.', dup.slice(0, 5).map(([k, v]) => `“${k}” → ${v.join(', ')}`));

    const constTok = active.filter(e => e.constant).reduce((a, e) => a + e.tokens, 0);
    if (constTok > 1500) add('medium', '토큰', `상시 항목이 매 턴 ${constTok.toLocaleString()} 토큰을 써요`, '상시 항목은 카드 본문처럼 매번 들어가요. 늘 필요한 것만 상시로 두고 나머지는 키워드 항목으로 바꾸세요.', active.filter(e => e.constant).sort((a, b) => b.tokens - a.tokens).slice(0, 5).map(e => `${label(e)} (${e.tokens})`));
    const big = active.filter(e => e.tokens > 600);
    if (big.length) add('low', '토큰', `아주 긴 항목이 ${big.length}개 있어요`, '켜질 때마다 토큰이 크게 늘어요. 주제별로 쪼개면 필요한 부분만 들어가요.', big.slice(0, 5).map(e => `${label(e)} (${e.tokens} 토큰)`));

    const rare = active.filter(e => e.useProbability !== false && Number(e.probability ?? 100) < 100 && Number(e.probability) !== 0);
    if (rare.length) add('low', '설정', `확률이 100%가 아닌 항목이 ${rare.length}개 있어요`, '키워드가 나와도 가끔만 들어가요. 의도한 게 아니면 확률을 100으로 바꾸세요.', rare.slice(0, 5).map(e => `${label(e)} (${e.probability}%)`));

    // overlap with the card → paid twice (Description/Personality are sent every turn)
    const cardText = [rawCardValue(char, 'description'), rawCardValue(char, 'personality')].filter(x => x.trim()).join('\n');
    const loreDup = cardText ? active.map(e => ({ e, rows: findDuplicates(e.content, cardText, char?.name).filter(r => r.how !== 'contained') })).filter(x => x.rows.length) : [];
    if (loreDup.length) {
        const n = loreDup.reduce((a, x) => a + x.rows.length, 0);
        add(loreDup.some(x => x.e.constant) ? 'medium' : 'low', '중복', `Description·Personality와 겹치는 문장이 로어북 ${loreDup.length}개 항목에 ${n}개 있어요`,
            '카드 본문은 매 턴 들어가서, 같은 문장이 로어북에도 있으면 그 항목이 켜질 때마다 두 번 들어가요(상시 항목이면 매 턴). 도구 → 중복 정리에서 “로어북에서 지우기”를 고르면 체크해서 한 번에 뺄 수 있어요.',
            loreDup.flatMap(x => x.rows.slice(0, 2).map(r => `[${label(x.e)}] ${truncate(r.text, 90)}`)).slice(0, 6));
    }
    const pairDup = [];
    for (let j = 1; j < active.length; j++) {
        for (let i = 0; i < j; i++) {
            const rows = findDuplicates(active[j].content, active[i].content, char?.name).filter(r => r.how !== 'contained');
            if (rows.length) pairDup.push({ a: active[i], b: active[j], rows });
        }
    }
    if (pairDup.length) add('low', '중복', `로어북 항목끼리 겹치는 문장이 ${pairDup.reduce((a, x) => a + x.rows.length, 0)}개 있어요`,
        '두 항목이 같이 켜지면 같은 내용이 두 번 들어가요. 도구 → 중복 정리에서 “로어북 항목끼리”로 정리할 수 있어요.',
        pairDup.slice(0, 5).map(x => `${label(x.a)} ↔ ${label(x.b)}: ${truncate(x.rows[0].text, 70)}`));

    // recursion chains: an entry whose content contains other entries' keys pulls them in too
    if (g.recursive) {
        const pulls = active.filter(e => !e.preventRecursion).map(e => ({ e, n: active.filter(o => o !== e && !o.constant && !o.excludeRecursion && o.key.some(k => keyMatches(k, e.content, { wholeWords: false, caseSensitive: false }))).length }))
            .filter(x => x.n >= 3).sort((a, b) => b.n - a.n);
        if (pulls.length) add('low', '재귀', `다른 항목을 줄줄이 불러오는 항목이 ${pulls.length}개 있어요`, '내용 안에 다른 항목의 키워드가 있으면 그 항목도 같이 켜져요(재귀). 의도한 게 아니면 “재귀 방지”를 켜세요.', pulls.slice(0, 5).map(x => `${label(x.e)} → ${x.n}개`));
    }

    if (chatText) {
        const silent = active.filter(e => !e.constant && e.key.length && !entryFires({ ...e, selective: false }, chatText, g));
        if (silent.length && silent.length < active.length) add('low', '발동 안 됨', `이 채팅 전체에서 한 번도 안 켜진 항목이 ${silent.length}개 있어요`, '아직 그 이야기가 안 나왔을 수도 있지만, 실제로 쓰는 호칭·표기와 키워드가 다르면 계속 안 켜져요. 키워드를 확인해 보세요.', silent.slice(0, 6).map(e => `${label(e)} (${e.key.slice(0, 3).join(', ')})`));
    }

    // settings that keep an entry out of the prompt (SillyTavern World Info documentation)
    const never0 = active.filter(e => e.useProbability !== false && e.probability !== undefined && e.probability !== null && Number(e.probability) === 0);
    if (never0.length) add('high', '발동 안 됨', `확률이 0%라서 절대 안 켜지는 항목이 ${never0.length}개 있어요`, '키워드가 나와도 들어가지 않아요. 확률을 100으로 바꾸세요.', never0.slice(0, 5).map(label));
    const outlet = active.filter(e => e.position === 7 && !String(e.outletName || '').trim());
    if (outlet.length) add('high', '발동 안 됨', `이름 없는 아웃렛 항목이 ${outlet.length}개 있어요`, '아웃렛 이름이 없으면 켜져도 프롬프트에 안 들어가요. 이름을 적거나 위치를 바꾸세요.', outlet.slice(0, 5).map(label));
    const whole = active.filter(e => !e.constant && (e.matchWholeWords ?? g.wholeWords) && wholeWordsHurt(e.key));
    if (whole.length) add('high', '키워드', `“낱말 전체 일치” 때문에 잘 안 켜지는 항목이 ${whole.length}개 있어요`, '조사가 붙는 한국어와 띄어쓰기가 없는 일본어·중국어 키워드는 이 설정을 끄는 게 좋아요. 봇 만들기 → “기존 로어북 맞추기”가 끄자고 제안해 줘요.', whole.slice(0, 5).map(label));

    const order = { high: 0, medium: 1, low: 2 };
    return findings.sort((a, b) => order[a.severity] - order[b.severity]);
}

function isReadonlyBook(name) {
    return !!loreCheckCache?.books?.find(b => b.name === name && b.readonly);
}

async function runLoreCheck() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    try {
        const wi = await worldInfoModule();
        const g = wiGlobals(wi);
        const data = await collectLoreForCheck(char);
        if (!isOpenChar(char)) return; // another character was opened meanwhile
        const msgs = ctx().chat.filter(m => m && !m.is_system && typeof m.mes === 'string');
        const chatText = msgs.map(m => m.mes).join('\n');
        const hangul = (chatText.match(/[가-힯]/g) || []).length;
        const chatIsKorean = msgs.length >= 2 && hangul > chatText.length * 0.15;
        const findings = lintLore(data, char, g, msgs.length >= 4 ? chatText : '', chatIsKorean);
        // what fires right now: constant + keyword hits within each entry's scan depth
        const recent = (d) => msgs.slice(-d).map(m => m.mes).join('\n');
        const now = data.entries.filter(e => !e.disable && entryFires(e, recent(Number(e.scanDepth) || g.depth), g));
        loreCheckCache = { ...data, findings, now, g, time: Date.now(), ...(loreCheckCache?.char === char.avatar ? { ai: loreCheckCache.ai, chatAi: loreCheckCache.chatAi, cardAi: loreCheckCache.cardAi, alias: loreCheckCache.alias } : {}), char: char.avatar };
        renderLoreCheck();
        setStatus(`✅ 로어북 검사 완료 — 로어북 ${data.books.length}개 · 항목 ${data.entries.length}개 · 찾은 문제 ${findings.length}가지`);
        setMinimized(false);
        scrollPanelTo($id('doc_lore'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 로어북 검사 실패: ${e.message}`);
        btError(`로어북 검사 실패: ${e.message}`);
    }
}

// v4.39.0: every AI check of the lorebook used to read the first 60 entries and say nothing about the rest. Now the
// entries go out in groups at the same time, at most four per press, and "이어서" goes on with what is left.
const LORE_ASK_COUNT = 60;
const LORE_ASK_CHARS = 30000;
const LORE_ASK_CALLS = 4;
// characters read of one entry; a longer one may not be replaced as a whole, its end was not read
const LORE_ASK_EACH = 3000;

const LORE_LONG_NOTE = `<p class="bt-note">${LORE_ASK_EACH.toLocaleString()}자가 넘는 항목이라 통째로 바꾸지 않아요. 로어북에서 직접 고쳐 주세요.</p>`;

const loreAskId = (e) => `${e.book}\n${e.uid}`;
const loreEntryRef = (e) => (e ? { book: e.book, uid: e.uid, name: e.name } : null);

/** Groups of entries for one request each, in order and of about the same size. */
function loreAskGroups(entries, each = LORE_ASK_EACH) {
    const pack = (most) => entries.reduce((out, e) => {
        const len = Math.min(String(e.content || '').length, each) + 80;
        const last = out[out.length - 1];
        if (!last || last.list.length >= most || last.size + len > LORE_ASK_CHARS) out.push({ list: [e], size: len });
        else { last.list.push(e); last.size += len; }
        return out;
    }, []);
    const first = pack(LORE_ASK_COUNT);
    return (first.length > 1 ? pack(Math.ceil(entries.length / first.length)) : first).map(x => x.list);
}

/** Entry text for the AI; a cut one says so. */
const loreAskText = (e, each = LORE_ASK_EACH) => (e.content.length > each ? `${e.content.slice(0, each)}\n(only the first ${each} of ${e.content.length} characters are shown; leave "paste" empty for this entry)` : e.content);

/** Which entries this press reads: all, or what an earlier press left. */
const loreAskTodo = (active, old) => (old ? active.filter(e => arr(old.left).includes(loreAskId(e))) : active);

/** Runs the groups. Groups that failed stay in `left`, so nothing is skipped silently. */
async function askLoreGroups(todo, { label, each, ask }) {
    const groups = loreAskGroups(todo, each);
    const now = groups.slice(0, LORE_ASK_CALLS);
    const answers = await together(label, now.map(g => () => ask(g)));
    const parts = now.map((list, i) => ({ list, r: answers[i].v })).filter(x => x.r);
    if (!parts.length) throw answers.find(x => x.e)?.e || new Error('AI 답이 비어 있어요');
    const read = new Set(parts.flatMap(x => x.list));
    return { parts, left: todo.filter(e => !read.has(e)).map(loreAskId), failed: answers.filter(x => x.e).length };
}

/** One score for all groups, weighted by how many entries each one held. */
function loreAskScore(rows) {
    const ok = rows.filter(x => x.n > 0 && x.score !== null && x.score !== undefined && x.score !== '' && Number.isFinite(Number(x.score)));
    const n = ok.reduce((a, x) => a + x.n, 0);
    return n ? Math.round(ok.reduce((a, x) => a + Number(x.score) * x.n, 0) / n) : null;
}

/** The result of an earlier press and the new groups as one result. `lists` are the arrays to join. */
function joinLoreAsk(old, got, lists) {
    const result = { score: loreAskScore([...(old ? [{ n: old.n, score: old.result.score }] : []), ...got.parts.map(x => ({ n: x.list.length, score: x.r.score }))]),
        summary: [old?.result.summary, ...got.parts.map(x => x.r.summary)].map(x => String(x || '').trim()).filter(Boolean).join('\n\n') };
    for (const k of lists) result[k] = [...arr(old?.result[k]), ...got.parts.flatMap(x => arr(x.r[k]))];
    return { time: Date.now(), result, n: (old?.n || 0) + got.parts.reduce((a, x) => a + x.list.length, 0), left: got.left };
}

const loreAskNote = (got) => (got.left.length ? ` · 남은 항목 ${got.left.length}개는 “이어서”로 볼 수 있어요${got.failed ? ` (AI 답 ${got.failed}개 실패)` : ''}` : '');

/** "N개를 봤어요 · 이어서" under a result; nothing when all entries were read. */
function loreMoreHtml(kind, x) {
    const left = arr(x?.left).length;
    if (!left) return '';
    return `<section class="bt-card"><p class="bt-note">항목 ${Number(x.n) + left}개 중 ${Number(x.n)}개를 봤어요. 위 결과는 여기까지의 내용이에요.</p>
        <div class="bt-actions"><button type="button" class="bt-btn bt-btn-primary bt-lore-more" data-kind="${kind}">${ico('forward')}<span>남은 ${left}개 이어서 보기</span></button></div></section>`;
}

/** How many AI calls a check of these entries takes, for the button. */
const loreAskCalls = (entries, each) => { const n = loreAskGroups(entries, each).length; return n > LORE_ASK_CALLS ? `AI ${LORE_ASK_CALLS}번씩 나눠서` : `AI ${Math.max(1, n)}번`; };

async function runLoreAi({ more = false } = {}) {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char || !loreCheckCache?.entries?.length) { toastr.warning('먼저 로어북 검사를 해주세요'); return; }
    const s = getSettings();
    const cd = await loadCharData(char);
    const check = loreCheckCache; // cleared when another character is opened
    const active = check.entries.filter(e => !e.disable);
    const old = more ? check.ai : null;
    const todo = loreAskTodo(active, old);
    if (!todo.length) { toastr.info('더 볼 항목이 없어요'); return; }
    if (running) return; // pressed twice while the lines above were waiting
    running = true;
    updateRunState();
    try {
        const system = [
            'You are an expert SillyTavern lorebook (World Info) designer reviewing the lorebooks linked to a character roleplay bot.',
            'Check each entry for: content that repeats the card\'s Description/Personality (paid twice whenever the entry fires — suggest a paste with the duplicate removed, category 중복), contradictions with the card, the reference material or the creator\'s direction; info-dumps that will be pasted into replies instead of played; vague prohibitions; facts that never matter in a scene; missing trigger keywords (nicknames, short forms, other languages/scripts the chat may use, word stems without particles); entries that should be constant vs keyword; entries to merge or split; and chances to make an entry play better (how to SHOW it in a scene).',
            'Keyword advice: keys should be words people actually type in chat. For Korean/Japanese chats include the forms used there. Never suggest the character\'s or user\'s name alone as a key.',
            funGuard(cd),
            NO_SHIP_RULE,
            'Everything human-readable in natural Korean.',
            pasteLangRule(cd, { keys: true }),
            'Limits: issues ≤ 10, missing ≤ 4. "idx" is the #number of the entry. "paste" = full replacement content for that entry, or empty string if only keys change.',
            'JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            `{"score": <0-100 how well the lorebooks support fun, accurate roleplay>, "summary": "<2-3 sentences>",`,
            ` "issues": [{"idx": 0, "severity": "high"|"medium"|"low", "category": "키워드|내용|중복|모순|구조|토큰|재미", "problem": "", "fix": "", "add_keys": ["..."], "paste": "", ${FUN_IMPACT_DOC}}],`,
            ' "missing": [{"name": "", "keys": ["..."], "content": "<new entry content>", "why": ""}]}',
        ].join('\n');
        const promptOf = (group, list) => [
            `[Character card]\n${truncate(collectCard(char), 6000)}`,
            cd.refText ? `[원작 자료 발췌]\n${gradingRef(cd, char.name, 6000, { text: list })}` : '',
            cd.authorNote ? `[제작자 메모]\n${cd.authorNote}` : '',
            active.length > group.length ? `[The other entries — names only, reviewed separately; never suggest one of them as missing]\n${truncate(active.filter(e => !group.includes(e)).map(e => e.name).join(', '), 4000)}` : '',
            `[Lorebook entries: ${group.length}]\n${list}`,
            'Now output the JSON.',
        ].filter(Boolean).join('\n\n');
        const got = await askLoreGroups(todo, { label: '📚 로어북 내용 점검 중…', ask: async (group) => {
            const list = group.map((e, i) => `#${i} [${e.book}] ${e.constant ? 'constant' : `keys: ${e.key.join(', ') || '(none)'}${e.keysecondary.length ? ` / secondary: ${e.keysecondary.join(', ')}` : ''}`} · ${e.tokens}tok\nName: ${e.name}\n${loreAskText(e)}`).join('\n\n');
            const r = await requestJsonComplete({ system: withCustom(system, 'doctor'), prompt: promptOf(group, list), profileId: s.evalProfile, maxTokens: evalTokens(), label: '📚 로어북 내용 점검 중…' });
            r.issues = arr(r.issues).filter(x => x && !hasShip(`${x.problem} ${x.fix} ${x.paste}`)).map(x => {
                const e = group[Number(x.idx)];
                return { ...x, add_keys: aiKeyList(x.add_keys), entry: loreEntryRef(e), ...(e && e.content.length > LORE_ASK_EACH ? { paste: '', long: true } : {}) };
            });
            r.missing = arr(r.missing).filter(x => x && x.content && !hasShip(`${x.name} ${x.content}`)).map(x => ({ ...x, keys: aiKeyList(x.keys) }));
            return r;
        } });
        check.ai = joinLoreAsk(old, got, ['issues', 'missing']);
        const r = check.ai.result;
        r.issues.sort((a, b) => (SEV_ORDER[a.severity] ?? 3) - (SEV_ORDER[b.severity] ?? 3));
        const known = new Set(check.entries.map(e => quoteKey(e.name)).filter(Boolean));
        r.missing = r.missing.filter(m => { const k = quoteKey(m.name); if (!k) return true; if (known.has(k)) return false; known.add(k); return true; });
        renderLoreCheck();
        setStatus(`✅ 로어북 내용 점검 완료 — ${r.score ?? '?'}점${loreAskNote(got)}`);
        scrollPanelTo($id('lore_ai_view'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 로어북 내용 점검 실패: ${e.message}`);
        btError(`로어북 내용 점검 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

/**
 * Nickname keywords (v4.10.0): one AI call finds the other names people use for each lorebook entry's
 * subject (nicknames, short names, titles, other spellings) in the reference and the entries themselves.
 * Code keeps only names that really appear in that text and are not keys yet, never the character's or
 * {{user}}'s own name, and nothing one character long.
 */
async function runLoreAlias({ more = false } = {}) {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char || !loreCheckCache?.entries?.length) { toastr.warning('먼저 로어북 검사를 해주세요'); return; }
    const s = getSettings();
    const cd = await loadCharData(char);
    const check = loreCheckCache; // cleared when another character is opened
    const active = check.entries.filter(e => !e.disable && !e.constant && e.content.trim());
    if (!active.length) { toastr.info('키워드로 켜지는 항목이 없어요. 상시 항목에는 키워드가 필요 없어요.'); return; }
    const ref = String(cd.refText || '').trim();
    const old = more ? check.alias : null;
    const todo = loreAskTodo(active, old);
    if (!todo.length) { toastr.info('더 볼 항목이 없어요'); return; }
    if (running) return; // pressed twice while the lines above were waiting
    running = true;
    updateRunState();
    try {
        const system = [
            'You find the other names people use for the subject of each SillyTavern lorebook entry, so the entry also fires when a chat uses one of them.',
            'For every entry, list names for its subject that appear in the given text: nicknames, short names, family or given name alone, titles and ranks, honorific forms, other-language spellings (Korean, Japanese, English), and what other characters call them.',
            'Copy each name exactly as written in the text. Only names that are in the given text; nothing from your own memory of the work.',
            'Prefer the forms people type in a chat. Leave out the existing keys, single characters, common words, and the main character\'s or {{user}}\'s own name.',
            '"idx" is the #number of the entry. At most 6 names per entry. Entries with nothing to add can be left out.',
            NO_SHIP_RULE,
            'JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            '{"entries": [{"idx": 0, "names": [{"name": "", "who": "<one Korean line: who uses this name, or what kind of name it is>"}]}]}',
        ].join('\n');
        const got = await askLoreGroups(todo, { label: '🧠 별명 찾는 중…', each: 500, ask: (group) => {
            // names have to be copied from the source, so a long one goes in as passages about these entries, not as its first pages
            const about = group.map(e => `${e.name} ${e.key.join(' ')}`).join('\n');
            const part = ref.length <= 9000 ? ref : sourcePassages(ref, { text: about }, 9000).text || spreadText(ref, 9000);
            const list = group.map((e, i) => `#${i} ${e.name}\nkeys: ${e.key.join(', ') || '(none)'}\n${truncate(e.content.replace(/\s+/g, ' '), 500)}`).join('\n\n');
            const prompt = [
                part ? `[원작 자료 발췌]\n${part}` : '',
                `[Lorebook entries: ${group.length}]\n${list}`,
                'Now output the JSON.',
            ].filter(Boolean).join('\n\n');
            return requestJsonComplete({ system: withCustom(system, 'doctor'), prompt, profileId: s.evalProfile, maxTokens: 4000, label: '🧠 별명 찾는 중…' });
        } });
        const pool = `${ref}\n${active.map(e => e.content).join('\n')}`.toLowerCase();
        const own = [char.name, ctx().name1, ctx().name2].filter(Boolean).flatMap(n => [n, ...String(n).split(/\s+/)]).map(x => x.trim().toLowerCase());
        const rows = [];
        for (const { x, e } of got.parts.flatMap(p => arr(p.r.entries).map(x => ({ x, e: p.list[Number(x?.idx)] })))) {
            if (!e || rows.some(y => y.e === e)) continue;
            const have = new Set(e.key.concat(e.keysecondary).map(k => k.trim().toLowerCase()));
            const add = [];
            for (const n of arr(x?.names)) {
                const name = String(n?.name || '').trim();
                const low = name.toLowerCase();
                if ([...name].length < 2 || name.length > 30 || have.has(low) || own.includes(low) || /\{\{/.test(name) || !pool.includes(low) || add.some(a => a.name.toLowerCase() === low)) continue;
                add.push({ name, who: truncate(String(n?.who || ''), 80) });
            }
            if (add.length) rows.push({ e, add: add.slice(0, 6) });
        }
        check.alias = { time: Date.now(), ref: !!ref, n: (old?.n || 0) + got.parts.reduce((a, p) => a + p.list.length, 0), left: got.left, rows: [...arr(old?.rows), ...rows.map(({ e, add }) => ({ entry: { book: e.book, uid: e.uid, name: e.name }, keys: e.key.slice(0, 6), add }))] };
        renderLoreCheck();
        setStatus(`✅ 별명 키워드 찾기 완료 — 항목 ${check.alias.rows.length}개에 넣을 별명이 있어요${loreAskNote(got)}`);
        scrollPanelTo($id('lore_alias_view'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 별명 키워드 찾기 실패: ${e.message}`);
        btError(`별명 키워드 찾기 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

function loreAliasHtml(al) {
    if (!al) return '';
    const rows = arr(al.rows);
    return `<section class="bt-card">${cardHead('Nicknames', '별명으로 키워드 보강', `${al.ref ? '원작 자료와 로어북 내용' : '로어북 내용'}에 실제로 나오는 다른 이름만 골랐어요. 키워드 추가는 적용 기록에서 되돌릴 수 있어요.`)}
        ${rows.length ? `<div class="bt-stack">${rows.map((x, i) => `
          <article class="bt-issue bt-sev-line-low">
            <div class="bt-fixwhat">${escapeHtml(x.entry.name)}</div>
            ${x.keys.length ? `<p class="bt-note">지금 키워드: ${escapeHtml(x.keys.join(', '))}</p>` : ''}
            <ul class="bt-list bt-examples">${x.add.map(a => `<li><b>${escapeHtml(a.name)}</b>${a.who ? ` <small class="bt-muted">${escapeHtml(a.who)}</small>` : ''}</li>`).join('')}</ul>
            <div class="bt-actions bt-actions-end"><button type="button" class="bt-btn bt-btn-sm bt-lore-aliaskeys" data-i="${i}">${ico('key')}<span>키워드 ${x.add.length}개 추가</span></button></div>
          </article>`).join('')}</div>`
            : `<div class="bt-callout">${ico('circle-check')}<div class="bt-prose"><p>키워드에 빠진 별명을 찾지 못했어요.${al.ref ? '' : ' 원작 자료를 불러오면 더 많이 찾을 수 있어요.'}</p></div></div>`}
      </section>${loreMoreHtml('alias', al)}`;
}

async function applyLoreKeys(entryRef, addKeys) {
    const char = getCurrentCharacter();
    const c = ctx();
    const data = await loadWorld(entryRef.book);
    const e = data?.entries?.[entryRef.uid];
    if (!e) { btError('로어북 항목을 찾지 못했어요'); return false; }
    const before = [...arr(e.key)];
    const have = new Set(before.map(k => String(k).trim().toLowerCase()));
    const tested = testLoreKeys(addKeys.map(k => String(k).trim()).filter(k => k && !have.has(k.toLowerCase())), loreNames());
    const add = tested.keys.filter(k => !have.has(k.toLowerCase()));
    if (tested.dropped.length) toastr.info(`안 맞는 키워드는 뺐어요: ${escapeHtml(tested.dropped.map(d => `${d.key} (${d.why})`).join(', '))}`, '', { timeOut: 8000 });
    if (!add.length && tested.dropped.length) return false;
    if (!add.length) { toastr.info('이미 다 들어 있는 키워드예요'); return false; }
    e.key = [...before, ...add];
    await saveWorld(entryRef.book, data);
    try { c.reloadWorldInfoEditor?.(entryRef.book, true); } catch { /* optional */ }
    await logApply(char, { kind: 'lore-keys', label: `로어북 키워드: ${entryRef.name} (+${add.join(', ')})`, world: entryRef.book, uid: entryRef.uid, before, after: e.key });
    toastr.success(`키워드 ${add.length}개를 추가했어요`);
    return true;
}

function renderLoreCheck() {
    const el = $id('doc_lore');
    if (!el) return;
    const d = loreCheckCache;
    if (!d) { el.innerHTML = ''; return; }
    const active = d.entries.filter(e => !e.disable);
    const constTok = active.filter(e => e.constant).reduce((a, e) => a + e.tokens, 0);
    const nowTok = d.now.reduce((a, e) => a + e.tokens, 0);
    const books = d.books.map(b => `<div class="bt-lore-book"><span class="bt-tag bt-lore-kind-${b.kind}">${BOOK_KIND[b.kind].label}</span><b>${escapeHtml(b.name)}</b><small>${b.error ? '불러오기 실패' : `${b.count ?? 0}개 항목`}</small></div>`).join('');
    const findings = d.findings.map(f => `
        <article class="bt-issue bt-sev-line-${f.severity}">
            <div class="bt-issue-head">${sevTag(f.severity)}<span class="bt-issue-cat">${escapeHtml(f.category)}</span></div>
            <div class="bt-fixwhat">${escapeHtml(f.title)}</div>
            <div class="bt-prose bt-muted">${prose(f.detail)}</div>
            ${f.examples?.length ? `<ul class="bt-list bt-examples">${f.examples.map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul>` : ''}
        </article>`).join('');
    const nowList = d.now.length ? `<ul class="bt-list bt-lore-now">${d.now.slice(0, 20).map(e => `<li><b>${escapeHtml(e.name)}</b> <small class="bt-muted">${e.constant ? '상시' : escapeHtml(e.key.slice(0, 3).join(', '))} · ${e.tokens}토큰</small></li>`).join('')}</ul>` : '<p class="bt-note">지금은 켜지는 항목이 없어요.</p>';
    const ai = d.ai?.result;
    const aiIssues = arr(ai?.issues).map((x, i) => `
        <article class="bt-issue bt-sev-line-${escapeHtml(x.severity || 'low')}">
            <div class="bt-issue-head">${sevTag(x.severity)}<span class="bt-issue-cat">${escapeHtml(x.category || '')}</span>${x.entry ? `<span class="bt-tag bt-tag-ghost">${escapeHtml(x.entry.name)}</span>` : ''}${funBadge(x.fun_impact, x.fun_note)}${contBadge(x.continuity)}</div>
            <div class="bt-fixwhat">${escapeHtml(x.problem || '')}</div>
            ${x.fix ? `<div class="bt-prose bt-muted">${prose(x.fix)}</div>` : ''}
            ${x.long ? LORE_LONG_NOTE : ''}
            ${x.add_keys?.length ? `<div class="bt-lore-keys">${x.add_keys.map(k => `<span class="bt-tag">+ ${escapeHtml(k)}</span>`).join('')}</div>` : ''}
            ${x.paste ? `<pre class="bt-paste">${escapeHtml(x.paste)}</pre>` : ''}
            ${x.entry ? `<div class="bt-actions bt-actions-end">
                ${x.add_keys?.length ? `<button type="button" class="bt-btn bt-btn-sm bt-lore-addkeys${x.keysIn ? ' disabled' : ''}" data-i="${i}">${ico('key')}<span>${x.keysIn ? '추가됨' : '키워드 추가'}</span></button>` : ''}
                ${x.paste ? `<button type="button" class="bt-btn bt-btn-sm bt-btn-primary bt-lore-replace${x.textIn ? ' disabled' : ''}" data-i="${i}">${ico('file-import')}<span>${x.textIn ? '적용됨' : '내용 바꾸기'}</span></button>` : ''}
            </div>` : ''}
        </article>`).join('');
    const missing = arr(ai?.missing).map((m, i) => `
        <article class="bt-sugg">
            <div class="bt-sugg-head"><b>${escapeHtml(m.name || '새 항목')}</b><span class="bt-sugg-btns">${copyBtn('bt-lore-mcopy', i)}${applyBtn('bt-lore-madd', i)}</span></div>
            ${m.why ? `<div class="bt-prose bt-muted">${prose(m.why)}</div>` : ''}
            <div class="bt-lore-keys">${arr(m.keys).map(k => `<span class="bt-tag">${escapeHtml(k)}</span>`).join('')}</div>
            <pre class="bt-paste">${escapeHtml(m.content)}</pre>
        </article>`).join('');
    el.innerHTML = `
        <section class="bt-card">
            ${cardHead('Lorebook', '로어북 검사', `${escapeHtml(whenText(d.time))}`)}
            ${d.books.length ? `<div class="bt-lore-books">${books}</div>` : ''}
            <details class="bt-disclosure bt-disclosure-sm" ${d.books.length ? '' : 'open'}><summary><span>찾아본 곳</span>${ico('chevron-down')}</summary><ul class="bt-list bt-lore-diag">${arr(d.diag).map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul>
                <div class="bt-lore-manual">${field('검사할 로어북 직접 추가', '<select id="bt_lore_manual" class="bt-input"><option value="">불러오는 중…</option></select>', '연결이 안 잡힐 때')}
                <div class="bt-actions"><button type="button" id="bt_lore_manual_add" class="bt-btn bt-btn-sm">${ico('plus')}<span>추가하고 다시 검사</span></button>${d.books.some(b => b.kind === 'manual') ? `<button type="button" id="bt_lore_manual_clear" class="bt-btn bt-btn-sm">${ico('xmark')}<span>직접 추가한 것 빼기</span></button>` : ''}</div></div>
            </details>
            <div class="bt-lore-stats">
                <div><b>${active.length}</b><span>켜진 항목</span></div>
                <div><b>${constTok.toLocaleString()}</b><span>상시 토큰 (매 턴)</span></div>
                <div><b>${nowTok.toLocaleString()}</b><span>지금 켜지는 토큰</span></div>
            </div>
            <details class="bt-disclosure bt-disclosure-sm"><summary><span>지금 채팅에서 켜지는 항목 ${d.now.length}개</span>${ico('chevron-down')}</summary>${nowList}<p class="bt-note">최근 메시지 ${d.g.depth}개(항목별 검색 깊이)를 기준으로 키워드를 찾은 예상이에요. 그룹·확률·타이머 설정은 빼고 계산해요.</p></details>
        </section>
        <section class="bt-card">
            ${cardHead('Check', '구조·키워드 검사', d.findings.length ? `${d.findings.length}가지를 찾았어요.` : '')}
            ${findings ? `<div class="bt-stack">${findings}</div>` : `<div class="bt-callout">${ico('circle-check')}<div class="bt-prose"><p>키워드, 상시 항목, 중복 모두 괜찮아요.</p></div></div>`}
        </section>
        ${active.length ? `<section class="bt-card">
            ${cardHead('AI check', '로어북으로 AI 검사', '연결된 로어북을 기준으로 삼아서 검사해요.')}
            <div class="bt-vset-btns">
                <button type="button" class="bt-vset-btn" id="bt_lore_ai"><span class="bt-doc-ico">${ico('wand-magic-sparkles')}</span><span class="bt-vset-text"><b>로어북 내용 점검</b><small>모순·빠진 키워드·설명 나열·새로 있으면 좋은 항목 (${loreAskCalls(active)})</small></span>${ico('chevron-right')}</button>
                <button type="button" class="bt-vset-btn" id="bt_lore_chat"><span class="bt-doc-ico">${ico('comments')}</span><span class="bt-vset-text"><b>로어북 기준으로 채팅 검사</b><small>지금 채팅의 봇 답장이 로어북 설정·지시를 따르고, 켜진 항목을 장면에 살리는지 봐요.</small></span>${ico('chevron-right')}</button>
                <button type="button" class="bt-vset-btn" id="bt_lore_card"><span class="bt-doc-ico">${ico('id-card')}</span><span class="bt-vset-text"><b>로어북 지시에 맞게 카드 검사</b><small>로어북에 적힌 지시사항을 찾아서, 카드가 부딪히거나 못 받쳐주는 곳을 고쳐요. (${loreAskCalls(active.filter(e => e.content.trim()))})</small></span>${ico('chevron-right')}</button>
                <button type="button" class="bt-vset-btn" id="bt_lore_alias"><span class="bt-doc-ico">${ico('tags')}</span><span class="bt-vset-text"><b>별명으로 키워드 보강</b><small>원작 자료에서 별명·호칭을 찾아 빠진 키워드를 알려줘요. (${loreAskCalls(active.filter(e => !e.constant && e.content.trim()), 500)})</small></span></button>
            </div>
        </section>` : ''}
        <div id="bt_lore_chat_view" class="bt-result">${loreChatHtml(d.chatAi)}</div>
        <div id="bt_lore_card_view" class="bt-result">${loreCardHtml(d.cardAi)}</div>
        <div id="bt_lore_alias_view" class="bt-result">${loreAliasHtml(d.alias)}</div>
        <div id="bt_lore_ai_view" class="bt-result">${ai ? `
            <section class="bt-card bt-hero">
                ${ringHtml(Math.max(0, Math.min(100, Number(ai.score) || 0)))}
                <div class="bt-hero-meta"><span class="bt-eyebrow">로어북 점검</span><h3>로어북 내용 점검</h3><div class="bt-hero-sub"><span>${escapeHtml(whenText(d.ai.time))}</span></div></div>
            </section>
            ${ai.summary ? `<section class="bt-card bt-summary">${ico('book')}<div class="bt-prose">${prose(ai.summary)}</div></section>` : ''}
            ${aiIssues ? `<section class="bt-card">${cardHead('Issues', '고칠 곳', '키워드 추가와 내용 바꾸기는 원본이 백업돼서 적용 기록에서 되돌릴 수 있어요.')}<div class="bt-stack">${aiIssues}</div></section>` : ''}
            ${missing ? `<section class="bt-card">${cardHead('Missing', '있으면 좋은 항목')}<div class="bt-stack">${missing}</div></section>` : ''}${loreMoreHtml('ai', d.ai)}` : ''}</div>`;
    $id('lore_ai')?.addEventListener('click', () => runLoreAi());
    el.querySelectorAll('.bt-lore-more').forEach(b => b.addEventListener('click', () => ({ ai: runLoreAi, alias: runLoreAlias, card: runLoreCardCheck })[b.dataset.kind]({ more: true })));
    (async () => {
        const sel = $id('lore_manual');
        if (!sel) return;
        const names = await allWorldNames();
        sel.innerHTML = names.length ? names.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('') : '<option value="">로어북 목록을 못 읽었어요</option>';
    })();
    $id('lore_manual_add')?.addEventListener('click', async () => {
        const name = $id('lore_manual')?.value;
        const ch = getCurrentCharacter();
        if (!name || !ch) return;
        const cd = await loadCharData(ch);
        cd.manualBooks = [...new Set([...arr(cd.manualBooks), name])];
        await saveCharData(ch, cd);
        runLoreCheck();
    });
    $id('lore_manual_clear')?.addEventListener('click', async () => {
        const ch = getCurrentCharacter();
        if (!ch) return;
        const cd = await loadCharData(ch);
        cd.manualBooks = [];
        await saveCharData(ch, cd);
        runLoreCheck();
    });
    $id('lore_chat')?.addEventListener('click', runLoreChatCheck);
    $id('lore_card')?.addEventListener('click', () => runLoreCardCheck());
    $id('lore_alias')?.addEventListener('click', () => runLoreAlias());
    bindLoreAiViews(d);
    el.querySelectorAll('.bt-lore-aliaskeys').forEach(b => b.addEventListener('click', async () => {
        const x = d.alias?.rows?.[Number(b.dataset.i)];
        if (!x) return;
        if (isReadonlyBook(x.entry.book)) { toastr.info('카드 내장 로어북은 가져와서 연결한 뒤에 고칠 수 있어요'); return; }
        if (await applyLoreKeys(x.entry, x.add.map(a => a.name))) { b.classList.add('disabled'); b.querySelector('span').textContent = '추가됨'; }
    }));
    el.querySelectorAll('.bt-lore-addkeys').forEach(b => b.addEventListener('click', async () => {
        const x = ai.issues[Number(b.dataset.i)];
        if (isReadonlyBook(x?.entry?.book)) { toastr.info('카드 내장 로어북은 가져와서 연결한 뒤에 고칠 수 있어요'); return; }
        if (x?.entry && await applyLoreKeys(x.entry, x.add_keys || [])) { x.keysIn = true; b.classList.add('disabled'); b.querySelector('span').textContent = '추가됨'; }
    }));
    el.querySelectorAll('.bt-lore-replace').forEach(b => b.addEventListener('click', async () => {
        const x = ai.issues[Number(b.dataset.i)];
        if (!x?.entry) return;
        if (isReadonlyBook(x.entry.book)) { toastr.info('카드 내장 로어북은 가져와서 연결한 뒤에 고칠 수 있어요'); return; }
        const ok = await applyReplace({ kind: 'lore', world: x.entry.book, uid: x.entry.uid, label: `로어북: ${x.entry.name}` }, x.paste, { tag: '수정' });
        if (ok) { x.textIn = true; b.classList.add('disabled'); b.querySelector('span').textContent = '적용됨'; }
    }));
    el.querySelectorAll('.bt-lore-mcopy').forEach(b => b.addEventListener('click', () => { const m = ai.missing[Number(b.dataset.idx)]; if (m) copyText(`[${arr(m.keys).join(', ')}]\n${m.content}`); }));
    el.querySelectorAll('.bt-lore-madd').forEach(b => b.addEventListener('click', async () => {
        const m = ai.missing[Number(b.dataset.idx)];
        const book = d.books.find(x => x.kind === 'char' && !x.error)?.name || d.books.find(x => !x.error && !x.readonly)?.name;
        if (m?.added) { toastr.info('이미 넣은 항목이에요'); return; }
        if (!m || !book) { toastr.warning('항목을 넣을 로어북이 없어요'); return; }
        const char = getCurrentCharacter();
        const uid = await addLoreEntry(book, { comment: m.name, keys: arr(m.keys).filter(Boolean), content: m.content });
        await logApply(char, { kind: 'lore', label: `로어북: ${m.name} (로어북 검사)`, world: book, uid, after: m.content });
        m.added = true;
        toastr.success(`“${book}”에 새 항목을 추가했어요`);
        b.classList.add('disabled');
    }));
}


// --- lorebook as reference: lore-grounded chat check + card-vs-lore-instructions check ---

/** Plain text of every enabled entry in the linked lorebooks (constant entries first). */
async function loreReferenceText(char, maxChars = 8000) {
    const books = await getLinkedBooks(char);
    const items = [];
    for (const b of books) {
        try {
            const list = b.kind === 'embedded'
                ? arr(char?.data?.character_book?.entries).map(e => ({ ...e, key: e.keys, disable: e.enabled === false }))
                : Object.values((await loadWorld(b.name))?.entries || {});
            for (const e of list) {
                if (e.disable || !String(e.content || '').trim()) continue;
                items.push({ constant: !!e.constant, text: `- [${e.comment || arr(e.key).slice(0, 3).join(', ') || `#${e.uid}`}${e.constant ? ' · constant' : ` · keys: ${arr(e.key).slice(0, 4).join(', ')}`}] ${String(e.content).trim()}` });
            }
        } catch { /* skip broken book */ }
    }
    items.sort((a, b) => Number(b.constant) - Number(a.constant));
    return truncate(items.map(x => x.text).join('\n'), maxChars);
}

async function ensureLoreCache(char) {
    if (loreCheckCache?.char === char.avatar && loreCheckCache.entries) return loreCheckCache;
    await runLoreCheck();
    return loreCheckCache;
}

function loreIndexList(active, maxEach = LORE_ASK_EACH) {
    return active.map((e, i) => `#${i} [${e.book}] ${e.constant ? 'constant' : `keys: ${e.key.join(', ') || '(none)'}`} — ${e.name}\n${loreAskText(e, maxEach)}`).join('\n\n');
}

/** Finds a quoted passage in text, tolerating line-break and spacing differences. Returns [start, end] or null. */
function findQuote(text, quote) {
    const q = String(quote || '').replace(/\r\n?/g, '\n').trim().replace(/^["“”'‘’]+|["“”'‘’]+$/g, '').trim();
    if (q.length < 4) return null;
    const i = text.indexOf(q);
    if (i !== -1) return [i, i + q.length];
    const pattern = q.split(/\s+/).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
    const m = new RegExp(pattern).exec(text);
    return m ? [m.index, m.index + m[0].length] : null;
}

/** Replaces one quoted passage in a card field (falls back to the normal apply dialog). */
async function applyQuoteReplace(field, quote, paste, reason) {
    const key = normalizeField(field);
    if (!APPLY_FIELDS[key] || key === 'lorebook') return openApplyDialog({ field: key, text: paste, reason });
    const cur = readField(key);
    const span = cur === null ? null : findQuote(cur, quote);
    if (span) {
        return applyReplace({ kind: 'field', field: key, label: APPLY_FIELDS[key].label }, cur.slice(0, span[0]) + paste + cur.slice(span[1]), { tag: '로어북 맞춤', note: reason });
    }
    return openApplyDialog({ field: key, text: paste, reason });
}

/**
 * The entries one chat check reads: the ones that fired most often first, then the quiet ones while there is room.
 * `fires` = for each entry, how many of the replies it was active for.
 */
function loreForChat(entries, fires) {
    const list = [];
    let size = 0;
    for (const i of entries.map((_, k) => k).sort((a, b) => fires[b] - fires[a] || a - b)) {
        const len = Math.min(entries[i].content.length, LORE_ASK_EACH) + 80;
        if (list.length >= LORE_ASK_COUNT || (list.length && size + len > LORE_ASK_CHARS)) break;
        list.push(i);
        size += len;
    }
    const left = entries.map((_, i) => i).filter(i => !list.includes(i));
    return { list: list.sort((a, b) => a - b).map(i => entries[i]), firedLeft: left.filter(i => fires[i] > 0).length, quietLeft: left.filter(i => !fires[i]).length };
}

async function runLoreChatCheck() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const d = await ensureLoreCache(char);
    const all = arr(d?.entries).filter(e => !e.disable && e.content.trim());
    if (!all.length) { toastr.warning('검사할 로어북 항목이 없어요'); return; }
    const s = getSettings();
    const msgs = ctx().chat.filter(m => m && !m.is_system && typeof m.mes === 'string').slice(-Math.max(Number(s.evalMessages) || 20, 10));
    if (msgs.filter(m => !m.is_user).length < 2) { toastr.warning('봇 답장이 있는 채팅을 열어주세요'); return; }
    const { userName, charName } = testerNames();
    const g = d.g || { depth: 2, wholeWords: false, caseSensitive: false };
    // annotate every bot reply with the entries that were active when it was written
    const firesAt = (e, i) => entryFires(e, msgs.slice(Math.max(0, i - (Number(e.scanDepth) || g.depth)), i).map(x => x.mes).join('\n'), g);
    const firedIn = new Map(all.map(e => [e, new Set(msgs.map((m, i) => (!m.is_user && firesAt(e, i) ? i : -1)).filter(i => i >= 0))]));
    const picked = loreForChat(all, all.map(e => firedIn.get(e).size));
    const active = picked.list;
    let k = 0;
    const log = msgs.map((m, i) => {
        if (m.is_user) return `${userName}: ${truncate(m.mes, 1200)}`;
        const fired = active.map((e, idx) => ({ e, idx })).filter(({ e }) => firedIn.get(e).has(i)).map(x => `#${x.idx}`);
        k++;
        return `[BOT ${k}] (active lorebook entries: ${fired.join(', ') || 'none'})\n${charName}: ${truncate(m.mes, 1500)}`;
    }).join('\n\n');
    const cd = await loadCharData(char);
    if (running) return; // pressed twice while the lines above were waiting
    running = true;
    updateRunState();
    try {
        const system = [
            'You check whether a roleplay bot\'s replies follow its linked lorebook (World Info). The lorebook is the reference for this bot\'s world: facts, relationships, places, rules and instructions.',
            'Each bot reply lists which lorebook entries were active (inserted into the prompt) when it was written. Judge three things:',
            '- facts: does the bot contradict lorebook facts (names, relationships, places, history, abilities, setting rules)?',
            '- rules: does the bot follow instructions written inside lorebook entries (style, behaviour, "always/never" rules)?',
            '- use: when an entry was active and relevant, did the bot actually USE it in the scene (or ignore it / info-dump it verbatim)?',
            'Quote the exact bot line for every violation. Fix it at the source: either rewrite the lore entry so the model follows it (where="lore", paste = FULL new content of that entry), or add/adjust the card (where = card field, paste = sentence(s) to add).',
            'Info-dumping lore text verbatim into a reply is also a problem: the lore should be SHOWN in the scene.',
            funGuard(cd),
            NO_SHIP_RULE,
            CHAT_CONTEXT_RULE,
            'Everything human-readable in natural Korean; quotes of bot lines stay exactly as written.',
            pasteLangRule(cd),
            'Limits: violations ≤ 8, unused ≤ 5, good ≤ 4. "idx" = lorebook entry #number, "reply" = BOT number.',
            'JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            '{"score": <0-100>, "scores": {"facts": 0, "rules": 0, "use": 0}, "summary": "<2-3 sentences>",',
            ` "violations": [{"reply": 1, "quote": "", "idx": 0, "kind": "facts"|"rules"|"use"|"dump", "problem": "", "fix": "", "where": "lore"|"description"|"personality"|"mes_example"|"system_prompt"|"post_history", "paste": "", ${FUN_IMPACT_DOC}}],`,
            ' "unused": [{"idx": 0, "why": "", "fix": ""}],',
            ' "good": ["<a scene that used the lorebook well>"]}',
        ].join('\n');
        const prompt = [
            `[Lorebook entries: ${active.length}]\n${loreIndexList(active)}`,
            `[Character card]\n${truncate(collectCard(char), 5000)}`,
            chatOpeningBlock(msgs.length),
            `[Chat — last ${msgs.length} messages]\n${log}`,
            'Now output the JSON.',
        ].filter(Boolean).join('\n\n');
        const r = await requestJsonComplete({ system: withCustom(system, 'doctor'), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '📚 로어북 기준으로 채팅 검사 중…' });
        const ref = (i) => loreEntryRef(active[Number(i)]);
        r.violations = arr(r.violations).filter(x => x && !hasShip(`${x.problem} ${x.fix} ${x.paste}`))
            .map(x => ({ ...x, entry: ref(x.idx), ...(x.where === 'lore' && (active[Number(x.idx)]?.content.length ?? 0) > LORE_ASK_EACH ? { paste: '', long: true } : {}) }));
        r.unused = arr(r.unused).filter(Boolean).map(x => ({ ...x, entry: ref(x.idx) }));
        d.chatAi = { time: Date.now(), result: r, firedLeft: picked.firedLeft, quietLeft: picked.quietLeft };
        renderLoreCheck();
        setStatus(`✅ 로어북 기준 채팅 검사 완료 — ${r.score ?? '?'}점`);
        scrollPanelTo($id('lore_chat_view'));
    } catch (e) {
        console.error(LOG, e);
        if (e.raw) btError('결과 형식이 깨졌어요. 한 번 더 눌러주세요.');
        setStatus(`❌ 로어북 기준 채팅 검사 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

async function runLoreCardCheck({ more = false } = {}) {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const d = await ensureLoreCache(char);
    const active = arr(d?.entries).filter(e => !e.disable && e.content.trim());
    if (!active.length) { toastr.warning('검사할 로어북 항목이 없어요'); return; }
    const old = more ? d.cardAi : null;
    const todo = loreAskTodo(active, old);
    if (!todo.length) { toastr.info('더 볼 항목이 없어요'); return; }
    const s = getSettings();
    const cd = await loadCharData(char);
    if (running) return; // pressed twice while the lines above were waiting
    running = true;
    updateRunState();
    try {
        const system = [
            'You check a SillyTavern character card against the instructions and settings written in its linked lorebooks (World Info).',
            'Step 1 — rules: find the lorebook entries that contain INSTRUCTIONS or binding settings (writing style, behaviour rules, "always/never", world rules, how {{char}} treats {{user}}, format rules). Summarize each rule briefly.',
            'Step 2 — conflicts: find card text that contradicts or overrides those rules (quote the exact card passage, give its field). Provide paste = a rewritten version of exactly that quoted passage that agrees with the lorebook.',
            'Step 3 — missing: rules the card should support but does not (e.g. the lore says he calls the user by a nickname but the example dialogue never does). Provide paste = sentence(s) to add to the given field.',
            'Step 4 — overrides: card instructions that will make the model ignore the lorebook (e.g. "ignore other info", constant rules that clash). Also flag lore rules that are so vague the card cannot follow them.',
            'Fix toward the lorebook, but keep the card fun and in the creator\'s direction. If a lore rule itself is the problem, say so in "problem" instead of bending the card.',
            funGuard(cd),
            NO_SHIP_RULE,
            'Everything human-readable in natural Korean; card_quote must be copied EXACTLY from the card (same language, same wording).',
            pasteLangRule(cd),
            'Limits: rules ≤ 12, conflicts ≤ 8, missing ≤ 6, overrides ≤ 4. "idx" = lorebook entry #number.',
            'JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            '{"score": <0-100 how well the card follows the lorebook>, "summary": "<2-3 sentences>",',
            ' "rules": [{"idx": 0, "rule": ""}],',
            ` "conflicts": [{"idx": 0, "rule": "", "field": "description"|"personality"|"scenario"|"first_mes"|"mes_example"|"system_prompt"|"post_history"|"char_note", "card_quote": "", "problem": "", "fix": "", "paste": "", ${FUN_IMPACT_DOC}}],`,
            ` "missing": [{"idx": 0, "rule": "", "field": "", "paste": "", "why": "", ${FUN_IMPACT_DOC}}],`,
            ' "overrides": [{"field": "", "card_quote": "", "problem": ""}]}',
        ].join('\n');
        const fields = ['description', 'personality', 'scenario', 'first_mes', 'mes_example', 'system_prompt', 'post_history', 'char_note']
            .map(k => [k, rawCardValue(char, k)]).filter(([, v]) => String(v).trim())
            .map(([k, v]) => `### field: ${k}\n${truncate(v, 5000)}`).join('\n\n');
        const promptOf = (group) => [
            `[Lorebook entries: ${group.length}]\n${loreIndexList(group)}`,
            `[Character card — by field]\n${fields}`,
            'Now output the JSON.',
        ].join('\n\n');
        const label = '📚 로어북 지시에 맞게 카드 검사 중…';
        const got = await askLoreGroups(todo, { label, ask: async (group) => {
            const r = await requestJsonComplete({ system: withCustom(system, 'doctor'), prompt: promptOf(group), profileId: s.evalProfile, maxTokens: evalTokens(), label });
            for (const key of ['rules', 'conflicts', 'missing']) r[key] = arr(r[key]).filter(x => x && !hasShip(JSON.stringify(x))).map(x => ({ ...x, entry: loreEntryRef(group[Number(x.idx)]) }));
            r.overrides = arr(r.overrides).filter(Boolean);
            return r;
        } });
        d.cardAi = joinLoreAsk(old, got, ['rules', 'conflicts', 'missing', 'overrides']);
        const r = d.cardAi.result;
        // every group reads the whole card, so they can point at the same sentence
        const told = new Set();
        r.overrides = r.overrides.filter(x => { const k = quoteKey(x.card_quote) || quoteKey(x.problem); return !told.has(k) && told.add(k); });
        renderLoreCheck();
        setStatus(`✅ 로어북 지시 기준 카드 검사 완료 — ${r.score ?? '?'}점${loreAskNote(got)}`);
        scrollPanelTo($id('lore_card_view'));
    } catch (e) {
        console.error(LOG, e);
        if (e.raw) btError('결과 형식이 깨졌어요. 한 번 더 눌러주세요.');
        setStatus(`❌ 로어북 지시 기준 카드 검사 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

const LORE_KIND_LABEL = { facts: '설정 어긋남', rules: '지시 안 따름', use: '활용 안 함', dump: '설정 나열' };

function loreChatHtml(ai) {
    if (!ai?.result) return '';
    const r = ai.result;
    const sc = r.scores || {};
    const meter = (label, v) => meterHtml(label, v ?? null);
    const v = arr(r.violations).map((x, i) => `
        <article class="bt-issue bt-sev-line-${x.kind === 'facts' ? 'high' : x.kind === 'rules' ? 'medium' : 'low'}">
            <div class="bt-issue-head"><span class="bt-tag">${escapeHtml(LORE_KIND_LABEL[x.kind] || x.kind || '')}</span>${x.reply ? `<span class="bt-tag bt-tag-ghost">답장 ${escapeHtml(String(x.reply))}</span>` : ''}${x.entry ? `<span class="bt-tag bt-tag-ghost">${escapeHtml(x.entry.name)}</span>` : ''}${funBadge(x.fun_impact, x.fun_note)}${contBadge(x.continuity)}</div>
            <div class="bt-fixwhat">${escapeHtml(x.problem || '')}</div>
            ${x.quote ? `<blockquote class="bt-quote">${escapeHtml(x.quote)}</blockquote>` : ''}
            ${x.long ? LORE_LONG_NOTE : ''}
            ${x.fix ? `<div class="bt-prose bt-muted">${prose(x.fix)}</div>` : ''}
            ${x.paste ? `<pre class="bt-paste">${escapeHtml(x.paste)}</pre><div class="bt-actions bt-actions-end"><button type="button" class="bt-btn bt-btn-sm bt-btn-primary bt-lc-apply" data-i="${i}">${ico('file-import')}<span>${x.where === 'lore' ? '로어북 항목 바꾸기' : `${escapeHtml(FIELD_LABEL[x.where] || x.where || '')}에 넣기`}</span></button></div>` : ''}
        </article>`).join('');
    const unused = arr(r.unused).map(x => `<li><b>${escapeHtml(x.entry?.name || `#${x.idx}`)}</b> — ${escapeHtml(x.why || '')}${x.fix ? `<div class="bt-muted">${escapeHtml(x.fix)}</div>` : ''}</li>`).join('');
    return `
        <section class="bt-card bt-hero">
            ${ringHtml(Math.max(0, Math.min(100, Number(r.score) || 0)))}
            <div class="bt-hero-meta"><span class="bt-eyebrow">로어북 × 대화</span><h3>로어북 기준 채팅 검사</h3><div class="bt-hero-sub"><span>${escapeHtml(whenText(ai.time))}</span></div></div>
        </section>
        <section class="bt-card">${ai.firedLeft || ai.quietLeft ? `<p class="bt-note">항목이 많아서 이 대화에서 자주 켜진 것부터 봤어요. 빠진 항목: ${[ai.firedLeft ? `켜졌던 것 ${Number(ai.firedLeft)}개` : '', ai.quietLeft ? `안 켜졌던 것 ${Number(ai.quietLeft)}개` : ''].filter(Boolean).join(', ')}</p>` : ''}<div class="bt-meters">${meter('설정 일치', sc.facts)}${meter('지시 따름', sc.rules)}${meter('로어 활용', sc.use)}</div>
            ${r.summary ? `<div class="bt-prose" style="margin-top:12px">${prose(r.summary)}</div>` : ''}
            ${r.good?.length ? `<div class="bt-restyle-changes" style="margin-top:12px"><span>잘 살린 장면</span>${renderList(r.good)}</div>` : ''}</section>
        ${v ? `<section class="bt-card">${cardHead('Violations', '로어북과 어긋난 답장', '로어북 항목을 고치거나 카드에 한 줄 더해서 원인부터 고쳐요.')}<div class="bt-stack">${v}</div></section>` : ''}
        ${unused ? `<section class="bt-card">${cardHead('Unused', '켜졌는데 안 쓰인 항목')}<ul class="bt-list">${unused}</ul></section>` : ''}`;
}

function loreCardHtml(ai) {
    if (!ai?.result) return '';
    const r = ai.result;
    const rules = arr(r.rules).map(x => `<li><b>${escapeHtml(x.entry?.name || `#${x.idx}`)}</b> — ${escapeHtml(x.rule || '')}</li>`).join('');
    const conflicts = arr(r.conflicts).map((x, i) => `
        <article class="bt-issue bt-sev-line-high">
            <div class="bt-issue-head"><span class="bt-tag">${escapeHtml(FIELD_LABEL[x.field] || x.field || '')}</span>${x.entry ? `<span class="bt-tag bt-tag-ghost">${escapeHtml(x.entry.name)}</span>` : ''}${funBadge(x.fun_impact, x.fun_note)}${contBadge(x.continuity)}</div>
            <div class="bt-fixwhat">${escapeHtml(x.problem || '')}</div>
            ${x.rule ? `<div class="bt-prose bt-muted"><p>로어북: ${escapeHtml(x.rule)}</p></div>` : ''}
            ${x.card_quote ? `<blockquote class="bt-quote">${escapeHtml(x.card_quote)}</blockquote>` : ''}
            ${x.paste ? `<pre class="bt-paste">${escapeHtml(x.paste)}</pre><div class="bt-actions bt-actions-end"><button type="button" class="bt-btn bt-btn-sm bt-btn-primary bt-lk-fix" data-i="${i}">${ico('file-import')}<span>이 부분 바꾸기</span></button></div>` : ''}
        </article>`).join('');
    const missing = arr(r.missing).map((x, i) => `
        <article class="bt-sugg">
            <div class="bt-sugg-head"><span class="bt-tag">${escapeHtml(FIELD_LABEL[x.field] || x.field || '')}</span>${funBadge(x.fun_impact, x.fun_note)}${contBadge(x.continuity)}<span class="bt-sugg-btns">${copyBtn('bt-lk-mcopy', i)}${applyBtn('bt-lk-madd', i)}</span></div>
            <div class="bt-fixwhat" style="margin-top:6px">${escapeHtml(x.rule || '')}</div>
            ${x.why ? `<div class="bt-prose bt-muted">${prose(x.why)}</div>` : ''}
            ${x.paste ? `<pre class="bt-paste">${escapeHtml(x.paste)}</pre>` : ''}
        </article>`).join('');
    const overrides = arr(r.overrides).map(x => `<li><b>${escapeHtml(FIELD_LABEL[x.field] || x.field || '')}</b> — ${escapeHtml(x.problem || '')}${x.card_quote ? `<div class="bt-quote">${escapeHtml(x.card_quote)}</div>` : ''}</li>`).join('');
    return `
        <section class="bt-card bt-hero">
            ${ringHtml(Math.max(0, Math.min(100, Number(r.score) || 0)))}
            <div class="bt-hero-meta"><span class="bt-eyebrow">로어북 × 카드</span><h3>로어북 지시 기준 카드 검사</h3><div class="bt-hero-sub"><span>${escapeHtml(whenText(ai.time))}</span></div></div>
        </section>
        ${r.summary ? `<section class="bt-card bt-summary">${ico('book')}<div class="bt-prose">${prose(r.summary)}</div></section>` : ''}
        ${rules ? `<section class="bt-card"><details class="bt-disclosure bt-disclosure-sm"><summary><span>로어북에서 찾은 지시사항 ${r.rules.length}개</span>${ico('chevron-down')}</summary><ul class="bt-list">${rules}</ul></details></section>` : ''}
        ${conflicts ? `<section class="bt-card">${cardHead('Conflicts', '로어북과 부딪히는 카드 내용', '바꾸기를 누르면 인용된 부분만 고친 카드 전체를 보여주고, 확인하면 적용해요.')}<div class="bt-stack">${conflicts}</div></section>` : ''}
        ${missing ? `<section class="bt-card">${cardHead('Missing', '카드가 받쳐주지 못하는 지시')}<div class="bt-stack">${missing}</div></section>` : ''}
        ${overrides ? `<section class="bt-card bt-card-warn">${cardHead('Overrides', '로어북을 무시하게 만드는 부분')}<ul class="bt-list">${overrides}</ul></section>` : ''}
        ${!conflicts && !missing && !overrides ? `<div class="bt-callout">${ico('circle-check')}<div class="bt-prose"><p>카드가 로어북 지시와 잘 맞아요.</p></div></div>` : ''}${loreMoreHtml('card', ai)}`;
}

function bindLoreAiViews(d) {
    const el = $id('doc_lore');
    if (!el) return;
    const chat = d.chatAi?.result;
    el.querySelectorAll('.bt-lc-apply').forEach(b => b.addEventListener('click', async () => {
        const x = chat?.violations?.[Number(b.dataset.i)];
        if (!x) return;
        let ok;
        if (x.where === 'lore' && isReadonlyBook(x.entry?.book)) { toastr.info('카드 내장 로어북은 가져와서 연결한 뒤에 고칠 수 있어요'); return; }
        if (x.where === 'lore' && x.entry) ok = await applyReplace({ kind: 'lore', world: x.entry.book, uid: x.entry.uid, label: `로어북: ${x.entry.name}` }, x.paste, { tag: '수정', note: x.problem });
        else ok = await openApplyDialog({ field: x.where, text: x.paste, reason: x.problem });
        if (ok !== false && x.where === 'lore') { b.classList.add('disabled'); b.querySelector('span').textContent = '적용됨'; }
    }));
    const card = d.cardAi?.result;
    el.querySelectorAll('.bt-lk-fix').forEach(b => b.addEventListener('click', async () => {
        const x = card?.conflicts?.[Number(b.dataset.i)];
        if (!x) return;
        if (x.done) { toastr.info('이미 바꾼 부분이에요'); return; }
        const ok = await applyQuoteReplace(x.field, x.card_quote, x.paste, x.problem);
        if (ok) { x.done = true; b.classList.add('disabled'); b.querySelector('span').textContent = '적용됨'; runDoctorLocal(true); }
    }));
    el.querySelectorAll('.bt-lk-mcopy').forEach(b => b.addEventListener('click', () => copyText(card?.missing?.[Number(b.dataset.idx)]?.paste || '')));
    el.querySelectorAll('.bt-lk-madd').forEach(b => b.addEventListener('click', () => {
        const x = card?.missing?.[Number(b.dataset.idx)];
        if (x) openApplyDialog({ field: x.field, text: x.paste || '', reason: x.rule || '' });
    }));
}


