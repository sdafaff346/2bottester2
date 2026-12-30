// ---------------------------------------------------------------------------
// 긴 채팅 점검 (v4.10.0): memory contradictions across a long chat, and how much the swipes of one
// message wobble. Both read the chat only; nothing new is generated in the chat.
// ---------------------------------------------------------------------------

function longChatCardHtml() {
    return `
      <section class="bt-card" id="bt_longchat_card">
        ${cardHead('Long chat', '긴 채팅 점검', '긴 채팅에서 봇이 앞에서 정한 일을 잊거나 뒤집는지, 같은 답장을 다시 뽑을 때(스와이프) 캐릭터가 흔들리는지 봐요.')}
        <h4 class="bt-subhead">기억 모순 찾기</h4>
        <div class="bt-evalrange">
          <label class="bt-evalrange-f"><span>#</span><input id="bt_memfrom" class="bt-input bt-num" type="number" min="0" inputmode="numeric" placeholder="처음" aria-label="시작 메시지 번호"></label>
          <span class="bt-evalrange-sep" aria-hidden="true">~</span>
          <label class="bt-evalrange-f"><span>#</span><input id="bt_memto" class="bt-input bt-num" type="number" min="0" inputmode="numeric" placeholder="끝" aria-label="끝 메시지 번호"></label>
        </div>
        <p class="bt-note">비워 두면 채팅 처음부터 끝까지 봐요. 긴 채팅은 나눠 읽고, 앞부분에서 정한 일을 뒷부분과 맞춰 봐요(AI 1번, 아주 긴 채팅은 6번쯤).</p>
        <div class="bt-actions"><button type="button" id="bt_memrun" class="bt-btn">${ico('timeline')}<span>기억 모순 찾기</span></button></div>
        <h4 class="bt-subhead">스와이프 흔들림</h4>
        ${field('볼 봇 답장', '<input id="bt_swipemsg" class="bt-input bt-num" type="number" min="0" inputmode="numeric" placeholder="비우면 스와이프가 있는 마지막 답장" aria-label="봇 답장 번호">', '스와이프 2개 이상')}
        <div class="bt-actions"><button type="button" id="bt_swiperun" class="bt-btn">${ico('shuffle')}<span>스와이프 흔들림 보기</span></button></div>
        <p class="bt-note">새로 뽑지 않고, 이미 있는 스와이프만 비교해요.</p>
      </section>
      <div id="bt_doc_mem" class="bt-result"></div>
      <div id="bt_doc_swipe" class="bt-result"></div>`;
}

const MEM_LOG_CHARS = 60000;
const MEM_PARTS = 5;
const MEM_PER = 1500;

/**
 * Numbered logs of a message range (v4.31.0). A long chat is read in up to MEM_PARTS parts; only when that is not
 * enough do messages get shorter. It used to go into one log, about 140 characters per message from 300 messages on.
 */
function memLogs(part) {
    const short = (t, n) => (t.length <= n ? t : `${t.slice(0, Math.ceil(n * 0.6))} […] ${t.slice(t.length - Math.floor(n * 0.4))}`);
    const pack = (per) => {
        const out = [[]];
        let size = 0;
        for (const x of part) {
            const line = evalLine({ ...x, m: { ...x.m, mes: short(String(x.m.mes ?? ''), per) } }, Infinity);
            if (size && size + line.length + 2 > MEM_LOG_CHARS) { out.push([]); size = 0; }
            out.at(-1).push(line);
            size += line.length + 2;
        }
        return out;
    };
    let per = MEM_PER;
    let logs = pack(per);
    while (logs.length > MEM_PARTS && per > 40) { per = Math.round(per * 0.8); logs = pack(per); }
    return { logs: logs.map(x => x.join('\n\n')), per };
}

