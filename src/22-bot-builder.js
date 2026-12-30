// ---------------------------------------------------------------------------
// 봇 만들기 (v3.5, v4.14.0): write the Description from the collected material, in a FORMAT the creator
// picks — a built-in format, one they saved, or a bot from their list. Content never comes from the format.
// v4.14.0: the material is first turned into a fact sheet (reused while it stays the same).
// v4.15.0: the sheet tags every line (원작/공식/팬덤/추측, AI가 앎) and the creator checks it before writing;
// 검수하기 reviews it only when asked.
// v4.17.0: AI knowledge as a source, 캐해 방향 (22-caeh-direction.js), lorebook as its own step (22-lore-builder.js).
// Only the Description (and lorebook entries) — never greetings, example dialogue or advanced definitions.
// ---------------------------------------------------------------------------

const BUILD_LENS = { ref: '틀과 비슷하게', short: '더 짧게 (약 0.6배)', long: '더 길게 (약 1.5배)' };
const BUILD_SOURCES = [
    ['ref', '원작 자료'], ['know', 'AI가 아는 원작'], ['memo', '일부러 다르게 한 설정'], ['caeh', '캐해 방향'], ['voice', '말투 프로필'], ['cur', '지금 Description 살리기'],
];
let buildResult = null; // the draft on screen, one of buildDrafts
// v4.40.0: writing again adds a draft beside the others instead of replacing the only one
const DRAFTS_MAX = 5;
let buildDrafts = [];
let buildProgress = null; // { title, steps, step, start, btn, timer } while a 봇 만들기 job runs (v4.14.1, v4.15.0)

/** Full character object (SillyTavern may only hold a shallow copy until the character is opened). */
async function fullCharacter(avatar) {
    const local = (ctx().characters || []).find(x => x?.avatar === avatar);
    if (local && !local.shallow && (local.description ?? local.data?.description) !== undefined) return local;
    try {
        const res = await fetch('/api/characters/get', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ avatar_url: avatar }) });
        if (res.ok) return await res.json();
    } catch (e) { console.warn(LOG, 'reference character fetch failed', e); }
    return local || null;
}

/**
 * Main language of a text. Latin letters count as words (~4 letters), so an English card with Korean names or a
 * Japanese name in parentheses stays English (v4.18.0).
 */
function textLanguage(text) {
    const count = (re) => (String(text || '').match(re) || []).length;
    const kana = count(/[ぁ-ゟ゠-ヿ]/g);
    const han = count(/[㐀-鿿]/g);
    const n = { 한국어: count(/[가-힣]/g), 일본어: kana ? kana + han : 0, 중국어: kana > han / 10 ? 0 : han, 영어: count(/[A-Za-z]/g) / 4 };
    return Object.entries(n).sort((a, b) => b[1] - a[1])[0][0];
}

function describeFormat(text) {
    const t = String(text || '');
    const lines = t.split('\n').filter(l => l.trim());
    const tags = [];
    if (/^\s*#{1,4}\s/m.test(t)) tags.push('# 제목');
    if (/^\s*\[[^\]\n]{2,40}\]\s*$/m.test(t) || /^\s*\[[^\]\n]{2,40}:/m.test(t)) tags.push('[대괄호] 구역');
    if (/\+\s*"[^"]+"/.test(t) || /\w+\("[^"]+"/.test(t)) tags.push('W++ 표기');
    if (/^\s*<[a-z_]+>/mi.test(t)) tags.push('<태그>');
    if (/^\s*[-*•]\s/m.test(t)) tags.push('목록');
    if (/^\s*[\w가-힣 ]{1,20}:\s/m.test(t)) tags.push('항목: 값');
    const longParas = lines.filter(l => l.length > 140).length;
    if (longParas >= 2) tags.push('문단');
    const lang = textLanguage(t);
    return { tags, lang, lines: lines.length };
}

