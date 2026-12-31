// ---------------------------------------------------------------------------
// Panel position / drag / minimize
// ---------------------------------------------------------------------------

function isNarrow() {
    return window.matchMedia('(max-width: 768px)').matches;
}

function setMinimized(min) {
    const panel = $id('panel');
    if (!panel) return;
    panel.classList.toggle('bt-min', !!min);
    applyPanelWidth();
    clampPanel();
}

/** Height of the jump bar that stays on top of the page this element is on; it must not cover the element. */
function jumpBarHeight(el) {
    return [...(el?.closest('.bt-page')?.querySelectorAll('.bt-jump, .bt-steps') || [])]
        .reduce((n, bar) => n + (bar.offsetParent && !bar.contains(el) && getComputedStyle(bar).position === 'sticky' ? bar.offsetHeight : 0), 0);
}

/**
 * Scroll inside the panel only. (Element.scrollIntoView also scrolls SillyTavern's
 * page on some browsers — especially mobile Safari — which pushed the panel header
 * off-screen so it could not be moved or closed.)
 */
function scrollPanelTo(el) {
    const body = $id('body');
    if (!body || !el) return;
    revealDoctorPart(el);
    revealPagePart(el);
    openFoldedAncestors(el);
    const top = el.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 6 - jumpBarHeight(el);
    body.scrollTo({ top: top < 120 ? 0 : top, behavior: 'smooth' });
    resetPageScroll();
}

/** SillyTavern's page itself never scrolls; undo any accidental page scroll. */
function resetPageScroll() {
    for (const el of [document.documentElement, document.body]) {
        if (el && (el.scrollTop || el.scrollLeft)) { el.scrollTop = 0; el.scrollLeft = 0; }
    }
    if (window.scrollY || window.scrollX) window.scrollTo(0, 0);
}

function viewportSize() {
    const vv = window.visualViewport;
    return { vw: vv?.width || window.innerWidth, vh: vv?.height || window.innerHeight };
}

function clampPanel() {
    const panel = $id('panel');
    if (!panel || panel.style.display === 'none') return;
    const { vw, vh } = viewportSize();
    if (isNarrow()) { panel.style.maxHeight = ''; return; } // phone: CSS makes it a full-screen sheet
    if (panel.classList.contains('bt-floating')) {
        const r = panel.getBoundingClientRect();
        const x = Math.min(Math.max(0, r.left), Math.max(0, vw - r.width));
        // keep the header always reachable and leave room for the body
        const y = Math.min(Math.max(0, r.top), Math.max(0, vh - 160));
        panel.style.left = `${x}px`;
        panel.style.top = `${y}px`;
        panel.style.maxHeight = `${Math.max(120, Math.min(vh - y - 8, isNarrow() ? vh * 0.85 : vh))}px`;
    } else {
        panel.style.maxHeight = '';
    }
}

function applyPanelWidth() {
    const panel = $id('panel');
    if (!panel) return;
    const w = Number(getSettings().panelWidth);
    const h = Number(getSettings().panelHeight);
    if (isNarrow() || panel.classList.contains('bt-min') || !h) panel.style.height = '';
    else panel.style.height = `${Math.max(320, Math.min(h, window.innerHeight - 16))}px`;
    if (isNarrow() || panel.classList.contains('bt-min') || !w) { panel.style.width = ''; return; }
    panel.style.width = `${Math.max(360, Math.min(w, window.innerWidth - 16))}px`;
}

function applyPanelPos() {
    applyPanelWidth();
    const panel = $id('panel');
    if (!panel) return;
    const pos = getSettings().panelPos;
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
        panel.classList.add('bt-floating');
        panel.style.left = `${pos.x}px`;
        panel.style.top = `${pos.y}px`;
        clampPanel();
    } else {
        panel.classList.remove('bt-floating');
        panel.style.left = '';
        panel.style.top = '';
        panel.style.maxHeight = '';
    }
}

function makeDraggable() {
    const panel = $id('panel');
    const handle = $id('header');
    let drag = null;

    handle.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        if (e.target.closest('.bt-icon')) return;
        if (isNarrow()) return; // phone: the panel is a fixed full-screen sheet
        const r = panel.getBoundingClientRect();
        drag = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top, moved: false, sx: e.clientX, sy: e.clientY };
        handle.setPointerCapture(e.pointerId);
    });

    handle.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) return;
        if (!drag.moved) {
            // switch from docked (CSS right/top) to free-floating coordinates
            const r = panel.getBoundingClientRect();
            panel.classList.add('bt-floating', 'bt-dragging');
            panel.style.left = `${r.left}px`;
            panel.style.top = `${r.top}px`;
            drag.moved = true;
        }
        e.preventDefault();
        panel.style.left = `${e.clientX - drag.dx}px`;
        panel.style.top = `${e.clientY - drag.dy}px`;
        clampPanel();
    });

    const end = (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const wasMoved = drag.moved;
        drag = null;
        panel.classList.remove('bt-dragging');
        try { handle.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
        if (wasMoved) {
            const r = panel.getBoundingClientRect();
            getSettings().panelPos = { x: Math.round(r.left), y: Math.round(r.top) };
            saveSettings();
        }
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);

    // double-click / double-tap header toggles minimize
    handle.addEventListener('dblclick', (e) => {
        if (e.target.closest('.bt-icon')) return;
        setMinimized(!panel.classList.contains('bt-min'));
    });

    window.addEventListener('resize', () => { applyPanelWidth(); clampPanel(); });

    // The panel itself must never scroll (only its body does). Browsers can still scroll an
    // overflow:hidden box when a hidden checkbox gets focus — undo that immediately.
    panel.addEventListener('scroll', () => { if (panel.scrollTop || panel.scrollLeft) { panel.scrollTop = 0; panel.scrollLeft = 0; } });

    // drag the left / right edge to change the width (desktop)
    for (const grip of panel.querySelectorAll('.bt-resize')) {
        let rs = null;
        grip.addEventListener('pointerdown', (e) => {
            if (isNarrow() || panel.classList.contains('bt-min')) return;
            e.preventDefault();
            e.stopPropagation();
            const r = panel.getBoundingClientRect();
            // switch to free-floating coordinates so both edges can move
            panel.classList.add('bt-floating', 'bt-resizing');
            panel.style.left = `${r.left}px`;
            panel.style.top = `${r.top}px`;
            panel.style.width = `${r.width}px`;
            panel.style.maxHeight = '';
            rs = { id: e.pointerId, edge: grip.dataset.edge, x: e.clientX, y: e.clientY, left: r.left, top: r.top, width: r.width, height: r.height };
            grip.setPointerCapture(e.pointerId);
        });
        grip.addEventListener('pointermove', (e) => {
            if (!rs || e.pointerId !== rs.id) return;
            const vw = window.innerWidth;
            const dx = e.clientX - rs.x;
            if (rs.edge === 'b' || rs.edge === 'br') {
                const h = Math.max(320, Math.min(rs.height + (e.clientY - rs.y), window.innerHeight - rs.top - 4));
                panel.style.height = `${h}px`;
                if (rs.edge === 'b') return;
            }
            if (rs.edge === 'r' || rs.edge === 'br') {
                const w = Math.max(360, Math.min(rs.width + dx, vw - rs.left - 4));
                panel.style.width = `${w}px`;
            } else {
                const right = rs.left + rs.width;
                const left = Math.max(4, Math.min(rs.left + dx, right - 360));
                panel.style.left = `${left}px`;
                panel.style.width = `${right - left}px`;
            }
        });
        const end = (e) => {
            if (!rs || e.pointerId !== rs.id) return;
            rs = null;
            panel.classList.remove('bt-resizing');
            try { grip.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
            const r = panel.getBoundingClientRect();
            const s2 = getSettings();
            s2.panelWidth = Math.round(r.width);
            if (panel.style.height) s2.panelHeight = Math.round(r.height);
            s2.panelPos = { x: Math.round(r.left), y: Math.round(r.top) };
            saveSettings();
            clampPanel();
        };
        grip.addEventListener('pointerup', end);
        grip.addEventListener('pointercancel', end);
        grip.addEventListener('dblclick', () => { getSettings().panelWidth = null; saveSettings(); applyPanelWidth(); clampPanel(); });
    }
    window.visualViewport?.addEventListener('resize', clampPanel);
    // Esc closes the panel (desktop)
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && panel.style.display !== 'none' && panel.contains(document.activeElement || null)) togglePanel(false);
    });
}

