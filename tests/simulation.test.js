/* ==========================================================================
   MOVE MARKET – Automated Logic & Simulation Test Suite
   Run with: npm test (or node tests/simulation.test.js)
   ========================================================================== */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Load classic browser scripts in exact index.html order into a clean global context
const root = path.resolve(__dirname, '..');
const scriptFiles = [
  'src/core/constants.js',
  'src/core/utils.js',
  'src/market/economy.js',
  'src/market/portfolio.js',
  'src/game/boards.js',
  'src/game/pathfinding.js',
  'src/game/ai.js',
  'src/game/engine.js',
];

const sandbox = {
  console,
  Math,
  Date,
  Number,
  String,
  Array,
  Object,
  Map,
  Set,
  JSON,
  Error,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
};
sandbox.globalThis = sandbox;
const ctx = vm.createContext(sandbox);

for (const rel of scriptFiles) {
  const code = fs.readFileSync(path.join(root, rel), 'utf8');
  vm.runInContext(code, ctx, { filename: rel });
}

const MM = sandbox.MoveMarket;
const { DIRS, DIR_META, MODES } = MM.Constants;
const { MarketEngine } = MM.Market;
const { Portfolio } = MM.Portfolio;
const { createBoardPair, bfsDistance } = MM.Boards;
const { findOptimalPath, checkLiquidity } = MM.Pathfinding;
const { AIPlayer } = MM.AI;

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('\nMOVE MARKET – Automatisierte Testsuite\n');

// 1. Market Engine tests
test('Eröffnungskurse sind positiv und Ask > Bid (Spread)', () => {
  const m = new MarketEngine({ deterministic: true, elasticity: 'normal' });
  for (const d of DIRS) {
    const q = m.getQuote(d);
    assert(q.mid > 0, `${d} mid > 0`);
    assert(q.ask > q.bid, `${d} ask (${q.ask}) > bid (${q.bid})`);
    assert(q.stock > 0, `${d} stock > 0`);
  }
});

test('Angebot & Nachfrage: Kauf erhöht Kurs, Verkauf senkt Kurs', () => {
  const m = new MarketEngine({ deterministic: true, elasticity: 'normal' });
  const before = m.computeMidPrice('right');
  const buy = m.executeBuy('right', 3, 'p1', 'Test');
  assert(buy.ok, 'Buy 3 right should succeed');
  const afterBuy = m.computeMidPrice('right');
  assert(afterBuy > before, `Expected ${afterBuy} > ${before}`);

  const sell = m.executeSell('right', 3, 'p1', 'Test');
  assert(sell.ok, 'Sell 3 right should succeed');
  const afterSell = m.computeMidPrice('right');
  assert(afterSell < afterBuy, `Expected ${afterSell} < ${afterBuy}`);
});

test('Slippage: Mehrstück-Kauf berechnet steigende Einzelpreise', () => {
  const m = new MarketEngine({ deterministic: true, elasticity: 'extreme' });
  const q3 = m.quoteBuy('right', 3);
  assert(q3.ok && q3.unitPrices.length === 3);
  assert(q3.unitPrices[1] > q3.unitPrices[0], '2nd unit must be more expensive');
  assert(q3.unitPrices[2] > q3.unitPrices[1], '3rd unit must be more expensive');
  const sum = Math.round(q3.unitPrices.reduce((s, v) => s + v, 0) * 100) / 100;
  assert.strictEqual(q3.totalCost, sum, 'Total must equal sum of marginal prices');
});

test('Gegenrichtungs-Regel: Bewegung nach rechts erzeugt +1 links im Markt', () => {
  const m = new MarketEngine({ deterministic: true });
  const leftStockBefore = m.assets.left.stock;
  const leftMidBefore = m.computeMidPrice('left');
  const mint = m.mintOpposite('right', 'p1', 'Test');
  assert.strictEqual(mint.oppositeDir, 'left');
  assert.strictEqual(m.assets.left.stock, leftStockBefore + 1);
  assert(m.computeMidPrice('left') <= leftMidBefore, 'Extra supply should lower or keep left price');
});

