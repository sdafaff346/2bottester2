// ---------------------------------------------------------------------------
// 로어북 만들기 (v4.17.0): a draft lorebook from the fact sheet, the Description and what the AI knows about the work.
// The AI sorts entries into 상시 / 키워드; the extension itself tests every keyword against sample sentences.
// Nothing is added to a lorebook until the creator presses the button. Existing entries are changed only by 22-lore-refit.js.
// ---------------------------------------------------------------------------

const LORE_LANGS = { ko: '한국어', en: '영어', ja: '일본어', zh: '중국어(간체)' };
const LORE_LANG_EN = { ko: 'Korean', en: 'English', ja: 'Japanese', zh: 'Simplified Chinese' };
// title of a new entry (v4.40.0: Japanese and Chinese too), and the word the saved file ends with
const LORE_NAME_RULE = {
    ko: 'KOREAN, short', en: 'ENGLISH, short, proper nouns romanized',
    ja: 'JAPANESE, short, proper nouns as the Japanese edition writes them', zh: 'SIMPLIFIED CHINESE, short, proper nouns as the Chinese edition writes them',
};
const LORE_FILE_WORD = { ko: '로어북', en: 'Lorebook', ja: 'ロアブック', zh: '世界书' };
const LORE_SOURCES = [['sheet', '사실표·원작 자료'], ['desc', '지금 Description'], ['ai', 'AI가 아는 원작']];
const LORE_SRC_LABEL = { sheet: '자료', desc: 'Description', ai: 'AI 지식' };
const LORE_MAX = 10;
const LORE_MAX_CONSTANT = 3;
const LORE_KEYS_PER_LANG = 30;
const LORE_SCRIPT = { ko: /[가-힣]/, ja: /[぀-ヿ㐀-鿿]/, zh: /^(?![\s\S]*[぀-ヿ])[\s\S]*[㐀-鿿]/, en: /[A-Za-z]/ };
// words that come up in almost any chat: as plain keywords they would fire all the time
const LORE_COMMON = new Set('학교 친구 가족 엄마 아빠 형 누나 오빠 언니 동생 선생님 집 방 사람 오늘 내일 어제 지금 밥 물 말 손 눈 너 나 우리 그 저 이 그녀 그는 여자 남자 마음 생각 시간 이야기 얘기 기분 하루 아침 점심 저녁 얼굴 목소리 표정 미소 웃음 한숨 고개 시선 눈빛 대답 진짜 정말 그냥 같이 함께 여기 거기 저기 어디 좋아 싫어 괜찮 미안 고마 있어 없어 뭐야 school friend family home house room people today time you me him her she he the and food water hand eyes face voice smile look looked eye head hair morning night day night talk think thing things really good bad man woman 学校 友達 家族 先生 今日 私 君 僕 俺 人 家 顔 目 声 手 話 時間 気持ち 本当 昨日 明日 朋友 老师 今天 昨天 明天 时间 声音 眼睛 说话 感觉 真的 我们 你们 他们 我 你 他 她'.split(' '));

// --- keywords ---

/** Splits a keyword line. Commas separate plain keywords but stay inside /regex/. */
/** Keywords in an AI answer: a list, or everything on one line (v4.35.2: that used to break the screen or lose the keywords). */
function aiKeyList(v) {
    return Array.isArray(v) ? v.filter(k => typeof k === 'string' || typeof k === 'number').map(k => String(k).trim()).filter(Boolean) : typeof v === 'string' ? splitLoreKeys(v) : [];
}

function splitLoreKeys(text) {
    const out = [];
    for (const raw of String(text || '').split('\n')) {
        let line = raw.trim().replace(/^[-*•·]\s+/, '');
        while (line) {
            const rx = line[0] === '/' ? line.match(/^\/(?:\\.|[^\\])+?\/[a-z]*(?=\s*(?:,|$))/i) : null;
            const tok = rx ? rx[0] : line.split(/[,，、]/)[0];
            if (tok.trim()) out.push(tok.trim());
            line = line.slice(tok.length).replace(/^\s*[,，、]?\s*/, '');
        }
    }
    return [...new Set(out)];
}

/** Checks one keyword the way SillyTavern will read it. Returns { key } (maybe adjusted) or { why }. */
function checkLoreKey(key, { charName = '', userName = '' } = {}) {
    let k = String(key || '').trim();
    if (/\{\{(?:user|char)\}\}/i.test(k)) return { why: '유저·캐릭터 이름은 매번 나와서 늘 켜져요' };
    if (k[0] === '/' && k.length > 1) {
        const m = k.match(/^\/([\s\S]+)\/([a-z]*)$/i);
        if (!m) return { why: '정규식 끝의 / 가 없어요' };
        const body = m[1];
        if (/(^|[^\\])\//.test(body)) return { why: '정규식 안의 / 앞에 \\ 가 없어서 실리태번이 못 읽어요' };
        if (/[^gimsuy]/.test(m[2])) return { why: `정규식 옵션 "${m[2]}"${josa(m[2], '은/는')} 실리태번이 못 읽어요` };
        if (k.length > 600) return { why: '정규식이 너무 길어요' };
        if (/\((?:[^()\\]|\\.)*(?:[+*}]|\|)(?:[^()\\]|\\.)*\)(?:[+*]|\{\d+,)/.test(body) || (body.match(/(?:\.|\\[wsdWSD]|\])[+*]/g) || []).length > 2) return { why: '채팅이 길면 느려질 수 있는 정규식이에요' };
        if (/\\b(?=[^\x00-\x7f])|[^\x00-\x7f]\\b/.test(body)) return { why: '\\b는 영어에만 통해요. 한글·일본어·중국어 옆에서는 안 켜져요' };
        k = `/${body}/${[...new Set(m[2].replace(/[gy]/g, ''))].join('')}`; // g/y would make a match depend on the previous one
        const rx = parseRegexKey(k);
        if (!rx?.re) return { why: '정규식 문법이 틀렸어요' };
        if (rx.re.test('')) return { why: '아무 글에나 켜지는 정규식이에요' };
    } else {
        if ([...k].length < 2) return { why: '한 글자는 다른 낱말 속에서도 켜져요' };
        if (LORE_COMMON.has(k.toLowerCase())) return { why: '너무 흔한 말이라 자주 켜져요' };
        if (/^[A-Za-z]{2,4}$/.test(k)) k = `/\\b${k}\\b/i`; // "Al" must not fire inside "also"
    }
    // the scan text puts the speaker's name in front of every message
    for (const [name, who] of [[charName, '캐릭터'], [userName, '유저']]) {
        if (name && keyMatches(k, `\x01${name}: `, { wholeWords: false, caseSensitive: false })) return { why: `${who} 이름에 걸려서 늘 켜져요` };
    }
    return { key: k };
}