let lastRetry = null;

/** After a failure, the footer offers one click to run the same job again. */
function offerRetry(label, fn) {
    lastRetry = fn;
    const b = $id('retry');
    if (!b) return;
    b.querySelector('span').textContent = label;
    b.title = `${label} — 방금 실패한 작업을 같은 설정으로 다시 해요`;
    b.style.display = '';
}

function clearRetry() {
    lastRetry = null;
    const b = $id('retry');
    if (b) b.style.display = 'none';
}

/** 중단 buttons (test page, footer, header) show whenever any job runs. */
function updateStopUI() {
    const busy = running || !!verifying;
    for (const id of ['stop', 'stop_f', 'stop_h']) {
        const b = $id(id);
        if (!b) continue;
        b.style.display = busy ? '' : 'none';
        b.classList.toggle('disabled', busy && stopRequested);
        const sp = b.querySelector('span');
        if (sp) sp.textContent = busy && stopRequested ? '멈추는 중…' : '중단';
    }
}

function updateRunState() {
    // v4.25.1: a broken sound or notification must not leave 중단 showing and every start button locked
    try { trackRunForSound(); } catch (e) { console.warn(LOG, 'finish sound failed', e); }
    if (running) clearRetry();
    const run = $id('run');
    if (!run) return;
    updateStopUI();
    for (const id of ['run', 'ask_send', 'evalchat', 'evalcard', 'fetch', 'filepick', 'build_drop', 'buildprofile', 'autonames', 'diet_run', 'ref_diet', 'anchor_grab', 'anchor_pin', 'cont_run', 'nsfw_run', 'build_run', 'build_write', 'build_review', 'build_again', 'fact_redo']) {
        $id(id)?.classList.toggle('disabled', running);
    }
    renderBuildProgress(); // v4.26.0: every 봇 만들기 button (lorebook, directions, replies, review, trial) follows the same lock
    document.querySelectorAll('#bt_panel .bt-vset-btn').forEach(b => b.classList.toggle('disabled', running));
    $id('restyle_run')?.classList.toggle('disabled', running || !restyleSource());
    for (const id of ['whole_run', 'whole_fix', 'whole_applyall', 'cmp_run', 'cmp_lore_run']) $id(id)?.classList.toggle('disabled', running);
    $id('panel')?.classList.toggle('bt-busy', running);
    renderActiveStrip();
    if (running) { $id('ab_runb')?.classList.add('disabled'); $id('ab_pin')?.classList.add('disabled'); }
    else { const ch = getCurrentCharacter(); if (ch) loadCharData(ch).then(renderAbPanel); }
    renderNextStep();
}

function updateRefCount() {
    const len = ($id('reftext')?.value || '').length;
    const max = getSettings().refMaxChars;
    const el = $id('refcount');
    if (el) el.textContent = len ? `${len.toLocaleString()}자${len > max ? ` · 길어서 기준표나 사실표를 만들 때 AI가 끝까지 나눠 읽어요` : ''}` : '';
    if (curPage === 'source') renderNextStep();
}

let refreshSeq = 0;
let sourceFor = null; // the character whose texts are in the source tab right now
const isOpenChar = (char) => getCurrentCharacter()?.avatar === char?.avatar;

/** A job ended: may its result be drawn? Not over another character opened meanwhile, whose card its buttons would change. */
function canShow(char, what) {
    if (isOpenChar(char)) return true;
    setStatus(`✅ ${char.name} ${what} 결과를 저장했어요. 그 캐릭터를 열면 볼 수 있어요`);
    return false;
}

