// ---------------------------------------------------------------------------
// Before / after comparison by hand (test tab)
// ---------------------------------------------------------------------------

function abPanelHtml() {
    return `
      <section class="bt-card" id="bt_ab_card">
        ${cardHead('', '직접 고친 뒤 비교', '카드를 손으로 고쳤을 때 써요. 고치기 전에 한 테스트와 같은 메시지로 다시 테스트해서 점수와 답장을 나란히 보여 줘요.')}
        <div id="bt_ab_status" class="bt-ab-status"></div>
        <div class="bt-actions bt-actions-split">
          <button type="button" id="bt_ab_runb" class="bt-btn bt-btn-primary">${ico('code-compare')}<span>고친 카드로 테스트</span></button>
          <button type="button" id="bt_ab_pin" class="bt-btn">${ico('thumbtack')}<span>최근 테스트를 수정 전으로</span></button>
        </div>
      </section>`;
}

function renderAbPanel(data) {
    const el = $id('ab_status');
    if (!el) return;
    const runs = data?.runs || [];
    const a = runs.find(r => r.id === data?.abBaselineId);
    const latest = runs[0];
    const fmt = (r) => `${new Date(r.time).toLocaleString()} · ${r.script.length}턴${r.eval ? ` · <b style="color:${scoreColor(r.eval.overall)}">${r.eval.overall}%</b>` : ' · 평가 전'}`;
    el.innerHTML = a
        ? `<div class="bt-ab-row"><span class="bt-ab-badge">수정 전</span><span>${fmt(a)}</span></div>
           ${latest && latest.id !== a.id ? `<div class="bt-ab-row"><span class="bt-ab-badge bt-ab-badge-b">최근</span><span>${fmt(latest)}</span></div>` : ''}`
        : '<p class="bt-note">아직 수정 전 테스트가 없어요. 카드를 고치기 전에 자동 테스트에서 테스트를 한 번 돌려 주세요.</p>';
    $id('ab_runb')?.classList.toggle('disabled', !a || running);
    $id('ab_pin')?.classList.toggle('disabled', !latest || (a && latest.id === a.id) || running);
}

async function runAbB() {
    const char = getCurrentCharacter();
    if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
    const cd = await loadCharData(char);
    const a = arr(cd.runs).find(r => r.id === cd.abBaselineId);
    if (!a) { toastr.warning('수정 전 테스트가 없어요. 카드를 고치기 전에 테스트를 한 번 돌려 주세요.'); return; }
    if (!a.eval) {
        toastr.info('수정 전 테스트가 아직 평가 전이라 점수는 비교할 수 없어요. 답장만 나란히 보여 줄게요.');
    }
    await runTest(a.script.length, { script: a.script, role: 'B' });
}

async function pinLatestAsA() {
    const char = getCurrentCharacter();
    if (!char) return;
    const cd = await loadCharData(char);
    if (!cd.runs?.length) return;
    cd.abBaselineId = cd.runs[0].id;
    await saveCharData(char, cd);
    renderAbPanel(cd);
    toastr.success('최근 테스트를 수정 전으로 정했어요');
}

