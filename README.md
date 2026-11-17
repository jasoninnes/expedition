# Expedition

A cozy space-photography game: fly between tiny generated worlds, hop out, photograph cute critters, strange plants and landmarks, then fly home to sell your photos and buy new gear. Built with three.js + TypeScript + Vite.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:5173 and click **Begin**. `?seed=anything` in the URL generates a specific solar system. Progress saves to the browser whenever you dock at the station, in one of three save slots: **Continue** picks up the one played last, and **Load expedition** and **New expedition** on the title screen choose between them.

## Controls

These are the defaults. Every keyboard control can be remapped on the Controls tab of the pause menu (Esc), which also switches crouch and sprint/boost between hold and toggle and sets mouse sensitivity. Hints and messages always show your current keys.

| | |
|---|---|
| **Flying** | Mouse steer (on autopilot, mouse looks around the ship) · W/S or ↑/↓ forward/back · A/D or ←/→ strafe · Space/C up/down · either Shift boost · L land/dock/take off · T target · R autopilot · M star chart (click a world, then L to engage autopilot; only from the pilot seat or the chart beside it) · E get up |
| **In the ship** | WASD or arrow keys walk · E use stations (pilot seat, star chart, science station, galley hydroponics, bed, photo wall, cargo, suit locker, airlock, light switches in the cockpit and airlock, Bio Reconstructor) · near a pet: E pet, B give a Snack Berry, hold Q to release |
| **On foot** | WASD or arrow keys · either Shift sprint · C crouch · Space jump, hold for jetpack · E board ship · B drop bait · R recall ship |
| **Camera** | Hold right-click or tap H to frame · left-click or Enter to snap · E still works on whatever you're next to (it lowers the camera first) · wheel, trackpad scroll or pinch, or Q/Z to zoom · F for the UV filter · works aboard too, through the windows |
| **View** | V first/third person (on foot and inside the ship; remembered) · wheel, trackpad scroll or pinch for camera distance · framing a photo is always first person |
| **Other** | Tab camera roll · N music · P pause (fullscreen stays on) · Esc closes the open window, or pauses when none is open · the ☰ button pauses whenever the mouse is free · the pause menu turns fullscreen on and off |

## Worlds and suits

Each system has three to five planets, from the garden world and eight other types (desert, ocean, crystal, spooky, frozen, volcanic, fungal, radioactive). Your first system always has a garden world, one more world you can visit without a suit and one that needs a suit; later systems promise nothing. Older saves keep the systems they already had. Frozen, volcanic, fungal and radioactive worlds need the matching suit (Thermal, Heat, Gas, Radiation), bought at the station and worn from the suit locker by the airlock. You wear one suit at a time. Stepping out from the pilot seat (X) puts on the right suit automatically. Between 15 October and 7 November, new expeditions always include a spooky world.

## Warping to new systems