async function refreshPanelForChar() {
    if (!$id('panel')) return;
    const seq = ++refreshSeq; // v4.11.1: a slower earlier refresh (another character) must not fill the panel last
    if (caehSaveTimer) await saveCaehNow(); // typed just before switching: save it to its own character first
    if (seq !== refreshSeq) return;
    if (document.activeElement !== $id('custom')) $id('custom').value = recallInstruction();
    const char = getCurrentCharacter();
    $id('charname').textContent = char ? char.name : '캐릭터 없음';
    const data = await loadCharData(char);
    if (seq !== refreshSeq) return;
    if (data._failed) { // empty boxes here would be saved over the real texts later
        sourceFor = null;
        setStatus('⚠️ 저장된 자료를 읽지 못했어요. 자료는 지우지 않았어요. 새로고침한 뒤 다시 열어 주세요.');
        return;
    }
    resolveCharWorld(char).catch(() => {});
    if (!running && sourceFor?.avatar !== char?.avatar) clearRetry(); // 다시 하기 belongs to the bot that was open before
    sourceFor = char;
    renderBotKindUI(data);
    $id('urls').value = arr(data.urls).join('\n');
    $id('reftext').value = data.refText || '';
    $id('authornote').value = data.authorNote || '';
    $id('timepoint').value = data.timePoint || '';
    $id('timepast').value = data.timePast || '';
    $id('time_box').open = !!(data.timePoint || data.timePast);
    $id('caehbase').value = data.caehBase || '';
    $id('caehcaution').value = data.caehCaution || '';
    $id('anchor').value = data.anchorText || '';
    $id('anchorbind').checked = !!data.anchorBind;
    $id('sourcelang').value = SOURCE_LANG[data.sourceLang] ? data.sourceLang : 'auto';
    renderAnchorMeta(data);
    renderAnchorNote();
    renderContPick(data);
    renderContResult(data.contLast);
    updateRefCount();
    renderHistory(arr(data.history));
    const vd = await loadVoiceData(char);
    if (seq !== refreshSeq) return;
    renderVoiceForChar(vd);
    renderDoctorForChar(data);
    renderAbPanel(data);
    renderBenchNote(data);
    renderLangResults(data);
    renderAbCompare(data);
    fixReviewId = null;
    renderFixReview(data);
    renderApplyLog(data);
    dietResults = {};
    renderDietResults();
    if ($id('ref_undo')) $id('ref_undo').style.display = data.refBackup ? '' : 'none';
    const dp = document.querySelector('#bt_panel .bt-page[data-page="doctor"]');
    if (dp && dp.style.display !== 'none') refreshDietList();
    if (data.history?.length) renderResult(data.history[0], ...comparablePrev(data.history, data.history[0]));
    else $id('result').innerHTML = resultEmptyHtml();
    setStatus(char ? '' : '캐릭터와 1:1 채팅을 열면 사용할 수 있어요.');
    syncRestyle(char);
    fillBuildUI();
    tessLoad();
    renderCriteriaCard(data);
    renderActiveStrip();
    renderNextStep();
}

/** Returns null when the save failed. who = save to this character even when another one is open now (the boxes still hold their texts). */
async function saveSourceFromUI(notify, who = null) {
    const char = who || getCurrentCharacter();
    if (!char) { if (notify) btError('캐릭터 채팅을 먼저 열어주세요'); return; }
    // the boxes still show another character for a moment after switching: never save those texts to this one
    if (sourceFor?.avatar !== char.avatar) { if (notify) toastr.warning('캐릭터 자료를 아직 불러오는 중이에요. 잠시 뒤 다시 눌러 주세요'); return; }
    const ui = {
        urls: $id('urls').value.split('\n').map(x => x.trim()).filter(Boolean),
        refText: $id('reftext').value, authorNote: $id('authornote').value, timePoint: $id('timepoint').value, timePast: $id('timepast').value,
        caehBase: $id('caehbase').value, caehCaution: $id('caehcaution').value, anchorBind: $id('anchorbind').checked,
        sourceLang: $id('sourcelang').value, botKind: $id('botkind').value, rosterText: $id('roster').value,
    };
    const anchor = $id('anchor').value;
    const data = await loadCharData(char);
    const timeChanged = (data.timePoint || '') !== ui.timePoint;
    Object.assign(data, ui);
    if (data.anchorText !== anchor) { data.anchorText = anchor; data.anchorTime = anchor ? Date.now() : 0; }
    const saved = await saveCharData(char, data, { hand: ['urls', 'refText', 'authorNote', 'timePoint', 'timePast', 'caehBase', 'caehCaution', 'anchorBind', 'sourceLang', 'botKind', 'rosterText', 'anchorText', 'anchorTime'] });
    if (saved === false) {
        if (isOpenChar(char)) setStatus('⚠️ 원작 자료를 저장하지 못했어요. 쓴 글은 칸에 그대로 있으니, 창을 닫기 전에 다른 곳에 복사해 두세요.');
        return null;
    }
    if (!isOpenChar(char)) return data;
    renderActiveStrip(data);
    if (timeChanged) renderCriteriaCard(data);
    if (notify) toastr.success(`${char.name}의 원작 자료를 저장했어요`);
    return data;
}

/** Puts fetched pages or files into the character's source text. False = it could not be saved. */
async function putReference(char, chunks, append) {
    if (!chunks.length) return true;
    const joined = chunks.join('\n\n');
    if (!isOpenChar(char)) { // another character was opened meanwhile
        const data = await loadCharData(char);
        const prev = String(data.refText || '').trim();
        data.refText = append && prev ? `${prev}\n\n${joined}` : joined;
        if (await saveCharData(char, data, { hand: ['refText'] }) !== false) return true;
        setStatus(`⚠️ ${char.name}의 원작 자료를 저장하지 못했어요. 다시 넣어 주세요.`);
        return false;
    }
    const prev = $id('reftext').value.trim();
    $id('reftext').value = append && prev ? `${prev}\n\n${joined}` : joined;
    updateRefCount();
    return await saveSourceFromUI(false) !== null;
}

