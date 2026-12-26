// ---------------------------------------------------------------------------
// 수정 검증 판정 (v4.20.0): did THIS fix solve the problem it was made for?
// Pure functions, no AI. The creator decides; this only recommends.
// ---------------------------------------------------------------------------

/** How often one criterion was kept in a set of evaluated runs. n = runs where it could be checked. */
function critSide(evals, id) {
    const vs = arr(evals).map(e => e?.crit?.[id]).filter(v => ['pass', 'partial', 'fail'].includes(v));
    const nums = vs.map(v => CRIT_VERDICT[v].v);
    return {
        n: vs.length, pass: vs.filter(v => v === 'pass').length, partial: vs.filter(v => v === 'partial').length,
        mean: nums.length ? nums.reduce((t, x) => t + x, 0) / nums.length : null,
        min: nums.length ? Math.min(...nums) : null, max: nums.length ? Math.max(...nums) : null,
    };
}

/**
 * 1 = clearly better after, -1 = clearly worse, 0 = the same or not clear. One lucky or unlucky run never decides.
 * goal = what the fix was made for: here half a step (partial → pass) counts when every run after beats every run before
 * (v4.31.0). Other criteria need more, because with twenty of them one always moves by chance.
 */
function sideMove(a, b, goal = false) {
    if (a.n < 2 || b.n < 2) return 0;
    const d = b.mean - a.mean;
    if (goal && Math.abs(d) >= 0.5 && (b.min > a.max || b.max < a.min)) return d > 0 ? 1 : -1;
    const need = Math.min(a.n, b.n) >= 3 ? 0.5 : 0.75; // two runs each must differ more than three or four
    return d >= need ? 1 : d <= -need ? -1 : 0;
}

/**
 * a / b = evaluations of the runs before / after the change. targets = ids of the criteria the change was made for (target = just one).
 * goal 'same' = the edit only had to keep the character as it was (diet, duplicates, restyle).
 * rec: keep | revert | more (test once more) | look (compare the replies yourself)
 */
function judgeFix({ target = '', targets = target ? [target] : [], goal = '', items = [], a = [], b = [] }) {
    const mean = (l) => l.reduce((t, x) => t + x, 0) / l.length;
    const nums = (list, key) => list.map(e => (e?.[key] === null || e?.[key] === undefined ? NaN : Number(e[key])));
    const pair = (key) => {
        const x = nums(a, key); const y = nums(b, key);
        if (!x.length || !y.length || ![...x, ...y].every(Number.isFinite)) return null;
        const delta = Math.round((mean(y) - mean(x)) * 10) / 10;
        return { a: Math.round(mean(x)), b: Math.round(mean(y)), delta, allUp: Math.min(...y) > Math.max(...x), allDown: Math.max(...y) < Math.min(...x) };
    };
    const score = pair('overall'); const fun = pair('fun');
    const up = []; const down = []; const shaky = []; // shaky = a ★★★ criterion that may have got worse
    for (const it of items) {
        if (targets.includes(it.id)) continue;
        const x = critSide(a, it.id); const y = critSide(b, it.id);
        const move = sideMove(x, y);
        if (!move && it.weight >= 3 && x.n && y.n && y.mean <= x.mean - 0.5) shaky.push({ id: it.id, text: it.text, weight: it.weight });
        if (move) (move > 0 ? up : down).push({ id: it.id, text: it.text, weight: it.weight || 1 });
    }
    const ts = targets.map(id => { const x = critSide(a, id); const y = critSide(b, id); return { id, text: items.find(it => it.id === id)?.text || '', a: x, b: y, move: sideMove(x, y, true) }; });
    const t = ts.length === 1 ? ts[0] : null;
    const better = ts.filter(x => x.move > 0).length; const worse = ts.filter(x => x.move < 0).length;
    const enough = Math.min(a.length, b.length) >= 2;
    const last = Math.min(a.length, b.length) >= 4; // enough runs: stop suggesting more tests
    const out = (rec, code) => (rec === 'keep' && shaky.length && !last ? out('more', 'shaky') : { rec, code, target: t, targets: ts, up, down, shaky, score, fun });

    if (!enough) return out('more', 'few');
    if (worse && worse >= better) return out('revert', 'target-worse');
    if (down.some(x => x.weight >= 3)) return out('revert', 'key-broke');
    if (down.length >= 2 && down.length > up.length) return out('revert', 'side-effects');
    if (fun && fun.delta <= -8 && fun.allDown) return out('revert', 'fun-down');
    if (score && score.delta <= -6 && score.allDown && !better) return out('revert', 'score-down');
    if (goal === 'same') return out('keep', 'kept-same');
    if (!ts.length) {
        if (up.length > down.length || (score && score.delta >= 6 && score.allUp)) return out('keep', 'better');
        return out('look', 'no-target');
    }
    if (ts.every(x => !x.a.n && !x.b.n)) return out('look', 'untested');
    if (better) return out('keep', better === ts.length ? 'fixed' : 'some-fixed');
    if (!t) {
        const seen = ts.filter(x => x.a.n >= 2 && x.b.n >= 2);
        if (!seen.length) return out(last ? 'look' : 'more', 'thin');
        if (seen.every(x => x.a.mean === 1 && x.b.mean === 1)) return out('look', 'already-fine');
        const same = seen.every(x => x.b.mean <= x.a.mean && (x.b.max < 1 || last));
        return same ? out('revert', 'not-fixed') : out(last ? 'look' : 'more', 'unclear');
    }
    if (t.a.n < 2 || t.b.n < 2) return out(last ? 'look' : 'more', 'thin');
    if (t.a.mean === 1 && t.b.mean === 1) return out('look', 'already-fine');
    if (t.b.mean <= t.a.mean && t.b.mean < 1) return out(t.b.max < 1 || last ? 'revert' : 'more', t.b.max < 1 || last ? 'not-fixed' : 'unclear');
    return out(last ? 'look' : 'more', 'unclear');
}

