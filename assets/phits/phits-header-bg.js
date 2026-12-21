/**
 * PHITS Real-Track Header Background Engine
 * Lightweight, dependency-free responsive <canvas> renderer for PHITS dumpall JSON tracks.
 * Designed for dark navy headers (#0b1120) with low-opacity, calm motion and
 * automatic prefers-reduced-motion support.
 */
(function (global) {
  "use strict";

  const DEFAULT_BG_STOPS = [
    [0.0, "#172031"],
    [0.2, "#1c2536"],
    [0.3, "#1a2234"],
    [0.5, "#121927"],
    [0.7, "#0b1121"],
    [0.9, "#090d18"],
    [1.0, "#070a11"],
  ];

  // Line styles differentiate particles while keeping ONE configurable accent color
  const LINE_STYLES = {
    photon: { dash: [7, 5], width: 1.25, alpha: 0.92 },            // tracejado médio
    electron: { dash: [], width: 1.0, alpha: 0.78 },               // linha sólida fina
    positron: { dash: [6, 4, 1.5, 4], width: 1.05, alpha: 0.82 },  // traço-ponto
    proton: { dash: [], width: 1.65, alpha: 0.95 },                // linha sólida firme
    neutron: { dash: [2, 5], width: 1.15, alpha: 0.8 },            // pontilhado curto
    ion: { dash: [10, 3, 2, 3], width: 1.45, alpha: 0.88 },        // traço longo-curto
  };

  function parseColorToRgb(input) {
    if (!input) return "241, 158, 15";
    const s = String(input).trim();
    if (/^\d+\s*,\s*\d+\s*,\s*\d+$/.test(s)) return s;
    let hex = s.replace(/^#/, "");
    if (hex.length === 3) {
      hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    }
    if (/^[0-9a-fA-F]{6}$/.test(hex)) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return `${r}, ${g}, ${b}`;
    }
    return "241, 158, 15";
  }

  const CODE_TO_TYPE = {
    g: "photon",
    e: "electron",
    "+": "positron",
    p: "proton",
    n: "neutron",
    i: "ion",
  };

  function prepareDataset(raw) {
    const b = raw.bounds;
    const xSpan = Math.max(0.1, b.xmax - b.xmin);
    const yHalf = Math.max(0.5, (b.ymax - b.ymin) * 0.5);
    const yMid = (b.ymax + b.ymin) * 0.5;

    const histories = (raw.histories || []).map((h) => {
      const segs = [];
      let maxT = 0.0;
      for (let i = 0; i < h.s.length; i++) {
        const row = h.s[i];
        const ptype = CODE_TO_TYPE[row[0]] || "electron";
        const x0 = (row[1] - b.xmin) / xSpan;
        const y0 = (row[2] - yMid) / yHalf;
        const x1 = (row[3] - b.xmin) / xSpan;
        const y1 = (row[4] - yMid) / yHalf;
        const e = row[5];
        const t0 = row[6];
        const t1 = Math.max(row[7], t0 + 0.002);
        if (t1 > maxT) maxT = t1;
        segs.push({ p: ptype, x0, y0, x1, y1, e, t0, t1 });
      }
      const verts = (h.v || []).map((v) => ({
        x: (v[0] - b.xmin) / xSpan,
        y: (v[1] - yMid) / yHalf,
        t: v[2],
        k: v[3],
      }));
      // Normalize progress 0..1 by history time so photon, electron & proton animate gracefully
      // even though their real physical transit times differ by a factor of ~3
      const normT = Math.max(maxT, 0.05);
      for (let i = 0; i < segs.length; i++) {
        segs[i].u0 = segs[i].t0 / normT;
        segs[i].u1 = segs[i].t1 / normT;
      }
      for (let i = 0; i < verts.length; i++) {
        verts[i].u = verts[i].t / normT;
      }
      return { id: h.id, segs, verts, maxT };
    });

    return {
      name: raw.name,
      title: raw.title,
      particle: raw.particle,
      energy_mev: raw.energy_mev,
      bounds: b,
      stats: raw.stats,
      histories,
    };
  }

  function createPhitsHeaderBg(canvas, options = {}) {
    const ctx = canvas.getContext("2d");
    const state = {
      datasets: {},
      mode: options.mode || "photon",       // photon | electron | proton | mix
      opacity: options.opacity ?? 0.30,     // 0.05 .. 1.0 (recommended 0.18 - 0.35)
      speed: options.speed ?? 1.0,          // calm default
      playing: options.playing ?? true,
      reducedMotion:
        options.reducedMotion ??
        (typeof window !== "undefined" &&
          window.matchMedia &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches),
      accentColor: options.accentColor || "#f19e0f",
      accentRgb: parseColorToRgb(options.accentColor || "#f19e0f"),
      markerStyle: options.markerStyle || "ring", // ring | diamond | cross | minimal | glow
      bgColor: options.bgColor ?? "transparent",
      bgStops: options.bgStops ?? DEFAULT_BG_STOPS, // exact MCMEG header gradient when not transparent
      showBeamAxis: options.showBeamAxis ?? true,
      width: 0,
      height: 0,
      dpr: 1,
      activeSlots: [],
      nextPick: { photon: 0, electron: 0, proton: 0 },
      lastTs: 0,
      rafId: null,
      destroyed: false,
      onStats: options.onStats || null,
    };

    if (options.data) {
      for (const [key, val] of Object.entries(options.data)) {
        state.datasets[key] = prepareDataset(val);
      }
    }

    function slotTargetCount() {
      if (state.mode === "mix") return 6;
      if (state.mode === "proton") return 4;
      if (state.mode === "electron") return 4;
      return 5;
    }

    function pickDatasetName(slotIdx) {
      if (state.mode === "mix") {
        const order = ["photon", "electron", "proton"];
        return order[slotIdx % order.length];
      }
      return state.mode;
    }

    function pickHistory(dsName, phaseOffset = 0, slotIdx = 0) {
      const ds = state.datasets[dsName];
      if (!ds || !ds.histories.length) return null;
      const idx = state.nextPick[dsName] % ds.histories.length;
      state.nextPick[dsName] = idx + 1;
      // Subtle vertical offset (fraction of half-height) keeps multiple tracks legible
      // while preserving each history's true straight-line entry along the horizontal axis
      const lanes = state.mode === "mix"
        ? [-0.42, 0.0, 0.42, -0.22, 0.22, 0.05]
        : [-0.28, 0.22, 0.0, -0.10, 0.34];
      const yShift = lanes[slotIdx % lanes.length];
      // For electron/proton give slightly longer draw time so curves & delta rays read calmly
      const drawDuration =
        dsName === "photon" ? 6.8 : dsName === "electron" ? 8.2 : 9.0;
      const holdDuration = 2.6;
      const fadeDuration = 2.8;
      return {
        dsName,
        history: ds.histories[idx],
        age: phaseOffset,
        drawDuration,
        holdDuration,
        fadeDuration,
        totalDuration: drawDuration + holdDuration + fadeDuration,
        yShift,
        weight: dsName === "photon" ? 1.0 : dsName === "proton" ? 0.92 : 0.85,
      };
    }

    function resetSlots() {
      state.activeSlots = [];
      const count = slotTargetCount();
      for (let i = 0; i < count; i++) {
        const dsName = pickDatasetName(i);
        const stagger = (i / count) * 6.5;
        const slot = pickHistory(dsName, stagger, i);
        if (slot) state.activeSlots.push(slot);
      }
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (w !== state.width || h !== state.height || dpr !== state.dpr) {
        state.width = w;
        state.height = h;
        state.dpr = dpr;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      if (!state.playing || state.reducedMotion) {
        drawFrame();
      }
    }

    // Map normalized PHITS coordinates to crisp canvas pixels on ANY aspect ratio (Desktop 9:1, Tablet 4:1, Mobile 2.3:1)
    function toCanvas(nx, ny, yShift) {
      const w = state.width;
      const h = state.height;
      // Start slightly inside left edge so beam origin feels intentional, span edge-to-edge
      const padX = Math.min(18, w * 0.02);
      const px = padX + nx * (w - padX * 1.4);
      // Keep vertical spread comfortable across ultrawide and narrow headers
      const verticalScale = h * 0.44;
      const py = h * 0.5 + (ny * 0.78 + yShift * 0.72) * verticalScale;
      return [px, py];
    }

    function drawBackground() {
      const w = state.width;
      const h = state.height;
      ctx.clearRect(0, 0, w, h);

      if (state.bgColor !== "transparent") {
        if (state.bgStops && state.bgStops.length >= 2) {
          const grad = ctx.createLinearGradient(0, 0, w, 0);
          for (const [stop, color] of state.bgStops) {
            grad.addColorStop(stop, color);
          }
          ctx.fillStyle = grad;
        } else {
          ctx.fillStyle = state.bgColor;
        }
        ctx.fillRect(0, 0, w, h);
      }

      // Extremely subtle horizontal beam-axis guide line
      if (state.showBeamAxis) {
        ctx.save();
        ctx.strokeStyle = `rgba(${state.accentRgb}, ${(0.14 * state.opacity / 0.3).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 10]);
        ctx.beginPath();
        ctx.moveTo(0, h * 0.5);
        ctx.lineTo(w, h * 0.5);
        ctx.stroke();
        ctx.restore();
      }
    }

    function drawHeadMarker(x, y, ptype, alpha) {
      const rgb = state.accentRgb;
      const a = Math.min(1, alpha);
      const style = state.markerStyle;
      ctx.save();
      ctx.setLineDash([]);

      if (style === "glow") {
        const r = ptype === "proton" ? 3.2 : ptype === "photon" ? 2.8 : 2.2;
        const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 3.4);
        glow.addColorStop(0, `rgba(${rgb}, ${Math.min(1, a * 2.1).toFixed(3)})`);
        glow.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x, y, r * 3.4, 0, Math.PI * 2);
        ctx.fill();
      } else if (style === "diamond") {
        const s = ptype === "proton" ? 3.6 : 3.0;
        ctx.translate(x, y);
        ctx.rotate(Math.PI / 4);
        ctx.strokeStyle = `rgba(${rgb}, ${Math.min(1, a * 1.45).toFixed(3)})`;
        ctx.lineWidth = 1.1;
        ctx.strokeRect(-s, -s, s * 2, s * 2);
        ctx.fillStyle = `rgba(${rgb}, ${Math.min(1, a * 1.9).toFixed(3)})`;
        ctx.fillRect(-1.1, -1.1, 2.2, 2.2);
      } else if (style === "cross") {
        const s = ptype === "proton" ? 4.4 : 3.6;
        ctx.strokeStyle = `rgba(${rgb}, ${Math.min(1, a * 1.55).toFixed(3)})`;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(x - s, y);
        ctx.lineTo(x + s, y);
        ctx.moveTo(x, y - s);
        ctx.lineTo(x, y + s);
        ctx.stroke();
        ctx.fillStyle = `rgba(${rgb}, ${Math.min(1, a * 1.9).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, 1.3, 0, Math.PI * 2);
        ctx.fill();
      } else if (style === "minimal") {
        ctx.fillStyle = `rgba(${rgb}, ${Math.min(1, a * 1.7).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, ptype === "proton" ? 1.8 : 1.4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Default: "ring" — crisp geometric dot + fine outer ring (no fuzzy blur)
        const outerR = ptype === "proton" ? 4.8 : 4.0;
        ctx.strokeStyle = `rgba(${rgb}, ${Math.min(1, a * 1.25).toFixed(3)})`;
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.arc(x, y, outerR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = `rgba(${rgb}, ${Math.min(1, a * 1.95).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, 1.7, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    function drawSlot(slot, forceStatic) {
      const { history, age, drawDuration, holdDuration, fadeDuration, yShift, weight } = slot;
      if (!history) return;

      let progress = 1.0;
      let fade = 1.0;
      if (!forceStatic) {
        progress = Math.min(1.0, Math.max(0.0, age / drawDuration));
        if (age > drawDuration + holdDuration) {
          fade = Math.max(0.0, 1.0 - (age - drawDuration - holdDuration) / fadeDuration);
        }
        // Smooth fade-in at birth
        if (age < 0.6) fade *= age / 0.6;
      }

      const masterAlpha = state.opacity * fade * weight;
      if (masterAlpha <= 0.004) return;

      const rgb = state.accentRgb;
      const segs = history.segs;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        if (!forceStatic && s.u0 > progress) continue;

        let frac = 1.0;
        let isHead = false;
        if (!forceStatic && s.u1 > progress) {
          frac = Math.max(0, (progress - s.u0) / Math.max(1e-4, s.u1 - s.u0));
          isHead = true;
        }

        const [x0, y0] = toCanvas(s.x0, s.y0, yShift);
        const [x1Full, y1Full] = toCanvas(s.x1, s.y1, yShift);
        const x1 = x0 + (x1Full - x0) * frac;
        const y1 = y0 + (y1Full - y0) * frac;

        const st = LINE_STYLES[s.p] || LINE_STYLES.electron;
        ctx.setLineDash(st.dash);
        ctx.strokeStyle = `rgba(${rgb}, ${(masterAlpha * st.alpha).toFixed(3)})`;
        ctx.lineWidth = st.width;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();

        // Active tip marker using selected crisp/geometric style
        if (isHead && !forceStatic) {
          drawHeadMarker(x1, y1, s.p, masterAlpha);
        }
      }

      ctx.setLineDash([]);

      // Draw subtle interaction vertices (single configurable accent color)
      const verts = history.verts;
      for (let i = 0; i < verts.length; i++) {
        const v = verts[i];
        if (!forceStatic && v.u > progress) continue;
        const [vx, vy] = toCanvas(v.x, v.y, yShift);

        // Expanding soft ring right after interaction occurs
        const dt = forceStatic ? 0.5 : (progress - v.u) * drawDuration;
        if (!forceStatic && dt >= 0 && dt < 1.25) {
          const p = dt / 1.25;
          const rad = 2.0 + p * (v.k === "nuclear" ? 13 : v.k === "delta" ? 6.0 : 9.5);
          ctx.strokeStyle = `rgba(${rgb}, ${(masterAlpha * (1 - p) * 1.1).toFixed(3)})`;
          ctx.lineWidth = v.k === "delta" ? 0.75 : 1.0;
          ctx.beginPath();
          ctx.arc(vx, vy, rad, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Tiny crisp vertex node matching marker geometry
        if (state.markerStyle === "diamond") {
          const ds = v.k === "delta" ? 1.4 : v.k === "nuclear" ? 2.8 : 2.1;
          ctx.save();
          ctx.translate(vx, vy);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = `rgba(${rgb}, ${(masterAlpha * (v.k === "delta" ? 0.65 : 1.15)).toFixed(3)})`;
          ctx.fillRect(-ds * 0.5, -ds * 0.5, ds, ds);
          ctx.restore();
        } else {
          const dotR = v.k === "delta" ? 1.05 : v.k === "nuclear" ? 2.2 : 1.65;
          ctx.fillStyle = `rgba(${rgb}, ${(masterAlpha * (v.k === "delta" ? 0.65 : 1.15)).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(vx, vy, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    function drawEdgeVignette() {
      // Gently feather left/right edges so nothing ever looks harshly cut off
      const w = state.width;
      const h = state.height;
      const leftW = Math.min(80, w * 0.09);
      const rightW = Math.min(100, w * 0.11);

      if (state.bgColor === "transparent") {
        // Erase only the alpha of tracks at the edges so the CSS header gradient stays untouched
        ctx.save();
        ctx.globalCompositeOperation = "destination-out";
        const leftG = ctx.createLinearGradient(0, 0, leftW, 0);
        leftG.addColorStop(0, "rgba(0,0,0,1)");
        leftG.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = leftG;
        ctx.fillRect(0, 0, leftW, h);

        const rightG = ctx.createLinearGradient(w - rightW, 0, w, 0);
        rightG.addColorStop(0, "rgba(0,0,0,0)");
        rightG.addColorStop(1, "rgba(0,0,0,1)");
        ctx.fillStyle = rightG;
        ctx.fillRect(w - rightW, 0, rightW, h);
        ctx.restore();
        return;
      }

      const leftColor = state.bgStops?.[0]?.[1] || state.bgColor;
      const rightColor = state.bgStops?.[state.bgStops.length - 1]?.[1] || state.bgColor;

      const leftG = ctx.createLinearGradient(0, 0, leftW, 0);
      leftG.addColorStop(0, leftColor);
      leftG.addColorStop(1, "rgba(23, 32, 49, 0)");
      ctx.fillStyle = leftG;
      ctx.fillRect(0, 0, leftW, h);

      const rightG = ctx.createLinearGradient(w - rightW, 0, w, 0);
      rightG.addColorStop(0, "rgba(7, 10, 17, 0)");
      rightG.addColorStop(1, rightColor);
      ctx.fillStyle = rightG;
      ctx.fillRect(w - rightW, 0, rightW, h);
    }

    function drawFrame() {
      if (!state.width || !state.height) return;
      ctx.save();
      ctx.scale(state.dpr, state.dpr);
      drawBackground();
      const forceStatic = state.reducedMotion;
      for (let i = 0; i < state.activeSlots.length; i++) {
        drawSlot(state.activeSlots[i], forceStatic);
      }
      drawEdgeVignette();
      ctx.restore();
    }

    function tick(ts) {
      if (state.destroyed) return;
      if (!state.lastTs) state.lastTs = ts;
      const rawDt = Math.min(0.08, (ts - state.lastTs) / 1000);
      state.lastTs = ts;

      if (state.playing && !state.reducedMotion) {
        const dt = rawDt * state.speed;
        for (let i = 0; i < state.activeSlots.length; i++) {
          const slot = state.activeSlots[i];
          slot.age += dt;
          if (slot.age >= slot.totalDuration) {
            const dsName = pickDatasetName(i);
            const replacement = pickHistory(dsName, 0, i);
            if (replacement) state.activeSlots[i] = replacement;
          }
        }
        drawFrame();
        state.rafId = requestAnimationFrame(tick);
      } else {
        drawFrame();
        state.rafId = null;
      }
    }

    function ensureLoop() {
      if (state.destroyed) return;
      if (state.playing && !state.reducedMotion && state.rafId === null) {
        state.lastTs = 0;
        state.rafId = requestAnimationFrame(tick);
      } else if (!state.playing || state.reducedMotion) {
        drawFrame();
      }
    }

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    if (ro) ro.observe(canvas);
    window.addEventListener("resize", resize);

    resize();
    resetSlots();
    ensureLoop();

    return {
      setData(dataMap) {
        for (const [k, v] of Object.entries(dataMap)) {
          state.datasets[k] = prepareDataset(v);
        }
        resetSlots();
        ensureLoop();
      },
      setMode(mode) {
        state.mode = mode;
        resetSlots();
        ensureLoop();
      },
      setOpacity(val) {
        state.opacity = Math.max(0.05, Math.min(1.0, val));
        drawFrame();
      },
      setSpeed(val) {
        state.speed = Math.max(0.15, Math.min(3.0, val));
      },
      setPlaying(flag) {
        state.playing = Boolean(flag);
        ensureLoop();
      },
      setReducedMotion(flag) {
        state.reducedMotion = Boolean(flag);
        ensureLoop();
      },
      setShowBeamAxis(flag) {
        state.showBeamAxis = Boolean(flag);
        drawFrame();
      },
      setColor(color) {
        state.accentColor = color;
        state.accentRgb = parseColorToRgb(color);
        drawFrame();
      },
      setMarkerStyle(style) {
        state.markerStyle = style;
        drawFrame();
      },
      restart() {
        resetSlots();
        ensureLoop();
      },
      getActiveStats() {
        if (state.mode === "mix") {
          const all = Object.values(state.datasets);
          return {
            title: "Mix: Fóton 1 MeV + Elétron 10 MeV + Próton 150 MeV",
            histories: all.reduce((a, d) => a + d.histories.length, 0),
            events: all.reduce((a, d) => a + (d.stats?.total_events || 0), 0),
            vertices: all.reduce((a, d) => a + (d.stats?.reactions || 0), 0),
          };
        }
        const ds = state.datasets[state.mode];
        if (!ds) return null;
        return {
          title: ds.title,
          histories: ds.histories.length,
          events: ds.stats?.total_events || 0,
          vertices: ds.stats?.vertex_types || {},
        };
      },
      destroy() {
        state.destroyed = true;
        if (state.rafId !== null) cancelAnimationFrame(state.rafId);
        if (ro) ro.disconnect();
        window.removeEventListener("resize", resize);
      },
    };
  }

  global.createPhitsHeaderBg = createPhitsHeaderBg;
})(window);