/** Does the key fire on this sentence, written by anyone? */
function loreKeyFires(key, sentence) {
    return [`\x01${sentence}`, `\x01이름: ${sentence}`].some(t => keyMatches(key, t, { wholeWords: false, caseSensitive: false }));
}

function loreScripts(text) {
    const t = String(text || '').replace(/\\[a-zA-Z]/g, '').replace(/^\/|\/[a-z]*$/g, '');
    return Object.keys(LORE_SCRIPT).filter(l => LORE_SCRIPT[l].test(t));
}

/** Tests all keys of an entry: { keys, dropped: [{key, why}] }. */
function testLoreKeys(list, { nofire = [], charName = '', userName = '' } = {}) {
    const keys = []; const dropped = [];
    for (const raw of arr(list)) {
        const r = checkLoreKey(raw, { charName, userName });
        if (r.why && regexWords(raw)?.words.length > 1) { // a name among the words: take that word out, keep the rest
            const t = trimRegexKey(raw, (k) => checkLoreKey(k, { charName, userName }).why || '');
            if (t.key && t.cut.length && !checkLoreKey(t.key, { charName, userName }).why) { dropped.push(...t.cut); r.key = checkLoreKey(t.key, { charName, userName }).key; r.why = ''; }
        }
        if (r.why) { dropped.push({ key: raw, why: r.why }); continue; }
        const wrong = (k) => { const x = arr(nofire).find(y => loreKeyFires(k, y)); return x ? `켜지면 안 될 문장에서 켜져요: “${truncate(x, 60)}”` : ''; };
        const cutDown = trimRegexKey(r.key, (k) => checkLoreKey(k, { charName, userName }).why || wrong(k));
        dropped.push(...cutDown.cut);
        if (!cutDown.key) { dropped.push({ key: raw, why: '쓸 수 있는 낱말이 남지 않았어요' }); continue; }
        r.key = cutDown.key;
        const bad = arr(nofire).find(x => loreKeyFires(r.key, x));
        const guarded = bad ? guardLoreKey(r.key, nofire) : '';
        if (guarded && !checkLoreKey(guarded, { charName, userName }).why && !wrong(guarded)) r.key = guarded;
        else if (bad) { dropped.push({ key: raw, why: `켜지면 안 될 문장에서 켜져요: “${truncate(bad, 60)}”` }); continue; }
        if (!keys.includes(r.key)) keys.push(r.key);
    }
    return { keys, dropped };
}

/** The <keys_xx> blocks of one answer, tested. missing = chosen languages left without a working keyword. */
function readLangKeys(t, langs, opts) {
    const byLang = langs.map(l => [l, [...new Set(splitLoreKeys(pickTag(t, `keys_${l}`)).slice(0, LORE_KEYS_PER_LANG).flatMap(k => expandLoreKey(k, l)))]]);
    const { keys, dropped } = testLoreKeys([...new Set(byLang.flatMap(([, list]) => list))], opts);
    const bad = new Set(dropped.map(d => d.key));
    return { keys, dropped, missing: byLang.filter(([, list]) => !list.some(k => !bad.has(k))).map(([l]) => l) };
}

/** Reads the AI's answer. Only complete entries count; extra 상시 entries become keyword entries. */
function parseLoreDraft(raw, langs, names = {}) {
    const lines = (t, tag) => pickTag(t, tag).split('\n').map(x => x.trim().replace(/^[-*•·]\s+/, '')).filter(x => x && !/^(없음|none|n\/a|-)$/i.test(x));
    let constants = 0;
    return [...String(raw || '').matchAll(/<entry>([\s\S]*?)<\/entry>/gi)].slice(0, LORE_MAX).map((m, i) => {
        const t = m[1];
        const content = charNameToMacro(pickTag(t, 'content'), getCurrentCharacter());
        const name = truncate(pickTag(t, 'name').replace(/\s+/g, ' '), 80);
        if (!name || !content) return null;
        const fire = lines(t, 'fire').slice(0, 8);
        const nofire = lines(t, 'nofire').slice(0, 8);
        const { keys, dropped, missing } = readLangKeys(t, langs, { fire, nofire, ...names });
        const want = /constant|상시/i.test(pickTag(t, 'type'));
        const constant = want && constants < LORE_MAX_CONSTANT;
        if (constant) constants++;
        const src = pickTag(t, 'src').toLowerCase();
        const kind = loreKindOf(pickTag(t, 'kind'));
        const rec = placeFor(kind, constant);
        return {
            id: i + 1, name, constant, demoted: want && !constant, why: truncate(pickTag(t, 'why'), 200),
            src: /ai/.test(src) ? 'ai' : /desc/.test(src) ? 'desc' : 'sheet',
            kind, rec, place: { ...rec }, keys, dropped, missing, fire, nofire, ask: lines(t, 'ask').slice(0, 3), content, on: constant || keys.length > 0,
        };
    }).filter(Boolean);
}

/** What the creator should look at in an entry as it stands now. */
function loreEntryNotes(e, langs, names = {}, conflicts = []) {
    const out = [];
    if (e.applied && e.stale) out.push('로어북에 넣은 뒤에 고쳤어요. 로어북에는 고치기 전 내용이 들어 있어요. 적용 기록에서 되돌리면 다시 넣을 수 있어요');
    const { dropped } = testLoreKeys(e.keys, { fire: e.fire, nofire: e.nofire, ...names });
    for (const d of dropped) out.push(`<code>${escapeHtml(d.key)}</code> ${escapeHtml(d.why)}`);
    if (!e.keys.length && !e.constant) out.push('키워드가 없어서 켜질 수 없어요');
    if (e.keys.length) {
        const miss = arr(langs).filter(l => !e.keys.some(k => loreScripts(k).includes(l)));
        if (miss.length) out.push(`${miss.map(l => LORE_LANGS[l]).join('·')} 키워드가 없어요`);
        const silent = silentLines(e, langs);
        if (silent.length) out.push(`이 문장에서 안 켜져요: “${escapeHtml(truncate(silent[0], 60))}”`);
    }
    for (const x of noisyKeys(e.keys).slice(0, 3)) out.push(`<code>${escapeHtml(x.key)}</code> 최근 대화 ${x.of}개 중 ${x.n}개에서 켜져요. 더 좁은 말로 바꾸는 게 좋아요`);
    if (conflicts.length) out.push(`연결된 로어북에 같은 키워드가 있어요: ${escapeHtml(conflicts.slice(0, 3).join(', '))}`);
    return out;
}

