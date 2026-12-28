// ---------------------------------------------------------------------------
// 기존 로어북 맞추기 (v4.26.0): after a new Description the old lorebook may contradict it. The AI compares every
// entry with the Description and proposes a new text without repeats, more keywords, another place / order / depth /
// constant setting (22-lore-place.js), or switching the entry off.
// Nothing changes until the creator presses 적용; every change can be undone from 적용 기록.
// ---------------------------------------------------------------------------

const LORE_FIT_BATCH = 10;
const LORE_FIT_CHARS = 12000;
// AI calls per press; a bigger lorebook goes on with "이어서"
const LORE_FIT_CALLS = 3;

let loreFit = null; // { avatar, items, langs, rest, draft, time }
let loreFitTimer = 0;

/** Entries in groups that fit one request. */
function fitBatches(items) {
    const out = [];
    let size = 0;
    for (const x of items) {
        const n = x.before.length + x.beforeKeys.join('').length;
        if (!out.length || out.at(-1).length >= LORE_FIT_BATCH || size + n > LORE_FIT_CHARS) { out.push([]); size = 0; }
        out.at(-1).push(x);
        size += n;
    }
    return out;
}

/** The creator's keywords stay unless the AI named them as wrong; new ones follow. Never leaves an entry without keywords. */
function fitKeys(old, add, drop) {
    const low = (k) => String(k).trim().toLowerCase();
    const out = new Set(arr(drop).map(low));
    const kept = arr(old).filter(k => !out.has(low(k)));
    const have = new Set(kept.map(low));
    const next = [...kept, ...arr(add).filter(k => !have.has(low(k)) && !out.has(low(k)))];
    return next.length ? next : [...arr(old)];
}

/** {{macros}} and template tags of the old text that are missing in the new one. */
function lostMacros(before, after) {
    return [...new Set(String(before).match(/\{\{[^{}]+\}\}|<%[\s\S]*?%>/g) || [])].filter(m => !String(after).includes(m));
}

/** Reads one answer into the batch's entries. Returns the ones the AI judged. */
function parseLoreFit(raw, batch, langs, names = {}) {
    const lines = (t, tag) => pickTag(t, tag).split('\n').map(x => x.trim().replace(/^[-*•·]\s+/, '')).filter(x => x && !/^(없음|none|n\/a|-)$/i.test(x));
    const out = new Map();
    for (const [, t] of String(raw || '').matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
        const x = batch.find(b => b.id === Number((pickTag(t, 'id').match(/\d+/) || [])[0]));
        const said = (pickTag(t, 'verdict').toLowerCase().match(/keep|fix|off/) || [])[0];
        if (!x || !said || out.has(x.id)) continue;
        const nofire = lines(t, 'nofire').slice(0, 5);
        const got = readLangKeys(t, langs, { fire: lines(t, 'fire').slice(0, 8), nofire, ...names });
        const content = said === 'fix' ? charNameToMacro(pickTag(t, 'content'), getCurrentCharacter()) : '';
        let text = content || x.before;
        const rows = arr(x.dupRows);
        const cutText = !content && rows.length ? removeSpans(x.before, rows).trim() : '';
        if (cutText) text = cutText; // the AI left word-for-word repeats in: take them out here
        const off = said === 'off' || (!content && rows.length > 0 && !cutText);
        const dup = [...new Set([...rows.map(r => r.text), ...lines(t, 'dup')])].slice(0, 8);
        const old = x.beforeKeys.filter(k => k[0] === '/' || !LORE_SCRIPT.ja.test(k)); // kanji alone does not tell Japanese from Chinese
        const keys = fitKeys(x.beforeKeys, got.keys, [...splitLoreKeys(pickTag(t, 'drop_keys')), ...deadKeys(x.beforeKeys)]);
        const kind = loreKindOf(pickTag(t, 'kind'));
        const type = (pickTag(t, 'type').toLowerCase().match(/constant|keyword/) || [])[0];
        let rec = null;
        if (x.was) {
            rec = placeFor(kind, type ? type === 'constant' || !keys.length : x.was.constant, x.was);
            if (x.wholeOn && wholeWordsHurt(keys)) rec.whole = false;
        }
        out.set(x.id, {
            ...x, dupRows: undefined, dup, kind, rec, place: rec ? { ...rec } : null, verdict: off ? 'off' : text.trim() !== x.before.trim() ? 'fix' : 'keep', why: said === 'keep' && rows.length ? (off ? '내용이 전부 Description에 이미 있어요.' : 'Description에 이미 있는 문장만 뺐어요.') : truncate(pickTag(t, 'why'), 250),
            text, keys, dropped: got.dropped, fire: lines(t, 'fire').slice(0, 8), nofire,
            missing: got.missing.filter(l => !['ko', 'en'].includes(l) || !old.some(k => loreScripts(k).includes(l))),
        });
    }
    return [...out.values()].map(x => ({ ...x, on: x.verdict !== 'off' && fitChanged(x) }));
}

