const Engine = require('../js/engine.js');
const Dungeons = require('../js/dungeons.js');
const Generator = require('../js/generator.js');

const results = [];
const check = (name, ok, extra = '') => results.push({ name, ok, extra });

const randomTowers = (grid, seed, count) => {
  const floors = Engine.allCells(grid).filter((cell) => cell.ch === '.');
  const pickAt = (n, s, acc) => {
    if (n === 0 || floors.length === 0) return acc;
    const next = (s * 1103515245 + 12345) % 2147483648;
    const cell = floors[next % floors.length];
    const taken = acc.some((t) => t.r === cell.r && t.c === cell.c);
    const type = next % 2 === 0 ? 'cat' : 'spray';
    return pickAt(n - 1, next, taken ? acc : [...acc, { r: cell.r, c: cell.c, type }]);
  };
  return pickAt(count, seed, []);
};

const levels = [...Dungeons, ...[11, 222, 3333].map((seed) => Generator.generate(seed))];

levels.forEach((level) => {
  const grid = Engine.toMatrix(level.rows);
  const before = JSON.stringify(grid);

  ['rat', 'bug'].forEach((creature) => {
    const ctx = Engine.createContext(grid, [], creature);
    const all = Engine.findAllRoutes(ctx);
    const opt = Engine.findOptimalRoute(ctx);

    check(`${level.id}/${creature}: има маршрут`, all.routes.length > 0, `${all.routes.length} маршрута`);
    check(`${level.id}/${creature}: всички маршрути завършват в E`,
      all.routes.every((route) => grid[route.path.at(-1).r][route.path.at(-1).c] === 'E'));
    check(`${level.id}/${creature}: мемоизацията дава същия оптимум`,
      opt.best && opt.best.hpLeft === all.best.hpLeft && opt.best.steps === all.best.steps,
      `${all.calls} → ${opt.calls} извиквания`);
    check(`${level.id}/${creature}: маршрутите са различни`,
      new Set(all.routes.map((route) => route.path.map((p) => `${p.r},${p.c}`).join(' '))).size === all.routes.length);

    const traced = Engine.traceFirstRoute(ctx, 100000);
    check(`${level.id}/${creature}: проследяването намира маршрут`, traced.found);
  });

  [1, 2, 3, 4, 5, 6, 7, 8].forEach((seed) => {
    const towers = randomTowers(grid, seed * 7919, 3);
    ['rat', 'bug'].forEach((creature) => {
      const ctx = Engine.createContext(grid, towers, creature);
      const all = Engine.findAllRoutes(ctx);
      const opt = Engine.findOptimalRoute(ctx);
      const same = (!all.best && !opt.best)
        || (all.best && opt.best && all.best.hpLeft === opt.best.hpLeft && all.best.steps === opt.best.steps);
      check(`${level.id}/${creature}/кули#${seed}: оптимумът съвпада`, same);
      check(`${level.id}/${creature}/кули#${seed}: оцелелите имат HP > 0`,
        all.routes.every((route) => route.path.every((p) => p.hp > 0)));
    });
  });

  check(`${level.id}: подземието не е променено`, JSON.stringify(grid) === before && Object.isFrozen(grid[0]));
});

const failed = results.filter((r) => !r.ok);
results.filter((r) => !r.ok || r.extra).forEach((r) => console.log(`${r.ok ? '✔' : '✘'} ${r.name} ${r.extra}`));
console.log(`\n${results.length - failed.length}/${results.length} проверки минаха успешно.`);
process.exitCode = failed.length ? 1 : 0;
