# How the Blind Atlas works

The idea: draw a map of a world whose makers never knew where they were, so that every wrong coastline can be traced to
a decision somebody made.

## Who does what

| Part | File | Kind |
|---|---|---|
| The true world: terrain, sea, currents, wind, moon | `sim/world.py` | Code. Never shown to an agent |
| A ship: carries out orders, measures, drifts | `sim/voyage.py` | Code |
| Captains: where to go, what to note, when to doubt | `sim/crew.py` | AI, eight of them |
| Chart rooms: which sightings are the same place, what to name, whom to believe | `sim/crew.py` | AI, four of them |
| The clerk: finds look-alikes, bends tracks to fit the ruling | `sim/chartroom.py` | Code |
| The replay | `viewer/index.html`, `app.js` | Code |
| The game | `viewer/play.html`, `play.js`, `game/` | Code. The captain is a person |

The agents make judgments and the code does all the arithmetic. No agent draws a line on the map.

## The wall between truth and belief

- Agents are called through `claude -p` with no tools, so they cannot open a file or run code.
- They run from a temporary folder with a neutral name, because an agent can see the name of its folder.
- Reports hold only what a crew could measure. A test checks the fields.
- No prompt names Mars, its moons or its places. A test checks the instructions and every recorded question. After the
  last voyage each captain is asked whether they recognized the world.
- Every length an agent reads is 1.25 times the real one, so a degree of latitude is 74 km. In the first two runs the
  true 59 km gave Mars away.

## What is real and what is invented

Real: the terrain (NASA MOLA), the sea level (the mean height of the proposed Deuteronilus shoreline, -3,792 m, from
Carr and Head 2003, which is disputed), the length of the day, and the orbit of Phobos.

Invented: the currents, the winds, the ships and their speed, and the size of every measuring error.

## How longitude goes wrong, and right

A captain reckons distance east from heading and logged speed. A hidden current and a log that reads a few percent wrong
push the reckoning off by hundreds of kilometers in a voyage.

Crews also write down when the fast moon stood highest by the ship's own sun clock. Phobos moves about 32.4 degrees an
hour over the ground, so a ship farther east sees it later by 5.80 minutes of ship's time per degree. With a table of
the moon for the home harbour, that gives longitude. The pattern repeats every 111.8 degrees, and Phobos never rises
poleward of about 70.4 degrees.

Nobody tells the agents this rule, but the chart rooms get strong hints. Their instructions say that:

- each crew logs when the swift moon stood highest by the ship's clock, which is set to the sun each noon wherever the
  ship is;
- some column of the logs may tell how far east a ship was, better than reckoning does, and if so the room should give
  its change per degree east, in minutes for a clock time;
- for a clock time that comes round again, the room should also give the first time at its harbour and the repeat;
- every ship sails at the same point in the moon's round, and nobody has made a table of when it stands highest.

Together these all but point at the moon. What a room must work out alone is how many minutes a degree is worth, in
which direction, and the two times, from logs whose own positions are wrong. The clerk uses its numbers as given, right
or wrong.

## From ruling to chart

For each voyage the clerk solves for one correction to the reckoned east per day, by weighted least squares:

- the correction is zero on leaving harbour, and in sight of the home harbour the ship is known to be home;
- it changes slowly, by about 14 km a day;
- two sightings ruled to be one place must land together, more firmly the more confident the ruling;
- if the room has a complete moon rule, each moon reading pulls the ship to the longitude that the rule gives.

A wrong join therefore bends the chart in earnest, and the viewer can show which join did it.

A captain can also shift the ship's reckoning in one order. The log records that, so the clerk takes the shift out
before solving. In the first two runs he did not, and one shift of 12 degrees left a false strip of coast. Those runs
also moved the log's date by a day when a ship passed 180 degrees from home. Dates now count straight on.

## What the four-harbour run showed

`four-harbours`: eight captains, four harbours, three voyages each, 308 answers. No harbour was given a moon table.

