// Sail the orders given on stdin in the browser engine, without luck, and print what happened.
import { readFileSync } from "node:fs";
import { correct, forGlobe, Voyage } from "../viewer/game/voyage.js";
import { loadWorld } from "../viewer/game/world.js";

const { port, orders, moon } = JSON.parse(readFileSync(0));
const world = await loadWorld(readFileSync(new URL("../viewer/data/world.bin", import.meta.url)));
const v = new Voyage(world, port, port[0], { random: () => 0.5, normal: (mean) => mean });
const ended = orders.map((o) => v.execute(o).ended);
console.log(JSON.stringify({ ended, view: v.view(), track: v.track, seen: v.seen, sightings: v.sightings, corrections: correct(v, moon),
  segments: forGlobe(v).coast.segments }));
