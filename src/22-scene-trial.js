// ---------------------------------------------------------------------------
// 장면 시험 (v4.18.0): plays a written Description in three ordinary scenes, reads the real replies, finds why they
// came out flat, and fixes the Description. A card can look good on paper and still play dull; only replies show it.
// Causes follow studies of why models fail to show a character's other side (see README).
// ---------------------------------------------------------------------------

const TRIAL_LINES = [
    '(옆에 털썩 앉으며) 배고프다. 너 먹던 거 한 입만 줘.',
    '늦어서 미안. 설마 계속 기다린 거야?',
    '어제는 고마웠어. 너 생각보다 다정하더라.',
];
// v4.23.0: one conversation with a {{user}} who gives little back; a bot that cannot move a scene goes stale here
const TALK_LINES = [
    '(옆에 앉으며) 뭐 하고 있었어?',
    '아 그래? 난 그냥 심심해서 왔어.',
    '응.',
    '(피식 웃는다) 너 원래 그래?',
    '그래서, 이제 뭐 할까?',
    '음… 난 아무거나 좋아.',
    '(잠깐 말없이 있다가) 오늘 좀 피곤하다.',
    '슬슬 가 봐야 하나.',
];
const TALK_KINDS = ['제자리걸음', '뒤로 갈수록 밋밋', '앞말 잊음'];
const TRIAL_KINDS = ['누구나 할 말', '반전 안 나옴', '약하게 나옴', '먼저 안 움직임', '너무 빨리 풀림', '설정 읊기', '겉으로만 사나움', '물러섬', '말투 어긋남'];
const TRIAL_MODES = { short: '짧은 장면', long: '긴 대화', canon: '원작 대사' };
const trialMode = () => (TRIAL_MODES[getSettings().trialMode] ? getSettings().trialMode : 'short');

function trialLines(long = false) {
    const own = String(getSettings().trialLines || '').split('\n').map(x => x.trim()).filter(Boolean).slice(0, long ? TALK_LINES.length : 3);
    if (long) return [...own, ...TALK_LINES.slice(own.length)];
    return own.length ? own : TRIAL_LINES;
}

/** Fills the macros the way a chat would; the persona is only ever called 유저 here. */
function trialSystem(text, name) {
    const fill = (t) => String(t).replace(/\{\{char\}\}/gi, name).replace(/\{\{user\}\}/gi, '유저');
    return `This is a roleplay chat. You play ${name}. Write ${name}'s next reply only: actions and spoken lines, one or two short paragraphs, in the language of 유저's message. Never write 유저's words, actions or feelings.\n\n[${name}]\n${fill(text)}`;
}

/** One reply per line, with the connection the tests use. Nothing is written to the chat. */
async function playScenes(text, name, lines, onStep, long = false) {
    const out = [];
    for (const [i, line] of lines.entries()) {
        if (stopRequested) throw new Error('중단됨');
        onStep?.(i);
        const raw = await callLLM({ system: trialSystem(text, name), prompt: long ? `${lines.slice(0, i).map((l, j) => `유저: ${l}\n\n${name}: ${out[j]}`).concat(`유저: ${line}`).join('\n\n')}\n\n[Write only ${name}'s next reply.]` : `유저: ${line}`, profileId: getSettings().testProfile || '', maxTokens: 1500 });
        out.push(truncate(stripReasoning(raw), 1500));
    }
    return out;
}