const fitChanged = (x) => x.text.trim() !== x.before.trim() || x.keys.join('\n') !== x.beforeKeys.join('\n') || !samePlace(x.was, x.place);

/** Regex keywords SillyTavern cannot read: they never fire. */
const deadKeys = (keys) => arr(keys).filter(k => k[0] === '/' && /못 읽어요|문법/.test(checkLoreKey(k).why || ''));

/** New 상시 suggestions only while the lorebook has room for them. */
function capConstants(items) {
    let room = LORE_MAX_CONSTANT - items.filter(x => x.verdict !== 'off' && x.was?.constant && x.place?.constant).length;
    for (const x of items) {
        if (x.applied || x.verdict === 'off' || !x.rec?.constant || x.was.constant || !x.place.constant) continue;
        if (room > 0) { room--; continue; }
        x.rec.constant = false; x.place.constant = false;
        x.on = fitChanged(x);
    }
    return items;
}

function loreFitSystem({ langs, char, cd }) {
    return withCustom([
        `You update the existing SillyTavern lorebook of a roleplay bot of ${char.name} so that it agrees with the bot's NEW Description.`,
        'The new Description is the standard for who {{char}} is: personality, speech, forms of address, relationships, past, timepoint. An entry is put into the prompt next to it, so a contradiction makes the bot act two ways.',
        'VERDICT for each entry. "keep": it agrees with the Description. "fix": something in it contradicts the Description, repeats what the Description already says in full, or the text is not in English. "off": the whole entry is about something the new Description rules out, so nothing useful would be left; use it rarely.',
        'WHAT IS NOT A PROBLEM: a detail the Description simply does not mention. Side characters, places, world rules and AU settings are the creator\'s own decisions: keep them. Mixed feelings and a hidden side are character, not a contradiction.',
        'REPEATS: the Description is sent with every reply, so a sentence that says the same thing in an entry is paid for twice. Check EVERY entry for it, also when the entry says it in another language or other words. Copy each repeating sentence of the entry into <dup>, one per line, and leave it out of the new text ("fix"); when nothing else would be left, "off". A sentence that adds a detail, a reason or an exception is not a repeat: keep the added part. The program already lists the word-for-word ones.',
        'HOW TO FIX: change only what the verdict needs and carry over every other fact, rule, macro, tag and format. Use only the entry, the Description and the creator\'s note; add no canon of your own. Write what {{char}} does ("when X → does Y"), at the strength the Description gives. Forbid something only for a real character break, and say what happens instead. The first words name the subject. Never decide {{user}}\'s feelings, words or actions. <content> is the full new text, for "fix" only.',
        `SETTINGS: judge them again against the Description. ${LORE_KIND_RULE} Choose by what the entry is after your fix. <type>: "constant" only when almost any scene goes wrong without it and the Description does not say it (at most ${LORE_MAX_CONSTANT} in a lorebook), else "keyword".`,
        loreKeywordRules(langs, char.name),
        'Every entry gets keywords, also with "keep"; entries you leave constant and "off" may leave them empty. The existing keywords stay by themselves: do not repeat them, except that a language is never left empty, so repeat one there when nothing is missing. <drop_keys>: existing keywords that fire at the wrong time or belong to a setting that is gone; usually empty.',
        NO_SHIP_RULE,
        englishTextRule(cd, '<content>'), USER_EDIT_RULE,
        '<why> is one short Korean sentence naming the exact point that clashed, or why it can stay.',
        'Output one block per entry, all entries, in order (no markdown fences):',
        `<fit>\n<item>\n<id>number</id>\n<verdict>keep | fix | off</verdict>\n<kind></kind>\n<type>keyword | constant</type>\n<why></why>\n<dup></dup>\n${langs.map(l => `<keys_${l}>\none per line\n</keys_${l}>`).join('\n')}\n<drop_keys></drop_keys>\n<fire>\none per line\n</fire>\n<nofire></nofire>\n<content></content>\n</item>\n</fit>`,
    ].filter(Boolean).join('\n'), 'diet');
}