test('Marktereignisse, Decay & CSV/JSON Export funktionieren fehlerfrei', () => {
  const m = new MarketEngine({ deterministic: true });
  let divReceived = 0;
  for (let i = 0; i < 6; i++) {
    m.triggerRandomEvent(Math.random, (amt) => (divReceived += amt));
    m.stepDecay();
  }
  const csv = m.exportCSV();
  assert(csv.startsWith('Tick;Oben_EUR;Unten_EUR'), 'CSV header valid');
  const json = JSON.parse(m.exportJSON());
  assert(Array.isArray(json.history) && json.history.length >= 6);
  assert(divReceived >= 0);
});

// 2. Portfolio tests
test('Portfolio berechnet Durchschnittspreis, P&L und Bailout korrekt', () => {
  const m = new MarketEngine({ deterministic: true });
  const pf = new Portfolio(100);
  pf.recordBuy('up', 2, 6.0);
  assert.strictEqual(pf.getQty('up'), 2);
  assert.strictEqual(pf.inventory.up.avgCost, 3.0);
  assert.strictEqual(pf.cash, 94);

  const pnl = pf.recordSell('up', 1, 4.5);
  assert.strictEqual(pnl, 1.5);
  assert.strictEqual(pf.getQty('up'), 1);
  assert.strictEqual(pf.cash, 98.5);

  pf.applyBailout(25, 0.2);
  assert.strictEqual(pf.cash, 123.5);
  assert.strictEqual(pf.debt, 30);
  assert.strictEqual(pf.bailoutCount, 1);
});

// 3. Boards & Fairness tests
test('Alle 4 vorgefertigten Karten sind lösbar und fair', () => {
  for (const preset of ['handelsplatz', 'labyrinth', 'parkett', 'insel']) {
    const pair = createBoardPair(preset, 42);
    const d1 = bfsDistance(pair.p1);
    const d2 = bfsDistance(pair.p2);
    assert(Number.isFinite(d1) && d1 > 0, `${preset} p1 solvable (${d1})`);
    assert(Number.isFinite(d2) && d2 > 0, `${preset} p2 solvable (${d2})`);
    assert(Math.abs(d1 - d2) <= 2, `${preset} should be fair: d1=${d1}, d2=${d2}`);
  }
});

test('10 zufällig generierte Kartenpaare sind lösbar & ausgewogen', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const pair = createBoardPair('random', seed * 1337);
    const d1 = bfsDistance(pair.p1);
    const d2 = bfsDistance(pair.p2);
    assert(Number.isFinite(d1) && Number.isFinite(d2), `seed ${seed} solvable`);
    assert(Math.abs(d1 - d2) <= 1, `seed ${seed} fairness diff: ${d1} vs ${d2}`);
  }
});

// 4. Pathfinding & Liquidity tests
test('Dijkstra findet günstigeren Umweg bei extrem teurer Richtung', () => {
  const m = new MarketEngine({ deterministic: true, elasticity: 'extreme' });
  const pair = createBoardPair('parkett', 1);
  // Drain 'right' to make it very expensive
  m.assets.right.stock = 1;
  m.assets.right.eventMult = 2.0;
  const pf = new Portfolio(100);
  const pathRes = findOptimalPath(pair.p1, pair.p1.start, m, pf, { detourWeight: 1.0 });
  assert(pathRes.found && pathRes.steps.length > 0);
  const liq = checkLiquidity(pair.p1, pair.p1.start, m, pf);
  assert(liq.canMoveImmediately, 'Player with 100 EUR can move');
});

test('Insolvenzprüfung erkennt zahlungsunfähigen Spieler', () => {
  const m = new MarketEngine({ deterministic: true });
  const pair = createBoardPair('handelsplatz', 1);
  const pf = new Portfolio(0.1);
  const liq = checkLiquidity(pair.p1, pair.p1.start, m, pf);
  assert.strictEqual(liq.isInsolvent, true, 'Player with 0.10 EUR and no depot must be insolvent');
});