| Harbour | Chart error after each ruling | Its moon's period | Its first moon at the harbour |
|---|---|---|---|
| Corrow | 40, 41, 41 km | 648.55 min | 5 min late |
| Tamsin | 63, 16, 15 km | 648.6, then 648.5 min | 5 min late |
| Ostrel | 82, 85, 84 km | 648.7 min | right |
| Hask | 32, 14, 11 km | 648.65, then 648.58 min | 4 min early |

Distances here are real kilometers, not the stretched ones that the agents read. The true period is 648.545 minutes. The
captains' own reckoning was off by a median of 81 to 266 km after voyage 3.

![The four charts together](pictures/four-harbours-charts.png)

- With the hints described above, all four rooms worked out the moon rule and made a table at their first ruling. Corrow
  and Ostrel wrote out the formula: a day of 1,440 minutes plus the moon's period, divided by 360.
- What error is left comes almost entirely from those tables. Without it, every chart would be within about 4 to 7 km.
  Corrow's first moon is five minutes late, so its whole map sits about 40 km too far west. Ostrel's period is nine
  seconds too long, so its error grows with each day at sea.
- Tamsin and Hask trimmed their periods at ruling 2, after a ship had seen the same shore twice, and their errors fell.
  Ostrel kept its figure for all three rulings, though it warned that "a small error grows to many degrees on long
  voyages".
- Before the first proclamations the rooms made up names for the foreign towns that their ships had passed, such as
  Saffron Flags for Corrow. By the last ruling each room had placed all three rivals to within 2 degrees.
- Of the 150 pairs of sightings joined in the last rulings, 142 were the same place.
- No captain recognized the world, at 0.05 to 0.1 confidence. Six compared it with Mars and noted that the size did
  not fit. Dace wrote that the moon "faintly suggests Phobos and a flooded Mars, but the scale argues against that".

![The same charts over the real planet](pictures/four-harbours-revealed.png)

## What the first two runs showed

These had four captains, two harbours, true lengths, and a moon table that the harbour was given. They replay at the tag
`first-two-runs`.

| Run | Moon table | Corrow's chart error after each ruling | Tamsin's |
|---|---|---|---|
| `first-light` | From the start | 5, 5, 4 km | 6, 5, 5 km |
| `late-table` | From ruling 3 | 299, 178, 5 km | 214, 81, 6 km |

These are median east-west errors along the coast. Both runs use the same world and the same voyage 1 orders.

- In both runs, both chart rooms gave the moon rule at their first ruling, at 5.8 minutes per degree. They had the same
  hints about the moon's clock time and about naming a column. In `first-light` they also had the table itself. In
  `late-table` they had none, and nobody asked them for its two times, but they inferred both from the ships' logs. By
  ruling 2 both had the moon's period to within 10 seconds. The clerk could not use it, because that version let him use
  only the harbour's own table.
- Joins were cautious and mostly right.
- After the last voyage, six of the eight captain interviews named Mars, from the size of the world and its fast moon.
  No log or ruling named it before that, and none matched the coastline.

## The game

`viewer/play.html` lets a person take a ship. It runs in the browser with no server and no AI calls.

![A voyage in progress](pictures/game-at-sea.png)
![A voyage from somewhere unknown, under a pink sky](pictures/game-unknown.jpg)
![The gold ring of doubt around the ship, under a green aurora](pictures/game-ring.jpg)

- `sim/pack.py` packs the world into `viewer/data/world.bin`, 2.6 MB. `viewer/game/` is a copy of the ship in JavaScript.
  `tests/test_game.py` sails the same orders in Python and JavaScript, without luck, and fails if they part.
- `viewer/game/pilot.js` steers in a way that the Python ship does not. The AI captains' ships kept the nearest land on one
  side and could be caught between two shores. The player's ship follows the edge of the water that is wide enough to
  sail, so it passes narrow inlets and is not caught. That is an advantage, and the ending says so.
- "Somewhere unknown" picks a start from the voyage's seed: off the long main coast, up to about 62 degrees north, with open
  water near and no harbour within 400 km. The seed also picks one of six skies in `viewer/game/planet.js`, which change
  the look and nothing else, never the same one twice running. Starts from a harbour keep one look.