async function onFetchClick() {
    if (running) return;
    const char = getCurrentCharacter();
    if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
    const urls = $id('urls').value.split('\n').map(x => x.trim()).filter(Boolean);
    if (!urls.length) { toastr.warning('링크를 넣어주세요'); return; }

    running = true;
    updateRunState();
    rateLimitedHosts.clear(); // a site that said 429 earlier gets another try
    const chunks = [];
    const failed = [];
    const results = await withTimer(`📥 링크 ${urls.length}개 동시에 불러오는 중…`,
        Promise.allSettled(urls.map(url => fetchReference(url))));
    results.forEach((res, i) => {
        if (res.status === 'fulfilled') {
            chunks.push(`===== 출처: ${urls[i]} =====\n${res.value}`);
        } else {
            console.warn(LOG, 'fetch failed', urls[i], res.reason);
            failed.push(`${urls[i]}\n  → ${res.reason?.message || res.reason}`);
        }
    });
    running = false;
    updateRunState();

    if (!await putReference(char, chunks, $id('append').checked)) return;
    if (failed.length) {
        setStatus(`⚠️ ${chunks.length}개 성공, ${failed.length}개 실패:\n${failed.join('\n')}`);
        toastr.warning(`일부 링크를 불러오지 못했어요 (${failed.length}개). 아래 상태창을 확인해 주세요.`);
    } else {
        setStatus(`✅ ${chunks.length}개 링크 불러오기 완료`);
        toastr.success('원작 자료를 불러왔어요');
    }
}

function renderList(items, cls = '') {
    if (!Array.isArray(items) || !items.length) return '';
    return `<ul class="bt-list ${cls}">${items.map(x => `<li>${escapeHtml(typeof x === 'string' ? x : JSON.stringify(x))}</li>`).join('')}</ul>`;
}

const SEV_LABEL = { high: '심각', medium: '보통', low: '사소' };
const SEV_ORDER = { high: 0, medium: 1, low: 2 };
const ACTION_LABEL = { add: '추가', edit: '수정', remove: '삭제' };
const FIELD_LABEL = {
    description: 'Description', personality: 'Personality', scenario: 'Scenario', first_mes: '첫 메시지',
    mes_example: '예시 대사', lorebook: '로어북', system_prompt: '시스템 프롬프트', post_history: 'Post-History', author_note: '작가 노트', char_note: 'Character Note',
};

function sevTag(sev) {
    const k = SEV_ORDER[sev] !== undefined ? sev : 'low';
    return `<span class="bt-tag bt-sev-${k}">${SEV_LABEL[k]}</span>`;
}

function suggestionHtml(sg, i, copyCls, applyCls = '') {
    return `<article class="bt-sugg">
        <div class="bt-sugg-head">
            <span class="bt-tag">${escapeHtml(FIELD_LABEL[sg.field] || sg.field || '')}</span>
            <span class="bt-tag bt-tag-ghost">${escapeHtml(ACTION_LABEL[sg.action] || sg.action || '')}</span>
            ${funBadge(sg.fun_impact, sg.fun_note)}${contBadge(sg.continuity)}
            <span class="bt-sugg-btns">${copyBtn(copyCls, i)}${applyCls ? applyBtn(applyCls, i) : ''}</span>
        </div>
        <pre class="bt-paste">${escapeHtml(sg.text || '')}</pre>
        ${sg.reason ? `<div class="bt-prose bt-muted">${prose(sg.reason)}</div>` : ''}
        ${sg.fun_note ? `<div class="bt-fun-note ${String(sg.fun_impact).trim() === '-' ? 'down' : ''}">${ico('masks-theater')}<span>${escapeHtml(sg.fun_note)}</span></div>` : ''}
    </article>`;
}

/** One score as a big number over its bar. */
function scoreLineHtml(label, score, delta = '', sub = '') {
    return `<div class="bt-score"><span>${label} ${delta}</span><b style="color:${scoreColor(score)}">${score}<small>점</small></b><div class="bt-bar"><i style="width:${score}%;background:${scoreColor(score)}"></i></div>${sub ? `<small>${sub}</small>` : ''}</div>`;
}

