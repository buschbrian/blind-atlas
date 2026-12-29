# The Blind Atlas

Eight AI captains sail a flooded Mars without being told where they are. They can measure latitude but must guess how far
east they are. Four rival chart rooms, also AI, decide what to believe, and a globe replays the maps they made.

**[Take a ship](https://buschbrian.github.io/blind-atlas/play.html)**,
[watch the trailer](https://buschbrian.github.io/blind-atlas/trailer.html), which you can steer, or
[watch the AI captains' expedition](https://buschbrian.github.io/blind-atlas/). Take the ship first: the expedition and
the rest of this page give away the ending.

When you know where you were, [bring it back](https://buschbrian.github.io/blind-atlas/restore.html): twelve centuries to give
the harbours their sea again. Or [walk around the place](https://buschbrian.github.io/blind-atlas/explore.html) as it is today,
and stand wherever you like. Then [look up](https://buschbrian.github.io/blind-atlas/sky.html): the night sky from any spot on
Mars, with Earth in it. All three give away the ending too.

## See it on your own computer

    python3 -m http.server 8795 --bind 127.0.0.1 --directory viewer

Open http://127.0.0.1:8795. Press Play, switch between the charts, then press Reveal Mars. Click any stretch of coast
to see who drew it and why it sits where it does.

## Play it

Open the link above, or http://127.0.0.1:8795/play.html with the same server running. Pick a ship and one of the four
harbours, or start somewhere unknown: a random shore, under a different sky each time. Then each tap on an arrow is one
order, and you have twelve. Fog covers the planet and clears where you sail. The page says where you were only at the
end, and then lets you drain the sea and refill it with ice from Europa. It needs no AI calls, and your voyage is saved in the browser. At the end you can copy a link that dares a friend
to start where you did.

## Run it

    uv sync
    uv run python -m sim.fetch                                # terrain, 33 MB, once
    uv run python -m sim.expedition my-run                    # new run, about 310 agent calls
    uv run python -m sim.expedition my-run --replay           # same result again, no agent calls
    uv run python -m sim.export my-run                        # write the viewer's data

A new run uses the signed-in Claude subscription through the `claude` command. An interrupted run continues where it
stopped.

The first two runs, `first-light` and `late-table`, had four captains and simpler rules. The globe still shows them, but
the current code cannot replay them. To do that, check out the tag `first-two-runs`.

If the world changes, run `uv run python -m sim.pack` to write the game's copy of it. `uv run python -m sim.names` writes
the list of real place names again.

## Check it

    uv run ruff check .
    uv run pytest -q          # the game tests also need node

See [docs/design.md](docs/design.md) for how it works and what is real or invented.

## Credit and licenses

If you use this work, please credit it where people will see it:

> Adapted from The Blind Atlas by Brian Busch, https://github.com/buschbrian/blind-atlas

- **Code:** [Apache License 2.0](LICENSE). Keep the copyright lines, pass on the license and the credit in
  [NOTICE](NOTICE), and mark the files you changed.
- **Text, pictures and expedition records:** [CC BY 4.0](LICENSE-CC-BY-4.0.txt). Credit Brian Busch, link the source and
  the license, and say what you changed.
- **Parts made by other people:** see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). They keep their own terms.

To cite it, use [CITATION.cff](CITATION.cff).
