// ---------------------------------------------------------------------------
// v3.4 first-time friendly UI (layout only — no feature changes)
//  - 시작 가이드: 3-step checklist with jump buttons, reopened with the ? button
//  - advanced cards fold to one line that says what state they are in
//  - [data-bt-go] buttons anywhere in the panel: "tab:test", "el:bt_urls", "click:bt_evalcard"
// ---------------------------------------------------------------------------

const TAB_GUIDE = [
    ['book-open', '준비', '위키 링크·원작 자료를 넣는 곳. 원하는 캐해와 평가 기준표도 여기서 적어요.'],
    ['flask', '테스트', 'AI가 유저 역할로 대신 대화하고 끝나면 평가해요. 하던 채팅을 바로 평가할 수도 있어요.'],
    ['chart-simple', '결과', '점수와 먼저 고칠 것. <b>카드에 넣기</b>로 카드에 바로 넣어요.'],
    ['toolbox', '도구', '말투·성격 검사, 카드 진단, 토큰 줄이기, 적용 기록, 캐붕 응급처치.'],
    ['gear', '설정', '위쪽 톱니 버튼. 평가에 쓸 모델, 검증 방식, 화면·알림.'],
];

function guideCardHtml() {
    return `
      <section class="bt-card bt-guide" id="bt_guide" style="display:none">
        <header class="bt-guide-head">
          <div><span class="bt-eyebrow">시작 가이드</span><h3>처음이라면 이 순서대로</h3></div>
          <button type="button" class="bt-btn bt-btn-sm bt-btn-ghost" id="bt_guide_hide">${ico('eye-slash')}<span>숨기기</span></button>
        </header>
        <ol class="bt-guide-steps" id="bt_guide_steps"></ol>
        <details class="bt-disclosure bt-disclosure-sm bt-guide-tabs">
          <summary><span>탭마다 하는 일</span>${ico('chevron-down')}</summary>
          <ul>${TAB_GUIDE.map(([i, t, d]) => `<li>${ico(i)}<b>${t}</b><span>${d}</span></li>`).join('')}</ul>
        </details>
        <p class="bt-guide-foot">위쪽 <b>${ico('circle-question')}</b> 버튼으로 언제든 다시 열 수 있어요.</p>
      </section>`;
}

async function renderGuide() {
    const box = $id('guide');
    if (!box) return;
    const s = getSettings();
    if (s.onboardDone && !guideForced) { box.style.display = 'none'; return; }
    box.style.display = '';
    const char = getCurrentCharacter();
    const cd = char ? await loadCharData(char) : null;
    const hasRef = !!(cd && (String(cd.refText || '').trim() || arr(cd.urls).length));
    const hasRun = !!(cd && (arr(cd.runs).length || arr(cd.history).length));
    const hasResult = !!(cd && arr(cd.history).length);
    const emptyDesc = !!char && !String(cardFieldsNow(char)?.description || '').trim();
    const steps = [
        [hasRef && !emptyDesc, hasRef && emptyDesc ? 'Description 만들기' : '원작 자료 넣기',
            hasRef && emptyDesc
                ? '자료는 있는데 카드의 Description이 비어 있어요. <b>봇 만들기</b>에서 마음에 드는 봇을 골라 그 형식으로 써 넣을 수 있어요.'
                : '위키 링크를 넣고 <b>링크 불러오기</b>. 자료가 없어도 테스트는 되지만, 있어야 원작과 비교해요. 새 봇이면 자료를 넣은 뒤 <b>봇 만들기</b>로 Description부터 써요.',
            hasRef && emptyDesc ? `<button type="button" class="bt-btn bt-btn-sm bt-btn-primary" data-bt-go="el:bt_build_run">${ico('pen-nib')}<span>봇 만들기로</span></button>`
                : hasRef ? '' : `<button type="button" class="bt-btn bt-btn-sm" data-bt-go="el:bt_urls">${ico('arrow-down')}<span>링크 넣는 곳으로</span></button>`],
        [hasRun, '테스트 돌리기', 'AI가 유저 역할로 몇 턴 대화하고, 끝나면 자동으로 평가해요. 기존 채팅은 건드리지 않아요.', `<button type="button" class="bt-btn bt-btn-sm ${hasRef && !hasRun ? 'bt-btn-primary' : ''}" data-bt-go="tab:test">${ico('flask')}<span>테스트 탭으로</span></button>`],
        [false, '결과 보고 하나씩 고치기', '고칠 점의 <b>카드에 넣기</b>를 누르면 카드의 알맞은 자리에 넣고, 같은 메시지로 <b>수정 전·후</b>를 비교해 줘요. 답장을 보고 확정하거나 되돌리면 돼요.', `<button type="button" class="bt-btn bt-btn-sm ${hasResult ? 'bt-btn-primary' : ''}" data-bt-go="tab:result">${ico('chart-simple')}<span>결과 탭으로</span></button>`],
    ];
    const next = steps.findIndex(([done]) => !done);
    $id('guide_steps').innerHTML = steps.map(([done, title, desc, btn], i) => `
        <li class="${done ? 'done' : i === next ? 'now' : ''}">
          <span class="bt-guide-num">${done ? ico('check') : i + 1}</span>
          <div><b>${title}</b><p>${desc}</p>${btn ? `<div class="bt-guide-btn">${btn}</div>` : ''}</div>
        </li>`).join('');
}