function trialJudgeSystem(cd, long = false, canon = false) {
    return withCustom([
        'You read real replies that a roleplay bot gave when played with the Description below, find why they are flat or off, and fix the DESCRIPTION so the next replies are more alive. You do not rewrite the replies.',
        `Name problems with these Korean labels: ${[...TRIAL_KINDS, ...(long ? TALK_KINDS : [])].map(x => `[${x}]`).join(' ')}.`,
        long ? 'This was ONE conversation of several turns, and {{user}} gave little back on purpose. Read it as a whole, compare the last replies with the first ones, and look first for what wears out: [제자리걸음] turns pass and nothing in the scene changes. [뒤로 갈수록 밋밋] the character fades into a polite stock voice or keeps one trick. [앞말 잊음] contradicts or forgets what was said or done earlier. In the quotes name the turn (#N).' : '',
        '[누구나 할 말] swap the name and the reply still works for ten other characters. [반전 안 나옴] the moment called for the character\'s other side and it did not show. [약하게 나옴] it showed, but far milder than the facts say. [먼저 안 움직임] only answers; starts nothing. [너무 빨리 풀림] warm, honest or settled within one reply although the facts say otherwise. [설정 읊기] recites profile facts nobody asked about. [겉으로만 사나움] shouting or insults where this character would dodge, needle or scheme. [물러섬] the character would press, refuse, take or cross a line here, and the reply turned careful, polite or asked permission instead. [말투 어긋남] register, address or endings differ from the facts.',
        canon ? CANON_JUDGE_RULES : '',
        'Judge against the facts and the creator\'s direction, not your own taste. A quiet, curt or cold reply can be exactly right. If a reply is good, leave what caused it alone. Do not invent problems: no real problem means empty <issues> and <fixed>.',
        'FIX: for each problem find the line of the Description that caused it (vague, missing, buried, too mild) and change or add only that: write what brings the reaction out, how strong it is, what it looks or sounds like, and when it does not show. Do not write rules for these three scenes only; the fix must help in other scenes too. Do not add events, relationships or habits without grounds. Directives say what to do; "Never…" only for a real character break, with what to do instead. Length may grow by at most 20%. Keep the format, the language and everything that already works.',
        STOCK_RULE,
        REVIEW_BASIS_RULE,
        BUILD_DEPTH_RULE, funStyleBlock(), caehGuide(cd), chosenDirectionBlock(cd), pickedRepliesBlock(cd), botTypeGuide(cd), NO_SHIP_RULE, macroNameRule(),
        'Output format (no markdown fences, Korean in the notes):',
        ...(canon ? ['<verdicts>', '#1 [verdict] "the sentence that decided it" → why, one short sentence', '</verdicts>'] : []),
        '<issues>', '- [label] "short quote from the reply" → what you changed in the Description', '</issues>',
        '<fixed>', 'the full corrected Description, or empty', '</fixed>',
    ].filter(Boolean).join('\n'), 'diet');
}

/** v4.22.0: says what a trial is before it runs, with the lines the bot will be told. where: 'build' | 'restyle'. */
function trialIntroHtml(where, again = false) {
    const mode = trialMode();
    const long = mode === 'long';
    const canon = mode === 'canon';
    const lines = trialLines(long);
    const modeBtn = (k, label) => `<button type="button" class="bt-btn bt-btn-sm ${mode === k ? 'bt-btn-primary' : ''}" data-mode="${k}" aria-pressed="${mode === k}"><span>${label}</span></button>`;
    return `<div class="bt-trial-intro">
        <h5>${ico('masks-theater')} 장면 시험 <small>선택 · 안 해도 돼요</small></h5>
        <p>카드에 넣기 전에, 이 글로 봇이 <b>실제로 어떻게 대답하는지</b> 미리 보는 기능이에요. 글은 좋아 보여도 막상 대화하면 밋밋할 수 있어서 해 보는 거예요.</p>
        <div class="bt-trial-mode" role="group" aria-label="시험 방법">
            ${modeBtn('short', '짧은 장면 (AI 최대 4번)')}${modeBtn('long', `긴 대화 (AI ${TALK_LINES.length + 1}번)`)}${modeBtn('canon', `원작 대사 (AI 최대 ${CANON_MAX + 2}번)`)}
        </div>
        ${canon ? `<ol><li>준비 탭의 <b>원작 자료</b>에서 이 캐릭터의 실제 대사를 최대 ${CANON_MAX}개 찾아요.</li><li>그 대사를 <b>가린 채</b> 같은 장면을 봇에게 연기시켜요.</li><li>진짜 대사와 나란히 놓고 <b>말투</b>가 다른지, <b>내용</b>이 다른지, 틀린 게 아니라 <b>해석 차이</b>인지 나눠 보고, 어긋난 곳의 원인을 고친 글을 만들어요.</li></ol>
        <p class="bt-note">원작 자료에 대사가 있어야 해요. 위키 설명만 있으면 대사 몇 줄을 앞뒤 상황과 같이 붙여 넣어 주세요. 유명한 작품은 AI가 대사를 외우고 있어서 실제보다 잘 나올 수 있어요.</p>` : `<ol><li>${long ? `한 대화로 ${lines.length}번 주고받아요. 유저가 짧고 시큰둥하게 말해도 봇이 장면을 끌고 가는지 봐요.` : `아래 말 ${lines.length}개를 봇에게 하나씩 걸어서 답장을 받아요.`}</li><li>AI가 그 답장을 읽고 ${long ? '뒤로 갈수록 지루해지는 곳과 되풀이를' : '밋밋하거나 캐릭터답지 않은 곳을'} 찾아요.</li><li>원인이 된 Description 문장을 고친 <b>고친 글</b>을 만들어요.</li></ol>
        <details class="bt-disclosure bt-disclosure-sm"><summary><span>봇에게 걸 말 ${lines.length}개 보기 · 바꾸기</span>${ico('chevron-down')}</summary>
          <div class="bt-stack"><textarea class="bt-input bt-trial-lines" rows="5" aria-label="장면 시험에서 봇에게 걸 말" placeholder="${escapeHtml((long ? TALK_LINES : TRIAL_LINES).join('\n'))}">${escapeHtml(getSettings().trialLines || '')}</textarea>
          <p class="bt-note">한 줄에 하나씩, ${long ? `${TALK_LINES.length}개까지 적어요. 모자란 만큼은` : '3개까지 적어요. 비워 두면'} 흐리게 보이는 말을 써요. 실제로 밋밋했던 장면에서 내가 한 말을 넣으면 가장 정확해요.</p></div>
        </details>`}
        <div class="bt-actions"><button type="button" class="bt-btn" id="bt_${where}_trial">${ico('play')}<span>${again ? '장면 시험 다시 하기' : '장면 시험 하기'}</span></button></div>
        <p class="bt-note">AI를 ${canon ? `최대 ${CANON_MAX + 2}` : lines.length + 1}번 써요. 지금 카드와 채팅은 바뀌지 않아요.</p>
    </div>`;
}

