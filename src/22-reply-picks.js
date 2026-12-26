// ---------------------------------------------------------------------------
// 어울리는 답장 고르기 (v4.24.0): before writing, the AI shows three different replies for the same moment and the creator
// picks the one that is this character. A pick says more about 캐해 than a description of it, and it outranks the AI's reading.
// In a small Japanese study, choosing among several replies showed a character's other side better than describing it (see README).
// ---------------------------------------------------------------------------

const PICK_OPTIONS = ['a', 'b', 'c'];
let pickEdit = ''; // "line-option" open for editing
let pickView = null; // { avatar, data: { list: [{ line, options, pick }], note, time } }

function parseReplyPicks(raw, lines) {
    const blocks = [...String(raw || '').matchAll(/<moment>([\s\S]*?)(?:<\/moment>|(?=<moment>)|$)/gi)].map(m => m[1]);
    return lines.map((line, i) => ({ line, pick: -1, options: PICK_OPTIONS.map(k => truncate(pickTag(blocks[i] || '', k), 900)).filter(Boolean) })).filter(x => x.options.length >= 2);
}

/** What the creator picked, as a prompt block ('' when nothing was picked or written). */
function pickedRepliesBlock(cd) {
    const d = cd?.buildPicks;
    const got = arr(d?.list).filter(x => String(x.options?.[x.pick] || '').trim());
    const note = String(d?.note || '').trim();
    if (!got.length && !note) return '';
    return [
        'REPLIES THE CREATOR PICKED as right for this character. This is the strongest guide to attitude, voice and how far the character goes, above your own reading and the chosen direction. Work out what the picked reply does that the others do not, and write THAT into the card so it also works in other moments. Do not write a rule for these moments only.',
        ...got.map(x => `{{user}}: ${x.line}\n  RIGHT: ${x.options[x.pick].replace(/\s*\n\s*/g, ' ')}${x.options.filter((o, i) => i !== x.pick && o).map(o => `\n  not chosen: ${o.replace(/\s*\n\s*/g, ' ')}`).join('')}`),
        note ? `The creator says what this character must be like: ${truncate(note, 800)}` : '',
    ].filter(Boolean).join('\n');
}

async function fillReplyPicks(char) {
    if (pickView?.avatar !== char?.avatar) {
        const cd = char ? await loadCharData(char) : null;
        if (getCurrentCharacter()?.avatar !== char?.avatar) return;
        pickView = arr(cd?.buildPicks?.list).length ? { avatar: char.avatar, data: cd.buildPicks } : null;
    }
    renderReplyPicks();
}

async function saveReplyPicks() {
    const v = pickView; // the one being saved, even if another character opens while this waits
    if (!v) return;
    const char = { avatar: v.avatar };
    const cd = await loadCharData(char);
    cd.buildPicks = v.data;
    await saveCharData(char, cd, { hand: ['buildPicks'] });
}

function renderReplyPicks() {
    const el = $id('build_picks');
    if (!el || buildProgress?.where === 'build_picks') return;
    const d = pickView?.avatar === getCurrentCharacter()?.avatar ? pickView?.data : null;
    if (!d) { el.innerHTML = ''; return; }
    const count = () => d.list.filter(x => x.pick >= 0).length;
    const option = (o, i, n, on) => {
        const edit = pickEdit === `${i}-${n}`;
        return `<div class="bt-reading bt-reply${on ? ' on' : ''}">
              <label class="bt-reading-head"><input type="radio" name="bt_pick_${i}" data-i="${i}" value="${n}"${on ? ' checked' : ''} aria-label="답장 ${n + 1}">${edit ? `<b>답장 ${n + 1}</b>` : `<span class="bt-reply-text">${speechHtml(o)}</span>`}</label>
              ${edit ? `<textarea class="bt-input bt-read bt-editing" rows="3" data-i="${i}" data-n="${n}" aria-label="답장 ${n + 1} 글">${escapeHtml(o)}</textarea>` : ''}
              <button type="button" class="bt-iconbtn bt-reply-edit" data-edit="${i}-${n}" aria-label="${edit ? '다 고쳤어요' : '이 답장 고치기'}" title="${edit ? '다 고쳤어요' : '이 답장 고치기'}">${ico(edit ? 'check' : 'pen')}</button></div>`;
    };
    el.innerHTML = `
      <section class="bt-card bt-picks">
        <div class="bt-out-head"><h4>어울리는 답장 고르기</h4><span class="bt-step-meta">고름 <b>${count()}</b> / ${d.list.length}</span></div>
        <p class="bt-lead">이 캐릭터라면 어떻게 답할까요? 고른 답장의 태도와 말투가 Description에 들어가요.</p>
        ${d.list.map((x, i) => `<div class="bt-pick" role="radiogroup" aria-label="${escapeHtml(x.line)}">
            <p class="bt-pick-line">${escapeHtml(x.line)}</p>
            <div class="bt-readings">${x.options.map((o, n) => option(o, i, n, x.pick === n)).join('')}</div>
            <label class="bt-dir-pick"><input type="radio" name="bt_pick_${i}" data-i="${i}" value="-1"${x.pick >= 0 ? '' : ' checked'}><span>셋 다 아니에요</span></label>
          </div>`).join('')}
        ${field('이 캐릭터라면 이래야 해요', `<textarea id="bt_pick_note" class="bt-input" rows="2" placeholder="예) 걱정해도 절대 티를 안 내고 딴소리를 해요">${escapeHtml(d.note || '')}</textarea>`, '선택')}
        <div class="bt-actions bt-actions-end"><button type="button" class="bt-btn bt-btn-sm" id="bt_pick_again">${ico('rotate-right')}<span>다른 답장 보기</span></button></div>
        <div class="bt-dock"><button type="button" class="bt-btn bt-btn-primary bt-btn-wide" id="bt_pick_write">${ico('pen-nib')}<span>고른 답장으로 Description 쓰기</span></button></div>
      </section>`;
    growText(el);
    el.querySelectorAll('input[type=radio]').forEach(r => r.addEventListener('change', () => {
        d.list[Number(r.dataset.i)].pick = Number(r.value);
        r.closest('.bt-pick').querySelectorAll('.bt-reading').forEach((c, n) => c.classList.toggle('on', n === Number(r.value)));
        el.querySelector('.bt-step-meta b').textContent = count();
        saveReplyPicks();
    }));
    el.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
        const k = b.dataset.edit;
        pickEdit = pickEdit === k ? '' : k;
        keepPlace(() => el.querySelector(`[data-edit="${k}"]`)?.closest('.bt-reading'), renderReplyPicks);
    }));
    el.querySelectorAll('textarea[data-n]').forEach(t => t.addEventListener('change', () => { d.list[Number(t.dataset.i)].options[Number(t.dataset.n)] = t.value.trim(); saveReplyPicks(); }));
    $id('pick_note').addEventListener('change', () => { d.note = $id('pick_note').value.trim(); saveReplyPicks(); });
    $id('pick_again').addEventListener('click', () => runReplyPicks());
    $id('pick_write').addEventListener('click', runWrite);
    renderBuildProgress(); // button locks and the step bar
}