function renderAbCompare(data) {
    const el = $id('ab_compare');
    if (!el) return;
    const last = data?.abLast;
    const runs = data?.runs || [];
    const a = runs.find(r => r.id === last?.a);
    const b = runs.find(r => r.id === last?.b);
    if (!a || !b) { el.innerHTML = ''; return; }
    const sa = a.eval ? Number(a.eval.overall) || 0 : null;
    const sb = b.eval ? Number(b.eval.overall) || 0 : null;
    const sameMethod = !a.eval?.crit || !b.eval?.crit || (a.eval.method || '') === (b.eval.method || '');
    const catNames = [...new Set([...arr(a.eval?.categories), ...arr(b.eval?.categories)].map(c => c.name))];
    const catScore = (run, name) => { const c = arr(run.eval?.categories).find(x => x.name === name); return c ? Math.round(Number(c.score) || 0) : null; };
    const rows = catNames.map(n => {
        const x = catScore(a, n); const y = catScore(b, n);
        const d = sameMethod && x !== null && y !== null ? y - x : null;
        return `<div class="bt-ab-cat"><span>${escapeHtml(n)}</span><b>${x ?? '—'}</b><b>${y ?? '—'}</b><span class="bt-delta ${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${d === null ? '' : d === 0 ? '±0' : `${d > 0 ? '+' : ''}${d}`}</span></div>`;
    }).join('');
    const turns = a.script.map((msg, i) => `
        <details class="bt-disclosure bt-ab-turn">
            <summary><span>${i + 1}턴</span><small>${escapeHtml(truncate(msg, 60).replace(/\n/g, ' '))}</small>${ico('chevron-down')}</summary>
            <blockquote class="bt-quote">${escapeHtml(msg)}</blockquote>
            <div class="bt-ab-pair">
                <div><span class="bt-ab-badge">수정 전</span><div class="bt-ab-reply">${escapeHtml(a.replies[i] || '(답장 없음)')}</div></div>
                <div><span class="bt-ab-badge bt-ab-badge-b">수정 후</span><div class="bt-ab-reply">${escapeHtml(b.replies[i] || '(답장 없음)')}</div></div>
            </div>
        </details>`).join('');
    const cdiff = critRunDiff(a.eval, [b.eval], data);
    const critAB = cdiff && (cdiff.up.length || cdiff.down.length) ? `<section class="bt-card bt-crit-changes">${cardHead('', '기준별로 달라진 것')}
        ${cdiff.up.map(x => `<p class="up">${ico('arrow-up')} ${escapeHtml(x.text)} <small>수정 후 나아짐</small></p>`).join('')}
        ${cdiff.down.map(x => `<p class="down">${ico('arrow-down')} ${escapeHtml(x.text)} <small>수정 후 나빠짐${x.weight >= 3 ? ' · ★★★' : ''}</small></p>`).join('')}</section>`
        : cdiff ? `<section class="bt-card bt-summary">${ico('equals')}<div class="bt-prose"><p>기준별 판정은 수정 전과 후가 같아요.</p></div></section>` : '';
    const verdict = !sameMethod && sa !== null && sb !== null ? '수정 전과 후를 매긴 채점 방식이 달라서 점수를 비교할 수 없어요. 수정 전 테스트를 새로 돌려 주세요.'
        : sa === null || sb === null ? '한쪽이 평가 전이라 점수 비교는 못 했어요.'
        : sb - sa >= 3 ? `수정 후가 ${sb - sa}점 더 높아요. 한 번씩만 테스트한 결과라 운일 수도 있어요. 아래 답장도 같이 봐 주세요.`
        : sa - sb >= 3 ? `수정 후가 ${sa - sb}점 낮아요. 한 번씩만 테스트한 결과라 운일 수도 있어요. 아래 답장도 같이 봐 주세요.`
        : '점수 차이가 거의 없어요 (±2점은 평가 오차 범위예요). 아래 답장을 직접 비교해 보세요.';
    el.innerHTML = `
        <section class="bt-card bt-hero bt-hero-dual">
            <div class="bt-hero-pair">
                <div class="bt-hero-cell">${sa === null ? '<div class="bt-ring bt-ring-md"></div>' : ringHtml(sa, 'md')}<span class="bt-hero-caption">수정 전</span></div>
                <div class="bt-hero-cell">${sb === null ? '<div class="bt-ring bt-ring-md"></div>' : ringHtml(sb, 'md')}<span class="bt-hero-caption">수정 후 ${sa !== null && sb !== null && sameMethod ? deltaHtml(sb, sa) : ''}</span></div>
            </div>
            <div class="bt-hero-meta bt-hero-meta-center">
                <h3>수정 전·후 비교</h3>
                <div class="bt-hero-sub"><span>같은 메시지 ${a.script.length}턴</span></div>
            </div>
        </section>
        <section class="bt-card bt-summary">${ico('scale-balanced')}<div class="bt-prose"><p>${escapeHtml(verdict)}</p></div></section>
        ${critAB}
        ${rows ? `<section class="bt-card">${cardHead('', '항목별 비교')}<div class="bt-ab-cats"><div class="bt-ab-cat bt-ab-head"><span>항목</span><b>전</b><b>후</b><span>차이</span></div>${rows}</div></section>` : ''}
        ${a.eval?.summary || b.eval?.summary ? `<section class="bt-card">${cardHead('', '총평 비교')}
            <div class="bt-ab-pair"><div><span class="bt-ab-badge">수정 전</span><div class="bt-prose">${prose(a.eval?.summary || '')}</div></div><div><span class="bt-ab-badge bt-ab-badge-b">수정 후</span><div class="bt-prose">${prose(b.eval?.summary || '')}</div></div></div></section>` : ''}
        <section class="bt-card">${cardHead('', '턴별 답장 비교', '같은 메시지에 수정 전과 후가 어떻게 답했는지 펼쳐서 보세요.')}${turns}</section>
        <div class="bt-actions bt-actions-end"><button type="button" id="bt_ab_newa" class="bt-btn">${ico('thumbtack')}<span>이 결과를 다음 비교의 수정 전으로</span></button></div>`;
    $id('ab_newa')?.addEventListener('click', async () => {
        const char = getCurrentCharacter();
        const cd = await loadCharData(char);
        cd.abBaselineId = b.id;
        await saveCharData(char, cd);
        renderAbPanel(cd);
        toastr.success('다음 비교부터 이 결과를 수정 전으로 써요');
    });
}