/** The options every new entry gets, whether added to a lorebook or saved as a file. */
function loreEntryOptions(e) {
    const p = e.place;
    return { constant: !!e.constant, matchWholeWords: false, caseSensitive: false, preventRecursion: true, ...(p ? { position: p.position, order: p.order, depth: p.depth, role: 0 } : {}) };
}

/** A lorebook file SillyTavern can import. */
function loreFile(entries) {
    const base = {
        keysecondary: [], vectorized: false, selective: true, selectiveLogic: 0, addMemo: true, order: 100, position: 0, disable: false,
        ignoreBudget: false, excludeRecursion: false, matchPersonaDescription: false, matchCharacterDescription: false, matchCharacterPersonality: false,
        matchCharacterDepthPrompt: false, matchScenario: false, matchCreatorNotes: false, delayUntilRecursion: 0, probability: 100, useProbability: true,
        depth: 4, outletName: '', group: '', groupOverride: false, groupWeight: 100, scanDepth: null, useGroupScoring: null, automationId: '', role: 0,
        sticky: null, cooldown: null, delay: null, triggers: [],
    };
    return { entries: Object.fromEntries(arr(entries).map((e, i) => [i, { uid: i, key: [...e.keys], comment: e.name, content: e.content, ...structuredClone(base), ...loreEntryOptions(e), displayIndex: i }])) };
}

// --- screen ---

let loreView = null; // { avatar, set: { entries, langs, familiar, version, time }, world, conflicts }
let loreSaveTimer = 0;

