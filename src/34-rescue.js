// ---------------------------------------------------------------------------
// 캐붕 응급처치 (rescue): see and undo everything Bot Tester changed for this character / chat
// ---------------------------------------------------------------------------

let rescueBase = '';

function rescueCardHtml() {
    return `
      <section class="bt-card bt-card-warn" id="bt_rescue_card">
        ${cardHead('Rescue', '캐붕 응급처치', '봇이 갑자기 이상해졌으면 여기부터 보세요. 봇 테스터가 이 채팅에 넣은 것과 카드에서 바꾼 것을 한눈에 보고, 빼거나 예전 카드로 되돌려요.')}
        <div id="bt_rescue_view"><p class="bt-note">캐릭터 채팅을 열면 보여요.</p></div>
      </section>`;
}

function hangulRatio(t) {
    const s = String(t || '');
    const letters = (s.match(/[A-Za-z가-힣ぁ-ゟ゠-ヿ一-鿿]/g) || []).length;
    return letters ? (s.match(/[가-힣]/g) || []).length / letters : 0;
}

function changeWord(sim) {
    if (sim >= 0.97) return ['거의 그대로', 'ok'];
    if (sim >= 0.8) return ['조금 바뀜', 'ok'];
    if (sim >= 0.5) return ['꽤 바뀜', 'warn'];
    return ['크게 바뀜', 'bad'];
}

