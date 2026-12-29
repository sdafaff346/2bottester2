// ---------------------------------------------------------------------------
// 진단 탭 (v4.23.0): one part at a time, one result at a time, and more room on a phone
// ---------------------------------------------------------------------------

/** The menu, by what the creator wants to do. */
const DOCTOR_MENU = [
    ['찾기', [['whole_card', '전체 검사'], ['doc_main', '하나씩 진단'], ['cmp_card', '원작 비교'], ['longchat_card', '긴 채팅']]],
    ['고치기', [['restyle_card', '기준 스타일'], ['dedup_card', '중복 정리'], ['diet_card', '토큰 다이어트']]],
    ['되돌리기', [['applylog_card', '적용 기록']]],
];
/** Card id → the menu entry it belongs to; everything else on the page belongs to 진단하기. */
const DOCTOR_PARTS = ['bt_whole_card', 'bt_cmp_card', 'bt_restyle_card', 'bt_longchat_card', 'bt_dedup_card', 'bt_diet_card', 'bt_applylog_card'];
/** Results drawn outside their card stay with the tool that made them (v4.31.0; they used to show up under 진단하기). */
const DOCTOR_PART_OF = { bt_cmp_result: 'bt_cmp_card', bt_cmp_lore_result: 'bt_cmp_card', bt_whole_result: 'bt_whole_card', bt_whole_fixes: 'bt_whole_card', bt_restyle_results: 'bt_restyle_card', bt_doc_mem: 'bt_longchat_card', bt_doc_swipe: 'bt_longchat_card', bt_dedup_result: 'bt_dedup_card', bt_diet_results: 'bt_diet_card' };
const doctorPartOf = (id) => DOCTOR_PART_OF[id] || (DOCTOR_PARTS.includes(id) ? id : 'bt_doc_main');
const DOCTOR_RESULTS = [['bt_doc_fun', '재미'], ['bt_doc_greet', '첫 메시지'], ['bt_doc_local_view', '토큰·구조'], ['bt_doc_lore', '로어북'], ['bt_doc_card', '모델별 적합도'], ['bt_doc_chat', '롤플 채팅']];
let doctorPart = 'bt_doc_main';
let doctorResult = '';

const doctorPage = () => document.querySelector('#bt_panel .bt-page[data-page="doctor"]');

function showDoctorPart(id) {
    const page = doctorPage();
    if (!page) return;
    doctorPart = doctorPartOf(id);
    page.querySelectorAll('.bt-jump-btn').forEach(b => { const on = b.dataset.to === doctorPart; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
    for (const el of page.children) {
        if (el.classList.contains('bt-jump')) continue;
        el.classList.toggle('bt-part-off', doctorPartOf(el.id) !== doctorPart);
    }
    renderDoctorViews();
    if (doctorPart === 'bt_whole_card') renderWholeStale();
    if (doctorPart === 'bt_cmp_card') renderCompare(); // the material may have changed meanwhile
}

/** Picked in the menu: the card opens too, so the screen is never just a folded title. */
function openDoctorPart(id) {
    showDoctorPart(id);
    const card = document.getElementById(id);
    if (card?.classList.contains('bt-collapsed')) setCollapsed(card, false, false);
}

/** Results that exist become small buttons; only the picked one is open. */
function renderDoctorViews() {
    const nav = $id('docviews');
    if (!nav) return;
    const have = DOCTOR_RESULTS.filter(([id]) => document.getElementById(id)?.childElementCount);
    if (!have.some(([id]) => id === doctorResult)) doctorResult = have[0]?.[0] || '';
    nav.style.display = have.length > 1 ? '' : 'none';
    nav.innerHTML = `<span>결과 보기</span>${have.map(([id, label]) => `<button type="button" class="bt-btn bt-btn-sm ${id === doctorResult ? 'bt-btn-primary' : ''}" data-view="${id}" aria-pressed="${id === doctorResult}"><span>${label}</span></button>`).join('')}`;
    for (const [id] of DOCTOR_RESULTS) document.getElementById(id)?.classList.toggle('bt-view-off', id !== doctorResult);
}

/** Called before the panel scrolls to something on this page. */
function revealDoctorPart(el) {
    const page = doctorPage();
    if (!page?.contains(el)) return;
    let top = el;
    while (top.parentElement !== page) top = top.parentElement;
    if (DOCTOR_RESULTS.some(([id]) => id === top.id)) doctorResult = top.id;
    showDoctorPart(top.id);
}

function bindDoctorParts() {
    const page = doctorPage();
    if (!page) return;
    $id('docviews').addEventListener('click', (e) => {
        const b = e.target.closest('[data-view]');
        if (b) { doctorResult = b.dataset.view; renderDoctorViews(); }
    });
    // results are drawn from many places; the buttons follow what is really there
    const seen = new MutationObserver(renderDoctorViews);
    for (const [id] of DOCTOR_RESULTS) { const el = document.getElementById(id); if (el) seen.observe(el, { childList: true }); }
    $id('doc_first').addEventListener('click', () => openDoctorPart('bt_whole_card'));
    showDoctorPart(doctorPart);
}

/** On a phone the 지금 할 일 box and the change strip make room while reading, and come back at the top. */
function bindPhoneHeader() {
    const body = $id('body');
    body.addEventListener('scroll', () => {
        const panel = $id('panel');
        const on = panel.classList.contains('bt-reading');
        const room = body.scrollHeight - body.clientHeight;
        if (!on && isNarrow() && body.scrollTop > 80 && room > 400) panel.classList.add('bt-reading');
        else if (on && (body.scrollTop < 8 || !isNarrow())) panel.classList.remove('bt-reading');
    }, { passive: true });
}