- There is nothing to type. A gold arrow follows the shore and a white one crosses open water. Every order runs for up to
  six days, and a ship on open water always stops at new land. The AI captains could also choose fewer days, any heading,
  or to sail past land. White arrows show only where the next 104 km are clear.
- `viewer/game/planet.js` draws the planet. The fog clears where the crew believes the ship has been, and the land under it
  is the true map looked up through the crew's error. So land is drawn where the crew thinks it is, and slides to its true
  place at the end. The invented colors hide that it is Mars until then.
- The player gets a picture where the AI captains got words. They were told of land up to 72 km away in eight directions,
  the depth and the way each coast ran. The player sees the fog clear to about 100 km all round. Both get latitude,
  reckoned east, the moon's clock time, and distances that are 1.25 times the real ones.
- The score is the length of coast drawn within 50 km, east or west, of its true place. Following one shore for twelve
  orders draws 12,000 to 14,000 km from any harbour, about as much as the best AI captain, so length alone would reward
  no judgment. On their first voyages, by their own reckoning, the AI captains placed 34 to 4,119 km. Coast passed twice
  counts as it was last drawn, for everyone.
- The moon is a puzzle. A player can ask for help, and gets the last moon table that the harbour's chart room worked out
  in `four-harbours`. Somewhere unknown has no chart room, so there the table is the middle of all four, which works because
  every ship sails at the same point in the moon's round. The ranking says when a player had that help, because the AI
  captains did not. It is strong help, though not exact: the tables stay within about one degree, except Ostrel's, which
  is about four degrees off by the last day.
- The gold ring around the ship is how far east or west it could really be. Its size is fitted to simulated voyages. In
  two sets of them it held 81 to 90% of the time without the moon, less from some harbours (55 to 65% when following the
  shore from Corrow). Only a look at the home harbour or the moon shrinks it. It believes the chart room's moon table,
  so at Ostrel, whose table is wrong, it is too small: with the moon's help it held 24 to 58% of the time there,
  depending on how the ship sailed.
- At the end the player's own names are set beside real ones. `sim/names.py` writes `viewer/data/names.json` from the
  public USGS list of names approved by the IAU: 336 places in the north, 60 km or wider. The game gives the place whose
  center is closest, and the distance when that is 250 km or more. The six landing sites are typed in from public lists,
  which differ by up to about 40 km, so distances to them are rounded up to 50 km.
- After the reveal, the ending asks what it would take to refill the sea with ice from Europa, and lets the player drain and
  fill it on the globe. `viewer/game/refill.js` measures the sea from the packed heights: 12.8 million km³. While it fills,
  every basin stands at one level, which real water would not do until the basins join. The player's coast stays where it was.
  The rest is rough sums:
  - Europa's water is taken as 2.67 billion km³, twice Earth's oceans, which is NASA's figure for its ocean. The ice on top
    adds more, so the shares shown are a little high. The sea is 0.48% of that, or
    450 m of ice off the whole moon at 920 kg/m³. Burning hydrogen and oxygen made from the ice would take about four times more.
  - The trip is a direct one between circular orbits in one plane: 3.1 years, with a window every 2.2 years. Leaving Europa's
    surface and Jupiter takes 6.5 km/s, and the ice meets Mars at 7.7 km/s. Flybys of other moons could lower the first.
  - The energy is only the motion of the ice at 6.5 km/s, 2.7 × 10²⁶ J, against 6.2 × 10²⁰ J a year of world energy use.
  - Two Amazon Rivers carry 418,000 m³ a second, which takes about 970 years.
  - Carr and Head (2015) put the water near Mars's surface at 34 m over the whole planet, 38% of this sea. Others dispute it.
  - Hellas lies below the same shoreline but is cut off. The same terrain at 4 cells per degree gives it 5.5 million km³.
- `viewer/trailer.html` is a trailer that plays like a video. It is drawn live by the game's own code, so what it shows is a
  real voyage. At three points the viewer picks the sky, the way and where the ship really is. It plays on by itself if
  nobody picks. Each sky has a start that goes well both ways, found by a search, and `tests/trailer.mjs` checks them. It
  never names the planet. The last card can hand the same shore to the game, if no voyage is saved there.