async function renderRescue() {
    renderActiveStrip();
    const el = $id('rescue_view');
    if (!el) return;
    const char = getCurrentCharacter();
    if (!char) { el.innerHTML = '<p class="bt-note">캐릭터 채팅을 열면 보여요.</p>'; return; }
    const cd = await loadCharData(char);
    const meta = legacyMeta();
    const note = currentChatNote() || '';
    const hasNoteBlock = chatNoteBlockRe().test(note);
    const now = cardFieldsNow(char);

    // --- this chat ---
    const chatRows = [];
    if (meta?.on) {
        const tok = await countTokens(meta.text || '').catch(() => 0);
        chatRows.push(`<div class="bt-rescue-row bad">
            <div><b>${ico('clock-rotate-left')} 예전 캐해 (매 턴 들어감${tok ? ` · ${tok.toLocaleString()} 토큰` : ''})</b>
            <small>${escapeHtml(whenText(meta.versionTime || meta.at))} 버전 카드를 이 채팅에 붙잡아 두고 있어요${meta.auto ? ' · 자동으로 들어감' : ''}. 지금 카드와 섞여서 캐릭터가 흔들릴 수 있어요.</small></div>
            <button type="button" class="bt-btn bt-btn-sm" id="bt_rescue_legacy_off">${ico('xmark')}<span>빼기</span></button>
        </div>`);
    }
    if (hasNoteBlock) {
        chatRows.push(`<div class="bt-rescue-row warn">
            <div><b>${ico('note-sticky')} 작가 노트의 봇 테스터 블록</b>
            <small>“이 채팅에서는 이렇게 연기”라는 요약이 작가 노트에 들어 있어요. 카드보다 우선이라 지금 카드와 다르면 그쪽으로 끌려가요.</small></div>
            <button type="button" class="bt-btn bt-btn-sm" id="bt_rescue_note_off">${ico('xmark')}<span>빼기</span></button>
        </div>`);
    }
    const tr = getSettings().testRestore;
    if (tr && !running) {
        chatRows.push(`<div class="bt-rescue-row bad">
            <div><b>${ico('sliders')} 테스트 전용 프롬이 아직 켜져 있어요</b>
            <small>테스트가 중간에 끊겨서 원래 ${[tr.preset && `프리셋 “${escapeHtml(tr.preset)}”`, tr.profile && `연결 “${escapeHtml(tr.profile)}”`].filter(Boolean).join(', ')}(으)로 못 돌아갔어요. 평소 롤플도 테스트용 설정으로 돌아가는 중이에요.</small></div>
            <button type="button" class="bt-btn bt-btn-sm" id="bt_rescue_prompt_back">${ico('rotate-left')}<span>원래대로</span></button>
        </div>`);
    }
    const chatHtml = chatRows.length
        ? `${chatRows.join('')}<div class="bt-actions"><button type="button" class="bt-btn bt-btn-primary bt-btn-wide" id="bt_rescue_chat_all">${ico('broom')}<span>봇 테스터가 넣은 것 모두 빼기</span></button></div>`
        : `<p class="bt-rescue-clean">${ico('circle-check')} 이 채팅에는 봇 테스터가 넣은 게 없어요.</p>`;

    // --- card changes ---
    const versions = arr(cd.cardVersions).filter(v => versionSafeFor(v, char));
    const active = arr(cd.applyLog).filter(isApplied);
    let cardHtml = '';
    const lore = await loreStateOf(char);
    if (!now) {
        cardHtml = '<p class="bt-note">카드를 아직 불러오지 못했어요. 캐릭터 편집 화면을 한 번 열어 주세요.</p>';
    } else if (!versions.length) {
        cardHtml = '<p class="bt-note">비교할 예전 카드 버전이 없어요. 봇 테스터로 고친 적이 없거나, 버전을 저장하기 전에 고친 거예요.</p>';
    } else {
        const first = versions.find(v => v.label === '수정 전') || versions[0];
        if (!versions.some(v => v.id === rescueBase)) rescueBase = first.id;
        const base = versions.find(v => v.id === rescueBase);
        const rows = LEGACY_FIELDS.map(([k, label]) => {
            const a = base.fields?.[k] || ''; const b = now[k] || '';
            if (a.trim() === b.trim()) return '';
            const sim = textSimilarity(a, b);
            const [word, cls] = changeWord(sim);
            const langNote = hangulRatio(a) > 0.5 && hangulRatio(b) < 0.2 ? ' · 한국어 → 영어' : '';
            return `<div class="bt-rescue-field">
                <div class="bt-rescue-field-head"><b>${escapeHtml(label)}</b><span class="bt-tag bt-rescue-${cls}">${word}${langNote}</span><small>${a.length.toLocaleString()} → ${b.length.toLocaleString()}자</small>
                <button type="button" class="bt-btn bt-btn-sm bt-rescue-field-back" data-k="${k}">${ico('rotate-left')}<span>이 칸만 되돌리기</span></button></div>
                <details class="bt-disclosure bt-disclosure-sm"><summary><span>그때 내용 보기</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(a || '(비어 있음)')}</pre></details>
            </div>`;
        }).filter(Boolean);
        const back = loreRowsTo(cd, base, lore);
        if (back?.rows.length) rows.push(`<div class="bt-rescue-field">
                <div class="bt-rescue-field-head"><b>로어북</b><span class="bt-tag bt-rescue-warn">항목 ${back.rows.length}개 다름</span>
                <button type="button" class="bt-btn bt-btn-sm bt-rescue-field-back" data-k="lorebook">${ico('rotate-left')}<span>로어북만 되돌리기</span></button></div>
                <details class="bt-disclosure bt-disclosure-sm"><summary><span>다른 항목 보기</span>${ico('chevron-down')}</summary>${back.rows.map(r => `<p class="bt-rescue-lore"><b>${escapeHtml(r.name)}</b> <small>${loreRowWord(r)}</small></p>${r.after ? `<pre class="bt-paste">${escapeHtml(r.after.content || '(비어 있음)')}</pre>` : ''}`).join('')}</details>
            </div>`);
        const loreNote = !back ? '이 버전은 로어북을 기억하지 못했어요. v4.37.0 전에 저장했거나 로어북이 아주 크면 그래요.' : back.otherWorld ? `그때는 다른 로어북(${back.otherWorld})이 연결돼 있어서 로어북은 되돌리지 않아요.` : '';
        const opts = versions.slice().reverse().map(v => `<option value="${v.id}">${escapeHtml(whenText(v.time))}${v.label ? ` · ${escapeHtml(v.label)}` : ''}${versionNowText(v, fieldsHash(now), lore?.hash || '')}</option>`).join('');
        cardHtml = `
            ${field('비교할 예전 카드', `<select id="bt_rescue_base" class="bt-input">${opts}</select>`, '봇 테스터가 기억하는 버전')}
            ${rows.length ? `<div class="bt-stack bt-rescue-fields">${rows.join('')}</div>
            <div class="bt-actions"><button type="button" class="bt-btn bt-btn-primary bt-btn-wide" id="bt_rescue_card_back">${ico('clock-rotate-left')}<span>${back?.rows.length ? '카드와 로어북을' : '카드 전체를'} 이 버전으로 되돌리기</span></button></div>`
            : `<p class="bt-rescue-clean">${ico('circle-check')} 이 버전과 지금 카드가 같아요.</p>`}
            ${loreNote ? `<p class="bt-note">${escapeHtml(loreNote)}</p>` : ''}`;
    }
    const loreActive = active.filter(x => x.kind !== 'field');
    const undoAllHtml = active.length ? `
        <div class="bt-rescue-row">
            <div><b>${ico('list-check')} 봇 테스터로 적용한 수정 ${active.length}개</b><small>${loreActive.length ? `로어북 수정 ${loreActive.length}개 포함. ` : ''}최신 것부터 차례로 전부 되돌려요.</small></div>
            <button type="button" class="bt-btn bt-btn-sm" id="bt_rescue_undo_all">${ico('rotate-left')}<span>전부 되돌리기</span></button>
        </div>` : '';

    if (!isOpenChar(char)) return; // a slower drawing for the character that was open before
    el.innerHTML = `
        <h4 class="bt-subhead">이 채팅에 들어간 것</h4>
        ${chatHtml}
        <h4 class="bt-subhead">카드에서 바뀐 것</h4>
        ${cardHtml}
        ${undoAllHtml}
        <p class="bt-note bt-rescue-tip">되돌린 뒤에도 이상하면: ① <b>스와이프로 답장을 다시 받아</b> 보세요(이미 나온 이상한 답장을 봇이 따라 해요). ② Gemini Flash처럼 가벼운 모델은 카드가 영어로 바뀌면 한국어 말투를 잃기 쉬워요. 예시 대사·첫 메시지는 한국어로 두는 게 안전해요.</p>`;

    $id('rescue_prompt_back')?.addEventListener('click', async () => { await restoreInterruptedTestPrompt({ manual: true }); renderRescue(); });
    $id('rescue_base')?.addEventListener('change', (e) => { rescueBase = e.target.value; renderRescue(); });
    $id('rescue_legacy_off')?.addEventListener('click', async () => { await legacyUnlock(); renderRescue(); renderLegacyCard(); });
    $id('rescue_note_off')?.addEventListener('click', async () => { await unpinAnchorFromChatNote(); renderRescue(); });
    $id('rescue_chat_all')?.addEventListener('click', async () => {
        if (legacyMeta()?.on) await legacyUnlock({ silent: true });
        if (chatNoteBlockRe().test(currentChatNote() || '')) await unpinAnchorFromChatNote();
        if (getSettings().testRestore) await restoreInterruptedTestPrompt({ silent: true, manual: true });
        if (!getSettings().testRestore) toastr.success('이 채팅에서 봇 테스터가 넣은 걸 모두 뺐어요');
        renderRescue(); renderLegacyCard();
    });
    el.querySelectorAll('.bt-rescue-field-back').forEach(b => b.addEventListener('click', () => restoreCardToVersion(rescueBase, [b.dataset.k])));
    $id('rescue_card_back')?.addEventListener('click', () => restoreCardToVersion(rescueBase));
    $id('rescue_undo_all')?.addEventListener('click', undoAllApplies);
}

