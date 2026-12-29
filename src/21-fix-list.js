// ---------------------------------------------------------------------------
// 결과 화면의 고칠 것 목록 (v4.36.0): filter, pick all / none, and one row for problems that one sentence fixes
// ---------------------------------------------------------------------------

/** Two problems that the same sentence solves: same line of the card, nearly the same new text, or nearly the same criterion. */
function sameFix(a, b) {
    const near = (x, y, min) => { const p = dedupNorm(x); const q = dedupNorm(y); return p.length >= 6 && q.length >= 6 && dice(p, q) >= min; };
    if (near(a.text, b.text, 0.72)) return true;
    if (!a.fix_paste || !b.fix_paste || normalizeField(a.fix_where) !== normalizeField(b.fix_where)) return false;
    return near(a.fix_paste, b.fix_paste, 0.6) || (!!a.fix_before && dedupNorm(a.fix_before) === dedupNorm(b.fix_before) && dedupNorm(a.fix_before).length >= 6);
}

/** [[lead, ...same], ...] in the order given, so the most urgent problem leads its group. */
function groupFixes(list) {
    const groups = [];
    for (const x of list) {
        const g = groups.find(y => sameFix(y[0], x));
        if (g) g.push(x); else groups.push([x]);
    }
    return groups;
}

const FIX_FILTERS = [['all', '전체'], ['key', '중요한 것'], ['fail', '실패'], ['partial', '부분'], ['other', '기준표 밖']];
const fixKinds = (x) => (x.other ? ['other'] : [x.verdict, ...((x.weight || 1) >= 3 ? ['key'] : [])]);
const groupKinds = (g) => [...new Set(g.flatMap(fixKinds))];

function fixBarHtml(groups) {
    if (groups.length < 2) return '';
    const n = (k) => groups.filter(g => k === 'all' || groupKinds(g).includes(k)).reduce((s, g) => s + g.length, 0);
    const chips = FIX_FILTERS.filter(([k]) => k === 'all' || (n(k) && n(k) < n('all')));
    return `<div class="bt-fixbar">
        ${chips.length > 1 ? `<div class="bt-fixbar-chips" role="group" aria-label="고칠 것 거르기">${chips.map(([k, label]) => `<button type="button" class="bt-fixchip ${k === 'all' ? 'active' : ''}" data-fixfilter="${k}" aria-pressed="${k === 'all'}">${label} ${n(k)}</button>`).join('')}</div>` : ''}
        <div class="bt-fixbar-all"><button type="button" class="bt-linkbtn" data-fixall="1">모두 선택</button><button type="button" class="bt-linkbtn" data-fixall="">모두 해제</button><button type="button" class="bt-linkbtn" id="bt_fix_unfold">모두 펼치기</button></div>
    </div>`;
}

function bindFixBar(el) {
    const cards = [...el.querySelectorAll('.bt-crit-fix')];
    el.querySelectorAll('[data-fixfilter]').forEach(b => b.addEventListener('click', () => {
        const k = b.dataset.fixfilter;
        el.querySelectorAll('[data-fixfilter]').forEach(x => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); });
        cards.forEach(c => c.classList.toggle('bt-fix-out', k !== 'all' && !c.dataset.kinds.split(' ').includes(k)));
        countPickedFixes();
    }));
    el.querySelectorAll('[data-fixall]').forEach(b => b.addEventListener('click', () => {
        el.querySelectorAll('.bt-fix-pick').forEach(x => { if (!x.closest('.bt-fix-out') && !x.closest('[data-crit]').classList.contains('applied')) x.checked = !!b.dataset.fixall; });
        countPickedFixes();
    }));
    const unfold = el.querySelector('#bt_fix_unfold');
    unfold?.addEventListener('click', () => {
        const open = unfold.textContent === '모두 펼치기';
        cards.forEach(c => { c.querySelector('.bt-fix-more').open = open; });
        unfold.textContent = open ? '모두 접기' : '모두 펼치기';
    });
    // the head of a group stands for everything in it; each one below can still be left out
    cards.forEach(c => c.querySelector('.bt-fix-pick').addEventListener('change', (e) => {
        c.querySelectorAll('.bt-fix-mate:not(.applied) .bt-fix-pick').forEach(x => { x.checked = e.target.checked; });
        countPickedFixes();
    }));
}
