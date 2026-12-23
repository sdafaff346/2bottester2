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
const TRIAL_KINDS = ['누구나 할 말', '반전 안 나옴', '약하게 나옴', '먼저 안 움직임', '너무 빨리 풀림', '설정 읊기', '같은 버릇 반복', '겉으로만 사나움', '말투 어긋남'];

function trialLines() {
    const own = String(getSettings().trialLines || '').split('\n').map(x => x.trim()).filter(Boolean).slice(0, 3);
    return own.length ? own : TRIAL_LINES;
}

/** Fills the macros the way a chat would; the persona is only ever called 유저 here. */
function trialSystem(text, name) {
    const fill = (t) => String(t).replace(/\{\{char\}\}/gi, name).replace(/\{\{user\}\}/gi, '유저');
    return `This is a roleplay chat. You play ${name}. Write ${name}'s next reply only: actions and spoken lines, one or two short paragraphs, in the language of 유저's message. Never write 유저's words, actions or feelings.\n\n[${name}]\n${fill(text)}`;
}

/** One reply per line, with the connection the tests use. Nothing is written to the chat. */
async function playScenes(text, name, lines, onStep) {
    const out = [];
    for (const [i, line] of lines.entries()) {
        if (stopRequested) throw new Error('중단됨');
        onStep?.(i);
        const raw = await callLLM({ system: trialSystem(text, name), prompt: `유저: ${line}`, profileId: getSettings().testProfile || '', maxTokens: 1500 });
        out.push(truncate(stripReasoning(raw), 1500));
    }
    return out;
}

function trialJudgeSystem(cd) {
    return withCustom([
        'You read real replies that a roleplay bot gave when played with the Description below, find why they are flat or off, and fix the DESCRIPTION so the next replies are more alive. You do not rewrite the replies.',
        `Name problems with these Korean labels: ${TRIAL_KINDS.map(x => `[${x}]`).join(' ')}.`,
        '[누구나 할 말] swap the name and the reply still works for ten other characters. [반전 안 나옴] the moment called for the character\'s other side and it did not show. [약하게 나옴] it showed, but far milder than the facts say. [먼저 안 움직임] only answers; starts nothing. [너무 빨리 풀림] warm, honest or settled within one reply although the facts say otherwise. [설정 읊기] recites profile facts nobody asked about. [같은 버릇 반복] the same gesture or phrase in more than one reply. [겉으로만 사나움] shouting or insults where this character would dodge, needle or scheme. [말투 어긋남] register, address or endings differ from the facts.',
        'Judge against the facts and the creator\'s direction, not your own taste. A quiet, curt or cold reply can be exactly right. If a reply is good, leave what caused it alone. Do not invent problems: no real problem means empty <issues> and <fixed>.',
        'FIX: for each problem find the line of the Description that caused it (vague, missing, buried, too mild) and change or add only that: write what brings the reaction out, how strong it is, what it looks or sounds like, and when it does not show. Do not write rules for these three scenes only; the fix must help in other scenes too. Do not add events, relationships or habits without grounds. Directives say what to do; "Never…" only for a real character break, with what to do instead. Length may grow by at most 20%. Keep the format, the language and everything that already works.',
        REVIEW_BASIS_RULE,
        BUILD_DEPTH_RULE, funStyleBlock(), caehGuide(cd), chosenDirectionBlock(cd), botTypeGuide(cd), NO_SHIP_RULE, macroNameRule(),
        'Output format (no markdown fences, Korean in the notes):',
        '<issues>', '- [label] "short quote from the reply" → what you changed in the Description', '</issues>',
        '<fixed>', 'the full corrected Description, or empty', '</fixed>',
    ].filter(Boolean).join('\n'), 'diet');
}