Buy a Warp Drive Charge at the station (✦1000, and ✦500 more for each one you've bought, up to ✦6000; finishing a system charges it for free), then start the jump from the star chart in your cockpit while docked. It's one way. Your credits, gear, pets and photos come with you, and unsold photos still sell but add nothing to your catalog. Animals from earlier systems stay available in the Bio Reconstructor. The station's own engines carry you there, and your first sight of each new star (its First Light) pays a bonus.

Later systems can also have cyber worlds (the ruins of a fallen machine civilization: flat land, clusters of neon-lit buildings and little robots, behind the Radiation Suit), sky reef worlds (a dry seabed of giant coral under air so thick that fish swim through it), moss gardens (rolling moss, koi ponds, bonsai and stone lanterns, with small round forest spirits), greenhouse worlds (hazy, misty and steamy; they need the Gas Suit) and barren worlds (craters and a black sky full of stars, with no animals, plants, water or weather: their rare finds are fossils and meteorites).

Your first star is an ordinary sun. After that, each one is binary suns, a red dwarf with long days and longer sunsets, a star inside a nebula, or a black hole with one radioactive world among its harsher neighbors, and each has a rare event of its own. Stations stay the same (it's the same station, after all).

Catalog a whole system and a tiny hologram of it joins the trophy cabinet at the head of your bed. Leaving early earns no trophy, and the cabinet shows your latest 3. Finishing a system also charges the station's warp drive, if you haven't already, and finishing a third brings the expedition to a close (you can keep exploring).

## Code map

- `src/config.ts`: settings to check before publishing: the game's name, and the link printed on postcards and added to their share text
- `src/main.ts`: game state machine (pilot / interior / on foot), camera, HUD, economy
- `src/world/`: planet terrain (cube-sphere + noise, biomes, LOD), flora, creatures, landmarks, station, sky, system generation
- `src/ship/`: ship model, flight/landing/docking/autopilot, walkable interior
- `src/world/creatureRig.ts`: creature bodies built from body plans (blob, quad, long neck, stacked, tall, segmented, shell, tentacles, chick, puffer, jelly, snail, dragon, mushroom, stilt-legged, woolly) and the shared animator with idle acts; `src/world/creatureParts.ts`: their extras (hair, fancy wings and tails, feet, arms, markings); `src/world/creatureBot.ts`: robot bodies and faces
- `src/world/events.ts`: rare events on planets (reported on the star chart, or surprises while exploring) and the event manager; `src/world/spaceEvents.ts`: rare events out in space (surprises turn up ahead of the ship while travelling)
- `src/ship/pet.ts`: ship pets (up to 20, up to 4 of them swimmers in the aquarium): wander between rooms on a waypoint graph, follow you, nap, get petted and fed
- `src/player/walker.ts`: interior and spherical-gravity surface walking + jetpack
- `src/core/bindings.ts`: remappable key bindings and control options (saved per browser)
- `src/player/playerModel.ts`: the explorer model and its walk/crouch/jump/jetpack/swim animation
- `src/game/`: photo scoring, items/shop, catalog sections + completion rewards, progress + save
- `src/ui/`: DOM HUD and panels

Dev helpers (browser console, in dev builds only):
- `game.debugGiveAll()` (or **F9** in dev builds): every tool, +5000 credits, +20 berries
- `game.debugEvent('meteors')`: start a rare event right here (kinds: meteors, comet, skyWhale, migration, ghostParade, fireflies, petals, bubbles, snowfall, rainbow, dustDevil, spores, lavaFountain, crystalChorus, powerSurge, silverSwirl, skyKoi, moonbow, butterflies, glowingTide). Space events start 1.5 km ahead of the ship: spaceComet, asteroids, supernova, whalePod, worldTurtle, nebula, solarFlare, starJellies, ghostShip, roguePlanet, wormhole, mantas, crystals, lanterns, probe, dandelions. Around their own stars only: twinEclipse, flareRibbons, starNursery, stardustSpiral
- `game.balance`: economy knobs (also in `src/game/balance.ts`), e.g. `game.balance.photoReward = 0.3`
- `game.debugLand(i)`: drop the ship onto planet `i`; `game.debugLand(i, true)` picks a night-side spot
- `game.debugWarp()`: move straight on to the next system
- `?star=binary` in the address (also `redDwarf`, `nebula`, `blackHole`): try out a kind of star, in dev builds
- `?worlds=barren,greenhouse` in the address: choose the worlds to try out, in dev builds
- `game.debugFinishSystem()`: fill in the catalog but for one thing, with a photo of it to sell (for the trophy)
- `game.debugTrophies()`: two finished systems in the trophy cabinet, so finishing this one (with `debugFinishSystem`) brings the end of the expedition

Tuning knobs: planet size in `src/world/planet.ts` (`R` range), creature density `CREATURE_DENSITY` in `src/world/creatures.ts`, space→planet transition `SOI_ALT` in `src/ship/ship.ts`.
