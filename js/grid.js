/* MEBKİT Kontrol Merkezi - Doluluk ızgarası (occupancy grid), A* yol planlama ve keşif sınırları */
(function (MK) {
  'use strict';
  const { clamp } = MK;
  const OFF = 32768;
  const K = (ix, iy) => (ix + OFF) * 65536 + (iy + OFF);
  const KX = (k) => Math.floor(k / 65536) - OFF;
  const KY = (k) => (k % 65536) - OFF;
  const HARD = -1; // robot sığmaz (engel çevresi)

  class MinHeap {
    constructor() { this.a = []; }
    get size() { return this.a.length; }
    push(f, k) {
      const a = this.a; a.push([f, k]);
      let i = a.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (a[p][0] <= a[i][0]) break;
        [a[p], a[i]] = [a[i], a[p]]; i = p;
      }
    }
    pop() {
      const a = this.a;
      const top = a[0];
      const last = a.pop();
      if (a.length) {
        a[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < a.length && a[l][0] < a[m][0]) m = l;
          if (r < a.length && a[r][0] < a[m][0]) m = r;
          if (m === i) break;
          [a[m], a[i]] = [a[i], a[m]]; i = m;
        }
      }
      return top;
    }
  }

  class Grid {
    constructor(cell = 5) {
      this.cell = cell;
      this.clear();
    }
    clear() {
      this.cells = new Map();
      this.version = 0;
      this.dirty = new Set();
      this.fullRedraw = true;
      this.bbox = null;
      this._cost = null;
    }
    toCell(v) { return Math.floor(v / this.cell); }
    center(i) { return (i + 0.5) * this.cell; }
    get(ix, iy) { return this.cells.get(K(ix, iy)); }
    _touch(ix, iy, k) {
      this.dirty.add(k);
      this.version++;
      const b = this.bbox;
      if (!b) this.bbox = { x0: ix, y0: iy, x1: ix, y1: iy };
      else {
        if (ix < b.x0) b.x0 = ix; if (ix > b.x1) b.x1 = ix;
        if (iy < b.y0) b.y0 = iy; if (iy > b.y1) b.y1 = iy;
      }
    }
    add(ix, iy, d) {
      const k = K(ix, iy);
      const v = clamp((this.cells.get(k) || 0) + d, -3, 4);
      this.cells.set(k, v);
      this._touch(ix, iy, k);
    }
    setCell(ix, iy, v) {
      const k = K(ix, iy);
      this.cells.set(k, v);
      this._touch(ix, iy, k);
    }
    static isOcc(v) { return v !== undefined && v > 0.5; }
    static isFree(v) { return v !== undefined && v < -0.3; }

    /* Bir sensör ışınını işle: yol boyunca boş, sonunda (hit ise) dolu */
    ray(x0, y0, x1, y1, hit, freeW = 0.35, hitW = 0.9) {
      let cx = this.toCell(x0), cy = this.toCell(y0);
      const ex = this.toCell(x1), ey = this.toCell(y1);
      const dx = Math.abs(ex - cx), dy = Math.abs(ey - cy);
      const sx = cx < ex ? 1 : -1, sy = cy < ey ? 1 : -1;
      let err = dx - dy;
      let guard = 0;
      while (!(cx === ex && cy === ey) && guard++ < 2000) {
        this.add(cx, cy, -freeW);
        const e2 = 2 * err;
        if (e2 > -dy) { err -= dy; cx += sx; }
        if (e2 < dx) { err += dx; cy += sy; }
      }
      this.add(ex, ey, hit ? hitW : -freeW);
    }
    /* Robotun üzerinde durduğu hücreler kesin boştur */
    clearDisc(x, y, r, w = 0.6) {
      const c = this.cell;
      const ri = Math.ceil(r / c);
      const ix = this.toCell(x), iy = this.toCell(y);
      for (let i = -ri; i <= ri; i++) for (let j = -ri; j <= ri; j++) {
        const cx = this.center(ix + i) - x, cy = this.center(iy + j) - y;
        if (cx * cx + cy * cy <= r * r) {
          const v = this.get(ix + i, iy + j);
          if (v === undefined || v > -2) this.add(ix + i, iy + j, -w);
        }
      }
    }
    paint(x, y, r, value) {
      const c = this.cell;
      const ri = Math.max(0, Math.ceil(r / c) - 1);
      const ix = this.toCell(x), iy = this.toCell(y);
      for (let i = -ri; i <= ri; i++) for (let j = -ri; j <= ri; j++) {
        if (i * i + j * j <= ri * ri + 0.5) this.setCell(ix + i, iy + j, value);
      }
    }

    /* ---- Planlama için maliyet haritası ---- */
    costMap(radiusCm) {
      if (this._cost && this._cost.version === this.version && this._cost.r === radiusCm) return this._cost.map;
      const r = Math.max(1, Math.ceil(radiusCm / this.cell));
      const soft = r + 2;
      const map = new Map();
      const disc = [];
      for (let i = -soft; i <= soft; i++) for (let j = -soft; j <= soft; j++) {
        const d = Math.hypot(i, j);
        if (d <= soft + 0.01) disc.push([i, j, d]);
      }
      for (const [k, v] of this.cells) {
        if (v <= 0.5) continue;
        const ix = KX(k), iy = KY(k);
        for (const [i, j, d] of disc) {
          const kk = K(ix + i, iy + j);
          const cur = map.get(kk);
          if (i === 0 && j === 0) { map.set(kk, Infinity); continue; }
          if (cur === Infinity) continue;
          if (d < r + 0.01) { map.set(kk, HARD); continue; }
          if (cur === HARD) continue;
          const extra = 4 * (1 - (d - r) / (soft - r + 1));
          if (cur === undefined || extra > cur) map.set(kk, extra);
        }
      }
      this._cost = { version: this.version, r: radiusCm, map, rc: r };
      return map;
    }

    /* A* yol planlama. Dünya koordinatlarında nokta listesi döndürür (null: yol yok) */
    plan(sx, sy, gx, gy, radiusCm) {
      const cost = this.costMap(radiusCm);
      const rc = this._cost.rc;
      const s = [this.toCell(sx), this.toCell(sy)];
      let g = [this.toCell(gx), this.toCell(gy)];
      const b = this.bbox || { x0: s[0], y0: s[1], x1: s[0], y1: s[1] };
      const pad = 25;
      const bx0 = Math.min(b.x0, s[0], g[0]) - pad, bx1 = Math.max(b.x1, s[0], g[0]) + pad;
      const by0 = Math.min(b.y0, s[1], g[1]) - pad, by1 = Math.max(b.y1, s[1], g[1]) + pad;
      const nearStart = (ix, iy) => Math.max(Math.abs(ix - s[0]), Math.abs(iy - s[1])) <= rc + 1;
      const passable = (ix, iy) => {
        if (ix < bx0 || ix > bx1 || iy < by0 || iy > by1) return false;
        const c = cost.get(K(ix, iy));
        if (c === Infinity) return false;
        if (c === HARD) return nearStart(ix, iy);
        return true;
      };
      // Hedef engel içinde ise en yakın uygun hücreye kaydır
      if (!passable(g[0], g[1])) {
        let best = null, bd = Infinity;
        for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) {
          const x = g[0] + i, y = g[1] + j;
          const c = cost.get(K(x, y));
          if (c === Infinity || c === HARD) continue;
          if (x < bx0 || x > bx1 || y < by0 || y > by1) continue;
          const d = i * i + j * j;
          if (d < bd) { bd = d; best = [x, y]; }
        }
        if (!best) return null;
        g = best;
      }
      const gk = K(g[0], g[1]);
      const sk = K(s[0], s[1]);
      const h = (ix, iy) => {
        const dx = Math.abs(ix - g[0]), dy = Math.abs(iy - g[1]);
        return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy);
      };
      const open = new MinHeap();
      const gs = new Map([[sk, 0]]);
      const came = new Map();
      const closed = new Set();
      open.push(h(s[0], s[1]), sk);
      const N = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
      let iter = 0;
      let found = false;
      while (open.size && iter++ < 250000) {
        const [, k] = open.pop();
        if (closed.has(k)) continue;
        if (k === gk) { found = true; break; }
        closed.add(k);
        const ix = KX(k), iy = KY(k);
        const gc = gs.get(k);
        for (const [dx, dy, dc] of N) {
          const nx = ix + dx, ny = iy + dy;
          if (!passable(nx, ny)) continue;
          if (dx && dy && (!passable(ix + dx, iy) || !passable(ix, iy + dy))) continue;
          const nk = K(nx, ny);
          if (closed.has(nk)) continue;
          const v = this.cells.get(nk);
          const c = cost.get(nk);
          let step = dc * (v === undefined ? 1.25 : 1);
          if (c > 0 && c !== Infinity) step += c * dc;
          if (c === HARD) step += 8 * dc;
          const ng = gc + step;
          if (ng < (gs.get(nk) ?? Infinity)) {
            gs.set(nk, ng);
            came.set(nk, k);
            open.push(ng + h(nx, ny), nk);
          }
        }
      }
      if (!found) return null;
      const cellsPath = [];
      let k = gk;
      while (k !== undefined) { cellsPath.push([KX(k), KY(k)]); if (k === sk) break; k = came.get(k); }
      cellsPath.reverse();
      const pts = cellsPath.map(([x, y]) => ({ x: this.center(x), y: this.center(y) }));
      pts[0] = { x: sx, y: sy };
      if (g[0] === this.toCell(gx) && g[1] === this.toCell(gy)) pts[pts.length - 1] = { x: gx, y: gy };
      return this._simplify(pts, passable);
    }
    lineFree(a, b, passable) {
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      const n = Math.max(1, Math.ceil(d / (this.cell * 0.5)));
      for (let i = 0; i <= n; i++) {
        const x = a.x + ((b.x - a.x) * i) / n, y = a.y + ((b.y - a.y) * i) / n;
        if (!passable(this.toCell(x), this.toCell(y))) return false;
        const c = this._cost.map.get(K(this.toCell(x), this.toCell(y)));
        if (c > 2 && c !== Infinity) return false; // engellere yakın kısa kesmelerden kaçın
      }
      return true;
    }
    _simplify(pts, passable) {
      if (pts.length <= 2) return pts;
      const out = [pts[0]];
      let i = 0;
      while (i < pts.length - 1) {
        let j = pts.length - 1;
        while (j > i + 1 && !this.lineFree(pts[i], pts[j], passable)) j--;
        out.push(pts[j]);
        i = j;
      }
      return out;
    }
    /* Kalan yol hâlâ geçerli mi? (yeni engel bulunduysa false) */
    pathBlocked(pts, radiusCm) {
      const cost = this.costMap(radiusCm);
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        const n = Math.max(1, Math.ceil(d / (this.cell * 0.5)));
        for (let t = i === 0 ? 2 : 0; t <= n; t++) {
          const x = a.x + ((b.x - a.x) * t) / n, y = a.y + ((b.y - a.y) * t) / n;
          if (cost.get(K(this.toCell(x), this.toCell(y))) === Infinity) return true;
        }
      }
      return false;
    }

    /* Keşif: bilinen boş alanla bilinmeyen alanın sınırları */
    frontiers(radiusCm) {
      const cost = this.costMap(radiusCm);
      const F = new Set();
      for (const [k, v] of this.cells) {
        if (v >= -0.3) continue;
        const ix = KX(k), iy = KY(k);
        const c = cost.get(k);
        if (c === HARD || c === Infinity) continue;
        if (this.cells.get(K(ix + 1, iy)) === undefined || this.cells.get(K(ix - 1, iy)) === undefined ||
            this.cells.get(K(ix, iy + 1)) === undefined || this.cells.get(K(ix, iy - 1)) === undefined) F.add(k);
      }
      const seen = new Set();
      const out = [];
      for (const k of F) {
        if (seen.has(k)) continue;
        const q = [k]; seen.add(k);
        const members = [];
        while (q.length) {
          const c = q.pop();
          members.push(c);
          const ix = KX(c), iy = KY(c);
          for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
            const nk = K(ix + i, iy + j);
            if (F.has(nk) && !seen.has(nk)) { seen.add(nk); q.push(nk); }
          }
        }
        if (members.length < 3) continue;
        let mx = 0, my = 0;
        for (const m of members) { mx += KX(m); my += KY(m); }
        mx /= members.length; my /= members.length;
        let best = members[0], bd = Infinity;
        for (const m of members) {
          const d = (KX(m) - mx) ** 2 + (KY(m) - my) ** 2;
          if (d < bd) { bd = d; best = m; }
        }
        out.push({ x: this.center(KX(best)), y: this.center(KY(best)), size: members.length });
      }
      return out;
    }

    serialize() {
      const arr = [];
      for (const [k, v] of this.cells) arr.push([KX(k), KY(k), Math.round(v * 100) / 100]);
      return { cell: this.cell, cells: arr };
    }
    load(data) {
      this.cell = data.cell || this.cell;
      this.clear();
      for (const [x, y, v] of data.cells || []) this.setCell(x, y, v);
      this.fullRedraw = true;
    }
    forEach(fn) { for (const [k, v] of this.cells) fn(KX(k), KY(k), v); }
    static keyX(k) { return KX(k); }
    static keyY(k) { return KY(k); }
  }

  MK.Grid = Grid;
})(window.MK);
