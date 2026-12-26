// ---------------------------------------------------------------------------
// Custom prompt instructions (프롬프트 지시문 커스텀)
// The creator's own instructions are appended to the built-in system prompt of each feature.
// Built-in output formats (JSON shape) are never replaced.
// ---------------------------------------------------------------------------

const PROMPT_SLOTS = {
    global: { label: '모든 AI 요청', desc: '아래 기능 전부에 함께 덧붙여요.' },
    tester: { label: '테스트 메시지', desc: '자동 테스트에서 {{user}} 역할로 쓰는 메시지' },
    eval: { label: '원작 평가', desc: '원작 일치도 평가, 이어하기 비교' },
    voice: { label: '말투·성격', desc: '말투·성격 프로필, 언어 짝별 검증' },
    doctor: { label: '진단', desc: '재미 분석, AI 심층 진단, 채팅 아쉬운 점, 로어북·봇 종류 검사' },
    ask: { label: '테스', desc: '질문 탭에서 테스가 답하는 방식' },
    diet: { label: '줄이기·고쳐 쓰기', desc: '토큰 다이어트, 기준 스타일로 고치기, 중복 정리' },
    nsfw: { label: 'NSFW 프로필', desc: 'NSFW 프로필 만들기' },
};

function customPrompts() {
    const s = getSettings();
    if (!s.customPrompts || typeof s.customPrompts !== 'object') s.customPrompts = {};
    return s.customPrompts;
}

/** Appends the creator's instructions (global + this feature) to a built-in system prompt. */
function withCustom(system, slot) {
    const cp = customPrompts();
    const lines = [cp.global, slot && slot !== 'global' ? cp[slot] : '']
        .map(x => String(x || '').trim()).filter(Boolean);
    if (!lines.length) return system;
    return `${system}\n\nCREATOR'S CUSTOM INSTRUCTIONS — follow these as long as they do not break the required output format${slot === 'nsfw' ? ' or the adult-only rules' : ''}:\n${lines.join('\n')}`;
}

function customPromptCardHtml() {
    return `
      <section class="bt-card" id="bt_set_prompts">
        ${cardHead('Prompts', '프롬프트 지시문', '기능별로 AI에게 보내는 지시문 끝에 내 지시를 덧붙여요. 결과 형식은 그대로 지켜서 화면이 깨지지 않아요.')}
        <div class="bt-cp-chips" id="bt_cp_chips"></div>
        <p class="bt-note" id="bt_cp_desc"></p>
        <textarea id="bt_cp_text" class="bt-input" rows="6" placeholder="예) 점수는 엄격하게 매겨 줘&#10;설명은 항목마다 2줄 이내로&#10;수정 제안은 예시 대사 위주로"></textarea>
        <div class="bt-field-meta"><span id="bt_cp_count"></span></div>
        <div class="bt-actions">
          <button type="button" id="bt_cp_clear" class="bt-btn bt-btn-sm">${ico('eraser')}<span>이 칸 비우기</span></button>
          <button type="button" id="bt_cp_export" class="bt-btn bt-btn-sm">${ico('copy')}<span>전체 복사</span></button>
          <button type="button" id="bt_cp_import" class="bt-btn bt-btn-sm">${ico('paste')}<span>붙여넣어 가져오기</span></button>
        </div>
        <p class="bt-note">‘모든 AI 요청’에 적은 건 모든 기능에 같이 들어가요. 자동 저장돼요.</p>
      </section>`;
}

let cpSlot = 'global';

function renderCustomPromptUI() {
    const cp = customPrompts();
    const chips = $id('cp_chips');
    if (!chips) return;
    chips.innerHTML = Object.entries(PROMPT_SLOTS).map(([k, v]) =>
        `<button type="button" class="bt-cp-chip ${k === cpSlot ? 'active' : ''} ${String(cp[k] || '').trim() ? 'filled' : ''}" data-slot="${k}">${escapeHtml(v.label)}</button>`).join('');
    chips.querySelectorAll('.bt-cp-chip').forEach(b => b.addEventListener('click', () => {
        cpSlot = b.dataset.slot;
        // iPhone keeps the cursor in the box when a button is tapped: without this the old slot's text stayed and was typed over the new slot's
        $id('cp_text').value = customPrompts()[cpSlot] || '';
        renderCustomPromptUI();
    }));
    $id('cp_desc').textContent = PROMPT_SLOTS[cpSlot].desc;
    const ta = $id('cp_text');
    if (document.activeElement !== ta) ta.value = cp[cpSlot] || '';
    const n = (ta.value || '').length;
    $id('cp_count').textContent = n ? `${n.toLocaleString()}자` : '';
}

function bindCustomPromptUI() {
    const ta = $id('cp_text');
    ta.addEventListener('input', () => {
        customPrompts()[cpSlot] = ta.value;
        saveSettings();
        $id('cp_count').textContent = ta.value.length ? `${ta.value.length.toLocaleString()}자` : '';
        const chip = document.querySelector(`#bt_cp_chips .bt-cp-chip[data-slot="${cpSlot}"]`);
        chip?.classList.toggle('filled', !!ta.value.trim());
    });
    $id('cp_clear').addEventListener('click', () => { customPrompts()[cpSlot] = ''; saveSettings(); ta.value = ''; renderCustomPromptUI(); });
    $id('cp_export').addEventListener('click', () => copyText(JSON.stringify({ botTesterPrompts: 1, ...customPrompts() }, null, 2)));
    $id('cp_import').addEventListener('click', async () => {
        const c = ctx();
        let text = null;
        if (c.callGenericPopup && c.POPUP_TYPE?.INPUT !== undefined) {
            text = await c.callGenericPopup('복사해 둔 지시문(JSON)을 붙여넣어 주세요.', c.POPUP_TYPE.INPUT, '', { rows: 8, wide: true });
        } else {
            text = window.prompt('복사해 둔 지시문(JSON)을 붙여넣어 주세요.');
        }
        if (!text || typeof text !== 'string') return;
        try {
            const data = JSON.parse(text);
            const cp = customPrompts();
            let n = 0;
            for (const k of Object.keys(PROMPT_SLOTS)) if (typeof data[k] === 'string') { cp[k] = data[k]; n++; }
            if (!n) throw new Error('지시문 항목이 없어요');
            saveSettings();
            renderCustomPromptUI();
            toastr.success(`지시문 ${n}개를 가져왔어요`);
        } catch (e) {
            btError(`가져오기 실패: ${e.message}`);
        }
    });
    renderCustomPromptUI();
}