/** Asks once for what is still open, all entries together: languages without a keyword, test sentences nothing answers to, Korean prose in a new entry. A failure only leaves the warning. */
async function fillLoreKeys(list, langs, char, cd = null) {
    const todo = arr(list).filter(e => e.verdict !== 'off').map(e => {
        const always = e.was ? e.place.constant : e.constant;
        const silent = always ? [] : silentLines(e, langs);
        return { e, silent, langs: always ? [] : [...new Set([...arr(e.missing), ...silent.map(x => loreLineLang(x, langs))])], prose: e.content && koreanLines(e.content).length > 0 };
    });
    const need = todo.filter(x => x.langs.length || x.prose).slice(0, 30);
    if (!need.length || stopRequested) return;
    try {
        const raw = await requestTagged({
            system: ['You write missing trigger keywords for SillyTavern lorebook entries.', loreKeywordRules(langs, char.name),
                'For each entry write ONLY the languages listed under "write". "must fire on" = chat lines that no keyword answers to yet: add a word that is in them and points at this topic.',
                need.some(x => x.prose) ? `Where "translate" is listed, also give the full entry text again as <content>, same facts and line breaks. ${englishTextRule(cd, '<content>', { strict: true })}` : '',
                'Output: <more>, then per entry <item><id>number</id><keys_xx>one per line</keys_xx><content>only when asked</content></item>, then </more>'].filter(Boolean).join('\n'),
            prompt: need.map(({ e, silent, langs: l, prose }, i) => `#${i + 1} ${e.name}\nwrite: ${[...l.map(x => `keys_${x}`), prose ? 'translate' : ''].filter(Boolean).join(', ')}${silent.length ? `\nmust fire on: ${silent.slice(0, 4).join(' / ')}` : ''}\nkeywords now: ${e.keys.slice(0, 12).join(', ')}\n${prose ? e.content : truncate(e.text || e.content, 400)}`).join('\n\n'),
            maxTokens: 5000, lastTag: 'more', label: '🔑 로어북 · 빠진 키워드 채우는 중…',
        });
        for (const [, t] of raw.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
            const x = need[Number((pickTag(t, 'id').match(/\d+/) || [])[0]) - 1];
            if (!x) continue;
            const { e } = x;
            const english = x.prose ? charNameToMacro(pickTag(t, 'content'), getCurrentCharacter()) : '';
            if (english && koreanLines(english).length < koreanLines(e.content).length && !lostMacros(e.content, english).length) e.content = english;
            const got = readLangKeys(t, x.langs, { nofire: e.nofire, ...loreNames() });
            const had = e.keys.length;
            e.keys = fitKeys(e.keys, got.keys, []);
            e.missing = arr(e.missing).filter(l => got.missing.includes(l));
            if (e.keys.length > had) e.on = true;
        }
    } catch (err) {
        if (stopRequested || err.message === '중단됨') throw err;
        console.warn(LOG, 'missing keywords failed', err);
    }
}

/** Entries of the lorebooks linked to this character. Global, persona and chat books belong to other bots too. */
async function loreFitEntries(char) {
    const books = await getLinkedBooks(char);
    const out = [];
    for (const b of books.filter(x => ['char', 'extra', 'manual'].includes(x.kind) && !x.readonly)) {
        const data = await loadWorld(b.name);
        for (const e of Object.values(data?.entries || {})) {
            if (e.disable || !String(e.content || '').trim()) continue;
            const beforeKeys = arr(e.key).map(String);
            out.push({ book: b.name, uid: e.uid, name: String(e.comment || beforeKeys[0] || `#${e.uid}`), constant: !!e.constant, before: String(e.content), beforeKeys, was: placeNow(e) });
        }
    }
    return { items: out.map((x, i) => ({ id: i + 1, ...x })), embedded: books.some(b => b.kind === 'embedded') };
}

