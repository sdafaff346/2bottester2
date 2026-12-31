// ---------------------------------------------------------------------------
// Fun analysis (재미 분석): why a card plays well, what must be protected
// ---------------------------------------------------------------------------

/**
 * Replies the analysis reads (v4.17.0): fun happens in play, not in the card. The creator's 좋음 first,
 * a few 캐붕·노잼 as counter-examples, then the latest ones. Each keeps the {{user}} line it answers.
 */
function funReplies(chat, marks, max = 10) {
    const list = arr(chat);
    const bots = list.map((m, idx) => ({ m, idx })).filter(({ m }) => !m.is_user && !m.is_system && String(m.mes || '').trim());
    const kindAt = {};
    for (const [i, mk] of Object.entries(marks || {})) { const at = resolveMark(Number(i), mk, list); if (at >= 0) kindAt[at] = mk; }
    const of = (kinds, n) => bots.filter(x => kinds.includes(kindAt[x.idx]?.kind)).slice(-n);
    const picked = [...of(['good'], 6), ...of(['bad', 'dull'], 3)];
    const greeting = bots[0]?.idx;
    for (const x of [...bots].reverse()) {
        if (picked.length >= max) break;
        if (!picked.includes(x) && !kindAt[x.idx] && x.idx !== greeting) picked.push(x);
    }
    return picked.sort((a, b) => a.idx - b.idx).map(({ m, idx }) => {
        const prev = list.slice(0, idx).reverse().find(x => !x.is_system);
        return { idx, kind: kindAt[idx]?.kind || '', note: String(kindAt[idx]?.note || ''), user: prev?.is_user ? String(prev.mes || '') : '', mes: String(m.mes) };
    });
}

/**
 * Devices as one editable line each: name — when → what the character does → why it is fun | how to carry it over.
 * en (v4.21.1): the English line for the saved style; the screen keeps the Korean one.
 */
function deviceLines(list, en = false) {
    return arr(list).filter(x => x && typeof x === 'object' && (x.beat || x.name)).slice(0, 8)
        .map(x => (en && String(x.en || '').trim()) ? String(x.en).trim().replace(/\s*\n\s*/g, ' ') : [`${x.name || '장치'} — ${[x.trigger, x.beat, x.effect].map(y => String(y || '').trim()).filter(Boolean).join(' → ')}`, x.card ? `카드: ${x.card}` : '', x.transfer ? `옮기기: ${x.transfer}` : ''].filter(Boolean).join(' | ').replace(/\s*\n\s*/g, ' '));
}

/** Adds the replies the reader found lively (and a few flat ones) to the ones picked for the analysis, in chat order. */
function funEvidence(picked, read, chat, max = 16) {
    const by = new Map(arr(read?.rows).map(x => [x.n, x]));
    const out = new Map(arr(picked).map(x => [x.idx, x]));
    const rows = [...by.values()];
    const flat = rows.filter(r => r.level === 'flat'); // spread over the chat, not only the end
    for (const x of [...rows.filter(r => r.level === 'great'), ...rows.filter(r => r.level === 'lively'), ...flat.filter((_, i) => i % Math.max(1, Math.ceil(flat.length / 5)) === 0)]) {
        if (out.size >= max) break;
        const m = chat[x.n];
        if (out.has(x.n) || !m) continue;
        const prev = chat.slice(0, x.n).reverse().find(y => !y.is_system);
        out.set(x.n, { idx: x.n, kind: '', note: '', user: prev?.is_user ? String(prev.mes || '') : '', mes: String(m.mes) });
    }
    return [...out.values()].sort((a, b) => a.idx - b.idx).map(x => ({ ...x, read: by.get(x.idx) || null }));
}

/** Fun of the replies that were read: their mean, held down by 노잼 marks. null = no reply was read. */
function funOfReplies(read) {
    const rows = arr(read?.rows);
    if (!rows.length) return null;
    const mean = rows.reduce((t, x) => t + FUN_LEVEL[x.level].v, 0) / rows.length;
    return Math.round(Math.min(mean, 100 - FUN_DULL_DROP * rows.filter(x => x.mine).length / rows.length));
}