function loreMakerHtml() {
    const box = (v, label, attr) => `<label class="bt-fixcheck"><input type="checkbox" value="${v}" ${attr}><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span><span>${label}</span></label>`;
    return `
      <section class="bt-card" id="bt_blore_card">
        ${cardHead('Lorebook', '로어북 만들기', '새 항목을 만들거나, 이미 있는 로어북을 Description에 맞춰 고쳐요. <b>상시</b>(늘 켜짐)와 <b>키워드</b>(그 말이 나올 때만)는 AI가 나누고, 직접 바꿀 수 있어요.')}
        <div class="bt-field"><span class="bt-field-label">무엇으로 만들까요</span><div class="bt-build-sources" id="bt_blore_src">${LORE_SOURCES.map(([k, l]) => box(k, l, '')).join('')}</div></div>
        <div class="bt-field"><span class="bt-field-label">키워드 언어 <span class="bt-field-hint">여러 개 골라도 돼요</span></span><div class="bt-build-sources" id="bt_blore_langs">${Object.entries(LORE_LANGS).map(([k, l]) => box(k, l, '')).join('')}</div></div>
        ${field('새 로어북 이름 언어', `<select id="bt_blore_name" class="bt-input">${Object.entries(LORE_LANGS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>`)}
        <p class="bt-note">“로어북 만들기”로 만드는 항목 이름과 저장 파일 이름에 써요. 내용은 이름·고유명사만 빼고 항상 영어로 써서 토큰을 아껴요.</p>
        <div class="bt-actions"><button type="button" id="bt_blore_run" class="bt-btn bt-btn-primary bt-btn-wide">${ico('book-atlas')}<span>로어북 만들기</span></button><button type="button" id="bt_blore_fitrun" class="bt-btn bt-btn-wide">${ico('arrows-rotate')}<span>기존 로어북 맞추기</span></button></div>
        <p class="bt-note"><b>로어북 만들기</b>는 새 항목을 최대 ${LORE_MAX}개 써요(AI 1번). <b>기존 로어북 맞추기</b>는 연결된 로어북 항목을 새 Description과 비교해서 부딪히는 내용, 겹치는 문장, 키워드, 위치·상시·순서·깊이를 고치자고 제안해요(항목 ${LORE_FIT_BATCH}개마다 AI 1번). 둘 다 고른 언어 전부로 키워드를 만들고, 빠진 언어나 시험 문장에서 안 켜지는 항목이 있을 때만 AI를 1번 더 불러요. 내용은 영어로 쓰고, 버튼을 누르기 전에는 로어북을 바꾸지 않아요.</p>
      </section>
      <div id="bt_blore_prog" class="bt-result"></div>
      <div id="bt_blore_fit" class="bt-result"></div>
      <div id="bt_blore_result" class="bt-result"></div>`;
}

const loreChecked = (id) => [...document.querySelectorAll(`#bt_${id} input:checked`)].map(x => x.value);
const loreNameLang = () => (LORE_NAME_RULE[getSettings().loreNameLang] ? getSettings().loreNameLang : 'ko');
const loreNames = () => ({ charName: String(getCurrentCharacter()?.name || ''), userName: String(ctx().name1 || '') });

async function fillLoreMaker(char) {
    if (!$id('blore_card')) return;
    const s = getSettings();
    const langs = arr(s.loreKeyLangs).filter(l => LORE_LANGS[l]);
    if ($id('blore_name')) $id('blore_name').value = loreNameLang();
    document.querySelectorAll('#bt_blore_langs input').forEach(cb => { cb.checked = (langs.length ? langs : ['ko', 'en']).includes(cb.value); });
    const src = $id('blore_src');
    if (!src.dataset.set) { // only once: what the creator picked stays when the screen is filled again
        src.dataset.set = '1';
        src.querySelectorAll('input').forEach(cb => { cb.checked = cb.value !== 'ai' || s.buildKnow !== false; });
    }
    if (loreView?.avatar !== char?.avatar) {
        await flushLoreSave();
        loreView = null;
        if (buildProgress?.where !== 'blore_prog') $id('blore_prog').innerHTML = '';
        const cd = char ? await loadCharData(char) : null;
        if (getCurrentCharacter()?.avatar !== char?.avatar) return; // another character was opened meanwhile
        if (arr(cd?.buildLoreSet?.entries).length) {
            loreView = { avatar: char.avatar, set: cd.buildLoreSet, conflicts: [] };
            markLoreApplied(cd);
            await findLoreConflicts(char);
        }
    }
    await fillLoreFit(char);
    renderLoreSet();
}

function saveLoreSoon() {
    clearTimeout(loreSaveTimer);
    loreSaveTimer = setTimeout(flushLoreSave, 500);
}

/** Writes a draft to the character it belongs to, even when another one is open. */
async function saveLoreView(v) {
    const char = { avatar: v.avatar };
    const cd = await loadCharData(char);
    cd.buildLoreSet = v.set;
    await saveCharData(char, cd, { hand: ['buildLoreSet'] });
}

/** Saves the draft on screen when an edit is waiting. */
async function flushLoreSave() {
    const pending = loreSaveTimer;
    clearTimeout(loreSaveTimer);
    loreSaveTimer = 0;
    const v = loreView;
    if (pending && v) await saveLoreView(v);
}

/** "넣었어요" follows 적용 기록: undone entries can be added again. */
function markLoreApplied(cd) {
    if (!loreView) return;
    const live = new Set(arr(cd?.applyLog).filter(x => !x.undone).map(x => x.id));
    const undone = new Set(arr(cd?.applyLog).filter(x => x.undone).map(x => x.id));
    for (const e of loreView.set.entries) {
        e.applied = !!e.logId && (live.has(e.logId) || (e.applied && !undone.has(e.logId)));
        if (!e.applied) delete e.stale;
    }
}

function syncLoreApplied(cd) {
    syncLoreFit(cd);
    if (!loreView || loreView.avatar !== getCurrentCharacter()?.avatar) return;
    const was = JSON.stringify(loreView.set.entries.map(e => !!e.applied));
    markLoreApplied(cd);
    if (was !== JSON.stringify(loreView.set.entries.map(e => !!e.applied))) renderLoreSet();
}

async function findLoreConflicts(char) {
    const v = loreView;
    if (!v) return;
    const world = await resolveCharWorld(char).catch(() => '');
    const data = world ? await loadWorld(world).catch(() => null) : null;
    if (loreView !== v) return;
    v.world = world;
    v.conflicts = loreKeyConflicts(v.set.entries.map(e => (e.applied ? { keys: [] } : e)), data?.entries);
}

function loreItemNotesHtml(e, i) {
    const notes = loreEntryNotes(e, loreView.set.langs, loreNames(), arr(loreView.conflicts?.[i]));
    const low = new Set(e.keys.map(k => k.toLowerCase()));
    const twins = loreView.set.entries.filter(o => o !== e).flatMap(o => o.keys.filter(k => low.has(k.toLowerCase())).map(k => `${k} (${o.name})`));
    if (twins.length) notes.push(`이 초안의 다른 항목에도 같은 키워드가 있어요: ${escapeHtml(twins.slice(0, 3).join(', '))}`);
    const dups = descDupRows(e.content);
    notes.push(...descDupNotes(dups));
    const cut = dups.length && removeSpans(e.content, dups).trim() ? `<button type="button" class="bt-btn bt-btn-sm" data-act="dup"><span>겹친 문장 빼기</span></button>` : '';
    if (dups.length && !cut) notes.push('내용이 전부 Description과 겹쳐요. 체크를 풀거나 지워도 돼요');
    const korean = koreanLines(e.content);
    if (korean.length) notes.push(`내용에 한국어 문장이 있어요. 영어로 바꾸면 토큰을 아껴요: “${escapeHtml(truncate(korean[0], 60))}”`);
    return notes.length ? `<div class="bt-build-flag warn"><b>${ico('triangle-exclamation')} 확인할 것</b><ul class="bt-list">${notes.map(n => `<li>${n}</li>`).join('')}</ul>${cut}</div>`
        : `<p class="bt-note bt-blore-ok">${ico('circle-check')} ${e.constant && !e.keys.length ? '상시라서 키워드 없이도 켜져요' : '키워드 시험 통과'}</p>`;
}

function renderLoreSet() {
    const el = $id('blore_result');
    if (!el) return;
    const v = loreView;
    if (!v || v.avatar !== getCurrentCharacter()?.avatar) { el.innerHTML = ''; return; }
    const list = v.set.entries;
    if (!list.length) { el.innerHTML = `<section class="bt-card">${emptyState('book-atlas', '남은 항목이 없어요. “로어북 만들기”를 다시 눌러 주세요.')}</section>`; return; }
    const hasAi = list.some(e => e.src === 'ai');
    const verdict = { ok: ['circle-check', '다시 확인해도 같았어요', ''], unsure: ['circle-question', 'AI도 확실하지 않대요', ' warn'], wrong: ['triangle-exclamation', '틀린 것 같대요', ' warn'] };
    el.innerHTML = `
      <section class="bt-card bt-blore">
        <div class="bt-diet-head"><h4>${ico('book-atlas')} 로어북 초안</h4><span class="bt-diet-tok" id="bt_blore_count"></span></div>
        ${familiarNote(v.set)}
        <p class="bt-note" id="bt_blore_tok"></p>
        <div class="bt-stack">${list.map((e, i) => `
          <article class="bt-blore-item${e.on ? '' : ' off'}" data-i="${i}">
            <div class="bt-blore-head">
              <label class="bt-fixcheck" title="넣을 항목"><input type="checkbox" data-act="on" aria-label="이 항목 넣기"${e.on ? ' checked' : ''}><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span></label>
              <input type="text" class="bt-input" data-act="name" aria-label="항목 이름" value="${escapeHtml(e.name)}">
              <button type="button" class="bt-iconbtn" data-act="del" aria-label="이 항목 지우기" title="이 항목 지우기">${ico('xmark')}</button>
            </div>
            <div class="bt-blore-tags">
              <select class="bt-input" data-act="type" aria-label="켜지는 방식"><option value="key">🟢 키워드</option><option value="constant"${e.constant ? ' selected' : ''}>🔵 상시</option></select>
              <span class="bt-tag">${LORE_SRC_LABEL[e.src] || ''}</span>${e.applied ? '<span class="bt-tag">넣었어요</span>' : ''}
            </div>
            ${e.why || e.demoted ? `<p class="bt-note">${escapeHtml(e.why)}${e.demoted ? ` (상시가 ${LORE_MAX_CONSTANT}개를 넘어서 키워드로 바꿨어요)` : ''}</p>` : ''}
            <label class="bt-dir-f"><span>키워드 <small>한 줄에 하나. /…/ 는 정규식</small></span><textarea class="bt-input bt-read bt-editing bt-blore-keys" rows="${Math.min(7, Math.max(2, e.keys.length))}" data-act="keys" spellcheck="false">${escapeHtml(e.keys.join('\n'))}</textarea></label>
            <div class="bt-blore-notes">${loreItemNotesHtml(e, i)}</div>
            ${e.place ? `<div class="bt-place">${placeHtml(e.place, { kind: e.kind, rec: e.rec })}</div>` : ''}
            ${arr(e.dropped).length ? `<details class="bt-disclosure bt-disclosure-sm"><summary><span>시험에서 뺀 키워드 ${e.dropped.length}개</span>${ico('chevron-down')}</summary><ul class="bt-list">${e.dropped.map(d => `<li><code>${escapeHtml(d.key)}</code> ${escapeHtml(d.why)}</li>`).join('')}</ul></details>` : ''}
            <label class="bt-dir-f"><span>내용</span><textarea class="bt-input bt-read bt-editing" rows="3" data-act="content">${escapeHtml(e.content)}</textarea></label>
            ${e.check ? `<div class="bt-build-flag${verdict[e.check.verdict][2]}"><b>${ico(verdict[e.check.verdict][0])} ${verdict[e.check.verdict][1]}</b>${e.check.note ? `<p>${escapeHtml(e.check.note)}</p>` : ''}${e.check.fixed ? `<pre class="bt-paste">${escapeHtml(e.check.fixed)}</pre><button type="button" class="bt-btn bt-btn-sm" data-act="fix">${ico('check')}<span>이 내용으로 바꾸기</span></button>` : ''}</div>` : ''}
          </article>`).join('')}</div>
        <div class="bt-actions bt-actions-end">
          ${hasAi ? `<button type="button" class="bt-btn bt-btn-sm" id="bt_blore_verify">${ico('magnifying-glass-chart')}<span>AI 지식 다시 확인</span></button>` : ''}
          <button type="button" class="bt-btn bt-btn-sm" id="bt_blore_save">${ico('download')}<span>파일로 저장</span></button>
          <button type="button" class="bt-btn bt-btn-sm bt-btn-primary" id="bt_blore_apply">${ico('file-import')}<span>로어북에 넣기</span></button>
        </div>
        <p class="bt-note">${hasAi ? '<b>AI 지식 다시 확인</b>은 초안을 안 보여 주고 다시 물어본 뒤 비교해요(AI 2번). 원작 확인을 대신하지는 못해요. ' : ''}${v.world ? `<b>로어북에 넣기</b>는 연결된 “${escapeHtml(v.world)}”에 새 항목으로 추가해요. 도구 → 적용 기록에서 되돌릴 수 있어요.` : '이 캐릭터에 연결된 로어북이 없어요. <b>파일로 저장</b>한 뒤 실리태번 로어북 화면(🌐)의 가져오기로 불러오고 캐릭터에 연결하면 돼요.'}</p>
      </section>`;
    $id('blore_verify')?.addEventListener('click', runLoreVerify);
    $id('blore_save').addEventListener('click', saveLoreFile);
    $id('blore_apply').addEventListener('click', applyLoreSet);
    renderLoreCounts();
    growText(el);
    renderBuildProgress();
}

async function renderLoreCounts() {
    const v = loreView;
    if (!v || !$id('blore_count')) return;
    const on = v.set.entries.filter(e => e.on);
    $id('blore_count').innerHTML = `넣을 항목 <b>${on.length}</b> / ${v.set.entries.length}`;
    const fixed = on.filter(e => e.constant);
    const tok = fixed.length ? await countTokens(fixed.map(e => e.content).join('\n')).catch(() => 0) : 0;
    const el = $id('blore_tok');
    if (el && loreView === v) el.innerHTML = fixed.length ? `상시 ${fixed.length}개는 답장마다 약 <b>${tok.toLocaleString()}</b> 토큰을 써요.${fixed.length > LORE_MAX_CONSTANT ? ' 상시가 많으면 정작 중요한 설정이 묻혀요.' : ''}` : '상시 항목이 없어서 평소에는 토큰을 쓰지 않아요.';
}

function bindLoreMaker() {
    $id('blore_run')?.addEventListener('click', () => runLoreMaker());
    $id('blore_langs')?.addEventListener('change', () => { getSettings().loreKeyLangs = loreChecked('blore_langs'); saveSettings(); });
    $id('blore_name')?.addEventListener('change', (ev) => { getSettings().loreNameLang = ev.target.value; saveSettings(); });
    bindLoreFit();
    const el = $id('blore_result');
    if (!el) return;
    const entryOf = (t) => { const box = t.closest('.bt-blore-item'); return box && loreView ? { box, i: Number(box.dataset.i), e: loreView.set.entries[Number(box.dataset.i)] } : {}; };
    const setPlace = (x, place) => {
        x.e.place = place;
        if (x.e.applied) { x.e.stale = true; refresh(x); }
        x.box.querySelector('.bt-place').innerHTML = placeHtml(place, { kind: x.e.kind, rec: x.e.rec });
        saveLoreSoon();
    };
    const refresh = ({ box, i, e }) => { box.querySelector('.bt-blore-notes').innerHTML = loreItemNotesHtml(e, i); };
    el.addEventListener('input', (ev) => {
        const x = entryOf(ev.target);
        if (!x.e) return;
        const act = ev.target.dataset.act;
        if (x.e.applied && !x.e.stale && ['name', 'content', 'keys'].includes(act)) { x.e.stale = true; refresh(x); }
        if (act === 'name') x.e.name = ev.target.value;
        else if (act === 'content') { x.e.content = ev.target.value; delete x.e.check; }
        else if (act === 'keys') { x.e.keys = splitLoreKeys(ev.target.value); refresh(x); }
        else return;
        saveLoreSoon();
    });
    el.addEventListener('change', (ev) => {
        const x = entryOf(ev.target);
        if (!x.e) return;
        const place = x.e.place && placeEdit(x.e.place, ev.target);
        if (place) { setPlace(x, place); return; }
        if (ev.target.dataset.act === 'on') { x.e.on = ev.target.checked; x.box.classList.toggle('off', !x.e.on); }
        else if (ev.target.dataset.act === 'type') { x.e.constant = ev.target.value === 'constant'; x.e.demoted = false; if (x.e.applied) x.e.stale = true; refresh(x); }
        else if (ev.target.dataset.act === 'content') refresh(x);
        else return;
        renderLoreCounts();
        saveLoreSoon();
    });
    el.addEventListener('click', (ev) => {
        const b = ev.target.closest('button[data-act]');
        const x = b ? entryOf(b) : {};
        if (!x.e) return;
        if (b.dataset.act === 'prec') { setPlace(x, { ...x.e.rec }); return; }
        if (b.dataset.act === 'del') { loreView.set.entries.splice(x.i, 1); arr(loreView.conflicts).length && loreView.conflicts.splice(x.i, 1); }
        else if (b.dataset.act === 'dup') { x.e.content = removeSpans(x.e.content, descDupRows(x.e.content)).trim(); delete x.e.check; if (x.e.applied) x.e.stale = true; }
        else if (b.dataset.act === 'fix') { x.e.content = x.e.check.fixed; delete x.e.check; if (x.e.applied) x.e.stale = true; }
        renderLoreSet();
        saveLoreSoon();
    });
}

// --- making ---

/**
 * One rule for every keyword the AI writes. Endings and spelling variants that follow a rule are made by expandLoreKey;
 * the AI is asked for what only it can know: which words people use for this topic.
 */
function loreKeywordRules(langs, name) {
    const verb = 'Write a verb or adjective in DICTIONARY form behind "v:"; a program adds every ending. ';
    const how = {
        ko: `Korean: 6-15 lines. Nouns bare, without particles or 하다 (고백, 말다툼). ${verb}e.g. v:싸우다, v:다투다, v:화가 나다. Use v: only for verbs that point at this topic by themselves; with a one-syllable stem (가다, 쓰다, 듣다) write the whole phrase instead (v:편지를 쓰다). Add short forms, slang and loanword spellings people type (알바, 케이크, 케익).`,
        en: 'English: ONE regex per entry that holds all the words with their endings and irregular forms, e.g. /\\b(fight(s|ing)?|fought|argu(e|ed|es|ing|ments?)|punch(ed|es|ing)?|pissed off)\\b/i. Write out the forms instead of cutting a stem (universe is not university). British and American spelling: gr[ae]y, apologi[sz]e. No plain English words beside it.',
        ja: `Japanese: 6-15 lines. Nouns in each script people use for them: kanji, hiragana, katakana (喧嘩, けんか, ケンカ), and both okurigana spellings when they differ (取り扱い, 取扱い). ${verb}e.g. v:殴る, v:言い争う, v:怖い; add the kana spelling when people write the word in kana. Loanwords in their common katakana spellings.`,
        zh: `Simplified Chinese: 6-15 lines of words with two or more characters (打架, 争吵, 生气). A verb-object word that people split with other characters goes behind "v:" so that 吵了一架 or 洗个澡 is found too: v:吵架, v:生气, v:见面, v:道歉. Not for words that never split (学习, 喜欢, 讨厌). Add spoken forms as well as written ones. No traditional characters.`,
    };
    return [
        `KEYWORDS: write <keys_xx> for EVERY one of these languages, never leaving one empty: ${langs.map(l => LORE_LANG_EN[l]).join(', ')}. A language is not optional because the character comes from another country. One keyword per line.`,
        'Two people rarely choose the same word for the same thing, so cover the topic from several sides: its name and short names, how {{char}} calls it, everyday synonyms, what one does there or with it, the gestures and feelings of that situation, and what people say when they bring it up WITHOUT its name. In each language write what its speakers would really type, not a translation of the list before.',
        'CHECK each word: if it came up in a chat, would this entry\'s content help the next reply? If usually not, leave it out. A word that fits many topics belongs to none.',
        ...langs.map(l => `- ${how[l]}`),
        `Never use ${name}'s own name, {{user}}, {{char}}, single characters, or words that come up in any chat whatever the topic.`,
        'Outside English write a REGEX only for what plain words and v: cannot do: a one-character word (/猫(?!背)/) or a word that is part of another one, e.g. /그림(?!자)/ (picture, not shadow). Format /pattern/ or /pattern/i, every slash inside escaped as \\/. \\b works for Latin letters only. No ^ or $ anchors, no nested repeats, no g flag.',
        `TEST SENTENCES, run by a program: <fire> = two natural chat lines for EACH keyword language that must switch the entry on, one naming the topic and one that brings it up in other words. <nofire> = 1-3 lines where a similar-looking word means something else and the entry must stay off (사과 the fruit / the apology, 그림 / 그림자); needed for every short word.`,
    ].join('\n');
}

function loreSystem({ langs, useAi, char, cd, nameLang = 'ko', userOff = false }) {
    return withCustom(userRules(userOff, [
        `You write a SillyTavern lorebook for a fan-made roleplay bot of ${char.name}. The Description already carries the core character; the lorebook adds what is only needed when it comes up.`,
        'HOW IT WORKS: an entry\'s <content> is put into the prompt when one of its keywords appears in the recent chat (keyword entry), or always (constant entry). The AI never sees the entry name or its keywords, so each content must name its subject in the first words and make sense alone.',
        `WHAT TO WRITE: people and how {{char}} treats and addresses them, places, organizations, terms, abilities, past events, objects, situations with special behavior. As many as the material supports, at most ${LORE_MAX}. Never pad, never split one topic into several, never repeat what the Description or the existing lorebook already says.`,
        'CONTENT: 2-4 dense sentences or short lines. Facts plus how they show in play: how {{char}} reacts, what they avoid saying, what it changes in the scene. Where behavior depends on the moment, write it as "when X → does Y; but not when Z" and keep the rule and its exception in the same entry. A PERSON entry says how {{char}} addresses them, what {{char}} wants from or hides from them, and one concrete way it shows. Hostile or scheming people: give their aim and method, not just "cruel". A PLACE or OBJECT entry gives something to do or notice there, not an encyclopedia line. Never decide {{user}}\'s feelings, words or actions. No sexual content. Keep faults and hostility at canon strength.',
        `TYPE — decide for each entry: "constant" only when the AI would play almost ANY scene wrong without it (a world rule, a permanent condition, the current era) and the Description does not say it; at most ${LORE_MAX_CONSTANT}, often zero. Everything else is "keyword". Irrelevant text in every reply makes replies worse. <why>: one short Korean line for the choice.`,
        LORE_KIND_RULE,
        loreKeywordRules(langs, char.name),
        useAi ? 'SOURCES: the given material first. You may add canon you know yourself, only when you are confident; mark such an entry <src>ai</src> and give in <ask> 1-3 neutral questions that would check its facts without revealing the answer. Leave out what you are unsure of. Never mix versions of the work (comic / film / anime / game); follow the version named.'
            : 'SOURCES: ONLY the given material. Add nothing from your own memory.',
        '<src>: "sheet" (fact sheet or reference), "desc" (the Description), or "ai". Lines the creator rejected are wrong or unwanted: never use them. Fan interpretation only where the sheet has it, and say so in the content.',
        'If a story timepoint is given, nothing after it has happened.',
        caehGuide(cd), chosenDirectionBlock(cd), botTypeGuide(cd), NO_SHIP_RULE,
        englishTextRule(cd, '<content>', { strict: true }),
        `<name> is the entry's title, seen only by the creator: write it in ${LORE_NAME_RULE[nameLang] || LORE_NAME_RULE.ko}. <why> and <ask> are in Korean.`,
        'Output format (no markdown fences, no JSON):',
        useAi ? '<familiar>high | medium | low — how well you really know this character</familiar>\n<version>the work and version you followed (Korean, one line)</version>' : '',
        `<lore>\n<entry>\n<name></name>\n<type>keyword | constant</type>\n<kind></kind>\n<why></why>\n<src></src>\n${langs.map(l => `<keys_${l}>\none per line\n</keys_${l}>`).join('\n')}\n<fire>\none per line\n</fire>\n<nofire>\none per line\n</nofire>\n${useAi ? '<ask>\none per line\n</ask>\n' : ''}<content>\n</content>\n</entry>\n</lore>`,
    ].filter(Boolean).join('\n')), 'diet');
}

/** The Description a lorebook has to match: the new draft when there is one, else what the card says now. */
function loreDescNow(char) {
    const draft = buildResult?.avatar === char.avatar ? String((buildResult.view === 'fixed' && buildResult.review?.fixed) || buildResult.text || '').trim() : '';
    const card = String(cardFieldsNow(char)?.description || '').trim();
    return { text: draft || card, draft: !!draft && draft !== card };
}

async function runLoreMaker() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const langs = loreChecked('blore_langs');
    const src = loreChecked('blore_src');
    if (!langs.length) { toastr.warning('키워드 언어를 하나 이상 골라 주세요'); return; }
    if (!src.length) { toastr.warning('무엇으로 만들지 하나 이상 골라 주세요'); return; }
    if (factSaveTimer) await saveFactsNow();
    await saveSourceFromUI(false);
    await saveDirection();
    await flushLoreSave();
    const cd = await loadCharData(char);
    const facts = src.includes('sheet') && cd.buildFacts?.v === FACTS_VERSION ? arr(cd.buildFacts.rows) : [];
    const sheet = factsForWriter(facts);
    const refText = src.includes('sheet') ? String(cd.refText || '').trim() : '';
    const desc = src.includes('desc') ? loreDescNow(char).text : '';
    const useAi = src.includes('ai');
    if (!sheet.trim() && !refText && !desc && !useAi) { toastr.warning('고른 자료가 비어 있어요. 원작 자료나 Description을 넣거나, “AI가 아는 원작”을 체크해 주세요.'); return; }
    if (loreView?.avatar === char.avatar && loreView.set.entries.length && ctx().callGenericPopup) {
        const c = ctx();
        const r = await c.callGenericPopup('지금 로어북 초안이 새 초안으로 바뀌어요. 이미 로어북에 넣은 항목은 그대로 남아요. 계속할까요?', c.POPUP_TYPE.CONFIRM);
        if (r !== c.POPUP_RESULT.AFFIRMATIVE && r !== true && r !== 1) return;
    }
    if (running) return; // a second tap got here first while this one was preparing
    running = true;
    stopRequested = false;
    updateRunState();
    startBuildProgress('로어북 만드는 중', ['항목 쓰기', '키워드 시험하기'], 'blore_run', 'blore_prog');
    setBuildStep(0);
    try {
        await englishDirection(char, cd);
        const world = await resolveCharWorld(char).catch(() => '');
        const have = world ? Object.values((await loadWorld(world).catch(() => null))?.entries || {}).map(e => e.comment || arr(e.key).slice(0, 3).join(', ')).filter(Boolean) : [];
        const prompt = [
            `[Character: ${char.name}]`,
            cd.workTitle ? `[Work and version, named by the creator]\n${cd.workTitle}` : '',
            timePointBlock(cd),
            cd.authorNote ? `[Creator's note — overrides canon]\n${truncate(cd.authorNote, 3000)}` : '',
            sheet.trim() ? `[Fact sheet — checked by the creator]\n${sheet}` : '',
            facts.some(r => !r.on && !r.scene) ? `[Lines the creator rejected — never use]\n${facts.filter(r => !r.on && !r.scene).map(r => `- ${toInput(r.text)}`).join('\n')}` : '',
            refText ? `${sheet.trim() ? '[Reference material — use it for the people, places, terms and events the fact sheet leaves out. The sheet wins when they differ. Wikis mix in fan jokes and memes: leave those out]' : '[Reference material]'}\n${truncate(refText, sheet.trim() ? 8000 : 15000)}` : '',
            desc ? `[Description of this bot — do not repeat what it already says in full]\n${truncate(desc, 9000)}` : '',
            have.length ? `[Topics already in the linked lorebook — skip them]\n${truncate(have.map(x => `- ${x}`).join('\n'), 3000)}` : '',
            'Now write the lorebook.',
        ].filter(Boolean).join('\n\n');
        const userOff = !userAsked(cd, $id('build_req')?.value);
        const raw = await requestTagged({ system: loreSystem({ langs, useAi, char, cd, nameLang: loreNameLang(), userOff }), prompt, maxTokens: 12000, lastTag: 'lore', label: '📚 봇 만들기 · 로어북 만드는 중…' });
        if (stopRequested) throw new Error('중단됨');
        setBuildStep(1);
        const entries = dropCrossKeys(parseLoreDraft(raw, langs, loreNames())).map(e => (userOff ? { ...e, content: userOutOfText(e.content).text } : e)).filter(e => e.content);
        if (!entries.length) throw new Error('로어북 결과가 비어 있어요');
        await fillLoreKeys(entries, langs, char, cd);
        if (getCurrentCharacter()?.avatar !== char.avatar) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
        loreView = { avatar: char.avatar, set: { entries, langs, familiar: useAi ? familiarity(raw) : '', version: useAi ? truncate(pickTag(raw, 'version'), 120) : '', time: Date.now() }, conflicts: [] };
        loreView.set.nameLang = loreNameLang();
        saveLoreSoon();
        await flushLoreSave();
        await findLoreConflicts(char);
        endBuildProgress();
        $id('blore_prog').innerHTML = '';
        renderLoreSet();
        const dropped = entries.reduce((n, e) => n + e.dropped.length, 0);
        setStatus(`✅ 로어북 초안 ${entries.length}개 (상시 ${entries.filter(e => e.constant).length} · 키워드 ${entries.filter(e => !e.constant).length})${dropped ? ` · 안 맞는 키워드 ${dropped}개는 뺐어요` : ''}`);
        scrollPanelTo($id('blore_result'));
    } catch (e) {
        buildFail(e, '로어북 만들기 실패', runLoreMaker, 'blore_prog', () => { $id('blore_prog').innerHTML = ''; });
    } finally {
        endBuildProgress();
        running = false;
        updateRunState();
    }
}

/** Reads the comparison: { id: { verdict, note, fixed } }. */
function parseLoreVerify(raw) {
    const out = {};
    for (const m of String(raw || '').matchAll(/<result>([\s\S]*?)<\/result>/gi)) {
        const id = Number((pickTag(m[1], 'id').match(/\d+/) || [])[0]);
        const verdict = (pickTag(m[1], 'verdict').toLowerCase().match(/ok|unsure|wrong/) || [])[0];
        if (id && verdict) out[id] = { verdict, note: truncate(pickTag(m[1], 'note'), 300), fixed: verdict === 'ok' ? '' : pickTag(m[1], 'fixed') };
    }
    return out;
}

/** Asks the check questions again WITHOUT showing the draft, then compares (Chain-of-Verification). */
async function runLoreVerify() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    const v = loreView;
    if (!char || !v || v.avatar !== char.avatar) return;
    const list = v.set.entries.filter(e => e.src === 'ai' && arr(e.ask).length);
    if (!list.length) { toastr.info('다시 물어볼 질문이 있는 AI 지식 항목이 없어요'); return; }
    running = true;
    stopRequested = false;
    updateRunState();
    startBuildProgress('AI 지식 다시 확인하는 중', ['초안 없이 다시 물어보기', '초안과 비교하기'], 'blore_verify', 'blore_prog');
    setBuildStep(0);
    try {
        const cd = await loadCharData(char);
        const about = [`[Character: ${char.name}]`, `[Work and version]\n${cd.workTitle || v.set.version || 'not given'}`, timePointBlock(cd)].filter(Boolean).join('\n\n');
        const questions = list.map(e => arr(e.ask).map((q, n) => `${e.id}-${n + 1}. ${q}`).join('\n')).join('\n');
        const answers = pickTag(await requestTagged({
            system: 'You answer factual questions about an existing work of fiction. Answer each one briefly on its own. If you do not clearly remember, answer "모름"; a wrong guess is worse. Output: <answers> one line per question, "number. answer" in Korean </answers>',
            prompt: `${about}\n\n[Questions]\n${questions}`, maxTokens: 4000, lastTag: 'answers', label: '🔎 로어북 · 초안 없이 다시 물어보는 중…',
        }), 'answers');
        if (stopRequested) throw new Error('중단됨');
        if (!answers) throw new Error('다시 확인한 답이 비어 있어요');
        setBuildStep(1);
        const got = parseLoreVerify(await requestTagged({
            system: ['You compare lorebook entries with answers that were given independently, without seeing the entries.',
                'verdict "ok": the answers support the entry. "unsure": the answer is 모름, or does not settle it. "wrong": an answer contradicts the entry.',
                'note: one short Korean line naming the exact point. fixed: for unsure/wrong, the full entry content with ONLY the doubtful claim removed or corrected, same language and style; empty when ok.',
                'Output one block per entry: <result><id>number</id><verdict></verdict><note></note><fixed></fixed></result>'].join('\n'),
            prompt: `[Entries]\n${list.map(e => `#${e.id} ${e.name}\n${e.content}`).join('\n\n')}\n\n[Questions]\n${questions}\n\n[Independent answers]\n${answers}`,
            maxTokens: 6000, isCut: (x) => Object.keys(parseLoreVerify(x)).length < list.length, label: '🔎 로어북 · 초안과 비교하는 중…',
        }));
        if (loreView !== v) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
        const n = list.filter(e => got[e.id]);
        if (!n.length) throw new Error('비교 결과가 비어 있어요');
        for (const e of n) e.check = { ...got[e.id], fixed: charNameToMacro(got[e.id].fixed, char) };
        saveLoreSoon();
        endBuildProgress();
        $id('blore_prog').innerHTML = '';
        renderLoreSet();
        const bad = n.filter(e => e.check.verdict !== 'ok').length;
        setStatus(`✅ AI 지식 ${n.length}개를 다시 확인했어요${bad ? ` — ${bad}개는 직접 확인해 주세요` : ''}`);
        scrollPanelTo($id('blore_result'));
    } catch (e) {
        buildFail(e, 'AI 지식 다시 확인 실패', runLoreVerify, 'blore_prog', () => { $id('blore_prog').innerHTML = ''; });
    } finally {
        endBuildProgress();
        running = false;
        updateRunState();
    }
}