function buildCardHtml() {
    const must = Object.entries(BUILD_MUST).map(([k, m]) => `<label class="bt-fixcheck"><input type="checkbox" value="${k}"><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span><span>${m.label}</span></label>`).join('');
    return `
      ${buildStepsHtml()}
      <section class="bt-card" id="bt_build_card">
        ${cardHead('Build', 'Description 만들기')}
        ${field('작품·판본', '<input id="bt_build_work" class="bt-input" type="text" maxlength="120" placeholder="예) 작품 이름 (원작 만화 / 애니 / 영화판)">')}
        ${field('캐릭터 언어', `<select id="bt_sourcelang" class="bt-input">${Object.entries(SOURCE_LANG).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>`, '이름·고유명사를 쓸 언어 · 고칠 문장에도 써요')}
        <p class="bt-note">설명은 항상 영어로 써요. 한국어가 아닌 이름은 처음 나올 때만 한국어를 괄호로 붙여요. 예) John Smith(존 스미스)</p>
        ${field('틀', `<input id="bt_build_filter" class="bt-input bt-build-filter" type="search" placeholder="내 봇 이름으로 찾기">
            <select id="bt_build_ref" class="bt-input"></select>`, '형식만 따라 해요')}
        <div id="bt_build_refinfo" class="bt-build-refinfo"></div>
        <details class="bt-disclosure" id="bt_build_more"><summary><span>세부 설정</span><small id="bt_build_moresum"></small>${ico('chevron-down')}</summary>
          <div class="bt-field"><span class="bt-field-label">넣을 자료</span>
            <div class="bt-build-sources" id="bt_build_sources">${BUILD_SOURCES.map(([k, l]) => `<label class="bt-fixcheck"><input type="checkbox" value="${k}"><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span><span>${l} <small class="bt-build-src-n" data-k="${k}"></small></span></label>`).join('')}</div>
          </div>
          <div class="bt-field"><span class="bt-field-label">꼭 넣을 구역</span>
            <div class="bt-build-sources" id="bt_build_must">${must}<label class="bt-fixcheck"><input type="checkbox" id="bt_build_lore"><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span><span>로어북으로 나누기 <small>조연·장소·용어는 Description에서 빼요</small></span></label><label class="bt-fixcheck" id="bt_build_nsfwwrap"><input type="checkbox" id="bt_build_nsfw"><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span><span>NSFW 구역 <small id="bt_build_nsfwnote"></small></span></label></div>
          </div>
          ${field('길이', `<select id="bt_build_len" class="bt-input">${Object.entries(BUILD_LENS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>`, '기본 틀이면 보통')}
          ${field('추가 요청', '<textarea id="bt_build_req" class="bt-input" rows="2" placeholder="예) 말투 부분을 자세히 / 현대 AU 기준으로 / 외모는 짧게"></textarea>', '선택')}
          <p class="bt-note">{{user}} 이야기는 여기나 캐해 방향에 직접 적었을 때만 써요.</p>
          <details class="bt-disclosure bt-disclosure-sm" id="bt_build_mywrap"><summary><span>내 틀 저장하기</span>${ico('chevron-down')}</summary>
            <div class="bt-stack">
              <input id="bt_build_myname" class="bt-input" type="text" maxlength="40" placeholder="틀 이름 (예: 내 규칙형)">
              <textarea id="bt_build_mytext" class="bt-input" rows="5" placeholder="마음에 드는 Description을 통째로 붙여넣어요. 형식(제목·순서·표기법·문장 길이)만 따라 하고 내용은 쓰지 않아요."></textarea>
              <div class="bt-actions bt-actions-end"><button type="button" id="bt_build_mysave" class="bt-btn bt-btn-sm">${ico('floppy-disk')}<span>틀 저장</span></button></div>
              <p class="bt-note">이 브라우저의 설정에만 저장돼요. 카드나 저장소로는 안 가요.</p>
            </div>
          </details>
        </details>
        <details class="bt-disclosure"><summary><span>어떻게 만들어지나요?</span>${ico('chevron-down')}</summary>
          <ol class="bt-howto">
            <li><b>사실표</b>가 나와요. 틀린 줄을 고치고 넣을 줄만 체크해요.</li>
            <li><b>캐해</b>나 <b>어울리는 답장</b>을 골라요. 안 골라도 되지만, 고르면 더 원하는 대로 나와요.</li>
            <li><b>Description</b>을 써요. 내용은 체크한 사실에서만 가져오고, 글은 영어예요. 이름·고유명사는 <b>캐릭터 언어</b>에서 고른 말로 쓰고, 따옴표 속 대사는 채팅에서 쓰는 말로 남아요.</li>
            <li>원하면 장면 시험이나 검수를 하고, <b>로어북</b>까지 이어서 만들어요.</li>
          </ol>
          <p class="bt-note">캐해부터는 단계마다 AI를 1번쯤 불러요(장면 시험은 4번 이상). 첫 메시지·예시 대화·고급 정의는 만들지 않아요. 카드에 넣기 전 Description은 백업돼서 <b>도구 → 적용 기록</b>에서 되돌릴 수 있어요.</p>
        </details>
        <div class="bt-actions">
          <button type="button" id="bt_build_run" class="bt-btn bt-btn-primary bt-btn-wide">${ico('list-check')}<span>Description 만들기 시작</span></button>
        </div>
        <p class="bt-note bt-under" id="bt_build_calls"></p>
      </section>
      <div id="bt_build_facts" class="bt-result"></div>
      <div id="bt_build_dir" class="bt-result"></div>
      <div id="bt_build_picks" class="bt-result"></div>
      <div id="bt_build_result" class="bt-result"></div>
      ${loreMakerHtml()}`;
}

async function renderBuildRef() {
    const sel = $id('build_ref');
    const info = $id('build_refinfo');
    if (!sel || !info) return;
    const v = sel.value;
    const k = buildRefKind(v);
    if (k.kind === 'tpl') {
        const t = BUILD_TEMPLATES[k.id];
        info.innerHTML = `<p class="bt-note">${escapeHtml(t.hint)}</p>`;
        return;
    }
    if (k.kind === 'my') {
        const t = myTemplates().find(x => x.id === k.id);
        if (!t) { info.innerHTML = `<p class="bt-apply-warn">${ico('triangle-exclamation')} 저장한 틀을 찾을 수 없어요. 다른 틀을 골라 주세요.</p>`; return; }
        const f = describeFormat(t.text);
        info.innerHTML = `
            <div class="bt-build-reftags"><span class="bt-tag">${t.text.length.toLocaleString()}자</span><span class="bt-tag">${f.lang}</span>${f.tags.map(x => `<span class="bt-tag">${escapeHtml(x)}</span>`).join('')}</div>
            <details class="bt-disclosure bt-disclosure-sm"><summary><span>틀 내용 보기</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(truncate(t.text, 4000))}</pre></details>
            <div class="bt-actions bt-actions-end"><button type="button" id="bt_build_mydel" class="bt-btn bt-btn-sm bt-btn-danger">${ico('trash')}<span>이 틀 지우기</span></button></div>`;
        $id('build_mydel')?.addEventListener('click', () => deleteMyTemplate(k.id));
        return;
    }
    info.innerHTML = `<p class="bt-note">${ico('spinner')} 불러오는 중…</p>`;
    const ref = await fullCharacter(v);
    if (sel.value !== v) return;
    const desc = String(ref?.description ?? ref?.data?.description ?? '');
    if (!desc.trim()) { info.innerHTML = `<p class="bt-apply-warn">${ico('triangle-exclamation')} 이 봇은 Description이 비어 있어요. 다른 틀을 골라 주세요.</p>`; return; }
    const tok = await countTokens(desc).catch(() => 0);
    if (sel.value !== v) return;
    const f = describeFormat(desc);
    info.innerHTML = `
        <div class="bt-build-reftags"><span class="bt-tag">${tok ? `${tok.toLocaleString()} 토큰` : `${desc.length.toLocaleString()}자`}</span><span class="bt-tag">${f.lang}</span>${f.tags.map(x => `<span class="bt-tag">${escapeHtml(x)}</span>`).join('')}</div>
        <details class="bt-disclosure bt-disclosure-sm"><summary><span>참고 봇 Description 보기</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(truncate(desc, 4000))}</pre></details>`;
}

function fillBuildRefOptions() {
    const sel = $id('build_ref');
    if (!sel) return;
    const s = getSettings();
    const char = getCurrentCharacter();
    const q = ($id('build_filter')?.value || '').trim().toLowerCase();
    const bots = (ctx().characters || []).filter(x => x && x.avatar && x.avatar !== char?.avatar)
        .filter(x => !q || String(x.name || '').toLowerCase().includes(q))
        .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko'));
    const mine = myTemplates();
    const keep = sel.value || s.buildRef || 'tpl:profile';
    sel.innerHTML = `<optgroup label="기본 틀">${Object.entries(BUILD_TEMPLATES).map(([k, t]) => `<option value="tpl:${k}">${escapeHtml(t.label)}</option>`).join('')}</optgroup>
        ${mine.length ? `<optgroup label="내 틀">${mine.map(t => `<option value="my:${escapeHtml(t.id)}">${escapeHtml(t.name)}</option>`).join('')}</optgroup>` : ''}
        ${bots.length ? `<optgroup label="내 봇의 Description">${bots.map(x => `<option value="${escapeHtml(x.avatar)}">${escapeHtml(x.name)}</option>`).join('')}</optgroup>` : ''}`;
    const values = [...sel.options].map(o => o.value);
    const want = keep === '' ? 'tpl:profile' : keep;
    if ($id('build_filter')) $id('build_filter').hidden = !q && bots.length < 8; // a short list needs no search
    if (q && bots.length && !values.includes(want)) sel.value = bots[0].avatar;
    else sel.value = values.includes(want) ? want : 'tpl:profile';
}

async function saveMyTemplate() {
    const name = ($id('build_myname')?.value || '').trim();
    const text = ($id('build_mytext')?.value || '').trim();
    if (!text) { toastr.warning('틀로 쓸 Description을 붙여넣어 주세요'); return; }
    if (text.length < 80) { toastr.warning('틀이 너무 짧아요. Description을 통째로 붙여넣어 주세요'); return; }
    const s = getSettings();
    const list = arr(s.buildTemplates);
    if (list.length >= 20) { toastr.warning('내 틀은 20개까지 저장할 수 있어요. 안 쓰는 틀을 지워 주세요'); return; }
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    list.push({ id, name: name || `내 틀 ${list.length + 1}`, text: truncate(text, 20000) });
    s.buildTemplates = list;
    s.buildRef = `my:${id}`;
    saveSettings();
    $id('build_myname').value = '';
    $id('build_mytext').value = '';
    $id('build_mywrap').open = false;
    fillBuildRefOptions();
    $id('build_ref').value = `my:${id}`; // the list keeps the old pick otherwise
    renderBuildRef();
    toastr.success('틀을 저장했어요');
}

async function deleteMyTemplate(id) {
    const t = myTemplates().find(x => x.id === id);
    if (!t) return;
    const c = ctx();
    if (c.callGenericPopup) {
        const r = await c.callGenericPopup(`"${escapeHtml(t.name)}" 틀을 지울까요? 되돌릴 수 없어요.`, c.POPUP_TYPE.CONFIRM);
        if (r !== c.POPUP_RESULT.AFFIRMATIVE && r !== true && r !== 1) return;
    }
    const s = getSettings();
    s.buildTemplates = arr(s.buildTemplates).filter(x => x?.id !== id);
    if (s.buildRef === `my:${id}`) s.buildRef = 'tpl:profile';
    saveSettings();
    fillBuildRefOptions();
    renderBuildRef();
    toastr.info('틀을 지웠어요');
}

function fillBuildMust() {
    const s = getSettings();
    const must = pickedMust();
    document.querySelectorAll('#bt_build_must input[type=checkbox][value]').forEach(cb => { cb.checked = must.includes(cb.value); });
    const wrap = $id('build_nsfwwrap');
    const cb = $id('build_nsfw');
    if (!wrap || !cb) return;
    wrap.style.display = s.nsfwOn ? '' : 'none';
    cb.checked = buildNsfwOn();
}

/** Saved drafts → [all, the one shown]. Before v4.40.0 a single draft was saved. */
function openDrafts(saved, avatar) {
    const list = (Array.isArray(saved?.list) ? saved.list : [saved]).filter(d => d?.text && d.avatar === avatar);
    return [list, list[saved?.pick] || list[list.length - 1] || null];
}

/** What the writer is told about drafts that exist, so that another one is worth comparing. */
function otherDraftsText(list) {
    return list.slice(-3).map((d, i) => `Draft ${i + 1}${arr(d.engine).length ? `\nwhat drives the character: ${d.engine.join(' / ')}` : ''}\n${truncate(d.text, 1500)}`).join('\n\n');
}

async function fillBuildUI() {
    if (!$id('build_ref')) return;
    const s = getSettings();
    const char = getCurrentCharacter();
    fillBuildRefOptions();
    fillBuildMust();
    $id('build_len').value = BUILD_LENS[s.buildLen] ? s.buildLen : 'ref';
    await refreshBuildSources({ reset: true });
    if ($id('build_work')) $id('build_work').value = char ? (await loadCharData(char)).workTitle || '' : '';
    renderBuildRef();
    if ($id('build_lore')) $id('build_lore').checked = s.buildLore !== false;
    renderBuildMore();
    if (getCurrentCharacter()?.avatar !== char?.avatar) return; // switched again meanwhile: the newer call fills the page
    if (buildResult?.avatar !== char?.avatar) {
        const draft = char ? (await loadCharData(char)).buildDraft : null; // v4.18.0: an unused draft survives a switch or refresh
        if (getCurrentCharacter()?.avatar !== char?.avatar) return;
        [buildDrafts, buildResult] = openDrafts(draft, char?.avatar);
    }
    if (buildFactsView?.avatar !== char?.avatar) {
        if (factSaveTimer) await saveFactsNow();
        // a saved sheet opens by itself; stale = the material changed since it was made
        buildFactsView = null;
        const cd = char ? await loadCharData(char) : null;
        if (cd?.buildFacts?.v === FACTS_VERSION && arr(cd.buildFacts.rows).length) {
            const m = await gatherBuildMaterial(char, { save: false });
            if (getCurrentCharacter()?.avatar !== char.avatar) return;
            buildFactsView = { avatar: char.avatar, facts: cd.buildFacts, stale: m.hasMaterial && cd.buildFacts.key !== buildFactsKey(m.blocks) };
        }
    }
    renderBuildFacts();
    await fillDirection(char);
    await fillReplyPicks(char);
    renderBuildResult();
    await fillLoreMaker(char);
}

/**
 * Which material exists for this character. reset: tick everything that exists (character just loaded).
 * Otherwise (material typed or fetched meanwhile, v4.14.0) only newly available sources get ticked;
 * the creator's own ticks stay as they are.
 */
async function refreshBuildSources({ reset = false } = {}) {
    if (!$id('build_sources')) return;
    const char = getCurrentCharacter();
    const cd = char ? await loadCharData(char) : emptyCharData();
    if (char && getCurrentCharacter()?.avatar !== char.avatar) return;
    const cur = char ? (cardFieldsNow(char)?.description || '') : '';
    const has = {
        ref: String(cd.refText || '').trim().length,
        memo: String(cd.authorNote || '').trim().length,
        caeh: [cd.caehBase, cd.caehCaution, cd.anchorText].map(x => String(x || '').trim()).join('').length,
        voice: buildVoiceProfiles(cd).length,
        cur: cur.trim().length,
        know: 1, // always available; the creator's own choice is remembered
    };
    document.querySelectorAll('#bt_build_sources input').forEach(cb => {
        const n = has[cb.value] || 0;
        if (cb.value === 'know') { if (reset) cb.checked = getSettings().buildKnow !== false; return; }
        if (reset || (cb.disabled && n)) cb.checked = !!n;
        if (!n) cb.checked = false;
        cb.disabled = !n;
        cb.closest('label').classList.toggle('disabled', !n);
        const small = document.querySelector(`#bt_build_sources .bt-build-src-n[data-k="${cb.value}"]`);
        if (small) small.textContent = !n ? '· 없음' : cb.value === 'voice' ? (n > 1 ? `· ${n}명` : '') : `· ${n.toLocaleString()}자`;
    });
    renderBuildCalls(cd, char);
    renderBuildMore();
    const note = $id('build_nsfwnote');
    if (note) note.textContent = buildNsfwProfiles(cd).length ? '· NSFW 프로필 사용' : '· 프로필 없이 자료로';
}

/** One line that says what the folded settings hold. */
function renderBuildMore() {
    const el = $id('build_moresum');
    if (!el) return;
    const n = (id) => [...document.querySelectorAll(`#bt_${id} input:checked`)].filter(x => x.closest('label').style.display !== 'none').length;
    el.textContent = `자료 ${n('build_sources')} · 구역 ${n('build_must')} · ${BUILD_LENS[$id('build_len').value]?.replace(/\s*\(.*\)/, '') || ''}${$id('build_req').value.trim() ? ' · 요청 있음' : ''}`;
}

/** Next to the start button: how many AI calls the fact sheet takes. Parts read before cost nothing. */
function renderBuildCalls(cd, char) {
    const el = $id('build_calls');
    if (!el) return;
    const useRef = document.querySelector('#bt_build_sources input[value="ref"]')?.checked;
    const n = char && useRef ? unreadParts(cd, char.name).length : 0;
    el.innerHTML = n ? `AI를 <b>${n + 1}번</b> 불러요(원작 자료 읽기 ${n}번 + 사실표 1번). 읽은 내용은 저장돼서 다음부터는 1번이에요.` : 'AI를 <b>1번</b> 불러요. 자료가 그대로면 저장된 사실표를 바로 열어요.';
}

// --- progress / error (v4.14.1, v4.15.0: every 봇 만들기 job) ---

/** title: card heading; steps: labels; btn: the button that started it (it reads "진행 중…" meanwhile). */
function startBuildProgress(title, steps, btn, where = 'build_result') {
    clearInterval(buildProgress?.timer);
    buildProgress = { title, where, steps: steps.map(label => ({ label, sub: '' })), step: 0, start: Date.now(), btn, timer: setInterval(renderBuildProgress, 1000) };
    renderBuildProgress();
    setMinimized(false);
    scrollPanelTo($id(where));
}

function setBuildStep(i, sub = '') {
    const p = buildProgress;
    if (!p) return;
    p.step = i;
    if (sub && p.steps[i]) p.steps[i].sub = sub;
    setStatus(`${/사실표/.test(p.title) ? '📋' : /검수|확인/.test(p.title) ? '🔎' : /로어북/.test(p.title) ? '📚' : '✍️'} ${p.where === 'restyle_results' ? '장면 시험' : '봇 만들기'} · ${p.steps[i]?.label || ''} 중…`);
    renderBuildProgress();
}

function endBuildProgress() {
    clearInterval(buildProgress?.timer);
    buildProgress = null;
    renderBuildProgress();
}

const BUILD_BTN_LABEL = { build_run: 'Description 만들기 시작', build_write: '이대로 Description 쓰기', build_review: '검수하기', build_dirmake: '캐해 방향 3개 보기', build_pickmake: '어울리는 답장 고르기', dir_write: '이 캐해로 Description 쓰기', pick_write: '고른 답장으로 Description 쓰기', build_again: '다시 쓰기', build_trial: '장면 시험 하기', restyle_trial: '장면 시험 하기', blore_run: '로어북 만들기', blore_fitrun: '기존 로어북 맞추기', blore_verify: 'AI 지식 다시 확인' };

function renderBuildProgress() {
    const p = buildProgress;
    for (const [id, label] of Object.entries(BUILD_BTN_LABEL)) {
        const b = $id(id);
        if (!b) continue;
        b.classList.toggle('disabled', running);
        const sp = b.querySelector('span');
        if (sp && p && p.btn === id) sp.textContent = '진행 중…';
        else if (sp && sp.textContent === '진행 중…') sp.textContent = id === 'build_review' && buildResult?.review ? '다시 검수' : label;
        // a trial already shown can be run again
        if (sp && id.endsWith('_trial') && (id === 'build_trial' ? buildResult?.trial : restyleResults.description?.trial) && !(p && p.btn === id)) sp.textContent = '장면 시험 다시 하기';
    }
    renderBuildSteps();
    const el = p && $id(p.where);
    if (!el) return;
    const sec = Math.round((Date.now() - p.start) / 1000);
    const rows = p.steps.map((s, n) => {
        const st = p.step > n ? 'done' : p.step === n ? 'now' : 'wait';
        const icon = st === 'done' ? 'circle-check' : st === 'now' ? 'spinner' : 'clock';
        return `<li class="${st}"><i class="fa-solid fa-${icon}" aria-hidden="true"></i><span>${escapeHtml(s.label)}${s.sub ? ` <small>${escapeHtml(s.sub)}</small>` : ''}</span></li>`;
    }).join('');
    el.innerHTML = `
      <section class="bt-card bt-build-progress" role="status" aria-live="polite">
        <div class="bt-diet-head"><h4>${ico('pen-nib')} ${escapeHtml(p.title)}</h4><span class="bt-diet-tok">${sec}초</span></div>
        <ol>${rows}</ol>
        <p class="bt-note">보통 1~3분 걸려요. 다른 탭을 봐도 계속 진행돼요. 멈추려면 아래 <b>중단</b>을 눌러요.</p>
      </section>`;
}

function renderBuildError(title, msg, retry, where = 'build_result') {
    const el = $id(where);
    if (!el) return;
    el.innerHTML = `
      <section class="bt-card bt-build-progress bt-build-error" role="alert">
        <div class="bt-diet-head"><h4>${ico('circle-exclamation')} ${escapeHtml(title)}</h4></div>
        <p>${escapeHtml(msg)}</p>
        <div class="bt-actions bt-actions-end"><button type="button" class="bt-btn bt-btn-sm bt-btn-primary" id="bt_build_retry">${ico('rotate-right')}<span>다시 시도</span></button></div>
      </section>`;
    el.querySelector('#bt_build_retry').addEventListener('click', retry);
}

function buildFail(e, title, retry, where = 'build_result', redraw = renderBuildResult) {
    console.error(LOG, e);
    endBuildProgress();
    if (e.message === '중단됨') { setStatus('⏹ 봇 만들기를 중단했어요'); redraw(); return; }
    setStatus(`❌ ${title}: ${e.message}`);
    offerRetry(title, retry);
    btError(`${title}: ${e.message}`);
    renderBuildError(title, e.message, retry, where);
}

// --- material ---

/** What goes into the fact sheet, plus what only the writer uses. */
async function gatherBuildMaterial(char, { save = true } = {}) {
    if (save) {
        await saveSourceFromUI(false);
        await refreshBuildSources(); // material pasted or fetched after the character was loaded
    }
    const s = getSettings();
    const cd = await loadCharData(char);
    const picked = [...document.querySelectorAll('#bt_build_sources input:checked')].map(x => x.value);
    const blocks = [];
    const ref = picked.includes('ref') ? String(cd.refText || '').trim() : '';
    const refBlock = ref ? `[Reference material about ${char.name}, read to the end — main content source]\n${ref}` : ''; // long material is swapped for its reading notes in runFacts
    if (ref) blocks.push(refBlock);
    if (picked.includes('memo') && String(cd.authorNote || '').trim()) blocks.push(`[Creator's note — deliberate AU / setting changes; these override canon. Tag them [원작] but keep the AU wording]\n${cd.authorNote}`);
    if (picked.includes('voice')) {
        for (const { who, p } of buildVoiceProfiles(cd)) blocks.push(`[Speech & personality profile made earlier${who ? ` — ${who}` : ''}]\n${truncate(JSON.stringify(p), 5000)}`);
    }
    const cur = cardFieldsNow(char)?.description || '';
    const useCur = !!(picked.includes('cur') && cur.trim());
    if (useCur) blocks.push(`[Current Description of this card — the creator's earlier draft; tag each fact by its REAL source, not as canon just because it is written here]\n${truncate(cur, 6000)}`);
    const know = picked.includes('know');
    const material = blocks.length > 0;
    const work = String(cd.workTitle || '').trim();
    // added only when they change what the sheet may contain, so sheets made before v4.17.0 stay valid
    if (!material && know) blocks.push('[No reference material — write from what you know of the work]');
    if (material && !know) blocks.push('[Use only the material above]');
    if (work) blocks.push(`[Work and version, named by the creator]\n${work}`);
    const hasMaterial = material || know;
    if (timePointBlock(cd)) blocks.push(timePointBlock(cd));
    return { s, cd, picked, blocks, ref, refBlock, hasMaterial, material, know, cur, useCur, caeh: picked.includes('caeh') ? caehGuide(cd) : '' };
}

// --- fact sheet (v4.15.0: sources, editing) ---

let buildFactsView = null; // { avatar, facts, stale }
let factSaveTimer = 0;

function factStats(rows) {
    const r = arr(rows);
    return { all: r.length, on: r.filter(x => x.on).length, fan: r.filter(x => x.src === 'fan').length, fanOn: r.filter(x => x.src === 'fan' && x.on).length, known: r.filter(x => x.known && x.on).length };
}

function renderBuildFacts() {
    const el = $id('build_facts');
    if (!el) return;
    const v = buildFactsView;
    const char = getCurrentCharacter();
    if (!v || v.avatar !== char?.avatar) { el.innerHTML = ''; return; }
    const rows = arr(v.facts.rows);
    const st = factStats(rows);
    let sec = '';
    const rowHtml = (r) => {
        const head = r.sec !== sec ? `<h5 class="bt-fact-sec">${escapeHtml((sec = r.sec))}</h5>` : '';
        const src = FACT_SRC[r.src] || FACT_SRC.guess;
        return `${head}<div class="bt-fact${r.on ? '' : ' off'} src-${escapeHtml(r.src)}" data-id="${r.id}">
            <label class="bt-fixcheck" title="Description에 넣기"><input type="checkbox" data-act="on" aria-label="이 줄 넣기"${r.on ? ' checked' : ''}><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span></label>
            <div class="bt-fact-main">
              <textarea class="bt-input bt-read bt-fact-text" rows="1" data-act="text" aria-label="사실 내용" placeholder="여기에 적어요">${escapeHtml(r.text)}</textarea>
              <div class="bt-fact-tags"><span class="bt-fact-src">${src.label}</span>${r.known ? '<span class="bt-fact-known">AI가 앎</span>' : ''}</div>
            </div>
            <button type="button" class="bt-iconbtn bt-fact-del" data-act="del" aria-label="이 줄 지우기" title="이 줄 지우기">${ico('xmark')}</button>
        </div>`;
    };
    const spare = rows.filter(r => r.scene && !r.on); // scenes nobody ticked yet: out of the way, still there to pick
    const body = rows.filter(r => !spare.includes(r)).map(rowHtml).join('');
    sec = SCENE_SEC;
    const spareHtml = spare.length ? `<details class="bt-disclosure bt-disclosure-sm"><summary><span>안 넣은 원작 장면 ${spare.length}개 보기</span>${ico('chevron-down')}</summary><div class="bt-fact-more">${spare.map(rowHtml).join('')}</div></details>` : '';
    const body2 = `
        ${v.stale ? `<p class="bt-apply-warn">${ico('triangle-exclamation')} 자료가 바뀌었어요. 이 사실표로 써도 되고, <b>다시 정리하기</b>를 누르면 새 자료로 만들어요.</p>` : ''}
        <p class="bt-lead">넣을 줄만 체크해요. 글을 누르면 바로 고칠 수 있어요.</p>
        <details class="bt-disclosure bt-disclosure-sm bt-fact-help"><summary><span>표시 설명</span>${ico('chevron-down')}</summary>
          <ul class="bt-list">
            ${st.fan ? `<li><b>팬덤 해석</b> ${st.fan}줄은 기본으로 빠져 있어요(지금 ${st.fanOn}줄 넣음). 넣으면 Description에도 팬덤 해석이라고 밝혀요.</li>` : ''}
            ${st.known ? `<li><b>AI가 앎</b> ${st.known}줄은 Description에서 한 줄로 줄여요.</li>` : ''}
            ${rows.some(r => r.scene) ? `<li><b>${SCENE_SEC}</b>은 상황 → 반응 → 실제 대사예요. 말투와 행동을 여기서 배우니, 이 캐릭터를 잘 보여 주는 것만 남겨 주세요.</li>` : ''}
            <li><b>추측</b>과 <b>AI 지식</b>은 원작과 맞는지 한 번 더 봐 주세요.</li>
            <li>AI에는 <b>영어</b>로 바꿔서 보내요(처음과 고쳤을 때만 AI 1번 더).</li>
          </ul></details>
        ${familiarNote(v.facts)}
        <div class="bt-fact-list">${body || emptyState('list-check', '사실이 하나도 없어요. 줄을 추가하거나 다시 정리해 주세요.')}${spareHtml}</div>
        <div class="bt-actions">
          <button type="button" class="bt-btn bt-btn-sm" id="bt_fact_add">${ico('plus')}<span>줄 추가</span></button>
          <button type="button" class="bt-btn bt-btn-sm" id="bt_fact_redo">${ico('rotate-right')}<span>다시 정리하기</span></button>
        </div>
        ${arr(v.facts.gaps).length ? `<div class="bt-build-flag"><b>${ico('circle-info')} 자료에 없던 것</b>${renderList(v.facts.gaps)}</div>` : ''}
        <h5 class="bt-choice-head">쓰기 전에 골라 보세요 <small>안 골라도 돼요</small></h5>
        <div class="bt-choices">
          <button type="button" class="bt-choice" id="bt_build_dirmake">${ico('masks-theater')}<span>캐해 방향 3개 보기</span><small>이 캐릭터를 어떻게 읽을지 골라요. AI 1번</small></button>
          <button type="button" class="bt-choice" id="bt_build_pickmake">${ico('comments')}<span>어울리는 답장 고르기</span><small>이 캐릭터다운 답장을 골라요. AI 1번</small></button>
        </div>
        <div class="bt-dock"><button type="button" class="bt-btn bt-btn-primary bt-btn-wide" id="bt_build_write">${ico('pen-nib')}<span>이대로 Description 쓰기</span></button></div>`;
    el.innerHTML = stepCard('build_facts', { title: '사실표', meta: `넣을 줄 <b>${st.on}</b> / ${st.all}`, body: body2, cls: 'bt-build-facts' });
    bindStepCard(el, 'build_facts');
    growText(el);
    $id('fact_add').addEventListener('click', () => {
        const id = Math.max(0, ...rows.map(r => r.id)) + 1;
        v.facts.rows = [...rows, { id, sec: '내 설정', src: 'mine', known: false, text: '', on: true }];
        renderBuildFacts();
        el.querySelector(`.bt-fact[data-id="${id}"] textarea`)?.focus();
    });
    $id('fact_redo').addEventListener('click', () => runFacts({ force: true }));
    $id('build_dirmake').addEventListener('click', () => runDirections());
    $id('build_pickmake').addEventListener('click', () => runReplyPicks());
    $id('build_write').addEventListener('click', runWrite);
    renderBuildProgress(); // keep the buttons locked while a job runs
}

function bindFactList() {
    const el = $id('build_facts');
    if (!el || el.dataset.bound) return;
    el.dataset.bound = '1';
    const rowOf = (t) => {
        const box = t.closest('.bt-fact');
        return box && buildFactsView ? arr(buildFactsView.facts.rows).find(r => String(r.id) === box.dataset.id) : null;
    };
    el.addEventListener('change', (ev) => {
        if (ev.target.dataset.act !== 'on') return;
        const r = rowOf(ev.target);
        if (!r) return;
        r.on = ev.target.checked;
        ev.target.closest('.bt-fact').classList.toggle('off', !r.on);
        const n = el.querySelector('.bt-step-meta b');
        if (n) n.textContent = factStats(buildFactsView.facts.rows).on;
        saveFactsSoon();
    });
    el.addEventListener('input', (ev) => {
        if (ev.target.dataset.act !== 'text') return;
        const r = rowOf(ev.target);
        if (r) { r.text = ev.target.value; saveFactsSoon(); }
    });
    el.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-act="del"]');
        if (!b) return;
        const r = rowOf(b);
        if (!r) return;
        buildFactsView.facts.rows = arr(buildFactsView.facts.rows).filter(x => x !== r);
        renderBuildFacts();
        saveFactsSoon();
    });
}