/** The scenes and replies, before and after the fix. '' when no trial was made. */
function trialHtml(t) {
    if (!t) return '';
    const reply = (label, text) => (text ? `<div class="bt-trial-reply"><small>${label}</small><p>${escapeHtml(text)}</p></div>` : '');
    return `<div class="bt-build-flag bt-trial"><b>${ico('masks-theater')} 장면 시험 ${t.issues.length ? `· 밋밋하거나 어긋난 곳 ${t.issues.length}개` : '· 고칠 곳을 못 찾았어요'}</b>
        ${t.issues.length ? renderList(t.issues) : '<p>그래도 재미없게 느껴지면 직접 읽어 보고 <b>추가 요청</b>에 어디가 아쉬운지 적어 다시 써 주세요.</p>'}
        ${t.lines.map((l, i) => `<details class="bt-disclosure bt-disclosure-sm"${i ? '' : ' open'}><summary><span>${escapeHtml(truncate(l, 60))}</span>${ico('chevron-down')}</summary>${reply(t.after ? '고치기 전' : '나온 답장', t.before[i])}${t.after ? reply('고친 뒤', t.after[i]) : ''}</details>`).join('')}
        <div class="bt-actions bt-actions-end">
            ${t.where === 'restyle' && t.other ? `<button type="button" class="bt-btn bt-btn-sm" data-act="trialback">${ico('rotate-left')}<span>${t.useFixed ? '시험 전 글로' : '고친 글로'}</span></button>` : ''}
            ${t.fixed && !t.after ? `<button type="button" class="bt-btn bt-btn-sm" data-act="replay">${ico('rotate-right')}<span>고친 판도 연기시켜 보기 (AI ${t.lines.length}번)</span></button>` : ''}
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
    const lines = replay ? r.trial.lines : trialLines();
    const text = replay ? r.trial.fixed : !build ? r.rewritten : r.view === 'fixed' && r.review?.fixed ? r.review.fixed : r.text;
    running = true;
    stopRequested = false;
    updateRunState();
    startBuildProgress('장면 시험하는 중', replay ? ['고친 판으로 연기하기'] : ['평범한 장면 연기하기', '답장을 읽고 고치기'], build ? 'build_trial' : 'restyle_trial', box);
    try {
        const played = await playScenes(text, char.name, lines, (i) => setBuildStep(0, `${i + 1}/${lines.length}`));
        if (!same()) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
        if (replay) r.trial.after = played;
        else {
            setBuildStep(1);
            const cd = await loadCharData(char);
            const raw = await requestTagged({
                system: trialJudgeSystem(cd),
                prompt: [
                    `[Character: ${char.name}]`, timePointBlock(cd), characterMaterial(cd),
                    build && r.grounds ? `[What else it was written from — valid grounds]\n${r.grounds}` : '',
                    `[Description that was played]\n${text}`,
                    `[Replies it gave]\n${lines.map((l, i) => `#${i + 1} {{user}}: ${l}\n{{char}}: ${played[i]}`).join('\n\n')}`,
                    'Now find the causes and fix the Description.',
                ].filter(Boolean).join('\n\n'),
                maxTokens: Math.max(6000, Math.round((await countTokens(text).catch(() => 1000)) * 3) + 2500), lastTag: 'fixed', label: '🎭 장면 시험 · 답장을 읽고 고치는 중…',
            });
            if (stopRequested) throw new Error('중단됨');
            if (!same()) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
            if (!/<issues>|<fixed>/i.test(raw)) throw new Error('장면 시험 결과를 읽지 못했어요');
            const got = pickTag(raw, 'fixed');
            const fixed = got && !/^(없음|none|empty)\.?$/i.test(got) && got.trim() !== text.trim() ? got : '';
            const issues = tagLines(raw, 'issues');
            const trial = { where, lines, before: played, after: null, issues, fixed };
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
        setStatus(replay ? '✅ 고친 판의 답장이 나왔어요 — 전후를 비교해 보세요' : r.trial.fixed ? `✅ 장면 시험 끝 — ${r.trial.issues.length}곳을 찾아 고친 판을 만들었어요` : '✅ 장면 시험 끝 — 답장을 읽어 보세요');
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
