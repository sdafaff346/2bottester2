// ---------------------------------------------------------------------------
// Before / after comparison by hand (test tab). v4.37.0: both cards are tested several times, because the same card
// gets a different score every time. The old card is put back only while it is tested.
// ---------------------------------------------------------------------------

function abPanelHtml() {
    return `
      <section class="bt-card" id="bt_ab_card">
        ${cardHead('', '직접 고친 뒤 비교', '카드나 로어북을 손으로 고쳤을 때 써요. 같은 메시지로 수정 전과 후를 여러 번씩 테스트해서 비교해요.')}
        <div id="bt_ab_status" class="bt-ab-status"></div>
        <div class="bt-actions bt-actions-split">
          <button type="button" id="bt_ab_runb" class="bt-btn bt-btn-primary">${ico('code-compare')}<span>고친 카드로 테스트</span></button>
          <button type="button" id="bt_ab_pin" class="bt-btn">${ico('thumbtack')}<span>최근 테스트를 수정 전으로</span></button>
        </div>
        <p class="bt-note">이미 한 테스트는 다시 쓰고, 모자란 만큼만 더 해요. 횟수는 설정의 <b>비교 테스트 횟수</b>에서 바꿔요.</p>
      </section>`;
}

function renderAbPanel(data) {
    const el = $id('ab_status');
    if (!el) return;
    const runs = data?.runs || [];
    const a = runs.find(r => r.id === data?.abBaselineId);
    const latest = runs[0];
    const busy = running || !!verifying;
    const fmt = (r) => `${whenText(r.time)} · ${r.script.length}턴${r.eval ? ` · <b style="color:${scoreColor(r.eval.overall)}">${scoreText(r.eval.overall)}</b>` : ' · 평가 전'}`;
    el.innerHTML = a
        ? `<div class="bt-ab-row"><span class="bt-ab-badge">수정 전</span><span>${fmt(a)}</span></div>
           ${latest && latest.id !== a.id ? `<div class="bt-ab-row"><span class="bt-ab-badge bt-ab-badge-b">최근</span><span>${fmt(latest)}</span></div>` : ''}`
        : '<p class="bt-note">아직 수정 전 테스트가 없어요. 카드를 고치기 전에 자동 테스트에서 테스트를 한 번 돌려 주세요.</p>';
    $id('ab_runb')?.classList.toggle('disabled', !a || busy);
    $id('ab_pin')?.classList.toggle('disabled', !latest || (a && latest.id === a.id) || busy);
}

/** The remembered card a test was made on. */
const versionOfRun = (cd, run) => (run?.cardHash ? arr(cd.cardVersions).findLast(v => v.hash === run.cardHash && (!run.loreHash || v.loreHash === run.loreHash)) : null) || null;

/**
 * What was changed by hand between the test and now, as items setCardSide can switch.
 * { items, now: { hash, loreHash }, why } — why = the old card cannot be put back for more tests.
 */
async function abChanges(char, cd, a) {
    const fields = cardFieldsNow(char);
    const lore = await loreStateOf(char);
    const now = { hash: fields ? fieldsHash(fields) : '', loreHash: lore?.hash || '' };
    const v = versionOfRun(cd, a);
    if (!fields || !v) return { items: [], now, why: '수정 전 카드가 기억에 남아 있지 않아서' };
    if (!editorBelongsTo(char)) return { items: [], now, why: '캐릭터 편집 화면이 열려 있지 않아서' };
    const items = LEGACY_FIELDS.filter(([k]) => (v.fields[k] || '').trim() !== (fields[k] || '').trim())
        .map(([k, label]) => ({ kind: 'field', field: k, label, before: v.fields[k] || '', after: fields[k] || '' }));
    if (a.loreHash && a.loreHash !== now.loreHash) {
        const d = loreRowsTo(cd, v, lore);
        if (!d || d.otherWorld) return { items: [], now, why: d ? '수정 전과 다른 로어북이 연결돼 있어서' : '수정 전 로어북이 기억에 남아 있지 않아서' };
        // before / after are swapped: here "after" is what the creator has now
        items.push({ kind: 'lore-back', world: lore.world, label: '로어북', rows: d.rows.map(r => ({ ...r, before: r.after, after: r.before })) });
    }
    return { items, now, why: items.length ? '' : '카드와 로어북이 수정 전과 같아서' };
}

