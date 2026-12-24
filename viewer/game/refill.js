// What it would take to fill the sea with ice from Europa. The terrain is real, so the volume is too. docs/design.md has the sums.

import { R_KM } from './world.js';

const EUROPA_KM3 = 2.67e9;  // its ocean, about twice Earth's oceans. The ice on top adds more
const AMAZONS_KM3 = 2 * 209e3 * 3.156e7 / 1e9;  // what two Amazon Rivers carry in a year

export class Refill {
  constructor(world) {
    const { rows, cols, z, sea, stepM } = world;
    this.cellKm2 = (r) => R_KM ** 2 * 2 * Math.PI / cols * (Math.cos(r / rows * Math.PI) - Math.cos((r + 1) / rows * Math.PI));
    /** Depth below the shoreline in steps of stepKm, south row first, as a texture wants it. Zero on land. */
    this.depth = new Uint16Array(rows * cols);
    const areas = [];  // km2 of sea floor at each depth, in steps of the packed heights
    for (let r = 0; r < rows; r++) {
      const area = this.cellKm2(r);
      for (let c = 0, k = r * cols; c < cols; c++, k++) {
        if (z[k] >= 0 || !(sea[k >> 3] & (128 >> (k & 7)))) continue;
        this.depth[(rows - 1 - r) * cols + c] = -z[k];
        areas[-z[k]] = (areas[-z[k]] ?? 0) + area;
      }
    }
    // how much water the sea holds when its surface lies k steps below the shoreline
    this.stepKm = stepM / 1000;
    this.held = new Float64Array(areas.length);
    for (let k = areas.length - 2, wet = 0; k >= 0; k--) {
      wet += areas[k + 1] ?? 0;
      this.held[k] = this.held[k + 1] + wet * this.stepKm;
    }
    this.volume = this.held[0];
  }

  /** How far below the shoreline the water stands, in km, when a share of it has arrived. Every basin fills to one level. */
  drop(share) {
    const want = Math.min(Math.max(share, 0), 1) * this.volume, { held } = this;
    let a = 0, b = held.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (held[m] >= want) a = m; else b = m; }
    return (a + (held[a] - want) / (held[a] - held[b])) * this.stepKm;
  }

  /** The bill so far: km3 delivered, the share of Europa's water, and years at the flow of two Amazon Rivers. */
  bill(share) {
    const km3 = share * this.volume;
    return { km3, europa: km3 / EUROPA_KM3, years: km3 / AMAZONS_KM3 };
  }
}