const fitId = (x) => `${x.book}\n${x.uid}`;

async function runLoreFit({ more = false } = {}) {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const langs = more && loreFit ? loreFit.langs : loreChecked('blore_langs');
    if (!langs.length) { toastr.warning('키워드 언어를 하나 이상 골라 주세요'); return; }
    const desc = loreDescNow(char);
    if (!desc.text) { toastr.warning('맞출 Description이 없어요. 먼저 Description을 만들거나 카드에 적어 주세요.'); return; }
    running = true; // reading the books takes a moment: no second press meanwhile
    stopRequested = false;
    updateRunState();
    try {
        const found = await loreFitEntries(char);
        if (!found.items.length) {
            toastr.warning(found.embedded ? '로어북이 카드 안에만 들어 있어서 고칠 수 없어요. 실리태번 캐릭터 편집 화면의 🌐 버튼으로 가져와 연결한 뒤 다시 눌러 주세요.' : '이 캐릭터에 연결된 로어북 항목이 없어요. “로어북 만들기”로 새로 만들어 주세요.');
            return;
        }
        const old = more && loreFit?.avatar === char.avatar ? loreFit.items : [];
        const seen = new Set(old.map(fitId));
        const first = Math.max(0, ...old.map(x => x.id)) + 1;
        const todo = found.items.filter(x => !seen.has(fitId(x))).map((x, i) => ({ ...x, id: first + i }));
        if (!todo.length) { // the entries that were left are gone from the lorebook by now
            loreFit.rest = 0;
            await saveLoreFit();
            renderLoreFit();
            toastr.info('남은 항목이 없어요. 모두 비교했어요.');
            return;
        }
        const g = wiGlobals(await worldInfoModule().catch(() => null));
        for (const x of todo) { x.wholeOn = x.was.whole ?? g.wholeWords; x.dupRows = descDupRows(x.before, desc.text); }
        const repeats = todo.filter(x => x.dupRows.length).length;
        const batches = fitBatches(todo);
        const now = batches.slice(0, LORE_FIT_CALLS);
        const c = ctx();
        if (!more && c.callGenericPopup) {
            const ok = saidYes(await c.callGenericPopup(`<h3>기존 로어북을 맞춰 볼까요?</h3><p>항목 ${todo.length}개를 ${desc.draft ? '방금 만든 새 Description' : '지금 카드의 Description'}과 비교해요. AI를 <b>${now.length}번</b> 불러요${batches.length > now.length ? `(먼저 ${now.flat().length}개, 나머지는 이어서 할 수 있어요)` : ''}.</p><p>부딪히는 내용, 겹치는 문장, 키워드, 위치·상시·순서·깊이를 봐요.${repeats ? ` Description과 같은 문장이 있는 항목이 이미 <b>${repeats}개</b> 보여요.` : ''}</p><p>키워드 언어: ${langs.map(l => LORE_LANGS[l]).join('·')}</p><p>결과를 보여 주기만 하고, 로어북은 <b>적용</b>을 눌러야 바뀌어요.${loreFit?.items.length ? ' 앞에 맞춰 본 결과는 새 결과로 바뀌어요.' : ''}</p>`, c.POPUP_TYPE.CONFIRM, '', { okButton: '맞춰 보기', cancelButton: '그만두기' }));
            if (!ok) return;
        }
        const cd = await loadCharData(char);
        startBuildProgress('기존 로어북 맞추는 중', ['항목 비교하기', '빠진 키워드 채우기'], 'blore_fitrun', 'blore_prog');
        const got = [];
        let failed = null;
        for (const [i, batch] of now.entries()) {
            setBuildStep(0, `${i + 1}/${now.length}`);
            try {
                const raw = await requestTagged({
                    system: loreFitSystem({ langs, char, cd }),
                    prompt: [
                        `[Character: ${char.name}]`, timePointBlock(cd),
                        cd.authorNote ? `[Creator's note — deliberate settings, they win]\n${truncate(cd.authorNote, 2000)}` : '',
                        `[NEW Description — the standard]\n${truncate(desc.text, 12000)}`,
                        `[Lorebook entries]\n${batch.map(x => `#${x.id} ${x.name} (${placeEn(x.was)})\nkeywords: ${x.beforeKeys.slice(0, 40).join(', ') || 'none'}${x.dupRows.length ? `\nalready in the Description: ${x.dupRows.slice(0, 5).map(r => truncate(r.text, 200)).join(' / ')}` : ''}\ntext:\n${x.before}`).join('\n\n')}`,
                        `Now judge entries ${batch.map(x => `#${x.id}`).join(', ')}.`,
                    ].filter(Boolean).join('\n\n'),
                    maxTokens: 12000, lastTag: 'fit', label: `📚 로어북 · 새 Description과 비교하는 중 (${i + 1}/${now.length})…`,
                });
                if (stopRequested) throw new Error('중단됨');
                got.push(...parseLoreFit(raw, batch, langs, loreNames()));
            } catch (e) { failed = e; break; }
        }
        if (!got.length) throw failed || new Error('비교 결과가 비어 있어요');
        if (!failed) { setBuildStep(1); await fillLoreKeys(got, langs, char, cd).catch(e => { failed = e; }); }
        if (getCurrentCharacter()?.avatar !== char.avatar) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
        loreFit = { avatar: char.avatar, items: capConstants([...old, ...got]), langs, draft: desc.draft, rest: todo.length - got.length, time: Date.now() };
        await saveLoreFit();
        endBuildProgress();
        $id('blore_prog').innerHTML = '';
        renderLoreFit();
        const n = got.filter(x => x.verdict === 'off' || fitChanged(x)).length;
        setStatus(`${failed ? '⚠️' : '✅'} 로어북 ${got.length}개를 비교했어요. 바꿀 것 ${n}개${failed ? ` · 중간에 멈췄어요: ${failed.message}` : ''}`);
        scrollPanelTo($id('blore_fit'));
    } catch (e) {
        buildFail(e, '기존 로어북 맞추기 실패', () => runLoreFit({ more }), 'blore_prog', () => { $id('blore_prog').innerHTML = ''; });
    } finally {
        endBuildProgress();
        running = false;
        updateRunState();
    }
}

