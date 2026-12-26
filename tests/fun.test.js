// v4.17.0 재미: reference style block, replies the analysis reads, 노잼 marks, character readings.
'use strict';
const assert = require('assert');
const { load } = require('./harness');

const STUBS = `const toInput = (t) => t; const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);
const getSettings = () => globalThis.__btFun; const ctx = () => ({ chat: [] }); const CRIT_VERDICT = { pass: 1, partial: 1, fail: 1, na: 1 };`;
const get = () => load(['truncate', 'STOCK_RE', 'STOCK_NOT_RE?', 'isStockNote', 'cleanStockFix?', 'hashText', 'pickTag', 'tagLines', 'funStyleBlock', 'MARK_KIND', 'resolveMark', 'funReplies', 'deviceLines', 'applyCreatorMarks', 'CRIT_FUN_GROUP', 'DIR_FIELDS', 'koreanLines', 'DIR_KEYS', 'takeDirEnglish', 'dirIsEnglish', 'dirText', 'englishDirection', 'parseDirections', 'chosenDirectionBlock', 'familiarity'], STUBS);

test('기준 스타일: 재미 장치는 늘, 실제 답장은 글 쓰는 작업에만, 예전 스타일도 그대로 동작', async () => {
    const f = await get();
    globalThis.__btFun = { funReference: '' };
    assert.strictEqual(f.funStyleBlock({ samples: true }), '');
    globalThis.__btFun = { funReference: '짧은 규칙' };
    assert.match(f.funStyleBlock(), /짧은 규칙/);
    globalThis.__btFun = { funReference: '짧은 규칙', funReferenceStyle: { devices: ['딴청 — 들키면 → 물건을 만짐'], replies: ['컵을 돌렸다.'] } };
    assert.match(f.funStyleBlock(), /딴청/);
    assert.ok(!f.funStyleBlock().includes('컵을 돌렸다'));
    assert.match(f.funStyleBlock({ samples: true }), /컵을 돌렸다/);
    assert.match(f.funStyleBlock({ samples: true }), /NEVER reuse/);
});

test('재미 분석이 읽는 답장: 좋음 먼저, 노잼은 반례로, 첫 메시지·유저·시스템 글은 뺌', async () => {
    const f = await get();
    const chat = [{ mes: '첫 메시지' }, { is_user: true, mes: '안녕' }, { mes: '좋은 답장' }, { is_system: true, mes: '안내' }];
    for (let i = 0; i < 12; i++) chat.push({ is_user: true, mes: `말${i}` }, { mes: `답${i}` });
    const mark = (i, kind) => ({ [i]: { kind, note: '메모', hash: f.hashText(chat[i].mes) } });
    const r = f.funReplies(chat, { ...mark(2, 'good'), ...mark(5, 'dull') });
    assert.strictEqual(r.length, 10);
    assert.deepStrictEqual([r[0].idx, r[0].kind, r[0].user], [2, 'good', '안녕']);
    assert.strictEqual(r[1].kind, 'dull');
    assert.ok(!r.some(x => ['첫 메시지', '안내', '안녕'].includes(x.mes)));
    assert.deepStrictEqual(f.funReplies([], {}), []);
    assert.deepStrictEqual(f.funReplies([{ mes: '첫 메시지' }], {}), []);
});

test('노잼 표시: 재미 기준만 통과를 막고 캐릭터 정확도는 안 깎음', async () => {
    const f = await get();
    const items = [{ id: 'u_inchar', group: '행동·반응 패턴', weight: 3 }, { id: 'f1', group: f.CRIT_FUN_GROUP, weight: 1 }, { id: 'f2', group: f.CRIT_FUN_GROUP, weight: 2 }];
    const raw = { criteria: items.map(x => ({ id: x.id, verdict: 'pass' })), creator_marks: [{ msg: 4, criteria: ['u_inchar'] }] };
    const v = (r) => Object.fromEntries(r.criteria.map(c => [c.id, c.verdict]));
    assert.deepStrictEqual(v(f.applyCreatorMarks(items, raw, [{ idx: 4, kind: 'dull' }])), { u_inchar: 'pass', f1: 'pass', f2: 'partial' });
    assert.deepStrictEqual(v(f.applyCreatorMarks(items, raw, [{ idx: 4, kind: 'bad' }])), { u_inchar: 'partial', f1: 'pass', f2: 'pass' });
    assert.deepStrictEqual(v(f.applyCreatorMarks([items[0]], { criteria: [{ id: 'u_inchar', verdict: 'pass' }] }, [{ idx: 4, kind: 'dull' }])), { u_inchar: 'pass' });
});