function saveFactsSoon() {
    clearTimeout(factSaveTimer);
    const v = buildFactsView; // the sheet being edited now, even if another character opens within the delay
    factSaveTimer = setTimeout(() => saveFactsNow(v), 500);
}

/** Saves the creator's edits. Empty lines are dropped; the view keeps its own copy. */
async function saveFactsNow(v = buildFactsView) {
    clearTimeout(factSaveTimer);
    factSaveTimer = 0;
    if (!v) return;
    const char = { avatar: v.avatar }; // may no longer be the open one: the edit still belongs to it
    const cd = await loadCharData(char); // reload: keep anything the creator edited elsewhere meanwhile
    cd.buildFacts = { ...v.facts, rows: arr(v.facts.rows).map(r => ({ ...r, text: String(r.text || '').trim() })).filter(r => r.text), edited: true };
    v.facts.edited = true;
    await saveCharData(char, cd, { hand: ['buildFacts'] });
}

/** Step 1: the fact sheet. Opens the saved one when the material is the same (no AI call). */
async function runFacts({ force = false } = {}) {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    if (factSaveTimer) await saveFactsNow();
    const m = await gatherBuildMaterial(char);
    if (!m.hasMaterial) { toastr.warning('넣을 자료가 없어요. 준비 탭에서 원작 자료를 넣거나, “AI가 아는 원작”을 체크해 주세요.'); return; }
    const key = buildFactsKey(m.blocks);
    const old = m.cd.buildFacts?.v === FACTS_VERSION ? m.cd.buildFacts : null;
    if (old && old.key === key && !force) {
        buildFactsView = { avatar: char.avatar, facts: old, stale: false };
        buildFold.build_facts = false;
        renderBuildFacts();
        scrollPanelTo($id('build_facts'));
        toastr.info('저장된 사실표를 열었어요. 확인하고 “이대로 Description 쓰기”를 눌러요.');
        return;
    }
    if (old?.edited) {
        const c = ctx();
        if (c.callGenericPopup) {
            const ans = await c.callGenericPopup('직접 고친 사실표가 새로 정리한 것으로 바뀌어요. 계속할까요?', c.POPUP_TYPE.CONFIRM);
            if (ans !== c.POPUP_RESULT.AFFIRMATIVE && ans !== true && ans !== 1) return;
        }
    }
    if (running) return; // a second tap got here first while this one was preparing
    running = true;
    stopRequested = false;
    updateRunState();
    startBuildProgress('사실표 만드는 중', [...(m.ref ? ['원작 자료 끝까지 읽기'] : []), '자료를 사실표로 정리'], 'build_run');
    setBuildStep(0);
    try {
        const { scenes, notes } = m.ref ? mergeReadings(await readSource(char, m.ref, (i, n) => setBuildStep(0, `${i + 1}/${n}`))) : { scenes: [], notes: [] };
        if (m.ref) setBuildStep(1);
        const long = splitSource(m.ref).length > 1;
        const blocks = m.blocks.map(b => (long && b === m.refBlock ? `[Reading notes from the whole reference material about ${char.name} — main content source. Notes from different parts may repeat: merge them]\n${notes.map(x => `- ${x}`).join('\n')}` : b));
        if (scenes.length) blocks.push(`[Scenes found in the material]\n${scenes.map((x, i) => `${i + 1}. ${sceneText(x)}`).join('\n')}`);
        const raw = await requestTagged({
            system: factSheetSystem(char.name, { know: m.know, material: m.material, scenes: scenes.length }),
            prompt: [`[Character: ${char.name}]`, ...blocks, 'Now write the fact sheet.'].join('\n\n'),
            maxTokens: 7000, lastTag: 'gaps', label: '📋 봇 만들기 · 자료를 사실표로 정리하는 중…',
        });
        if (stopRequested) throw new Error('중단됨');
        const rows = parseFactRows(pickTag(raw, 'facts'));
        if (!rows.length) throw new Error('사실표 결과가 비어 있어요');
        rows.push(...sceneRows(scenes, pickedScenes(raw, scenes.length, !timePointBlock(m.cd)), rows.length + 1));
        if (getCurrentCharacter()?.avatar !== char.avatar) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
        const facts = { v: FACTS_VERSION, key, rows, gaps: tagLines(raw, 'gaps'), familiar: familiarity(raw), version: truncate(pickTag(raw, 'version'), 120), time: Date.now(), edited: false };
        const cd2 = await loadCharData(char);
        cd2.buildFacts = facts;
        await saveCharData(char, cd2, { hand: ['buildFacts'] });
        buildFactsView = { avatar: char.avatar, facts, stale: false };
        endBuildProgress();
        buildFold.build_facts = false;
        renderBuildResult();
        renderBuildFacts();
        renderBuildCalls(cd2, char); // its height changes: before the scroll below
        setStatus(`✅ 사실표 ${rows.length - scenes.length}줄${scenes.length ? `, 원작 장면 ${scenes.length}개` : ''}를 만들었어요 — 확인하고 “이대로 Description 쓰기”를 눌러요`);
        scrollPanelTo($id('build_facts'));
    } catch (e) {
        buildFail(e, '사실표 만들기 실패', () => runFacts({ force: true }));
    } finally {
        endBuildProgress();
        running = false;
        updateRunState();
        if (getCurrentCharacter()?.avatar === char.avatar) renderBuildCalls(await loadCharData(char), char); // parts read just now are free next time
    }
}