// --- screen ---

async function saveLoreFit(v = loreFit) {
    clearTimeout(loreFitTimer);
    loreFitTimer = 0;
    if (!v) return;
    const char = { avatar: v.avatar };
    const cd = await loadCharData(char);
    cd.buildLoreFit = v;
    await saveCharData(char, cd, { hand: ['buildLoreFit'] });
}

async function fillLoreFit(char) {
    if (loreFit?.avatar !== char?.avatar) {
        if (loreFitTimer) await saveLoreFit();
        const cd = char ? await loadCharData(char) : null;
        if (getCurrentCharacter()?.avatar !== char?.avatar) return; // another character was opened meanwhile
        loreFit = cd?.buildLoreFit?.avatar === char?.avatar && arr(cd?.buildLoreFit?.items).length ? cd.buildLoreFit : null;
        if (loreFit) markFitApplied(cd);
    }
    renderLoreFit();
}

/** "적용했어요" follows 적용 기록: when everything was undone, the entry can be applied again. */
function markFitApplied(cd) {
    const undone = new Set(arr(cd?.applyLog).filter(x => x.undone).map(x => x.id));
    for (const x of loreFit.items) if (x.applied && arr(x.logIds).length && x.logIds.every(id => undone.has(id))) { x.applied = false; x.logIds = []; }
}

function syncLoreFit(cd) {
    if (!loreFit || loreFit.avatar !== getCurrentCharacter()?.avatar) return;
    const was = loreFit.items.filter(x => x.applied).length;
    markFitApplied(cd);
    if (was !== loreFit.items.filter(x => x.applied).length) renderLoreFit();
}

