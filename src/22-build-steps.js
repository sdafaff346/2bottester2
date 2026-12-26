// ---------------------------------------------------------------------------
// 봇 만들기 화면 (v4.28.0): one step bar for the whole flow, finished steps fold, and text reads as text.
// A box to type in appears only where the creator is changing something.
// ---------------------------------------------------------------------------

const BUILD_STEPS = [['build_card', '재료'], ['build_facts', '사실표'], ['build_dir', '캐해'], ['build_result', 'Description'], ['blore_card', '로어북']];
const buildFold = { build_facts: false, build_dir: false };
/** Block → the step it is shown in. Only one step is on screen. */
const BUILD_STEP_OF = { build_card: 'build_card', build_facts: 'build_facts', build_dir: 'build_dir', build_picks: 'build_dir', build_result: 'build_result', blore_card: 'blore_card', blore_prog: 'blore_card', blore_fit: 'blore_card', blore_result: 'blore_card' };
let buildShown = { avatar: null, step: '' }; // the step the creator opened; empty = follow the work

const buildStepsHtml = () => `<nav class="bt-steps" id="bt_build_steps" aria-label="봇 만들기 단계">${BUILD_STEPS.map(([k, label], i) => `<button type="button" data-step="${k}"><i aria-hidden="true">${i + 1}</i><span>${label}</span></button>`).join('')}</nav>`;

function renderBuildSteps() {
    const el = $id('build_steps');
    if (!el) return;
    const av = getCurrentCharacter()?.avatar;
    const mine = (v) => !!v && v.avatar === av;
    const facts = mine(buildFactsView);
    const result = mine(buildResult);
    const done = { build_card: facts, build_facts: facts && (result || mine(dirView) || mine(pickView)), build_dir: mine(dirView) && dirView.dir.pick >= 0, build_result: result, blore_card: mine(loreView) };
    const now = result ? (mine(loreView) ? 'blore_card' : 'build_result') : mine(dirView) ? (done.build_dir ? 'build_result' : 'build_dir') : facts ? 'build_facts' : 'build_card';
    if (buildShown.avatar !== av) buildShown = { avatar: av, step: '' };
    const filled = (k) => Object.entries(BUILD_STEP_OF).some(([id, step]) => step === k && $id(id)?.childElementCount);
    const shown = [buildShown.step, now].find(k => k && filled(k)) || 'build_card';
    for (const [id, step] of Object.entries(BUILD_STEP_OF)) $id(id)?.classList.toggle('bt-view-off', step !== shown);
    el.querySelectorAll('[data-step]').forEach(b => {
        const k = b.dataset.step;
        b.classList.toggle('done', !!done[k] && k !== shown);
        if (k === shown) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    });
}

/** Opens the step that holds el. */
function revealBuildStep(el) {
    const hit = Object.keys(BUILD_STEP_OF).find(id => $id(id)?.contains(el));
    if (hit) buildShown = { avatar: getCurrentCharacter()?.avatar, step: BUILD_STEP_OF[hit] };
}

/** Step bar tap: open that part and go there. A part not made yet leads to the button that makes it. */
function goBuildStep(k) {
    const maker = { build_facts: 'build_run', build_dir: 'build_dirmake', build_result: 'dir_write' };
    let el = $id(k);
    if (k in buildFold) setBuildFold(k, false);
    if (el && !el.children.length) {
        if (buildFactsView && k !== 'build_facts') setBuildFold('build_facts', false);
        el = $id(maker[k]) || $id('build_write') || $id('build_run');
    }
    scrollPanelTo(el);
}

function setBuildFold(k, shut) {
    buildFold[k] = shut;
    const d = $id(k)?.querySelector('details.bt-step');
    if (d) d.open = !shut;
}

/** One part of the flow. sum: what it says when folded. */
function stepCard(k, { title, meta, sum = '', body, cls = '' }) {
    return `<details class="bt-card bt-step ${cls}"${buildFold[k] ? '' : ' open'}>
        <summary><h4>${title}</h4><span class="bt-step-meta">${meta}</span>${ico('chevron-down')}${sum ? `<span class="bt-step-sum">${sum}</span>` : ''}</summary>
        <div class="bt-step-body">${body}</div>
      </details>`;
}

function bindStepCard(root, k) {
    const d = root.querySelector('details.bt-step');
    d?.addEventListener('toggle', () => { buildFold[k] = !d.open; if (d.open) growText(d); });
}

/** Text boxes as tall as their text. Browsers that cannot do it in CSS get the height set here. */
function growText(root) {
    if (CSS.supports('field-sizing', 'content')) return;
    const fit = (t) => { t.style.height = 'auto'; if (t.scrollHeight) t.style.height = `${t.scrollHeight + 2}px`; };
    root.querySelectorAll('textarea.bt-read').forEach(t => {
        fit(t);
        if (!t.dataset.grow) { t.dataset.grow = '1'; t.addEventListener('input', () => fit(t)); }
    });
}

/** A reply as it reads in chat: spoken lines stand out, *actions* step back. */
function speechHtml(text) {
    return escapeHtml(text)
        .replace(/(&quot;[^\n]*?&quot;|“[^”\n]*”|「[^」\n]*」)/g, '<span class="bt-say">$1</span>')
        .replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
}

/** "밥을 먹을 때 → 반을 잘라 준다": the moment small, what the character does large. */
function sceneListHtml(text) {
    return `<ul class="bt-scenes">${String(text || '').split('\n').map(x => x.replace(/^\s*[-•]\s*/, '').trim()).filter(Boolean).map(x => {
        const [when, ...then] = x.split(/\s*(?:→|->)\s*/);
        return then.length ? `<li><small>${escapeHtml(when)}</small>${escapeHtml(then.join(' → '))}</li>` : `<li>${escapeHtml(when)}</li>`;
    }).join('')}</ul>`;
}

/** Redraws without the page jumping: `find` returns the element that must stay where it is on screen. */
function keepPlace(find, draw) {
    const body = $id('body');
    const before = find()?.getBoundingClientRect().top;
    draw();
    const after = find()?.getBoundingClientRect().top;
    if (body && before !== undefined && after !== undefined && Math.abs(after - before) > 1) body.scrollTop += after - before; // setting it at all would stop a smooth scroll
}