test('캐해 방향: 읽기, 고른 것만 지시로, 안 고르면 없음', async () => {
    const f = await get();
    const one = (t) => `<dir><title>${t}</title><core>핵심</core><tension>긴장</tension><scenes>\n- 밥 먹을 때\n- 답장이 늦을 때\n</scenes><balance>반대</balance><basis>\n- 사실\n</basis></dir>`;
    const list = f.parseDirections(`${one('가')}${one('나')}${one('다')}${one('라')}<dir><title>잘림</title>`);
    assert.deepStrictEqual(list.map(d => d.title), ['가', '나', '다']);
    assert.strictEqual(list[0].scenes, '밥 먹을 때\n답장이 늦을 때');
    assert.strictEqual(f.chosenDirectionBlock({}), '');
    assert.strictEqual(f.chosenDirectionBlock({ caehDir: { list, pick: -1 } }), '');
    const b = f.chosenDirectionBlock({ caehDir: { list, pick: 1 } });
    assert.ok(b.includes('- 나') && b.includes('밥 먹을 때 / 답장이 늦을 때') && !b.includes('- 가'));
    assert.strictEqual(f.familiarity('<familiar>Low — 잘 모름</familiar>'), 'low');
    assert.strictEqual(f.familiarity(''), '');
});

test('v4.27.0 캐해 방향: 보이는 글은 한국어, 보내는 글은 영어, 고친 부분만 쓸 때 영어로', async () => {
    globalThis.__dirAsk = [];
    const f = await load(['truncate', 'pickTag', 'tagLines', 'DIR_FIELDS', 'koreanLines', 'DIR_KEYS', 'takeDirEnglish', 'dirIsEnglish', 'dirText', 'englishDirection', 'parseDirections', 'chosenDirectionBlock'], `
        const arr = (v) => (Array.isArray(v) ? v : []); let stopRequested = false; let dirView = null; const toInput = (t) => t; const renderDirection = () => {}; const englishTextRule = () => '';
        const loadCharData = async () => structuredClone(globalThis.__dirDb); const saveCharData = async (c, d) => { globalThis.__dirDb = d; };
        const requestTagged = async (o) => { globalThis.__dirAsk.push(o); return '<en_core>Wants to be asked twice.</en_core>'; };`);
    const raw = '<dir><title>들키기 싫은 사람</title><core>걱정을 숨긴다</core><tension>먼저 묻는다</tension><scenes>\n- 밥 먹을 때\n</scenes><balance>웃는다</balance><basis>- 사실</basis><en_title>Hates being caught</en_title><en_core>Hides worry from 한가람.</en_core><en_tension>Asks first.</en_tension><en_scenes>\n- At dinner\n</en_scenes><en_balance>Laughs.</en_balance></dir>';
    const list = f.parseDirections(raw);
    assert.deepStrictEqual([list[0].core, list[0].scenes], ['걱정을 숨긴다', '밥 먹을 때']);
    const cd = { caehDir: { list, pick: 0 } };
    assert.ok(!/걱정|들키기|밥/.test(f.chosenDirectionBlock(cd)) && f.chosenDirectionBlock(cd).includes('Hides worry from 한가람.'));
    globalThis.__dirDb = structuredClone(cd);
    await f.englishDirection({ avatar: 'a' }, cd);
    assert.strictEqual(globalThis.__dirAsk.length, 0, '영어가 있으면 안 부름');
    list[0].core = '두 번 물어봐 주길 바란다';
    globalThis.__dirDb = structuredClone(cd);
    await f.englishDirection({ avatar: 'a' }, cd);
    assert.ok(globalThis.__dirAsk.length === 1 && !globalThis.__dirAsk[0].prompt.includes('<tension>'));
    assert.ok(f.chosenDirectionBlock(cd).includes('Wants to be asked twice.'));
    assert.strictEqual(globalThis.__dirDb.caehDir.list[0].core, '두 번 물어봐 주길 바란다', '보이는 글은 한국어 그대로');
    assert.ok(f.chosenDirectionBlock(globalThis.__dirDb).includes('Wants to be asked twice.'));
});

test('재미 장치 한 줄로 정리', async () => {
    const f = await get();
    assert.deepStrictEqual(f.deviceLines([{ name: '딴청', trigger: '들키면', beat: '물건을\n만짐', effect: '웃김', transfer: '질문' }, { name: '' }, 'x', null]), ['딴청 — 들키면 → 물건을 만짐 → 웃김 | 옮기기: 질문']);
});

const getEn = () => load(['styleNeedsEnglish', 'STYLE_HEAD_RE', 'styleTexts', 'mergeStyleEnglish', 'deviceLines'], STUBS);

