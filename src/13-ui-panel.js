// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------

const $id = (id) => document.getElementById(`bt_${id}`);

function scoreColor(n) {
    if (n >= 85) return 'var(--bt-good)';
    if (n >= 65) return 'var(--bt-ok)';
    if (n >= 45) return 'var(--bt-warn)';
    return 'var(--bt-bad)';
}

// ---------- small UI building blocks ----------

const ico = (name) => `<i class="fa-solid fa-${name}" aria-hidden="true"></i>`;

function field(label, control, hint = '') {
    return `<div class="bt-field"><label class="bt-field-label">${label}${hint ? `<span class="bt-field-hint">${hint}</span>` : ''}</label>${control}</div>`;
}

function toggle(id, title, desc = '') {
    return `<label class="bt-switch"><input type="checkbox" id="bt_${id}"><span class="bt-switch-track" aria-hidden="true"></span>
        <span class="bt-switch-text"><span>${title}</span>${desc ? `<small>${desc}</small>` : ''}</span></label>`;
}

/**
 * Small label above a card title. Only labels that add information are shown (steps, optional);
 * English labels that merely repeated the title are dropped so each card reads title-first.
 */
const EYEBROW_KO = { 'Step 1': '1단계', 'Step 2': '2단계', 'Optional': '선택', 'Format error': '형식 오류' };

function cardHead(eyebrow, title, desc = '') {
    const eb = EYEBROW_KO[eyebrow] ?? (/[가-힣]/.test(String(eyebrow || '')) ? eyebrow : '');
    return `<header class="bt-card-head">${eb ? `<span class="bt-eyebrow">${eb}</span>` : ''}<h3>${title}</h3>${desc ? `<p class="bt-desc">${desc}</p>` : ''}</header>`;
}

