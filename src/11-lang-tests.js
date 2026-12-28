// ---------------------------------------------------------------------------
// 언어별 자동 테스트 (v4.13.0): the same test script, translated into each picked language, is played
// in a fresh chat per language. During each run a temporary prompt asks the bot to reply in that
// language (removed when the run ends), and the grader judges the voice against that language
// version of the character. Results are shown side by side.
// ---------------------------------------------------------------------------

/** [key] → label, language name for prompts, matching voice-profile version (null: none), detected chat language */
const TEST_LANGS = {
    ko: { label: '한국어', name: 'Korean (한국어)', voice: 'ko_official', detect: 'ko' },
    ja: { label: '일본어', name: 'Japanese (日本語)', voice: 'ja', detect: 'ja' },
    en_us: { label: '미국식 영어', name: 'American English (US spelling and vocabulary)', voice: 'en_us', detect: '' },
    en_gb: { label: '영국식 영어', name: 'British English (UK spelling and vocabulary)', voice: 'en_gb', detect: '' },
    zh: { label: '중국어(간체)', name: 'Simplified Chinese (简体中文)', voice: 'zh', detect: '' },
};
const LANG_PROMPT_KEY = 'bot_tester_test_lang';

/** Picked languages in the fixed TEST_LANGS order, unknown keys dropped. */
function pickedTestLangs(s = getSettings()) {
    const set = new Set(arr(s.testLangs).map(String));
    return Object.keys(TEST_LANGS).filter(k => set.has(k));
}

/** The temporary instruction that makes the bot answer in the test language. */
function langReplyPrompt(lang) {
    const L = TEST_LANGS[lang];
    if (!L) return '';
    return `[Language for this chat: write every reply of {{char}} — narration and dialogue — in ${L.name}. Keep {{char}}'s personality, attitude and way of talking, rendered naturally in ${L.name}${L.voice ? ' the way the character sounds in that language version' : ''}. Names may stay in their usual form for ${L.name}.]`;
}

/**
 * Puts the reply-language instruction at the end of the chat (depth 0) for this run and returns the undo.
 * Only kept in memory by SillyTavern, so a reload also clears it.
 */
function applyLangPrompt(lang) {
    const c = ctx();
    if (typeof c.setExtensionPrompt !== 'function') {
        toastr.warning('이 실리태번에서는 봇 답장 언어 지시를 넣지 못했어요. 테스트 메시지만 그 언어로 보내요.');
        return async () => {};
    }
    const inChat = c.extension_prompt_types?.IN_CHAT ?? 1;
    c.setExtensionPrompt(LANG_PROMPT_KEY, langReplyPrompt(lang), inChat, 0);
    let done = false;
    return async () => {
        if (done) return;
        done = true;
        try { c.setExtensionPrompt(LANG_PROMPT_KEY, '', inChat, 0); } catch (e) { console.warn(LOG, 'language prompt removal failed', e); }
    };
}

/** For the grader: which language the test chat was in and which voice to judge it against. */
function langEvalBlock(lang, charData) {
    const L = TEST_LANGS[lang];
    if (!L) return '';
    const sp = L.voice ? charData?.voiceProfile?.profile?.speech?.[L.voice] : null;
    const sheet = !!sp || L.voice !== 'zh'; // only Chinese characters have a Chinese sheet
    return [
        `[Test language — this test chat was held in ${L.name}]`,
        `Judge the bot's voice as it should sound in ${L.name}: first person, how it addresses {{user}}, endings, register and tics as rendered in that language${sheet ? ' (the official/expected version below when given)' : ''}.`,
        sheet ? '' : 'There is no language-version voice sheet for this language: judge that the personality, attitude and relationship distance stay the same as in canon, and that the language reads natural and in character.',
        'Replies written in another language than the test language are a problem to report (category: voice), unless a line is a canon catchphrase kept in its original language.',
        'The chat language never changes the output format: explanations stay in Korean, verdict words and keys stay in English, and JSON punctuation stays ASCII (" , :). Inside a string, wrap quoted lines in 「」, never in ".',
        sp ? `[${L.label} voice sheet]\n${truncate(JSON.stringify(sp), 1500)}` : '',
    ].filter(Boolean).join('\n');
}