function fitNotes(x) {
    const out = [];
    const always = x.place ? x.place.constant : x.constant;
    if (!always && !x.keys.length) out.push('키워드가 없어서 켜질 수 없어요. 적용해도 상시는 그대로 둬요');
    if (arr(x.missing).length && !always && x.verdict !== 'off') out.push(`${x.missing.map(l => LORE_LANGS[l]).join('·')} 키워드가 없어요`);
    const lost = lostMacros(x.before, x.text).filter(m => !arr(x.dup).some(d => d.includes(m)));
    if (lost.length) out.push(`원래 글의 ${lost.slice(0, 3).map(m => `<code>${escapeHtml(m)}</code>`).join(' ')}가 빠졌어요`);
    if (x.text.length < x.before.length * 0.4) out.push('원래 글보다 많이 짧아졌어요. 빠진 설정이 없는지 봐 주세요');
    out.push(...descDupNotes(descDupRows(x.text)));
    for (const k of noisyKeys(x.keys).slice(0, 2)) out.push(`<code>${escapeHtml(k.key)}</code> 최근 대화 ${k.of}개 중 ${k.n}개에서 켜져요`);
    for (const k of x.keys) { const r = checkLoreKey(k, loreNames()); if (r.why) out.push(`<code>${escapeHtml(k)}</code> ${escapeHtml(r.why)}`); }
    return out.length ? `<div class="bt-build-flag warn"><b>${ico('triangle-exclamation')} 확인할 것</b><ul class="bt-list">${out.map(n => `<li>${n}</li>`).join('')}</ul></div>` : '';
}

function renderLoreFit() {
    const el = $id('blore_fit');
    if (!el) return;
    const v = loreFit;
    if (!v || v.avatar !== getCurrentCharacter()?.avatar) { el.innerHTML = ''; return; }
    const show = v.items.filter(x => x.verdict === 'off' || fitChanged(x));
    const same = v.items.filter(x => !show.includes(x));
    const label = { fix: ['고칠 곳 있음', ' warn'], keep: ['내용은 그대로', ''], off: ['안 맞는 항목', ' warn'] };
    const itemHtml = (x) => {
        const add = x.keys.filter(k => !x.beforeKeys.includes(k)).length;
        const cut = x.beforeKeys.filter(k => !x.keys.includes(k)).length;
        return `
          <article class="bt-blore-item${x.on || x.applied ? '' : ' off'}" data-id="${x.id}">
            <div class="bt-fit-head">
              <label class="bt-fixcheck" title="적용할 항목"><input type="checkbox" data-act="on" aria-label="이 항목 적용하기"${x.on ? ' checked' : ''}${x.applied ? ' disabled' : ''}><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span><b>${escapeHtml(x.name)}</b></label>
            </div>
            <div class="bt-blore-tags"><span class="bt-tag${label[x.verdict][1]}">${label[x.verdict][0]}</span>${x.constant ? '<span class="bt-tag">🔵 상시</span>' : ''}${arr(x.dup).length ? `<span class="bt-tag warn">Description과 겹침 ${x.dup.length}</span>` : ''}${x.verdict !== 'off' && !samePlace(x.was, x.place) ? '<span class="bt-tag">설정 제안</span>' : ''}${add ? `<span class="bt-tag">키워드 +${add}</span>` : ''}${cut ? `<span class="bt-tag">키워드 −${cut}</span>` : ''}${x.applied ? '<span class="bt-tag">적용했어요</span>' : ''}</div>
            ${x.why ? `<p class="bt-note">${escapeHtml(x.why)}</p>` : ''}
            ${arr(x.dup).length ? `<details class="bt-disclosure bt-disclosure-sm"><summary><span>겹치는 문장 ${x.dup.length}개</span>${ico('chevron-down')}</summary><ul class="bt-list">${x.dup.map(d => `<li>${escapeHtml(truncate(d, 300))}</li>`).join('')}</ul></details>` : ''}
            ${x.verdict === 'off' ? `<p class="bt-note">${x.applied ? '이 항목을 <b>껐어요</b>. 지우지는 않았어요.' : '체크하고 적용하면 이 항목을 <b>꺼요</b>. 지우지는 않아요.'}</p>` : `
            <div class="bt-fit-notes">${fitNotes(x)}</div>
            <label class="bt-dir-f"><span>키워드 <small>한 줄에 하나. /…/ 는 정규식</small></span><textarea class="bt-input bt-read bt-editing bt-blore-keys" rows="${Math.min(8, Math.max(2, x.keys.length))}" data-act="keys" spellcheck="false"${x.applied ? ' readonly' : ''}>${escapeHtml(x.keys.join('\n'))}</textarea></label>
            ${x.verdict === 'fix' ? `<label class="bt-dir-f"><span>고친 내용</span><textarea class="bt-input bt-read bt-editing" rows="3" data-act="text"${x.applied ? ' readonly' : ''}>${escapeHtml(x.text)}</textarea></label>` : ''}
            ${x.place ? `<div class="bt-place">${fitPlaceHtml(x)}</div>` : ''}`}
            <details class="bt-disclosure bt-disclosure-sm"><summary><span>원래 항목 보기</span>${ico('chevron-down')}</summary><p class="bt-note">키워드: ${escapeHtml(x.beforeKeys.join(', ') || '없음')}</p><pre class="bt-paste">${escapeHtml(x.before)}</pre></details>
          </article>`;
    };
    const open = show.filter(x => !x.applied);
    el.innerHTML = `
      <section class="bt-card bt-blore">
        <div class="bt-diet-head"><h4>${ico('arrows-rotate')} 기존 로어북 맞추기</h4><span class="bt-diet-tok">바꿀 것 <b>${show.length}</b> / ${v.items.length}</span></div>
        ${v.draft ? '<p class="bt-note">아직 카드에 안 넣은 새 Description에 맞췄어요. Description도 함께 넣어 주세요.</p>' : ''}
        ${show.length ? `<div class="bt-stack">${show.map(itemHtml).join('')}</div>` : `<p class="bt-note bt-blore-ok">${ico('circle-check')} 부딪히거나 겹치는 항목이 없고, 설정도 그대로 좋아요.</p>`}
        ${same.length ? `<details class="bt-disclosure bt-disclosure-sm"><summary><span>그대로 둔 항목 ${same.length}개</span>${ico('chevron-down')}</summary><ul class="bt-list">${same.map(x => `<li><b>${escapeHtml(x.name)}</b> ${escapeHtml(x.why)}</li>`).join('')}</ul></details>` : ''}
        <div class="bt-actions bt-actions-end">
          ${v.rest > 0 ? `<button type="button" class="bt-btn bt-btn-sm" id="bt_blore_fitmore">${ico('forward')}<span>남은 ${v.rest}개 이어서</span></button>` : ''}
          ${open.length ? `<button type="button" class="bt-btn bt-btn-sm bt-btn-primary" id="bt_blore_fitapply">${ico('check')}<span>체크한 항목 적용</span></button>` : ''}
        </div>
        <p class="bt-note">적용한 것은 <b>도구 → 적용 기록</b>에서 하나씩 되돌릴 수 있어요.</p>
      </section>`;
    $id('blore_fitmore')?.addEventListener('click', () => runLoreFit({ more: true }));
    $id('blore_fitapply')?.addEventListener('click', applyLoreFit);
    growText(el);
}