let guideForced = false;

function hideGuide() {
    const s = getSettings();
    guideForced = false;
    if (!s.onboardDone) { s.onboardDone = true; saveSettings(); }
    renderGuide();
}

/** The ? button: shows the guide (on the 원작 tab) or hides it when it is already showing. */
function toggleGuide() {
    const s = getSettings();
    const visible = $id('guide')?.style.display !== 'none' && (!s.onboardDone || guideForced);
    if (visible) { hideGuide(); return; }
    guideForced = true;
    switchTab('source');
    renderGuide().then(() => scrollPanelTo($id('guide')));
}

// --- collapsible advanced cards ---

const COLLAPSIBLES = [
    // [section id, storage key, summary(cd, s) → { text, tone: ''|'ok'|'warn', open?: true to force open }]
    ['bt_kind_card', 'kind', (cd) => ({ text: BOT_KINDS[botKind(cd)]?.label || '1인 캐릭터봇', open: botKind(cd) !== 'single' && !(cd.rosterText || '').trim() })],
    ['bt_memo_card', 'memo', (cd) => (String(cd.authorNote || '').trim() ? { text: '적어 둠', tone: 'ok' } : { text: '비어 있음 · 선택' })],
    ['bt_caeh_card', 'caeh', (cd) => {
        const parts = [String(cd.caehBase || '').trim() && '원하는 캐해', String(cd.caehCaution || '').trim() && '주의사항', String(cd.anchorText || '').trim() && '이어가는 채팅'].filter(Boolean);
        return parts.length ? { text: `${parts.join(' · ')} 적어 둠`, tone: 'ok' } : { text: '비어 있음 · 선택' };
    }],
    ['bt_crit_card', 'crit', (cd, s) => {
        const it = critItems(cd);
        const own = it.filter(x => x.src !== 'play').length;
        if (s.evalMode === 'classic') return { text: '설정에서 예전 방식 사용 중' };
        return own ? { text: `캐릭터 기준 ${own}개 · 공통 ${it.length - own}개`, tone: 'ok' } : { text: '첫 평가 때 자동으로 만들어요' };
    }],
    ['bt_build_card', 'build', () => {
        const ch = getCurrentCharacter();
        const d = ch ? (cardFieldsNow(ch)?.description || '') : '';
        return d.trim() ? { text: '자료로 Description 다시 쓰기' } : { text: 'Description이 비어 있어요', tone: 'warn', open: true };
    }],
    ['bt_legacy_card', 'legacy', () => (legacyMeta()?.on ? { text: '이 채팅: 예전 캐해 들어감', tone: 'warn' } : { text: '이 채팅은 지금 카드로' })],
    ['bt_ab_card', 'ab', (cd) => (arr(cd.runs).some(r => r.id === cd.abBaselineId) ? { text: '수정 전 테스트 있음', tone: 'ok' } : { text: '테스트하면 수정 전으로 저장돼요' })],
    ['bt_cont_card', 'cont', (cd) => (arr(cd.applyLog).some(x => !x.undone && x.kind === 'field') ? { text: '비교할 수정 있음' } : { text: '적용한 수정이 생기면 써요' })],
    ['bt_rescue_card', 'rescue', (cd) => {
        const n = (legacyMeta()?.on ? 1 : 0) + (chatNoteBlockRe().test(currentChatNote() || '') ? 1 : 0) + (getSettings().testRestore ? 1 : 0);
        return n ? { text: `확인할 것 ${n}개`, tone: 'warn', open: true } : { text: '이 채팅은 문제 없음', tone: 'ok' };
    }],
    ['bt_restyle_card', 'restyle', (cd, s) => (String(s.funReference || '').trim() ? { text: '기준 스타일 있음', tone: 'ok' } : { text: '기준 스타일을 먼저 저장해요' })],
    ['bt_dedup_card', 'dedup', () => ({ text: '겹치는 문장 지우기' })],
    ['bt_diet_card', 'diet', () => ({ text: '매번 들어가는 토큰 줄이기' })],
    ['bt_applylog_card', 'applylog', (cd) => {
        const act = arr(cd.applyLog).filter(x => !x.undone);
        const un = act.filter(x => x.verify && ['unverified', 'aborted', 'review'].includes(verifyStateOf(x))).length;
        return un ? { text: `확정 안 한 수정 ${un}개`, tone: 'warn', open: true } : act.length ? { text: `적용한 수정 ${act.length}개` } : { text: '아직 없음' };
    }],
];