/** Does the script already read as this language (so it needs no translation)? English variants and Chinese are always rewritten. */
function scriptIsLang(script, lang) {
    const d = TEST_LANGS[lang]?.detect;
    return !!d && chatLangOf(arr(script).join('\n')) === d;
}

/** Parses the translator's answer: exactly one line per script line, else null. */
function translatedLines(raw, n) {
    const lines = arr(raw?.lines).map(x => String(x ?? '').trim());
    return lines.length === n && lines.every(Boolean) ? lines : null;
}

async function translateScript(script, lang, cd) {
    const L = TEST_LANGS[lang];
    const system = withCustom([
        `You translate roleplay test messages that a user ({{user}}) sends to a character bot into ${L.name}.`,
        '- Keep the meaning, intent, tone and length of every line. Do not add, merge, split or drop lines.',
        '- Format: ONLY spoken words go inside straight double quotes "like this"; actions and narration stay plain sentences with no asterisks or other marks. Use straight double quotes in every language (also Japanese and Chinese).',
        '- Write it the way a real user who roleplays in that language would type: natural, not stiff textbook language.',
        `- Keep {{char}} and {{user}} macros as they are. Character and place names use their usual form in ${L.name}${lang === 'ja' ? ' (original Japanese names when the work is Japanese)' : ''}.`,
        lang === 'en_gb' ? '- Use British spelling and vocabulary (colour, mum, flat, queue).' : lang === 'en_us' ? '- Use American spelling and vocabulary (color, mom, apartment, line).' : '',
        lang === 'zh' ? '- Use Simplified Chinese characters only.' : '',
        NO_SHIP_RULE,
        `Output ONE JSON object only: {"lines": ["<line 1 in ${L.name}>", ...]} with exactly ${script.length} lines in the same order.`,
    ].filter(Boolean).join('\n'), 'tester');
    const prompt = [
        cd?.names ? `[Names in other languages]\n${truncate(JSON.stringify(cd.names), 600)}` : '',
        `[Test messages — ${script.length} lines]\n${script.map((x, i) => `${i + 1}. ${x}`).join('\n')}`,
        'Now output the JSON.',
    ].filter(Boolean).join('\n\n');
    const s = getSettings();
    for (let attempt = 0; attempt < 2; attempt++) {
        const raw = await requestJsonComplete({ system, prompt, profileId: s.evalProfile, maxTokens: 4000, label: `🌐 테스트 대본을 ${L.label}(으)로 옮기는 중…`, expect: ['lines'] });
        const lines = translatedLines(raw, script.length);
        if (lines) return lines.map(x => plainNarration(x.replace(/^\/+/, ''))); // never let a line run as a slash command
    }
    throw new Error(`${L.label} 대본의 줄 수가 원래 대본과 달라요. 다시 해 주세요.`);
}

/** Translated scripts are kept per character and reused while the base script is the same. */
async function scriptForLang(char, base, lang) {
    if (scriptIsLang(base, lang)) return base;
    const key = hashText(base.join('\n'));
    const cd = await loadCharData(char);
    const hit = cd.langScripts?.base === key ? cd.langScripts.langs?.[lang] : null;
    if (Array.isArray(hit) && hit.length === base.length) return hit;
    const lines = await translateScript(base, lang, cd);
    const cd2 = await loadCharData(char);
    if (cd2.langScripts?.base !== key) cd2.langScripts = { base: key, langs: {} };
    cd2.langScripts.langs[lang] = lines;
    await saveCharData(char, cd2);
    return lines;
}

