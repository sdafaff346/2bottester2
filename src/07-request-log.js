// ---------------------------------------------------------------------------
// AI request log (v4.5): the last few requests exactly as sent, so the creator can check
// what the grader actually read. Kept in memory only (gone after a reload); API keys are
// never part of these texts.
// ---------------------------------------------------------------------------

const AI_LOG_MAX = 5;
const aiLog = [];

function logAiRequest({ system, prompt, profileId, maxTokens }) {
    const label = String($id('status')?.textContent || '').replace(/\s*\(\d+초\)\s*$/, '').trim();
    const profile = profileId ? (getProfiles().find(p => p.id === profileId)?.name || '연결 프로필') : '지금 연결된 API';
    const rec = { time: Date.now(), label, profile, maxTokens, system: String(system ?? ''), prompt: String(prompt ?? ''), answer: null, error: '', ms: 0 };
    aiLog.unshift(rec);
    aiLog.length = Math.min(aiLog.length, AI_LOG_MAX);
    return rec;
}

function aiLogHtml() {
    if (!aiLog.length) return '<p class="bt-note">아직 보낸 요청이 없어요. 평가나 진단을 한 번 돌린 뒤 다시 열어 주세요. 새로고침하면 목록이 비워져요.</p>';
    const len = (t) => `${String(t || '').length.toLocaleString()}자`;
    return aiLog.map((r, i) => `
        <details class="bt-ailog-item" ${i === 0 ? 'open' : ''}>
          <summary><span><b>${escapeHtml(r.label || 'AI 요청')}</b><small>${new Date(r.time).toLocaleTimeString()} · ${escapeHtml(r.profile)} · 최대 ${Number(r.maxTokens || 0).toLocaleString()} 토큰${r.answer !== null || r.error ? ` · ${Math.max(0, Math.round(r.ms / 1000))}초` : ' · 기다리는 중'}${r.error ? ' · 실패' : ''}</small></span>${ico('chevron-down')}</summary>
          <div class="bt-ailog-body">
            <div class="bt-ailog-head"><span>지시문 (system) · ${len(r.system)}</span><button type="button" class="menu_button bt-ailog-copy" data-i="${i}" data-k="system">${ico('copy')}<span>복사</span></button></div>
            <pre class="bt-ailog-pre">${escapeHtml(r.system)}</pre>
            <div class="bt-ailog-head"><span>보낸 자료 (prompt) · ${len(r.prompt)}</span><button type="button" class="menu_button bt-ailog-copy" data-i="${i}" data-k="prompt">${ico('copy')}<span>복사</span></button></div>
            <pre class="bt-ailog-pre">${escapeHtml(r.prompt)}</pre>
            ${r.error ? `<p class="bt-apply-warn">${ico('triangle-exclamation')} ${escapeHtml(r.error)}</p>` : ''}
            ${r.answer !== null ? `<div class="bt-ailog-head"><span>AI 답 · ${len(r.answer)}</span><button type="button" class="menu_button bt-ailog-copy" data-i="${i}" data-k="answer">${ico('copy')}<span>복사</span></button></div>
            <pre class="bt-ailog-pre">${escapeHtml(truncate(r.answer, 20000))}</pre>` : ''}
          </div>
        </details>`).join('');
}

/** Popup with the recent AI requests (system + prompt + answer). */
async function openAiLog() {
    const c = ctx();
    const wrap = document.createElement('div');
    wrap.className = 'bt-ailog';
    wrap.innerHTML = `<h3>AI에 보낸 내용</h3>
        <p class="bt-note">최근 요청 ${AI_LOG_MAX}개를 보낸 그대로 보여 줘요. 원작 자료·캐해 방향·채팅이 제대로 들어갔는지 확인할 때 쓰세요. 이 기기 메모리에만 있고 새로고침하면 사라져요.</p>
        ${aiLogHtml()}`;
    wrap.querySelectorAll('.bt-ailog-copy').forEach(b => b.addEventListener('click', (e) => {
        e.preventDefault();
        const r = aiLog[Number(b.dataset.i)];
        if (r) copyText(String(r[b.dataset.k] ?? ''));
    }));
    if (c.callGenericPopup) await c.callGenericPopup(wrap, c.POPUP_TYPE.TEXT, '', { wide: true, large: true, allowVerticalScrolling: true, okButton: '닫기' });
}

async function callLLMOnce(opts) {
    return rerollable((signal) => callLLMRaw(opts, signal));
}