- "Dare a friend" copies a link with the start, the seed and the score. The friend gets the same shore, sky and luck.
  Nothing checks the score in the link.
- The best score stays in the player's browser.
- A voyage is its harbour, its seed and its orders. The same three always give the same voyage in the same browser.
- The true map is in the page, so a determined player can look at it.

## Bring It Back

`viewer/restore.html` is a second, smaller game. The four harbours have lost their sea and the player has twelve centuries of
work to bring it back. Only the revealed ending of the game links to it, because it names Mars. That anyone lived there is
invented, and the page says so.

- `viewer/game/climate.js` holds the rules and `viewer/game/mars.js` draws the same climate at every pixel. The order of the
  work does not matter, only the mix.
- A harbour lives when the sea has reached its anchorage, the yearly average there is at least -16 °C, and its shore has 63
  millibars. Of the 233 ways to spend all twelve centuries, 10 save all four harbours, and no shorter plan does.
  `tests/restore.mjs` tries every one.
- With no water and all the gas, nearly all of Mars passes 63 millibars instead. That is the other way to play.

From published work:

- Heights are NASA MOLA. Air is 6 mbar at zero elevation and thins with height, by a factor e every 188.9 T / 3.71 meters, where
  T is the global average temperature in kelvin.
- Gas is from Jakosky and Edwards (2018): the polar cap brings the air to about 12 mbar, the soil could give up to 40 if all of it
  were dug up 100 m deep, and carbonate rock no more than about 50. They count only about 20 mbar as within reach, and conclude
  that Mars cannot be terraformed with today's technology. The game is far more generous.
- Warming dust is from Ansari and others (2024): 30 liters a second would warm Mars by about 30 °C. Two centuries of it in the
  game make 30. More than that goes past the study.
- At 63 mbar water no longer boils at body temperature. A 2026 preprint on a warm Mars (Braude and others, arXiv 2611.13321) says that Hellas
  reaches this at about five times today's air, and the game agrees. The game counts that as the point where a
  sealed suit is no longer needed, which is generous: breathing takes about 190 mbar with oxygen under pressure, or 240 with a
  plain mask, and Mars does not seem to have the gas for either. The page says so.
- -49 °C is the yearly average at the South Pole. -16 °C is that of Resolute in Arctic Canada, where the sea ice breaks up in some
  summers and not in others.
- Mars's own ice is the 34 m of Carr and Head (2015), 38% of this sea. The rest comes from Europa in two loads.

Our own sketch:

- The yearly average is 224 K at the equator and 179 K at the poles, close to the range of published climate maps. Warming is
  the same everywhere. Each added millibar of CO₂ warms by 0.3 °C.
- Clouds, frost, dust storms, the loss of water to the air, and the weight of the sea are left out or only drawn.

## Walk Around Mars

`viewer/explore.html` is Mars as it is today, to walk around on. A tap stands you somewhere: what the place is called and why, its
height, air and sky, and a cut through the land. There is a tour of eight stops, a search, places from Earth to lay on the ground,
and eight things to find. Only the ending of the game and Bring It Back link to it. It needs no server, key or account: everything
is worked out in the browser from files in `viewer/data/`. The address holds the spot, so a link leads back to it.

- `viewer/game/place.js` works out a spot and `viewer/game/now.js` the time there. `tests/test_game.py` holds both to the Python
  terrain and to the published examples.
- `sim/names.py` writes `places.json`, the 1,928 places named by the IAU apart from the light and dark patches, with their
  stories in the list's own words. The list gives round places a width and the rest a length, so a spot inside the box around a
  canyon counts as near it, not in it. One small place is listed as going all the way round the pole, and gets a box from its size.
- `sim/shapes.py` writes `shapes.json`, the outlines of five places from Natural Earth 1:110m, and Utah's from its legal corners.
  They keep their true size on the smaller planet, measured out from their middle, so they bend a little.
