// ---------------------------------------------------------------------------
// 준비·테스트 탭 (v4.29.0): one job on screen at a time instead of one long page
// ---------------------------------------------------------------------------

/** Page → its parts: [key, label, ids of the blocks in it]. */
const PAGE_PARTS = {
    source: [
        ['src', '원작 자료', ['bt_guide', 'bt_src_card']],
        ['caeh', '캐해', ['bt_caeh_card', 'bt_legacy_card']],
        ['crit', '평가 기준', ['bt_crit_card', 'bt_kind_card']],
        ['build', '봇 만들기', ['bt_build_steps', 'bt_build_card', 'bt_build_facts', 'bt_build_dir', 'bt_build_picks', 'bt_build_result', 'bt_blore_card', 'bt_blore_prog', 'bt_blore_fit', 'bt_blore_result']],
    ],
    test: [
        ['auto', '자동 테스트', ['bt_test_card', 'bt_lang_results_box']],
        ['chat', '내 채팅 평가', ['bt_evalonly_card']],
        ['compare', '전후 비교', ['bt_ab_card', 'bt_cont_card', 'bt_cont_result']],
    ],
};
const pagePart = { source: 'src', test: 'auto' };

const partsNavHtml = (page) => `<nav class="bt-seg bt-toolseg bt-parts" data-parts="${page}">${PAGE_PARTS[page].map(([k, label]) => `<button type="button" class="bt-seg-item" data-part="${k}"><span>${label}</span></button>`).join('')}</nav>`;

function showPagePart(page, key) {
    const parts = PAGE_PARTS[page];
    if (!parts) return;
    if (parts.some(([k]) => k === key)) pagePart[page] = key;
    for (const [k, , ids] of parts) for (const id of ids) document.getElementById(id)?.classList.toggle('bt-part-off', k !== pagePart[page]);
    document.querySelectorAll(`#bt_panel [data-parts="${page}"] [data-part]`).forEach(b => {
        const on = b.dataset.part === pagePart[page];
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
    });
    if (page === 'source') renderBuildSteps();
}

/** Called before the panel scrolls to something: opens the part (and the 봇 만들기 step) it is in. */
function revealPagePart(el) {
    const page = el?.closest?.('.bt-page')?.dataset.page;
    const part = PAGE_PARTS[page]?.find(([, , ids]) => ids.some(id => document.getElementById(id)?.contains(el)));
    if (!part) return;
    revealBuildStep(el);
    showPagePart(page, part[0]);
}

/** What the folded test options are set to, so nothing surprising stays hidden. */
function renderTestOptionSum() {
    const el = $id('test_moresum');
    if (!el) return;
    const style = $id('userstyle');
    el.textContent = [
        $id('newchat')?.checked ? '' : '지금 채팅에서 진행',
        style && style.selectedIndex > 0 ? style.selectedOptions[0].textContent : '',
        $id('custom')?.value.trim() ? '추가 지시 있음' : '',
    ].filter(Boolean).join(' · ') || '말투·언어·대본';
}

function bindPageParts() {
    document.querySelectorAll('#bt_panel [data-parts]').forEach(nav => nav.addEventListener('click', (e) => {
        const b = e.target.closest('[data-part]');
        if (!b) return;
        showPagePart(nav.dataset.parts, b.dataset.part);
        $id('body').scrollTop = 0;
    }));
    $id('test_card')?.addEventListener('change', renderTestOptionSum);
    $id('set_search')?.addEventListener('input', (e) => searchSettings(e.target.value));
    // the steps are drawn from many places; what is on screen follows what is really there
    const seen = new MutationObserver(renderBuildSteps);
    for (const id of Object.keys(BUILD_STEP_OF)) { const el = $id(id); if (el) seen.observe(el, { childList: true }); }
    Object.keys(PAGE_PARTS).forEach(p => showPagePart(p));
}