function renderResult(entry, prevEntry, cmpNote = '') {
    const r = entry.result || {};
    const judged = Array.isArray(r.criteria) ? r.criteria.filter(x => x.verdict !== 'na').length : 0;
    const scopeBits = [entry.range ? `메시지 #${entry.range.from}~#${entry.range.to}만 평가` : '', entry.marksUsed ? `내 표시 반영: 좋음 ${entry.marksUsed.good} · 캐붕 ${entry.marksUsed.bad}${entry.marksUsed.dull ? ` · 노잼 ${entry.marksUsed.dull}` : ''}` : ''].filter(Boolean).join(' · ');
    const judgeNote = (Array.isArray(r.criteria) ? `<p class="bt-note bt-cmp-note">${ico('list-check')} 채점된 기준 ${judged}/${r.criteria.length}개${judged < r.criteria.length ? ' — 대화에서 확인할 기회가 없던 기준은 점수에서 빠져요' : ''}${prevEntry ? ` · ${whenText(prevEntry.time)} 결과와 같은 조건으로 비교` : ''}</p>` : '')
        + (scopeBits ? `<p class="bt-note bt-cmp-note">${ico('crosshairs')} ${escapeHtml(scopeBits)}</p>` : '');
    const cmpHtml = cmpNote ? `<p class="bt-note bt-cmp-note bt-cmp-warn">${ico('scale-unbalanced')} ${escapeHtml(cmpNote)}</p>` : '';
    const overall = Math.max(0, Math.min(100, Number(r.overall) || 0));
    const wob = r.wobble && Number.isFinite(Number(r.wobble.spread)) ? Number(r.wobble.spread) : null;
    const prevDelta = prevEntry?.result ? Math.abs(fairPair(r, prevEntry.result, 'overall').reduce((a, b) => a - b)) : null;
    const wobbleHtml = !Array.isArray(r.criteria) ? ''
        : wob !== null ? `<p class="bt-note bt-cmp-note">${ico('scale-unbalanced')} 흔들림 ±${wob}점 (두 번 채점: ${Number(r.wobble.a)}점 · ${Number(r.wobble.b)}점) · 두 번 판정이 다른 기준 ${Number(r.wobble.diff) || 0}개${prevDelta && prevDelta <= wob ? ` · 지난번과 차이 ${prevDelta}점은 흔들림 범위 안이라 진짜 차이로 보기 어려워요` : ''}</p>`
            : r.graded === 1 ? `<p class="bt-note bt-cmp-note">${ico('circle-info')} 한 번만 채점해서 흔들림을 몰라요. 설정 → 평가의 “두 번 채점하기”를 켜면 보여요.</p>` : '';
    const crit0 = Array.isArray(r.criteria) && r.criteria.length;
    const hasFun = r.fun !== undefined && r.fun !== null && r.fun !== '';
    const fun = Math.max(0, Math.min(100, Number(r.fun) || 0));
    const cmp = (key) => (prevEntry?.result ? deltaHtml(...fairPair(r, prevEntry.result, key)) : '');
    const verdict = crit0 && isStrictMethod(r.method) ? verdictLine({ char: r.parts?.char, fun: entry.mode === 'card' ? null : hasFun ? fun : null, unsure: !r.my_fun && !!r.fun_info?.unsure }) : '';

    const cats = arr(r.categories).map(cat => meterHtml(escapeHtml(r.fun_info && cat.name === CRIT_FUN_GROUP ? `${cat.name} 기준 통과율` : cat.name), cat.score, { sub: cat.comment })).join('');

    const issues = arr(r.issues).filter(x => !isStockNote(x.category, x.problem)).sort((a, b) => (SEV_ORDER[a.severity] ?? 3) - (SEV_ORDER[b.severity] ?? 3)).map(it => `
        <article class="bt-issue bt-sev-line-${SEV_ORDER[it.severity] !== undefined ? it.severity : 'low'}">
            <div class="bt-issue-head">${sevTag(it.severity)}<span class="bt-issue-cat">${escapeHtml(it.category || '')}</span></div>
            <div class="bt-prose">${prose(it.problem)}</div>
            ${it.evidence ? `<blockquote class="bt-quote">${escapeHtml(it.evidence)}</blockquote>` : ''}
            <dl class="bt-dl">
                ${it.canon ? `<dt>원작</dt><dd>${escapeHtml(it.canon)}</dd>` : ''}
                ${it.fix ? `<dt>수정</dt><dd class="bt-accent-text">${escapeHtml(it.fix)}</dd>` : ''}
            </dl>
        </article>`).join('');

    const crit = crit0;
    const sugg = crit ? '' : arr(r.card_suggestions).map((sg, i) => suggestionHtml(sg, i, 'bt-copy', 'bt-res-apply')).join('');
    const when = whenText(entry.time);
    const capA = crit ? '총점' : '원작 일치도';
    const capB = crit ? '재미' : '재미·몰입';
    const critParts = crit ? criteriaResultHtml(entry, prevEntry) : null;

    $id('result').innerHTML = `
        ${crit ? `<section class="bt-card bt-report">
            <p class="bt-report-when">${entry.mode === 'card' ? '카드만 평가' : '대화 평가'}, ${escapeHtml(when)}</p>
            <h3>${escapeHtml(verdict || '평가 결과')}</h3>
            <div class="bt-report-scores">
                ${scoreLineHtml('총점', overall, cmp('overall'))}
                ${hasFun ? scoreLineHtml(r.my_fun ? '내 재미 점수' : '재미', fun, cmp('fun'), r.my_fun ? `AI는 ${scoreText(r.ai?.fun)}` : r.fun_info?.unsure ? '아직 확실하지 않아요' : '') : ''}
            </div>
            ${critParts.strip}
            ${r.fun_read?.weak && !(r.my_fun && fun >= FUN_GOOD) ? `<p class="bt-report-line">${ico('thumbs-down')}<span>${escapeHtml(r.fun_read.weak)}</span></p>` : ''}${r.fun_read?.strong && !(r.my_fun && fun < FUN_LOW) ? `<p class="bt-report-line">${ico('thumbs-up')}<span>${escapeHtml(r.fun_read.strong)}</span></p>` : ''}
            ${r.summary ? `<div class="bt-prose bt-report-sum">${prose(r.summary)}</div>` : ''}
        </section>` : hasFun ? `<section class="bt-card bt-hero bt-hero-dual">
            <div class="bt-hero-pair">
                <div class="bt-hero-cell">${ringHtml(overall, 'md')}<span class="bt-hero-caption">${capA} ${cmp('overall')}</span></div>
                <div class="bt-hero-cell">${ringHtml(fun, 'md')}<span class="bt-hero-caption">${r.my_fun ? '내 재미 점수' : capB} ${cmp('fun')}</span>${r.my_fun ? `<small class="bt-note">AI는 ${scoreText(r.ai?.fun)}</small>` : r.fun_info?.unsure ? '<small class="bt-note">아직 모름</small>' : ''}</div>
            </div>
            <div class="bt-hero-meta bt-hero-meta-center">
                <span class="bt-eyebrow">${entry.mode === 'card' ? '카드만 평가' : '대화 평가'}</span>
                <h3>평가 결과</h3>
                <div class="bt-hero-sub"><span>${escapeHtml(when)}</span></div>
            </div>
        </section>` : `<section class="bt-card bt-hero">
            ${ringHtml(overall)}
            <div class="bt-hero-meta">
                <span class="bt-eyebrow">${entry.mode === 'card' ? '카드만 평가' : '대화 평가'}</span>
                <h3>${capA}</h3>
                <div class="bt-hero-sub">${cmp('overall')}<span>${escapeHtml(when)}</span></div>
            </div>
        </section>`}
        ${strictScoreNotes(entry, true)}${critParts ? critParts.head : ''}
        ${crit ? '' : `${cmpHtml}${judgeNote}`}
        ${r.summary && !crit ? `<section class="bt-card bt-summary">${ico('quote-left')}<div class="bt-prose">${prose(r.summary)}</div></section>` : ''}
        ${entry.nsfwUsed ? `<section class="bt-card bt-nsfw-eval-info">
            <div class="bt-nsfw-eval-head">${ico('sparkles')}<span>NSFW 프로필 반영</span></div>
            ${entry.nsfwConfidence ? `<div class="bt-nsfw-conf bt-conf-row-${escapeHtml(entry.nsfwConfidence)}">${ico('gauge-high')}<span class="bt-nsfw-conf-label">신뢰도</span>${confTag(entry.nsfwConfidence)}${entry.nsfwConfidenceNote ? `<small>${escapeHtml(entry.nsfwConfidenceNote)}</small>` : ''}</div>` : ''}
            ${entry.nsfwRequest ? `<div class="bt-nsfw-eval-req">${ico('quote-left')}<div><span class="bt-sub-label">NSFW 요청사항</span><p>${escapeHtml(truncate(entry.nsfwRequest, 300))}</p></div></div>` : ''}
        </section>` : ''}
        ${critParts ? critParts.tail : ''}${crit ? funReadHtml(entry) : ''}
        ${cats ? foldCard('chart-simple', crit ? '묶음별 점수' : '항목별 점수', '', `<div class="bt-meters">${cats}</div>`) : ''}
        ${arr(r.per_character).length ? `<section class="bt-card">${cardHead('', '캐릭터별')}<div class="bt-meters">${arr(r.per_character).map(c => meterHtml(escapeHtml(c.name || ''), c.score ?? null, { sub: c.comment })).join('')}</div></section>` : ''}
        ${arr(r.strengths).length ? foldCard('check', '잘 된 점', `${arr(r.strengths).length}개`, renderList(arr(r.strengths), 'bt-list-check')) : ''}
        ${issues && !crit ? `<section class="bt-card">${cardHead('', '수정이 필요한 점')}<div class="bt-stack">${issues}</div></section>` : ''}
        ${sugg ? `<section class="bt-card">${cardHead('', '카드 수정 제안', '복사해서 캐릭터 카드에 붙여넣으세요.')}<div class="bt-stack">${sugg}</div></section>` : ''}
        ${arr(r.missing_info).length ? foldCard('book-open', '카드에 빠진 원작 정보', `${arr(r.missing_info).length}개`, `${renderList(arr(r.missing_info))}<div class="bt-actions"><button type="button" id="bt_missing_put" class="bt-btn">${ico('file-import')}<span>카드에 넣을 문장 만들기</span></button></div><p class="bt-note">AI를 1번 불러요. 넣기 전에 전부 보여 주고, 필요 없는 것은 뺄 수 있어요.</p>`) : ''}
        ${myFunHtml(entry)}
        ${crit ? `<details class="bt-card bt-fold-card bt-scorenotes"><summary>${ico('calculator')}<span>점수를 어떻게 냈나</span>${ico('chevron-down')}</summary>${strictScoreNotes(entry, false)}${cmpHtml}${judgeNote}${wobbleHtml}</details>` : ''}
        <div class="bt-actions bt-actions-end"><button type="button" id="bt_copyall" class="bt-btn">${ico('clipboard')}<span>결과 전체 복사</span></button></div>`;

    const el = $id('result');
    if (crit) bindCriteriaResult(el, r, entry.time);
    bindMyFun(entry);
    el.querySelectorAll('.bt-copy').forEach(btn => btn.addEventListener('click', () => {
        copyText(arr(r.card_suggestions)[Number(btn.dataset.idx)]?.text || '');
    }));
    el.querySelectorAll('.bt-res-apply').forEach(btn => btn.addEventListener('click', () => {
        const sg = arr(r.card_suggestions)[Number(btn.dataset.idx)];
        if (sg) openApplyDialog({ field: sg.field, text: sg.text || '', reason: sg.reason || '', target: arr(r.criteria).find(x => x.id === sg.crit) });
    }));
    $id('missing_put')?.addEventListener('click', () => openFixPlan(arr(r.missing_info).map((x, i) => ({ id: `m${i + 1}`, text: String(x), cause: 'The card does not say this yet. Add it where it fits, short, only as far as it changes a scene.' }))));
    $id('copyall').addEventListener('click', () => copyText(resultToMarkdown(entry)));
    renderNextStep();
}