async function runReplyPicks() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    const v = buildFactsView;
    if (!char || !v || v.avatar !== char.avatar) { toastr.warning('먼저 “Description 만들기 시작”을 눌러 주세요'); return; }
    if (factSaveTimer) await saveFactsNow();
    await saveDirection();
    const facts = factsForWriter(v.facts.rows);
    if (!facts.trim()) { toastr.warning('사실표에서 넣을 줄을 체크해 주세요'); return; }
    const old = pickView?.avatar === char.avatar ? pickView.data : null;
    if (running) return; // a second tap got here first while this one was preparing
    running = true;
    stopRequested = false;
    updateRunState();
    startBuildProgress('답장 후보 쓰는 중', ['같은 말에 다르게 답해 보기'], 'build_pickmake', 'build_picks');
    setBuildStep(0);
    try {
        const cd = await loadCharData(char);
        await englishDirection(char, cd);
        const lines = trialLines();
        const system = withCustom([
            `You play ${char.name} so that the creator of a roleplay bot can show you which version of ${char.name} is right.`,
            `For each {{user}} line write three replies. All three must be possible for this character by the fact sheet, and they must differ in what ${char.name} DOES with the moment: what is noticed, wanted, dodged, refused or taken, and how far it goes. Three wordings of one attitude is a failure. One of the three goes as far as this character really would, without softening.`,
            `Read the lines under "${SCENE_SEC}" first: they show real behavior and real speech. Match that voice (endings, address, rhythm) without repeating those lines.`,
            'Each reply: one short gesture or action and one or two spoken lines in "double quotes", no asterisks. No explained feelings, no profile facts recited, nothing decided for {{user}}. Write in the language of the {{user}} line.',
            chosenDirectionBlock(cd), caehGuide(cd), botTypeGuide(cd), NO_SHIP_RULE,
            'Output format (no markdown fences), one block per {{user}} line, in order:',
            '<moment>', '<a>first reply</a>', '<b>second reply</b>', '<c>third reply</c>', '</moment>',
        ].filter(Boolean).join('\n'), 'diet');
        const prompt = [`[Character: ${char.name}]`, timePointBlock(cd), `[Fact sheet — checked by the creator]\n${facts}`,
            old ? `[Replies shown before — write different ones]\n${old.list.flatMap(x => x.options).map(o => `- ${truncate(o.replace(/\s+/g, ' '), 160)}`).join('\n')}` : '',
            old?.note ? `[The creator says]\n${old.note}` : '',
            `[{{user}} lines]\n${lines.map((l, i) => `${i + 1}. ${l}`).join('\n')}`, 'Now write the replies.'].filter(Boolean).join('\n\n');
        const raw = await requestTagged({ system, prompt, maxTokens: 5000, isCut: (x) => parseReplyPicks(stripReasoning(String(x || '')), lines).length < lines.length, label: '💬 봇 만들기 · 답장 후보 쓰는 중…' });
        if (stopRequested) throw new Error('중단됨');
        const list = parseReplyPicks(raw, lines);
        if (!list.length) throw new Error('답장 후보가 비어 있어요');
        if (getCurrentCharacter()?.avatar !== char.avatar) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
        pickView = { avatar: char.avatar, data: { list, note: old?.note || '', time: Date.now() } };
        await saveReplyPicks();
        endBuildProgress();
        renderReplyPicks();
        setStatus('✅ 답장 후보를 썼어요 — 어울리는 것을 고르고 “고른 답장으로 Description 쓰기”를 눌러요');
        scrollPanelTo($id('build_picks'));
    } catch (e) {
        buildFail(e, '답장 후보 쓰기 실패', runReplyPicks, 'build_picks', renderReplyPicks);
    } finally {
        endBuildProgress();
        running = false;
        updateRunState();
    }
}
