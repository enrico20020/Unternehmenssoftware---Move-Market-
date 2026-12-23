/* ==========================================================================
   MOVE MARKET – Person 3: HiDPI Canvas Kursdiagramme
   Live price curves with hover crosshair, supply/demand equilibrium bars,
   net-worth race chart, and inline order-card sparklines.
   ========================================================================== */
(function (global) {
  'use strict';

  const MoveMarket = (global.MoveMarket = global.MoveMarket || {});
  const { DIRS, DIR_META } = MoveMarket.Constants;
  const { formatEURShort, formatEUR } = MoveMarket.Utils;

  function prepCanvas(canvas) {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(10, Math.floor(rect.width));
    const h = Math.max(10, Math.floor(rect.height));
    const dpr = Math.min(2, global.devicePixelRatio || 1);
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }

  function themeColors() {
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    return {
      isLight,
      grid: isLight ? 'rgba(15, 23, 42, 0.09)' : 'rgba(148, 163, 184, 0.12)',
      axisText: isLight ? '#475569' : '#94a3b8',
      labelBg: isLight ? 'rgba(255,255,255,0.96)' : 'rgba(15,23,42,0.95)',
      labelBorder: isLight ? 'rgba(15,23,42,0.16)' : 'rgba(148,163,184,0.28)',
      labelText: isLight ? '#0f172a' : '#f1f5f9',
      p1: '#06b6d4',
      p2: '#f43f5e',
      warn: '#f59e0b',
      good: '#10b981',
      bad: '#ef4444',
    };
  }

  /**
   * Inline sparkline for each order card
   */
  function drawSparkline(canvas, values, color) {
    if (!canvas || !values || values.length === 0) return;
    const { ctx, w, h } = prepCanvas(canvas);
    const pad = 2;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = Math.max(0.4, max - min);

    const pts = values.map((v, i) => ({
      x: pad + (values.length === 1 ? (w - pad * 2) : (i / (values.length - 1)) * (w - pad * 2)),
      y: h - pad - ((v - min) / span) * (h - pad * 2),
    }));

    // Subtle area fill
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, hexAlpha(color, 0.28));
    grad.addColorStop(1, hexAlpha(color, 0.0));
    ctx.beginPath();
    ctx.moveTo(pts[0].x, h);
    pts.forEach((p) => ctx.lineTo(p.x, p.y));
    ctx.lineTo(pts[pts.length - 1].x, h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Line
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.75;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();

    // End dot
    const last = pts[pts.length - 1];
    ctx.beginPath();
    ctx.arc(last.x, last.y, 2.4, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  /**
   * Main 4-direction live price chart with optional hover crosshair index
   */
  function drawPriceChart(canvas, history, hoverX = null, activeDirs = DIRS) {
    if (!canvas || !history || history.length === 0) return;
    const { ctx, w, h } = prepCanvas(canvas);
    const tc = themeColors();
    const pad = { top: 18, right: 56, bottom: 24, left: 42 };
    const cw = w - pad.left - pad.right;
    const ch = h - pad.top - pad.bottom;
    if (cw <= 20 || ch <= 20) return;

    const slice = history.slice(-70);
    let minP = Infinity;
    let maxP = -Infinity;
    for (const pt of slice) {
      for (const d of activeDirs) {
        const v = pt.prices[d];
        if (v < minP) minP = v;
        if (v > maxP) maxP = v;
      }
    }
    if (!Number.isFinite(minP)) return;
    minP = Math.max(0, Math.floor((minP - 0.5) * 2) / 2);
    maxP = Math.ceil((maxP + 0.8) * 2) / 2;
    const span = Math.max(1.5, maxP - minP);

    const xAt = (i) => pad.left + (slice.length === 1 ? cw / 2 : (i / (slice.length - 1)) * cw);
    const yAt = (v) => pad.top + ch - ((v - minP) / span) * ch;

    // Horizontal grid & Y axis labels
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const steps = 4;
    for (let i = 0; i <= steps; i++) {
      const val = minP + (span * i) / steps;
      const y = yAt(val);
      ctx.strokeStyle = tc.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
      ctx.fillStyle = tc.axisText;
      ctx.fillText(formatEURShort(val), pad.left - 6, y);
    }

    // Event vertical markers
    slice.forEach((pt, i) => {
      if (pt.event) {
        const x = xAt(i);
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = hexAlpha(tc.warn, 0.55);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, pad.top);
        ctx.lineTo(x, pad.top + ch);
        ctx.stroke();
        ctx.restore();
        ctx.font = '11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(pt.event.icon || '⚡', x, pad.top - 7);
      }
    });

    // Prevent overlapping right-edge labels with a clean vertical spacing pass
    function resolveLabelPositions(items, minGap, minY, maxY) {
      const sorted = [...items].sort((a, b) => a.targetY - b.targetY);
      sorted.forEach((it) => (it.y = Math.max(minY, Math.min(maxY, it.targetY))));
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i].y - sorted[i - 1].y < minGap) {
          sorted[i].y = sorted[i - 1].y + minGap;
        }
      }
      // Pull back up from bottom edge if pushed past maxY
      for (let i = sorted.length - 1; i >= 0; i--) {
        if (sorted[i].y > maxY) {
          sorted[i].y = maxY;
          for (let j = i - 1; j >= 0; j--) {
            if (sorted[j + 1].y - sorted[j].y < minGap) {
              sorted[j].y = sorted[j + 1].y - minGap;
            }
          }
        }
      }
      return sorted;
    }

    // Draw lines for each direction
    const rightLabels = [];
    for (const d of activeDirs) {
      const meta = DIR_META[d];
      ctx.beginPath();
      slice.forEach((pt, i) => {
        const x = xAt(i);
        const y = yAt(pt.prices[d]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = meta.color;
      ctx.lineWidth = 2.1;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      // Current value dot on right edge
      const last = slice[slice.length - 1].prices[d];
      const ly = yAt(last);
      ctx.beginPath();
      ctx.arc(xAt(slice.length - 1), ly, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = meta.color;
      ctx.fill();

      rightLabels.push({
        targetY: ly,
        y: ly,
        color: meta.color,
        text: `${meta.symbol} ${last.toFixed(1).replace('.', ',')}`,
      });
    }

    const placedPriceLabels = resolveLabelPositions(rightLabels, 12.5, pad.top + 4, pad.top + ch - 4);
    ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    placedPriceLabels.forEach((lbl) => {
      ctx.fillStyle = lbl.color;
      ctx.fillText(lbl.text, w - pad.right + 5, lbl.y);
    });

    // X axis labels
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = tc.axisText;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText(`T${slice[0].tick}`, pad.left, pad.top + ch + 6);
    ctx.textAlign = 'right';
    ctx.fillText(`T${slice[slice.length - 1].tick}`, pad.left + cw, pad.top + ch + 6);

    // Interactive crosshair tooltip
    if (hoverX !== null && hoverX >= pad.left && hoverX <= pad.left + cw) {
      const ratio = (hoverX - pad.left) / cw;
      const idx = Math.round(ratio * (slice.length - 1));
      const pt = slice[Math.max(0, Math.min(slice.length - 1, idx))];
      const cx = xAt(idx);

      ctx.save();
      ctx.setLineDash([2, 3]);
      ctx.strokeStyle = hexAlpha(tc.labelText, 0.35);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, pad.top);
      ctx.lineTo(cx, pad.top + ch);
      ctx.stroke();
      ctx.restore();

      const lines = [
        { text: `Tick ${pt.tick}${pt.event ? ' · ' + pt.event.title : ''}`, color: tc.labelText, bold: true },
        ...activeDirs.map((d) => ({
          text: `${DIR_META[d].arrow} ${DIR_META[d].label}: ${formatEUR(pt.prices[d])} (${pt.stocks[d]}×)`,
          color: DIR_META[d].color,
          bold: false,
        })),
      ];
      const boxW = 166;
      const boxH = lines.length * 15 + 12;
      const bx = cx + boxW + 12 > w - pad.right ? cx - boxW - 10 : cx + 10;
      const by = pad.top + 6;

      ctx.fillStyle = tc.labelBg;
      ctx.strokeStyle = tc.labelBorder;
      ctx.lineWidth = 1;
      roundRect(ctx, bx, by, boxW, boxH, 7);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      lines.forEach((ln, li) => {
        ctx.font = `${ln.bold ? 'bold ' : ''}10.5px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.fillStyle = ln.color;
        ctx.fillText(ln.text, bx + 8, by + 7 + li * 15);
      });
    }
  }

  /**
   * Animated Supply/Scarcity Bar Chart
   */
  function drawSupplyChart(canvas, market) {
    if (!canvas || !market) return;
    const { ctx, w, h } = prepCanvas(canvas);
    const tc = themeColors();
    const pad = { top: 22, right: 20, bottom: 34, left: 36 };
    const cw = w - pad.left - pad.right;
    const ch = h - pad.top - pad.bottom;

    const maxStock = Math.max(18, ...DIRS.map((d) => Math.max(market.assets[d].stock, market.assets[d].targetStock) + 2));

    // Grid
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= 4; i++) {
      const val = Math.round((maxStock * i) / 4);
      const y = pad.top + ch - (val / maxStock) * ch;
      ctx.strokeStyle = tc.grid;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
      ctx.fillStyle = tc.axisText;
      ctx.fillText(String(val), pad.left - 6, y);
    }

    const slotW = cw / DIRS.length;
    const barW = Math.min(48, slotW * 0.56);

    DIRS.forEach((d, idx) => {
      const a = market.assets[d];
      const meta = DIR_META[d];
      const cx = pad.left + slotW * idx + slotW / 2;
      const barH = Math.max(3, (a.stock / maxStock) * ch);
      const bx = cx - barW / 2;
      const by = pad.top + ch - barH;

      // Equilibrium dashed line
      const eqY = pad.top + ch - (a.targetStock / maxStock) * ch;
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = hexAlpha(tc.labelText, 0.35);
      ctx.beginPath();
      ctx.moveTo(bx - 8, eqY);
      ctx.lineTo(bx + barW + 8, eqY);
      ctx.stroke();
      ctx.restore();

      // Bar fill gradient
      const grad = ctx.createLinearGradient(0, by, 0, pad.top + ch);
      grad.addColorStop(0, meta.color);
      grad.addColorStop(1, hexAlpha(meta.color, 0.25));
      ctx.fillStyle = grad;
      roundRect(ctx, bx, by, barW, barH, 6);
      ctx.fill();

      // Scarcity warning ring if low stock
      if (a.stock <= 3) {
        ctx.strokeStyle = tc.bad;
        ctx.lineWidth = 1.6;
        roundRect(ctx, bx, by, barW, barH, 6);
        ctx.stroke();
      }

      // Value label on top
      ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = tc.labelText;
      ctx.fillText(`${a.stock}×`, cx, by - 4);

      // Direction label underneath
      ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textBaseline = 'top';
      ctx.fillStyle = meta.color;
      ctx.fillText(`${meta.arrow} ${meta.label}`, cx, pad.top + ch + 8);
    });

    // Subtle legend
    ctx.font = '9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.fillStyle = tc.axisText;
    ctx.fillText('--- Gleichgewicht (S₀)', w - pad.right, 6);
  }

  /**
   * Player 1 vs Player 2 Net Worth comparison chart
   */
  function drawNetWorthChart(canvas, netWorthHistory, p1Name = 'Du', p2Name = 'KI', startingCash = 100) {
    if (!canvas || !netWorthHistory || netWorthHistory.length === 0) return;
    const { ctx, w, h } = prepCanvas(canvas);
    const tc = themeColors();
    const pad = { top: 20, right: 54, bottom: 24, left: 46 };
    const cw = w - pad.left - pad.right;
    const ch = h - pad.top - pad.bottom;

    const slice = netWorthHistory.slice(-80);
    const allVals = [startingCash];
    slice.forEach((p) => {
      allVals.push(p.p1Net, p.p2Net);
    });
    const minV = Math.floor(Math.min(...allVals) - 5);
    const maxV = Math.ceil(Math.max(...allVals) + 5);
    const span = Math.max(10, maxV - minV);

    const xAt = (i) => pad.left + (slice.length === 1 ? cw / 2 : (i / (slice.length - 1)) * cw);
    const yAt = (v) => pad.top + ch - ((v - minV) / span) * ch;

    // Grid
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= 4; i++) {
      const val = minV + (span * i) / 4;
      const y = yAt(val);
      ctx.strokeStyle = tc.grid;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
      ctx.fillStyle = tc.axisText;
      ctx.fillText(formatEURShort(val), pad.left - 6, y);
    }

    // Starting cash dashed baseline
    const baseY = yAt(startingCash);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = hexAlpha(tc.axisText, 0.45);
    ctx.beginPath();
    ctx.moveTo(pad.left, baseY);
    ctx.lineTo(w - pad.right, baseY);
    ctx.stroke();
    ctx.restore();

    const nwLabels = [];
    const drawSeries = (key, color, label) => {
      ctx.beginPath();
      slice.forEach((p, i) => {
        const x = xAt(i);
        const y = yAt(p[key]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.stroke();

      const last = slice[slice.length - 1][key];
      const ly = yAt(last);
      ctx.beginPath();
      ctx.arc(xAt(slice.length - 1), ly, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();

      nwLabels.push({
        targetY: ly,
        y: ly,
        color,
        text: `${last.toFixed(1).replace('.', ',')}€`,
      });
      return label;
    };

    drawSeries('p1Net', tc.p1, p1Name);
    drawSeries('p2Net', tc.p2, p2Name);

    // Collision-free vertical label layout for net worth endpoints
    nwLabels.sort((a, b) => a.targetY - b.targetY);
    if (nwLabels.length === 2 && nwLabels[1].targetY - nwLabels[0].targetY < 13) {
      const mid = (nwLabels[0].targetY + nwLabels[1].targetY) / 2;
      nwLabels[0].y = Math.max(pad.top + 6, mid - 7);
      nwLabels[1].y = Math.min(pad.top + ch - 6, mid + 7);
    }
    ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    nwLabels.forEach((lbl) => {
      ctx.fillStyle = lbl.color;
      ctx.fillText(lbl.text, w - pad.right + 5, lbl.y);
    });

    // Compact legend top-left
    ctx.font = 'bold 10.5px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = tc.p1;
    ctx.fillText(`● ${p1Name}`, pad.left, 4);
    ctx.fillStyle = tc.p2;
    ctx.fillText(`● ${p2Name}`, pad.left + 84, 4);
  }

  function hexAlpha(hex, alpha) {
    if (!hex.startsWith('#')) return hex;
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  MoveMarket.Charts = {
    drawSparkline,
    drawPriceChart,
    drawSupplyChart,
    drawNetWorthChart,
  };
})(typeof window !== 'undefined' ? window : globalThis);