/** Evaluated tests with the same messages, the same card and today's way of grading. */
function abRunsOn(cd, script, state) {
    const items = critItems(cd);
    const classic = getSettings().evalMode === 'classic';
    const sheet = classic ? '' : critHash(items);
    const method = critMethod(getSettings().subQuestions && items.some(x => arr(x.qs).length), getSettings().passRecheck, items.some(x => x.group === CRIT_FUN_GROUP));
    const graded = (e) => (classic ? !e.crit : !e.crit || (e.sheet === sheet && (e.method || '') === method));
    return arr(cd.runs).filter(r => r.eval && !r.lang && r.cardHash && r.cardHash === state.hash
        && (!r.loreHash || !state.loreHash || r.loreHash === state.loreHash)
        && JSON.stringify(r.script) === JSON.stringify(script) && graded(r.eval));
}

const meanOf = (list) => (list.length ? list.reduce((t, x) => t + x, 0) / list.length : null);

/** The numbers of one side, kept with the comparison: the tests themselves leave the list after a while. */
function abSide(runs) {
    const cats = {};
    for (const r of runs) for (const c of arr(r.eval.categories)) if (Number.isFinite(Number(c.score))) (cats[c.name] ||= []).push(Number(c.score));
    return { ids: runs.map(r => r.id), scores: runs.map(r => Number(r.eval.overall)).filter(Number.isFinite), cats: Object.fromEntries(Object.entries(cats).map(([k, l]) => [k, Math.round(meanOf(l))])) };
}

/** Compares the tests of both sides and shows the result. */
async function publishAb(char, a, before, after, why) {
    if (!after.length) return;
    // e.g. the pass re-check failed in one test: that score is more lenient and cannot be compared
    const method = (r) => r.eval?.method || '';
    const best = [...before, ...after].map(method).sort((x, y) => y.length - x.length)[0] || '';
    const A = before.filter(r => r.eval && method(r) === best); const B = after.filter(r => r.eval && method(r) === best);
    const cd = await loadCharData(char);
    const classic = getSettings().evalMode === 'classic';
    const result = A.length && B.length ? judgeFix({ items: classic ? [] : critItems(cd), a: A.map(r => r.eval), b: B.map(r => r.eval) }) : null;
    cd.abLast = { a: a.id, b: (B[0] || after[0]).id, sides: { a: abSide(A), b: abSide(B) }, result, crit: [...A, ...B].some(r => r.eval.crit), why: why || '' };
    await saveCharData(char, cd);
    if (!isOpenChar(char)) return;
    renderAbCompare(cd);
    switchTab('result');
    scrollPanelTo($id('ab_compare'));
}

/** A comparison that a reload cut off left the old card in place: puts the creator's own version back. */
async function recoverAbSwap() {
    const char = getCurrentCharacter();
    if (!char || running || verifying) return;
    const cd = await loadCharData(char);
    const items = arr(cd.abSwap);
    if (!items.length || (items.some(x => x.kind === 'field') && !editorBelongsTo(char))) return;
    if (running || verifying) return;
    try {
        const { put, unknown } = await restoreAfterSide(items);
        const now = await loadCharData(char);
        now.abSwap = unknown.length ? unknown : null; // a part that could not be read is tried again later
        await saveCharData(char, now);
        if (put) toastr.info('비교가 중간에 끊겨서 수정 전 카드가 들어 있었어요. 고친 카드로 되돌려 놨어요.', '봇 테스터', { timeOut: 9000 });
    } catch (e) { console.warn(LOG, 'comparison not undone yet', e); }
}