const fitPlaceHtml = (x) => placeHtml(x.place, { kind: x.kind, rec: x.rec, was: x.was, readonly: !!x.applied });
const placeEn = (p) => `${p.constant ? 'constant' : 'keyword'}, position: ${['before the character', 'after the character', "above the author's note", "below the author's note", `in the chat at depth ${p.depth}`, 'before the example messages', 'after the example messages', 'outlet'][p.position] || 'unknown'}, order ${p.order}`;

function bindLoreFit() {
    $id('blore_fitrun')?.addEventListener('click', () => runLoreFit());
    const el = $id('blore_fit');
    if (!el) return;
    const itemOf = (t) => loreFit?.items.find(x => String(x.id) === t.closest('.bt-blore-item')?.dataset.id);
    const soon = () => { clearTimeout(loreFitTimer); const v = loreFit; loreFitTimer = setTimeout(() => saveLoreFit(v), 500); };
    el.addEventListener('input', (ev) => {
        const x = itemOf(ev.target);
        if (!x || x.applied) return;
        if (ev.target.dataset.act === 'keys') x.keys = splitLoreKeys(ev.target.value);
        else if (ev.target.dataset.act === 'text') x.text = ev.target.value;
        else return;
        const box = ev.target.closest('.bt-blore-item').querySelector('.bt-fit-notes');
        if (box) box.innerHTML = fitNotes(x);
        soon();
    });
    const setPlace = (x, place, box) => { x.place = place; box.querySelector('.bt-place').innerHTML = fitPlaceHtml(x); box.querySelector('.bt-fit-notes').innerHTML = fitNotes(x); soon(); };
    el.addEventListener('click', (ev) => {
        const b = ev.target.closest('button[data-act]');
        const x = b && itemOf(b);
        if (!x || x.applied || !x.place) return;
        if (b.dataset.act === 'prec') setPlace(x, { ...x.rec }, b.closest('.bt-blore-item'));
        else if (b.dataset.act === 'pwas') setPlace(x, { ...x.was }, b.closest('.bt-blore-item'));
    });
    el.addEventListener('change', (ev) => {
        const x = itemOf(ev.target);
        const place = x?.place && !x.applied && placeEdit(x.place, ev.target);
        if (place) { setPlace(x, place, ev.target.closest('.bt-blore-item')); return; }
        if (!x || ev.target.dataset.act !== 'on') return;
        x.on = ev.target.checked;
        ev.target.closest('.bt-blore-item').classList.toggle('off', !x.on);
        soon();
    });
}