// --- writing ---

/** Step 2: the Description (and lorebook entries) from the ticked fact-sheet lines. */
async function runWrite() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const v = buildFactsView;
    if (!v || v.avatar !== char.avatar) { toastr.warning('먼저 “Description 만들기 시작”을 눌러 주세요'); return; }
    if (factSaveTimer) await saveFactsNow();
    await saveDirection(); // an edit left a moment ago must be in what the writer reads
    await saveReplyPicks();
    const factText = factsForWriter(v.facts.rows);
    if (!factText.trim()) { toastr.warning('넣을 사실이 하나도 없어요. 사실표에서 넣을 줄을 체크해 주세요.'); return; }
    const m = await gatherBuildMaterial(char);
    const { s, cd } = m;
    const refV = $id('build_ref').value;
    const kind = buildRefKind(refV);
    const len = $id('build_len').value;
    const req = $id('build_req').value.trim();
    const must = [...document.querySelectorAll('#bt_build_must input[type=checkbox][value]:checked')].map(x => x.value).filter(k => BUILD_MUST[k]);
    const nsfw = !!(s.nsfwOn && $id('build_nsfw')?.checked);
    const lore = !!$id('build_lore')?.checked;
    s.buildRef = refV; s.buildLen = len; s.buildMust = must; s.buildLore = lore;
    if (s.nsfwOn) s.buildNsfw = nsfw;
    saveSettings();

    if (running) return; // a second tap got here first while this one was preparing
    running = true;
    stopRequested = false;
    updateRunState();
    startBuildProgress('Description 쓰는 중', ['Description 쓰기'], 'build_write');
    setBuildStep(0);
    try {
        await englishDirection(char, cd);
        let fmtText = ''; let refName = ''; let refTok = 0; let skeleton = []; let tplTok = 1400;
        if (kind.kind === 'tpl') {
            const t = BUILD_TEMPLATES[kind.id];
            refName = `기본 틀: ${t.label.split(' — ')[0]}`;
            skeleton = t.skeleton;
            tplTok = t.tok;
        } else if (kind.kind === 'my') {
            const t = myTemplates().find(x => x.id === kind.id);
            if (!t) throw new Error('저장한 틀을 찾을 수 없어요');
            fmtText = t.text; refName = `내 틀: ${t.name}`;
        } else {
            const ref = await fullCharacter(kind.id);
            fmtText = String(ref?.description ?? ref?.data?.description ?? '');
            refName = String(ref?.name || '참고 봇');
            if (!fmtText.trim()) throw new Error('참고 봇의 Description이 비어 있어요');
        }
        if (fmtText) refTok = await countTokens(fmtText).catch(() => 0);
        if (stopRequested) throw new Error('중단됨');
        const targetTok = refTok
            ? Math.round(refTok * ({ ref: 1, short: 0.6, long: 1.5 }[len] || 1))
            : Math.round(tplTok * ({ ref: 1, short: 0.6, long: 1.5 }[len] || 1)) + (must.length + (nsfw ? 1 : 0)) * 120;
        const lostNsfw = !nsfw && m.useCur && hasNsfwPaste(m.cur, cd);
        const nsfwProfiles = nsfw ? buildNsfwProfiles(cd) : [];
        const others = buildDrafts.filter(d => d.avatar === char.avatar);
        const asked = userAsked(cd, req);
        const userOff = !nsfw && !asked;
        const system = withCustom(userRules(userOff, [
            'You write ONLY the Description field of a SillyTavern character card for a fan-made roleplay bot (2차 창작) about an existing character. Never write a first message, greetings, example dialogue, personality or scenario fields, or system prompts.',
            fmtText
                ? 'FORMAT: copy the FORMAT of the reference description exactly — section order and headings, markup style (brackets, W++, markdown, tags, bullets vs prose), how traits, speech, relationships and behavior are written, sentence length and density, and how {{char}}/{{user}} are used. Its LANGUAGE is not part of the format: headings and text come out in English. NEVER copy its content: no names, traits, lines, settings or relationships from the reference character. If a section does not apply to this character, drop it; if the material has something important the format has no place for, put it in the closest section in the same style.'
                : `FORMAT: follow this skeleton in order. Drop a section the material cannot support instead of padding it.\n${skeleton.map(x => `- ${x}`).join('\n')}`,
            must.length ? `REQUIRED SECTIONS — add each one in the same style as the rest of the format (as its own section, or inside the closest one if the format is very compact):\n${must.map(k => `- ${BUILD_MUST[k].rule}`).join('\n')}` : '',
            nsfw ? buildNsfwRule() : BUILD_NO_NSFW_RULE,
            'CONTENT: ONLY from the [Fact sheet] — the creator checked every line in it. Lines marked (inferred) or (recalled by the AI) may be used; list each (inferred) one you used in <guessed>, and also each fan-interpretation line. Do not add facts that are not in the sheet, not even canon you know; if the format needs something the sheet lacks, list it in <missing> instead. Showing a pattern from the sheet in a new everyday moment, gesture or sample line is not a new fact: do that freely. The creator\'s own lines and notes override canon.',
            BUILD_WRITE_RULES,
            others.length ? 'ANOTHER DRAFT: the creator already has the drafts under [Drafts already written] and wants a different one to choose from. Same facts, same chosen direction, same format; but come at the character from another true side: other facts first, other everyday moments, other sentences and sample lines. Never bend a fact or the personality only to be different, and never mention the other drafts.' : '',
            chosenDirectionBlock(cd),
            pickedRepliesBlock(cd),
            funStyleBlock({ samples: true }), // v4.17.0: the saved reference style now guides new bots too
            BUILD_KNOWN_RULE,
            lore ? BUILD_LORE_RULE : '',
            'If a story timepoint is given, the character knows only events up to it: leave later events out.',
            m.caeh,
            botTypeGuide(cd),
            NO_SHIP_RULE,
            englishTextRule(cd, 'the <description>'),
            `LENGTH: aim for about ${targetTok} tokens.`,
            'Output format (no markdown fences, Korean in the notes):',
            '<engine>', '- 3-4 short lines, written FIRST: what the character wants, hides and resists, and the ordinary moments where they differ from a stock version (in Korean)', '</engine>',
            '<format>', '- 1-2 lines: which format elements you followed (in Korean)', '</format>',
            '<guessed>', '- one line per (inferred) or fan-interpretation line you used (in Korean); leave empty if none', '</guessed>',
            '<missing>', '- one line per section you could not fill because the sheet lacked it (in Korean); leave empty if none', '</missing>',
            '<description>', 'the full Description text', '</description>',
        ].filter(Boolean).join('\n'), { asked }), 'diet');
        const prompt = [
            others.length ? `[Drafts already written — do not repeat their moments, sample lines or wording]\n${otherDraftsText(others)}` : '',
            fmtText ? `[Reference description — FORMAT ONLY, do not use its content]\n${truncate(fmtText, 9000)}` : '',
            `[Character to write: ${char.name}]`,
            timePointBlock(cd),
            `[Fact sheet — checked by the creator]\n${factText}`,
            m.useCur && !koreanLines(m.cur).length ? `[Current Description of this card — for wording only; facts come from the sheet${nsfw ? '' : '; no sexual content'}]\n${truncate(m.cur, 6000)}` : '',
            ...nsfwProfiles.map(({ who, p }) => `[Intimacy profile${who ? ` — ${who}` : ''} (made earlier with the NSFW profile tool)]\n${truncate(nsfwProfileText(p), 4000)}`),
            req ? `[Creator's extra request — follow it]\n${req}` : '',
            'Now write the output. The <description> is in English; only names, proper nouns and spoken lines keep their own language.',
        ].filter(Boolean).join('\n\n');
        const maxTokens = Math.max(6000, Math.round(targetTok * 2.5) + 3000);
        const raw = await requestTagged({ system, prompt, maxTokens, lastTag: 'description', label: '✍️ 봇 만들기 · Description 쓰는 중…' });
        let text = charNameToMacro(await toEnglishText(pickTag(raw, 'description'), cd), char, { whole: true });
        if (userOff) text = userOutOfText(text).text;
        if (!text) throw new Error('Description 결과가 비어 있어요');
        if (getCurrentCharacter()?.avatar !== char.avatar) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
        const after = await countTokens(text).catch(() => 0);
        const checkOpts = { must, nsfw, targetTok, lostNsfw, english: true, userOff };
        const grounds = [
            m.caeh, chosenDirectionBlock(cd), pickedRepliesBlock(cd), botTypeGuide(cd), timePointBlock(cd),
            req ? `[Creator's extra request]\n${req}` : '',
            ...nsfwProfiles.map(({ who, p }) => `[Intimacy profile${who ? ` — ${who}` : ''}]\n${truncate(nsfwProfileText(p), 3000)}`),
        ].filter(Boolean).join('\n\n');
        buildResult = {
            avatar: char.avatar, text, grounds, trial: null, refName, refTok, lostNsfw, checkOpts,
            format: tagLines(raw, 'format'), guessed: tagLines(raw, 'guessed'), missing: tagLines(raw, 'missing'),
            engine: tagLines(raw, 'engine'), splitLore: lore, dir: pickedDirTitle(cd),
            before: m.cur.trim() ? await countTokens(m.cur).catch(() => 0) : 0, after,
            checks: buildChecks(text, { ...checkOpts, userName: ctx().name1, tok: after }),
            review: null, view: 'orig', no: Math.max(0, ...others.map(d => d.no || 1)) + 1,
        };
        buildDrafts = [...others, buildResult].slice(-DRAFTS_MAX);
        await saveBuildDraft(buildResult);
        endBuildProgress();
        setBuildFold('build_facts', true);
        setBuildFold('build_dir', true);
        renderBuildResult();
        setStatus('✅ Description을 만들었어요 — 확인 후 넣어 주세요');
        toastr.success(others.length ? `초안 ${buildResult.no}${josa(buildResult.no, '을/를')} 만들었어요. 먼저 쓴 초안도 그대로 있어요.` : 'Description을 만들었어요. 확인한 뒤 넣어 주세요.');
        scrollPanelTo($id('build_result'));
    } catch (e) {
        buildFail(e, 'Description 쓰기 실패', runWrite);
    } finally {
        endBuildProgress();
        running = false;
        updateRunState();
    }
}