/** more = one more test on each side. */
async function runAbB({ more = false } = {}) {
    if (running || verifying) { toastr.warning('이미 테스트·검증이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
    await recoverAbSwap();
    if (running || verifying) return;
    const origChat = ctx().getCurrentChatId?.() || '';
    verifying = { itemId: 'ab', step: '준비' };
    stopRequested = false;
    const step = (t) => { verifying.step = t; renderActiveStrip(); };
    const still = () => { if (getCurrentCharacter()?.avatar !== char.avatar) throw new Error('그사이 다른 캐릭터로 바뀌었어요'); };
    let a = null; let before = []; let after = []; let why = '';
    try {
        updateRunState();
        if (!await flushCardSaves(char)) throw new Error('카드 저장이 확인되지 않았어요');
        if (arr((await loadCharData(char)).abSwap).length) throw new Error('지난 비교 때 넣은 수정 전 글을 아직 되돌리지 못했어요. 캐릭터 편집 화면을 한 번 연 뒤 다시 눌러 주세요');
        let cd = await recordCardVersion(char, await loadCharData(char)); // what the creator wrote is safe before anything is swapped
        a = arr(cd.runs).find(r => r.id === cd.abBaselineId);
        if (!a) { toastr.warning('수정 전 테스트가 없어요. 카드를 고치기 전에 테스트를 한 번 돌려 주세요.'); return; }
        const script = a.script;
        const change = await abChanges(char, cd, a);
        why = change.why;
        const same = !change.items.length && a.cardHash === change.now.hash && (!a.loreHash || a.loreHash === change.now.loreHash);
        before = same ? [a].filter(r => abRunsOn(cd, script, change.now).includes(r)) : abRunsOn(cd, script, { hash: a.cardHash, loreHash: a.loreHash });
        after = same ? [] : abRunsOn(cd, script, change.now); // same card: something else changed (model, preset), so every test is new
        if (!a.eval && why) { before = []; toastr.info('수정 전 테스트가 아직 평가 전이라 점수는 비교할 수 없어요. 답장만 나란히 보여 줄게요.'); }
        // nothing to compare scores with: one test is enough to read the replies side by side
        const n = why && !before.length ? 1 : Math.min(VERIFY_MAX, more ? Math.max(before.length, after.length) + 1 : verifyCount());
        before = before.slice(0, n); after = after.slice(0, n);
        const needA = why ? 0 : n - before.length;
        const total = needA + n - after.length;
        if (total) toastr.info(`테스트를 ${total}번 해요 (수정 전 ${needA}번, 수정 후 ${n - after.length}번)`);
        let done = 0;
        const test = async (list, side) => {
            const label = `${side} ${list.length + 1}/${n}`;
            step(`${label} · 전체 ${++done}/${total}`);
            const run = await runVerifyTest(label, script, side === '수정 전');
            if (!run?.eval) throw new Error(stopRequested ? '중단했어요' : '테스트가 중간에 멈췄어요');
            still();
            list.push(run);
        };
        if (needA) {
            cd = await loadCharData(char);
            cd.abSwap = change.items;
            // without this note a reload in the middle would leave the old card in place for good
            if (await saveCharData(char, cd) === false) throw new Error('되돌릴 때 쓸 기록을 저장하지 못해서 카드를 바꾸지 않았어요');
            try {
                await setCardSide(change.items, 'before');
                while (before.length < n) await test(before, '수정 전');
            } finally {
                still(); // another character is open: put back when this one is opened again
                const { unknown } = await restoreAfterSide(change.items);
                for (const x of change.items) if (await cardSideNow(x) !== 'after') toastr.warning(`테스트하는 동안 ${x.label} 내용이 바뀌어서 그대로 뒀어요. 테스트 전 글은 도구 → 캐붕 응급처치의 예전 카드에 있어요.`, '봇 테스터', { timeOut: 12000 });
                cd = await loadCharData(char);
                cd.abSwap = unknown.length ? unknown : null;
                await saveCharData(char, cd);
            }
        }
        while (after.length < n) await test(after, '수정 후');
        verifying = null;
        await reopenChat(origChat);
        await publishAb(char, a, before, after, why);
        setStatus('✅ 수정 전·후 비교 끝');
        try { notifyFinish('ok', '수정 전·후 비교 끝'); } catch { /* optional */ }
    } catch (e) {
        console.error(LOG, e);
        verifying = null;
        setStatus(`⏹ 비교를 끝내지 못했어요: ${e.message}`);
        toastr.warning(`비교를 끝내지 못했어요: ${e.message}. 끝난 테스트는 남아 있어서 다시 누르면 이어서 해요.`, '봇 테스터', { timeOut: 9000 });
        if (getCurrentCharacter()?.avatar === char.avatar) await reopenChat(origChat);
    } finally {
        verifying = null;
        renderActiveStrip();
        updateRunState();
        if (isOpenChar(char)) renderAbPanel(await loadCharData(char));
    }
}

async function pinLatestAsA() {
    const char = getCurrentCharacter();
    if (!char) return;
    const cd = await loadCharData(char);
    if (!cd.runs?.length) return;
    cd.abBaselineId = cd.runs[0].id;
    if (await saveCharData(char, cd) === false) return;
    renderAbPanel(cd);
    toastr.success('최근 테스트를 수정 전으로 정했어요');
}

const AB_REC_LABEL = { keep: '수정 후가 더 나아요', revert: '수정 전이 더 나아요', more: '한 번 더 테스트해야 알 수 있어요', look: '뚜렷한 차이가 없어요' };
const AB_REC_TEXT = {
    better: '여러 번 테스트해도 수정 후가 더 좋았어요.',
    'score-down': '여러 번 테스트해도 수정 후 점수가 더 낮았어요.',
    'no-target': '점수가 조금 달라도 같은 카드에서 나올 수 있는 차이예요. 아래 답장을 보고 골라 주세요.',
};

/** The verdict of a comparison made since v4.37.0: { rec, label, text }. */
function abVerdict(last) {
    const r = last.result; const nA = last.sides.a.scores.length; const nB = last.sides.b.scores.length;
    if (!r) return { rec: 'look', label: '점수는 비교하지 못했어요', text: `${nA || nB ? '수정 전과 후를 같은 방식으로 채점한 테스트가 없어요.' : '평가가 끝난 테스트가 없어요.'} 아래 답장을 직접 비교해 주세요.` };
    if (r.code === 'few') return last.why
        ? { rec: 'look', label: '아직 확실하지 않아요', text: `${last.why} 수정 전 테스트를 더 하지 못했어요. 한 번뿐인 점수는 운에 따라 달라지니 아래 답장도 같이 봐 주세요.` }
        : { rec: 'more', label: AB_REC_LABEL.more, text: FIX_REC_TEXT.few };
    return { rec: r.rec, label: AB_REC_LABEL[r.rec], text: AB_REC_TEXT[r.code] || FIX_REC_TEXT[r.code] || '' };
}

function renderAbCompare(data) {
    const el = $id('ab_compare');
    if (!el) return;
    const last = data?.abLast;
    const runs = data?.runs || [];
    const a = runs.find(r => r.id === last?.a);
    const b = runs.find(r => r.id === last?.b);
    if (!last || ((!a || !b) && !last.sides)) { el.innerHTML = ''; return; }
    // a comparison made before v4.37.0 had one test on each side
    const sides = last.sides || { a: abSide(a.eval ? [a] : []), b: abSide(b.eval ? [b] : []) };
    const mean = (s) => (s.scores.length ? Math.round(meanOf(s.scores)) : null);
    const sa = mean(sides.a); const sb = mean(sides.b);
    const sameMethod = !!last.sides || !a.eval?.crit || !b.eval?.crit || (a.eval.method || '') === (b.eval.method || '');
    const rows = [...new Set([...Object.keys(sides.a.cats), ...Object.keys(sides.b.cats)])].map(n => {
        const x = sides.a.cats[n] ?? null; const y = sides.b.cats[n] ?? null;
        const d = sameMethod && x !== null && y !== null ? y - x : null;
        return `<div class="bt-ab-cat"><span>${escapeHtml(n)}</span><b>${x ?? '—'}</b><b>${y ?? '—'}</b><span class="bt-delta ${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${d === null ? '' : d === 0 ? '±0' : `${d > 0 ? '+' : ''}${d}`}</span></div>`;
    }).join('');
    const pick = (s, one) => { const l = runs.filter(r => s.ids.includes(r.id)); return l.length ? l : one ? [one] : []; };
    const As = pick(sides.a, a); const Bs = pick(sides.b, b);
    const replies = (list, label, cls, i) => list.map((r, k) => `<span class="bt-ab-badge ${cls}">${label}${list.length > 1 ? ` ${k + 1}` : ''}</span><div class="bt-ab-reply">${escapeHtml(r.replies[i] || '(답장 없음)')}</div>`).join('');
    const turns = As.length && Bs.length ? As[0].script.map((msg, i) => `
        <details class="bt-disclosure bt-ab-turn">
            <summary><span>${i + 1}턴</span><small>${escapeHtml(truncate(msg, 60).replace(/\n/g, ' '))}</small>${ico('chevron-down')}</summary>
            <blockquote class="bt-quote">${escapeHtml(msg)}</blockquote>
            <div class="bt-ab-pair"><div>${replies(As, '수정 전', '', i)}</div><div>${replies(Bs, '수정 후', 'bt-ab-badge-b', i)}</div></div>
        </details>`).join('') : '';
    const r = last.result;
    const cdiff = last.sides ? (r && r.code !== 'few' && last.crit ? r : null) : critRunDiff(a.eval, [b.eval], data);
    const line = (list, cls, icon, word) => arr(list).map(x => `<p class="${cls}">${ico(icon)} ${escapeHtml(x.text)} <small>${word}${x.weight >= 3 ? ' · ★★★' : ''}</small></p>`).join('');
    const critAB = !cdiff ? '' : cdiff.up.length || cdiff.down.length || arr(cdiff.shaky).length ? `<section class="bt-card bt-crit-changes">${cardHead('', '기준별로 달라진 것')}
        ${line(cdiff.down, 'down', 'arrow-down', '수정 후 나빠짐')}${line(cdiff.shaky, '', 'question', '흔들림')}${line(cdiff.up, 'up', 'arrow-up', '수정 후 나아짐')}</section>`
        : `<section class="bt-card bt-summary">${ico('equals')}<div class="bt-prose"><p>${last.sides ? '뚜렷하게 달라진 기준은 없어요.' : '기준별 판정은 수정 전과 후가 같아요.'}</p></div></section>`;
    const v = last.sides ? abVerdict(last) : { rec: 'look', label: '한 번씩만 테스트한 예전 비교예요', text: sa === null || sb === null ? '한쪽이 평가 전이라 점수 비교는 못 했어요.' : sameMethod ? '점수 차이가 운일 수 있어요. 고친 카드로 테스트를 다시 누르면 여러 번씩 비교해요.' : '수정 전과 후를 매긴 채점 방식이 달라서 점수를 비교할 수 없어요.' };
    const cell = (s, score, word) => `<div class="bt-hero-cell">${score === null ? '<div class="bt-ring bt-ring-md"></div>' : ringHtml(score, 'md')}<span class="bt-hero-caption">${word}</span><small class="bt-ab-range">${s.scores.length > 1 ? `${s.scores.length}번 평균 · ${s.scores.map(x => Math.round(x)).join(', ')}점` : s.scores.length ? '1번 테스트' : '평가 전'}</small></div>`;
    const canMore = last.sides && r && !last.why && Math.max(sides.a.scores.length, sides.b.scores.length) < VERIFY_MAX && a && a.id === data.abBaselineId;
    el.innerHTML = `
        <section class="bt-card bt-hero bt-hero-dual">
            <div class="bt-hero-pair">
                ${cell(sides.a, sa, '수정 전')}
                ${cell(sides.b, sb, `수정 후 ${sa !== null && sb !== null && sameMethod ? deltaHtml(sb, sa) : ''}`)}
            </div>
            <div class="bt-hero-meta bt-hero-meta-center">
                <h3>수정 전·후 비교</h3>
                ${As[0] ? `<div class="bt-hero-sub"><span>같은 메시지 ${As[0].script.length}턴</span></div>` : ''}
            </div>
        </section>
        <section class="bt-card"><div class="bt-fix-rec ${v.rec}">${ico({ keep: 'circle-check', revert: 'circle-xmark', more: 'flask', look: 'eye' }[v.rec])}<div><b>${escapeHtml(v.label)}</b><p>${escapeHtml(v.text)}</p></div></div>
        ${canMore ? `<div class="bt-actions"><button type="button" id="bt_ab_more" class="bt-btn ${v.rec === 'more' ? 'bt-btn-primary' : ''}">${ico('flask')}<span>한 번씩 더 테스트</span></button></div>` : ''}</section>
        ${critAB}
        ${rows ? `<section class="bt-card">${cardHead('', '항목별 비교')}<div class="bt-ab-cats"><div class="bt-ab-cat bt-ab-head"><span>항목</span><b>전</b><b>후</b><span>차이</span></div>${rows}</div></section>` : ''}
        ${turns ? `<section class="bt-card">${cardHead('', '턴별 답장 비교', '같은 메시지에 수정 전과 후가 어떻게 답했는지 펼쳐서 보세요.')}${turns}</section>` : ''}
        ${b ? `<div class="bt-actions bt-actions-end"><button type="button" id="bt_ab_newa" class="bt-btn">${ico('thumbtack')}<span>이 결과를 다음 비교의 수정 전으로</span></button></div>` : ''}`;
    $id('ab_more')?.addEventListener('click', () => runAbB({ more: true }));
    $id('ab_newa')?.addEventListener('click', async () => {
        const char = getCurrentCharacter();
        if (!char) return;
        const cd = await loadCharData(char);
        if (!arr(cd.runs).some(x => x.id === b.id)) { toastr.warning('이 테스트는 지금 열린 캐릭터의 것이 아니에요'); return; }
        cd.abBaselineId = b.id;
        if (await saveCharData(char, cd) === false) return;
        renderAbPanel(cd);
        toastr.success('다음 비교부터 이 결과를 수정 전으로 써요');
    });
}
