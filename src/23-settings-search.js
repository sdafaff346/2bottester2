// ---------------------------------------------------------------------------
// 설정 찾기 (v4.36.0): typing shows only the settings with that word; clearing puts every fold back as it was
// ---------------------------------------------------------------------------

let settingsFolds = null; // which folds were open before the search began

const settingsWord = (t) => String(t || '').toLowerCase().replace(/\s+/g, '');

function searchSettings(query) {
    const page = document.querySelector('#bt_panel .bt-page[data-page="settings"]');
    if (!page) return;
    const q = settingsWord(query);
    const folds = [...page.querySelectorAll('details')];
    if (q && !settingsFolds) settingsFolds = new Map(folds.map(d => [d, d.open]));
    page.querySelectorAll('.bt-search-off').forEach(x => x.classList.remove('bt-search-off'));
    page.classList.toggle('bt-searching', !!q);
    $id('set_none').style.display = 'none';
    if (!q) {
        settingsFolds?.forEach((open, d) => { d.open = open; });
        settingsFolds = null;
        return;
    }
    const has = (el) => settingsWord(el?.textContent).includes(q) || [...(el?.querySelectorAll?.('[placeholder]') || [])].some(x => settingsWord(x.placeholder).includes(q));
    let any = false;
    for (const set of page.querySelectorAll('.bt-set')) {
        const setTitle = has(set.querySelector('.bt-set-title b'));
        let inSet = false;
        for (const card of set.querySelectorAll('.bt-card')) {
            const units = [...card.querySelectorAll('.bt-field, .bt-switch')];
            const hits = units.filter(has);
            const whole = setTitle || has(card.querySelector('.bt-card-head h3')) || (!hits.length && has(card));
            if (!whole) units.forEach(u => u.classList.toggle('bt-search-off', !hits.includes(u)));
            card.classList.toggle('bt-search-off', !whole && !hits.length);
            card.classList.toggle('bt-search-part', !whole);
            card.querySelectorAll('details').forEach(d => { const on = whole || hits.some(u => d.contains(u)); d.open = on && (hits.some(u => d.contains(u)) || has(d)); d.classList.toggle('bt-search-off', !on); });
            inSet ||= whole || hits.length > 0;
        }
        set.classList.toggle('bt-search-off', !inSet);
        set.open = inSet;
        any ||= inSet;
    }
    $id('set_none').style.display = any ? 'none' : '';
}