// --- review (button only) ---

/** Puts a fixed version into the result. A run that finds nothing keeps the version fixed earlier (v4.18.0). */
async function takeFixed(r, { issues, fixed, from }) {
    if (fixed && r.checkOpts?.userOff) fixed = userOutOfText(fixed).text;
    const old = r.review?.fixed ? r.review : null;
    const same = !fixed || fixed.trim() === (r.view === 'fixed' && old ? old.fixed : r.text).trim();
    if (same) { r.review = { ...(old || { fixed: '', tok: 0, checks: [] }), issues: [], from }; return; }
    const tok = await countTokens(fixed).catch(() => 0);
    r.review = { issues, fixed, tok, checks: buildChecks(fixed, { ...r.checkOpts, userName: ctx().name1, tok }), from };
    r.view = 'fixed';
}

async function runReview() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    const r = buildResult;
    const v = buildFactsView;
    if (!char || !r || r.avatar !== char.avatar) return;
    running = true;
    stopRequested = false;
    updateRunState();
    startBuildProgress('검수하는 중', ['사실표와 한 줄씩 대조해서 고치기'], 'build_review');
    setBuildStep(0);
    try {
        const prompt = [
            `[Character: ${char.name}]`,
            `[Fact sheet — checked by the creator]\n${v && v.avatar === char.avatar ? factsForWriter(v.facts.rows) : '(not available — judge contamination, exaggeration and one-sidedness only)'}`,
            r.grounds ? `[What else it was written from — valid grounds]\n${r.grounds}` : '',
            `[Description to review]\n${r.view === 'fixed' && r.review?.fixed ? r.review.fixed : r.text}`,
            'Now review and fix.',
        ].filter(Boolean).join('\n\n');
        const raw = await requestTagged({ system: buildReviewSystem(!!r.checkOpts?.userOff), prompt, maxTokens: Math.max(6000, Math.round((r.after || 1000) * 2.5) + 2500), lastTag: 'fixed', label: '🔎 봇 만들기 · 검수하는 중…' });
        if (getCurrentCharacter()?.avatar !== char.avatar || buildResult !== r) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
        const fixed = charNameToMacro(pickTag(raw, 'fixed'), char, { whole: true });
        const issues = tagLines(raw, 'issues');
        await takeFixed(r, { issues, fixed, from: 'review' });
        await saveBuildDraft(r);
        endBuildProgress();
        renderBuildResult();
        setStatus(r.review.issues.length ? `✅ 검수 끝 — ${r.review.issues.length}곳을 고친 판을 만들었어요` : '✅ 검수 끝 — 고칠 곳이 없어요');
        scrollPanelTo($id('build_result'));
    } catch (e) {
        buildFail(e, '검수 실패', runReview);
    } finally {
        endBuildProgress();
        running = false;
        updateRunState();
    }
}

