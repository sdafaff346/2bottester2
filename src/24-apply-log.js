// ---------------------------------------------------------------------------
// 적용 기록 (v4.22.0): take one change out and leave the others alone.
//  - undo / redo is a three-way merge: only the sentences of that change move, later edits stay
//  - when they cannot be told apart, the later changes go too, or the text is swapped whole and kept as a backup
//  - "여기까지 되돌리기" goes back to the state before a change
// ---------------------------------------------------------------------------

/** Sentences, line breaks and the rest; joined they give the text back exactly. */
function mergeTokens(text) {
    return String(text ?? '').replace(/\r\n?/g, '\n').match(/[^\n.!?。！？…]*[.!?。！？…]+["”’」』)*]*|[^\n.!?。！？…]+|\n/g) || [];
}

/** Changed stretches between two token lists: [{ s, e, to }] = tokens s..e of A became `to`. */
function tokenHunks(A, B) {
    let p = 0;
    while (p < A.length && p < B.length && A[p] === B[p]) p++;
    let q = 0;
    while (q < A.length - p && q < B.length - p && A[A.length - 1 - q] === B[B.length - 1 - q]) q++;
    const a = A.slice(p, A.length - q); const b = B.slice(p, B.length - q);
    if (!a.length && !b.length) return [];
    if (!a.length || !b.length || a.length * b.length > 4e6) return [{ s: p, e: p + a.length, to: b }];
    const w = b.length + 1;
    const L = new Uint16Array((a.length + 1) * w); // longest common run of tokens from (i, j) on
    for (let i = a.length - 1; i >= 0; i--) {
        for (let j = b.length - 1; j >= 0; j--) L[i * w + j] = a[i] === b[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
    }
    const out = [];
    let i = 0; let j = 0; let gap = []; // gap = equal tokens since the last hunk
    const add = (da, tok) => {
        const last = out.at(-1);
        // hunks with only blanks between them are one change
        if (last && gap.every(x => !x.trim())) { last.to.push(...gap); last.e = p + i; } else out.push({ s: p + i, e: p + i, to: [] });
        gap = [];
        const h = out.at(-1);
        if (da) h.e++; else h.to.push(tok);
    };
    while (i < a.length || j < b.length) {
        if (i < a.length && j < b.length && a[i] === b[j]) { gap.push(a[i]); i++; j++; }
        else if (i < a.length && (j >= b.length || L[(i + 1) * w + j] >= L[i * w + j + 1])) { add(true); i++; }
        else { add(false, b[j]); j++; }
    }
    return out;
}

/** base → mine and base → theirs together. null when both changed the same place. */
function mergeThree(base, mine, theirs) {
    const T = mergeTokens(base);
    const A = tokenHunks(T, mergeTokens(mine)); const B = tokenHunks(T, mergeTokens(theirs));
    const all = [...A];
    for (const h of B) {
        if (A.some(x => x.s === h.s && x.e === h.e && x.to.join('') === h.to.join(''))) continue; // the same edit on both sides
        if (A.some(x => (x.s < h.e && h.s < x.e) || (x.s === h.s && (x.s === x.e || h.s === h.e)))) return null;
        all.push(h);
    }
    all.sort((x, y) => x.s - y.s || x.e - y.e);
    let at = 0; let out = '';
    for (const h of all) { out += T.slice(at, h.s).join('') + h.to.join(''); at = h.e; }
    return out + T.slice(at).join('');
}

/** The text with this change taken out (or put back when redo). null = cannot be told apart from later edits. */
function flipText(cur, item, redo = false) {
    const from = String((redo ? item.before : item.after) ?? ''); const to = String((redo ? item.after : item.before) ?? '');
    if (sameText(cur, to)) return String(cur);
    if (sameText(cur, from)) return to;
    return mergeThree(from, cur, to);
}

/** The same for lorebook keywords: only the ones this change added or removed move. */
function flipKeys(cur, item, redo = false) {
    const from = arr(redo ? item.before : item.after).map(String); const to = arr(redo ? item.after : item.before).map(String);
    if (cur.join('\n') === from.join('\n')) return [...to];
    return [...cur.filter(k => to.includes(k) || !from.includes(k)), ...to.filter(k => !from.includes(k) && !cur.includes(k))];
}

/** Two log entries that touch the same text. */
function sameTarget(a, b) {
    if (a.kind === 'field' || b.kind === 'field') return a.kind === b.kind && a.field === b.field;
    if (a.world !== b.world || String(a.uid) !== String(b.uid)) return false;
    return a.kind === b.kind || a.kind === 'lore' || b.kind === 'lore';
}

/** A change that is in the card now. A kept copy of replaced text (keepsake) is not a change to take out. */
const isApplied = (x) => !x.undone && !x.keepsake;

/** Changes applied after this one on the same text and still in the card (the log is newest first). */
function laterChanges(log, item) {
    const at = log.findIndex(x => x.id === item.id);
    return log.slice(0, Math.max(0, at)).filter(x => isApplied(x) && sameTarget(x, item));
}

const canRedo = (item) => !!item.undone && !item.undoneWith
    && (['field', 'lore-edit', 'lore-keys', 'lore-off', 'lore-place', 'lore-back'].includes(item.kind) || (item.kind === 'lore' && !!(item.removed || String(item.after || '').trim())));

async function writeLoreEntry(item, change) {
    const data = await loadWorld(item.world);
    const e = data?.entries?.[item.uid];
    if (!e) return false;
    change(e);
    await saveWorld(item.world, data);
    try { ctx().reloadWorldInfoEditor?.(item.world, true); } catch { /* optional */ }
    return true;
}

/**
 * Takes one change out of the card / lorebook, or puts it back. Does not touch the log on disk; marks `cd` only.
 * Returns { ok, merged, gone, conflict, backup }. whole = swap the whole text even when it was edited by hand.
 */
async function flipChange(cd, item, { redo = false, whole = false } = {}) {
    const out = { ok: true, merged: false, gone: false, backup: null };
    if (item.kind === 'lore') {
        if (redo) {
            if (!item.removed && !arr(item.keys).length) throw new Error('키워드가 없어서 넣지 못했어요');
            const old = item.uid;
            const uid = await addLoreEntry(item.world, item.removed
                ? { restore: item.removed }
                : { comment: (item.label || '').replace(/^로어북:\s*/, ''), keys: item.keys, content: item.after || '' });
            // it comes back under a new number: later changes to this entry must follow it
            for (const x of arr(cd.applyLog)) {
                if (x === item || x.undoneWith !== item.id) continue;
                if (x.world === item.world && String(x.uid) === String(old)) x.uid = uid;
                delete x.undone; delete x.undoneWith;
            }
            item.uid = uid;
            delete item.removed;
        } else {
            const gone = (await loadWorld(item.world))?.entries?.[item.uid];
            if (gone) item.removed = structuredClone(gone);
            out.gone = !await removeLoreEntry(item.world, item.uid);
            for (const x of laterChanges(arr(cd.applyLog), item)) { x.undone = Date.now(); x.undoneWith = item.id; }
        }
    } else if (item.kind === 'lore-back') { // the lorebook of an earlier version
        out.left = await writeLoreRows(item.world, item.rows, redo ? 'after' : 'before');
    } else if (item.kind === 'lore-off') { // an entry switched off, not deleted
        out.gone = !await writeLoreEntry(item, (e) => { e.disable = redo; });
        if (out.gone && redo) throw new Error('그 로어북 항목이 지금은 없어요');
    } else if (item.kind === 'lore-place') {
        out.gone = !await writeLoreEntry(item, (e) => placeFlip(e, redo ? item.before : item.after, redo ? item.after : item.before));
        if (out.gone && redo) throw new Error('그 로어북 항목이 지금은 없어요');
    } else if (item.kind === 'lore-keys') {
        out.gone = !await writeLoreEntry(item, (e) => { e.key = flipKeys(arr(e.key).map(String), item, redo); });
        if (out.gone && redo) throw new Error('그 로어북 항목이 지금은 없어요');
    } else {
        const isField = item.kind === 'field';
        const cur = isField ? readField(item.field) : (await loadWorld(item.world))?.entries?.[item.uid]?.content;
        if (cur === null) throw new Error(editorProblem());
        if (cur === undefined) {
            if (redo) throw new Error('그 로어북 항목이 지금은 없어요');
            out.gone = true;
        } else {
            const target = String((redo ? item.after : item.before) ?? '');
            let next = flipText(cur, item, redo);
            if (next === null && !whole) return { ok: false, conflict: true };
            if (next === null) {
                next = target;
                // never lose what the creator typed: the text being replaced stays in the log
                out.backup = { kind: item.kind, ...(isField ? { field: item.field } : { world: item.world, uid: item.uid }), label: `${String(item.label || '').replace(/ \(.*\)$/, '')} (바꾸기 전 글 보관)`, before: String(cur), after: next, quietVersion: true, keepsake: true };
            } else out.merged = !sameText(next, target) && !sameText(next, cur);
            if (!sameText(next, cur)) {
                if (isField) {
                    writeField(item.field, next);
                    if (!await flushCardSaves()) throw new Error('카드 저장이 확인되지 않았어요. 캐릭터 편집 화면을 확인한 뒤 다시 눌러 주세요');
                } else await writeLoreEntry(item, (e) => { e.content = next; });
            }
        }
    }
    if (redo) delete item.undone; else item.undone = Date.now();
    if (!redo && ['review', 'pending', 'aborted', 'confirmed'].includes(item.verify?.state)) item.verify.state = 'undone';
    if (redo && item.verify) item.verify = { ...item.verify, state: 'kept-manual', at: Date.now() };
    cd.cardEpoch = (cd.cardEpoch || 0) + 1;
    return out;
}

const saveApplyLog = (char, cd) => saveCharData(char, cd, { hand: ['applyLog', 'cardEpoch'] });

function refreshAfterFlip(cd, quiet) {
    renderApplyLog(cd);
    renderActiveStrip();
    renderFixReview(cd);
    if (!quiet) renderRescue();
}

const saidYes = (r) => r === ctx().POPUP_RESULT?.AFFIRMATIVE || r === true || r === 1;

let flipBusy = false; // saving the card takes a few seconds; a second undo in between would mix up the log

/** Undo / redo of one entry, asking only when it cannot be done cleanly. True when it was done. */
async function flipApply(id, opts = {}) {
    if (opts.quiet) return flipOne(id, opts); // part of undoMany, which holds the lock
    if (flipBusy) { toastr.info('앞에 누른 되돌리기를 저장하고 있어요. 잠깐만 기다려 주세요'); return false; }
    flipBusy = true;
    try { return await flipOne(id, opts); } finally { flipBusy = false; }
}

async function flipOne(id, { redo = false, quiet = false } = {}) {
    const say = quiet ? { success() {}, info() {}, error() {}, warning() {} } : toastr;
    if (verifying || running) { say.warning('지금 하는 작업이 끝난 뒤에 눌러 주세요'); return false; }
    const char = getCurrentCharacter();
    if (!char) return false;
    const c = ctx();
    const word = redo ? '다시 적용' : '되돌리기';
    const here = () => { if (getCurrentCharacter()?.avatar !== char.avatar) throw new Error('그사이 다른 캐릭터로 바뀌었어요'); };
    try {
        let cd = await loadCharData(char);
        let item = arr(cd.applyLog).find(x => x.id === id);
        if (!item || !!item.undone !== redo || (redo && !canRedo(item))) return false;
        if (redo && item.kind === 'lore' && !item.removed && !arr(item.keys).length) {
            // undone before v4.22.0: the log kept the text but not the keywords
            const name = String(item.label || '').replace(/^로어북[^:]*:\s*/, '').trim();
            const typed = await c.callGenericPopup?.('<h3>키워드를 적어 주세요</h3><p>예전 버전에서 되돌린 항목이라 내용만 남아 있고 키워드가 없어요. 채팅에 나오면 이 항목을 불러올 말을 쉼표로 나눠 적어 주세요.</p>', c.POPUP_TYPE.INPUT, name, { okButton: '다시 적용', cancelButton: '그만두기' });
            here();
            const keys = typeof typed === 'string' ? [...new Set(typed.split(/[,，、\n]/).map(x => x.trim()).filter(Boolean))] : [];
            if (!keys.length) { if (typeof typed === 'string') say.info('키워드를 하나 이상 적어야 넣을 수 있어요'); return false; }
            item.keys = keys;
        }
        here(); // the text would be read from and written to another card
        let r = await flipChange(cd, item, { redo });
        let also = 0;
        if (r.conflict) {
            if (quiet || !c.callGenericPopup) throw new Error('뒤에 고친 내용과 섞여 있어요');
            const later = redo ? [] : laterChanges(cd.applyLog, item);
            if (later.length) {
                const ok = saidYes(await c.callGenericPopup(`<h3>뒤에 한 수정도 같이 되돌릴까요?</h3><p>같은 문장을 그 뒤에 또 고쳐서 이 수정만 따로 뺄 수 없어요. 아래 수정 ${later.length}개를 먼저 되돌린 뒤 이것도 되돌려요.</p>${flipListHtml(later)}<p>되돌린 수정은 적용 기록에서 다시 적용할 수 있어요.</p>`, c.POPUP_TYPE.CONFIRM, '', { okButton: '같이 되돌리기', cancelButton: '그만두기', allowVerticalScrolling: true }));
                here();
                if (!ok) return false;
                for (const x of later) {
                    here();
                    const y = await flipChange(cd, x, {});
                    if (y.conflict) break; // edited by hand in between: asked about below
                    also++;
                    await saveApplyLog(char, cd);
                }
                r = await flipChange(cd, item, { redo });
            }
            if (r.conflict) {
                const ok = saidYes(await c.callGenericPopup(`<h3>글을 통째로 바꿀까요?</h3><p>같은 문장을 직접 고친 것 같아서 이 수정만 따로 ${redo ? '넣을' : '뺄'} 수 없어요. 계속하면 이 칸이 <b>${redo ? '수정한 뒤' : '수정하기 전'} 글</b>로 바뀌어요.</p><p>지금 글은 적용 기록에 <b>“바꾸기 전 글 보관”</b>으로 남겨 둬요. 그걸 되돌리면 지금 글로 돌아와요.</p>`, c.POPUP_TYPE.CONFIRM, '', { okButton: '통째로 바꾸기', cancelButton: '그만두기' }));
                here();
                if (!ok) { refreshAfterFlip(cd, quiet); return false; }
                r = await flipChange(cd, item, { redo, whole: true });
                // the text went back past the later changes: they are no longer in the card
                if (!redo) for (const x of laterChanges(cd.applyLog, item)) x.undone = Date.now();
            }
        }
        if (await saveApplyLog(char, cd) === false) throw new Error('카드는 바뀌었지만 적용 기록을 저장하지 못했어요');
        if (r.backup) { await logApply(char, r.backup); cd = await loadCharData(char); item = arr(cd.applyLog).find(x => x.id === id); }
        refreshAfterFlip(cd, quiet);
        const name = item?.label || '수정';
        if (r.gone) say.info('그 로어북 항목은 이미 없어요. 기록에만 되돌림으로 표시했어요');
        else if (item?.keepsake && !redo) say.success('보관해 둔 글로 돌아왔어요');
        else say.success(`${name}: ${redo ? '다시 적용했어요' : '되돌렸어요'}${also ? ` (뒤에 한 수정 ${also}개도 같이)` : ''}${arr(r.left).length ? `. 그 뒤에 고친 로어북 항목 ${r.left.length}개는 그대로 뒀어요` : ''}${r.merged ? '. 그 뒤에 고친 다른 내용은 그대로 뒀어요' : ''}`);
        return true;
    } catch (e) {
        if (quiet) throw e;
        console.error(LOG, e);
        const cd = await loadCharData(char);
        if (getCurrentCharacter()?.avatar === char.avatar) refreshAfterFlip(cd, true);
        btError(`${word} 실패: ${e.message}`);
        return false;
    }
}

/** True when the change was taken out. quiet (되돌리기 여러 개): no messages, throws instead of asking. */
const undoApply = (id, opts = {}) => flipApply(id, { ...opts, redo: false });

function flipListHtml(items) {
    return `<ul class="bt-apply-list">${items.slice(0, 12).map(x => `<li>${escapeHtml(x.label || '')} <small>${escapeHtml(shortTime(x.time))}</small></li>`).join('')}${items.length > 12 ? `<li>그 밖에 ${items.length - 12}개</li>` : ''}</ul>`;
}

/** Undoes several changes, newest first. Stops at the first one that cannot be taken out. */
async function undoMany(items) {
    if (flipBusy) return { done: 0, failed: items[0], error: '앞에 누른 되돌리기를 저장하고 있어요' };
    flipBusy = true;
    let done = 0;
    try {
        for (const x of items) {
            try { if (await undoApply(x.id, { quiet: true })) done++; } catch (e) { return { done, failed: x, error: e.message }; }
        }
    } finally { flipBusy = false; }
    return { done, failed: null };
}

/** Back to the state before this change: it and everything applied after it. */
async function undoUpTo(id) {
    if (verifying || running) { toastr.warning('지금 하는 작업이 끝난 뒤에 눌러 주세요'); return; }
    const char = getCurrentCharacter();
    if (!char) return;
    const c = ctx();
    const log = arr((await loadCharData(char)).applyLog);
    const at = log.findIndex(x => x.id === id);
    const items = log.slice(0, at + 1).filter(isApplied);
    if (at < 0 || !items.length) return;
    if (items.some(x => x.kind === 'field') && !editorBelongsTo(char)) { toastr.warning(editorProblem()); return; }
    if (c.callGenericPopup) {
        const ok = saidYes(await c.callGenericPopup(`<h3>이 수정을 하기 전으로 돌아갈까요?</h3><p>이 수정과 그 뒤에 한 수정, 모두 ${items.length}개를 최신 것부터 되돌려요. 직접 고친 다른 문장은 그대로 둬요.</p>${flipListHtml(items)}`, c.POPUP_TYPE.CONFIRM, '', { okButton: `${items.length}개 되돌리기`, cancelButton: '그만두기', allowVerticalScrolling: true }));
        if (!ok || getCurrentCharacter()?.avatar !== char.avatar) return;
    }
    const r = await undoMany(items);
    await recordCardVersion(char, await loadCharData(char), { label: '되돌림' }).catch(e => console.warn(LOG, 'version record failed', e));
    if (r.failed) toastr.warning(`${r.done}개를 되돌리고 “${r.failed.label || ''}”에서 멈췄어요: ${r.error}. 이 수정의 되돌리기를 직접 눌러 주세요.`, '봇 테스터', { timeOut: 9000 });
    else toastr.success(`수정 ${r.done}개를 되돌렸어요`);
    runDoctorLocal(true);
    renderRescue();
}

// --- the list ---

let applyLogView = { show: 'all', more: false, avatar: '' };
const APPLY_LOG_PAGE = 10;

const shortTime = (t) => new Date(t).toLocaleString(undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** What a change did, sentence by sentence (built when it is opened). */
function applyDiffHtml(item) {
    const lines = (list, cls) => list.length ? list.slice(0, 30).map(x => `<p class="${cls}">${escapeHtml(x)}</p>`).join('') + (list.length > 30 ? `<p class="bt-note">그 밖에 ${list.length - 30}문장</p>` : '') : '<p class="bt-note">없음</p>';
    if (item.kind === 'lore-keys') {
        const a = arr(item.before).map(String); const b = arr(item.after).map(String);
        return `<h5>뺀 키워드</h5>${lines(a.filter(k => !b.includes(k)), 'del')}<h5>넣은 키워드</h5>${lines(b.filter(k => !a.includes(k)), 'add')}`;
    }
    if (item.kind === 'lore-place') return `<h5>바꾸기 전</h5><p class="del">${escapeHtml(placeText(item.before))}</p><h5>바꾼 뒤</h5><p class="add">${escapeHtml(placeText(item.after))}</p>`;
    if (item.kind === 'lore-off') return '<p class="bt-note">이 항목을 껐어요. 내용과 키워드는 로어북에 그대로 있어요.</p>';
    if (item.kind === 'lore-back') return arr(item.rows).map(r => `<p>${escapeHtml(r.name)} <small>${!r.before ? '다시 넣음' : !r.after ? '뺌' : '예전 내용으로'}</small></p>`).join('');
    const isNew = item.kind === 'lore';
    const { del, add } = changedSentences(isNew ? '' : item.before, item.after);
    return `${isNew ? '' : `<h5>없어진 문장</h5>${lines(del, 'del')}`}<h5>${isNew ? '새 항목 내용' : '새로 들어간 문장'}</h5>${lines(add, 'add')}
        ${isNew ? '' : `<button type="button" class="bt-btn bt-btn-sm bt-log-copy">${ico('copy')}<span>수정 전 글 전체 복사</span></button>`}`;
}

function applyLogItemHtml(item, log) {
    const v = item.verify;
    const st = verifyStateOf(item);
    const tagCls = { review: 'warn', confirmed: 'ok', kept: 'ok', 'kept-manual': 'ok', reverted: 'warn', worse: 'bad', pending: 'busy', aborted: 'warn', unverified: '' };
    const state = item.undone ? '되돌림' : item.keepsake ? '보관' : v && !['undone', 'reverted', 'worse'].includes(st) ? VERIFY_LABEL[st] || '적용 중' : '적용 중';
    const sum = verifySummaryText(v);
    const canVerify = !item.undone && v && !verifying && ['unverified', 'aborted'].includes(st) && ['field', 'lore', 'lore-edit'].includes(item.kind);
    const mates = item.group ? log.filter(x => x.group === item.group && x !== item).length : 0;
    const oldText = canVerify && st === 'aborted' && item.kind === 'field' && sameText(readField(item.field), item.before) && !sameText(item.before, item.after);
    const later = item.undone ? [] : laterChanges(log, item);
    const newer = !isApplied(item) ? 0 : log.slice(0, log.indexOf(item)).filter(isApplied).length;
    const btn = (cls, icon, label, main = false) => `<button type="button" class="bt-btn bt-btn-sm ${main ? 'bt-btn-primary' : ''} ${cls}" data-id="${item.id}">${ico(icon)}<span>${label}</span></button>`;
    const note = oldText ? '비교가 중간에 끊겨서 지금 카드에는 수정 전 내용이 들어 있어요. 이어서 비교하거나 확정하면 수정 후 내용으로 돌아와요.'
        : item.undoneWith ? '이 로어북 항목을 되돌리면서 같이 빠졌어요. 항목을 다시 적용하면 같이 돌아와요.'
            : later.length ? `뒤에 같은 곳을 ${later.length}번 더 고쳤어요. 이것만 되돌려도 뒤 수정은 남겨요.` : '';
    return `
        <article class="bt-log-item ${item.undone ? 'undone' : ''}" data-id="${item.id}">
            <div class="bt-log-head"><b>${escapeHtml(item.label || '')}</b><span class="bt-log-state ${item.undone ? '' : tagCls[st] || ''}">${escapeHtml(state)}</span></div>
            <small class="bt-log-meta">${escapeHtml(shortTime(item.time))}${item.mode === 'merge' ? ' · 제자리에 고쳐 넣음' : ''}${sum ? ` · ${escapeHtml(sum)}` : ''}</small>
            ${mates ? `<small class="bt-log-meta">${v ? `${mates}곳과 한꺼번에 넣었어요. 비교와 확정은 같이 해요.` : '다른 수정과 한꺼번에 넣었어요.'}</small>` : ''}
            ${note ? `<small class="bt-log-meta ${oldText ? 'bt-log-warn' : ''}">${note}</small>` : ''}
            <details class="bt-disclosure bt-disclosure-sm bt-log-diff"><summary><span>바뀐 내용 보기</span>${ico('chevron-down')}</summary><div class="bt-log-diffbody"></div></details>
            <div class="bt-log-btns">
            ${canVerify ? btn('bt-verify', 'flask', st === 'aborted' && (arr(v.a).length || arr(v.b).length) ? '이어서 비교' : '수정 전·후 비교') + btn('bt-fixkeep', 'check', '그대로 확정') : ''}
            ${v?.result ? btn('bt-fixview', 'scale-balanced', st === 'review' ? '보고 확정하기' : '비교 보기', st === 'review') : ''}
            ${canRedo(item) ? btn('bt-reapply', 'rotate-right', '다시 적용') : ''}
            ${item.undone ? '' : btn('bt-undo', 'rotate-left', item.keepsake ? '이 글로 돌아가기' : newer ? '이것만 되돌리기' : '되돌리기')}
            ${newer ? btn('bt-undoto', 'clock-rotate-left', '이 수정 전으로 전부') : ''}
            </div>
        </article>`;
}

function renderApplyLog(data) {
    syncLoreApplied(data);
    markFixesApplied(data);
    const el = $id('apply_log');
    if (!el) return;
    const log = arr(data?.applyLog);
    const avatar = getCurrentCharacter()?.avatar || '';
    if (applyLogView.avatar !== avatar) applyLogView = { show: 'all', more: false, avatar };
    if (!log.length) { el.innerHTML = '<p class="bt-note">아직 적용한 내용이 없어요. 결과 화면의 <i class="fa-solid fa-file-import"></i> 버튼으로 제안을 카드에 바로 넣을 수 있어요.</p>'; return; }
    const on = log.filter(isApplied).length; const off = log.filter(x => x.undone).length;
    const view = applyLogView;
    const list = log.filter(x => view.show === 'all' || (view.show === 'on' ? isApplied(x) : !!x.undone));
    const shown = view.more ? list : list.slice(0, APPLY_LOG_PAGE);
    const opened = new Set([...el.querySelectorAll('.bt-log-diff[open]')].map(d => d.closest('.bt-log-item').dataset.id));
    el.innerHTML = `
        <div class="bt-log-filter" role="group" aria-label="기록 골라 보기">${[['all', '전체', log.length], ['on', '카드에 있음', on], ['off', '되돌림', off]].map(([k, label, n]) => `<button type="button" class="bt-btn bt-btn-sm ${view.show === k ? 'bt-btn-primary' : ''}" data-show="${k}" aria-pressed="${view.show === k}"><span>${label} ${n}</span></button>`).join('')}</div>
        ${shown.map(x => applyLogItemHtml(x, log)).join('') || '<p class="bt-note">여기에 해당하는 기록이 없어요.</p>'}
        ${list.length > shown.length ? `<button type="button" class="bt-btn bt-btn-wide" data-more>${ico('chevron-down')}<span>${list.length - shown.length}개 더 보기</span></button>` : ''}`;
    const each = (sel, fn) => el.querySelectorAll(sel).forEach(b => b.addEventListener('click', () => fn(Number(b.dataset.id))));
    each('.bt-undo', undoApply);
    each('.bt-undoto', undoUpTo);
    each('.bt-fixkeep', (id) => decideFix(id, true));
    each('.bt-fixview', openFixReview);
    each('.bt-verify', (id) => verifyApply(id));
    each('.bt-reapply', (id) => flipApply(id, { redo: true }));
    el.querySelectorAll('[data-show]').forEach(b => b.addEventListener('click', () => { applyLogView.show = b.dataset.show; applyLogView.more = false; renderApplyLog(data); }));
    el.querySelector('[data-more]')?.addEventListener('click', () => { applyLogView.more = true; renderApplyLog(data); });
    el.querySelectorAll('.bt-log-diff').forEach(d => {
        const id = d.closest('.bt-log-item').dataset.id;
        d.addEventListener('toggle', () => {
            const box = d.querySelector('.bt-log-diffbody');
            if (!d.open || box.childElementCount) return;
            const item = log.find(x => String(x.id) === id);
            box.innerHTML = applyDiffHtml(item);
            box.querySelector('.bt-log-copy')?.addEventListener('click', () => copyText(String(item.before ?? '')));
        });
        if (opened.has(id)) d.open = true;
    });
}

/** Keeps the log from growing without end: undone entries leave first, then the oldest. */
function trimApplyLog(log, max = 200, chars = 900000) {
    const size = (x) => JSON.stringify(x).length;
    const out = [...log];
    let total = out.reduce((t, x) => t + size(x), 0);
    while (out.length > 1 && (out.length > max || total > chars)) {
        let at = out.findLastIndex((x, i) => i > 0 && x.undone);
        if (at < 0) at = out.length - 1;
        total -= size(out[at]);
        out.splice(at, 1);
    }
    return out;
}
