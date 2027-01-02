# Bluebound

Walk in from the beach and swim, dive, paddle, sail and explore real places in the browser: Hanauma Bay and Waimea Bay in Hawaiʻi, Trunk Bay on St John, La Jolla in California, Sand Harbor at Lake Tahoe and Neko Harbour in Antarctica. You can also practise in a fifty-metre pool. The shape of the land and the sea floor comes from public survey data, and the animals are the ones that live there.

Everything runs on the player's own computer. There is no server, account or tracking, and progress is kept in the browser.

## Run it

You need Node 22 or later and pnpm.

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
| `public/ice` | Shapes of icebergs, above and below the water |
| `scripts` | Turns survey data and models into the files in `public` |

Sources and licences are listed beside the files they cover, and under Credits in the game.

## Playing offline

Open the built game over HTTPS or localhost. Explore shows the size of each place and whether it is on this device. Wait for **On device** before disconnecting. Visiting a place downloads it automatically. The first download also saves the shared game files. Use your browser’s install command to open Bluebound as an app.

Close all Bluebound windows and tabs to finish an update. If loading fails, open `/reset` while connected to clear the offline files. This keeps the notebook, progress and settings. Use **Notebook → Save → Keep a copy** before clearing browser data. The copy includes photos and favourites. Device settings stay in the browser.

The development server skips registration. `pnpm build` generates the icons and worker from the finished files in `dist/`. The place index uses each folder’s survey and fish list. Set country, difficulty and activities on the corresponding place in `src/site/places.ts`.

## Publish to Cloudflare Workers

The game is served as static files, described in `wrangler.jsonc`. Cache rules are in `public/_headers`.

From your own computer: `pnpm exec wrangler login`, then `pnpm build && pnpm deploy:worker`.

To publish on every push, connect the repository under Workers Builds in the Cloudflare dashboard:

| Setting | Value |
|---|---|
| Root directory | `/` |
| Build command | `pnpm build` |
| Deploy command | `npx wrangler deploy` |
| Deploy command for other branches | `npx wrangler versions upload` |