/** Escapes and splits long AI text into readable paragraphs (2 sentences each). */
function prose(text, perPara = 2) {
    const t = String(text ?? '').trim();
    if (!t) return '';
    let paras = t.split(/\n\s*\n/).map(x => x.trim()).filter(Boolean);
    if (paras.length === 1 && t.length > 110 && !t.includes('\n')) {
        const sentences = t.replace(/([.!?。！？](?:["'”’」』)\]]*))\s+/g, '$1\u0001').split('\u0001').map(x => x.trim()).filter(Boolean);
        paras = [];
        for (let i = 0; i < sentences.length; i += perPara) paras.push(sentences.slice(i, i + perPara).join(' '));
    }
    return paras.map(p => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('');
}

function ringHtml(score, size = 'lg') {
    if (score === null || score === undefined || score === '' || !Number.isFinite(Number(score))) {
        return `<div class="bt-ring bt-ring-${size}">
        <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42" class="bt-ring-bg"></circle></svg>
        <div class="bt-ring-val bt-ring-none">—</div>
    </div>`;
    }
    score = Math.max(0, Math.min(100, Number(score)));
    const r = 42;
    const c = 2 * Math.PI * r;
    const off = c * (1 - Math.max(0, Math.min(100, score)) / 100);
    return `<div class="bt-ring bt-ring-${size}">
        <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="${r}" class="bt-ring-bg"></circle>
            <circle cx="50" cy="50" r="${r}" class="bt-ring-fg" style="stroke:${scoreColor(score)}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${off.toFixed(2)}" transform="rotate(-90 50 50)"></circle>
        </svg>
        <div class="bt-ring-val">${score}<span>%</span></div>
    </div>`;
}

/** The user messages of the chat part that gets evaluated (same slice as collectEvalChatLog). */
function evalUserLines(n, range = null) {
    return evalSlice(n, range).part.filter(x => x.m.is_user).map(x => x.m.mes.replace(/\s+/g, ' ').trim());
}

/**
 * The latest earlier result that was measured the same way (same mode, sheet and test messages).
 * Returns [prevEntry, note] — note says why there is nothing to compare with.
 */
function comparablePrev(history, entry) {
    const list = arr(history).filter(h => h !== entry && h.time < entry.time);
    if (!list.length) return [null, ''];
    const sheetOf = (h) => h.sheet || h.result?.sheet || (h.result?.criteria ? '?' : 'classic');
    const rangeOf = (h) => (h.range ? `${h.range.from}-${h.range.to}` : '');
    const methodOf = (h) => h.result?.method || '';
    const same = (h) => h.mode === entry.mode && sheetOf(h) === sheetOf(entry) && methodOf(h) === methodOf(entry) && rangeOf(h) === rangeOf(entry) && (entry.mode !== 'chat' || (h.scriptKey && h.scriptKey === entry.scriptKey));
    const prev = list.find(same);
    if (prev) return [prev, ''];
    const last = list.find(h => h.mode === entry.mode) || list[0]; // explain against the closest kind of result
    const why = last.mode !== entry.mode ? '평가 방식(채팅 평가 / 카드만 평가)이 달라서'
        : sheetOf(last) !== sheetOf(entry) ? '평가 기준표가 바뀌어서'
            : methodOf(last) !== methodOf(entry) ? '채점 방식이 달라서'
            : rangeOf(last) !== rangeOf(entry) ? '평가한 메시지 범위가 달라서'
                : '테스트 대화가 달라서';
    return [null, `지난 결과와 ${why} 점수를 비교하지 않았어요. 같은 대화로 비교하려면 테스트 탭의 “같은 대본으로 테스트”를 켜 두세요.`];
}

function deltaHtml(now, before) {
    if (now === undefined || now === null || Number.isNaN(Number(now))) return '';
    if (before === undefined || before === null || Number.isNaN(Number(before))) return '';
    const d = Math.round(now - Number(before));
    if (d === 0) return '<span class="bt-delta">±0</span>';
    return `<span class="bt-delta ${d > 0 ? 'up' : 'down'}">${d > 0 ? ico('arrow-up') : ico('arrow-down')}${Math.abs(d)}</span>`;
}

function meterHtml(label, score, { sub = '', delta = '' } = {}) {
    if (score === null || score === undefined) {
        return `<div class="bt-meter"><div class="bt-meter-top"><span class="bt-meter-label">${label}</span><span class="bt-meter-val muted">—</span></div>${sub ? `<div class="bt-meter-sub">${prose(sub)}</div>` : ''}</div>`;
    }
    const sc = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
    return `<div class="bt-meter">
        <div class="bt-meter-top"><span class="bt-meter-label">${label}</span><span class="bt-meter-val">${delta}<b style="color:${scoreColor(sc)}">${sc}</b><small>%</small></span></div>
        <div class="bt-bar"><i style="width:${sc}%;background:${scoreColor(sc)}"></i></div>
        ${sub ? `<div class="bt-meter-sub">${prose(sub)}</div>` : ''}
    </div>`;
}

function codeTag(v) {
    const meta = VOICE_VERSIONS[v];
    return meta ? `<span class="bt-code">${meta.code}</span>` : '';
}

function versionTitle(v) {
    const meta = VOICE_VERSIONS[v];
    return meta ? `${codeTag(v)}<span>${meta.label}</span>` : escapeHtml(v);
}

function copyBtn(cls, idx) {
    return `<button type="button" class="bt-iconbtn ${cls}" data-idx="${idx}" title="복사">${ico('copy')}</button>`;
}

function emptyState(icon, text) {
    return `<div class="bt-empty">${ico(icon)}<p>${text}</p></div>`;
}

// ---------- panel ----------

function buildPanel() {
    if ($id('panel')) return;
    const scenarioOptions = Object.entries(SCENARIO_LABELS)
        .map(([k, v]) => `<option value="${k}">${escapeHtml(v)}</option>`).join('');

    const html = `
<div id="bt_panel" class="bt-panel" style="display:none" data-accent="periwinkle" data-scheme="dark">
  <div id="bt_header" class="bt-header" title="드래그해서 옮길 수 있어요">
    <div class="bt-brand">
      <span class="bt-logo">${ico('flask-vial')}</span>
      <div class="bt-brand-text">
        <span class="bt-title">봇 테스터 <span class="bt-version">v${BT_VERSION}</span></span>
        <span id="bt_charname" class="bt-charname"></span>
      </div>
    </div>
    <span id="bt_hstatus" class="bt-hstatus"></span>
    <div class="bt-header-btns">
      <button type="button" id="bt_reroll_h" class="bt-iconbtn bt-icon bt-reroll-h" style="display:none" title="다시 요청 (리롤)">${ico('rotate-right')}</button>
      <button type="button" id="bt_stop_h" class="bt-iconbtn bt-icon bt-stop-h" style="display:none" title="중단">${ico('stop')}</button>
      <button type="button" id="bt_help" class="bt-iconbtn bt-icon" title="시작 가이드 · 탭 안내">${ico('circle-question')}</button>
      <button type="button" id="bt_gear" class="bt-iconbtn bt-icon bt-gear" title="설정" aria-pressed="false">${ico('gear')}</button>
      <button type="button" id="bt_minimize" class="bt-iconbtn bt-icon" title="접기 / 펴기">${ico('minus')}</button>
      <button type="button" id="bt_close" class="bt-iconbtn bt-icon" title="닫기">${ico('xmark')}</button>
    </div>
  </div>

  <nav class="bt-tabs" role="tablist">
    <button type="button" class="bt-tab active" data-tab="source" title="원작 자료·캐해 방향·기준표">${ico('book-open')}<span>준비</span></button>
    <button type="button" class="bt-tab" data-tab="test" title="자동 테스트·바로 평가">${ico('flask')}<span>테스트</span></button>
    <button type="button" class="bt-tab" data-tab="result" title="평가 결과">${ico('chart-simple')}<span>결과</span></button>
    <button type="button" class="bt-tab" data-tab="tools" title="말투·성격 검증, 카드 진단·고치기">${ico('toolbox')}<span>도구</span></button>
  </nav>
  <div id="bt_next" class="bt-next" aria-live="polite"></div>
  <div id="bt_active" class="bt-active" style="display:none" aria-live="polite"></div>

  <div id="bt_body" class="bt-body">
    <div id="bt_toolseg" class="bt-seg bt-toolseg" role="tablist" style="display:none">
      <button type="button" class="bt-seg-item" data-tool="voice" data-bt-go="tab:voice">${ico('comment-dots')}<span>말투·성격</span></button>
      <button type="button" class="bt-seg-item" data-tool="doctor" data-bt-go="tab:doctor">${ico('stethoscope')}<span>카드 진단·고치기</span></button>
    </div>

    <div class="bt-page" data-page="source">
${guideCardHtml()}
      <section class="bt-card" id="bt_src_card">
        ${cardHead('Step 1', '원작 자료', '위키 링크를 한 줄에 하나씩 넣고 불러오세요. 불러온 내용에서 성우·굿즈처럼 관련 없는 부분을 지우면 평가가 더 정확해져요. 캐릭터마다 따로 저장돼요.')}
        <textarea id="bt_urls" class="bt-input bt-mono" rows="3" aria-label="위키 링크" placeholder="https://namu.wiki/w/…&#10;https://dic.pixiv.net/a/…&#10;https://xxx.fandom.com/wiki/…"></textarea>
        <div class="bt-actions">
          <button type="button" id="bt_fetch" class="bt-btn bt-btn-primary">${ico('download')}<span>링크 불러오기</span></button>
          ${toggle('append', '기존 자료에 이어붙이기')}
        </div>
        <div class="bt-field-meta bt-src-meta"><span id="bt_refcount"></span></div>
        <textarea id="bt_reftext" class="bt-input bt-reftext" rows="10" aria-label="원작 자료" placeholder="불러온 위키 내용이 여기에 들어와요.&#10;수집이 막힌 사이트는 직접 복사해서 붙여넣어도 돼요."></textarea>
        <div class="bt-actions bt-actions-end">
          <button type="button" id="bt_ref_undo" class="bt-btn" style="display:none">${ico('rotate-left')}<span>요약 되돌리기</span></button>
          <button type="button" id="bt_ref_diet" class="bt-btn" title="원작 자료를 성격·말투·관계 위주로 요약해서 평가 토큰을 줄여요">${ico('scissors')}<span>요약해서 줄이기</span></button>
          <button type="button" id="bt_savesrc" class="bt-btn">${ico('floppy-disk')}<span>저장</span></button>
        </div>
        ${field('원작 시점', '<input id="bt_timepoint" class="bt-input" type="text" placeholder="예) 3부가 끝난 직후 / 입학 첫해 여름">', '선택 · 비우면 시점을 따지지 않아요')}
        ${field('그때까지 겪은 일', '<textarea id="bt_timepast" class="bt-input" rows="2" placeholder="예) 형과 화해함 / 스승의 정체는 아직 모름"></textarea>', '선택')}
      </section>

      <section class="bt-card bt-card-accent" id="bt_caeh_card">
        ${cardHead('Direction', '캐해 방향', '여기 적은 내용이 원작·2차 캐해보다 우선이에요. 평가, 수정 제안, 토큰 다이어트, 스타일 고치기, 테스트 메시지가 모두 이걸 따라요. 캐릭터마다 따로 자동 저장돼요.')}
        ${field('원하는 캐해 (바탕)', '<textarea id="bt_caehbase" class="bt-input" rows="4" placeholder="예) 귀찮아하면서도 결국 챙겨주는 쪽&#10;{{user}}한테는 반말 + 장난, 진지해질 땐 말이 짧고 낮아짐&#10;원작보다 능글맞은 쪽으로 가져가고 싶음"></textarea>', '점수·제안의 기준')}
        ${field('주의사항', '<textarea id="bt_caehcaution" class="bt-input" rows="3" placeholder="예) 너무 다정하게 만들지 말 것&#10;원작 최종장 이후 설정은 쓰지 말 것&#10;말끝마다 ~ 붙이지 말 것"></textarea>', '절대 어기지 않을 것')}
        ${field('원작 언어', `<select id="bt_sourcelang" class="bt-input">${Object.entries(SOURCE_LANG).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>`, '고유명사 표기')}
        ${field('이어가는 채팅 기준', '<textarea id="bt_anchor" class="bt-input" rows="5" placeholder="하던 채팅을 연 상태에서 아래 버튼을 누르면, 그 채팅에서 캐릭터가 실제로 어떤 말투·태도·거리감으로 굴러가는지 정리해 넣어요. 직접 적어도 돼요."></textarea>', '<span id="bt_anchor_meta"></span>')}
        <div class="bt-actions bt-actions-split">
          <button type="button" id="bt_anchor_grab" class="bt-btn">${ico('link')}<span>지금 채팅에서 가져오기</span></button>
          <button type="button" id="bt_anchor_pin" class="bt-btn bt-btn-primary">${ico('thumbtack')}<span>이 채팅 작가 노트에 넣기</span></button>
        </div>
        <div id="bt_anchor_note" class="bt-anchor-note"></div>
        <div class="bt-switches">
          ${toggle('anchorbind', '수정 제안도 이 기준에 맞추기', '끄면 카드 성격은 자유롭게 바꿀 수 있어요. 하던 채팅은 작가 노트가 붙잡아 줘요.')}
        </div>
        <p class="bt-note"><b>작가 노트에 넣기</b>: 지금 열린 채팅의 Author's Note(채팅마다 따로 저장)에만 들어가요. 카드를 새 성격으로 고쳐도 이 채팅은 예전 말투·거리감으로 이어지고, 새 채팅은 고친 카드대로 시작해요.</p>
      </section>
${criteriaCardHtml()}
${botKindCardHtml()}
      <section class="bt-card" id="bt_memo_card">
        ${cardHead('Optional', '제작자 메모', '일부러 바꾼 설정(AU, 시점 등)을 적어두면 평가할 때 감점하지 않아요.')}
        <textarea id="bt_authornote" class="bt-input" rows="3" placeholder="예) 현대 AU라서 마법은 안 씀&#10;원작 3부 이후 시점 / {{user}}와는 소꿉친구"></textarea>
        <p class="bt-note">입력칸에서 나가면 자동으로 저장돼요.</p>
      </section>
      <h4 class="bt-more-label">더 보기</h4>
${buildCardHtml()}
${legacyCardHtml()}
    </div>

    <div class="bt-page" data-page="test" style="display:none">
      <section class="bt-card">
        ${cardHead('Auto test', '자동 테스트', 'AI가 {{user}} 역할로 메시지를 보내고, 봇의 답변을 모아 원작과 비교해요.')}
        <div class="bt-grid2">
          ${field('턴 수', '<input id="bt_turns" class="bt-input bt-num" type="number" min="1" max="50">')}
          ${field('테스트 유형', `<select id="bt_scenario" class="bt-input">${scenarioOptions}</select>`)}
        </div>
        ${field('유저 말투', `<select id="bt_userstyle" class="bt-input">${Object.entries(USER_STYLES).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select>`, '테스트 메시지를 어떤 유저처럼 쓸지')}
        ${field('메시지 작성 방식', `<select id="bt_genmode" class="bt-input">
            <option value="batch">빠르게 — 한 번에 미리 작성</option>
            <option value="adaptive">자연스럽게 — 매 턴 답장을 보고 작성</option>
          </select>`)}
        ${testLangPickHtml()}
        ${field('추가 지시', '<textarea id="bt_custom" class="bt-input" rows="2" placeholder="예) 라이벌 이야기를 꼭 꺼내줘 / 연애 감정 반응 위주로"></textarea>', '선택')}
        <div class="bt-switches">
          ${toggle('newchat', '새 채팅에서 테스트', '기존 채팅은 건드리지 않아요 (추천)')}
          ${toggle('autoeval', '끝나면 바로 평가')}
          ${toggle('benchscript', '같은 대본으로 테스트 (점수 비교용)', '고치기 전후를 같은 대화로 재서, 점수 변화가 진짜 카드 때문인지 알 수 있어요 (추천)')}
        </div>
        <div class="bt-actions">
          <button type="button" id="bt_run" class="bt-btn bt-btn-primary bt-btn-wide">${ico('play')}<span>테스트 시작</span></button>
          <button type="button" id="bt_stop" class="bt-btn bt-btn-danger" style="display:none">${ico('stop')}<span>중단</span></button>
        </div>
        <p class="bt-note bt-bench-note" id="bt_bench_note"></p>
        <p class="bt-note bt-testprompt-note" id="bt_testprompt_note"></p>
      </section>
      <div id="bt_lang_results_box" class="bt-result"></div>

      <section class="bt-card">
        ${cardHead('Evaluate only', '바로 평가하기', '이미 대화해 둔 채팅이 있다면 테스트 없이 평가할 수 있어요.')}
        ${field('평가할 부분', `<select id="bt_evalscope" class="bt-input">
            <option value="recent">최근 메시지 (설정의 개수만큼)</option>
            <option value="range">메시지 번호로 고르기</option>
          </select>`, '<span id="bt_evalscope_meta"></span>')}
        <div id="bt_evalrange_box" class="bt-evalrange" style="display:none">
          <label class="bt-evalrange-f"><span>#</span><input id="bt_evalfrom" class="bt-input bt-num" type="number" min="0" inputmode="numeric" placeholder="처음" aria-label="시작 메시지 번호"></label>
          <span class="bt-evalrange-sep" aria-hidden="true">~</span>
          <label class="bt-evalrange-f"><span>#</span><input id="bt_evalto" class="bt-input bt-num" type="number" min="0" inputmode="numeric" placeholder="끝" aria-label="끝 메시지 번호"></label>
        </div>
        <p class="bt-note" id="bt_evalrange_note" style="display:none">메시지 번호는 SillyTavern 채팅의 <b>#번호</b>예요(첫 메시지가 #0). 비워 두면 처음·끝까지예요. 이 채팅에서만 쓰고, 다른 채팅을 열면 최근 메시지로 돌아가요.</p>
        <div class="bt-actions bt-actions-split">
          <button type="button" id="bt_evalchat" class="bt-btn">${ico('magnifying-glass-chart')}<span>현재 채팅 평가</span></button>
          <button type="button" id="bt_evalcard" class="bt-btn">${ico('id-card')}<span>카드만 평가</span></button>
        </div>
        <div class="bt-marks">
          <div class="bt-marks-head"><b>${ico('flag')} 내가 표시한 답장</b><button type="button" id="bt_marks_clear" class="bt-linkbtn" style="display:none">이 채팅 표시 지우기</button></div>
          <div id="bt_marks_summary" class="bt-marks-summary"></div>
          <p class="bt-note">봇 답장의 ⋯ 메뉴 → 깃발 버튼으로 <b>좋음</b>·<b>캐붕</b>·<b>노잼</b>을 표시하면, 채점 AI가 그 판단을 정답으로 따라요. 캐붕 표시가 있는 기준은 통과가 안 되고, 감점 재검토로도 취소되지 않아요.</p>
        </div>
      </section>
      <h4 class="bt-more-label">더 보기</h4>
${abPanelHtml()}
${continuityCardHtml()}
    </div>

    <div class="bt-page" data-page="result" style="display:none">
      <div id="bt_ab_compare" class="bt-result"></div>
      <div id="bt_result" class="bt-result">${resultEmptyHtml()}</div>
      <details class="bt-card bt-fold-card" id="bt_hist_card">
        <summary>${ico('clock-rotate-left')}<span>이전 기록</span>${ico('chevron-down')}</summary>
        <div id="bt_history" class="bt-history"></div>
      </details>
      <div class="bt-actions bt-actions-end bt-ailog-row">
        <button type="button" id="bt_ailog_r" class="bt-btn bt-btn-sm" title="채점 AI에 실제로 보낸 지시문·자료·답을 그대로 보여 줘요">${ico('file-lines')}<span>AI에 보낸 내용 보기</span></button>
      </div>
    </div>

${voicePageHtml()}

${doctorPageHtml()}

    <div class="bt-page" data-page="settings" style="display:none">
      <h4 class="bt-set-head">설정</h4>
      <details class="bt-set" id="bt_setgrp_models">
        <summary>${ico('plug')}<span class="bt-set-title"><b>모델 연결</b><small>테스트·평가에 쓸 모델, 테스트 전용 프롬</small></span>${ico('chevron-down')}</summary>
        <div class="bt-set-body">
      <section class="bt-card" id="bt_set_models">
        ${cardHead('Models', '연결')}
        ${field('테스터용 연결', '<select id="bt_testerprofile" class="bt-input"></select>', '생각(Reasoning)을 끈 빠른 모델 추천')}
        ${field('평가용 연결', '<select id="bt_evalprofile" class="bt-input"></select>', '똑똑한 모델 추천')}
        <p class="bt-note">Connection Profiles(연결 프로필) 중에서 골라요. 비워두면 지금 연결된 API를 써요.</p>
        <p class="bt-note" id="bt_samemodel_note"></p>
      </section>
      <section class="bt-card" id="bt_set_testprompt">
        ${cardHead('Test prompt', '테스트 전용 프롬', '자동 테스트에서 봇이 답장하는 동안만 프리셋·연결 프로필을 바꾸고, 끝나면 원래대로 돌려놔요. 평가는 원래 연결로 해요.')}
        ${field('프리셋', '<select id="bt_testpreset" class="bt-input"></select>', '지금 API의 프리셋 목록')}
        ${field('연결 프로필', '<select id="bt_testprofile" class="bt-input"></select>', '선택')}
        <div class="bt-switches">
          ${toggle('testpromptvoice', '말투 검증 샘플 대사에도 적용')}
        </div>
        <p class="bt-note">연결 프로필은 지금 연결 프로필이 선택돼 있을 때만 바꿔요(그래야 끝나고 정확히 되돌릴 수 있어요). 이어하기 비교의 답장도 이 연결 프로필로 만들어요.</p>
      </section>
        </div>
      </details>
      <details class="bt-set" id="bt_setgrp_eval">
        <summary>${ico('scale-balanced')}<span class="bt-set-title"><b>평가</b><small>채점 방식, 언어, 분량</small></span>${ico('chevron-down')}</summary>
        <div class="bt-set-body">
      <section class="bt-card" id="bt_set_eval">
        ${cardHead('Evaluation', '평가')}
        <div class="bt-grid2">
          ${field('응답 언어', '<input id="bt_language" class="bt-input" type="text">')}
          ${field('최근 메시지 수', '<input id="bt_evalmsgs" class="bt-input bt-num" type="number" min="2" max="200">', '평가에 넣을 분량')}
        </div>
        ${field('평가 방식', `<select id="bt_evalmode" class="bt-input">
            <option value="criteria">평가 기준표로 채점 (추천 · 통과/부분/실패)</option>
            <option value="classic">예전 방식 (0~100점 느낌으로)</option>
          </select>`, '기준표는 준비 탭에서 고쳐요')}
        <div class="bt-switches">${toggle('failrecheck', '감점 다시 확인하기 (추천)', '실패·부분 항목만 한 번 더 살펴서, 대화에서 정한 상황(예: “이미 친한 사이”)을 무시한 감점이면 취소해요. 감점을 더하지는 않아요. 실패가 있을 때만 요청이 한 번 늘어요.')}${toggle('passrecheck', '통과 엄격하게 다시 보기 (추천)', '캐릭터·재미 기준의 통과를 한 번 더 살펴서, 흐릿하거나 아무 봇이나 할 수 있는 답장이면 통과를 취소해요. 점수가 후해지는 걸 막아요. 평가마다 요청이 한 번 늘어요.')}${toggle('evaltwice', '두 번 채점해서 합치기', '같은 대화라도 채점이 흔들려요. 두 번 채점하면 더 믿을 만하지만 평가 시간·비용이 두 배예요. 수정 검증은 항상 두 번 채점해요.')}${toggle('subq', '세부 질문으로 채점 (추천)', '원작 기준마다 예/아니요 질문 2~4개를 만들고, 통과·부분·실패를 그 답으로 정해요. 판정이 덜 흔들려요. 기준표를 새로 만들 때부터 적용돼요.')}</div>
        ${field('고칠 문장 언어', `<select id="bt_pastelang" class="bt-input">
            <option value="card">카드와 같은 언어 (추천)</option>
            <option value="ko">한국어</option>
            <option value="en">영어 (토큰 절약 · 가벼운 모델은 말투가 흔들릴 수 있어요)</option>
          </select>`, '복사·적용하는 문장')}
        ${field('웹 검색 방식', `<select id="bt_searchengine" class="bt-input">
            <option value="auto">자동 (키 불필요)</option>
            <option value="serper">Serper (Google, API 키 필요)</option>
            <option value="tavily">Tavily (API 키 필요)</option>
            <option value="serpapi">SerpApi (API 키 필요)</option>
          </select>`)}
        <div class="bt-switches">
          ${toggle('lorebook', '내장 로어북도 평가에 포함')}
          ${toggle('pastelines', '고칠 문장 속 대사는 원래 언어 유지', '설명은 영어로 줄여도, 따옴표 안의 대사는 캐릭터가 채팅에서 쓰는 언어로 남겨서 말투·사투리를 지켜요')}
          ${toggle('loreref', '연결된 로어북을 기준 자료로 쓰기', '평가할 때 로어북 설정과 어긋나는 답장도 찾아요. 원작 자료가 없어도 로어북만으로 평가할 수 있어요.')}
        </div>
        <details class="bt-disclosure bt-disclosure-sm">
          <summary><span>분량 한도 (고급)</span>${ico('chevron-down')}</summary>
          <div class="bt-grid2">
            ${field('원작 자료 최대 글자', '<input id="bt_refmax" class="bt-input bt-num" type="number" min="1000" max="200000" step="1000">')}
            ${field('평가 최대 토큰', '<input id="bt_evaltokens" class="bt-input bt-num" type="number" min="2000" max="64000" step="500">')}
            ${field('프로필 최대 토큰', '<input id="bt_proftokens" class="bt-input bt-num" type="number" min="4000" max="64000" step="500">')}
            ${field('테스트 메시지 최대 토큰', '<input id="bt_testertokens" class="bt-input bt-num" type="number" min="1024" max="16000" step="256">')}
          </div>
          <p class="bt-note">결과가 중간에 잘리면 올리고, 모델이 길이 제한으로 거절하면 내려요. 모르겠으면 그대로 두세요.</p>
        </details>
        <div class="bt-actions bt-actions-end">
          <button type="button" id="bt_ailog_s" class="bt-btn bt-btn-sm">${ico('file-lines')}<span>AI에 보낸 내용 보기</span></button>
        </div>
        <p class="bt-note">최근 AI 요청 5개의 지시문·자료·답을 그대로 보여 줘요. 원작 자료나 캐해 방향이 정말 들어갔는지 확인할 때 쓰세요.</p>
      </section>
        </div>
      </details>
      <details class="bt-set" id="bt_setgrp_apply">
        <summary>${ico('file-import')}<span class="bt-set-title"><b>제안 적용</b><small>카드에 넣는 방식과 검증</small></span>${ico('chevron-down')}</summary>
        <div class="bt-set-body">
      <section class="bt-card" id="bt_set_apply">
        ${cardHead('Apply', '제안 적용', '카드를 고칠 때 어떻게 넣고, 효과를 어떻게 확인할지 정해요.')}
        ${field('넣는 방식', `<select id="bt_applymode" class="bt-input">
            <option value="merge">알맞은 자리에 고쳐 넣기 (추천 · 부딪히는 문장은 바꿈)</option>
            <option value="append">끝에 붙이기</option>
          </select>`)}
        <div class="bt-switches">
          ${toggle('verifyapply', '적용한 뒤 자동으로 검증', '같은 테스트 메시지로 고친 카드를 다시 테스트·평가해서, 좋아졌을 때만 남기고 아니면 되돌려요')}
        </div>
        <div class="bt-grid2">
          ${field('검증 기준', `<select id="bt_verifyrule" class="bt-input">
              <option value="strict">좋아졌을 때만 남기기 (+3점)</option>
              <option value="lenient">나빠졌을 때만 되돌리기 (−3점)</option>
            </select>`)}
          ${field('검증 테스트 횟수', '<input id="bt_verifyruns" class="bt-input bt-num" type="number" min="1" max="4" step="1">', '고친 카드로 돌릴 횟수. 많을수록 정확하지만 오래 걸려요')}
        </div>
        <p class="bt-note">재미 점수가 5점 이상 떨어지면 원작 점수가 올라도 되돌려요. 평가 점수는 매번 ±2~3점쯤 흔들려서, 그 안의 차이는 “차이 없음”으로 봐요.</p>
      </section>
        </div>
      </details>
      <details class="bt-set" id="bt_setgrp_reroll">
        <summary>${ico('gauge')}<span class="bt-set-title"><b>속도와 다시 요청</b><small>자동 리롤, 턴 사이 대기</small></span>${ico('chevron-down')}</summary>
        <div class="bt-set-body">
      <section class="bt-card" id="bt_set_reroll">
        ${cardHead('Timing', '속도와 다시 요청', '응답을 기다리는 동안 패널 아래쪽(접으면 위쪽)에 다시 요청 버튼이 생겨요. 시간을 정해두면 자동으로도 다시 보내요.')}
        <div class="bt-grid2">
          ${field('자동 리롤 (초)', '<input id="bt_rerollsec" class="bt-input bt-num" type="number" min="0" max="1800" step="10">', '0이면 끔')}
          ${field('자동 리롤 횟수', '<input id="bt_rerollmax" class="bt-input bt-num" type="number" min="0" max="5" step="1">', '요청 하나당')}
        </div>
        ${field('턴 사이 대기 (ms)', '<input id="bt_delay" class="bt-input bt-num" type="number" min="0" max="30000" step="100">', '자동 테스트에서 다음 메시지를 보내기 전 쉬는 시간')}
        <p class="bt-note">생각(Reasoning)하는 모델은 긴 평가에 몇 분씩 걸리기도 해요. 너무 짧게 잡으면 멀쩡한 요청도 다시 보내니 2~3분 이상을 추천해요.</p>
      </section>
        </div>
      </details>
      <details class="bt-set" id="bt_setgrp_prompts">
        <summary>${ico('pen-to-square')}<span class="bt-set-title"><b>AI 지시</b><small>지시문에 더할 내용, NSFW</small></span>${ico('chevron-down')}</summary>
        <div class="bt-set-body">
${customPromptCardHtml()}
${nsfwSettingsCardHtml()}
        </div>
      </details>
      <details class="bt-set" id="bt_setgrp_screen">
        <summary>${ico('palette')}<span class="bt-set-title"><b>화면·알림·백업</b><small>색, 글자 크기, 완료 알림, 서버 백업</small></span>${ico('chevron-down')}</summary>
        <div class="bt-set-body">
      <section class="bt-card" id="bt_set_ui">
        ${cardHead('Interface', '화면')}
        <div class="bt-grid2">
          ${field('강조 색', `<select id="bt_accent" class="bt-input">
              <option value="periwinkle">보라빛 파랑 (기본)</option>
              <option value="champagne">샴페인 골드</option>
              <option value="lavender">라벤더</option>
              <option value="sage">세이지</option>
              <option value="rose">로즈</option>
              <option value="ice">아이스 블루</option>
              <option value="theme">테마 색 따르기</option>
            </select>`)}
          ${field('글자 크기', `<select id="bt_textsize" class="bt-input">
              <option value="sm">작게</option>
              <option value="md">보통</option>
              <option value="lg">크게</option>
              <option value="xl">아주 크게</option>
            </select>`, '패널 본문에만')}
        </div>
        <div class="bt-switches">
          ${toggle('automin', '모바일 테스트 중 패널 자동 접기')}
        </div>
        <div class="bt-actions" id="bt_resetpos_row">
          <button type="button" id="bt_resetpos" class="bt-btn bt-btn-sm">${ico('arrows-to-dot')}<span>패널 위치·크기 초기화</span></button>
        </div>
      </section>
      <section class="bt-card" id="bt_set_sound">
        ${cardHead('Sound', '완료 알림', '테스트·평가·검증·진단처럼 오래 걸리는 작업이 끝나면 알려줘요.')}
        <div class="bt-switches">
          ${toggle('soundon', '완료 알림음')}
        </div>
        <div class="bt-grid2 bt-sound-grid">
          ${field('소리', `<select id="bt_soundtype" class="bt-input">${Object.entries(SOUND_TYPES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>`)}
          <div class="bt-field"><label class="bt-field-label">크기 <span class="bt-field-hint" id="bt_soundvol_n"></span></label><input id="bt_soundvol" class="bt-range" type="range" min="0" max="100" step="5"></div>
        </div>
        <div class="bt-actions">
          <button type="button" id="bt_soundtest" class="bt-btn bt-btn-sm">${ico('volume-high')}<span>미리 듣기</span></button>
          <button type="button" id="bt_soundtest_err" class="bt-btn bt-btn-sm">${ico('triangle-exclamation')}<span>실패음 듣기</span></button>
        </div>
        <div class="bt-switches">
          ${toggle('soundonerror', '실패했을 때도 울리기', '실패는 낮은 두 음으로 구분돼요')}
          ${toggle('vibrate', '진동 (모바일)', '안드로이드 크롬 등 진동을 지원하는 기기에서만')}
          ${toggle('notify', '다른 탭에 있을 때 브라우저 알림', '처음 켤 때 브라우저가 허락을 물어봐요')}
        </div>
      </section>
      <section class="bt-card" id="bt_set_backup">
        ${cardHead('Backup', 'ST 서버 백업', '원작 자료·기준표·평가 기록·표시는 이 브라우저에만 저장돼요. 바뀔 때마다 몇 초 뒤 내 SillyTavern 서버의 <code>user/files</code> 폴더에도 복사해 두고, 브라우저 자료가 비었거나 다른 기기에서 더 최근에 저장했으면 자동으로 가져와요.')}
        <div class="bt-switches">
          ${toggle('backupon', 'ST 서버에 자동 백업 (추천)', '하루에 한 개씩 7일치를 따로 남겨요. NSFW 프로필도 함께 저장돼요. 외부로는 보내지 않아요.')}
        </div>
        <p class="bt-note" id="bt_backup_status"></p>
        <div class="bt-actions bt-actions-split">
          <button type="button" id="bt_backup_now" class="bt-btn">${ico('cloud-arrow-up')}<span>지금 백업</span></button>
          <button type="button" id="bt_backup_restore" class="bt-btn">${ico('cloud-arrow-down')}<span>서버에서 가져오기</span></button>
        </div>
        <p class="bt-note">두 기기의 자료가 다르면 캐릭터마다 <b>더 최근에 저장된 쪽</b>을 써요. 아무것도 지우지 않아요. 설정(연결·화면 등)은 SillyTavern이 원래 서버에 저장해요.</p>
      </section>
        </div>
      </details>
    </div>
  </div>

  <div class="bt-resize bt-resize-l" data-edge="l" title="끌어서 폭 조절" aria-hidden="true"></div>
  <div class="bt-resize bt-resize-r" data-edge="r" title="끌어서 폭 조절" aria-hidden="true"></div>
  <div class="bt-resize bt-resize-b" data-edge="b" title="끌어서 높이 조절" aria-hidden="true"></div>
  <div class="bt-resize bt-resize-br" data-edge="br" title="끌어서 크기 조절" aria-hidden="true"></div>
  <footer class="bt-footer" data-state="idle">
    <span class="bt-status-dot" aria-hidden="true"></span>
    <span id="bt_status" class="bt-status">대기 중</span>
    <button type="button" id="bt_reroll" class="bt-btn bt-btn-sm bt-reroll" style="display:none" title="응답이 너무 오래 걸리면 눌러서 같은 요청을 다시 보내요">${ico('rotate-right')}<span>다시 요청</span></button>
    <button type="button" id="bt_retry" class="bt-btn bt-btn-sm bt-retry" style="display:none">${ico('rotate-right')}<span>다시 만들기</span></button>
    <button type="button" id="bt_stop_f" class="bt-btn bt-btn-sm bt-btn-danger bt-stop-f" style="display:none" title="지금 하는 작업을 멈춰요">${ico('stop')}<span>중단</span></button>
  </footer>
</div>`;
    document.body.insertAdjacentHTML('beforeend', html);
    bindPanel();
}

function fillProfileSelect(sel, value) {
    const profiles = getProfiles();
    sel.innerHTML = `<option value="">현재 연결 사용</option>` +
        profiles.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('');
    sel.value = profiles.some(p => p.id === value) ? value : '';
}

function bindPanel() {
    const s = getSettings();

    $id('close').addEventListener('click', () => togglePanel(false));
    $id('minimize').addEventListener('click', () => setMinimized(!$id('panel').classList.contains('bt-min')));
    $id('resetpos').addEventListener('click', resetPanel);
    $id('retry')?.addEventListener('click', () => { const fn = lastRetry; clearRetry(); if (fn && !running) fn(); });
    $id('help').addEventListener('click', toggleGuide);
    $id('gear').addEventListener('click', () => switchTab(curPage === 'settings' ? prevPage : 'settings'));
    makeDraggable();
    // remember which button started a job, so a failure can offer 다시 하기
    $id('panel').addEventListener('click', (e) => {
        if (running || verifying) return;
        const b = e.target.closest('button');
        if (!b || b.closest('.bt-header, .bt-tabs, .bt-footer, .bt-next, .bt-toolseg') || b.classList.contains('disabled')) return;
        lastJobButton = b;
    }, true);

    document.querySelectorAll('#bt_panel .bt-tab').forEach(tab => {
        tab.addEventListener('click', () => switchTab(tab.dataset.tab));
    });

    // Settings bindings
    const bindNum = (id, key) => {
        const el = $id(id);
        el.value = s[key];
        el.addEventListener('change', () => { s[key] = Number(el.value) || defaultSettings[key]; saveSettings(); });
    };
    const bindText = (id, key) => {
        const el = $id(id);
        el.value = s[key];
        el.addEventListener('input', () => { s[key] = el.value; saveSettings(); });
    };
    const bindCheck = (id, key) => {
        const el = $id(id);
        el.checked = !!s[key];
        el.addEventListener('change', () => { s[key] = el.checked; saveSettings(); });
    };
    bindNum('turns', 'turns');
    bindNum('evalmsgs', 'evalMessages');
    bindNum('refmax', 'refMaxChars');
    bindNum('evaltokens', 'evalMaxTokens');
    bindNum('delay', 'delayMs');
    bindNum('testertokens', 'testerMaxTokens');
    bindCheck('automin', 'autoMinimize');
    bindCheck('soundon', 'soundOn');
    bindCheck('soundonerror', 'soundOnError');
    bindCheck('vibrate', 'vibrateOn');
    bindCheck('notify', 'notifyOn');
    $id('notify').addEventListener('change', async (e) => {
        if (!e.target.checked) return;
        if (!('Notification' in window)) { toastr.warning('이 브라우저는 알림을 지원하지 않아요'); e.target.checked = false; s.notifyOn = false; saveSettings(); return; }
        if (Notification.permission !== 'granted') {
            const p = await Notification.requestPermission().catch(() => 'denied');
            if (p !== 'granted') { toastr.warning('브라우저 알림이 허락되지 않았어요'); e.target.checked = false; s.notifyOn = false; saveSettings(); }
        }
    });
    const st = $id('soundtype');
    st.value = SOUND_TYPES[s.soundType] ? s.soundType : 'chime';
    st.addEventListener('change', () => { s.soundType = st.value; saveSettings(); playSound('ok'); });
    const sv = $id('soundvol');
    const svn = $id('soundvol_n');
    sv.value = s.soundVolume;
    const paintVol = () => { svn.textContent = `${sv.value}%`; sv.style.setProperty('--bt-range', `${sv.value}%`); };
    paintVol();
    sv.addEventListener('input', () => { s.soundVolume = Number(sv.value); paintVol(); saveSettings(); });
    sv.addEventListener('change', () => playSound('ok'));
    $id('soundtest').addEventListener('click', () => playSound('ok'));
    $id('soundtest_err').addEventListener('click', () => playSound('error'));
    $id('panel').addEventListener('pointerdown', () => { if (s.soundOn) getAudio(); }, { passive: true });
    const ac = $id('accent');
    ac.value = s.accent;
    $id('panel').dataset.accent = s.accent;
    $id('panel').dataset.textsize = s.textSize || 'md';
    const ts = $id('textsize');
    ts.value = s.textSize || 'md';
    ts.addEventListener('change', () => { s.textSize = ts.value; $id('panel').dataset.textsize = ts.value; saveSettings(); });
    document.querySelectorAll('#bt_panel .bt-jump-btn').forEach(b => b.addEventListener('click', () => scrollPanelTo(document.getElementById(b.dataset.to))));
    // highlight the section currently under the jump bar of the visible page
    const spy = () => {
        const body = $id('body');
        const page = [...document.querySelectorAll('#bt_panel .bt-page')].find(p => p.style.display !== 'none');
        const jumpBtns = page ? [...page.querySelectorAll('.bt-jump-btn')] : [];
        if (!body || !jumpBtns.length) return;
        const line = body.getBoundingClientRect().top + 64;
        let cur = jumpBtns[0];
        for (const b of jumpBtns) {
            const el = document.getElementById(b.dataset.to);
            if (el && el.offsetParent && el.getBoundingClientRect().top <= line) cur = b;
        }
        jumpBtns.forEach(b => b.classList.toggle('active', b === cur));
    };
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (f => setTimeout(f, 16));
    $id('body').addEventListener('scroll', () => { if (!spy.q) { spy.q = raf(() => { spy.q = 0; spy(); }); } }, { passive: true });
    spy();
    ac.addEventListener('change', () => { s.accent = ac.value; $id('panel').dataset.accent = ac.value; applyScheme(); saveSettings(); });
    bindNum('proftokens', 'profileMaxTokens');
    const se = $id('searchengine');
    se.value = s.searchEngine;
    se.addEventListener('change', () => { s.searchEngine = se.value; saveSettings(); });
    bindVoicePage();
    bindNsfwUI();
    bindCustomPromptUI();
    bindDoctorPage();
    bindDietUI();
    $id('ab_runb').addEventListener('click', () => { if (!running) runAbB(); });
    $id('ab_pin').addEventListener('click', () => { if (!running) pinLatestAsA(); });
    const gm = $id('genmode');
    gm.value = s.genMode;
    gm.addEventListener('change', () => { s.genMode = gm.value; saveSettings(); });
    bindText('custom', 'customInstruction');
    bindText('language', 'language');
    bindCheck('newchat', 'newChat');
    bindCheck('autoeval', 'autoEvalAfterTest');
    bindCheck('benchscript', 'benchScript');
    bindCheck('failrecheck', 'failRecheck');
    bindCheck('passrecheck', 'passRecheck');
    bindCheck('backupon', 'backupOn');
    $id('backupon')?.addEventListener('change', () => { renderBackupStatus(); if (getSettings().backupOn) scheduleBackup(); });
    bindCheck('evaltwice', 'evalTwice');
    bindCheck('subq', 'subQuestions');
    $id('subq')?.addEventListener('change', () => renderCriteriaCard());
    $id('benchscript')?.addEventListener('change', async () => { const ch = getCurrentCharacter(); renderBenchNote(ch ? await loadCharData(ch) : null); });
    bindCheck('lorebook', 'includeLorebook');
    bindCheck('loreref', 'loreAsReference');
    bindCheck('pastelines', 'pasteKeepLines');
    const am = $id('applymode');
    am.value = s.applyMode === 'append' ? 'append' : 'merge';
    am.addEventListener('change', () => { s.applyMode = am.value; saveSettings(); });
    bindCheck('verifyapply', 'verifyAfterApply');
    const vr = $id('verifyrule');
    vr.value = s.verifyRule === 'lenient' ? 'lenient' : 'strict';
    vr.addEventListener('change', () => { s.verifyRule = vr.value; saveSettings(); });
    const vn = $id('verifyruns');
    vn.value = s.verifyRuns;
    vn.addEventListener('change', () => { s.verifyRuns = Math.max(1, Math.min(4, Number(vn.value) || 2)); vn.value = s.verifyRuns; saveSettings(); });
    const em = $id('evalmode');
    em.value = s.evalMode === 'classic' ? 'classic' : 'criteria';
    em.addEventListener('change', () => { s.evalMode = em.value; saveSettings(); refreshCollapsibles(); });
    const pl = $id('pastelang');
    pl.value = ['en', 'card', 'ko'].includes(s.pasteLang) ? s.pasteLang : 'card';
    pl.addEventListener('change', () => { s.pasteLang = pl.value; saveSettings(); });

    const scen = $id('scenario');
    scen.value = s.scenario;
    scen.addEventListener('change', () => { s.scenario = scen.value; saveSettings(); });
    const us = $id('userstyle');
    us.value = USER_STYLES[s.userStyle] ? s.userStyle : 'basic';
    us.addEventListener('change', async () => { s.userStyle = us.value; saveSettings(); const ch = getCurrentCharacter(); renderBenchNote(ch ? await loadCharData(ch) : null); });

    bindNum('rerollsec', 'autoRerollSec');
    bindNum('rerollmax', 'autoRerollMax');
    bindCheck('testpromptvoice', 'testPromptVoice');
    const tp = $id('testpreset');
    fillPresetSelect(tp, s.testPreset);
    tp.addEventListener('focus', () => fillPresetSelect(tp, s.testPreset));
    tp.addEventListener('change', () => { s.testPreset = tp.value; saveSettings(); renderTestPromptNote(); });
    $id('reroll').addEventListener('click', requestReroll);
    $id('reroll_h').addEventListener('click', (e) => { e.stopPropagation(); requestReroll(); });
    renderTestPromptNote();
    for (const [id, key] of [['testerprofile', 'testerProfile'], ['evalprofile', 'evalProfile'], ['testprofile', 'testProfile']]) {
        const el = $id(id);
        fillProfileSelect(el, s[key]);
        el.addEventListener('focus', () => fillProfileSelect(el, s[key]));
        el.addEventListener('change', () => { s[key] = el.value; saveSettings(); renderTestPromptNote(); renderSameModelNote(); });
    }
    renderSameModelNote();

    // Source page
    $id('reftext').addEventListener('input', updateRefCount);
    for (const id of ['urls', 'reftext', 'authornote', 'timepoint', 'timepast']) $id(id).addEventListener('change', () => saveSourceFromUI(false));
    $id('savesrc').addEventListener('click', () => saveSourceFromUI(true));
    bindCaehUI();
    bindBuildUI();
    bindCriteriaUI();
    bindLegacyUI();
    bindBotKindUI();
    bindVoiceMember();
    bindKindDoctor();
    $id('fetch').addEventListener('click', onFetchClick);
    $id('guide_hide').addEventListener('click', hideGuide);
    initCollapsibles();
    bindPanelGo();

    // Test page
    $id('run').addEventListener('click', async () => {
        await saveSourceFromUI(false);
        if (pickedTestLangs().length) runLangTests();
        else runTest();
    });
    bindTestLangs();
    $id('stop').addEventListener('click', stopTest);
    $id('stop_f')?.addEventListener('click', stopTest);
    $id('stop_h')?.addEventListener('click', (e) => { e.stopPropagation(); stopTest(); });
    $id('evalchat').addEventListener('click', async () => { await saveSourceFromUI(false); runEvaluation({ useChat: true, range: currentEvalRange() }); });
    $id('evalscope').addEventListener('change', updateEvalScopeUI);
    $id('marks_clear').addEventListener('click', clearChatMarks);
    $id('ailog_r').addEventListener('click', openAiLog);
    $id('ailog_s').addEventListener('click', openAiLog);
    $id('backup_now').addEventListener('click', () => runBackup({ manual: true }));
    $id('backup_restore').addEventListener('click', () => restoreFromServer({ manual: true }));
    updateEvalScopeUI();
    renderBackupStatus();
    $id('evalcard').addEventListener('click', async () => { await saveSourceFromUI(false); runEvaluation({ useChat: false }); });
}

/** The message range picked in the test tab, or null for "recent messages". */
function currentEvalRange() {
    if ($id('evalscope')?.value !== 'range') return null;
    return { from: $id('evalfrom').value, to: $id('evalto').value };
}

function updateEvalScopeUI() {
    const on = $id('evalscope')?.value === 'range';
    if ($id('evalrange_box')) $id('evalrange_box').style.display = on ? '' : 'none';
    if ($id('evalrange_note')) $id('evalrange_note').style.display = on ? '' : 'none';
    const meta = $id('evalscope_meta');
    if (meta) {
        const last = arr(ctx().chat).length - 1;
        meta.textContent = last >= 0 ? `이 채팅 #0~#${last}` : '';
    }
}

/** A new chat starts with "recent messages" again (numbers belong to one chat). */
function resetEvalScope() {
    if ($id('evalscope')) $id('evalscope').value = 'recent';
    if ($id('evalfrom')) $id('evalfrom').value = '';
    if ($id('evalto')) $id('evalto').value = '';
    updateEvalScopeUI();
}

// v4.6: four tabs. 말투(voice) and 진단(doctor) pages share the 도구 tab; settings opens from the gear button.
const TOOL_PAGES = ['voice', 'doctor'];
let curPage = 'source';
let prevPage = 'source';
let lastToolPage = 'voice';

function switchTab(name) {
    if (name === 'tools') name = lastToolPage;
    if (TOOL_PAGES.includes(name)) lastToolPage = name;
    if (name !== 'settings') prevPage = name;
    curPage = name;
    const tab = TOOL_PAGES.includes(name) ? 'tools' : name;
    document.querySelectorAll('#bt_panel .bt-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
    document.querySelectorAll('#bt_panel .bt-page').forEach(p => { p.style.display = p.dataset.page === name ? '' : 'none'; });
    const seg = $id('toolseg');
    if (seg) {
        seg.style.display = tab === 'tools' ? '' : 'none';
        seg.querySelectorAll('.bt-seg-item').forEach(b => b.classList.toggle('active', b.dataset.tool === name));
    }
    const gear = $id('gear');
    if (gear) { gear.classList.toggle('active', name === 'settings'); gear.setAttribute('aria-pressed', String(name === 'settings')); }
    const body = $id('body');
    if (body) body.scrollTop = 0;
    applyScheme();
    renderNextStep();
    if (name === 'doctor') { runDoctorLocal(true); refreshDietList(); renderRescue(); }
    if (name === 'settings') {
        const s = getSettings();
        fillProfileSelect($id('testerprofile'), s.testerProfile);
        fillProfileSelect($id('evalprofile'), s.evalProfile);
        fillProfileSelect($id('testprofile'), s.testProfile);
        fillPresetSelect($id('testpreset'), s.testPreset);
    }
    if (name === 'test') renderTestPromptNote();
    if (name === 'source') fillBuildRefOptions();
}

/** v4.6: the panel has its own light and dark colours. SillyTavern's text colour says which one fits (dark text → light theme). */
function applyScheme() {
    const panel = $id('panel');
    if (!panel) return;
    const fg = probeRgb('var(--SmartThemeBodyColor, #e9e6e1)');
    if (!fg) return;
    const [r, g, b] = fg;
    panel.dataset.scheme = (0.299 * r + 0.587 * g + 0.114 * b) < 128 ? 'light' : 'dark';
    applyThemeAccent(panel);
}

/** v4.8.1: an sRGB colour as [r, g, b] (0-255), read the way the browser resolves it. */
function probeRgb(cssColor) {
    const probe = document.createElement('span');
    probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;color:${cssColor}`;
    document.body.appendChild(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    const m = c.replace(/^color\(srgb/, '').match(/[\d.]+/g);
    if (!m || m.length < 3) return null;
    const k = /^color\(/.test(c) ? 255 : 1;
    return m.slice(0, 3).map(v => Number(v) * k);
}

/**
 * v4.8.1: "테마 색 따르기" uses SillyTavern's quote colour, which can be light or dark, so the fixed text colours
 * for it could vanish. Picks black or white text on the accent, and darkens (light panel) or lightens (dark panel)
 * accent-coloured text until it reads on the panel's grey tiles and accent-tinted tags. Other accents use the stylesheet as is.
 */
function applyThemeAccent(panel) {
    const props = ['--bt-on-accent', '--bt-accent-ink'];
    const q = panel.dataset.accent === 'theme' ? probeRgb('var(--SmartThemeQuoteColor, #e18a24)') : null;
    if (!q) { props.forEach(p => panel.style.removeProperty(p)); return; }
    const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const lum = c => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const light = panel.dataset.scheme === 'light';
    const tile = light ? [236, 237, 240] : [35, 36, 40]; // --bt-surface-2 of design A
    const tinted = tile.map((v, i) => v + (q[i] - v) * 0.18); // an accent-tinted tag on that tile
    const toward = light ? [0, 0, 0] : [255, 255, 255];
    const reads = c => ratio(c, tile) >= 4.8 && ratio(c, tinted) >= 4.8;
    let ink = q;
    for (let t = 0.05; t <= 1.001 && !reads(ink); t += 0.05) ink = q.map((v, i) => v + (toward[i] - v) * t);
    const rgb = c => `rgb(${c.map(v => Math.round(v)).join(', ')})`;
    panel.style.setProperty('--bt-on-accent', ratio(q, [0, 0, 0]) >= ratio(q, [255, 255, 255]) ? '#000000' : '#ffffff');
    panel.style.setProperty('--bt-accent-ink', rgb(ink));
}

/** v4.6: one line under the tabs that says what to do next on this page. */
function renderNextStep() {
    const box = $id('next');
    if (!box) return;
    const hasRef = !!($id('reftext')?.value || '').trim();
    const res = $id('result');
    const hasResult = !!res && !!res.firstElementChild && !res.querySelector(':scope > .bt-empty');
    let text = '';
    let go = null;
    if (curPage === 'settings') { text = '바꾸면 바로 저장돼요.'; go = [`tab:${prevPage}`, 'arrow-left', '돌아가기']; }
    else if (!getCurrentCharacter()) text = '캐릭터와 1:1 채팅을 열면 쓸 수 있어요.';
    else if (curPage === 'source') {
        if (hasRef) { text = '자료가 준비됐어요. 이제 테스트해 보세요.'; go = ['tab:test', 'flask', '테스트로']; }
        else { text = '원작 위키 링크를 넣으면 원작과 비교해서 평가해요.'; go = ['el:bt_urls', 'link', '링크 넣기']; }
    } else if (curPage === 'test') {
        if (running) text = '진행 중이에요. 끝나면 결과 탭에 나와요.';
        else { text = hasRef ? '준비됐어요. 테스트를 시작해 보세요.' : '원작 자료가 없어도 테스트는 돼요. 원작과 비교만 빠져요.'; go = ['click:bt_run', 'play', '테스트 시작']; }
    } else if (curPage === 'result') {
        if (!hasResult) { text = '아직 결과가 없어요. 테스트를 돌리면 여기에 나와요.'; go = ['tab:test', 'flask', '테스트로']; }
        else if (res.querySelector(':scope > .bt-card-warn')) { text = '결과를 다 읽지 못했어요. 테스트 탭에서 한 번 더 평가해 보세요.'; go = ['tab:test', 'flask', '테스트로']; }
        else if ($id('fixfirst')) { text = '먼저 고칠 것부터 하나씩 카드에 넣어 보세요.'; go = ['el:bt_fixfirst', 'arrow-down', '보러 가기']; }
        else text = '점수와 기준별 근거를 확인해 보세요.';
    } else if (curPage === 'voice') text = '원작 대사와 비교해서 말투·성격이 맞는지 봐요.';
    else if (curPage === 'doctor') text = '카드를 진단하고, 겹치는 문장과 토큰을 줄여요.';
    box.innerHTML = `<span class="bt-next-label">지금 할 일</span><span class="bt-next-text">${escapeHtml(text)}</span>`
        + (go ? `<button type="button" class="bt-btn bt-btn-sm bt-next-btn" data-bt-go="${go[0]}">${ico(go[1])}<span>${go[2]}</span></button>` : '');
}