- The time, the season and where the Sun stands are NASA's
  [Mars24 algorithm](https://www.giss.nasa.gov/tools/mars24/help/algorithm.html) (Allison and McEwen 2000). An hour is a 24th
  of a Martian day. The Sun's latitude leaves out the algorithm's last 0.25 degree term, which turns it into the other kind of
  latitude: the terrain map counts latitude from the center of the planet.
- Earth's place in the sky is from JPL's [approximate positions of the planets](https://ssd.jpl.nasa.gov/planets/approx_pos.html),
  table 1.
- Phobos is 22.2 km wide, 9,376 km from the center of Mars, on an orbit tilted by 1.08 degrees. Its size is given where it stands
  highest. Like the rest of the game, the page takes it as hidden beyond 70.4 degrees.
- The air is the 6 mbar sketch from Bring It Back, with no seasons or weather, which move the real figure by a quarter or so. The
  warmth is the same sketch: a yearly average that knows only the latitude. The page says that both are rough.
- Water boils where its vapor pressure (Magnus formula) equals that air. Below 6.12 mbar it cannot be liquid.
- Landing sites are from the PDS Orbital Data Explorer. InSight, Perseverance and Zhurong are from Wikipedia's list.

## The Sky from Mars

`viewer/sky.html` is the sky from any spot on Mars, at any moment from 2010 to 2049. You look around, tap a light to learn what it is,
let the night run, or jump to the next good look at something. Walk Around Mars links to it, and nothing before the game's ending does.
The address holds the spot, and the moment too unless the page is showing right now.

- `viewer/game/sky.js` works out where everything stands. `sim/moons.py` saves 704 answers from NASA's
  [Horizons](https://ssd.jpl.nasa.gov/horizons/) service in `tests/horizons.json`: eleven bodies from four spots between 2012 and 2049.
  Jupiter, Saturn and Deimos agree to 0.15 degrees and the rest to 0.04. The height of the ground counts too: from the top of Olympus
  Mons it moves Phobos by a seventh of a degree.
- The planets are JPL's approximate positions, table 1. Our Moon is the short series of the Astronomical Almanac. Light takes its time
  to arrive, and that is counted.
- Mars's pole and spin are the IAU values of 2009, from NAIF's `pck00010.tpc`, which Horizons uses too. Up is square to the slightly
  flat planet, so the still point of the sky stands up to 0.34 degrees higher than the map's latitude. Walk Around Mars takes
  Mars as round and can differ by that much.
- Phobos and Deimos are ellipses that slowly turn, fitted by `sim/moons.py` to Horizons from 2010 to 2050. The fits stay within 6 km
  and 79 km. Both go dark in the shadow of Mars, which is taken as a cylinder.
- Brightness is from Mallama and Hilton (2018). Two places differ from Horizons on purpose: it gives the moons of Mars one brightness
  at every phase, and it leaves out Saturn's rings past 6.5 degrees.
- The stars are ESA's Hipparcos catalogue down to magnitude 6.5: brightness from the 1997 edition, places and distances from the 2007
  one, moved on to 2027. Harvard's copy of the 1997 edition has four more, which are missing from the 2007 one. A distance is given only
  where it is known to a tenth. Names are from the IAU Working Group on Star Names, [its list](https://www.pas.rochester.edu/~emamajek/WGSN/IAU-CSN.txt)
  ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), cut down to the stars that are drawn.
- Constellation names and lines and the outline of the Milky Way are from [d3-celestial](https://github.com/ofrohn/d3-celestial). Its license is
  next to the data. `sim/stars.py` packs all of it.
- The skyline is the terrain map, out to 750 km, with the curve of Mars. It has one height for every 7 km, so there are no small hills.
- Curiosity's picture of Earth is [PIA17936](https://science.nasa.gov/photojournal/bright-evening-star-seen-from-mars-is-earth):
  January 31, 2014, about 80 minutes after sunset, with the Moon just below Earth. The page puts them the same way, and a test holds it.

Our own sketch: the colors of the sky, how soon the stars come out (all of them with the Sun 14 degrees down), and the dust, which takes
0.54 magnitudes from overhead and more near the horizon.

## The record

Every question and answer goes into `runs/<name>/ledger.jsonl`. A replay uses the ledger and makes no calls. If the
code or a prompt has changed so that a question would differ, the replay stops and says so.
