# GEB · Game for Every Benchmark

**English** | [简体中文](README.zh-CN.md)

Play [GEB · The Guild](https://alien-intelligence42.github.io/geb/) in your browser.

The web edition runs the Rust game core in WebAssembly and saves progress in this browser. Play the opening chapter, ten regions and Brookside Garden, watch a built-in Agent, or replay a run. The web story follows the Guild, the Mirror Ruins and the Winding Maze. Imported tasks, external models and the Python ARC environments require the local edition.

To build the static site, run `npm ci`, `rustup target add wasm32-unknown-unknown` and `npm run build:pages`. Use `npm run preview:pages` to play or `npm run test:pages` for browser tests. The `gh-pages` branch serves the contents of `apps/web/dist-pages/`, including `.nojekyll`. The ordinary `npm run build` targets the Rust server.

A **locally playable v0.4 implementation** of the [GEB v1.0 specification](GEB_v1_Game_Specification.html): an authoritative Rust game core, a browser Canvas pixel RPG, Human / Agent / Replay modes, ten regional maps, thirty original trials, and real local ARC-AGI-3 interactive environments.

The opening chapter and all ten original regions are playable, and public source tasks from the supported benchmarks can be imported in bulk. GSM8K, MATH, and ARC grid tasks support local verification through an independent Rust Worker; tasks requiring specialized environments provide their real prompts and provenance. Original tasks are labeled `GEB_NATIVE`, and local verification is labeled `UNVERIFIED`. **This is not v1.0 with completed official benchmark integrations**: isolated desktop, code, and browser environments and the full official protocols are still missing.

## Getting started

Requires Node.js 22+, npm, and stable Rust (locally tested with 1.99.1; the first installation downloads dependencies). Run from the project root:

```sh
npm ci
npm run build
npm run dev
```

Open **http://127.0.0.1:3000**. `npm run dev` builds the static-task Worker before starting the backend. The first Rust build can take a while.

For frontend development, run this in a second terminal:

```sh
npm run dev:web
```

Open the address printed by Vite. Vite proxies `/api` and WebSocket requests to `127.0.0.1:3000`, so frontend changes do not require rebuilding each time. For a built local preview, Rust serves `apps/web/dist` directly.

Use `GEB_PORT` to change the backend port and `GEB_DATA_DIR` to change the data directory, which defaults to `data/`. If you change the backend port, update the Vite proxy accordingly.

## Brookside Garden and quiet mode

The Expedition Map is available next to Run History on the title screen. After accepting a quest, look for a gold marker on the map or choose a destination in the quest list to walk there. The ten regions share a twilight cloister with distinct obstacles and trial routes.

Open **Brookside Garden** from the local title screen or click the pond in the Guild courtyard. Tap a channel to turn it clockwise and carry spring water to the buds. Connect every channel to finish a plot. You can also move between tiles with the arrow keys and turn one with Enter or Space. Hints highlight a tile, and Undo lets you try another route.

The flow counter shows how many tiles have water. Press Ctrl + Z or Command + Z on the board to undo a turn. Each board size (3 × 3, 4 × 4 or 5 × 5) keeps its own unfinished plot in this browser. The first six completed plots unlock six flowers. Select one in the album to feature it by the pond, then keep growing new plots at your own pace. The garden is untimed and independent of benchmark scores.

The moon button softens colors and reduces motion. During an original adventure started by a human, the pause button stops the session clock. Entering the garden from the map pauses a running adventure until you return. Agent sessions, including human takeovers, imported tasks and Challenge mode keep their original time limits.

## A new playable expedition: Corridor of Other Laws

Choose “New expedition · Corridor of Other Laws” on the home screen to start an independently saved expedition. The main story also enters the same corridor map after you hand in the rubbings. Progress through these two entrances is saved separately.

The corridor contains three islands, two broken bridges, three echo gates, and a Homecoming Bell at camp. Move with WASD / arrow keys and interact with E; click a mechanism to walk toward it automatically. Direction buttons are available on mobile.

Echo Lake uses original Canvas pixel art: grass, wooden bridges, lake water, flowers, a cabin, and a character in a straw hat. “Go to the garden / Go to the campfire / Find Eileen” below the map automatically walks to each location, and nearby actions appear directly below the map. An optional camp activity lets you plant echo flowers → water them → sleep at the campfire. After two watered nights, pick a flower and give it to Eileen; a flowerpot then appears outside the cabin. Dry soil does not grow flowers. Rest advances the day, and walking advances morning / afternoon / dusk, with no stamina penalty. The day, garden, inventory, and flower gift are saved automatically. Older saves retain their exploration progress and receive an initial camp state. Gardening neither unlocks bridges nor counts toward native level results.

- **Optional steles**: two pairs of input/output carvings provide evidence of a rule, and you draw the third output. The original mirror, translation, and completion exercises are available at any time. The mirror pattern can still be used to repair the Lakeside Guidelight; steles are no longer an entrance exam for the real environments.
- **Lakeside fieldwork**: approach an echo gate to open the “Echo Lens” beside the same lake map. The real ARC-AGI-3 view becomes an interactive distant device while the lake remains visible. When a native checkpoint sends back a signal, the bridge immediately reconnects on the adjacent map. On mobile, the lake becomes a scene preview while the native view keeps its full square shape and 64×64 coordinates.
- **A Letter from Mist Lake**: a complete lakeside short story on the first island. A paper boat waits in the mist for a two-beat light signal. Select an 8×8 region of the real native frame, choose a two-step plan—“Still, then change” or “Change, then restore”—and perform two consecutive actions yourself. The server evaluates each step against the committed real frames. The first beat brings the boat closer. After a successful second beat, return to shore and choose “Leave a Homecoming Lantern” or “Send the reply far away,” leaving either a lamp and a moored boat, or a mailbox and a departing boat. Both endings persist and cannot be claimed repeatedly. After failure, observe again and choose a new plan. The task does not require awakening the light spirit first. This is an original GEB observation task: success only means those two steps matched the prediction, does not prove a general rule, and awards no native level or bridge progress.
- **Chasing Firelight**: a sleeping light spirit, Xiaoman, waits inside the lens. Select an 8×8 region of the native frame, predict “Will change / Will stay the same,” then perform one real action for an immediate reveal. Collect leaping light (one change), still light (one unchanged region), and distant light (a change in another region), in any order, to awaken the spirit. Wrong guesses do not remove captured light. Reusing one region or making only unchanged predictions cannot fill every slot. Normal native actions remain directly available; catching light is optional.
- **A traveling companion**: the awakened spirit floats beside you at the lake. Click it on the map or choose “Pet” to interact, and give it a name of 1–12 characters. It has different reactions near the garden, campfire, and Eileen. Its name, three lights, and colors sampled from the real frames are saved with the expedition. The spirit is a GEB game reward and does not change bridges, native levels, or budgets.
- **Observe and record**: after each action, switch between “Now / Previous step / Changes” to compare the real before/after frames. Native actions are temporarily unavailable while comparing; return to “Now” to continue. Write a hypothesis of up to 160 characters and add the step to your journal. Each expedition can hold up to 12 “echo negatives.” Unchanged frames can also be recorded; hypotheses remain player notes and are never labeled as proven rules.
- **Bring discoveries home**: open negatives in the camp journal to inspect the action, native before/after frames, and hypothesis. A line for drying images appears outside the cabin, using colors from the actual collected frames. The server verifies the current journey, adjacent native frames, and hash chain. Duplicate requests do not collect duplicates; collecting consumes no native budget and does not replace completing a level. RESET clears the current comparison but keeps collected negatives.
- **Build bridges with echoes**: complete one level in a native environment to bring back an echo. Returning to your original position restores walkable planks on the broken bridge, making the next island reachable. Full native completion is displayed separately. You may leave early and later resume the same native run.
- **Return along the route**: after gathering all three echoes, physically walk back to camp and approach the Homecoming Bell to finish. The Homeward Emblem is stored in that expedition’s journal, and ringing again does not stack rewards.

The “Camp Journal” connects exploration to camp repairs. Each island has one bundle of old materials that can be claimed once. The journal lists missing requirements and can walk you toward the materials or Eileen. The three optional repairs proceed in order:

| Repair | Required exploration and materials | Camp changes |
| --- | --- | --- |
| Lakeside Guidelight | Driftwood from island one; solve the mirror stele | A lamp post with a symmetrical pattern appears on the path and glows at dusk |
| Wind-Chime Trellis | Lakeside Guidelight built; first native echo; old copper bell from island two; echo flower × 1 | A trellis and copper bell appear beside the garden; flowers bloom after one watered night |
| Homecoming Lantern | Trellis built; all three native echoes; stained glass from island three | A stained-glass lamp lights up beside the Homecoming Bell, and bunting decorates the camp |

The server verifies position and progress when collecting materials or delivering repairs; delivery requires standing beside Eileen. Materials and repairs persist. Delivering the trellis consumes one flower, and repeating the delivery does not consume another. The journal starts with Eileen’s first letter; the three native echoes bring letters from the researcher, Nova, and the expedition team in sequence. Repairs award no native echoes and do not replace finishing at the Homecoming Bell. Older saves automatically receive the initial uncollected, unrepaired state.

Position, collisions, optional steles, native checkpoints, and the return location are all checked by the Rust server. Refreshing the browser preserves your position, the active stele, restored routes, and native runs; stele drafts are stored in the current browser. Stele practice grants no beacons, free practice cannot build bridges, and resetting a native environment does not dismantle restored bridges. Without ARC installed, you can still walk around and solve the first island’s stele; entering a native environment clearly reports that it is not ready.

Steles are `GEB_NATIVE`; beyond the gates are real ARC-AGI-3 environments labeled `UNVERIFIED / LOCAL_PRACTICE`. This expedition currently supports human play, without automatic model control. It does not present original steles as official ARC-AGI-1/2 tasks.

Endpoints: `POST /api/v1/arc3/trials` creates an independent expedition and returns credentials; `POST /api/v1/arc3/journeys/{id}/corridor` enters or restores the map; `POST .../corridor/actions` accepts `observation_seq` and `move / interact / submit / leave` actions. Main-story snapshots and homecoming still use the journey endpoints below. Existing main-story runs retain previously earned native beacons and open bridges when entering the map for the first time.

## Main story: The Lost Route (ARC integration)

“Main story · The Lost Route” on the home screen and quest panel connects the Guild, Rune Ruins, and Unknown Labyrinth:

1. Complete the Guild’s opening chapter and restart its portal. Eileen discovers that the expedition team is still missing and asks you to restore the old route.
2. Visit the Rune Ruins, complete three original grid trials, and activate the regional portal. Choose “Give the rubbings to Eileen” in the story journal; the server verifies the complete expedition record and credentials.
3. Enter the Corridor of Other Laws and open the lens at the “Echo Gate,” “Refraction Courtyard,” and “Homecoming Core” in order, observing and recording changes through actual actions. Steles are optional exercises. Completing at least one native level at each node restores one beacon and unlocks the next route segment. These three names and commissions are GEB narrative, not official environment names or walkthroughs.
4. With all three beacons restored, follow the wooden bridges back to camp, approach the “Homecoming Bell,” and ring it to receive the Homeward Emblem. The emblem is stored in the story journal and adds no benchmark score.

Static grids ask you to reconstruct records from existing examples; interactive environments ask you to test rules through actions in an unknown world. Story objectives and full native completion are displayed separately. Native actions, frames, judgments, and budgets remain consistent. Evidence of the first level checkpoint is saved in the ARC run transaction; RESET, ending exploration, and refreshing do not revoke restored beacons. Story state is derived from server storage. The browser stores only access credentials and a pointer to the current story. Replays grant no progress, and free practice or other Guild saves do not count toward the current route.

“Expedition Map → Unknown Labyrinth → Guild Practice · Free Exploration” lists every installed public environment, with the count shown at the region entrance. Without ARC configured, the Guild and ruins remain playable, and the corridor supports walking and reading steles; the story clearly stops before entering a native environment. Existing Guild saves can join the story through “Continue last expedition.” Earlier free ARC runs remain replayable but do not retroactively grant beacons. The story uses three fixed environments: `ls20-9607627b`, `ft09-0d8bbf25`, and `vc33-5430563c`; additional environments are available for free exploration. The official SDK / engine provides the frames, available actions, level completion, and failure states. Arrow keys map to ACTION1–4, Space to ACTION5, clicks to ACTION6, and Z to ACTION7; the interface only displays actions allowed by the current environment.

First installation (macOS / Linux; requires network access):

```sh
npm run setup:arc3
npm run build
npm run dev
```

The setup script creates an independent Python 3.12 runtime, SDK, and dependencies inside `data/arc3/`, without changing system Python. The SDK is pinned to `arc-agi==0.9.10` and the engine to `arcengine==0.9.3`; all Python dependencies are listed in `scripts/arc3/requirements.txt`. The script discovers environments in the official public catalog, saves file SHA-256 hashes and initial frames, and verifies offline loading one by one. Rerunning checks existing files and adds newly discovered versions without silently replacing locked environments. Downloads require access to the official service. Catalog or installation failures are reported explicitly, and existing usable environments are retained.

After installation, the game runs in `OFFLINE` mode and needs no ARC API key or model key. It supports keyboard, mouse, touch, native RESET, resume after refresh, step-by-step replay, and JSON export. Each run defaults to a maximum of 500 actions, including resets; the API accepts 10–1000. Native WIN ends the run, while GAME_OVER allows retrying with native RESET. Resetting does not clear the cumulative action count.

This integration provides **human play and a unified action API**. Automatic control by a configured model has not yet been connected to the Unknown Labyrinth. The original RPG model entry still uses its existing rules and endpoints. These are retryable public-environment practice runs labeled `UNVERIFIED / LOCAL_PRACTICE`; no official leaderboard score is calculated or uploaded.

Runs and credentials are stored locally in `arc3.sqlite`; native frames and action records form a SHA-256 chain. After restarting, the Worker reconstructs state from the pinned environment version, seed, and saved actions, then checks the reconstructed frame before executing the next step. Environment or SDK version changes, Worker errors, and stale actions are never recorded as successful operations. The Python subprocess clears environment variables, limits requests/responses, and enforces execution timeouts. It only loads locked official environment files and does not accept user code. This is a process boundary, **not an OS-level code sandbox**.

The runtime and downloaded environments in `data/arc3/`, along with `arc3.sqlite`, are not committed to Git. Set `GEB_ARC3_DIR` to use another runtime directory. The Guild and existing static tasks remain available when environments are not installed.

API:

Story endpoints use the Guild session’s `Authorization: Bearer <token>`:

- `GET /api/v1/arc3/journeys/{guild_run_id}`: story phase, node locks, beacon evidence, full completion, corridor map, and emblem.
- `POST .../{guild_run_id}/runes`: `{"run_id":"rune-ruins-run-id","token":"matching-session-token"}`; only accepts a completed original ARC12 Adventure.
- `POST .../{guild_run_id}/debrief`: calibrates after all three beacons are restored; repeated submissions do not duplicate rewards.
- `POST .../{id}/field-notes`: `{"run_id":"native-run-id","seq":1,"note":"optional hypothesis"}`; accepts only committed non-RESET actions from this journey and returns a story snapshot with a `field_notes` summary. `GET` on the same path returns `{notes}` with each negative’s final native `before/after` frames. Both use journey credentials.
- Add `journey_id` and use Guild credentials when creating a story ARC run; the server verifies that node’s prerequisites. The returned ARC credentials are used for later actions and replay and are excluded from public records.

Light-catching endpoint: `POST /api/v1/arc3/journeys/{id}/echo-hunt` uses journey credentials and supports `{"type":"predict","run_id":"...","observation_seq":0,"x":32,"y":40,"expectation":"change"}`, `{"type":"cancel"}`, and `{"type":"name","name":"Xiaoman"}`. Coordinates must be multiples of 8 from 0 to 56. Predictions apply only to the next step of the current run; busy, stale, cross-journey, and terminal-state requests are rejected. Resolution and native frames are committed in one database transaction; failed requests produce no rewards. RESET and ending exploration withdraw pending predictions, and replays never resolve them. The snapshot’s `echo_hunt` stores the three slots, streak performance, last result, and companion name. Naming becomes available only after awakening.

The letter story reuses `POST /api/v1/arc3/journeys/{id}/echo-hunt`: `voyage_start` accepts `route: "steady" | "return"` and the current `run_id / observation_seq / x / y`; `voyage_cancel` accepts the current voyage’s `attempts` and cancels that plan, clearing both beats’ progress (stale voyages return 409); `voyage_end` accepts `ending: "harbor" | "faraway"`. Only this journey’s run on the first island is accepted, and the two consecutive steps are automatically evaluated in the native save transaction. RESET, ending the run, or a mismatch interrupts the plan. A matching final step takes precedence over a native terminal state. To choose an ending, the player must be within one tile of the first island’s shore at `(4,9)` and must not be studying a stele. Repeating the same ending is idempotent; switching to the other ending is not allowed. Older saves automatically receive a not-started state, and only actual actions consume native budget.

Native environment endpoints:

- `GET /api/v1/arc3/environments`: public catalog, initial frames, and readiness status.
- `POST /api/v1/arc3/runs`: `{"game_id":"ls20-9607627b","seed":0,"max_actions":500}`; returns `token` and public `run`.
- `GET /api/v1/arc3/runs/{id}`: restore the current frame using `Authorization: Bearer <token>`.
- `POST /api/v1/arc3/runs/{id}/actions`: same credentials plus `Idempotency-Key`; body: `{"observation_seq":0,"action":{"name":"ACTION4"}}`. For clicks, use `{"name":"ACTION6","x":10,"y":20}`, with coordinates from 0 to 63.
- `POST /api/v1/arc3/runs/{id}/finish`: end the current exploration. `GET .../{id}/replay` returns native frames, actions, and version evidence. Both require credentials.

Offline integration tests with real environments:

```sh
data/arc3/venv/bin/python scripts/arc3/test_worker.py
npm run test:e2e -- tests/end-to-end/arcade.spec.js tests/end-to-end/journey.spec.js tests/end-to-end/corridor.spec.js tests/end-to-end/fieldwork.spec.js tests/end-to-end/echo-hunt.spec.js tests/end-to-end/voyage.spec.js
```

Native ARC browser tests run only when official environments are installed and are explicitly skipped otherwise. Story prerequisites, credential checks, and interface tests do not depend on installation. Rust tests separately cover unlocking, checkpoint retention after reset, save compatibility, and reward state. Tests cover initial loading and actions for every installed environment and the story flow; they do not claim to have solved every game level.

Upstream: [Official Toolkit](https://github.com/arcprize/ARC-AGI), [ARC-AGI-3](https://arcprize.org/arc-agi/3). Original environments stay on the user’s machine; this repository does not redistribute their source code.

## Real source tasks

Prepare all publicly available tasks for the project’s benchmarks, retaining source versions, splits, and verification records:

```sh
npm run setup:benchmarks
npm run dev
```

Use “Expedition Map → All Source Tasks” or a region’s “Source Task Catalog” to search by benchmark, split, and prompt. Pages contain 24 tasks, with pagination across the full catalog. Tasks with local verification can be started as human or model challenges. Tasks requiring isolated environments provide readable prompts and public context. MATH uses conservative final-answer text matching and does not claim to verify mathematical equivalence.

Data stays in local `data/` and is not committed to Git; restart the service after importing to load it. The download script reports the actual number imported from each source, inaccessible data, and reasons in `data/benchmark-import-report.json`. Restricted data such as GAIA must be imported separately using existing access rights. Task loading and CLI import no longer silently truncate at 10,000 tasks. The original `fetch-sample-data.py --verify` remains available for a quick engineering check using five small samples. See [Static Task Documentation](docs/STATIC_TASKS.md) for complete formats, protocol differences, sources, and commands.

## How to play

The game supports English and Simplified Chinese and opens in English by default. Use the 中文 / English buttons on the home page to switch; your browser remembers the choice throughout the game. Switching languages reloads the interface. Saved runs remain available and can be resumed afterward.

- **Start an adventure**: move with WASD / arrow keys and interact with E / Space; click an NPC to walk toward them automatically. Mobile has direction and interaction buttons.
- Talk to the Guild mentor, finish the supply arithmetic, mirror grid, and dependency switch challenges, then return to the northern portal to complete the chapter.
- **Watch an Agent**: uses the free local rule-based baseline by default. Pause, resume, step, and speed controls are available. A human can take over at checkpoints outside challenges.
- **Expedition Map**: choose one of ten regions to begin an independent run. Each region has its own terrain and a three-stage quest chain; later mechanisms unlock after prerequisite trials. Click a quest entry to walk toward its target. Starting a new expedition ends the current active run while preserving its record.
- **Continue last expedition**: restore the map, challenge, progress, and budgets after a refresh. Resuming an Agent does not automatically start model calls.
- **Run History**: search runs, view read-only replays, or export JSON. Replays support pausing, stepping, and changing speed.
- Adventure allows retries, leaving challenges, and three hints across the entire run. Challenge permits only three submissions across the entire run, with no hints or challenge resets. Three-stage expeditions therefore require passing each stage on its first submission. Each stage awards 100 XP / 25 coins; the portal adds 150 XP / 50 coins.

The local rule-based Agent uses the public Observation / Action interfaces and preset strategies. It is a demonstration baseline for fixed original tasks, not evidence of general model problem-solving ability. Human and Agent actions use the same Rust state machine and validators.

New regional expeditions use map version `0.3.0`. Maps, quest order, and native task definitions persist with the session. Saves from before the upgrade keep their original maps and single-stage flow; the opening chapter and imported source tasks retain their existing layouts. Results and replays record the actual map version used by the run.

## Connecting a model

No model service is needed to play. You can optionally connect a compatible service supporting `/chat/completions`, JSON output, and `usage.prompt_tokens / completion_tokens`.

Use [.env.example](.env.example) as a reference and set environment variables in the terminal that runs the backend:

```sh
export GEB_MODEL_BASE_URL='https://your-provider.example/v1'
export GEB_MODEL_API_KEY='your-key'
export GEB_MODEL_ID='your-model-version'
export GEB_MODEL_INPUT_USD_PER_MILLION='2.00'
export GEB_MODEL_OUTPUT_USD_PER_MILLION='8.00'
cargo run -p geb-server
```

The rates above are configuration examples; enter your provider’s actual rates. The application does not automatically read `.env`, and the frontend neither accepts nor stores model keys. The connector supports HTTPS and also permits HTTP for local inference services at `localhost` / `127.0.0.1`.

Select the server-configured model in Agent settings. Each call sends the public observation, and the model returns only action JSON. Calls time out after 45 seconds. Before a request starts, a conservative cost ceiling is reserved. Reported costs are calculated from the provider’s token counts and configured rates; they are not billing receipts. If the connection fails or usage cannot be obtained reliably, the reservation remains. Invalid model actions still retain their known token usage and cost. The model identifier, rate fingerprint, and prompt hash are stored in the run record.

Canceling or pausing prevents an old action that is still returning from changing the world. A model request already sent may still execute and incur charges at the provider; when it returns, its cost and rejection event are recorded. Cost limits cannot withdraw external requests that have already been sent.

The Agent loop is currently driven by the browser. Closing the page stops new calls, while the server’s time budget keeps running. There is no background task queue or automatic resumption of calls.

## Project structure

```text
apps/web/              TypeScript, Canvas pixel rendering, input, and interface
apps/server/           Axum REST / WebSocket, credentials, budgets, SQLite sessions
apps/cli/              Headless runs and GSM8K / ARC / Bundle imports
apps/worker/           Independent process for fixed static validators
crates/geb-protocol/   Versioned Observation / Action / Replay data structures
crates/geb-core/       State machine for collisions, distance, quests, budgets, rewards, and control
crates/geb-challenge/  Challenge lifecycle and original validators
crates/geb-agent/      Rule-based baseline and model connector using public observations
crates/geb-eval/       Separate representations of game rewards and task results
crates/geb-replay/     SQLite transactions, event storage, and SHA-256 chains
crates/geb-runner/     Task catalog, provenance schema, importers, and Worker client
packs/                Metadata, original exercises, and official dependencies for ten packs
worlds/guild/         Opening chapter / source-task camp tile map
worlds/regions.json   16 × 12 terrain and stations for ten regions
packs/expeditions.json Original task definitions for twenty later stages
scripts/              Isolated local QA service startup scripts
tests/end-to-end/      Browser flows, API tests, and model connector contract tests
```

Maps and characters are original Canvas assets drawn in code, with no external image or font dependencies. The ten regions currently share the Guild camp map template; the specification’s per-region tutorial, challenge, and boss rooms have not yet been built. Random seeds are stored in run configurations, but current original tasks and maps are fixed content and do not generate new tasks from the seed.

## API

Catalog endpoints: `GET /api/v1/worlds`, `GET /api/v1/benchmarks`, `GET /api/v1/tasks`, and `GET /api/v1/health`.

Create a session:

```http
POST /api/v1/sessions
Content-Type: application/json

{"actor":"human","world":"guild","mode":"adventure","seed":42,"max_actions":200}
```

Returns `run_id`, a session `token`, and the initial `observation`. All subsequent reads and writes for that session require `Authorization: Bearer <token>`.

```http
POST /api/v1/sessions/<id>/actions
Content-Type: application/json
Authorization: Bearer <token>
Idempotency-Key: unique-action-key

{"observation_seq":0,"action":{"type":"move","params":{"dx":0,"dy":-1}}}
```

Retrying an `Idempotency-Key` returns the original response; reusing it for a different action is rejected. Stale observations return 409, invalid actions return 422, and budget/resource limits return 429. Rejected player actions do not change world state.

| Endpoint | Purpose |
| --- | --- |
| `GET /sessions/<id>/observation` | Public observation, with no hidden answers |
| `POST /sessions/<id>/actions` | Human action; requires observation sequence and idempotency key |
| `POST /sessions/<id>/agent-step` | One Agent decision and action |
| `POST /sessions/<id>/pause`, `resume`, `cancel` | Session control |
| `POST /sessions/<id>/takeover` | Take over at a checkpoint; records assisted status |
| `GET /sessions/<id>/results` | Metrics, costs, provenance, and evidence references |
| `GET /sessions/<id>/replay` | Configuration and ordered events; verifies the hash chain when reading |
| `GET /runs` | Local run catalog, without tokens or answers |

All table paths start with `/api/v1`. The WebSocket endpoint is `/api/v1/sessions/<id>/stream`; send `{"token":"...","last_seq":12}` within five seconds of connecting. The server sends missed frames with sequences greater than `last_seq` and streams future updates. Credentials are not included in the URL.

## Validation

```sh
cargo test --workspace
npm run test:web
npm run build
npx playwright install chromium
npm run test:e2e
```

End-to-end tests automatically start an independent game service on port `3100` and a model protocol simulator on port `3101`, using a temporary SQLite directory that is cleaned up afterward. They do not read production model keys or call paid services. To use an existing Chromium installation, set `GEB_CHROMIUM=/absolute/path/to/chromium`.

Tests cover keyboard/mouse completion of the opening chapter, 390px touch completion, automatic Agent completion, success/failure paths for ten original adapters, 100 deterministic resets, equivalent human/Agent completion across ten regions, sequential locks, budgets shared across three stages, save restoration across stages, state atomicity, budgets, invalid tools, session credentials, idempotency, WebSocket reconnection, replay integrity, refresh restoration, model cost limits, invalid model output and concurrent cancellation, plus real Worker protocol validation, timeout cleanup, imported task completion, ARC multi-grid editing, and evidence redaction. Screenshots are written to the Git-ignored `test-results/` directory.

Run the opening chapter or a region without a GUI:

```sh
cargo run -p geb-cli
cargo run -p geb-cli -- bfcl
```

## Specification progress and remaining work

| Specification area | Current status |
| --- | --- |
| M1 · Playable Core | Opening chapter completable; Rust evaluates collisions, interactions, and rewards; maps, NPC dialogue, challenges, inventory, and results available |
| M2 · Agent Runtime | Rule-based baseline completes the game; model connections, budgets, and error billing tested with a simulated service; completion by a real model not yet verified |
| Ten themed regions | Ten distinct terrains, thirty original trials, sequential unlocking, and quest navigation; human/rule-based Agent completion and mobile behavior verified |
| M3 · Static / Grid | Full public-task downloads and paginated catalog; GSM8K / MATH / ARC local verification, map challenges, and evidence integrated; real source tasks requiring specialized environments are readable, restricted-source gaps are reported; all local verification is UNVERIFIED |
| M4 · External environments | ARC-AGI-3 integrated with the official SDK and three real offline environments; isolated desktop, code, and browser Runners still missing; AC-05 / AC-06 not yet met |
| M5 · Release Hardening | Local authentication, persistence, replay, and mobile tests available; cloud multitenancy, resource queues, sandboxed execution, and operational governance not implemented |
| Extensibility | Existing validator types accept additional data definitions; entirely new task semantics still require a new Rust validator and corresponding UI |

Reaching the original v1.0 specification still requires completing data and native verification protocols for the remaining packs; deploying and connecting isolated environments such as OSWorld / WebArena / SWE-bench / LiveCodeBench; adding real-sample tests and evidence collection; and expanding regional stories and official evaluation configurations.

The backend listens only on `127.0.0.1` by default and is designed as a single-user local tool. The browser stores local session credentials. Clearing site storage leaves server history intact, but that browser can no longer read private replays of old sessions. The database contains verification answers and session credentials and is not offered as a public download. The event hash chain detects log corruption; it is not an independently issued official evaluation certificate.

This iteration’s gameplay design draws on the idea of turning themes into actions and consequences in [GameAnything’s gameplay flow](https://github.com/AetherLabsAI/GameAnything/blob/main/skills/gameanything/references/gameplay-flow.md) and [PhD example](https://github.com/AetherLabsAI/GameAnything/blob/main/docs/examples/phd_zh.md). GEB’s implementation and visuals are original; neither its runner nor commercial game assets are included. Automated tests verify state, input, and evidence consistency. Whether players want to retry, understand their goals, and keep exploring after completion still needs feedback from human playtesting.
