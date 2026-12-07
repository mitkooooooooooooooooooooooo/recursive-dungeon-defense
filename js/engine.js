const Engine = (() => {
  'use strict';

  const deepFreeze = (obj) => {
    Object.values(obj).forEach((value) => {
      if (value && typeof value === 'object' && !Object.isFrozen(value)) deepFreeze(value);
    });
    return Object.freeze(obj);
  };

  const DIRS = deepFreeze([
    { id: 'right', dr: 0, dc: 1, flow: '>', label: 'надясно' },
    { id: 'down', dr: 1, dc: 0, flow: 'v', label: 'надолу' },
    { id: 'left', dr: 0, dc: -1, flow: '<', label: 'наляво' },
    { id: 'up', dr: -1, dc: 0, flow: '^', label: 'нагоре' },
  ]);

  const CREATURES = deepFreeze({
    rat: {
      id: 'rat', name: 'Плъх', plural: 'Плъхове', icon: '🐀', hp: 12, walk: ['~'],
      perk: 'Плува през канална вода (~), но не се провира през пукнатини (%).',
    },
    bug: {
      id: 'bug', name: 'Бръмбар', plural: 'Бръмбари', icon: '🪲', hp: 8, walk: ['%'],
      perk: 'Провира се през пукнатини (%), но се дави в канална вода (~).',
    },
  });

  const TOWERS = deepFreeze({
    cat: {
      id: 'cat', name: 'Котка', icon: '🐈', cost: 4, range: 'ring', dmg: { rat: 3, bug: 1 },
      rangeLabel: '8-те съседни клетки',
    },
    spray: {
      id: 'spray', name: 'Спрей', icon: '🧴', cost: 3, range: 'cross', dmg: { rat: 1, bug: 3 },
      rangeLabel: 'до 2 клетки в права линия (+)',
    },
  });

  const GATES = deepFreeze({ R: ['r'], B: ['b'], T: ['r', 'b'] });
  const KEY_TILES = deepFreeze(['r', 'b']);
  const ONE_WAY = deepFreeze(['^', 'v', '<', '>']);
  const SPECIAL_TERRAIN = deepFreeze(['~', '%']);
  const CRUMB_HEAL = 2;

  const REASONS = deepFreeze({
    edge: 'извън картата',
    wall: 'стена',
    tower: 'кула',
    terrain: 'непроходим терен за това създание',
    oneway: 'еднопосочен поток в друга посока',
    locked: 'заключена порта (липсва ключ)',
    visited: 'вече посетено в това състояние',
  });

  const cellKey = (r, c) => `${r},${c}`;
  const visitKey = (r, c, keys, eaten) => `${r},${c}|${keys}|${eaten}`;
  const stateKey = (state) => `${state.pos.r},${state.pos.c}|${state.keys}|${state.eaten}`;
  const sortKeys = (keys) => keys.split('').sort().join('');
  const countBits = (n) => (n === 0 ? 0 : (n & 1) + countBits(n >>> 1));
  const isPipe = (ch) => ch >= '1' && ch <= '9';
  const addTo = (set, value) => (set.has(value) ? set : new Set(set).add(value));
  const union = (a, b) => (b.size === 0 ? a : a.size === 0 ? b : new Set([...a, ...b]));

  const toMatrix = (rows) => deepFreeze(rows.map((row) => row.split('')));
  const allCells = (grid) => grid.flatMap((row, r) => row.map((ch, c) => ({ r, c, ch })));
  const inBounds = (ctx, r, c) => r >= 0 && r < ctx.rows && c >= 0 && c < ctx.cols;
  const isExit = (ctx, pos) => pos.r === ctx.exit.r && pos.c === ctx.exit.c;

  const inRange = (tower, r, c) => {
    const dr = Math.abs(tower.r - r);
    const dc = Math.abs(tower.c - c);
    if (dr === 0 && dc === 0) return false;
    return TOWERS[tower.type].range === 'ring'
      ? dr <= 1 && dc <= 1
      : (dr === 0 && dc <= 2) || (dc === 0 && dr <= 2);
  };

  const buildDamageMap = (grid, towers, creatureId) =>
    grid.map((row, r) =>
      row.map((_, c) =>
        towers
          .filter((tower) => inRange(tower, r, c))
          .reduce((sum, tower) => sum + TOWERS[tower.type].dmg[creatureId], 0)));

  const buildPipes = (cells) => {
    const pipes = cells.filter((cell) => isPipe(cell.ch));
    return Object.fromEntries(
      pipes
        .map((p) => [cellKey(p.r, p.c), pipes.find((q) => q.ch === p.ch && (q.r !== p.r || q.c !== p.c))])
        .filter(([, mate]) => mate)
        .map(([key, mate]) => [key, { r: mate.r, c: mate.c }]));
  };

  const createContext = (grid, towers, creatureId) => {
    const cells = allCells(grid);
    const crumbs = cells.filter((cell) => cell.ch === 'c');
    return deepFreeze({
      grid,
      rows: grid.length,
      cols: grid[0].length,
      creature: CREATURES[creatureId],
      start: cells.find((cell) => cell.ch === 'S'),
      exit: cells.find((cell) => cell.ch === 'E'),
      towerAt: Object.fromEntries(towers.map((t) => [cellKey(t.r, t.c), t.type])),
      damage: buildDamageMap(grid, towers, creatureId),
      crumbIndex: Object.fromEntries(crumbs.map((cell, i) => [cellKey(cell.r, cell.c), i])),
      crumbCount: crumbs.length,
      pipes: buildPipes(cells),
    });
  };

  const preStart = (ctx) => ({
    pos: null,
    hp: ctx.creature.hp,
    keys: '',
    eaten: 0,
    steps: -1,
    items: [],
    gates: [],
    path: [],
    visited: new Set(),
  });

  const blockReason = (ctx, state, r, c, dir) => {
    if (!inBounds(ctx, r, c)) return 'edge';
    const ch = ctx.grid[r][c];
    if (ch === '#') return 'wall';
    if (ctx.towerAt[cellKey(r, c)]) return 'tower';
    if (SPECIAL_TERRAIN.includes(ch) && !ctx.creature.walk.includes(ch)) return 'terrain';
    if (dir && ONE_WAY.includes(ch) && ch !== dir.flow) return 'oneway';
    if (GATES[ch] && !GATES[ch].every((key) => state.keys.includes(key))) return 'locked';
    const landing = ctx.pipes[cellKey(r, c)] || { r, c };
    if (state.visited.has(visitKey(landing.r, landing.c, state.keys, state.eaten))) return 'visited';
    return null;
  };

  const standOn = (ctx, state, r, c, warp, lands) => {
    const ch = ctx.grid[r][c];
    const newKey = KEY_TILES.includes(ch) && !state.keys.includes(ch);
    const crumbIdx = ctx.crumbIndex[cellKey(r, c)];
    const newCrumb = crumbIdx !== undefined && (state.eaten & (1 << crumbIdx)) === 0;
    const heal = newCrumb ? CRUMB_HEAL : 0;
    const hit = ctx.damage[r][c];
    const keys = newKey ? sortKeys(state.keys + ch) : state.keys;
    const hp = state.hp + heal - hit;
    const eaten = newCrumb ? state.eaten | (1 << crumbIdx) : state.eaten;
    const notes = [
      warp && 'тръба',
      newKey && `ключ ${ch}`,
      GATES[ch] && `порта ${ch}`,
      newCrumb && `+${heal} HP`,
      hit > 0 && `-${hit} HP`,
    ].filter(Boolean);
    return {
      ...state,
      pos: { r, c },
      hp,
      keys,
      eaten,
      items: newKey ? [...state.items, ch] : newCrumb ? [...state.items, 'c'] : state.items,
      gates: GATES[ch] ? [...state.gates, ch] : state.gates,
      visited: lands ? new Set(state.visited).add(visitKey(r, c, keys, eaten)) : state.visited,
      path: [...state.path, { r, c, hp, hit, heal, warp, notes }],
    };
  };

  const enterCell = (ctx, state, r, c) => {
    const mate = ctx.pipes[cellKey(r, c)];
    const stepped = standOn(ctx, { ...state, steps: state.steps + 1 }, r, c, false, !mate);
    return mate ? standOn(ctx, stepped, mate.r, mate.c, true, true) : stepped;
  };

  const toRoute = (state) => ({
    path: state.path,
    steps: state.steps,
    hpLeft: state.hp,
    items: state.items,
    gates: state.gates,
    keys: state.keys,
    crumbs: countBits(state.eaten),
    damageTaken: state.path.reduce((sum, p) => sum + p.hit, 0),
    reachedExit: true,
  });

  const compareRoutes = (a, b) => (b.hpLeft - a.hpLeft) || (a.steps - b.steps);
  const isBetterRoute = (route, best) => !best || compareRoutes(route, best) < 0;

  const emptyReport = () => ({
    routes: [], calls: 0, entries: 0, blocked: 0, died: 0, deadEnds: 0, cells: new Set(),
  });

  const mergeReports = (a, b) => ({
    routes: b.routes.length ? a.routes.concat(b.routes) : a.routes,
    calls: a.calls + b.calls,
    entries: a.entries + b.entries,
    blocked: a.blocked + b.blocked,
    died: a.died + b.died,
    deadEnds: a.deadEnds + b.deadEnds,
    cells: union(a.cells, b.cells),
  });

  const exploreAll = (ctx, state, r, c, dir) => {
    if (blockReason(ctx, state, r, c, dir)) {
      return { ...emptyReport(), calls: 1, blocked: 1 };
    }
    const next = enterCell(ctx, state, r, c);
    const here = {
      ...emptyReport(),
      calls: 1,
      entries: 1,
      cells: new Set([cellKey(r, c), cellKey(next.pos.r, next.pos.c)]),
    };
    if (next.hp <= 0) return { ...here, died: 1 };
    if (isExit(ctx, next.pos)) return { ...here, routes: [toRoute(next)] };

    const children = DIRS.map((d) => exploreAll(ctx, next, next.pos.r + d.dr, next.pos.c + d.dc, d));
    const merged = children.reduce(mergeReports, here);
    const stuck = children.every((child) => child.entries === 0);
    return stuck ? { ...merged, deadEnds: merged.deadEnds + 1 } : merged;
  };

  const findAllRoutes = (ctx) => {
    const report = exploreAll(ctx, preStart(ctx), ctx.start.r, ctx.start.c, null);
    const routes = report.routes.map((route, i) => ({ ...route, id: i + 1 }));
    const best = routes.reduce((b, route) => (isBetterRoute(route, b) ? route : b), null);
    return { ...report, routes, best, uniqueCells: report.cells.size };
  };

  const remainingCrumbs = (ctx, state) => ctx.crumbCount - countBits(state.eaten);

  const canStillWin = (ctx, state, best) => {
    if (!best) return true;
    const optimisticHp = state.hp + CRUMB_HEAL * remainingCrumbs(ctx, state);
    if (optimisticHp !== best.hpLeft) return optimisticHp > best.hpLeft;
    return state.steps + 1 < best.steps;
  };

  const dominates = (a, b) => a.hp >= b.hp && a.steps <= b.steps;

  const isDominated = (memo, state) =>
    (memo.get(stateKey(state)) || []).some((seen) => dominates(seen, state));

  const remember = (memo, state) => {
    const entry = { hp: state.hp, steps: state.steps };
    const kept = (memo.get(stateKey(state)) || []).filter((seen) => !dominates(entry, seen));
    memo.set(stateKey(state), [...kept, entry]);
  };

  const exploreBest = (ctx, state, r, c, dir, acc0, memo) => {
    const acc = { ...acc0, calls: acc0.calls + 1 };
    if (blockReason(ctx, state, r, c, dir)) return { ...acc, blocked: acc.blocked + 1 };

    const next = enterCell(ctx, state, r, c);
    const seen = {
      ...acc,
      entries: acc.entries + 1,
      cells: addTo(addTo(acc.cells, cellKey(r, c)), cellKey(next.pos.r, next.pos.c)),
    };
    if (next.hp <= 0) return { ...seen, died: seen.died + 1 };
    if (isExit(ctx, next.pos)) {
      const route = toRoute(next);
      return isBetterRoute(route, seen.best)
        ? { ...seen, best: route, improvements: seen.improvements + 1 }
        : seen;
    }
    if (!canStillWin(ctx, next, seen.best)) return { ...seen, boundPrunes: seen.boundPrunes + 1 };
    if (isDominated(memo, next)) return { ...seen, memoHits: seen.memoHits + 1 };
    remember(memo, next);

    return DIRS.reduce(
      (a, d) => exploreBest(ctx, next, next.pos.r + d.dr, next.pos.c + d.dc, d, a, memo),
      seen);
  };

  const findOptimalRoute = (ctx) => {
    const memo = new Map();
    const start = {
      best: null, calls: 0, entries: 0, blocked: 0, died: 0,
      memoHits: 0, boundPrunes: 0, improvements: 0, cells: new Set(),
    };
    const result = exploreBest(ctx, preStart(ctx), ctx.start.r, ctx.start.c, null, start, memo);
    return { ...result, uniqueCells: result.cells.size, cachedStates: memo.size };
  };

  const snapshot = (ctx, state, depth) => ({
    r: state.pos.r,
    c: state.pos.c,
    depth,
    hp: state.hp,
    maxHp: ctx.creature.hp,
    keys: state.keys,
    crumbs: countBits(state.eaten),
    gates: state.gates,
    steps: state.steps,
    warpFrom: state.path.length > 1 && state.path[state.path.length - 1].warp
      ? state.path[state.path.length - 2]
      : null,
  });

  const traceFirstRoute = (ctx, limit = 1500) => {
    const visit = (state, r, c, dir, depth, log) => {
      if (log.length >= limit) return { found: false, halted: true, log };
      const reason = blockReason(ctx, state, r, c, dir);
      if (reason) return { found: false, log: [...log, { type: 'reject', r, c, reason, depth }] };

      const next = enterCell(ctx, state, r, c);
      const entered = [...log, { type: 'enter', ...snapshot(ctx, next, depth) }];
      if (next.hp <= 0) return { found: false, log: [...entered, { type: 'die', r: next.pos.r, c: next.pos.c, depth }] };
      if (isExit(ctx, next.pos)) {
        return { found: true, route: toRoute(next), log: [...entered, { type: 'found', ...snapshot(ctx, next, depth) }] };
      }

      const tryDirs = (dirs, current) => {
        if (dirs.length === 0) return { found: false, log: current };
        const [d, ...rest] = dirs;
        const result = visit(next, next.pos.r + d.dr, next.pos.c + d.dc, d, depth + 1, current);
        return result.found || result.halted ? result : tryDirs(rest, result.log);
      };

      const result = tryDirs(DIRS, entered);
      return result.found || result.halted
        ? result
        : { found: false, log: [...result.log, { type: 'back', r: next.pos.r, c: next.pos.c, depth }] };
    };
    return visit(preStart(ctx), ctx.start.r, ctx.start.c, null, 0, []);
  };

  const countRoutesUpTo = (ctx, routeLimit, callLimit) => {
    const count = (state, r, c, dir, acc) => {
      if (acc.routes > routeLimit || acc.calls > callLimit) return { ...acc, capped: true };
      const tick = { ...acc, calls: acc.calls + 1 };
      if (blockReason(ctx, state, r, c, dir)) return tick;
      const next = enterCell(ctx, state, r, c);
      if (next.hp <= 0) return tick;
      if (isExit(ctx, next.pos)) return { ...tick, routes: tick.routes + 1 };
      return DIRS.reduce((a, d) => count(next, next.pos.r + d.dr, next.pos.c + d.dc, d, a), tick);
    };
    return count(preStart(ctx), ctx.start.r, ctx.start.c, null, { routes: 0, calls: 0, capped: false });
  };

  const canReachVault = (grid, towers, creatureId) => {
    const ctx = createContext(grid, towers, creatureId);
    const flood = (state, r, c, dir, seen) => {
      const probe = { ...state, visited: seen };
      if (blockReason(ctx, probe, r, c, dir)) return { found: false, seen };
      const next = enterCell(ctx, probe, r, c);
      if (isExit(ctx, next.pos)) return { found: true, seen: next.visited };
      const spread = (dirs, current) => {
        if (dirs.length === 0) return { found: false, seen: current };
        const [d, ...rest] = dirs;
        const result = flood(next, next.pos.r + d.dr, next.pos.c + d.dc, d, current);
        return result.found ? result : spread(rest, result.seen);
      };
      return spread(DIRS, next.visited);
    };
    return flood(preStart(ctx), ctx.start.r, ctx.start.c, null, new Set()).found;
  };

  return deepFreeze({
    DIRS, CREATURES, TOWERS, GATES, KEY_TILES, CRUMB_HEAL, REASONS,
    deepFreeze, toMatrix, allCells, cellKey, inRange,
    createContext, findAllRoutes, findOptimalRoute, traceFirstRoute, canReachVault, countRoutesUpTo, compareRoutes,
  });
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
