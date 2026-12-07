const Generator = (() => {
  'use strict';

  const Core = typeof Engine !== 'undefined' ? Engine : require('./engine.js');

  const ROWS = 9;
  const COLS = 11;
  const MAX_ATTEMPTS = 60;
  const MAX_ROUTES = 1500;
  const MAX_CALLS = 120000;
  const STEPS = Object.freeze([
    { dr: 0, dc: 1 }, { dr: 1, dc: 0 }, { dr: 0, dc: -1 }, { dr: -1, dc: 0 },
  ]);

  const nextRandom = (seed) => {
    const s = (seed + 0x6d2b79f5) >>> 0;
    const a = Math.imul(s ^ (s >>> 15), s | 1);
    const b = a ^ (a + Math.imul(a ^ (a >>> 7), a | 61));
    return { value: ((b ^ (b >>> 14)) >>> 0) / 4294967296, seed: s };
  };

  const shuffle = (items, seed) => {
    if (items.length === 0) return { items: [], seed };
    const { value, seed: s1 } = nextRandom(seed);
    const i = Math.floor(value * items.length);
    const rest = shuffle([...items.slice(0, i), ...items.slice(i + 1)], s1);
    return { items: [items[i], ...rest.items], seed: rest.seed };
  };

  const blankGrid = () => Array.from({ length: ROWS }, () => Array.from({ length: COLS }, () => '#'));

  const setCell = (grid, r, c, ch) =>
    grid.map((row, i) => (i === r ? row.map((x, j) => (j === c ? ch : x)) : row));

  const carve = (grid, r, c, seed) => {
    const opened = setCell(grid, r, c, '.');
    const { items: dirs, seed: s1 } = shuffle(STEPS, seed);
    return dirs.reduce(({ grid: g, seed: s }, d) => {
      const nr = r + d.dr * 2;
      const nc = c + d.dc * 2;
      if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS || g[nr][nc] !== '#') return { grid: g, seed: s };
      return carve(setCell(g, r + d.dr, c + d.dc, '.'), nr, nc, s);
    }, { grid: opened, seed: s1 });
  };

  const cellsOf = (grid, pred) =>
    grid.flatMap((row, r) => row.map((ch, c) => ({ r, c, ch }))).filter((cell) => pred(cell, grid));

  const isThinWall = ({ r, c, ch }, grid) => {
    if (ch !== '#') return false;
    const open = (rr, cc) => rr >= 0 && rr < ROWS && cc >= 0 && cc < COLS && grid[rr][cc] !== '#';
    return (open(r, c - 1) && open(r, c + 1)) || (open(r - 1, c) && open(r + 1, c));
  };

  const paint = (grid, cells, ch) => cells.reduce((g, cell) => setCell(g, cell.r, cell.c, ch), grid);

  const decorate = (maze, seed) => {
    const withEnds = setCell(setCell(maze, 0, 0, 'S'), ROWS - 1, COLS - 1, 'E');
    const walls = shuffle(cellsOf(withEnds, isThinWall), seed);
    const looped = paint(paint(withEnds, walls.items.slice(0, 3), '.'), walls.items.slice(3, 5), '%');
    const floors = shuffle(cellsOf(looped, ({ ch }) => ch === '.'), walls.seed);
    const pick = (from, count) => floors.items.slice(from, from + count);
    const decorated = [
      ['r', pick(0, 1)], ['b', pick(1, 1)], ['c', pick(2, 2)], ['1', pick(4, 2)],
      ['~', pick(6, 2)], ['R', pick(8, 1)], ['T', pick(9, 1)],
    ].reduce((g, [ch, cells]) => paint(g, cells, ch), looped);
    return { grid: decorated, seed: floors.seed };
  };

  const isPlayable = (rows) => {
    const grid = Core.toMatrix(rows);
    return ['rat', 'bug'].every((id) => {
      if (!Core.canReachVault(grid, [], id)) return false;
      const tally = Core.countRoutesUpTo(Core.createContext(grid, [], id), MAX_ROUTES, MAX_CALLS);
      return !tally.capped && tally.routes > 0;
    });
  };

  const attempt = (seed, tries) => {
    const maze = carve(blankGrid(), 0, 0, seed);
    const { grid } = decorate(maze.grid, maze.seed);
    const rows = grid.map((row) => row.join(''));
    if (isPlayable(rows) || tries >= MAX_ATTEMPTS) return { rows, seed };
    return attempt(nextRandom(seed + tries).seed, tries + 1);
  };

  const generate = (seed) => {
    const result = attempt(seed >>> 0, 0);
    return Object.freeze({
      id: 'gen',
      name: 'Генериран лабиринт',
      tag: `Семе ${result.seed % 100000}`,
      gold: 13,
      desc: 'Изкопан от рекурсивен backtracking генератор: всяка клетка се отваря рекурсивно, после се пробиват няколко стени за алтернативни пътища и се разхвърлят ключове, порти, тръби и трохи.',
      rows: Object.freeze(result.rows),
    });
  };

  return Object.freeze({ generate });
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Generator;