async function runMemoryCheck() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const r = resolveEvalRange($id('memfrom')?.value ?? '', $id('memto')?.value ?? '');
    if (r.error) { toastr.warning(r.error); return; }
    if (r.note) toastr.info(r.note);
    const { part } = evalSlice(0, { from: r.from, to: r.to });
    if (part.filter(x => !x.m.is_user).length < 3) { toastr.warning('이 범위에 봇 답장이 3개 이상 있어야 해요. 범위를 넓혀 주세요.'); return; }
    const s = getSettings();
    const cd = await loadCharData(char);
    const { logs, per } = memLogs(part);
    const many = logs.length > 1;
    const validMsgs = logMsgIds(logs.join('\n\n'));
    if (many) toastr.info(`채팅이 길어서 ${logs.length}부분으로 나눠 읽어요. AI를 ${logs.length + 1}번 불러요.`, '봇 테스터', { timeOut: 7000 });
    const chatId = ctx().getCurrentChatId?.() ?? '';
    const chat = [...arr(ctx().chat)]; // a copy: SillyTavern empties the list when another chat is opened
    if (running) return; // pressed twice while the lines above were waiting
    running = true;
    updateRunState();
    try {
        const systemFor = (facts) => [
            'You check a long roleplay chat for memory contradictions: a BOT reply that contradicts a fact the chat itself established earlier.',
            'Facts that count: names and nicknames, relationships and how they address each other, past events in this chat, places, time of day and dates, injuries and states, items given or lost, promises and plans, things the character said about themselves.',
            'Report a pair only when the later bot reply clearly says the opposite of, or forgets, the earlier message. Character growth, a lie the scene shows as a lie, a joke, or a fact the scene changed on purpose is not a contradiction.',
            'Ignore the card and the original work: compare the chat only with itself.',
            MSG_NUMBER_RULE,
            '"later" = the [#N] number of the bot reply that contradicts; "earlier" = the [#N] number of the message that established the fact (earlier < later). Each quote is the exact words from that message, copied, short.',
            '"memory_line" = one ready-to-paste line that states the established fact positively, for a chat summary or author\'s note, in the chat\'s language, with {{char}} and {{user}} for the two names. Example: "{{char}} broke {{user}}\'s umbrella on the first day and still owes them a new one."',
            facts ? 'This is one part of a longer chat. Also list in "facts" up to 40 lasting facts this part establishes or changes (the kinds above), in order: "n" = the [#N] number, "fact" = one short sentence with who, what and when, "quote" = the exact words, short. They will be compared with the other parts, so include things that could be contradicted later, and every place where a BOT reply states one of them differently.' : '',
            'At most 8 items, the clearest first.',
            NO_SHIP_RULE,
            'Human-readable strings in natural Korean. JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            '{"summary": "<1-2 Korean sentences>", "items": [{"severity": "high"|"medium"|"low", "fact": "<what was established>", "conflict": "<what the later reply says instead>", "earlier": <N>, "earlier_quote": "", "later": <N>, "later_quote": "", "memory_line": ""}]' + (facts ? ', "facts": [{"n": <N>, "fact": "", "quote": ""}]' : '') + '}',
        ].filter(Boolean).join('\n');
        const ask = (title, text, facts, label) => requestJsonComplete({ system: withCustom(systemFor(facts), 'doctor'), prompt: [
            cd.authorNote ? `[Creator's note]\n${truncate(cd.authorNote, 1500)}` : '',
            `${title}\n${text}`,
            'Now output the JSON.',
        ].filter(Boolean).join('\n\n'), profileId: s.evalProfile, maxTokens: facts ? 8000 : 5000, label });
        let raw;
        let lostParts = 0;
        if (!many) raw = await ask(`[Chat log — messages #${r.from} to #${r.to}]`, logs[0], false, '🧠 긴 채팅 기억 모순 찾는 중…');
        else {
            const got = [];
            for (const [i, log] of logs.entries()) {
                if (stopRequested) throw new Error('중단됨');
                try { got.push(await ask(`[Chat log — part ${i + 1} of ${logs.length}]`, log, true, `🧠 (${i + 1}/${logs.length + 1}) 긴 채팅 나눠 읽는 중…`)); }
                catch (e) { if (stopRequested || e.message === '중단됨') throw e; lostParts++; console.warn(LOG, 'memory check: one part failed', e); }
            }
            if (!got.length) throw new Error('AI가 채팅을 한 부분도 읽지 못했어요. 다시 눌러 주세요');
            const who = (n) => (chat[n]?.is_user ? 'USER' : 'BOT');
            const facts = got.flatMap(x => arr(x?.facts)).map(x => ({ n: Number(String(x?.n ?? '').replace(/^#/, '')), fact: String(x?.fact || ''), quote: String(x?.quote || '') }))
                .filter(x => validMsgs.has(x.n) && x.fact && x.quote).sort((a, b) => a.n - b.n);
            const across = facts.length ? await ask('[Facts read from the whole chat, in order. The quotes are exact words of the messages. Report only pairs you can support with two of these quotes, copied unchanged]', facts.map(x => `[#${x.n}] [${who(x.n)}] ${truncate(x.fact, 200)} — "${truncate(x.quote, 200)}"`).join('\n'), false, `🧠 (${logs.length + 1}/${logs.length + 1}) 앞뒤 맞춰 보는 중…`) : null;
            const seen = new Set();
            const all = [...arr(across?.items), ...got.flatMap(x => arr(x?.items))].filter(x => { const k = `${x?.earlier}:${x?.later}`; return !seen.has(k) && seen.add(k); });
            raw = { summary: across?.summary || got.map(x => x?.summary).filter(Boolean).at(-1) || '', items: all };
        }
        const num = (v) => Number(String(v ?? '').replace(/^#/, ''));
        const inMsg = (n, q) => { const m = chat[n]; return !!m && typeof m.mes === 'string' && quoteKey(q).length >= 4 && quoteKey(m.mes).includes(quoteKey(q)); };
        const all = arr(raw?.items);
        const items = all.filter(x => {
            const a = num(x?.earlier); const b = num(x?.later);
            return Number.isInteger(a) && Number.isInteger(b) && a < b && validMsgs.has(a) && validMsgs.has(b) && chat[b] && !chat[b].is_user && inMsg(a, x.earlier_quote) && inMsg(b, x.later_quote);
        }).map(x => ({
            severity: SEV_ORDER[x.severity] !== undefined ? x.severity : 'medium',
            fact: String(x.fact || ''), conflict: String(x.conflict || ''),
            earlier: num(x.earlier), earlier_quote: truncate(String(x.earlier_quote), 200),
            later: num(x.later), later_quote: truncate(String(x.later_quote), 200),
            memory_line: String(x.memory_line || ''),
        }));
        const entry = { time: Date.now(), chatId, range: { from: r.from, to: r.to }, per, parts: logs.length, lostParts, summary: String(raw?.summary || ''), items, dropped: all.length - items.length };
        cd.doctor = { ...(cd.doctor || {}), memory: entry };
        await saveCharData(char, cd);
        if (!canShow(char, '기억 모순 찾기')) return;
        renderMemResult(entry);
        setStatus(`✅ 기억 모순 찾기 완료 — ${items.length}개 찾았어요`);
        scrollPanelTo($id('doc_mem'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 기억 모순 찾기 실패: ${e.message}`);
        btError(`기억 모순 찾기 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

function msgGotoBtn(n, chatId, label) {
    return `<button type="button" class="bt-linkbtn bt-gotomsg" data-mes="${Number(n)}" data-chat="${escapeHtml(chatId || '')}" title="채팅에서 이 메시지로 가기">${ico('arrow-up-right-from-square')} ${label} #${Number(n)} 보기</button>`;
}

function renderMemResult(entry) {
    const el = $id('doc_mem');
    if (!el) return;
    if (!entry) { el.innerHTML = ''; return; }
    const items = [...arr(entry.items)].sort((a, b) => (SEV_ORDER[a.severity] ?? 3) - (SEV_ORDER[b.severity] ?? 3));
    el.innerHTML = `<section class="bt-card">
        ${cardHead('Memory', `기억 모순 ${items.length}개`, `#${entry.range.from}~#${entry.range.to} · ${escapeHtml(whenText(entry.time))}`)}
        ${entry.summary ? `<div class="bt-prose">${prose(entry.summary)}</div>` : ''}
        ${items.length ? `<div class="bt-stack">${items.map((x, i) => `
          <article class="bt-issue bt-sev-line-${x.severity}">
            <div class="bt-issue-head">${sevTag(x.severity)}<span class="bt-issue-cat">${escapeHtml(x.fact)}</span></div>
            <p class="bt-crit-cause"><span>앞</span>${escapeHtml(x.earlier_quote)}</p>${msgGotoBtn(x.earlier, entry.chatId, '앞 메시지')}
            <p class="bt-crit-cause"><span>뒤</span>${escapeHtml(x.later_quote)}</p>${msgGotoBtn(x.later, entry.chatId, '뒤 답장')}
            ${x.conflict ? `<p class="bt-note">${escapeHtml(x.conflict)}</p>` : ''}
            ${x.memory_line ? `<div class="bt-paste-wrap"><pre class="bt-paste">${escapeHtml(x.memory_line)}</pre><span class="bt-paste-actions">${copyBtn('bt-memcopy', i)}</span></div>
            <p class="bt-note">요약이나 작가 노트에 넣으면 봇이 이 사실을 계속 기억해요.</p>` : ''}
          </article>`).join('')}</div>`
            : `<div class="bt-callout">${ico('circle-check')}<div class="bt-prose"><p>이 범위에서 앞뒤가 안 맞는 답장을 찾지 못했어요.</p></div></div>`}
        ${entry.dropped ? `<p class="bt-note">AI가 낸 것 중 메시지 번호나 인용이 실제 채팅과 맞지 않은 ${entry.dropped}개는 뺐어요.</p>` : ''}
        ${entry.lostParts ? `<p class="bt-apply-warn">${ico('triangle-exclamation')} ${entry.parts}부분 중 ${entry.lostParts}부분은 AI가 읽지 못했어요. 다시 누르면 처음부터 읽어요.</p>` : ''}
        ${entry.parts > 1 ? `<p class="bt-note">채팅이 길어서 ${entry.parts}부분으로 나눠 읽었어요.</p>` : ''}
        ${entry.per < (entry.parts ? MEM_PER : 1200) ? `<p class="bt-note">긴 메시지는 ${entry.per}자까지만 봤어요. 범위를 좁히면 더 자세히 봐요.</p>` : ''}
      </section>`;
    el.querySelectorAll('.bt-gotomsg').forEach(b => b.addEventListener('click', (e) => { e.preventDefault(); gotoChatMessage(Number(b.dataset.mes), b.dataset.chat || ''); }));
    el.querySelectorAll('.bt-memcopy').forEach(b => b.addEventListener('click', () => copyText(items[Number(b.dataset.idx)]?.memory_line || '')));
}

/** Bot message to compare swipes of: the number typed, or the last bot reply with 2+ swipes. */
function swipeTarget(typed) {
    const chat = arr(ctx().chat);
    const ok = (m) => m && !m.is_user && !m.is_system && arr(m.swipes).filter(x => String(x || '').trim()).length >= 2;
    if (String(typed ?? '').trim() !== '') {
        const n = Math.round(Number(typed));
        if (!Number.isInteger(n) || !chat[n]) return { error: `#${typed} 메시지가 이 채팅에 없어요` };
        if (chat[n].is_user) return { error: `#${n}${josa(n, '은/는')} 유저 메시지예요. 봇 답장 번호를 넣어 주세요.` };
        if (!ok(chat[n])) return { error: `#${n} 답장에는 스와이프가 2개 이상 없어요. 채팅에서 오른쪽 화살표로 다시 뽑은 뒤 해 주세요.` };
        return { n };
    }
    for (let i = chat.length - 1; i >= 0; i--) if (ok(chat[i])) return { n: i };
    return { error: '스와이프가 2개 이상인 봇 답장이 없어요. 채팅에서 봇 답장을 오른쪽 화살표로 다시 뽑은 뒤 해 주세요.' };
}

async function runSwipeCheck() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const t = swipeTarget($id('swipemsg')?.value);
    if (t.error) { toastr.warning(t.error); return; }
    const chat = arr(ctx().chat);
    const chatId = ctx().getCurrentChatId?.() ?? '';
    const msg = chat[t.n];
    const swipes = arr(msg.swipes).map((x, i) => ({ i, text: String(x || '') })).filter(x => x.text.trim()).slice(0, 8);
    const s = getSettings();
    const cd = await loadCharData(char);
    const before = chat.slice(Math.max(0, t.n - 6), t.n).map((m, k) => ({ m, idx: t.n - Math.min(6, t.n) + k })).filter(x => x.m && !x.m.is_system && typeof x.m.mes === 'string');
    if (running) return; // pressed twice while the lines above were waiting
    running = true;
    updateRunState();
    try {
        const system = [
            'You compare several alternative versions (swipes) of the SAME bot reply in a roleplay chat, written for the same moment.',
            'Variety in events and wording is good. What should stay the same is the character: personality, speech style (first person, how they address {{user}}, sentence endings, verbal tics), attitude toward {{user}} at this point, and facts the chat already established.',
            'For each swipe give "score" 0-100 = how in character it is for this moment, and "note" = one Korean line.',
            '"steady": what stays the same across the swipes (Korean, short). "wobble": each aspect of the character that changes between swipes, with the swipe numbers that break from the rest.',
            'For each wobble, "fix_paste" = a ready-to-paste card line that makes the bot keep that aspect steady, written as a positive directive (what {{char}} does), and "fix_note" = one Korean line. Follow PASTE TEXT LANGUAGE.',
            funGuard(cd),
            pasteLangRule(cd),
            NO_SHIP_RULE,
            'Human-readable strings in natural Korean. JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            '{"summary": "<1-2 Korean sentences>", "swipes": [{"n": 1, "score": 0, "note": ""}], "steady": [""], "wobble": [{"aspect": "", "detail": "", "swipes": [1], "fix_where": "description|personality|mes_example|char_note", "fix_paste": "", "fix_note": ""}]}',
        ].join('\n');
        const prompt = [
            `[Character card]\n${truncate(collectCard(char), 30000)}`,
            before.length ? `[Chat right before the reply]\n${before.map(x => evalLine(x, 800)).join('\n\n')}` : '',
            `[Swipes of bot reply #${t.n}]\n${swipes.map((x, k) => `[S${k + 1}]\n${clipMiddle(x.text, 4000)}`).join('\n\n')}`,
            'Now output the JSON.',
        ].filter(Boolean).join('\n\n');
        const raw = await requestJsonComplete({ system: withCustom(system, 'doctor'), prompt, profileId: s.evalProfile, maxTokens: 3500, label: '🔎 스와이프 비교 중…' });
        const byN = new Map(arr(raw?.swipes).map(x => [Number(x?.n), x]));
        const rows = swipes.map((x, k) => {
            const g = byN.get(k + 1);
            const sc = Number(g?.score);
            return { n: k + 1, swipe: x.i, chars: x.text.length, score: Number.isFinite(sc) ? Math.max(0, Math.min(100, Math.round(sc))) : null, note: String(g?.note || ''), current: x.i === Number(msg.swipe_id) };
        });
        const scored = rows.filter(x => x.score !== null).map(x => x.score);
        const entry = {
            time: Date.now(), msg: t.n, chatId,
            summary: String(raw?.summary || ''), rows,
            spread: scored.length >= 2 ? Math.max(...scored) - Math.min(...scored) : null,
            steady: arr(raw?.steady).map(String).filter(Boolean).slice(0, 6),
            wobble: arr(raw?.wobble).filter(x => x && x.aspect).slice(0, 6).map(x => ({
                aspect: String(x.aspect), detail: String(x.detail || ''),
                swipes: arr(x.swipes).map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= rows.length),
                fix_where: APPLY_FIELDS[x.fix_where] ? x.fix_where : 'description', fix_paste: String(x.fix_paste || ''), fix_note: String(x.fix_note || ''),
            })),
        };
        cd.doctor = { ...(cd.doctor || {}), swipe: entry };
        await saveCharData(char, cd);
        if (!canShow(char, '스와이프 비교')) return;
        renderSwipeResult(entry);
        setStatus(`✅ 스와이프 비교 완료 — #${t.n} 답장 ${rows.length}개${entry.spread !== null ? `, 점수 차이 ${entry.spread}점` : ''}`);
        scrollPanelTo($id('doc_swipe'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 스와이프 비교 실패: ${e.message}`);
        btError(`스와이프 비교 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

function renderSwipeResult(entry) {
    const el = $id('doc_swipe');
    if (!el) return;
    if (!entry) { el.innerHTML = ''; return; }
    const level = entry.spread === null ? '' : entry.spread >= 30 ? '많이 흔들려요' : entry.spread >= 15 ? '조금 흔들려요' : '고르게 나와요';
    el.innerHTML = `<section class="bt-card">
        ${cardHead('Swipes', `#${entry.msg} 답장 스와이프 ${entry.rows.length}개${level ? ` · ${level}` : ''}`, escapeHtml(whenText(entry.time)))}
        ${msgGotoBtn(entry.msg, entry.chatId, '답장')}
        ${entry.summary ? `<div class="bt-prose">${prose(entry.summary)}</div>` : ''}
        <div class="bt-tokrows">${entry.rows.map(x => `<div class="bt-tokrow"><span class="bt-tokrow-label">스와이프 ${x.n}<small>${x.chars.toLocaleString()}자${x.current ? ' · 보이는 중' : ''}</small></span><span class="bt-tokrow-bar"><i style="width:${x.score ?? 0}%;background:${scoreColor(x.score ?? 0)}"></i></span><span class="bt-tokrow-n">${x.score === null ? '-' : `${x.score}점`}</span></div>${x.note ? `<p class="bt-note">${escapeHtml(x.note)}</p>` : ''}`).join('')}</div>
        ${entry.spread !== null ? `<p class="bt-note">가장 높은 점수와 낮은 점수의 차이: ${entry.spread}점</p>` : ''}
        ${entry.steady.length ? `<h4 class="bt-subhead">매번 같은 점</h4>${renderList(entry.steady, 'bt-list-check')}` : ''}
        ${entry.wobble.length ? `<h4 class="bt-subhead">흔들리는 점</h4><div class="bt-stack">${entry.wobble.map((w, i) => `
          <article class="bt-issue bt-sev-line-medium">
            <div class="bt-fixwhat">${escapeHtml(w.aspect)}${w.swipes.length ? ` <small class="bt-muted">스와이프 ${w.swipes.join(', ')}</small>` : ''}</div>
            ${w.detail ? `<div class="bt-prose bt-muted">${prose(w.detail)}</div>` : ''}
            ${w.fix_note ? `<p class="bt-crit-cause"><span>고치기</span>${escapeHtml(w.fix_note)}</p>` : ''}
            ${w.fix_paste ? `<div class="bt-paste-wrap"><pre class="bt-paste">${escapeHtml(w.fix_paste)}</pre><span class="bt-paste-actions">${copyBtn('bt-swipecopy', i)}${applyBtn('bt-swipeapply', i)}</span></div>` : ''}
          </article>`).join('')}</div>` : ''}
      </section>`;
    el.querySelectorAll('.bt-gotomsg').forEach(b => b.addEventListener('click', (e) => { e.preventDefault(); gotoChatMessage(Number(b.dataset.mes), b.dataset.chat || ''); }));
    el.querySelectorAll('.bt-swipecopy').forEach(b => b.addEventListener('click', () => copyText(entry.wobble[Number(b.dataset.idx)]?.fix_paste || '')));
    el.querySelectorAll('.bt-swipeapply').forEach(b => b.addEventListener('click', () => {
        const w = entry.wobble[Number(b.dataset.idx)];
        if (w) openApplyDialog({ field: w.fix_where, text: w.fix_paste, reason: `스와이프 흔들림: ${w.aspect}${w.fix_note ? ` — ${w.fix_note}` : ''}` });
    }));
}

function doctorPageHtml() {
    return `
    <div class="bt-page" data-page="doctor" style="display:none">
      <nav class="bt-jump" aria-label="진단 메뉴">${DOCTOR_MENU.map(([group, list]) => `<div class="bt-jump-group"><span>${group}</span><div>${list.map(([id, l]) => `<button type="button" class="bt-jump-btn" data-to="bt_${id}">${l}</button>`).join('')}</div></div>`).join('')}</nav>
      <p class="bt-note bt-jump-hint" id="bt_doc_hint">처음이면 <button type="button" class="bt-linkbtn" id="bt_doc_first">전체 검사</button>부터 해 보세요. 카드와 로어북을 한 번에 봐요.</p>
${rescueCardHtml()}
      <section class="bt-card" id="bt_doc_main">
        ${cardHead('Card doctor', '하나씩 진단', '한 가지만 골라서 전체 검사보다 자세히 봐요.')}
        <h4 class="bt-subhead">카드와 로어북</h4>
        <div class="bt-vset-btns">
          <button type="button" class="bt-vset-btn" id="bt_docbtn_greet">
            <span class="bt-doc-ico">${ico('door-open')}</span>
            <span class="bt-vset-text"><b>첫 메시지 진단</b><small>첫 메시지와 대체 인사말이 대화를 잘 열고 원작과 맞는지 봐요. (AI 1번)</small></span>${ico('chevron-right')}
          </button>
          <button type="button" class="bt-vset-btn" id="bt_docbtn_local">
            <span class="bt-doc-ico">${ico('calculator')}</span>
            <span class="bt-vset-text"><b>토큰·구조 검사</b><small>토큰 수, 금지문, 중복, 키워드를 봐요. AI 없이 바로 끝나요.</small></span>${ico('chevron-right')}
          </button>
          <button type="button" class="bt-vset-btn" id="bt_docbtn_lore">
            <span class="bt-doc-ico">${ico('book-atlas')}</span>
            <span class="bt-vset-text"><b>로어북 검사</b><small>로어북 내용과 키워드를 보고, 채팅·카드와도 맞춰 봐요.</small></span>${ico('chevron-right')}
          </button>
          <button type="button" class="bt-vset-btn" id="bt_docbtn_card">
            <span class="bt-doc-ico">${ico('stethoscope')}</span>
            <span class="bt-vset-text"><b>모델별 적합도</b><small>GPT, Claude, Gemini가 잘못 알아들을 문장을 찾아요. (AI 1번)</small></span>${ico('chevron-right')}
          </button>
        </div>
        <h4 class="bt-subhead">지금 채팅</h4>
        <div class="bt-vset-btns">
          <button type="button" class="bt-vset-btn" id="bt_docbtn_fun">
            <span class="bt-doc-ico">${ico('masks-theater')}</span>
            <span class="bt-vset-text"><b>재미 분석</b><small>재밌는 순간과 지루한 이유를 찾아요. (AI 2번)</small></span>${ico('chevron-right')}
          </button>
          <button type="button" class="bt-vset-btn" id="bt_docbtn_chat">
            <span class="bt-doc-ico">${ico('comments')}</span>
            <span class="bt-vset-text"><b>롤플 채팅 아쉬운 점</b><small>여러 답장에서 되풀이되는 캐붕, 말투 실수, 잊은 설정을 찾아요. (AI 1번)</small></span>${ico('chevron-right')}
          </button>
        </div>
        <p class="bt-note">채팅에 점수를 매기려면 테스트 탭의 “내 채팅 평가”를 써 주세요.</p>
        <p class="bt-note">토큰 수는 지금 연결된 모델의 토크나이저 기준이에요. GPT·Claude·Gemini끼리는 ±10~20% 정도 차이 나요.</p>
      </section>
${wholeCardHtml()}
${compareCardHtml()}
${kindDoctorHtml()}
      <nav id="bt_docviews" class="bt-docviews" aria-label="볼 결과 고르기" style="display:none"></nav>
      <div id="bt_doc_fun" class="bt-result"></div>
      <div id="bt_doc_greet" class="bt-result"></div>
${restyleCardHtml()}
      <div id="bt_doc_local_view" class="bt-result"></div>
      <div id="bt_doc_lore" class="bt-result"></div>
      <div id="bt_doc_card" class="bt-result"></div>
      <div id="bt_doc_chat" class="bt-result"></div>
${longChatCardHtml()}
${dedupCardHtml()}
${dietCardHtml()}
      <section class="bt-card" id="bt_applylog_card">
        ${cardHead('History', '적용 기록', '봇 테스터로 카드와 로어북에 넣은 내용이에요. 하나만 골라 되돌려도 다른 수정은 남고, 되돌린 것도 다시 적용할 수 있어요.')}
        <div id="bt_apply_log" class="bt-stack"></div>
      </section>
    </div>`;
}

function renderDoctorLocal(stats, lint) {
    const el = $id('doc_local_view');
    if (!el) return;
    const max = Math.max(1, ...stats.rows.map(r => r.tokens), stats.loreConstant, stats.loreTriggeredTokens);
    const row = (label, n, sub = '') => `<div class="bt-tokrow"><span class="bt-tokrow-label">${label}${sub ? `<small>${sub}</small>` : ''}</span><span class="bt-tokrow-bar"><i style="width:${Math.max(2, n / max * 100)}%"></i></span><span class="bt-tokrow-n">${n.toLocaleString()}</span></div>`;
    const rows = stats.rows.map(r => row(escapeHtml(r.label), r.tokens, r.permanent ? '' : '1회')).join('')
        + (stats.loreConstant ? row('상시 로어북', stats.loreConstant) : '')
        + (stats.loreTriggeredCount ? row('키워드 로어북', stats.loreTriggeredTokens, `${stats.loreTriggeredCount}개 · 발동할 때만`) : '');
    const pct = stats.maxContext ? Math.round(stats.permanent / stats.maxContext * 100) : null;
    const findings = lint.map(f => `
        <article class="bt-issue bt-sev-line-${f.severity}">
            <div class="bt-issue-head">${sevTag(f.severity)}<span class="bt-issue-cat">${escapeHtml(f.category)}</span></div>
            <div class="bt-fixwhat">${escapeHtml(f.title)}</div>
            <div class="bt-prose bt-muted">${prose(f.detail)}</div>
            ${f.examples?.length ? `<ul class="bt-list bt-examples">${f.examples.map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul>` : ''}
        </article>`).join('');
    el.innerHTML = `
        <section class="bt-card">
            ${cardHead('Tokens', '토큰 사용량')}
            <div class="bt-tokhero">
                <div><span class="bt-tokhero-n">${stats.permanent.toLocaleString()}</span><span class="bt-tokhero-unit">토큰</span></div>
                <div class="bt-tokhero-meta"><span class="bt-tag bt-lvl-${stats.level.key}">${stats.level.label}</span><span>매 응답마다 항상 들어가는 양${pct !== null ? ` · 컨텍스트의 ${pct}%` : ''}</span></div>
            </div>
            <div class="bt-tokrows">${rows}</div>
        </section>
        <section class="bt-card">
            ${cardHead('Lint', '구조 검사', lint.length ? `${lint.length}가지를 찾았어요.` : '')}
            ${findings ? `<div class="bt-stack">${findings}</div>` : `<div class="bt-callout">${ico('circle-check')}<div class="bt-prose"><p>금지문 비율, 강조어, 중복, 로어북 키워드, 카드 정규식, 상태창 규칙 모두 괜찮아요.</p></div></div>`}
        </section>`;
}

function renderDoctorCard(entry) {
    const el = $id('doc_card');
    if (!el) return;
    if (!entry?.result) { el.innerHTML = ''; return; }
    const r = entry.result;
    const overall = Math.max(0, Math.min(100, Number(r.overall) || 0));
    const models = Object.keys(MODEL_FAMILIES).map(k => {
        const m = arr(r.model_fit).find(x => String(x.model).toLowerCase().includes(k)) || {};
        const sc = Math.max(0, Math.min(100, Number(m.score) || 0));
        return `<article class="bt-model">
            <div class="bt-model-head"><span class="bt-model-name">${ico(MODEL_FAMILIES[k].icon)}${MODEL_FAMILIES[k].label}</span><span class="bt-vcard-score" style="color:${scoreColor(sc)}">${sc}<small>점</small></span></div>
            <div class="bt-bar"><i style="width:${sc}%;background:${scoreColor(sc)}"></i></div>
            <dl class="bt-dl">
                ${m.good ? `<dt>장점</dt><dd>${escapeHtml(m.good)}</dd>` : ''}
                ${m.risk ? `<dt>위험</dt><dd>${escapeHtml(m.risk)}</dd>` : ''}
                ${m.tip ? `<dt>팁</dt><dd class="bt-accent-text">${escapeHtml(m.tip)}</dd>` : ''}
            </dl>
        </article>`;
    }).join('');
    const sortedIssues = arr(r.issues).filter(x => !isStockNote(x.category, x.problem)).sort((a, b) => (SEV_ORDER[a.severity] ?? 3) - (SEV_ORDER[b.severity] ?? 3));
    const issues = sortedIssues.map((it, i) => `
        <article class="bt-issue bt-sev-line-${SEV_ORDER[it.severity] !== undefined ? it.severity : 'low'}">
            <div class="bt-issue-head">${sevTag(it.severity)}<span class="bt-issue-cat">${escapeHtml(it.category || '')}</span>${it.where ? `<span class="bt-tag bt-tag-ghost">${escapeHtml(it.where)}</span>` : ''}${Object.keys(MODEL_FAMILIES).filter(k => arr(it.models).some(m => String(m).toLowerCase().includes(k))).map(k => `<span class="bt-tag bt-tag-ghost">${MODEL_FAMILIES[k].label}</span>`).join('')}${funBadge(it.fun_impact, it.fun_note)}${contBadge(it.continuity)}</div>
            <div class="bt-prose">${prose(it.problem)}</div>
            ${it.evidence ? `<blockquote class="bt-quote">${escapeHtml(it.evidence)}</blockquote>` : ''}
            ${it.fix ? `<dl class="bt-dl"><dt>수정</dt><dd class="bt-accent-text">${escapeHtml(it.fix)}</dd></dl>` : ''}
            ${it.paste ? `<div class="bt-paste-wrap"><pre class="bt-paste">${escapeHtml(it.paste)}</pre><span class="bt-paste-actions">${copyBtn('bt-doccopy', i)}${applyBtn('bt-docapply', i)}</span></div>` : ''}
        </article>`).join('');
    const rewrites = arr(r.rewrite_examples).map(x => `
        <article class="bt-rewrite">
            <div class="bt-rw bt-rw-before"><span>Before</span><p>${escapeHtml(x.before)}</p></div>
            <div class="bt-rw bt-rw-after"><span>After</span><p>${escapeHtml(x.after)}</p></div>
            ${x.why ? `<div class="bt-prose bt-muted">${prose(x.why)}</div>` : ''}
        </article>`).join('');
    const dFun = r.fun === undefined || r.fun === null || r.fun === '' ? null : Math.max(0, Math.min(100, Number(r.fun) || 0));
    el.innerHTML = `
        <section class="bt-card bt-hero">
            ${ringHtml(overall)}${dFun === null ? '' : ringHtml(dFun, 'md')}
            <div class="bt-hero-meta">
                <span class="bt-eyebrow">AI 진단</span>
                <h3>${entry.rev >= 2 ? '모델별 적합도 평균' : `롤플 적합도${dFun === null ? '' : ' · 재미'}`}</h3>
                <div class="bt-hero-sub"><span>${escapeHtml(whenText(entry.time))}</span></div>
            </div>
        </section>
        ${entry.rev >= 2 ? '' : `<p class="bt-note">${ico('clock-rotate-left')} 예전 “AI 심층 진단” 결과예요. 모순, 재미, 로어북은 이제 전체 검사에서 봐요.</p>`}
        ${r.summary ? `<section class="bt-card bt-summary">${ico('quote-left')}<div class="bt-prose">${prose(r.summary)}</div></section>` : ''}
        <section class="bt-card">${cardHead('Model fit', '모델별 적합도')}<div class="bt-stack">${models}</div></section>
        ${issues ? `<section class="bt-card">${cardHead('Issues', '고칠 점')}<div class="bt-stack">${issues}</div></section>` : ''}
        ${rewrites ? `<section class="bt-card">${cardHead('Rewrite', '이렇게 바꿔 보세요', '금지문이나 모호한 문장을 긍정문·구체적인 문장으로 고친 예시예요.')}<div class="bt-stack">${rewrites}</div></section>` : ''}`;
    el.querySelectorAll('.bt-doccopy').forEach(btn => btn.addEventListener('click', () => copyText(sortedIssues[Number(btn.dataset.idx)]?.paste || '')));
    el.querySelectorAll('.bt-docapply').forEach(btn => btn.addEventListener('click', () => {
        const it = sortedIssues[Number(btn.dataset.idx)];
        if (it) openApplyDialog({ field: it.where, text: it.paste || '', reason: it.problem || '' });
    }));
}

function renderDoctorChat(entry) {
    const el = $id('doc_chat');
    if (!el) return;
    if (!entry?.result) { el.innerHTML = ''; return; }
    const r = entry.result;
    const st = entry.stats || {};
    const overall = Math.max(0, Math.min(100, Number(r.overall) || 0));
    const sorted = arr(r.patterns).filter(x => !isStockNote(x.name)).sort((a, b) => (SEV_ORDER[a.severity] ?? 3) - (SEV_ORDER[b.severity] ?? 3));
    const patterns = sorted.map((pt, i) => `
        <article class="bt-issue bt-sev-line-${SEV_ORDER[pt.severity] !== undefined ? pt.severity : 'low'}">
            <div class="bt-issue-head">${sevTag(pt.severity)}<span class="bt-issue-cat">${escapeHtml(pt.name || '')}</span>${pt.fix_where ? `<span class="bt-tag bt-tag-ghost">${escapeHtml(APPLY_FIELDS[normalizeField(pt.fix_where)].label)}</span>` : ''}</div>
            ${arr(pt.evidence).map(q => `<blockquote class="bt-quote">${escapeHtml(q)}</blockquote>`).join('')}
            <dl class="bt-dl">
                ${pt.cause ? `<dt>원인</dt><dd>${escapeHtml(pt.cause)}</dd>` : ''}
                ${pt.fix ? `<dt>수정</dt><dd class="bt-accent-text">${escapeHtml(pt.fix)}</dd>` : ''}
            </dl>
            ${pt.paste ? `<div class="bt-paste-wrap"><pre class="bt-paste">${escapeHtml(pt.paste)}</pre><span class="bt-paste-actions">${copyBtn('bt-chatcopy', i)}</span></div>` : ''}
        </article>`).join('');
    const statItems = [
        ['봇 답장', `${st.count ?? '-'}개`], ['평균 길이', `${(st.avg ?? 0).toLocaleString()}자`],
        ['질문으로 끝남', `${st.endsQuestionPct ?? 0}%`], ['반복 표현', `${arr(st.repeatedPhrases).length}개`],
    ].map(([k, v]) => `<div class="bt-stat"><span>${k}</span><b>${v}</b></div>`).join('');
    const reps = [...arr(st.repeatedOpeners).map(([o, n]) => `"${o}…" 로 시작 ×${n}`), ...arr(st.repeatedPhrases).map(([g, n]) => `"${g}" ×${n}`)];
    const cFun = r.fun === undefined || r.fun === null || r.fun === '' ? null : Math.max(0, Math.min(100, Number(r.fun) || 0));
    el.innerHTML = `
        <section class="bt-card bt-hero">
            ${ringHtml(overall)}${cFun === null ? '' : ringHtml(cFun, 'md')}
            <div class="bt-hero-meta">
                <span class="bt-eyebrow">롤플 점검</span>
                <h3>롤플 품질${cFun === null ? '' : ' · 재미'}</h3>
                <div class="bt-hero-sub"><span>${escapeHtml(whenText(entry.time))}</span></div>
            </div>
        </section>
        <section class="bt-card">
            ${cardHead('Stats', '자동 통계')}
            <div class="bt-stats">${statItems}</div>
            ${reps.length ? `<h4 class="bt-subhead">여러 번 반복된 표현</h4>${chips(reps, 'bt-chips-sm')}` : ''}
            ${arr(st.cliches).length ? `<h4 class="bt-subhead">AI가 자주 쓰는 상투 표현</h4>${chips(st.cliches.map(([g, n]) => `${g} · 답장 ${n}개`), 'bt-chips-sm')}<p class="bt-note">점수에는 안 들어가요. 한두 번은 괜찮고, 여러 답장에서 같은 표현이 나오면 기계가 쓴 글처럼 읽혀요.</p>` : ''}
        </section>
        ${r.summary ? `<section class="bt-card bt-summary">${ico('quote-left')}<div class="bt-prose">${prose(r.summary)}</div></section>` : ''}
        ${patterns || entry.already ? `<section class="bt-card">${cardHead('Weak points', '롤플에서 아쉬운 점', entry.already ? `이 채팅 평가에서 이미 나온 ${Number(entry.already)}가지는 다시 적지 않게 했어요. 결과 탭에서 볼 수 있어요.` : '')}${patterns ? '' : '<p class="bt-note">그 밖에 새로 찾은 것은 없어요.</p></section>'}` : ''}
        ${patterns ? `<div class="bt-stack">${patterns}</div>
          <div class="bt-actions"><button type="button" id="bt_chat_fix" class="bt-btn bt-btn-primary bt-btn-wide">${ico('file-import')}<span>고칠 문장 만들어서 카드에 넣기</span></button></div>
          <p class="bt-note">AI가 카드 전체와 로어북에서 원인이 되는 문장을 찾아 바꿀 문장을 만들어요(AI 1번). 넣기 전에 전부 보여 주고, 뺄 것은 뺄 수 있어요.</p></section>` : ''}
        ${arr(r.strengths).length ? `<section class="bt-card">${cardHead('', '잘 된 점')}${renderList(arr(r.strengths), 'bt-list-check')}</section>` : ''}`;
    el.querySelectorAll('.bt-chatcopy').forEach(btn => btn.addEventListener('click', () => copyText(sorted[Number(btn.dataset.idx)]?.paste || '')));
    // v4.31.0: the same way in as the grading result; it used to put every text into Description, whatever the cause was
    $id('chat_fix')?.addEventListener('click', () => openFixPlan(sorted.map((pt, i) => ({ id: `p${i + 1}`, text: String(pt.name || ''), evidence: arr(pt.evidence).join(' / '), cause: [pt.cause, pt.fix_before ? `"${pt.fix_before}"` : '', pt.fix].filter(Boolean).join(' — '), fix_where: pt.fix_where || '', fix_paste: String(pt.paste || '') }))));
}

async function runDoctorLocal(silent = false) {
    const char = getCurrentCharacter();
    if (!char) { if (!silent) btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    try {
        const stats = await analyzeTokens(char);
        if (!isOpenChar(char)) return; // another character was opened meanwhile
        renderDoctorLocal(stats, lintCard(stats, ctx().name1));
        if (!silent) setStatus(`✅ 토큰·구조 검사 완료 — 항상 들어가는 토큰 ${stats.permanent.toLocaleString()}개`);
    } catch (e) {
        console.error(LOG, e);
        if (!silent) setStatus(`❌ 토큰 검사 실패: ${e.message}`);
    }
}

function renderDoctorForChar(data) {
    if ($id('doc_local_view')) $id('doc_local_view').innerHTML = '';
    if (loreCheckCache && loreCheckCache.char !== getCurrentCharacter()?.avatar) loreCheckCache = null;
    renderLoreCheck();
    renderKindResults();
    renderDedup();
    renderRescue();
    renderFunAnalysis(data);
    renderWholeForChar(data);
    renderCompareForChar(data);
    renderDoctorCard(data?.doctor?.card);
    renderDoctorChat(data?.doctor?.chat);
    renderGreetDoctor(data?.doctor?.greet);
    renderMemResult(data?.doctor?.memory?.chatId === (ctx().getCurrentChatId?.() ?? '') ? data.doctor.memory : null);
    renderSwipeResult(data?.doctor?.swipe?.chatId === (ctx().getCurrentChatId?.() ?? '') ? data.doctor.swipe : null);
    const page = document.querySelector('#bt_panel .bt-page[data-page="doctor"]');
    if (page && page.style.display !== 'none') runDoctorLocal(true);
}

function bindDoctorPage() {
    $id('docbtn_local').addEventListener('click', () => { if (!running) runDoctorLocal(false); });
    $id('docbtn_card').addEventListener('click', runCardDoctor);
    $id('docbtn_chat').addEventListener('click', runChatDoctor);
    $id('docbtn_fun').addEventListener('click', runFunAnalysis);
    $id('docbtn_greet').addEventListener('click', runGreetDoctor);
    $id('docbtn_lore').addEventListener('click', runLoreCheck);
    $id('memrun').addEventListener('click', runMemoryCheck);
    $id('swiperun').addEventListener('click', runSwipeCheck);
    bindDedup();
    bindWholeCard();
    bindCompare();
}

