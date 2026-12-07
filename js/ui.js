(() => {
  'use strict';

  const CELL = 50;
  const ROUTE_LIST_LIMIT = 250;
  const ROUTE_DRAW_LIMIT = 300;
  const TRACE_LIMIT = 2500;
  const SPEEDS = [430, 260, 150, 80, 35];

  const FLOW_GLYPHS = { '>': '→', '<': '←', '^': '↑', v: '↓' };

  const TILES = Object.freeze({
    S: { cls: 't-start', glyph: '🕳️', name: 'Гнездо (S)', desc: 'Оттук излиза роякът.', tag: 'S' },
    E: { cls: 't-exit', glyph: '🧀', name: 'Хранилище (E)', desc: 'Стигне ли го създание живо — пробив.', tag: 'E' },
    '#': { cls: 't-wall', glyph: '', name: 'Стена (#)', desc: 'Непроходима.' },
    '.': { cls: 't-floor', glyph: '', name: 'Под (.)', desc: 'Свободна клетка — само тук се строи.' },
    '~': { cls: 't-water', glyph: '≈', name: 'Канална вода (~)', desc: 'Само плъховете плуват през нея.' },
    '%': { cls: 't-crack', glyph: '⫽', name: 'Пукнатина (%)', desc: 'Само бръмбарите се провират.' },
    r: { cls: 't-key key-r', glyph: '🗝', name: 'Ръждив ключ (r)', desc: 'Отваря решетка R.' },
    b: { cls: 't-key key-b', glyph: '🦴', name: 'Костен ключ (b)', desc: 'Отваря врата B.' },
    R: { cls: 't-gate gate-r', glyph: 'R', name: 'Ръждива решетка (R)', desc: 'Изисква ръждив ключ.' },
    B: { cls: 't-gate gate-b', glyph: 'B', name: 'Костена врата (B)', desc: 'Изисква костен ключ.' },
    T: { cls: 't-gate gate-t', glyph: '👑', name: 'Тронна порта (T)', desc: 'Изисква И двата ключа.' },
    c: { cls: 't-crumb', glyph: '🍞', name: 'Трохи (c)', desc: '+2 HP, веднъж на маршрут.' },
  });

  const tileOf = (ch) => {
    if (TILES[ch]) return TILES[ch];
    if (FLOW_GLYPHS[ch]) return { cls: 't-flow', glyph: FLOW_GLYPHS[ch], name: 'Течение', desc: 'Влиза се само по посока на стрелката.' };
    if (ch >= '1' && ch <= '9') return { cls: 't-pipe', glyph: ch, name: 'Тръба', desc: 'Телепортира до тръбата със същия номер.' };
    return TILES['.'];
  };

  const ITEM_LABELS = { r: '🗝 ръждив', b: '🦴 костен', c: '🍞 трохи' };

  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const fmt = (n) => n.toLocaleString('bg-BG');
  const coord = (p) => `(${p.r},${p.c})`;

  const initialLevel = Dungeons[0];

  let state = {
    levels: [...Dungeons],
    level: initialLevel,
    grid: Engine.toMatrix(initialLevel.rows),
    towers: [],
    creature: 'rat',
    tool: 'cat',
    analysis: null,
    selected: null,
    showAll: false,
    token: 0,
    log: [],
  };

  const setState = (patch) => {
    state = Object.freeze({ ...state, ...patch });
  };

  const goldLeft = () => state.level.gold - state.towers.reduce((sum, t) => sum + Engine.TOWERS[t.type].cost, 0);
  const contextFor = (creature) => Engine.createContext(state.grid, state.towers, creature);
  const currentContext = () => contextFor(state.creature);
  const delay = () => SPEEDS[Number($('speed').value) - 1];
  const towerAt = (r, c) => state.towers.find((t) => t.r === r && t.c === c);
  const cellEl = (r, c) => $('cells').children[r * state.grid[0].length + c];

  const log = (text, cls = '') => {
    setState({ log: [{ text, cls }, ...state.log].slice(0, 7) });
    $('ticker').innerHTML = state.log.map((l) => `<div class="${l.cls}">${l.text}</div>`).join('');
  };

  const toast = (text, good = false) => {
    const t = $('toast');
    t.textContent = text;
    t.className = `toast show${good ? ' good' : ''}`;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.className = 'toast'; }, 2600);
  };

  const newToken = () => {
    setState({ token: state.token + 1 });
    return state.token;
  };

  const alive = (token) => token === state.token;

  const renderLevels = () => {
    $('levels').innerHTML = state.levels.map((lvl) => `
      <button class="level-btn ${lvl.id === state.level.id ? 'active' : ''}" data-level="${lvl.id}">
        <small>${lvl.tag}</small>${lvl.name}
      </button>`).join('');
    $('levelDesc').textContent = state.level.desc;
  };

  const renderWaves = () => {
    $('waves').innerHTML = Object.values(Engine.CREATURES).map((cr) => `
      <button class="${cr.id} ${cr.id === state.creature ? 'active' : ''}" data-creature="${cr.id}">
        ${cr.icon} ${cr.plural}<br><small>${cr.hp} HP</small>
      </button>`).join('');
    $('waveDesc').textContent = Engine.CREATURES[state.creature].perk;
  };

  const renderTools = () => {
    const towers = Object.values(Engine.TOWERS).map((t) => `
      <button class="tool ${state.tool === t.id ? 'active' : ''}" data-tool="${t.id}">
        <span class="ico">${t.icon}</span>
        <span>${t.name}<small>${t.rangeLabel} · 🐀 −${t.dmg.rat} · 🪲 −${t.dmg.bug}</small></span>
        <span class="cost">${t.cost}</span>
      </button>`).join('');
    const extra = [
      { id: 'remove', icon: '✖', name: 'Премахни кула', sub: 'връща златото' },
      { id: 'wall', icon: '🧱', name: 'Стена ⇄ под', sub: 'редактор на матрицата' },
    ].map((t) => `
      <button class="tool ${state.tool === t.id ? 'active' : ''}" data-tool="${t.id}">
        <span class="ico">${t.icon}</span><span>${t.name}<small>${t.sub}</small></span><span></span>
      </button>`).join('');
    $('tools').innerHTML = towers + extra;
    $('gold').textContent = `${goldLeft()} / ${state.level.gold}`;
  };

  const renderLegend = () => {
    const keys = ['S', 'E', '#', '.', '~', '%', 'r', 'b', 'R', 'B', 'T', 'c', '>', '1'];
    const tiles = keys.map((ch) => {
      const t = tileOf(ch);
      return `<div class="legend-item"><div class="cell swatch ${t.cls}"><span class="glyph">${t.glyph}</span></div>
        <span><b>${t.name}</b> — ${t.desc}</span></div>`;
    });
    const towers = Object.values(Engine.TOWERS).map((t) => `
      <div class="legend-item"><div class="cell swatch has-tower"><span class="glyph" style="width:26px;height:26px;font-size:15px">${t.icon}</span></div>
      <span><b>${t.name}</b> — блокира клетката и наранява в обхват: ${t.rangeLabel}.</span></div>`);
    $('legend').innerHTML = [...tiles, ...towers].join('');
  };

  const renderBoard = () => {
    const ctx = currentContext();
    const cols = state.grid[0].length;
    $('cells').style.gridTemplateColumns = `repeat(${cols}, ${CELL}px)`;
    $('axisTop').innerHTML = state.grid[0].map((_, c) => `<span>${c}</span>`).join('');
    $('axisLeft').innerHTML = state.grid.map((_, r) => `<span>${r}</span>`).join('');
    $('cells').innerHTML = state.grid.map((row, r) => row.map((ch, c) => {
      const tower = towerAt(r, c);
      const tile = tileOf(ch);
      const heat = ctx.damage[r][c];
      const glyph = tower ? Engine.TOWERS[tower.type].icon : tile.glyph;
      return `<div class="cell ${tile.cls} ${tower ? 'has-tower' : ''}" data-r="${r}" data-c="${c}" title="(${r},${c}) ${tower ? Engine.TOWERS[tower.type].name : tile.name}">
        ${heat ? `<i class="heat" style="--heat:${Math.min(heat, 9)}"></i><span class="dmg">−${heat}</span>` : ''}
        <span class="glyph">${glyph}</span>${tile.tag ? `<span class="tag">${tile.tag}</span>` : ''}
      </div>`;
    }).join('')).join('');
    const size = { w: cols * CELL, h: state.grid.length * CELL };
    $('overlay').setAttribute('viewBox', `0 0 ${size.w} ${size.h}`);
    $('overlay').setAttribute('width', size.w);
    $('overlay').setAttribute('height', size.h);
    renderOverlay();
  };

  const center = (p) => [p.c * CELL + CELL / 2, p.r * CELL + CELL / 2];

  const splitAtWarps = (path) => path.reduce((segments, p, i) => {
    if (i > 0 && p.warp) return [...segments, [p]];
    const last = segments[segments.length - 1];
    return [...segments.slice(0, -1), [...last, p]];
  }, [[]]).filter((seg) => seg.length);

  const warpJumps = (path) => path
    .map((p, i) => (p.warp && i > 0 ? [path[i - 1], p] : null))
    .filter(Boolean);

  const routeSvg = (route, style) => {
    const lines = splitAtWarps(route.path).map((seg) =>
      `<polyline points="${seg.map((p) => center(p).join(',')).join(' ')}" fill="none" stroke="${style.color}"
        stroke-width="${style.width}" stroke-opacity="${style.opacity}" stroke-linejoin="round" stroke-linecap="round"
        ${style.arrows ? 'marker-mid="url(#arrow)" marker-end="url(#arrow)"' : ''} />`);
    const jumps = warpJumps(route.path).map(([a, b]) => {
      const [x1, y1] = center(a);
      const [x2, y2] = center(b);
      const mx = (x1 + x2) / 2;
      const my = Math.min(y1, y2) - 40;
      return `<path d="M${x1},${y1} Q${mx},${my} ${x2},${y2}" fill="none" stroke="${style.color}" stroke-width="${Math.max(1.5, style.width - 2)}"
        stroke-dasharray="6 6" stroke-opacity="${style.opacity}" />`;
    });
    return [...lines, ...jumps].join('');
  };

  const selectedRoute = () => {
    const a = state.analysis;
    if (!a || state.selected === null) return null;
    if (state.selected === 'best') return a.opt.best;
    return a.all.routes.find((r) => r.id === state.selected) || null;
  };

  const renderOverlay = (extra = '') => {
    const defs = `<defs><marker id="arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" fill="#ffb547" /></marker></defs>`;
    const a = state.analysis;
    const all = a && state.showAll
      ? a.all.routes.slice(0, ROUTE_DRAW_LIMIT).map((r) => routeSvg(r, { color: '#6fd3ff', width: 2, opacity: 0.18 })).join('')
      : '';
    const sel = selectedRoute();
    const chosen = sel ? routeSvg(sel, { color: '#ffb547', width: 4, opacity: 0.95, arrows: true }) : '';
    $('overlay').innerHTML = defs + all + chosen + extra;
  };

  const renderThreat = () => {
    const rows = Object.values(Engine.CREATURES).map((cr) => {
      const result = Engine.findOptimalRoute(contextFor(cr.id));
      return { cr, best: result.best };
    });
    const allHeld = rows.every((row) => !row.best);
    $('threat').innerHTML = rows.map(({ cr, best }) => `
      <div class="threat-row ${best ? 'breach' : 'held'}">
        <span>${cr.icon} ${cr.plural}</span>
        <b>${best ? `ПРОБИВ · стигат с ${best.hpLeft} HP` : 'СПРЕНИ · никой не оцелява'}</b>
      </div>`).join('') + (allHeld ? '<div class="threat-row win">🏆 Хранилището е защитено от двете вълни!</div>' : '');
  };

  const renderInventory = (snap) => {
    const creature = Engine.CREATURES[state.creature];
    const s = snap || { hp: creature.hp, maxHp: creature.hp, keys: '', crumbs: 0, gates: [], steps: 0, label: 'в гнездото' };
    const pct = Math.max(0, Math.min(100, (s.hp / s.maxHp) * 100));
    const crumbSlots = [0, 1].map((i) => `<div class="slot ${s.crumbs > i ? 'filled c' : ''}">🍞<small>трохи</small></div>`).join('');
    $('inventory').innerHTML = `
      <div class="inv-head"><span class="who">${creature.icon} ${creature.name}</span><span class="note" style="margin:0">${s.label || ''}</span></div>
      <div class="inv-hp"><div class="inv-head"><span>HP</span><b>${s.hp} / ${s.maxHp}${s.hp > s.maxHp ? ' (нахранен)' : ''}</b></div>
        <div class="bar"><b style="width:${pct}%"></b></div></div>
      <div class="slots">
        <div class="slot ${s.keys.includes('r') ? 'filled r' : ''}">🗝<small>ръждив</small></div>
        <div class="slot ${s.keys.includes('b') ? 'filled b' : ''}">🦴<small>костен</small></div>
        ${crumbSlots}
      </div>
      <div class="kv">
        <span>Стъпки</span><b>${s.steps}</b>
        <span>Минати порти</span><b>${s.gates.length ? s.gates.join(' → ') : '—'}</b>
        <span>Изядени трохи</span><b>${s.crumbs}</b>
      </div>`;
    $('sprite').querySelector('.sprite-hp b').style.width = `${pct}%`;
  };

  const renderStack = (frames, note = '') => {
    if (!frames.length) {
      $('stack').innerHTML = `<li class="empty">${note || 'Празен.'}</li>`;
      return;
    }
    const shown = frames.slice(-12).reverse();
    const hidden = frames.length - shown.length;
    $('stack').innerHTML = shown.map((f, i) => `
      <li class="${i === 0 ? 'top' : ''}"><span class="fn">explore${coord(f)}</span>
      <span class="meta">#${f.depth} · ${f.hp}HP${f.keys ? ` · 🔑${f.keys}` : ''}</span></li>`).join('')
      + (hidden > 0 ? `<li class="more">… още ${hidden} рамки отдолу</li>` : '');
  };

  const routeItems = (route) => route.items.map((i) => ITEM_LABELS[i]).join(', ') || '—';

  const renderRoutes = () => {
    const a = state.analysis;
    if (!a) {
      $('routes').innerHTML = '<p class="empty">Натисни „Всички маршрути“, за да стартираш пълното рекурсивно изследване.</p>';
      $('routeMeta').textContent = '';
      return;
    }
    const sorted = [...a.all.routes].sort(Engine.compareRoutes);
    const bestId = sorted.length ? sorted[0].id : null;
    $('routeMeta').textContent = `${fmt(a.all.routes.length)} валидни · ${fmt(a.all.died)} загинали разклонения`;
    if (!sorted.length) {
      $('routes').innerHTML = '<p class="empty">Няма нито един оцеляващ маршрут — всяко разклонение загива в обхвата на кулите или опира в препятствие.</p>';
      return;
    }
    const rows = sorted.slice(0, ROUTE_LIST_LIMIT).map((route) => `
      <div class="route ${route.id === bestId ? 'best' : ''} ${state.selected === route.id ? 'active' : ''}" data-route="${route.id}">
        <span class="rid">#${route.id}</span>
        <span>👣 ${route.steps}</span>
        <span>❤ ${route.hpLeft}</span>
        <span>${routeItems(route)}${route.gates.length ? ` · 🚪${route.gates.join('')}` : ''}</span>
        <span class="ok">✔ до E</span>
        <span class="coords">${route.path.map((p) => (p.warp ? `⇝${coord(p)}` : coord(p))).join(' ')}</span>
      </div>`).join('');
    const more = sorted.length > ROUTE_LIST_LIMIT
      ? `<p class="empty">… показани са първите ${ROUTE_LIST_LIMIT} (подредени по оптималност) от ${fmt(sorted.length)}.</p>`
      : '';
    $('routes').innerHTML = rows + more;
  };

  const renderOptimal = () => {
    const a = state.analysis;
    if (!a) {
      $('optimal').innerHTML = '<p class="empty">Още няма изчисление.</p>';
      return;
    }
    const creature = Engine.CREATURES[a.creature];
    const best = a.opt.best;
    const criteria = `<ol class="criteria">
      <li><b>Оцеляване</b> — HP &gt; 0 на всяка стъпка (мъртво създание не стига никъде).</li>
      <li><b>Максимално HP при пристигане</b> — повече HP = повече изядено сирене.</li>
      <li><b>Минимум стъпки</b> — при равно HP по-бързият път печели.</li></ol>`;
    if (!best) {
      $('optimal').innerHTML = `<div class="verdict held">🛡 Отбраната държи: нито един маршрут не оцелява.</div>${criteria}
        <p class="compare">Изследвани бяха ${fmt(a.all.entries)} състояния, ${fmt(a.all.died)} разклонения загинаха в обхвата на кулите.</p>`;
      return;
    }
    const routes = a.all.routes;
    const shortest = routes.reduce((s, r) => (!s || r.steps < s.steps ? r : s), null);
    const sameHp = routes.filter((r) => r.hpLeft === best.hpLeft).length;
    const shortestNote = shortest && shortest.steps < best.steps
      ? `Най-краткият маршрут (#${shortest.id}) е само <b>${shortest.steps}</b> стъпки, но пристига с <b>${shortest.hpLeft} HP</b>
         (поема ${shortest.damageTaken} щета, изяжда ${shortest.crumbs} трохи). Оптималният е по-дълъг с ${best.steps - shortest.steps} стъпки,
         но запазва <b>${best.hpLeft - shortest.hpLeft} HP</b> повече.`
      : 'Оптималният маршрут е и най-краткият — няма компромис между скорост и оцеляване.';
    $('optimal').innerHTML = `
      <div class="verdict">${creature.icon} Пробив: стига хранилището с <b>${best.hpLeft} HP</b> за <b>${best.steps}</b> стъпки.</div>
      ${criteria}
      <div class="kv" style="margin-bottom:8px">
        <span>Събрани предмети</span><b>${routeItems(best)}</b>
        <span>Минати порти</span><b>${best.gates.join(' → ') || '—'}</b>
        <span>Поета щета</span><b>${best.damageTaken}</b>
        <span>Маршрути със същото HP</span><b>${sameHp}</b>
      </div>
      <p class="compare">${shortestNote}</p>
      <button class="btn wide" id="showBest">Покажи на картата</button>`;
  };

  const renderStats = () => {
    const a = state.analysis;
    if (!a) {
      $('stats').innerHTML = '<p class="empty">Статистиката се появява след „Всички маршрути“.</p>';
      return;
    }
    const n = a.all;
    const o = a.opt;
    const same = (!n.best && !o.best) || (n.best && o.best && n.best.hpLeft === o.best.hpLeft && n.best.steps === o.best.steps);
    const row = (label, x, y, lowerIsBetter = true) => {
      const win = typeof x === 'number' && typeof y === 'number' && (lowerIsBetter ? y < x : y > x);
      return `<tr><td>${label}</td><td>${typeof x === 'number' ? fmt(x) : x}</td><td class="${win ? 'win' : ''}">${typeof y === 'number' ? fmt(y) : y}</td></tr>`;
    };
    $('stats').innerHTML = `
      <table class="stats">
        <thead><tr><th>Показател</th><th>Наивен DFS</th><th>Мемо + граница</th></tr></thead>
        <tbody>
          ${row('Рекурсивни извиквания', n.calls, o.calls)}
          ${row('Влизания в клетка (състояния)', n.entries, o.entries)}
          ${row('Уникални изследвани позиции', n.uniqueCells, o.uniqueCells, false)}
          ${row('Открити валидни маршрути', n.routes.length, `${o.improvements} подобр.`)}
          ${row('Загинали разклонения', n.died, o.died)}
          ${row('Блокирани ходове', n.blocked, o.blocked)}
          ${row('Задънени улици', n.deadEnds, '—')}
          ${row('Избегнати повторни състояния', 0, o.memoHits, false)}
          ${row('Отрязани от горна граница', 0, o.boundPrunes, false)}
          ${row('Състояния в кеша', '—', o.cachedStates)}
          ${row('Време (ms)', Number(a.tNaive.toFixed(1)), Number(a.tOpt.toFixed(1)))}
        </tbody>
      </table>
      <div class="speedup ${same ? '' : 'warn'}">
        ${same ? '✔ Двата алгоритъма намират един и същ оптимум.' : '✘ Резултатите се различават!'}<br>
        ${fmt(Math.round(n.calls / Math.max(1, o.calls)))}× по-малко извиквания,
        ${(a.tNaive / Math.max(0.01, a.tOpt)).toFixed(1)}× по-бързо.
      </div>`;
  };

  const renderAll = () => {
    renderLevels();
    renderWaves();
    renderTools();
    renderBoard();
    renderRoutes();
    renderOptimal();
    renderStats();
    renderInventory(null);
    renderThreat();
  };

  const invalidate = () => {
    newToken();
    hideSprite();
    setState({ analysis: null, selected: null });
    renderStack([], 'Празен — стартирай „Проследи DFS“.');
    renderAll();
  };

  const moveSprite = (p, instant = false) => {
    const sprite = $('sprite');
    sprite.classList.add('visible');
    sprite.classList.toggle('warping', instant);
    sprite.style.setProperty('--dur', `${Math.max(30, delay() * 0.85)}ms`);
    sprite.style.transform = `translate(${p.c * CELL}px, ${p.r * CELL}px)`;
  };

  const hideSprite = () => $('sprite').classList.remove('visible');

  const setSpriteIcon = () => {
    $('sprite').querySelector('.sprite-icon').textContent = Engine.CREATURES[state.creature].icon;
  };

  const floatText = (p, text, cls) => {
    const node = document.createElement('div');
    node.className = `float ${cls}`;
    node.textContent = text;
    node.style.left = `${p.c * CELL}px`;
    node.style.top = `${p.r * CELL + 8}px`;
    $('fx').appendChild(node);
    setTimeout(() => node.remove(), 950);
  };

  const flash = (r, c, cls) => {
    if (r < 0 || c < 0 || r >= state.grid.length || c >= state.grid[0].length) return;
    const node = cellEl(r, c);
    node.classList.remove(cls);
    void node.offsetWidth;
    node.classList.add(cls);
  };

  const markStack = (frames) => {
    const onStack = new Set(frames.map((f) => `${f.r},${f.c}`));
    Array.from($('cells').children).forEach((node) => {
      node.classList.toggle('on-stack', onStack.has(`${node.dataset.r},${node.dataset.c}`));
    });
  };

  const clearMarks = () => {
    Array.from($('cells').children).forEach((node) => node.classList.remove('on-stack', 'backtracked'));
    $('fx').innerHTML = '';
  };

  const playTrace = async (events, i, frames, token) => {
    if (!alive(token) || i >= events.length) return frames;
    const ev = events[i];
    const pause = delay();

    if (ev.type === 'enter' || ev.type === 'found') {
      const next = ev.type === 'enter' ? [...frames, ev] : frames;
      if (ev.warpFrom) {
        moveSprite(ev.warpFrom);
        await sleep(pause);
        moveSprite(ev, true);
        log(`⇝ тръба ${coord(ev.warpFrom)} → ${coord(ev)}`, 'dim');
      } else {
        moveSprite(ev);
      }
      markStack(next);
      renderStack(next);
      renderInventory({ ...ev, label: ev.type === 'found' ? 'в хранилището!' : `дълбочина ${ev.depth}` });
      if (ev.type === 'found') {
        log(`🏁 Хранилището е достигнато на дълбочина ${ev.depth} — базов случай „изход“.`, 'good');
        return next;
      }
      log(`→ explore${coord(ev)} · дълбочина ${ev.depth} · ${ev.hp} HP`);
      await sleep(pause);
      return playTrace(events, i + 1, next, token);
    }

    if (ev.type === 'reject') {
      flash(ev.r, ev.c, 'flash-reject');
      if (!['edge', 'wall'].includes(ev.reason)) log(`✖ ${coord(ev)}: ${Engine.REASONS[ev.reason]}`, 'dim');
      await sleep(pause * 0.3);
      return playTrace(events, i + 1, frames, token);
    }

    if (ev.type === 'die') {
      flash(ev.r, ev.c, 'flash-die');
      floatText(ev, '☠', 'bad');
      log(`☠ ${coord(ev)}: HP ≤ 0 — базов случай „смърт“, разклонението се отрязва.`, 'bad');
      const next = frames.slice(0, -1);
      await sleep(pause * 1.5);
      if (next.length) moveSprite(next[next.length - 1]);
      markStack(next);
      renderStack(next);
      return playTrace(events, i + 1, next, token);
    }

    if (ev.type === 'back') {
      const node = cellEl(ev.r, ev.c);
      if (node) node.classList.add('backtracked');
      const next = frames.slice(0, -1);
      log(`↩ backtrack от ${coord(ev)} — всички 4 посоки са изчерпани`, 'bad');
      if (next.length) moveSprite(next[next.length - 1]);
      markStack(next);
      renderStack(next);
      if (next.length) renderInventory({ ...next[next.length - 1], label: 'след връщане назад' });
      await sleep(pause);
      return playTrace(events, i + 1, next, token);
    }

    return playTrace(events, i + 1, frames, token);
  };

  const runTrace = async () => {
    const token = newToken();
    setState({ selected: null });
    renderOverlay();
    renderBoard();
    clearMarks();
    setSpriteIcon();
    const ctx = currentContext();
    const trace = Engine.traceFirstRoute(ctx, TRACE_LIMIT);
    log(`👣 Старт на рекурсивното търсене от ${coord(ctx.start)} — ${trace.log.length} събития в записа.`, 'good');
    const frames = await playTrace(trace.log, 0, [], token);
    if (!alive(token)) return;
    if (trace.found) {
      renderOverlay(routeSvg(trace.route, { color: '#a8e063', width: 4, opacity: 0.9, arrows: true }));
      toast(`Първият намерен маршрут: ${trace.route.steps} стъпки, ${trace.route.hpLeft} HP. Call stack-ът е с дълбочина ${frames.length}.`, true);
    } else if (trace.halted) {
      log(`… записът е спрян след ${TRACE_LIMIT} събития.`, 'dim');
    } else {
      log('Всички клонове са изчерпани — няма оцеляващ маршрут.', 'bad');
      toast('Рекурсията изчерпа всички клонове: няма оцеляващ маршрут.', true);
      renderStack([], 'Стекът се изпразни — търсенето приключи без успех.');
    }
  };

  const analyze = () => {
    const ctx = currentContext();
    const t0 = performance.now();
    const all = Engine.findAllRoutes(ctx);
    const t1 = performance.now();
    const opt = Engine.findOptimalRoute(ctx);
    const t2 = performance.now();
    setState({ analysis: { all, opt, tNaive: t1 - t0, tOpt: t2 - t1, creature: state.creature } });
    return state.analysis;
  };

  const runAll = () => {
    newToken();
    hideSprite();
    clearMarks();
    const a = analyze();
    setState({ selected: a.opt.best ? 'best' : null, showAll: true });
    $('showAll').checked = true;
    renderRoutes();
    renderOptimal();
    renderStats();
    renderOverlay();
    if (a.opt.best) renderInventory(routeSnapshot(a.opt.best, 'край на оптималния маршрут'));
    log(`🧭 Наивният DFS намери ${fmt(a.all.routes.length)} маршрута с ${fmt(a.all.calls)} извиквания (${a.tNaive.toFixed(1)} ms).`, 'good');
    log(`⚡ Оптимизираният: ${fmt(a.opt.calls)} извиквания, ${fmt(a.opt.memoHits)} избегнати повторения (${a.tOpt.toFixed(1)} ms).`, 'good');
  };

  const runBest = () => {
    if (!state.analysis || state.analysis.creature !== state.creature) analyze();
    newToken();
    hideSprite();
    setState({ selected: state.analysis.opt.best ? 'best' : null, showAll: false });
    $('showAll').checked = false;
    renderRoutes();
    renderOptimal();
    renderStats();
    renderOverlay();
    const best = state.analysis.opt.best;
    if (best) {
      renderInventory(routeSnapshot(best, 'край на оптималния маршрут'));
      log(`⭐ Оптимален маршрут: ${best.steps} стъпки, пристига с ${best.hpLeft} HP.`, 'good');
    } else {
      log('⭐ Няма оптимален маршрут — всички разклонения загиват.', 'good');
      toast('Отбраната държи — няма оцеляващ маршрут за тази вълна.', true);
    }
    $('optimal').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const routeSnapshot = (route, label, upto = route.path.length - 1) => {
    const prefix = route.path.slice(0, upto + 1);
    const items = route.items.slice(0, prefix.filter((p) => p.notes.some((n) => n.startsWith('ключ') || n.startsWith('+'))).length);
    const p = prefix[prefix.length - 1];
    return {
      hp: p.hp,
      maxHp: Engine.CREATURES[state.creature].hp,
      keys: items.filter((i) => i !== 'c').join(''),
      crumbs: items.filter((i) => i === 'c').length,
      gates: prefix.filter((q) => q.notes.some((n) => n.startsWith('порта'))).map((q) => state.grid[q.r][q.c]),
      steps: prefix.filter((q) => !q.warp).length - 1,
      label,
    };
  };

  const playWave = async (route, i, token) => {
    if (!alive(token) || i >= route.path.length) return;
    const p = route.path[i];
    moveSprite(p, p.warp);
    if (p.hit) floatText(p, `−${p.hit}`, 'bad');
    if (p.heal) floatText(p, `+${p.heal}`, 'good');
    p.notes.filter((n) => n.startsWith('ключ') || n.startsWith('порта')).forEach((n) => {
      floatText(p, n.startsWith('ключ') ? '🔑' : '🚪', 'info');
      log(`${n.startsWith('ключ') ? '🔑 взе' : '🚪 отвори'} ${n} на ${coord(p)}`, 'dim');
    });
    renderInventory(routeSnapshot(route, `стъпка ${i}`, i));
    await sleep(delay() * 1.2);
    return playWave(route, i + 1, token);
  };

  const runWave = async () => {
    const token = newToken();
    clearMarks();
    setSpriteIcon();
    const ctx = currentContext();
    const result = Engine.findOptimalRoute(ctx);
    const creature = Engine.CREATURES[state.creature];
    if (!result.best) {
      hideSprite();
      $('board').classList.remove('glow');
      void $('board').offsetWidth;
      $('board').classList.add('glow');
      log(`🛡 Вълната ${creature.plural.toLowerCase()} е унищожена: ${fmt(result.died)} разклонения загинаха, ${fmt(result.calls)} рекурсивни извиквания.`, 'good');
      toast(`Победа! Нито един ${creature.name.toLowerCase()} не стига до хранилището.`, true);
      return;
    }
    setState({ selected: null });
    renderOverlay(routeSvg(result.best, { color: '#ff6b6b', width: 3, opacity: 0.55, arrows: true }));
    log(`⚔ ${creature.plural} тръгват по най-добрия за тях маршрут (${result.best.steps} стъпки).`);
    await playWave(result.best, 0, token);
    if (!alive(token)) return;
    $('board').classList.remove('shake');
    void $('board').offsetWidth;
    $('board').classList.add('shake');
    log(`💥 ПРОБИВ! ${creature.name} стигна хранилището с ${result.best.hpLeft} HP. Подсили отбраната.`, 'bad');
    toast(`Пробив! ${creature.name} изяде сиренето (${result.best.hpLeft} HP). Сложи кули по пътя му.`);
  };

  const tryPlaceTower = (r, c, type) => {
    const ch = state.grid[r][c];
    if (ch !== '.' || towerAt(r, c)) return toast('Кули се строят само на свободен под (.)');
    const cost = Engine.TOWERS[type].cost;
    if (cost > goldLeft()) return toast(`Нямаш достатъчно злато (${goldLeft()} < ${cost}).`);
    const towers = [...state.towers, Engine.deepFreeze({ r, c, type })];
    const blocked = Object.keys(Engine.CREATURES).filter((id) => !Engine.canReachVault(state.grid, towers, id));
    if (blocked.length) {
      return toast(`Не можеш да зазидаш пътя: ${blocked.map((id) => Engine.CREATURES[id].plural.toLowerCase()).join(' и ')} няма да имат никакъв път.`);
    }
    setState({ towers });
    log(`${Engine.TOWERS[type].icon} ${Engine.TOWERS[type].name} построена на ${coord({ r, c })}`);
    return invalidate();
  };

  const removeTower = (r, c) => {
    if (!towerAt(r, c)) return toast('Тук няма кула.');
    setState({ towers: state.towers.filter((t) => !(t.r === r && t.c === c)) });
    log(`✖ Кулата на ${coord({ r, c })} е премахната`);
    return invalidate();
  };

  const toggleWall = (r, c) => {
    const ch = state.grid[r][c];
    if (towerAt(r, c) || !['.', '#'].includes(ch)) return toast('Редакторът превключва само стена ⇄ под.');
    const swapped = Engine.toMatrix(state.grid.map((row, i) => row.map((x, j) => (i === r && j === c ? (ch === '#' ? '.' : '#') : x)).join('')));
    const blocked = Object.keys(Engine.CREATURES).filter((id) => !Engine.canReachVault(swapped, state.towers, id));
    if (blocked.length) return toast('Тази стена ще отреже хранилището напълно — отказано.');
    setState({ grid: swapped });
    log(`🧱 ${coord({ r, c })} стана ${ch === '#' ? 'под' : 'стена'} (нова матрица — оригиналът е непроменен)`);
    return invalidate();
  };

  const onCellClick = (event) => {
    const node = event.target.closest('.cell');
    if (!node) return;
    const r = Number(node.dataset.r);
    const c = Number(node.dataset.c);
    if (state.tool === 'remove') removeTower(r, c);
    else if (state.tool === 'wall') toggleWall(r, c);
    else tryPlaceTower(r, c, state.tool);
  };

  const onCellHover = (event) => {
    const node = event.target.closest('.cell');
    Array.from($('cells').children).forEach((n) => n.classList.remove('in-range'));
    if (!node || !Engine.TOWERS[state.tool]) return;
    const probe = { r: Number(node.dataset.r), c: Number(node.dataset.c), type: state.tool };
    Array.from($('cells').children).forEach((n) => {
      if (Engine.inRange(probe, Number(n.dataset.r), Number(n.dataset.c))) n.classList.add('in-range');
    });
  };

  const selectLevel = (level) => {
    setState({ level, grid: Engine.toMatrix(level.rows), towers: [], log: [] });
    $('ticker').innerHTML = '';
    log(`📜 Заредено: ${level.name}`);
    invalidate();
  };

  const bind = () => {
    $('levels').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-level]');
      if (btn) selectLevel(state.levels.find((l) => l.id === btn.dataset.level));
    });
    $('generate').addEventListener('click', () => {
      const level = Generator.generate(Math.floor(Math.random() * 1e9));
      setState({ levels: [...Dungeons, level] });
      selectLevel(level);
    });
    $('waves').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-creature]');
      if (!btn) return;
      setState({ creature: btn.dataset.creature });
      setSpriteIcon();
      invalidate();
    });
    $('tools').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tool]');
      if (!btn) return;
      setState({ tool: btn.dataset.tool });
      renderTools();
    });
    $('clearTowers').addEventListener('click', () => {
      setState({ towers: [] });
      invalidate();
    });
    $('cells').addEventListener('click', onCellClick);
    $('cells').addEventListener('mouseover', onCellHover);
    $('cells').addEventListener('mouseleave', () => Array.from($('cells').children).forEach((n) => n.classList.remove('in-range')));
    $('btnTrace').addEventListener('click', runTrace);
    $('btnAll').addEventListener('click', runAll);
    $('btnBest').addEventListener('click', runBest);
    $('btnWave').addEventListener('click', runWave);
    $('btnStop').addEventListener('click', () => {
      newToken();
      log('■ Анимацията е спряна.', 'dim');
    });
    $('showAll').addEventListener('change', (e) => {
      setState({ showAll: e.target.checked });
      renderOverlay();
    });
    $('routes').addEventListener('click', (e) => {
      const row = e.target.closest('[data-route]');
      if (!row) return;
      const id = Number(row.dataset.route);
      const route = state.analysis.all.routes.find((r) => r.id === id);
      setState({ selected: state.selected === id ? null : id });
      renderRoutes();
      renderOverlay();
      if (route) renderInventory(routeSnapshot(route, `маршрут #${id}`));
    });
    $('optimal').addEventListener('click', (e) => {
      if (e.target.id !== 'showBest') return;
      setState({ selected: 'best' });
      renderRoutes();
      renderOverlay();
    });
  };

  renderLegend();
  bind();
  setSpriteIcon();
  renderAll();
  log('Избери вълна, постави кули и пусни рекурсията.', 'dim');
})();
