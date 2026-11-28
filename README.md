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

## Legal

The Traveller game in all forms is owned by Far Future Enterprises. Copyright 1977–2026 Far Future Enterprises. Traveller is a registered trademark of Far Future Enterprises. Far Future permits web sites and fanzines for this game, provided it contains this notice, that Far Future is notified, and subject to a withdrawal of permission on 90 days notice. The contents of this site are for personal, non-commercial use only. Any use of Far Future Enterprises's copyrighted material or trademarks anywhere on this web site and its files should not be viewed as a challenge to those copyrights or trademarks.