/** Writes one entry. Returns its log lines, or null when the entry changed since it was compared. */
function fitWrite(e, x) {
    if (!e || String(e.content || '') !== x.before || arr(e.key).map(String).join('\n') !== x.beforeKeys.join('\n') || !samePlace(x.was, placeNow(e))) return null;
    const base = { world: x.book, uid: x.uid };
    if (x.verdict === 'off') { e.disable = true; return [{ kind: 'lore-off', label: `로어북 끄기: ${x.name}`, ...base }]; }
    const logs = [];
    if (x.text.trim() && x.text.trim() !== x.before.trim()) {
        e.content = x.text;
        logs.push({ kind: 'lore-edit', label: `로어북: ${x.name} (새 Description에 맞춤)`, ...base, before: x.before, after: x.text });
    }
    if ((x.keys.length || x.constant) && x.keys.join('\n') !== x.beforeKeys.join('\n')) {
        e.key = [...x.keys];
        logs.push({ kind: 'lore-keys', label: `로어북 키워드: ${x.name} (새 Description에 맞춤)`, ...base, before: [...x.beforeKeys], after: [...x.keys] });
    }
    if (x.place) {
        const place = { ...x.place, constant: x.place.constant || (x.was.constant && !arr(e.key).length) }; // never leave an entry that cannot fire
        if (!samePlace(x.was, place)) {
            placeWrite(e, place);
            logs.push({ kind: 'lore-place', label: `로어북 설정: ${x.name} (위치·순서)`, ...base, before: { ...x.was }, after: place });
        }
    }
    return logs;
}

async function applyLoreFit() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    const v = loreFit;
    if (!char || !v || v.avatar !== char.avatar) return;
    const list = v.items.filter(x => x.on && !x.applied && (x.verdict === 'off' || fitChanged(x)));
    if (!list.length) { toastr.info('적용할 항목을 체크해 주세요'); return; }
    running = true;
    updateRunState();
    let n = 0;
    const skipped = [];
    try {
        for (const book of new Set(list.map(x => x.book))) {
            const data = await loadWorld(book);
            const done = [];
            for (const x of list.filter(y => y.book === book)) {
                const logs = fitWrite(data?.entries?.[x.uid], x);
                if (logs?.length) done.push([x, logs]); else skipped.push(x.name);
            }
            if (!done.length) continue;
            await saveWorld(book, data);
            try { ctx().reloadWorldInfoEditor?.(book, true); } catch { /* optional */ }
            for (const [x, logs] of done) {
                const ids = [];
                for (const l of logs) ids.push(await logApply(char, l));
                x.logIds = ids;
                x.applied = true;
                n++;
            }
        }
        if (n) toastr.success(`로어북 항목 ${n}개를 맞췄어요. 적용 기록에서 되돌릴 수 있어요.`);
        if (skipped.length) toastr.warning(`그사이 로어북에서 바뀐 항목은 건너뛰었어요: ${skipped.slice(0, 4).join(', ')}${skipped.length > 4 ? ' 외' : ''}. 다시 맞춰 주세요.`, '', { timeOut: 8000 });
    } catch (e) {
        btError(`로어북 맞추기 적용 실패 (${n}개는 적용했어요): ${e.message}`);
    } finally {
        running = false;
        updateRunState();
        await saveLoreFit(v);
        if (loreFit === v) renderLoreFit();
    }
}