function renderRawResult(raw, where = 'result') {
    const html = `<section class="bt-card bt-card-warn">
        ${cardHead('Format error', '결과를 표로 만들지 못했어요', 'AI가 정해진 형식으로 쓰지 못해서 원문을 그대로 보여드려요.<br>한 번 더 누르면 대부분 정상으로 나와요. 계속 이러면 설정에서 평가용 연결을 바꿔보세요.')}
        <pre class="bt-paste">${escapeHtml(raw)}</pre>
    </section>`;
    if (where === 'voice') {
        $id('voice_result').innerHTML = html;
        switchTab('voice');
        scrollPanelTo($id('voice_result'));
    } else {
        $id('result').innerHTML = html;
        switchTab('result');
    }
}

function resultToMarkdown(entry) {
    const r = { ...entry.result };
    for (const k of ['criteria', 'other', 'categories', 'strengths', 'issues', 'card_suggestions', 'missing_info']) r[k] = arr(r[k]); // the AI sometimes answers with one sentence where a list belongs
    const lines = [`# ${r.criteria?.length ? '총점' : '원작 일치도'} ${scoreText(r.overall)}`, '', ...(r.fun !== undefined && r.fun !== null ? [`- 재미 ${scoreText(r.fun)}${r.my_fun ? ` (내가 매김, AI는 ${scoreText(r.ai?.fun)})${r.my_fun.note ? ` · ${r.my_fun.note}` : ''}` : ''}`, ''] : []), r.summary || '', ''];
    if (entry.nsfwUsed) {
        lines.push('## NSFW 프로필 반영');
        if (entry.nsfwConfidence) lines.push(`- 신뢰도: ${CONF_LABEL[entry.nsfwConfidence] || entry.nsfwConfidence}${entry.nsfwConfidenceNote ? ` · ${entry.nsfwConfidenceNote}` : ''}`);
        if (entry.nsfwRequest) lines.push(`- 요청사항: ${entry.nsfwRequest}`);
        lines.push('');
    }
    if (r.criteria?.length) {
        lines.push('## 기준표 결과');
        r.criteria.forEach(c => lines.push(`- [${CRIT_VERDICT[c.verdict]?.label || c.verdict}] ${c.text}${c.evidence ? `\n  - 근거: ${c.evidence}` : ''}${c.cause ? `\n  - 원인: ${c.cause}` : ''}${c.fix_paste ? `\n  - 고칠 문장 (${c.fix_where}): ${c.fix_paste}` : ''}`));
        lines.push('');
    }
    if (r.other?.length) {
        lines.push('## 기준표 밖에서 찾은 문제');
        r.other.forEach(x => lines.push(`- ${x.text}\n  - 근거: ${x.evidence}${x.fix_paste ? `\n  - 고칠 문장 (${x.fix_where}): ${x.fix_paste}` : ''}`));
        lines.push('');
    }
    if (r.categories?.length) {
        lines.push('## 항목별 점수');
        r.categories.forEach(c => lines.push(`- ${c.name}: ${scoreText(c.score)} — ${c.comment || ''}`));
        lines.push('');
    }
    if (r.strengths?.length) { lines.push('## 잘 된 점'); r.strengths.forEach(x => lines.push(`- ${x}`)); lines.push(''); }
    if (r.issues?.length) {
        lines.push('## 수정이 필요한 점');
        r.issues.forEach(i => lines.push(`- [${i.severity}] ${i.category}: ${i.problem}${i.evidence ? `\n  - 근거: ${i.evidence}` : ''}${i.canon ? `\n  - 원작: ${i.canon}` : ''}${i.fix ? `\n  - 수정: ${i.fix}` : ''}`));
        lines.push('');
    }
    if (r.card_suggestions?.length) {
        lines.push('## 카드 수정 제안');
        r.card_suggestions.forEach(s => lines.push(`- (${s.field} / ${s.action}) ${s.text}${s.reason ? `\n  - 이유: ${s.reason}` : ''}`));
        lines.push('');
    }
    if (r.missing_info?.length) { lines.push('## 카드에 빠진 원작 정보'); r.missing_info.forEach(x => lines.push(`- ${x}`)); }
    return lines.join('\n');
}