/** v4.22.0: keeps only what can be found again. card = every card text, replies = Map(number → reply) that was sent. */
function checkFunAnalysis(result, card, replies) {
    const pool = new Map([['card', card], ...replies]);
    const real = (q, from) => { const t = String(q || '').trim(); return !!t && quoteInReplies(t, from) !== null; };
    const ids = (x) => [...new Set([...arr(x?.msgs), ...(x?.msg === null || x?.msg === undefined ? [] : [x.msg])].map(n => Number(String(n).replace(/^#/, ''))))].filter(n => replies.has(n)).sort((a, b) => a - b);
    const out = { ...result };
    out.engines = arr(result.engines).filter(x => x && typeof x === 'object').map(x => {
        if (x.strength === 'missing' || real(x.evidence, pool)) return x;
        return { ...x, evidence: '', unproven: true, strength: x.strength === 'strong' ? 'ok' : x.strength };
    });
    out.protect = arr(result.protect).filter(x => x?.what).map(x => (x.quote && !real(x.quote, new Map([['card', card]])) ? { ...x, quote: '' } : x));
    out.devices = arr(result.devices).filter(x => x && typeof x === 'object').map(x => ({ ...x, msgs: ids(x) }));
    out.dull = arr(result.dull).filter(x => x && typeof x === 'object' && String(x.what || '').trim() && !isStockNote(x.what)).map(x => ({ ...x, msgs: ids(x) })).filter(x => !replies.size || x.msgs.length).slice(0, 5);
    return out;
}

const ENGINE_STRENGTH = { strong: '강함', ok: '있음', weak: '약함', missing: '없음' };

async function runFunAnalysis() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const s = getSettings();
    running = true;
    stopRequested = false;
    updateRunState();
    try {
        const stats = await analyzeTokens(char);
        const greetings = [char.first_mes || char.data?.first_mes || '', ...arr(char.data?.alternate_greetings)].filter(Boolean);
        const lore = stats.lore.filter(e => e.enabled).slice(0, 30)
            .map(e => `- ${e.constant ? '[constant]' : `[keys: ${e.keys.slice(0, 4).join(', ')}]`} ${e.name}: ${truncate(e.content.replace(/\s+/g, ' '), e.constant ? 900 : 300)}`).join('\n');
        const cdDir = await loadCharData(char);
        const shapes = await measureCardShape(char).catch(() => ({})); // counting only; never blocks the analysis
        const chatId = ctx().getCurrentChatId?.() ?? '';
        const chat = arr(ctx().chat).length ? ctx().chat : [];
        const picked = funReplies(chat, chatMarks(cdDir, chatId));
        // v4.22.0: first read the replies one by one, then ask what makes them fun or dull
        let read = null;
        const firstUser = chat.findIndex(m => m?.is_user);
        const answers = chat.map((m, i) => i).filter(i => i > firstUser && firstUser >= 0 && !chat[i]?.is_user && !chat[i]?.is_system && String(chat[i]?.mes || '').trim());
        if (answers.length) {
            // v4.23.0: from the whole chat, not only its end
            const marked = marksForEval(cdDir, chatId, new Set(answers));
            const ids = funSpreadPick(answers, marked.map(m => m.idx));
            const chatLog = `[${answers.length > ids.length ? `${ids.length} replies picked from all ${answers.length} of a long chat, start to end. Messages between them are left out, so do not call a jump in the scene a mistake` : 'The whole chat'}]\n\n${funChatLog(chat, ids)}`;
            try {
                read = await readFun({ char, charData: cdDir, chatLog, replies: botReplyTexts(new Set(ids)), marks: marked.filter(m => ids.includes(m.idx)), profileId: s.evalProfile });
                if (read) Object.assign(read, { all: answers.length, parts: funByPart(read.rows, answers) });
            }
            catch (e) { if (e.message === '중단됨') throw e; console.warn(LOG, 'reading the replies failed, analysing without it', e); }
        }
        const replies = funEvidence(picked, read, chat);
        const system = [
            'You are a veteran roleplay-bot designer. The creator says this bot is genuinely FUN to roleplay with. Analyze WHY, at the level of format and technique, so the fun can be protected and reused.',
            caehGuide(cdDir),
            changeDiscipline(cdDir),
            FUN_PRINCIPLES,
            pasteLangRule(cdDir),
            'Find the concrete fun engines in THIS card (quote them), rate each, list what must never be cut, and suggest a few additions that would make it even more fun without flattening anything.',
            replies.length ? 'READ THE CHAT FIRST. The fun shows in the replies; the card is only what caused it. Replies marked GOOD are what the creator enjoyed: they decide what counts as fun here, not your own taste. {reader: …} is a strict reading of that reply (flat, plain, lively, great); explain what the lively and great ones have that the flat and plain ones lack. Replies marked BORING or OUT OF CHARACTER are counter-examples: say what the good ones do that these do not.' : 'There is no chat to read, so judge from the card alone.',
            'devices: 4-8 fun devices at the level of PLAY, not layout. "trigger" = the kind of moment, "beat" = what the character does there that a stock character would not (contrast it with the predictable reaction), "effect" = what it makes the player feel or want to do next, "card" = what in the card text produces it, "transfer" = the question to ask when looking for the same role in a DIFFERENT character (e.g. "이 캐릭터가 들키기 싫을 때 손이 먼저 하는 일은?"). "uses compact sections" is layout, not a device. "msgs" = the numbers of EVERY listed reply that really shows it ([] if none; then it is only a promise of the card). All of these are Korean, for the screen. "en" = the same device as ONE English line for the saved style: name — trigger → beat → effect | Transfer: question.',
            replies.length ? 'dull: 2-5 things that make these replies less fun, most damaging first: a scene that stalls, tension solved too early, feelings explained instead of shown, {{user}} left with nothing to do, a card promise that never appears in play. "what" = the pattern, "msgs" = the replies that show it, "cause" = the card line or gap that produces it, "fix" = what to do instead in this character\'s own way. All Korean. Do not invent: [] if the replies are really fine.' : '',
            replies.length ? 'improve must first answer the "dull" list, then add new fun.' : '',
            replies.length ? 'samples: the numbers of the 2-3 replies that best show this style (never a BORING or OUT OF CHARACTER one).' : '',
            'style_summary: write the creator\'s "fun formula" as 6-10 short, reusable rules (in English) that could guide edits to OTHER bots by the same creator.',
            'style_fields: for each field that has text, 2-5 short English rules about how THAT field is built (layout and order, list vs prose, length of each part, how lines and actions are written, how it ends), plus "skeleton": that field\'s layout with every piece of content replaced by an English placeholder in brackets (e.g. [appearance, 2 lines], [a line that shows the verbal habit], [something {{user}} can react to]), at most 600 characters, keeping headings, markers, macros and line structure. A field with no text gets {"rules": [], "skeleton": ""}. Field keys: description, personality, scenario, first_mes (the first greeting), mes_example (example dialogues), char_note (Character\'s Note).',
            'CONTENT-FREE: style_summary, style_fields and devices must describe FORMAT and TECHNIQUE only, so they can guide a DIFFERENT character. Never write this character\'s name, personality traits (e.g. tsundere, cold, shy), relationships, catchphrases, lines, setting, world terms or plot; write "the character"/{{char}} and {{user}} instead. Bad: "Acts opposite to what they say because they are a tsundere". Good: "Show the gap between words and actions through action beats".',
            'LANGUAGE: style_summary, style_fields and each device\'s "en" are the saved style: write them in natural English, but keep any proper noun you cannot avoid (a title, a brand, a section heading of the card) exactly as written, never translated or romanized. Everything else human-readable in natural Korean; quotes of the card stay exactly as written ("evidence" and "quote" are COPIED from the card or a reply; a quote that cannot be found is thrown away); paste follows PASTE TEXT LANGUAGE.',
            STOCK_RULE,
            NO_SHIP_RULE,
            'Limits: engines ≤ 10, protect ≤ 12, improve ≤ 5. JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            '{"fun": <0-100>, "summary": "<3-4 sentences: why this bot is fun>",',
            ' "engines": [{"name": "<연출 지시|모드 전환 비트|단계별 에스컬레이션|언어별 말투 설계|대체 행동이 붙은 금지문|관계·호칭 시스템|반복 개그|시그니처 대사|서브텍스트·갭|장면 훅(첫 메시지)|희소성|기타>", "strength": "strong"|"ok"|"weak"|"missing", "evidence": "<카드 인용>", "why": "<왜 재밌게 만드는지>"}],',
            ' "protect": [{"what": "<element to protect>", "where": "<field / lorebook entry>", "quote": "<short quote>"}],',
            ` "improve": [{"idea": "", "why": "", "where": "description|first_mes|mes_example|lorebook|personality|scenario", "paste": "<ready-to-paste text (PASTE TEXT LANGUAGE rule)>", ${FUN_IMPACT_DOC}}],`,
            ' "devices": [{"name": "<short Korean name>", "trigger": "", "beat": "", "effect": "", "card": "", "transfer": "", "en": "<one English line>", "msgs": [<N>]}], "samples": [<N>],',
            ' "dull": [{"what": "", "msgs": [<N>], "cause": "", "fix": ""}],',
            ' "style_summary": "<fun formula in English, 6-10 lines, content-free>",',
            ' "style_fields": {"description": {"rules": ["<English rule>"], "skeleton": "<layout with [English placeholders]>"}, "personality": {…}, "scenario": {…}, "first_mes": {…}, "mes_example": {…}, "char_note": {…}}}',
        ].join('\n');
        const prompt = [
            `[Character card]\n${truncate(stats.rows.filter(r => r.key !== 'firstMessage').map(r => `### ${r.label}\n${r.text}`).join('\n\n'), 12000)}`,
            `[Greetings: ${greetings.length}]\n${greetings.slice(0, 4).map((g, i) => `--- ${i + 1}\n${truncate(g, 1400)}`).join('\n')}`,
            lore ? `[Lorebook]\n${lore}` : '',
            Object.keys(shapes).length ? `[Measured shape of each field (counted locally)]\n${Object.entries(shapes).map(([k, m]) => `- ${k}: ${shapeText(m, true)}`).join('\n')}` : '',
            replies.length ? `[Replies from the open chat]\n${replies.map(x => `${x.user ? `[USER] ${truncate(x.user, 300)}\n` : ''}[#${x.idx}]${x.kind ? ` {${MARK_KIND[x.kind].en}${x.note ? ` — creator: ${x.note}` : ''}}` : ''}${x.read ? ` {reader: ${x.read.level}${x.read.why ? ` — ${x.read.why}` : ''}}` : ''} ${truncate(x.mes, 1100)}`).join('\n\n')}` : '',
            read?.parts ? `[Fun over time, 0-100, counted from the reader's verdicts]\nfirst third ${read.parts[0]} · middle ${read.parts[1]} · last third ${read.parts[2]}. If it falls, find what wore out and put it in "dull".` : '',
            read && (read.weak || read.strong) ? `[Reader's verdict on the whole chat]\n${[read.weak && `- dull: ${read.weak}`, read.strong && `- best: ${read.strong}`].filter(Boolean).join('\n')}` : '',
            'Now output the JSON analysis.',
        ].filter(Boolean).join('\n\n');
        const raw = await requestJsonComplete({ system: withCustom(system, 'doctor'), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '🎭 이 봇이 왜 재밌는지 분석 중…' });
        const cardText = [...stats.rows.map(r => r.text), ...greetings, ...stats.lore.map(e => e.content)].join('\n');
        const result = checkFunAnalysis(raw, cardText, new Map(replies.map(x => [x.idx, x.mes])));
        // the score comes from the replies; without them the AI's guess from the card is only a guess
        const played = funOfReplies(read);
        result.fun = played ?? Math.min(FUN_UNSURE_CAP, Number(raw.fun) || 0);
        // the example text is copied from the chat itself, never from the AI's answer
        const okIds = new Map(replies.filter(x => !['bad', 'dull'].includes(x.kind)).map(x => [x.idx, x]));
        let ids = [...new Set(arr(result.samples).map(n => Number(String(n).replace(/^#/, ''))))].filter(n => okIds.has(n));
        if (!ids.length) ids = [...okIds.values()].filter(x => x.kind === 'good' || x.read?.level === 'great').slice(-3).map(x => x.idx);
        result.sample_texts = ids.slice(0, 3).map(n => truncate(okIds.get(n).mes, 700));
        result.read = { replies: read ? read.rows.length : replies.length, good: replies.filter(x => x.kind === 'good').length, rows: arr(read?.rows), chatId, all: read?.all || 0, parts: read?.parts || null };
        const cd = await loadCharData(char);
        cd.funProfile = { time: Date.now(), result, protect: arr(result.protect).filter(p => p && p.what) };
        const saved = await saveCharData(char, cd);
        if (saved === false) { if (isOpenChar(char)) renderFunAnalysis(cd); setStatus('⚠️ 저장하지 못했어요'); return; }
        if (getCurrentCharacter()?.avatar !== char.avatar) { setStatus(`✅ ${char.name} 재미 분석을 저장했어요 — 그 캐릭터를 열면 보여요`); return; }
        renderFunAnalysis(cd);
        setStatus(`✅ 재미 분석 완료 — 재미 ${scoreText(result.fun)} · 보호 항목 ${cd.funProfile.protect.length}개 저장`);
        toastr.success('재미 분석 완료. 보호 항목은 이제 모든 제안·토큰 다이어트에서 지켜져요.');
        setMinimized(false);
        scrollPanelTo($id('doc_fun'));
    } catch (e) {
        console.error(LOG, e);
        if (e.raw) { $id('doc_fun').innerHTML = `<section class="bt-card bt-card-warn">${cardHead('Format error', '결과를 표로 만들지 못했어요', '한 번 더 눌러보세요.')}<pre class="bt-paste">${escapeHtml(e.raw)}</pre></section>`; }
        else if (e.message === '중단됨') setStatus('⏹ 재미 분석을 중단했어요');
        else { setStatus(`❌ 재미 분석 실패: ${e.message}`); btError(`재미 분석 실패: ${e.message}`); }
    } finally {
        running = false;
        updateRunState();
    }
}

/** v4.9.0: show the reference style before saving so the creator can fix or remove rules. */
async function openStyleSaveDialog(r, fp) {
    const char = getCurrentCharacter();
    const c = ctx();
    if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return false; }
    if (!c.callGenericPopup) { btError('이 SillyTavern 버전에서는 확인 창을 열 수 없어요'); return false; }
    const shapes = await measureCardShape(char).catch(() => ({}));
    let scrubbed = 0;
    const clean = (t) => { const o = scrubStyleText(String(t ?? '').trim(), char); scrubbed += o.n; return o.text; };
    const general = clean(r.style_summary);
    const sf = r.style_fields && typeof r.style_fields === 'object' ? r.style_fields : null;
    const rows = RESTYLE_FIELDS.map(([k, label]) => {
        const f = sf?.[k] && typeof sf[k] === 'object' ? sf[k] : {};
        return { k, label, rules: arr(f.rules).map(clean).filter(Boolean), skeleton: clean(f.skeleton), shape: shapes[k] || null };
    }).filter(x => x.rules.length || x.skeleton || x.shape);
    const wrap = document.createElement('div');
    wrap.className = 'bt-apply-dialog bt-style-dialog';
    wrap.innerHTML = `
        <h3>기준 스타일 저장 전에 확인해요</h3>
        <p class="bt-apply-note">다른 봇을 고칠 때 이 규칙을 따라요. 캐릭터 이름·성격·설정 같은 내용이 섞여 있으면 지우고 형식과 기법만 남겨 주세요. 규칙은 한 줄에 하나씩 써요. AI가 더 잘 따르도록 영어로 쓰고, 고유명사와 실제 답장은 원래 말 그대로 둬요.${scrubbed ? ` 캐릭터·유저 이름 ${scrubbed}곳은 {{char}}·{{user}}로 바꿔 뒀어요.` : ''}</p>
        ${styleNeedsEnglish([general, ...deviceLines(r.devices, true)].join('\n')) ? '<p class="bt-apply-note">이 분석은 한국어로 쓴 규칙이에요. 저장한 뒤 <b>기준 스타일로 고치기</b> 카드에서 <b>영어로 바꾸기</b>를 누르면 돼요.</p>' : ''}
        ${sf ? '' : '<p class="bt-apply-note">이 분석은 예전 방식이라 칸별 규칙이 없어요. 재미 분석을 다시 하면 칸별 규칙과 형식 뼈대가 생겨요.</p>'}
        <label>공통 재미 규칙<textarea class="bt-style-general" rows="7">${escapeHtml(general)}</textarea></label>
        <label>재미 장치 <small>한 줄에 하나. 다른 캐릭터로 옮길 때 가장 중요한 부분이에요</small><textarea class="bt-style-devices" rows="8">${escapeHtml(deviceLines(r.devices, true).map(clean).join('\n'))}</textarea></label>
        <label>실제 답장 예시 <small>말맛과 리듬만 참고해요. 예시 사이는 --- 한 줄로 나눠요. 비워도 돼요</small><textarea class="bt-style-replies" rows="6">${escapeHtml(arr(r.sample_texts).map(clean).join('\n---\n'))}</textarea></label>
        ${rows.map(x => `
        <fieldset class="bt-style-field" data-key="${x.k}">
            <legend>${escapeHtml(x.label)}</legend>
            <p class="bt-style-shape">${x.shape ? escapeHtml(shapeText(x.shape)) : '이 봇에서는 비어 있는 칸이에요.'}</p>
            <label>규칙 <small>한 줄에 하나</small><textarea class="bt-style-rules" rows="3">${escapeHtml(x.rules.join('\n'))}</textarea></label>
            <label>형식 뼈대 <small>내용 없이 배치만</small><textarea class="bt-style-skel" rows="4">${escapeHtml(x.skeleton)}</textarea></label>
        </fieldset>`).join('')}`;
    const res = await c.callGenericPopup(wrap, c.POPUP_TYPE.CONFIRM, '', { okButton: '저장', cancelButton: '취소', wide: true, allowVerticalScrolling: true });
    if (res !== c.POPUP_RESULT.AFFIRMATIVE && res !== true && res !== 1) return false;
    const gen = wrap.querySelector('.bt-style-general').value.trim();
    if (!gen) { toastr.warning('공통 재미 규칙이 비어 있어서 저장하지 않았어요'); return false; }
    const fields = {};
    wrap.querySelectorAll('.bt-style-field').forEach(fs => {
        const k = fs.dataset.key;
        const rules = fs.querySelector('.bt-style-rules').value.split('\n').map(x => x.replace(/^\s*[-*•·]\s*/, '').trim()).filter(Boolean).slice(0, 8);
        const skeleton = truncate(fs.querySelector('.bt-style-skel').value.trim(), 1500);
        const shape = rows.find(x => x.k === k)?.shape || null;
        if (rules.length || skeleton || shape) fields[k] = { rules, skeleton, shape };
    });
    const s = getSettings();
    const name = char.name || '';
    s.funReference = `(${name} 기준)\n${gen}`;
    const devices = wrap.querySelector('.bt-style-devices').value.split('\n').map(x => x.replace(/^\s*[-*•·]\s*/, '').trim()).filter(Boolean).slice(0, 10);
    const replies = wrap.querySelector('.bt-style-replies').value.split(/^\s*-{3,}\s*$/m).map(x => truncate(x.trim(), 700)).filter(Boolean).slice(0, 4);
    s.funReferenceStyle = { name, time: Date.now(), fields, devices, replies };
    // old analyses have no skeletons: keep the quoted samples as format examples, as before
    s.funReferenceSamples = Object.values(fields).some(f => f.skeleton) ? '' : arr(fp?.protect).filter(p => p.quote).slice(0, 10).map(p => `- ${p.what}: ${p.quote}`).join('\n');
    saveSettings();
    return true;
}

function renderFunAnalysis(data) {
    const el = $id('doc_fun');
    if (!el) return;
    const fp = data?.funProfile;
    const r = fp?.result;
    const refSaved = !!getSettings().funReference;
    if (!r) { el.innerHTML = refSaved ? `<p class="bt-note bt-fun-ref">${ico('star')} 기준 재미 스타일이 저장돼 있어요. 모든 제안이 그 스타일을 따라요.</p>` : ''; return; }
    const fun = Math.max(0, Math.min(100, Number(r.fun) || 0));
    const order = { strong: 0, ok: 1, weak: 2, missing: 3 };
    const engines = [...arr(r.engines)].sort((a, b) => (order[a.strength] ?? 4) - (order[b.strength] ?? 4)).map(e => `
        <article class="bt-engine bt-engine-${escapeHtml(e.strength || 'ok')}">
            <div class="bt-issue-head"><span class="bt-tag bt-eng-${escapeHtml(e.strength || 'ok')}">${ENGINE_STRENGTH[e.strength] || e.strength || ''}</span><span class="bt-issue-cat">${escapeHtml(e.name || '')}</span></div>
            ${e.unproven ? '<p class="bt-note">카드에서 근거 문장을 찾지 못했어요. AI가 짐작한 걸 수 있어요.</p>' : ''}
            ${e.evidence ? `<blockquote class="bt-quote">${escapeHtml(e.evidence)}</blockquote>` : ''}
            ${e.why ? `<div class="bt-prose bt-muted">${prose(e.why)}</div>` : ''}
        </article>`).join('');
    const protect = arr(fp.protect).map(p => `<li><b>${escapeHtml(p.what)}</b>${p.where ? ` <span class="bt-muted">· ${escapeHtml(p.where)}</span>` : ''}${p.quote ? `<div class="bt-quote">${escapeHtml(p.quote)}</div>` : ''}</li>`).join('');
    const improve = arr(r.improve).map((x, i) => `
        <article class="bt-sugg">
            <div class="bt-sugg-head"><span class="bt-tag">${escapeHtml(FIELD_LABEL[x.where] || x.where || '')}</span>${funBadge(x.fun_impact || '+', x.fun_note)}${contBadge(x.continuity)}
                <span class="bt-sugg-btns">${copyBtn('bt-funcopy', i)}${applyBtn('bt-funapply', i)}</span></div>
            <div class="bt-fixwhat" style="margin-top:6px">${escapeHtml(x.idea || '')}</div>
            ${x.why ? `<div class="bt-prose bt-muted">${prose(x.why)}</div>` : ''}
            ${x.paste ? `<pre class="bt-paste">${escapeHtml(x.paste)}</pre>` : ''}
        </article>`).join('');
    const rows = arr(r.read?.rows);
    const levels = Object.entries(FUN_LEVEL).map(([k, v]) => [v.label, rows.filter(x => x.level === k).length]).filter(x => x[1]).map(([l, n]) => `${l} ${n}`).join(' · ');
    const goto = (list) => arr(list).map(n => `<button type="button" class="bt-linkbtn bt-gotomsg" data-mes="${Number(n)}" data-chat="${escapeHtml(r.read?.chatId || '')}" title="채팅에서 이 메시지로 이동">#${Number(n)}</button>`).join(' ');
    // analyses before v4.22.0 have no reply numbers
    const devices = r.read?.rows ? arr(r.devices).slice(0, 8).map(x => `
        <article class="bt-engine ${x.msgs?.length ? 'bt-engine-strong' : 'bt-engine-weak'}">
            <div class="bt-issue-head"><span class="bt-issue-cat">${escapeHtml(x.name || '장치')}</span></div>
            <dl class="bt-dev">${[['언제', x.trigger], ['무엇을', x.beat], ['왜 재밌나', x.effect], ['카드에서', x.card]].filter(y => String(y[1] || '').trim()).map(([k, y]) => `<dt>${k}</dt><dd>${escapeHtml(y)}</dd>`).join('')}</dl>
            <p class="bt-note">${x.msgs?.length ? `실제로 나온 답장: ${goto(x.msgs)}` : rows.length ? '카드에는 있는데 읽은 답장에서는 안 나왔어요.' : '카드만 보고 찾았어요.'}</p>
        </article>`).join('') : renderList(deviceLines(r.devices));
    const dull = arr(r.dull).map(x => `
        <article class="bt-engine bt-engine-weak">
            <div class="bt-fixwhat">${escapeHtml(x.what)}</div>
            <dl class="bt-dev">${[['원인', x.cause], ['고치는 법', x.fix]].filter(y => String(y[1] || '').trim()).map(([k, y]) => `<dt>${k}</dt><dd>${escapeHtml(y)}</dd>`).join('')}</dl>
            ${x.msgs?.length ? `<p class="bt-note">이런 답장: ${goto(x.msgs)}</p>` : ''}
        </article>`).join('');
    el.innerHTML = `
        <section class="bt-card bt-hero">
            ${ringHtml(fun)}
            <div class="bt-hero-meta">
                <h3>재미 분석</h3>
                <div class="bt-hero-sub"><span>${escapeHtml(whenText(fp.time))}</span></div>
                ${levels ? `<div class="bt-hero-sub"><span>${levels}</span></div>` : ''}
                ${r.read?.all > rows.length ? `<div class="bt-hero-sub"><span>답장 ${r.read.all}개 중 처음부터 끝까지 고르게 ${rows.length}개를 읽었어요</span></div>` : ''}
                ${r.read?.parts ? `<div class="bt-hero-sub"><span>앞부분 ${r.read.parts[0]}점 · 중간 ${r.read.parts[1]}점 · 뒷부분 ${r.read.parts[2]}점${r.read.parts[0] - r.read.parts[2] >= 12 ? ' — 뒤로 갈수록 재미가 떨어져요' : ''}</span></div>` : ''}
            </div>
        </section>
        ${r.summary ? `<section class="bt-card bt-summary">${ico('masks-theater')}<div class="bt-prose">${prose(r.summary)}</div></section>` : ''}
        ${arr(r.devices).length ? `<section class="bt-card">${cardHead('Devices', '실제로 재미를 만드는 순간', r.read?.replies ? `이 채팅의 답장 ${r.read.replies}개를 읽고 찾았어요${r.read.good ? ` (좋음 표시 ${r.read.good}개)` : '. 재밌던 답장에 <b>좋음</b>을 표시하고 다시 분석하면 더 정확해져요'}.` : '채팅이 없어서 카드만 보고 찾았어요. 재밌던 채팅을 열고 다시 분석하면 더 정확해요.')}<div class="bt-stack">${devices}</div></section>` : ''}
        ${dull ? `<section class="bt-card">${cardHead('Dull', '재미를 깎는 것', '읽은 답장에서 지루했던 이유예요. 아래 <b>더 재밌게 만들기</b>가 이걸 먼저 고쳐요.')}<div class="bt-stack">${dull}</div></section>` : ''}
        ${rows.length ? `<details class="bt-card bt-fold-card bt-funread"><summary>${ico('list-check')}<span>답장마다 어떻게 읽었나</span><small>답장 ${rows.length}개</small>${ico('chevron-down')}</summary><p class="bt-note">무난한 답장은 50점이에요. 읽은 게 내 느낌과 다르면 그 답장에 <b>좋음</b>이나 <b>노잼</b>을 표시하고 다시 분석해 주세요.</p>${funRowsHtml(rows, r.read.chatId)}</details>` : ''}
        ${engines ? `<section class="bt-card">${cardHead('Fun engines', '재미를 만드는 장치', '이 카드에서 롤플을 재밌게 만드는 형식이에요.')}<div class="bt-stack">${engines}</div></section>` : ''}
        ${protect ? `<section class="bt-card bt-card-accent">${cardHead('Protected', '지켜야 할 부분', '이 항목들은 이제 수정 제안·토큰 다이어트에서 지우거나 줄이지 않아요.')}<ul class="bt-list bt-protect">${protect}</ul></section>` : ''}
        ${improve ? `<section class="bt-card">${cardHead('Level up', '더 재밌게 만들기')}<div class="bt-stack">${improve}</div></section>` : ''}
        ${r.style_summary ? `<section class="bt-card">${cardHead('Formula', '이 봇의 재미 공식', '저장하면 다른 봇을 평가·수정할 때도 이 스타일을 기준으로 제안해요.')}
            <div class="bt-prose">${prose(r.style_summary, 99)}</div>
            <div class="bt-actions">
                <button type="button" id="bt_fun_saveref" class="bt-btn bt-btn-primary">${ico('star')}<span>${refSaved ? '기준 스타일 덮어쓰기' : '기준 스타일로 저장'}</span></button>
                ${refSaved ? `<button type="button" id="bt_fun_clearref" class="bt-btn">${ico('xmark')}<span>기준 스타일 지우기</span></button>` : ''}
            </div>
        </section>` : ''}`;
    el.querySelectorAll('.bt-gotomsg').forEach(b => b.addEventListener('click', (e) => { e.preventDefault(); gotoChatMessage(Number(b.dataset.mes), b.dataset.chat); }));
    el.querySelectorAll('.bt-funcopy').forEach(b => b.addEventListener('click', () => copyText(r.improve?.[Number(b.dataset.idx)]?.paste || '')));
    el.querySelectorAll('.bt-funapply').forEach(b => b.addEventListener('click', () => {
        const x = r.improve?.[Number(b.dataset.idx)];
        if (x) openApplyDialog({ field: x.where, text: x.paste || '', reason: x.idea || '' });
    }));
    $id('fun_saveref')?.addEventListener('click', async () => {
        if (!await openStyleSaveDialog(r, fp)) return;
        renderRestyleSource();
        toastr.success('기준 재미 스타일로 저장했어요. 이제 모든 봇의 제안이 이 스타일을 따라요.');
        renderFunAnalysis(data);
    });
    $id('fun_clearref')?.addEventListener('click', () => {
        getSettings().funReference = '';
        getSettings().funReferenceSamples = '';
        getSettings().funReferenceStyle = null;
        saveSettings();
        renderRestyleSource();
        toastr.info('기준 재미 스타일을 지웠어요');
        renderFunAnalysis(data);
    });
}


