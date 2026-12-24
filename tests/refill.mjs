// Measure the sea in the browser engine and drain it in steps. Print the result.
import { readFileSync } from "node:fs";
import { Refill } from "../viewer/game/refill.js";
import { loadWorld } from "../viewer/game/world.js";

const world = await loadWorld(readFileSync(new URL("../viewer/data/world.bin", import.meta.url)));
const refill = new Refill(world), shares = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1];
console.log(JSON.stringify({ volume: refill.volume, levels: shares.map((s) => [s, refill.drop(s)]), full: refill.bill(1) }));