function collapseStore(key, val) {
    const k = `bot_tester_fold::${key}`;
    try {
        if (val === undefined) return localStorage.getItem(k);
        localStorage.setItem(k, val);
    } catch { /* private mode etc. */ }
    return null;
}

function setCollapsed(sec, collapsed, remember = true) {
    sec.classList.toggle('bt-collapsed', collapsed);
    sec.querySelector('.bt-fold-btn')?.setAttribute('aria-expanded', String(!collapsed));
    if (remember && sec.dataset.fold) collapseStore(sec.dataset.fold, collapsed ? '1' : '0');
}

function initCollapsibles() {
    for (const [id, key] of COLLAPSIBLES) {
        const sec = document.getElementById(id);
        const head = sec?.querySelector(':scope > .bt-card-head');
        if (!sec || !head || sec.classList.contains('bt-foldable')) continue;
        sec.classList.add('bt-foldable');
        sec.dataset.fold = key;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bt-fold-btn';
        btn.innerHTML = `<span class="bt-fold-sum"></span>${ico('chevron-down')}`;
        btn.setAttribute('aria-expanded', 'true');
        btn.title = '펼치기 / 접기';
        head.appendChild(btn);
        head.addEventListener('click', (e) => {
            if (e.target.closest('a, input, select, textarea') || (e.target.closest('button') && !e.target.closest('.bt-fold-btn'))) return;
            setCollapsed(sec, !sec.classList.contains('bt-collapsed'));
        });
        const saved = collapseStore(key);
        setCollapsed(sec, saved === null ? true : saved === '1', false);
    }
}

/** Updates each folded card's one-line state; cards that need attention open themselves. */
async function refreshCollapsibles() {
    const char = getCurrentCharacter();
    const cd = char ? await loadCharData(char) : emptyCharData();
    const s = getSettings();
    for (const [id, key, sum] of COLLAPSIBLES) {
        const sec = document.getElementById(id);
        if (!sec?.classList.contains('bt-foldable')) continue;
        let r = { text: '' };
        try { r = sum(cd, s) || r; } catch { /* keep empty */ }
        const el = sec.querySelector('.bt-fold-sum');
        el.textContent = r.text || '';
        el.className = `bt-fold-sum ${r.tone || ''}`;
        if (r.open && sec.classList.contains('bt-collapsed') && sec.dataset.autoOpened !== r.text) {
            sec.dataset.autoOpened = r.text;
            setCollapsed(sec, false, false);
        }
        void key;
    }
}

function openFoldedAncestors(el) {
    for (let n = el; n && n.id !== 'bt_panel'; n = n.parentElement) {
        if (n.classList?.contains('bt-collapsed')) setCollapsed(n, false);
        if (n.tagName === 'DETAILS' && n !== el) n.open = true;
    }
}

function bindPanelGo() {
    $id('panel')?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-bt-go]');
        if (!b) return;
        const [kind, val] = String(b.dataset.btGo).split(':');
        if (kind === 'tab') { switchTab(val); return; }
        const el = document.getElementById(val);
        if (!el) return;
        const page = el.closest('.bt-page');
        if (page && page.style.display === 'none') switchTab(page.dataset.page);
        if (kind === 'click') { el.click(); return; }
        scrollPanelTo(el.closest('.bt-card') || el);
        if (/^(TEXTAREA|INPUT)$/.test(el.tagName)) setTimeout(() => el.focus({ preventScroll: true }), 350);
    });
}

function resultEmptyHtml() {
    return `<div class="bt-empty">${ico('chart-simple')}<p>아직 평가 결과가 없어요.<br>테스트를 돌리면 끝나고 바로 여기에 나와요.</p>
        <div class="bt-empty-actions">
          <button type="button" class="bt-btn bt-btn-primary" data-bt-go="tab:test">${ico('flask')}<span>테스트하러 가기</span></button>
          <button type="button" class="bt-btn" data-bt-go="click:bt_evalcard">${ico('id-card')}<span>대화 없이 카드만 평가</span></button>
        </div></div>`;
}