const FIX_REC_TEXT = {
    fixed: '고치려던 문제가 나아졌어요.',
    'some-fixed': '고치려던 문제 중 일부가 나아졌어요. 아래에서 어떤 것이 남았는지 확인해 보세요.',
    better: '전보다 나아졌어요.',
    'kept-same': '줄이거나 바꾼 뒤에도 캐릭터가 나빠지지 않았어요.',
    'target-worse': '고치려던 문제가 오히려 더 나빠졌어요.',
    'key-broke': '꼭 지켜야 하는 기준(★★★)이 나빠졌어요.',
    'side-effects': '다른 기준이 여러 개 나빠졌어요.',
    'fun-down': '재미 점수가 크게 떨어졌어요.',
    'score-down': '전체 점수가 떨어졌어요.',
    'not-fixed': '고치려던 문제가 그대로예요.',
    shaky: '나아 보이지만, 꼭 지켜야 하는 기준(★★★)이 흔들렸어요. 한 번 더 보는 게 안전해요.',
    unclear: '될 때도 있고 안 될 때도 있어서 아직 알 수 없어요.',
    few: '테스트가 모자라서 아직 알 수 없어요.',
    thin: '이 문제를 확인할 장면이 모자랐어요.',
    untested: '테스트 대화에 이 문제가 드러날 장면이 안 나왔어요. 효과가 없다는 뜻은 아니에요.',
    'already-fine': '수정 전에도 이미 지키고 있어서, 이 수정 덕분인지는 알 수 없어요.',
    'no-target': '점수로는 차이가 뚜렷하지 않아요. 아래 답장을 보고 골라 주세요.',
};
const FIX_REC_LABEL = { keep: '추천: 수정 후로 확정', revert: '추천: 수정 전으로 되돌리기', more: '추천: 한 번 더 테스트', look: '직접 보고 골라 주세요' };

/** Sentences that were taken out / put in, for "카드에서 바뀐 문장". */
function changedSentences(before, after) {
    const split = (t) => String(t || '').split(/\n+|(?<=[.!?。！？])\s+/).map(x => x.trim()).filter(Boolean);
    const A = split(before); const B = split(after);
    const inA = new Set(A); const inB = new Set(B);
    return { del: A.filter(x => !inB.has(x)), add: B.filter(x => !inA.has(x)) };
}

/** The turn that shows the difference best: where the graded quote is, else the last turn whose replies differ. */
function pickCompareTurn(aRuns, bRuns, ids) {
    for (const id of ids) {
        for (const [runs, other, side] of [[aRuns, bRuns, 'a'], [bRuns, aRuns, 'b']]) {
            for (const r of runs) {
                const at = r.ev?.[id] ? quoteInReplies(r.ev[id], new Map(arr(r.replies).map((x, i) => [i, x]))) : null;
                if (at !== null && other[0]?.replies?.[at]) return side === 'a' ? { i: at, a: r, b: other[0] } : { i: at, a: other[0], b: r };
            }
        }
    }
    const a = aRuns[0]; const b = bRuns[0];
    if (!a || !b) return null;
    for (let i = Math.min(arr(a.replies).length, arr(b.replies).length) - 1; i >= 0; i--) if (a.replies[i] !== b.replies[i]) return { i, a, b };
    return null;
}