async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        toastr.success('복사했어요');
    } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        toastr.success('복사했어요');
    }
}

const HIST_PAGE = 20;

/** What is left of an old result: scores and the summary. */
function renderSlimResult(h) {
    const r = h.result || {};
    $id('result').innerHTML = `<section class="bt-card bt-report">
        <p class="bt-report-when">${h.mode === 'card' ? '카드만 평가' : '대화 평가'}, ${escapeHtml(whenText(h.time))}</p>
        <h3>예전 평가 기록</h3>
        <div class="bt-report-scores">${scoreLineHtml(h.n ? '총점' : '원작 일치도', Math.max(0, Math.min(100, Number(r.overall) || 0)), '')}${r.fun !== null && r.fun !== undefined && r.fun !== '' ? scoreLineHtml('재미', Math.max(0, Math.min(100, Number(r.fun) || 0)), '', '') : ''}</div>
        ${h.n ? `<p class="bt-note">통과 ${h.n.pass}개 · 부분 ${h.n.partial}개 · 실패 ${h.n.fail}개</p>` : ''}
        ${r.summary ? `<div class="bt-prose">${prose(r.summary)}</div>` : ''}
        <p class="bt-note">최근 ${HIST_FULL}개보다 오래된 기록은 점수와 요약만 남아요.</p>
      </section>`;
}

function renderHistory(history, shown = HIST_PAGE) {
    const el = $id('history');
    if (!el) return;
    if (!history.length) { el.innerHTML = `<p class="bt-note">기록이 없어요.</p>`; return; }
    // results measured with the same test messages get the same 대본 number — only those compare fairly
    const keys = [...new Set([...history].reverse().filter(h => h.mode === 'chat' && h.scriptKey).map(h => h.scriptKey))];
    el.innerHTML = `<p class="bt-note">같은 <b>대본</b> 번호끼리만 점수를 비교할 수 있어요. 대화가 다르면 같은 카드도 점수가 10점 넘게 흔들려요.</p>` + history.slice(0, shown).map((h, i) => {
        const sc = Number(h.result?.overall) || 0;
        const k = h.mode === 'chat' && h.scriptKey ? keys.indexOf(h.scriptKey) + 1 : 0;
        return `<button type="button" class="bt-hist-item" data-idx="${i}">
            <span class="bt-hist-score" style="color:${scoreColor(sc)}">${sc}<small>점</small></span>
            <span class="bt-hist-date">${escapeHtml(whenText(h.time))}</span>
            <span class="bt-tag bt-tag-ghost">${h.mode === 'card' ? '카드' : k ? `대본 ${k}` : '대화'}</span>${h.lang && TEST_LANGS[h.lang] ? `<span class="bt-tag bt-tag-ghost">${TEST_LANGS[h.lang].label}</span>` : ''}${h.old || (h.result?.criteria && !isStrictMethod(h.result.method)) ? '<span class="bt-tag bt-tag-ghost">예전 채점</span>' : ''}
        </button>`;
    }).join('') + (history.length > shown ? `<div class="bt-actions"><button type="button" class="bt-btn bt-btn-sm" id="bt_hist_more">${ico('clock-rotate-left')}<span>예전 기록 ${history.length - shown}개 더 보기</span></button></div>` : '');
    $id('hist_more')?.addEventListener('click', () => renderHistory(history, history.length));
    el.querySelectorAll('.bt-hist-item').forEach(item => item.addEventListener('click', () => {
        const i = Number(item.dataset.idx);
        if (history[i].slim) renderSlimResult(history[i]);
        else renderResult(history[i], ...comparablePrev(history, history[i]));
        scrollPanelTo($id('result'));
    }));
}

function resetPanel() {
    getSettings().panelPos = null;
    getSettings().panelWidth = null;
    getSettings().panelHeight = null;
    saveSettings();
    resetPageScroll();
    togglePanel(true);
    applyPanelPos();
    const body = $id('body');
    if (body) body.scrollTop = 0;
    toastr.info('봇 테스터 패널 위치를 초기화했어요');
}

function togglePanel(force) {
    buildPanel();
    const panel = $id('panel');
    const show = force ?? panel.style.display === 'none';
    panel.style.display = show ? '' : 'none';
    if (show) {
        panel.classList.remove('bt-min');
        applyScheme();
        resetPageScroll();
        applyPanelPos();
        refreshPanelForChar();
    }
}

function addMenuButton() {
    const menu = document.getElementById('extensionsMenu');
    if (!menu || document.getElementById('bt_menu_button')) return;
    menu.insertAdjacentHTML('beforeend', `
        <div id="bt_menu_button" class="list-group-item flex-container flexGap5">
            <div class="fa-solid fa-flask-vial extensionsMenuExtensionButton"></div>
            봇 테스터
        </div>`);
    document.getElementById('bt_menu_button').addEventListener('click', () => togglePanel(true));
}