/** Keeps the written drafts with the character until one is put into the card (v4.18.0, several since v4.40.0). null clears them. */
async function saveBuildDraft(r, avatar = r?.avatar) {
    const char = { avatar };
    const list = buildDrafts.filter(d => d.avatar === avatar); // before waiting: opening another character replaces buildDrafts
    const cd = await loadCharData(char);
    cd.buildDraft = r ? structuredClone({ list: list.includes(r) ? list : [r], pick: Math.max(0, list.indexOf(r)) }) : null;
    await saveCharData(char, cd, { hand: ['buildDraft'] });
}

// --- result ---

const draftText = (d) => (d.view === 'fixed' && d.review?.fixed) || d.text;
const draftName = (d) => `초안 ${d.no || 1}`;

/** Buttons to switch between drafts, and what sets them apart. Nothing while there is only one. */
function draftsHtml(r) {
    if (buildDrafts.length < 2) return '';
    const tokOf = (d) => (d.view === 'fixed' && d.review?.fixed ? d.review.tok : d.after) || 0;
    const badOf = (d) => arr(d.view === 'fixed' && d.review?.fixed ? d.review.checks : d.checks).filter(c => !c.ok).length;
    return `<div class="bt-seg bt-out-seg" role="group" aria-label="초안 고르기">${buildDrafts.map((d, i) => `<button type="button" class="bt-seg-item${d === r ? ' active' : ''}" data-draft="${i}" aria-pressed="${d === r}">${draftName(d)}${d.applied ? '<small>넣음</small>' : ''}</button>`).join('')}</div>
        <details class="bt-disclosure bt-disclosure-sm"${draftsOpen ? ' open' : ''} id="bt_build_cmp"><summary><span>초안 ${buildDrafts.length}개 한눈에 비교</span>${ico('chevron-down')}</summary><div class="bt-out-notes">${buildDrafts.map(d => `<h5>${draftName(d)} · ${tokOf(d).toLocaleString()} 토큰${badOf(d) ? ` · 확인할 것 ${badOf(d)}개` : ''}</h5>
          <p class="bt-note">${escapeHtml([d.dir ? `캐해: ${d.dir}` : '', d.refName].filter(Boolean).join(' · '))}</p>${arr(d.engine).length ? renderList(d.engine) : ''}`).join('')}</div></details>`;
}
let draftsOpen = false;