/** Writes an earlier version back into the card (all fields, or only `keys`). Each change is undoable. */
async function restoreCardToVersion(versionId, keys = null) {
    if (running) return;
    const char = getCurrentCharacter();
    if (!char) return;
    const cd = await loadCharData(char);
    const v = arr(cd.cardVersions).find(x => x.id === versionId);
    if (!versionSafeFor(v, char)) { btError('그 버전은 되돌릴 수 없어요'); return; }
    const now = cardFieldsNow(char);
    if (!now) { toastr.warning(editorProblem()); return; }
    const targets = LEGACY_FIELDS.filter(([k]) => (!keys || keys.includes(k)) && (v.fields[k] || '').trim() !== (now[k] || '').trim());
    if (targets.length && !editorBelongsTo(char)) { toastr.warning(editorProblem()); return; }
    const lore = !keys || keys.includes('lorebook') ? await loreStateOf(char) : null;
    const rows = loreRowsTo(cd, v, lore)?.rows || [];
    if (!targets.length && !rows.length) { toastr.info('이미 그 버전과 같아요'); return; }
    const c = ctx();
    if (c.callGenericPopup) {
        const r = await c.callGenericPopup(`${[targets.length && `${targets.map(([, l]) => l).join(', ')} 칸`, rows.length && `로어북 항목 ${rows.length}개`].filter(Boolean).join('과 ')}${rows.length ? '를' : '을'} ${whenText(v.time)} 버전으로 되돌릴까요? 지금 내용은 적용 기록에 백업돼서 다시 되돌릴 수 있어요.${rows.length ? ' 이 로어북을 다른 캐릭터도 쓰면 그 캐릭터에도 적용돼요.' : ''}`, c.POPUP_TYPE.CONFIRM);
        if (r !== c.POPUP_RESULT.AFFIRMATIVE && r !== true && r !== 1) return;
    }
    let done = 0;
    try {
        for (const [k, label] of targets) {
            const before = readField(k);
            if (before === null) throw new Error(editorProblem());
            await writeLogged(char, k, v.fields[k] || '', { label: `${label} (예전 버전으로)`, before, after: v.fields[k] || '', quietVersion: true });
            done++;
        }
        let left = [];
        if (rows.length) {
            left = await writeLoreRows(lore.world, rows, 'after');
            const put = rows.filter(r => !left.includes(r.name));
            if (put.length) await logApply(char, { kind: 'lore-back', world: lore.world, label: `로어북 항목 ${put.length}개 (예전 버전으로)`, rows: put, quietVersion: true });
        }
        if (!await flushCardSaves(char)) throw new Error('카드 저장이 확인되지 않았어요. 캐릭터 편집 화면을 확인해 주세요');
        await recordCardVersion(char, await loadCharData(char), { label: '되돌림' });
        if (legacyMeta()?.on) await legacyOnChatChanged();
        toastr.success(`${[targets.length && `${targets.length}개 칸`, rows.length - left.length && `로어북 항목 ${rows.length - left.length}개`].filter(Boolean).join(', ')}${rows.length - left.length ? '를' : '을'} 예전 버전으로 되돌렸어요${left.length ? `. 그사이 바뀐 항목 ${left.length}개는 그대로 뒀어요` : ''}`);
    } catch (e) {
        btError(`되돌리기 실패: ${e.message}${done && done < targets.length ? ` (${targets.length}개 칸 중 ${done}개만 되돌렸어요)` : ''}`);
    }
    runDoctorLocal(true);
    renderRescue();
}

async function undoAllApplies() {
    if (running || verifying) return;
    const char = getCurrentCharacter();
    if (!char) return;
    const c = ctx();
    let cd = await loadCharData(char);
    const active = arr(cd.applyLog).filter(isApplied);
    if (!active.length) return;
    if (active.some(x => x.kind === 'field') && !editorBelongsTo(char)) { toastr.warning(editorProblem()); return; }
    if (c.callGenericPopup) {
        const r = await c.callGenericPopup(`봇 테스터로 적용한 수정 ${active.length}개를 최신 것부터 전부 되돌릴까요?`, c.POPUP_TYPE.CONFIRM);
        if (r !== c.POPUP_RESULT.AFFIRMATIVE && r !== true && r !== 1) return;
    }
    const { done: ok, failed, error } = await undoMany(active); // applyLog is newest first
    cd = await loadCharData(char);
    await recordCardVersion(char, cd, { label: '되돌림' });
    toastr[failed ? 'warning' : 'success'](`${ok}개 되돌렸어요${failed ? `. “${failed.label || ''}”에서 멈췄어요: ${error}. 적용 기록에서 그 수정을 직접 되돌려 주세요` : ''}`);
    runDoctorLocal(true);
    renderRescue();
}