function addSettingsDrawer() {
    const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!host || document.getElementById('bt_settings_drawer')) return;
    host.insertAdjacentHTML('beforeend', `
    <div id="bt_settings_drawer" class="extension_settings">
        <div class="inline-drawer">
            <div class="inline-drawer-toggle inline-drawer-header">
                <b>🧪 봇 테스터</b>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
            </div>
            <div class="inline-drawer-content">
                <p>요술봉(🪄) 메뉴의 <b>봇 테스터</b> 또는 <code>/bottest</code> 로 패널을 열 수 있어요.</p>
                <div class="flex-container">
                    <div id="bt_open_from_settings" class="menu_button"><i class="fa-solid fa-flask-vial"></i> 패널 열기</div>
                    <div id="bt_reset_from_settings" class="menu_button"><i class="fa-solid fa-arrows-to-dot"></i> 패널 위치·크기 초기화</div>
                </div>
            </div>
        </div>
    </div>`);
    document.getElementById('bt_open_from_settings').addEventListener('click', () => togglePanel(true));
    document.getElementById('bt_reset_from_settings').addEventListener('click', resetPanel);
}

function registerCommands() {
    const { SlashCommandParser, SlashCommand, SlashCommandNamedArgument, ARGUMENT_TYPE } = ctx();
    if (!SlashCommandParser || !SlashCommand) return;

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'bottest',
        callback: async () => { togglePanel(true); return ''; },
        helpString: '봇 테스터 패널을 엽니다.',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'bottest-doctor',
        callback: async (args) => {
            togglePanel(true);
            switchTab('doctor');
            const mode = String(args?.mode || 'card');
            if (mode === 'chat') await runChatDoctor();
            else if (mode === 'tokens') await runDoctorLocal(false);
            else await runCardDoctor();
            return '';
        },
        namedArgumentList: [
            SlashCommandNamedArgument.fromProps({
                name: 'mode',
                description: 'tokens = 토큰·구조 검사, card = 모델별 적합도, chat = 롤플 채팅 아쉬운 점',
                typeList: [ARGUMENT_TYPE.STRING],
                enumList: ['tokens', 'card', 'chat'],
                isRequired: false,
            }),
        ],
        helpString: '카드 진단: 토큰 과다, 금지문 과다, GPT·Claude·Gemini 적합도, 롤플 채팅의 아쉬운 점. 예: /bottest-doctor mode=chat',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'bottest-diet',
        callback: async () => { togglePanel(true); switchTab('doctor'); await refreshDietList(); scrollPanelTo($id('diet_card')); return ''; },
        helpString: '토큰 다이어트: 카드·로어북을 캐릭터성은 살리고 길이만 줄여요.',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'bottest-rescue',
        callback: async () => { togglePanel(true); switchTab('doctor'); await renderRescue(); scrollPanelTo($id('rescue_card')); return ''; },
        helpString: '캐붕 응급처치: 봇 테스터가 이 채팅에 넣은 것과 카드에서 바꾼 것을 보고 되돌려요.',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'bottest-nsfw',
        callback: async () => { togglePanel(true); switchTab('voice'); scrollPanelTo($id('nsfw_card')); await runNsfwProfile(); return ''; },
        helpString: 'NSFW 프로필 만들기 (캐릭터의 친밀한 장면 설정을 정리해요).',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'bottest-reset',
        callback: async () => { resetPanel(); return ''; },
        helpString: '봇 테스터 패널이 화면 밖으로 나가거나 안 움직일 때 위치를 초기화합니다.',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'bottest-close',
        callback: async () => { togglePanel(false); resetPageScroll(); return ''; },
        helpString: '봇 테스터 패널을 닫습니다.',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'bottest-run',
        callback: async (args) => { togglePanel(true); await runTest(args?.turns); return ''; },
        namedArgumentList: [
            SlashCommandNamedArgument.fromProps({
                name: 'turns',
                description: '테스트 턴 수',
                typeList: [ARGUMENT_TYPE.NUMBER],
                isRequired: false,
            }),
        ],
        helpString: 'AI가 유저 역할로 테스트 메시지를 보내고 (설정에 따라) 끝나면 평가합니다. 예: /bottest-run turns=8',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'bottest-voice',
        callback: async (args) => {
            togglePanel(true);
            switchTab('voice');
            const key = { jako: 'ja_ko', ja_ko: 'ja_ko', zhko: 'zh_ko', zh_ko: 'zh_ko', zh: 'zh_ko', koen: 'ko_en', ko_en: 'ko_en', en: 'en_us_gb', en_us_gb: 'en_us_gb' }[String(args?.set || 'ja_ko').toLowerCase()] || 'ja_ko';
            await runVoiceCheck(key);
            return '';
        },
        namedArgumentList: [
            SlashCommandNamedArgument.fromProps({
                name: 'set',
                description: 'ja_ko = 일본어·한국어, zh_ko = 중국어·한국어, ko_en = 한국어·영어, en = 미국식·영국식 영어',
                typeList: [ARGUMENT_TYPE.STRING],
                enumList: ['ja_ko', 'zh_ko', 'ko_en', 'en'],
                isRequired: false,
            }),
        ],
        helpString: '언어 짝별 말투·성격 검증. 예: /bottest-voice set=en (프로필이 없으면 먼저 만듭니다)',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'bottest-eval',
        callback: async (args) => {
            togglePanel(true);
            const range = args?.from !== undefined || args?.to !== undefined ? { from: args?.from ?? '', to: args?.to ?? '' } : null;
            await runEvaluation({ useChat: String(args?.mode || 'chat') !== 'card', range });
            return '';
        },
        namedArgumentList: [
            SlashCommandNamedArgument.fromProps({ name: 'from', description: '평가 시작 메시지 번호 (#번호)', typeList: [ARGUMENT_TYPE.NUMBER], isRequired: false }),
            SlashCommandNamedArgument.fromProps({ name: 'to', description: '평가 끝 메시지 번호 (#번호)', typeList: [ARGUMENT_TYPE.NUMBER], isRequired: false }),
            SlashCommandNamedArgument.fromProps({
                name: 'mode',
                description: 'chat = 현재 채팅 평가, card = 카드만 평가',
                typeList: [ARGUMENT_TYPE.STRING],
                enumList: ['chat', 'card'],
                isRequired: false,
            }),
        ],
        helpString: '원작 자료와 비교해서 원작 일치도(%)와 피드백을 보여줍니다.',
    }));
}