/** Runs one test per picked language with the same (translated) script, then shows the scores side by side. */
async function runLangTests() {
    if (running) { toastr.warning('이미 테스트가 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요 (그룹 채팅은 지원하지 않아요)'); return; }
    const langs = pickedTestLangs();
    if (!langs.length) { runTest(); return; }
    const s = getSettings();
    const turns = Math.max(1, Math.min(50, Number(s.turns) || 5));
    let base = null;
    const scripts = {};
    running = true;
    stopRequested = false;
    updateRunState();
    try {
        const cd = await loadCharData(char);
        base = usesBench(s)
            ? await benchScriptFor(char, cd, turns)
            : await withTimer(`📝 테스트 메시지 ${turns}개 한 번에 작성 중…`, generateTestBatch(turns, cd));
        if (!arr(base).length) throw new Error('테스트 대본을 만들지 못했어요');
        for (const lang of langs) {
            if (stopRequested) throw new Error('중단됨');
            scripts[lang] = await scriptForLang(char, base, lang);
        }
    } catch (e) {
        running = false;
        updateRunState();
        if (e.message === '중단됨') { setStatus('⏹ 언어별 테스트를 중단했어요'); return; }
        console.error(LOG, e);
        setStatus(`❌ 언어별 테스트 준비 실패: ${e.message}`);
        btError(`언어별 테스트 준비 실패: ${e.message}`);
        return;
    }
    running = false;
    updateRunState();
    const batch = { time: Date.now(), turns: base.length, items: [] };
    for (const [i, lang] of langs.entries()) {
        const L = TEST_LANGS[lang];
        if (!isOpenChar(char)) { toastr.warning(`다른 캐릭터로 바뀌어서 남은 언어 ${langs.length - i}개는 테스트하지 않았어요`); break; } // else the next test would run on that one
        toastr.info(`${i + 1}/${langs.length}: ${L.label} 테스트를 시작해요`, '봇 테스터', { timeOut: 3000 });
        const run = await runTest(undefined, { script: scripts[lang], lang, role: L.label, noBaseline: true });
        if (!run) break; // stopped or failed: runTest already said why
        batch.items.push({ lang, runId: run.id, chatId: run.chatId, overall: run.eval?.overall ?? null, fun: run.eval?.fun ?? null, summary: run.eval?.summary || '', error: run.eval ? '' : lastEvalError });
        const cd = await loadCharData(char);
        cd.langRuns = batch;
        await saveCharData(char, cd);
        if (isOpenChar(char)) renderLangResults(cd);
    }
    if (batch.items.length) {
        const bad = batch.items.filter(x => x.overall === null).length;
        setStatus(bad ? `⚠️ 언어별 테스트 ${batch.items.length}/${langs.length}개 끝 · 평가 실패 ${bad}개` : `✅ 언어별 테스트 ${batch.items.length}/${langs.length}개 완료`);
        scrollPanelTo($id('lang_results'));
    }
}

function langResultsHtml(batch) {
    if (!batch?.items?.length) return '';
    const rows = batch.items.map(x => `
        <tr>
          <th scope="row">${escapeHtml(TEST_LANGS[x.lang]?.label || x.lang)}</th>
          <td>${pctText(x.overall)}</td>
          <td>${pctText(x.fun)}</td>
          <td><button type="button" class="bt-linkbtn bt-lang-open" data-chat="${escapeHtml(x.chatId || '')}">채팅 열기</button>${x.overall === null && x.chatId ? ` <button type="button" class="bt-linkbtn bt-lang-retry" data-chat="${escapeHtml(x.chatId)}" data-lang="${escapeHtml(x.lang)}">다시 평가</button>` : ''}</td>
        </tr>`).join('');
    const failed = batch.items.filter(x => x.overall === null && x.error).map(x => `<li><b>${escapeHtml(TEST_LANGS[x.lang]?.label || x.lang)}</b> 평가 실패: ${escapeHtml(x.error)}</li>`).join('');
    const notes = failed + batch.items.filter(x => x.summary).map(x => `<li><b>${escapeHtml(TEST_LANGS[x.lang]?.label || x.lang)}</b> ${escapeHtml(x.summary)}</li>`).join('');
    return `
      <section class="bt-card" id="bt_lang_results">
        ${cardHead('By language', '언어별 테스트 결과', `${new Date(batch.time).toLocaleString()} · 같은 대본 ${batch.turns}턴을 언어마다 옮겨서 테스트했어요`)}
        <div class="bt-lang-table-wrap"><table class="bt-lang-table">
          <thead><tr><th scope="col">언어</th><th scope="col">원작</th><th scope="col">재미</th><th scope="col">채팅</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
        ${notes ? `<ul class="bt-list bt-lang-notes">${notes}</ul>` : ''}
        ${batch.items.some(x => x.overall === null) ? '<p class="bt-note">점수가 — 인 언어는 대화는 끝났지만 평가가 안 됐어요. <b>다시 평가</b>를 누르면 테스트는 그대로 두고 채점만 다시 해요.</p>' : ''}
        <p class="bt-note">언어마다 자세한 결과는 <b>결과</b> 탭의 평가 기록에 있어요. 점수 차이가 크면 그 언어에서 말투가 흔들린 거예요.</p>
      </section>`;
}

