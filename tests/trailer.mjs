// Sail every voyage that the trailer can show, twelve in all, and print how each one went.
import { readFileSync } from "node:fs";
import { doubtAt, landfall, luck, Voyage } from "../viewer/game/voyage.js";
import { loadWorld } from "../viewer/game/world.js";
import { SKIES } from "../viewer/game/planet.js";

const world = await loadWorld(readFileSync(new URL("../viewer/data/world.bin", import.meta.url)));
const page = readFileSync(new URL("../viewer/trailer.js", import.meta.url), "utf8").match(/const SHORES = (.*);/)[1];
const out = [];
for (const [, sky, , seed] of page.matchAll(/\[(\d), '([^']*)', (\d+)\]/g)) {
  for (const side of ["port", "starboard"]) {
    world.ports.here = landfall(world, Number(seed));
    const v = new Voyage(world, "here", "h", luck(Number(seed))), way = v.setsOut(side);
    const ended = Array.from({ length: 8 }, () => v.execute({ action: "follow", side, days: 6, shift: 0 }).ended);
    out.push({ sky: Number(sky), given: 1 + Number(seed) % (SKIES.length - 1), way, ended, off: Math.abs(v.lonError), ring: doubtAt(v.track, { hour: 0, deg: 0 }, v.hour) });
    delete world.ports.here;
  }
}
console.log(JSON.stringify(out));