// --- adding / saving ---

/** Ticked entries that can work: a name, a content, and a keyword unless 상시. */
function usableLore(list) {
    return arr(list).filter(e => e.on && String(e.name).trim() && String(e.content).trim() && (e.constant || e.keys.length));
}

function saveLoreFile() {
    const list = usableLore(loreView?.set.entries);
    if (!list.length) { toastr.warning('저장할 항목이 없어요. 넣을 항목을 체크해 주세요.'); return; }
    const name = String(getCurrentCharacter()?.name || '캐릭터').replace(/[\\/:*?"<>|]/g, '_');
    const url = URL.createObjectURL(new Blob([JSON.stringify(loreFile(list), null, 4)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name}_${LORE_FILE_WORD[loreView.set.nameLang || loreNameLang()] || LORE_FILE_WORD.ko}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toastr.success(`${list.length}개를 파일로 저장했어요. 실리태번 로어북 화면의 가져오기로 불러오세요.`);
}

async function applyLoreSet() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    const v = loreView;
    if (!char || !v || v.avatar !== char.avatar) return;
    const list = usableLore(v.set.entries).filter(e => !e.applied);
    if (!list.length) { toastr.info('새로 넣을 항목이 없어요. 넣을 항목을 체크했는지, 키워드가 있는지 확인해 주세요.'); return; }
    const world = await resolveCharWorld(char);
    if (!world) { toastr.warning('이 캐릭터에 연결된 로어북이 없어요. “파일로 저장”을 쓰거나, 캐릭터 편집 화면의 🌐 버튼으로 연결한 뒤 다시 눌러 주세요.'); return; }
    running = true; // no second press, no other job while entries are being added
    updateRunState();
    let n = 0;
    try {
        for (const e of list) {
            const uid = await addLoreEntry(world, { comment: e.name.trim(), keys: [...e.keys], content: e.content, extra: loreEntryOptions(e) });
            e.logId = await logApply(char, { kind: 'lore', label: `로어북: ${e.name.trim()} (봇 만들기)`, world, uid, keys: [...e.keys], after: e.content });
            e.applied = true;
            n++;
        }
        toastr.success(`로어북 “${world}”에 ${n}개를 넣었어요`);
    } catch (e) {
        btError(`로어북에 넣기 실패 (${n}개는 넣었어요): ${e.message}`);
    } finally {
        running = false;
        updateRunState();
        await saveLoreView(v); // also when another character was opened while adding: else the entries could be added twice
        if (loreView === v) { await findLoreConflicts(char); renderLoreSet(); }
    }
}
