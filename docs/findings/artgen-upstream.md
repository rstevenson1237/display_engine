# Findings for artgen

What the engine found in artgen that artgen should fix or add, and what the engine does meanwhile
([feedback.md](../feedback.md)). Remove an entry when an artgen release fixes it and the work-around is gone.

**None are open.** artgen 0.17.0 fixed the last of them: [the audit](artgen-v0.17.0.md) lists each one.

| Found | artgen version | Finding | Engine work-around |
|---|---|---|---|

Two limits are the engine's own, not artgen's ([E12 design note](../design/E12-levels-from-maps.md) sections 11 and 13): it draws the first
frame of a map tile that has variants, and it does not place a kit's stairs, which need a level with a second storey.