async function removeDraft(r) {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const c = ctx();
    if (c.callGenericPopup && !saidYes(await c.callGenericPopup(`${draftName(r)}${josa(draftName(r), '을/를')} 지울까요? 되돌릴 수 없어요.`, c.POPUP_TYPE.CONFIRM))) return;
    if (running || !buildDrafts.includes(r)) return;
    const at = buildDrafts.indexOf(r);
    buildDrafts = buildDrafts.filter(d => d !== r);
    buildResult = buildDrafts[Math.min(at, buildDrafts.length - 1)] || null;
    await saveBuildDraft(buildResult, r.avatar);
    renderBuildResult();
}

function renderBuildResult() {
    const el = $id('build_result');
    if (!el) return;
    if (buildProgress?.where === 'build_result') { renderBuildProgress(); return; } // a run is going: keep showing its progress
    const r = buildResult;
    if (!r) { el.innerHTML = ''; return; }
    const rv = r.review;
    const useFixed = !!(rv?.fixed && r.view === 'fixed');
    const text = draftText(r);
    const tok = useFixed ? rv.tok : r.after;
    const checks = arr(useFixed ? rv.checks : r.checks);
    const bad = checks.filter(c => !c.ok).length;
    const nowDir = dirView?.avatar === r.avatar ? arr(dirView.dir.list)[dirView.dir.pick]?.title || '' : '';
    const otherDir = r.dir !== undefined && r.dir !== nowDir;
    el.innerHTML = `
      <section class="bt-card bt-build-out">
        <div class="bt-out-head"><h4>${buildDrafts.length > 1 ? draftName(r) : '새 Description'}</h4><span class="bt-step-meta">${r.before ? `${r.before.toLocaleString()} → ` : ''}<b>${(tok || 0).toLocaleString()}</b> 토큰</span></div>
        ${draftsHtml(r)}
        <dl class="bt-made">${r.dir !== undefined ? `<dt>캐해</dt><dd>${r.dir ? escapeHtml(r.dir) : '고르지 않음'}</dd>` : ''}<dt>틀</dt><dd>${escapeHtml(r.refName)}${r.refTok ? ` <small>${r.refTok.toLocaleString()} 토큰</small>` : ''}</dd></dl>
        ${otherDir ? `<p class="bt-apply-warn">${ico('triangle-exclamation')} 지금 고른 캐해는 <b>${escapeHtml(nowDir || '없음')}</b>${josa(nowDir || '없음', '이에요/예요')}. 그걸로 보려면 <b>다른 초안 쓰기</b>를 눌러 주세요.</p>` : ''}
        ${rv?.fixed ? `<div class="bt-seg bt-out-seg" role="group" aria-label="볼 글 고르기"><button type="button" class="bt-seg-item${useFixed ? '' : ' active'}" data-view="orig" aria-pressed="${!useFixed}">처음 쓴 글</button><button type="button" class="bt-seg-item${useFixed ? ' active' : ''}" data-view="fixed" aria-pressed="${useFixed}">고친 글</button></div>` : ''}
        <pre class="bt-paste bt-diet-out bt-out-text" tabindex="0">${escapeHtml(text)}</pre>
        <div class="bt-actions bt-out-tools">
          <button type="button" class="bt-btn bt-btn-sm" id="bt_build_copy">${ico('copy')}<span>복사</span></button>
          <button type="button" class="bt-btn bt-btn-sm" id="bt_build_again">${ico('plus')}<span>다른 초안 쓰기</span></button>
          <button type="button" class="bt-btn bt-btn-sm" id="bt_build_review">${ico('magnifying-glass-chart')}<span>${rv ? '다시 검수' : '검수하기'}</span></button>
          ${buildDrafts.length > 1 ? `<button type="button" class="bt-btn bt-btn-sm" id="bt_build_drop">${ico('trash')}<span>이 초안 지우기</span></button>` : ''}
        </div>
        <p class="bt-note"><b>다른 초안 쓰기</b>는 AI를 1번 불러서 다른 장면과 문장으로 하나 더 써요. ${buildDrafts.length >= DRAFTS_MAX ? `초안은 ${DRAFTS_MAX}개까지라 더 쓰면 <b>${draftName(buildDrafts[0])}</b>${josa(draftName(buildDrafts[0]), '이/가')} 지워져요.` : '지금 초안은 그대로 남아요.'}</p>
        ${r.guessed.length ? `<div class="bt-build-flag warn"><b>${ico('circle-exclamation')} 추측·팬덤 해석으로 쓴 것</b>${renderList(r.guessed)}<small>원작과 맞는지 꼭 확인해 주세요.</small></div>` : ''}
        ${rv ? `<div class="bt-build-review${rv.issues.length ? ' warn' : ''}"><b>${ico(rv.issues.length ? 'magnifying-glass-chart' : 'circle-check')} ${rv.from === 'trial' ? '장면 시험' : '검수'} ${rv.issues.length ? `· 고친 곳 ${rv.issues.length}개` : '· 고칠 곳 없음'}</b>${rv.issues.length && rv.from !== 'trial' ? renderList(rv.issues) : ''}</div>` : ''}
        ${trialHtml(r.trial)}
        ${checks.length ? `<details class="bt-disclosure bt-out-checks"><summary>${ico(bad ? 'circle-exclamation' : 'circle-check')}<span>자동 점검</span><small>${bad ? `확인할 것 ${bad}개` : '모두 통과'}</small>${ico('chevron-down')}</summary><div class="bt-build-checks"><ul>${[...checks].sort((a, b) => a.ok - b.ok).map(c => `<li class="${c.ok ? 'ok' : 'no'}">${ico(c.ok ? 'check' : 'triangle-exclamation')}<span>${escapeHtml(c.label)}${c.note ? ` <small>${escapeHtml(c.note)}</small>` : ''}</span></li>`).join('')}</ul></div></details>` : ''}
        ${arr(r.engine).length || r.format.length || r.missing.length ? `<details class="bt-disclosure"><summary><span>어떻게 썼는지 보기</span>${ico('chevron-down')}</summary><div class="bt-out-notes">${[['이 캐릭터를 움직이는 것', arr(r.engine)], ['따라 한 형식', r.format], ['사실표에 없어서 비워 둔 것', r.missing]].filter(x => x[1].length).map(([t, l]) => `<h5>${t}</h5>${renderList(l)}`).join('')}</div></details>` : ''}
        <details class="bt-disclosure bt-out-trial"><summary><span>장면 시험</span><small>넣기 전에 대화해 보기</small>${ico('chevron-down')}</summary>${trialIntroHtml('build', !!r.trial)}</details>
        <details class="bt-disclosure"><summary><span>넣은 다음에는?</span>${ico('chevron-down')}</summary>
          <ul class="bt-list">
            <li><b>테스트</b>를 한 번 돌려서 말투와 성격이 원하는 대로 나오는지 봐요.</li>
            ${r.splitLore ? '<li>조연·장소·용어는 빼 두었어요. 아래 <b>로어북 만들기</b>로 이어서 만들어요.</li>' : ''}
            <li>쓰던 로어북이 있으면 <b>기존 로어북 맞추기</b>로 이 Description에 맞춰요.</li>
            ${rv ? '' : '<li><b>검수하기</b>는 사실표와 한 줄씩 대조해서 근거 없는 말, 과장, 밋밋한 말을 찾아 고친 글을 만들어요(AI 1번).</li>'}
          </ul></details>
        <div class="bt-dock"><button type="button" class="bt-btn bt-btn-primary bt-btn-wide" id="bt_build_apply">${ico('file-import')}<span>${rv?.fixed ? (useFixed ? '고친 글 넣기' : '처음 쓴 글 넣기') : 'Description에 넣기'}</span></button></div>
      </section>`;
    $id('build_copy').addEventListener('click', () => copyText(text));
    $id('build_review').addEventListener('click', runReview);
    bindTrialIntro(el, 'build');
    el.querySelector('[data-act="replay"]')?.addEventListener('click', () => runTrial('build', { replay: true }));
    $id('build_again').addEventListener('click', runWrite);
    $id('build_drop')?.addEventListener('click', () => removeDraft(r));
    $id('build_cmp')?.addEventListener('toggle', (e) => { draftsOpen = e.target.open; });
    el.querySelectorAll('[data-draft]').forEach(b => b.addEventListener('click', () => {
        if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; } // the job belongs to the draft on screen
        buildResult = buildDrafts[Number(b.dataset.draft)] || r;
        renderBuildResult();
        saveBuildDraft(buildResult);
    }));
    el.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => { r.view = b.dataset.view; renderBuildResult(); if (!running) saveBuildDraft(r); }));
    $id('build_apply').addEventListener('click', async () => {
        if (r.lostNsfw) {
            const c = ctx();
            if (c.callGenericPopup) {
                const ans = await c.callGenericPopup('지금 Description에 넣어 둔 NSFW 프로필 문장이 새 Description에는 없어요. 그래도 넣을까요? (원래 Description은 백업돼요)', c.POPUP_TYPE.CONFIRM);
                if (ans !== c.POPUP_RESULT.AFFIRMATIVE && ans !== true && ans !== 1) return;
            }
        }
        const ok = await applyReplace({ kind: 'field', field: 'description', label: 'Description' }, text, { tag: '새로 쓴', noun: '새 Description', note: `틀: ${r.refName} (형식만)${useFixed ? ' · 고친 판' : ''}` });
        if (ok) {
            const b = $id('build_apply');
            if (buildDrafts.length > 1) { for (const d of buildDrafts) d.applied = d === r; await saveBuildDraft(r); } else await saveBuildDraft(null, r.avatar);
            if (b) { b.classList.add('disabled'); b.querySelector('span').textContent = '넣었어요'; }
            refreshBuildSources();
            runDoctorLocal(true);
        }
    });
    renderBuildProgress(); // button locks while something else runs
}

