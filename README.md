# Traveller World Mapper

Type a classic Traveller UWP, get a world map. Terrain is generated on a sphere and
shown as the classic icosahedral net or a flat hex map. The same UWP + seed always
gives the same map.

Design notes live in the Obsidian wiki: `wiki/projects/traveller-world-map/`.

## Run

ES modules need a web server:

    npm run serve      # then open http://localhost:8765

## Test

    npm test

## Share a map

The URL holds the state, for example
`?name=Kerros&uwp=B9D5523-8&seed=b&bases=NS&scale=detail`.