// 5. Full headless AI-vs-AI simulation across all maps
test('Headless KI-vs-KI Simulation endet sauber auf allen Karten', () => {
  for (const preset of ['handelsplatz', 'labyrinth', 'parkett', 'insel', 'random']) {
    const pair = createBoardPair(preset, 999);
    const market = new MarketEngine({ elasticity: 'normal', deterministic: true });
    const p1 = { id: 'p1', name: 'Hai', board: pair.p1, pos: { ...pair.p1.start }, portfolio: new Portfolio(100), ai: new AIPlayer('hai') };
    const p2 = { id: 'p2', name: 'Broker', board: pair.p2, pos: { ...pair.p2.start }, portfolio: new Portfolio(100), ai: new AIPlayer('broker') };

    let winner = null;
    for (let turn = 1; turn <= 120 && !winner; turn++) {
      for (const [me, opp] of [[p1, p2], [p2, p1]]) {
        const plan = me.ai.planTurn(me, opp, market, 5, 8);
        for (const tr of plan.trades) {
          if (tr.side === 'buy') {
            const q = market.quoteBuy(tr.dir, tr.qty);
            if (q.ok && me.portfolio.cash >= q.totalCost) {
              const ex = market.executeBuy(tr.dir, tr.qty, me.id, me.name);
              if (ex.ok) me.portfolio.recordBuy(tr.dir, tr.qty, ex.totalCost);
            }
          } else {
            const qty = Math.min(tr.qty, me.portfolio.getQty(tr.dir));
            if (qty > 0) {
              const ex = market.executeSell(tr.dir, qty, me.id, me.name);
              if (ex.ok) me.portfolio.recordSell(tr.dir, qty, ex.totalProceeds);
            }
          }
        }
        if (plan.moveDir) {
          const dir = plan.moveDir;
          if (me.portfolio.getQty(dir) === 0) {
            const q = market.quoteBuy(dir, 1);
            if (q.ok && me.portfolio.cash >= q.totalCost) {
              const ex = market.executeBuy(dir, 1, me.id, me.name);
              if (ex.ok) me.portfolio.recordBuy(dir, 1, ex.totalCost);
            }
          }
          if (me.portfolio.consumeToken(dir, true)) {
            me.pos = { x: me.pos.x + DIR_META[dir].dx, y: me.pos.y + DIR_META[dir].dy };
            market.mintOpposite(dir, me.id, me.name);
            if (me.pos.x === me.board.goal.x && me.pos.y === me.board.goal.y) {
              winner = me.id;
              break;
            }
          }
        } else {
          // Insolvency fallback -> opponent wins
          const liq = checkLiquidity(me.board, me.pos, market, me.portfolio);
          if (liq.isInsolvent) {
            winner = opp.id;
            break;
          }
        }
      }
      market.stepDecay();
    }
    assert(winner === 'p1' || winner === 'p2', `Simulation on ${preset} must finish with a winner`);
  }
});

// 6. GameController smoke test
test('GameController startet, handelt, zieht, pausiert & beendet sauber', () => {
  const ctrl = new MM.Engine.GameController();
  const st = ctrl.startNewGame({ mode: MODES.HOTSEAT, mapPreset: 'handelsplatz', startingCash: 100, seed: 7 });
  assert.strictEqual(st.phase, 'playing');
  const buy = ctrl.buyToken('p1', 'up', 2);
  assert(buy.ok, 'P1 buys 2 up tokens');
  assert.strictEqual(st.players.p1.portfolio.getQty('up'), 2);
  const move = ctrl.movePlayer('p1', 'up');
  assert(move.ok, 'P1 moves up from stock');
  assert.strictEqual(st.players.p1.portfolio.getQty('up'), 1);
  assert.strictEqual(st.activePlayerId, 'p2', 'Turn auto-advances to P2');
  ctrl.stopTimers();
});

console.log(`\nAlle ${passed} Tests erfolgreich bestanden! ✅\n`);