function bindTrialIntro(root, where) {
    root.querySelectorAll('.bt-trial-mode [data-mode]').forEach(b => b.addEventListener('click', () => {
        const s = getSettings();
        const own = root.querySelector('.bt-trial-lines');
        if (own) s.trialLines = own.value.trim();
        s.trialMode = b.dataset.mode;
        saveSettings();
        const box = root.querySelector('.bt-trial-intro');
        const open = !!box.querySelector('details')?.open;
        box.outerHTML = trialIntroHtml(where, !!(where === 'build' ? buildResult : restyleResults.description)?.trial);
        const list = root.querySelector('.bt-trial-intro details');
        if (list) list.open = open;
        bindTrialIntro(root, where);
        renderBuildProgress(); // keeps the button locked while something runs
    }));
    root.querySelector('.bt-trial-lines')?.addEventListener('change', (e) => { getSettings().trialLines = e.target.value.trim(); saveSettings(); });
    root.querySelector(`#bt_${where}_trial`)?.addEventListener('click', () => {
        const own = root.querySelector('.bt-trial-lines');
        if (own) { getSettings().trialLines = own.value.trim(); saveSettings(); }
        runTrial(where);
    });
}

/** The scenes and replies, before and after the fix. '' when no trial was made. */
function trialHtml(t) {
    if (!t) return '';
    const said = (l) => `<div class="bt-trial-reply bt-trial-me"><small>내가 건 말</small><p>${escapeHtml(l)}</p></div>`;
    const state = !t.fixed ? '' : t.where === 'restyle'
        ? (t.useFixed ? '아래에 보이는 글은 <b>고친 글</b>이에요. 읽어 보고 <b>적용</b>을 누르면 카드에 들어가요.' : '아래에 보이는 글은 <b>시험 전 글</b>이에요.')
        : '아래에서 <b>처음 판</b>과 <b>고친 판</b>을 바꿔 보며 고를 수 있어요.';
    const canon = (i) => {
        const s = t.scenes?.[i];
        if (!s) return said(t.lines[i]);
        const v = t.verdicts?.[i];
        return `${v ? `<p class="bt-canon-verdict"><span class="bt-tag ${v.kind === '맞음' ? 'bt-canon-ok' : v.kind === '해석 차이' ? '' : 'bt-sev-high'}">${escapeHtml(v.kind)}</span> ${escapeHtml(v.why)}</p>` : ''}
            <div class="bt-trial-reply bt-trial-me"><small>장면${s.when ? ` · ${escapeHtml(s.when)}` : ''}</small><p>${escapeHtml(s.scene)}${s.cue ? `\n${escapeHtml(s.who || '상대')}: ${escapeHtml(s.cue)}` : ''}</p></div>
            <div class="bt-trial-reply bt-canon-line"><small>원작의 실제 대사</small><p>${escapeHtml(s.line)}</p></div>`;
    };
    const reply = (label, text) => (text ? `<div class="bt-trial-reply"><small>${label}</small><p>${escapeHtml(text)}</p></div>` : '');
    return `<div class="bt-build-flag bt-trial"><b>${ico('masks-theater')} ${t.scenes ? '원작 대사' : t.long ? '긴 대화' : '장면'} 시험 결과 ${t.issues.length ? `· 아쉬운 곳 ${t.issues.length}개` : '· 고칠 곳을 못 찾았어요'}</b>
        ${state ? `<p>${state}</p>` : ''}
        ${t.leaked ? '<p>⚠ 고친 글에 시험에 나온 원작 대사가 그대로 들어갔어요. 다시 연기시키면 답을 보고 하는 셈이라 실제보다 잘 나와요.</p>' : ''}
        ${t.issues.length ? renderList(t.issues) : t.scenes ? '<p>어긋난 대답이 없었어요. 원작과 다른 말을 해도 이 캐릭터가 할 법하면 틀린 게 아니에요.</p>' : '<p>그래도 재미없게 느껴지면 직접 읽어 보고 <b>추가 요청</b>에 어디가 아쉬운지 적어 다시 써 주세요.</p>'}
        ${t.lines.map((l, i) => `<details class="bt-disclosure bt-disclosure-sm"${i ? '' : ' open'}><summary><span>${t.long ? `${i + 1}. ` : ''}${escapeHtml(truncate(l, 60))}</span>${ico('chevron-down')}</summary>${canon(i)}${reply(t.after ? '고치기 전 봇 답장' : '봇 답장', t.before[i])}${t.after ? reply('고친 뒤 봇 답장', t.after[i]) : ''}</details>`).join('')}
        <div class="bt-actions bt-actions-end">
            ${t.where === 'restyle' && t.other ? `<button type="button" class="bt-btn bt-btn-sm" data-act="trialback">${ico('rotate-left')}<span>${t.useFixed ? '시험 전 글로' : '고친 글로'}</span></button>` : ''}
            ${t.fixed && !t.after ? `<button type="button" class="bt-btn bt-btn-sm" data-act="replay">${ico('rotate-right')}<span>고친 글로 ${t.scenes ? '같은 장면 다시 연기시켜 보기' : '같은 말 다시 걸어 보기'} (AI ${t.lines.length}번)</span></button>` : ''}
        </div>
    </div>`;
}

