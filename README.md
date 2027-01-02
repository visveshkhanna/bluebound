# Bluebound

![A surfer rides across the face of a turquoise wave as it breaks behind them](docs/images/hero.webp)

Bluebound is a water game that runs in the browser. Walk in from the beach, then swim, dive, surf, paddle or sail at real places. The shape of the land and the sea floor comes from public survey data wherever it exists, and the animals are the ones that live there.

Everything runs on the player's own computer. There is no server, account or tracking, and progress stays in the browser.

Every picture on this page was taken in the game.

## What you can do

- **Move through water.** Swim, snorkel, freedive, scuba dive and surf. Take out a kayak, a paddleboard, a sailing dinghy or a motor boat, or drift down a river in a tube. Each place offers what suits its water.
- **Meet animals that react to you.** Turtles, rays, sea lions, penguins, seals, dolphins, whales, sharks and shoals of fish rest, feed, flee or come closer. Get too near and some will warn you.
- **Share the beach.** People sunbathe, chat, play catch, swim, paddle and surf. They look for shelter from heavy rain, and lifeguards keep watch.
- **Choose the day.** Set the month, the hour, the weather and the sea. Tides rise and fall on the coast, and some animals come only in their season.
- **Follow a story, or none.** Each place has its own stories. There are also skills, races against your own best run, freediving and guided tours.
- **Keep a journal.** Hold the world still to take a photograph. The notebook keeps the animals you have met, your photographs, dives and finds.
- **Go to any coast or lake.** Search the world map, and the game makes an [approximate scene](#approximate-scenes) of it.
- **Set how hard it is.** At the gentlest setting your breath never runs out and nothing attacks. At the hardest, breath, cold and predators are all a danger.

| | |
|---|---|
| ![A snorkeller watches a green turtle swim over a coral reef](docs/images/turtle.webp) | ![Two scuba divers swim between tall strands of kelp](docs/images/kelp.webp) |
| Snorkelling with a green turtle at Hanauma Bay | Diving in the kelp forest off La Jolla |
| ![A person paddles a kayak over clear shallow water, with pines and a low sun behind](docs/images/kayak.webp) | ![The sun low over a mountain lake, with hills on the far shore](docs/images/dusk.webp) |
| Kayaking on Lake Tahoe | Evening at Sand Harbor |
| ![Explore, with the list of places, a map and the plan for an outing](docs/images/explore.webp) | ![Dev mode, flying over Hanauma Bay with a panel for the time, tide, weather and waves](docs/images/dev-mode.webp) |
| Choosing a place, an activity and the conditions | Dev mode, over Hanauma Bay |

## Places

| | |
|---|---|
| ![A sandy bay below cliffs, with a shallow reef in clear water](docs/images/hanauma-bay.webp) | ![Waves break along a wide beach below green hills](docs/images/waimea-bay.webp) |
| **Hanauma Bay**, Oʻahu, Hawaiʻi. A calm bay in an old crater, with a shallow reef full of fish and turtles. | **Waimea Bay**, Oʻahu, Hawaiʻi. Big winter waves, a rock to jump from, and deep blue water to reach by boat. |
| ![A cove below cliffs, houses and palms, with the sun low behind them](docs/images/la-jolla.webp) | ![A person sails a dinghy past a beach below wooded hills](docs/images/trunk-bay.webp) |
| **La Jolla Cove and Shores**, San Diego, California. A cove under sandstone cliffs, a kelp forest, and a sand flat that ends at a canyon. | **Trunk Bay**, St John, U.S. Virgin Islands. White sand, turtle grass and an underwater trail around a rocky cay. |
| ![Rounded granite boulders and a lone pine in clear, shallow water](docs/images/sand-harbor.webp) | ![A manatee swims over eelgrass in clear water](docs/images/ginnie-springs.webp) |
| **Sand Harbor**, Lake Tahoe, Nevada. A cold, clear mountain lake with granite boulders under tall pines. | **Ginnie Springs**, Santa Fe River, Florida. Clear springs meet a brown river. Drift under cypress trees, or follow a line into a cave. |
| ![A swimmer does freestyle between the lane lines of an outdoor pool](docs/images/fifty-metre-pool.webp) | ![Two divers follow a line beneath sea ice, with light falling through holes in it](docs/images/neko-harbour.webp) |
| **Fifty Metre Pool**. An invented practice pool in the sun. Learn the strokes, hold your breath, or race the clock. | **Neko Harbour**, Andvord Bay, Antarctica. Swim among icebergs and penguins in a dry suit, then follow a line under the sea ice. |

Parts that no survey covers are approximate, such as the caves at Ginnie Springs and the sea floor close to shore at Neko Harbour. Credits in the game say what is measured and what is not. Bluebound is not for navigation, and is no guide to real conditions.

## Controls

| Key | Action |
|---|---|
| Mouse | Look |
| `W` `A` `S` `D` | Move |
| `Shift` | Run or swim faster |
| `Space` / `C` | Rise or jump / dive |
| `E` | Use what is near |
| `G` | Board or leave a boat or craft |
| `Z` / `B` | Change activity / gear |
| `V` | First or third person |
| `X` / `H` | Study an animal / push one away |
| `P` / `N` / `M` | Take photos / notebook / goals |
| `F` | Dev mode |
| `2` | Quick menu, with everything else |
| `Esc` | Pause |

Hints on the screen show the keys that matter at the moment. Controllers and touch screens work too. Settings has layouts for one hand or the mouse alone, and every key can be changed.

## Settings for everyone

**Settings → Comfort** has calm animals, shallow water only, text size, reduced motion, high contrast, colour-safe meters and captions. A spoken guide is under **Sound**.

**Family settings**, on the **Game** tab, hold gentle danger, calm animals and shallow water in place, with four digits if you like. The digits are a convenience, not security: clearing the site data removes them.

A **Guest outing** from the main menu leaves your own notebook, records and swim as they are, and is forgotten when it ends. **Settings → Game → Keep** can keep settings only.

**Dev mode** flies a camera anywhere, above the water or below it. From there you can change the time, weather and waves, bring in an animal, or set the swimmer down somewhere else.

## Run it

You need Node 22.19 or later and pnpm.

```sh
pnpm install
pnpm dev
```

Chrome, Edge and Safari draw with WebGPU. Browsers without it fall back to WebGL 2, which `?webgl` in the address forces.

| Command | What it does |
|---|---|
| `pnpm build` | Checks types and builds the game into `dist/` |
| `pnpm preview` | Serves `dist/` |
| `pnpm test` | Runs the unit tests |
| `pnpm check:worker` | Builds, and checks what would be sent to Cloudflare without sending it |
| `pnpm test:worker` | Serves `dist/` with Wrangler and opens every place in Chrome |

## Where things are

| Folder | Part |
|---|---|
| `src/sim` | Movement of swimmers, boats and sea, in fixed steps, with no drawing |
| `src/life`, `src/people` | How animals and people behave |
| `src/game` | Goals, limits, saves and everything else that plugs into the loop |
| `src/view` | Drawing |
| `src/sound`, `src/input`, `src/ui` | Sound, controls and screens |
| `public/sites` | One folder of data for each place |
| `public/world` | Names, coarse shorelines and climate of the whole world |
| `public/ice` | Shapes of icebergs, above and below the water |
| `scripts` | Turns survey data and models into the files in `public` |

Sources and licences are listed beside the files they cover, and under Credits in the game.

## Approximate scenes

In Explore, search for a place or for something to do, such as kayak or surf, then choose the activity and where to begin: from the shore, on the water or aboard the boat.

Search Explore for any coast or lake, or choose a point on the world map, to make a scene of it. The browser fetches about two dozen [open elevation tiles](https://registry.opendata.aws/terrain-tiles) and builds the rest from the coordinates, so the same point always gives the same place. Only tile numbers are sent.

The shoreline is real to about 30 metres, and so are the hills and the climate. Depths in those tiles are measured about every two kilometres, so the sea floor near the shore is invented. Never use a scene to plan a swim. Animals are chosen by sea and latitude in `src/site/coast/ranges.ts`. The ice of polar coasts, and the towers that stand where a city of more than half a million lies, are invented. The code is in `src/site/coast`. `scripts/world/build.py` makes the lists of names, shores and climates in `public/world`.

## Playing offline

Open the built game over HTTPS or localhost. Explore shows the size of each place and whether it is on this device. Wait for **On device** before disconnecting. Visiting a place downloads it automatically. The first download also saves the shared game files. Use your browser’s install command to open Bluebound as an app.

Close all Bluebound windows and tabs to finish an update. If loading fails, open `/reset` while connected to clear the offline files. This keeps the notebook, progress and settings. Use **Notebook → Save → Keep a copy** before clearing browser data. The copy includes photos and favourites. Device settings stay in the browser.

The development server skips registration. `pnpm build` generates the icons and worker from the finished files in `dist/`. The place index uses each folder’s survey and fish list. Set country, difficulty and activities on the corresponding place in `src/site/places.ts`.

## Publish to Cloudflare Workers

The game is served as static files, described in `wrangler.jsonc`. Cache rules, and the one outside address the game may fetch from, are in `public/_headers`. `.node-version` and `package.json` fix the versions of Node and pnpm that the build uses.

To publish on every push to `main`:

1. In the Cloudflare dashboard, open **Workers & Pages**, create an application and import this repository from GitHub.
2. Name the Worker `bluebound`, the same as in `wrangler.jsonc`, or the build fails.
3. Enter these settings, then deploy. No variables or secrets are needed.

| Setting | Value |
|---|---|
| Production branch | `main` |
| Root directory | `/` |
| Build command | `pnpm build` |
| Deploy command | `npx wrangler deploy` |
| Deploy command for other branches | `npx wrangler versions upload` |

Or publish once from your own computer: `pnpm exec wrangler login`, then `pnpm build && pnpm deploy:worker`. `pnpm check:worker` tries the same without sending anything.