test('기준 스타일 영어: 한국어 규칙만 골라내고, 이름 몇 글자는 괜찮음', async () => {
    const f = await getEn();
    assert.strictEqual(f.styleNeedsEnglish('말과 행동이 어긋나게 쓴다'), true);
    assert.strictEqual(f.styleNeedsEnglish('Open every scene at the 하늘빵집 counter, then cut to a small gesture.'), false);
    assert.strictEqual(f.styleNeedsEnglish(''), false);
    assert.deepStrictEqual(f.deviceLines([{ name: '딴청', beat: '물건을 만짐', en: 'Deflection — caught →\n touches an object' }], true), ['Deflection — caught → touches an object']);
    assert.deepStrictEqual(f.deviceLines([{ name: '딴청', beat: '물건을 만짐', en: 'x' }]), ['딴청 — 물건을 만짐']);
});

test('기준 스타일 영어: 되돌려 넣기, 매크로가 빠지거나 답이 없으면 원문 유지, 실제 답장은 안 보냄', async () => {
    const f = await getEn();
    const ref = '(가온 기준)\n짧게 끊어 쓴다';
    const style = { name: '가온', time: 1, replies: ['컵을 돌렸다.'], devices: ['딴청 — 들키면', '{{user}}를 놀린다'], fields: { description: { rules: ['목록으로 쓴다'], skeleton: '# [외모]\n[말버릇]', shape: { lines: 3 } } } };
    const list = f.styleTexts(ref, style);
    assert.deepStrictEqual(list.map(x => x.id), ['general', 'd0', 'd1', 'description.r0', 'description.skel']);
    assert.ok(!JSON.stringify(list).includes('컵을') && !list[0].text.includes('가온'));
    const r = f.mergeStyleEnglish(ref, style, [{ id: 'general', text: 'Write in short beats' }, { id: 'd0', text: 'Deflection' }, { id: 'd1', text: 'Tease the user' }, { id: 'description.skel', text: '# [looks]\n[habit]' }]);
    assert.strictEqual(r.ref, '(가온 기준)\nWrite in short beats');
    assert.deepStrictEqual(r.style.devices, ['Deflection', '{{user}}를 놀린다']);
    assert.deepStrictEqual(r.style.fields.description, { rules: ['목록으로 쓴다'], skeleton: '# [looks]\n[habit]', shape: { lines: 3 } });
    assert.deepStrictEqual(r.style.replies, ['컵을 돌렸다.']);
    assert.strictEqual(r.kept, 2);
    assert.strictEqual(style.devices[0], '딴청 — 들키면');
    assert.strictEqual(f.mergeStyleEnglish('짧게 쓴다', null, null).ref, '짧게 쓴다');
});

test('v4.22.0 재미 분석: 점수는 답장에서, 근거 없는 말은 거름', async () => {
    const f = await load(['truncate', 'STOCK_RE', 'STOCK_NOT_RE?', 'isStockNote', 'cleanStockFix?', 'quoteKey', 'quoteInReplies', 'FUN_LEVEL', 'FUN_DULL_DROP', 'funEvidence', 'funOfReplies', 'checkFunAnalysis'], STUBS);
    assert.strictEqual(f.funOfReplies(null), null);
    assert.strictEqual(f.funOfReplies({ rows: [{ level: 'plain' }, { level: 'great' }] }), 75);
    assert.strictEqual(f.funOfReplies({ rows: [{ level: 'great', mine: true }, { level: 'great', mine: true }] }), 20);
    const chat = [{ mes: '첫 메시지' }, { is_user: true, mes: '안녕' }, { mes: '빈 컵을 민다' }, { is_user: true, mes: '응' }, { mes: '그래' }];
    const ev = f.funEvidence([{ idx: 4, kind: 'good', mes: '그래', user: '응' }], { rows: [{ n: 2, level: 'lively' }, { n: 4, level: 'plain' }] }, chat);
    assert.deepStrictEqual(ev.map(x => [x.idx, x.kind, x.user, x.read?.level]), [[2, '', '안녕', 'lively'], [4, 'good', '응', 'plain']]);
    const r = f.checkFunAnalysis({
        engines: [{ strength: 'strong', evidence: '빈 컵을 네 쪽으로 민다' }, { strength: 'strong', evidence: '지어낸 긴 문장이에요' }],
        protect: [{ what: '가', quote: '빈 컵을 네 쪽으로' }, { what: '나', quote: '없는 인용문이에요' }],
        devices: [{ name: '딴청', msgs: ['#2', 77], msg: 4 }, { name: '옛것' }],
        dull: [{ what: '반복', msgs: [4] }, { what: '근거 없음', msgs: [99] }],
    }, '늘 빈 컵을 네 쪽으로 민다.', new Map([[2, 'a'], [4, 'b']]));
    assert.deepStrictEqual(r.engines.map(x => [x.strength, !!x.unproven]), [['strong', false], ['ok', true]]);
    assert.deepStrictEqual(r.protect.map(x => x.quote), ['빈 컵을 네 쪽으로', '']);
    assert.deepStrictEqual(r.devices.map(x => x.msgs), [[2, 4], []]);
    assert.deepStrictEqual(r.dull.map(x => x.what), ['반복']);
});
