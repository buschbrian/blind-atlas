// Set out from random places in the browser engine and follow the shore both ways. Print what happened.
import { readFileSync } from "node:fs";
import { landfall, luck, Voyage } from "../viewer/game/voyage.js";
import { bearing, kmBetween, loadWorld, wrap } from "../viewer/game/world.js";

const world = await loadWorld(readFileSync(new URL("../viewer/data/world.bin", import.meta.url)));
const out = [];
for (let seed = 1; seed <= 24; seed++) {
  const start = landfall(world, seed), again = landfall(world, seed), legs = [];
  world.ports.here = start;
  for (const side of ["port", "starboard"]) {
    const v = new Voyage(world, "here", "h", luck(seed));
    for (let k = 0; k < 4; k++) {
      const [lat, lon] = [v.lat, v.lon], told = v.setsOut(side), n = v.track.length;
      v.execute({ action: "follow", side, days: 6, shift: 0 });
      const t = v.track[n + 11];
      legs.push({ km: kmBetween(lat, lon, v.lat, v.lon), off: Math.abs(wrap(bearing(lat, lon, t[1], t[2]) - told)) });
    }
  }
  delete world.ports.here;
  out.push({ start, again, legs });
}
console.log(JSON.stringify(out));