function renderLangResults(cd) {
    const el = $id('lang_results_box');
    if (!el) return;
    el.innerHTML = langResultsHtml(cd?.langRuns);
    el.querySelectorAll('.bt-lang-open').forEach(b => b.addEventListener('click', async () => {
        const id = b.dataset.chat;
        if (!id) return;
        try { await ctx().openCharacterChat?.(id); } catch (e) { btError(`채팅을 열지 못했어요: ${e.message}`); }
    }));
    el.querySelectorAll('.bt-lang-retry').forEach(b => b.addEventListener('click', () => retryLangEval(b.dataset.chat, b.dataset.lang)));
}

/** Grades a finished language-test chat again without replaying the test; runEvaluation fills the table row. */
async function retryLangEval(chatId, lang) {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const batch = (await loadCharData(getCurrentCharacter())).langRuns;
    try {
        if (ctx().getCurrentChatId?.() !== chatId) {
            await ctx().openCharacterChat(chatId);
            await sleep(500);
            await waitIdle();
        }
        if (ctx().getCurrentChatId?.() !== chatId) throw new Error('채팅이 지워졌거나 이름이 바뀌었을 수 있어요');
    } catch (e) { btError(`채팅을 열지 못했어요: ${e.message}`); return; }
    stopRequested = false;
    const entry = await runEvaluation({ useChat: true, messages: (batch?.turns || 5) * 2, testLang: lang });
    if (entry) return;
    const char = getCurrentCharacter();
    const cd = await loadCharData(char);
    const row = arr(cd.langRuns?.items).find(x => x.chatId === chatId && x.lang === lang);
    if (!row || !lastEvalError) return;
    row.error = lastEvalError;
    await saveCharData(char, cd);
    renderLangResults(cd);
}

function testLangPickHtml() {
    return field('테스트 언어', `<div class="bt-lang-picks" id="bt_lang_picks">${Object.entries(TEST_LANGS).map(([k, v]) => `
        <label class="bt-fixcheck bt-lang-pick"><input type="checkbox" value="${k}"><span class="bt-checkmark" aria-hidden="true"></span><span>${v.label}</span></label>`).join('')}</div>
        <p class="bt-note bt-lang-note">안 고르면 설정의 응답 언어로 한 번 해요. 고르면 같은 대본을 언어마다 옮겨서 새 채팅에서 차례로 테스트하고 채점해요. 테스트하는 동안만 봇에게 그 언어로 답하라고 알려요. 언어 수만큼 시간·비용이 들어요.</p>`, '선택');
}

function updateLangRunLabel() {
    const n = pickedTestLangs().length;
    const span = $id('run')?.querySelector('span');
    if (span) span.textContent = n ? `언어별 테스트 시작 (${n}개)` : '테스트 시작';
}

function bindTestLangs() {
    const box = $id('lang_picks');
    if (!box) return;
    const picked = new Set(pickedTestLangs());
    box.querySelectorAll('input').forEach(i => {
        i.checked = picked.has(i.value);
        i.addEventListener('change', () => {
            const s = getSettings();
            s.testLangs = [...box.querySelectorAll('input:checked')].map(x => x.value);
            saveSettings();
            updateLangRunLabel();
        });
    });
    updateLangRunLabel();
}