function bindBuildUI() {
    $id('build_run')?.addEventListener('click', () => runFacts());
    $id('build_more')?.addEventListener('change', renderBuildMore);
    $id('build_steps')?.addEventListener('click', (e) => { const b = e.target.closest('[data-step]'); if (b) goBuildStep(b.dataset.step); });
    $id('build_ref')?.addEventListener('change', () => { getSettings().buildRef = $id('build_ref').value; saveSettings(); renderBuildRef(); });
    $id('build_filter')?.addEventListener('input', () => { const before = $id('build_ref').value; fillBuildRefOptions(); if ($id('build_ref').value !== before) renderBuildRef(); });
    $id('build_len')?.addEventListener('change', () => { const s = getSettings(); s.buildLen = $id('build_len').value; saveSettings(); });
    $id('build_mysave')?.addEventListener('click', saveMyTemplate);
    // material typed on the same page: refresh the ticks once the creator leaves the box (it is saved then)
    for (const id of ['reftext', 'authornote', 'caehbase', 'caehcaution', 'anchor']) $id(id)?.addEventListener('change', () => setTimeout(() => refreshBuildSources(), 300));
    document.querySelectorAll('#bt_build_must input[type=checkbox][value]').forEach(cb => cb.addEventListener('change', () => {
        const s = getSettings();
        s.buildMust = [...document.querySelectorAll('#bt_build_must input[type=checkbox][value]:checked')].map(x => x.value);
        saveSettings();
    }));
    $id('build_nsfw')?.addEventListener('change', () => { const s = getSettings(); if (s.nsfwOn) { s.buildNsfw = $id('build_nsfw').checked; saveSettings(); } });
    $id('build_lore')?.addEventListener('change', () => { getSettings().buildLore = $id('build_lore').checked; saveSettings(); });
    document.querySelector('#bt_build_sources input[value="know"]')?.addEventListener('change', (ev) => { getSettings().buildKnow = ev.target.checked; saveSettings(); });
    $id('build_work')?.addEventListener('change', async () => {
        const char = getCurrentCharacter();
        if (!char) return;
        const work = $id('build_work').value.trim();
        const cd = await loadCharData(char);
        cd.workTitle = work;
        await saveCharData(char, cd, { hand: ['workTitle'] });
    });
    document.querySelector('#bt_build_sources input[value="ref"]')?.addEventListener('change', async () => { const char = getCurrentCharacter(); if (char) renderBuildCalls(await loadCharData(char), char); });
    bindLoreMaker();
    bindFactList();
}