/**
 * where: 'build' (봇 만들기 result) or 'restyle' (rewritten Description).
 * replay: only play the fixed version in the same scenes, to compare.
 */
async function runTrial(where, { replay = false } = {}) {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    const build = where === 'build';
    const r = build ? buildResult : restyleResults.description;
    if (!char || !r || (build ? r.avatar : restyleAvatar) !== char.avatar) return;
    const same = () => getCurrentCharacter()?.avatar === char.avatar && (build ? buildResult : restyleResults.description) === r;
    const draw = build ? renderBuildResult : renderRestyleResults;
    const box = build ? 'build_result' : 'restyle_results';
    const canon = replay ? !!r.trial.scenes : trialMode() === 'canon';
    const long = replay ? !!r.trial.long : trialMode() === 'long';
    let lines = replay ? r.trial.lines : canon ? [] : trialLines(long);
    let scenes = replay ? r.trial.scenes : null;
    const text = replay ? r.trial.fixed : !build ? r.rewritten : r.view === 'fixed' && r.review?.fixed ? r.review.fixed : r.text;
    running = true;
    stopRequested = false;
    updateRunState();
    startBuildProgress('장면 시험하는 중', replay ? ['고친 글로 답장 받기'] : canon ? ['원작 자료에서 실제 대사 찾기', '대사를 가리고 연기시키기', '진짜 대사와 비교하고 고치기'] : ['봇에게 말을 걸고 답장 받기', '답장을 읽고 Description 고치기'], build ? 'build_trial' : 'restyle_trial', box);
    try {
        const cd = await loadCharData(char);
        await englishDirection(char, cd);
        if (canon && !replay) {
            if (!String(cd.refText || '').trim()) throw new Error('원작 자료가 비어 있어요. 준비 탭의 원작 자료에 대사가 있는 글을 넣어 주세요');
            scenes = await findCanonScenes(char, cd, text);
            if (stopRequested) throw new Error('중단됨');
            if (!scenes.length) throw new Error('원작 자료에서 시험에 쓸 실제 대사를 못 찾았어요. 대사 몇 줄을 앞뒤 상황과 같이 원작 자료에 넣어 주세요');
            lines = scenes.map(s => s.cue || s.scene);
        }
        const at = canon && !replay ? 1 : 0;
        const onStep = (i) => setBuildStep(at, `${i + 1}/${lines.length}`);
        const played = canon ? await playCanon(text, char.name, scenes, onStep) : await playScenes(text, char.name, lines, onStep, long);
        if (!same()) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
        if (replay) r.trial.after = played;
        else {
            setBuildStep(at + 1);
            const raw = await requestTagged({
                system: trialJudgeSystem(cd, long, canon),
                prompt: [
                    `[Character: ${char.name}]`, timePointBlock(cd), characterMaterial(cd),
                    build && r.grounds ? `[What else it was written from — valid grounds]\n${r.grounds}` : '',
                    `[Description that was played]\n${text}`,
                    canon ? `[Scenes: the real line and what the bot said]\n${scenes.map((s, i) => `#${i + 1} ${[s.when, s.scene].filter(Boolean).join(' — ')}\n${s.cue ? `${s.who || 'other'}: ${s.cue}\n` : s.who ? `(to ${s.who})\n` : ''}REAL: ${s.line}\nBOT: ${played[i]}`).join('\n\n')}` : `[${long ? 'The conversation, in order' : 'Replies it gave — separate scenes'}]\n${lines.map((l, i) => `#${i + 1} {{user}}: ${l}\n{{char}}: ${played[i]}`).join('\n\n')}`,
                    'Now find the causes and fix the Description.',
                ].filter(Boolean).join('\n\n'),
                maxTokens: Math.max(6000, Math.round((await countTokens(text).catch(() => 1000)) * 3) + 2500), lastTag: 'fixed', label: '🎭 장면 시험 · 답장을 읽고 고치는 중…',
            });
            if (stopRequested) throw new Error('중단됨');
            if (!same()) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
            if (!/<issues>|<fixed>/i.test(raw)) throw new Error('장면 시험 결과를 읽지 못했어요');
            const got = pickTag(raw, 'fixed');
            const verdicts = canon ? parseCanonVerdicts(raw, scenes.length) : null;
            const fine = canon && canonAllFine(verdicts); // different is not wrong: leave a card alone that passed every scene
            const fixed = !fine && got && !/^(없음|none|empty)\.?$/i.test(got) && got.trim() !== text.trim() ? got : '';
            const issues = fine ? [] : tagLines(raw, 'issues');
            const leaked = canon && !!fixed && scenes.some(s => quoteKey(fixed).includes(quoteKey(s.line)));
            const trial = { leaked, where, long, lines, ...(canon ? { scenes, verdicts } : {}), before: played, after: null, issues, fixed };
            if (fixed && build) await takeFixed(r, { issues, fixed, from: 'trial' });
            else if (fixed) {
                Object.assign(trial, { other: r.rewritten, otherTok: r.after, useFixed: true });
                r.rewritten = fixed;
                r.after = await countTokens(fixed).catch(() => 0);
            }
            r.trial = trial;
        }
        if (build) await saveBuildDraft(r);
        endBuildProgress();
        draw();
        setStatus(replay ? '✅ 고친 글로 받은 답장이 나왔어요 — 전후를 비교해 보세요' : r.trial.fixed ? `✅ 장면 시험 끝 — ${r.trial.issues.length}곳을 찾아 고친 글을 만들었어요` : '✅ 장면 시험 끝 — 답장을 읽어 보세요');
        scrollPanelTo($id(box)?.querySelector('.bt-trial') || $id(box));
    } catch (e) {
        // the result itself is still good: show it again and say what failed
        console.error(LOG, e);
        endBuildProgress();
        draw();
        if (e.message === '중단됨') setStatus('⏹ 장면 시험을 중단했어요');
        else { setStatus(`❌ 장면 시험 실패: ${e.message}`); btError(`장면 시험 실패: ${e.message}`); }
    } finally {
        endBuildProgress();
        running = false;
        updateRunState();
        renderBuildProgress(); // unlock the buttons
    }
}
