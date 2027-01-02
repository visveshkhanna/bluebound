# Bluebound

![A surfer rides across the face of a turquoise wave as it breaks behind them](docs/images/hero.webp)

**[Play it at bluebound.visvesh.dev](https://bluebound.visvesh.dev)**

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
| ![A swimmer does freestyle between the lane lines of an outdoor pool](docs/images/fifty-metre-pool.webp) | ![A gentoo penguin walks up a snowy path, with a bay of icebergs and a glacier behind](docs/images/neko-harbour.webp) |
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
git clone https://github.com/visveshkhanna/bluebound.git
cd bluebound
pnpm install
pnpm dev
```

Then open the address it prints. The game uses WebGPU where the browser has it, and WebGL 2 otherwise. Add `?webgl` to the address to force WebGL 2.

| Command | What it does |
|---|---|
| `pnpm dev` | Runs the game while you work on it |
| `pnpm build` | Checks types and builds the game into `dist/` |
| `pnpm preview` | Serves the built game |
| `pnpm test` | Runs the tests |

## Approximate scenes

Search Explore for any coast or lake, or choose a point on the world map, and the game makes a scene of it. The same point always gives the same place.

The browser fetches about two dozen [open elevation tiles](https://registry.opendata.aws/terrain-tiles) and builds the rest from the coordinates. Only tile numbers are sent.

The shoreline is real to about 30 metres, and so are the hills and the climate. Depths in those tiles are measured about every two kilometres, so the sea floor near the shore is invented. **Never use a scene to plan a swim.**

## Playing offline

The built game works without a connection. Visiting a place downloads it, and Explore shows the size of each place and whether it is on your device. Wait for **On device** before you disconnect. To open Bluebound like an app, use your browser's install command.

Progress is kept in the browser. Before you clear browser data, use **Notebook → Save → Keep a copy**, which includes your photos. If the game won't load, open `/reset` while connected. This clears the offline files and keeps your notebook, progress and settings.

## How it is built

Bluebound is written in TypeScript with [three.js](https://threejs.org) and [Vite](https://vite.dev).

| Folder | Part |
|---|---|
| `src/sim` | Movement of swimmers, boats and sea, in fixed steps, with no drawing |
| `src/life`, `src/people` | How animals and people behave |
| `src/game` | Goals, limits, saves and everything else that plugs into the loop |
| `src/site` | Places, and the scenes made from open maps |
| `src/view` | Drawing |
| `src/sound`, `src/input`, `src/ui` | Sound, controls and screens |
| `public` | Data for each place, the world map, people and animals |
| `scripts` | Turns survey data and models into the files in `public` |

## Credits

Sources and licences are listed beside the files they cover, and under **Credits** in the game.

Built with Grok 5 Beta, Opus 5.6 and Astra 6.3.
