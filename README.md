# GEB · Game for Every Benchmark

**English** | [简体中文](README.zh-CN.md)

**[Play the browser game](https://alien-intelligence42.github.io/geb/)** — use the **中文 / English** buttons at the top of the farm homepage to switch languages. This is the only language selector; all other screens use your choice. English is the default, and the browser remembers your choice. Switching reloads the interface while preserving saved progress.

If a previously opened deployment still shows the old interface, open the game once while online, close **all game tabs**, then reopen it so the offline cache can activate the update. Keep the site data: it contains your saves.

**Browser-local edition:** `npm run build:browser` produces a `dist/` directory ready for static hosting. Thirty built-in requests across ten cottages run in your browser, with automatic saves and backup export/import; no game server is needed. See the [browser edition guide](docs/browser.md) for building, offline caching, and validation.

**Start a new game:** choose **New game** on the farm homepage and optionally name the new save. Each save has its own progress, coins, inventory, decorations, and workbench drafts. Your previous save stays available under **Save files**, where you can switch back at any time. Existing browser progress is kept as the first save automatically. Language and audio preferences apply across saves. Export and import act only on the currently selected save; importing a backup replaces that save’s progress while leaving other saves intact.

A **locally playable v0.4 implementation** of the [GEB v1.0 specification](GEB_v1_Game_Specification.html): an authoritative Rust game core, browser Canvas 2D pixel farm exploration, Human / Agent / Replay modes, ten benchmark regions with three levels each using that benchmark's actual interaction patterns and evaluation rules, and real local ARC-AGI-3 interactive environments.

The opening chapter and all ten benchmark regions are playable, and public source tasks from the supported benchmarks can be imported in bulk. Regional levels fall into two categories: GSM8K, MATH, ARC-AGI-1/2, and BFCL use public source tasks with local ports of official scoring rules, labeled `UNVERIFIED`; the official environments for SWE-bench, LiveCodeBench, WebArena, OSWorld, GAIA, and ARC-AGI-3 cannot be distributed with this repository, so their levels use GEB-original tasks under the same interaction protocols and evaluation rules, labeled `GEB_NATIVE`. **Neither category produces official scores, and this is not v1.0 with completed official benchmark integrations**: official Docker images, desktop virtual machines, website clusters, and private test sets are not yet connected.

## Getting started

Requires Node.js 22+, npm, and stable Rust (locally tested with 1.99.1; the first installation downloads dependencies). The SWE-bench and LiveCodeBench regions run code and also require Python 3.8+ (`python3` on `PATH`, or specified with `GEB_PYTHON`); the other eight regions work without Python. Run from the project root:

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

## Among the Fields: a 2D benchmark farm

The home screen opens directly onto an original top-down pixel farm with bright spring grass, golden dirt paths, tiled cottages, fields, fruit trees, and a pond. The camera follows the character closely by default, with at least 2× pixel scaling on desktop; use “Full map” to see the whole farm. Each of the ten benchmarks has its own place to explore. Click a building to walk along a passable route, then press E at the door to enter; walk to the south exit inside and press E again to return to the farm. You can also walk with **WASD / arrow keys**, press **E** outside a location to enter, and choose “Chat” to read a resident's request. Mobile provides on-screen direction buttons.

The outdoor scene gains depth from clusters of tree canopies, varied grass density, and staggered roof tiles. Window frames, stone steps, and the well share warm lighting and grounding shadows. Interiors use continuous wall paneling, wide floorboards or stone slabs, sunlight by the windows, and furniture with visible depth; each location retains its own materials and displays. Paper and wooden-frame interfaces use thinner outlines. During ordinary human adventures, only essential location information remains visible, while Replay and Agent modes still show their mode labels.

Walking uses continuous foot coordinates, allowing stops between tiles, normalized diagonal movement, and sliding along obstacles. On the farm, players can walk only on dirt paths and doorways; lawns, fields, and solid objects are impassable. Keyboard, touch, and click-to-walk share the same full-footprint collision checks. Old saves on grass move to the nearest safe path while preserving visit records. Manual walking and automatic pathfinding use the same farm speed. The protagonist has compact proportions of roughly 18×34 native pixels, short chestnut hair, a work outfit with a diagonal shoulder strap, and ankle boots, with eight walking phases in each of four directions. Forward and backward walking alternate the supporting foot, trouser-leg overlap, slight heel lifts, and opposing arm swings; the head moves by only one pixel. Sideways poses lean forward slightly. Cached sprite frames are shared by the farm and interiors, and animation advances with actual distance traveled, stopping when the player hits a wall or releases movement. Facing follows actual movement, keeps the main direction while walking diagonally, and turns with the actual slide along obstacles. State synchronization while idle does not change facing. The ten residents use similar proportions, distinctive hairstyles and work props, and only a subtle idle blink. Rust validates regional movement direction and short input intervals, saving exact positions with the existing session. Old saves and the Agent's tile-by-tile actions remain compatible.

Large permanent nameplates are hidden by default. Approaching, hovering, or focusing a target shows only a short name and E prompt above it; “Full map” temporarily reveals all farm location names. Long instructions have been removed from the paths. Ten residents with distinct hair, clothes, and belongings stand by their doors. Chickens walk and peck, sparrows occasionally land, and windmill blades turn in the breeze. Reduced-motion preferences make these animations still.

The central noticeboard and top-right journal offer four community projects: reopening the general store stall, reviving the garden, restoring irrigation, and preparing a spring gathering. The first needs only the first GSM8K request; the others combine contributions from different places and can be tackled in any order. Each of the ten places has a resident, a purpose, and three thank-you gifts. After a real workbench evaluation succeeds, goods, patterns, tools, or lights appear at that location. Once all required contributions are collected, choose “Build together” in the journal to add the corresponding farm decorations. Source-task wording and evaluation stay unchanged. Public source tasks are explicitly presented as sample orders or exercises offered by residents, rather than rewritten as fictional live business.

Farm position and visited places save automatically in the current browser. Visits record exploration only; they do not count as benchmark completion. Building contributions are revalidated through server sessions for which the browser holds credentials, and deduplicated by location and level. Visits, failed attempts, and replay playback do not create contributions. Normal Human and Agent adventure completions can both help the village, but building records are not official evaluation scores. Only project choices and decoration placement are stored locally; after a reload, completion evidence is restored from sessions owned by the current browser.

The first successful completion of each regional request automatically awards **25 farm coins, 100 XP, and a special thank-you gift**. The result screen shows the item, reward amounts, and its use. Rewards enter the inventory immediately and are not lost when the result screen closes. The coin button at the top right of the farm opens the permanent inventory: all thirty gifts have their own pixel objects, and first-level gifts support the existing community projects. Coins buy a spring flower box (25), shaded bench (75), and warm streetlamp (150) beside the well. Purchases are placed immediately and can be put away or placed again for free; “Take a look” locates them in the scene. Items and income are reconstructed from verified, unique completion records and accumulate across cottages. Old saves are restored automatically; repeating a level in another run, answering incorrectly, or viewing replays does not grant another first-completion reward. Purchase and placement choices stay in the local browser, with the balance revalidated after reload. The farm's first-completion wallet is separate from coins and experience within an individual expedition; neither affects benchmark evaluation.

Press E at a door to enter directly, or choose “Chat” to learn what helping will earn. “Go inside and help” accepts the request and guides you along a passable route to the current workbench; press E on arrival to begin. Direction keys interrupt guidance, and “Explore first” lets you wander freely. The current building objective points directly to a resident whose contribution is still missing, with one click to travel there. Buildings, workbenches, and exits all use “click to approach, then press E to act”; holding E does not trigger repeated actions. Mobile action buttons change with your position to “Enter,” “Open the workbench,” or “Leave.” Completing a building project briefly shows the changed location without moving the player's actual position.

Regional interiors also use 2D pixel rendering. Players, task stations, and blocked terrain correspond to the existing authoritative Rust map. The ten locations have distinct buildings and scenes: general store, observatory, garden, crystal ruins, repair workshop, windmill workshop, tool barn, market, glass greenhouse, and library. Indoor task stations are actual fixtures such as account desks, telescopes, repair benches, and tool racks. Former indoor pond tiles appear as displays or equipment while keeping the same movement rules.

“Leave task” at the top of a workbench, or Esc, closes the current task and restores walking. Returning to the same station resumes its operations, attempts, and hint state without resetting the evaluation budget. Leaving waits for any saves or runs already in progress. Unsubmitted workbench text, webpage inputs, and ARC drawings are stored per run in the current browser tab and survive reloads. In each region, walk to the south exit and press E to return to the farm, or use “Return to farm” at the top of the workbench. Returning pauses the run; switching locations keeps the original session. After finishing a request, choose “Bring back to the farm,” or “Continue requests” to walk automatically to the next workbench.

The game fits into a single browser screen, keeping the map and controls visible. Tabs switch between requests, records, and the operator. Long records and prompts scroll inside their own panels, without scrolling the page itself. Workbenches present tasks on paper pages and wooden desks, while code editors and simulated applications retain their own work surfaces; real task content takes priority. On narrow screens, “Task and clues” appears first. Choose “Start working” to switch to the workbench; the selected tab is remembered when you return, and the top exit and bottom controls stay visible.

The “Task guide” supports source-task search, and “Adventure records” offers replay and export. The ARC-AGI-3 location also provides an entry to installed real environments. The farm and regular regions require neither WebGL nor downloaded art assets. All pixel scenes and characters are drawn locally on Canvas; no Stardew Valley game assets are used.

Validation: `npm run build`; `node --test tests/unit/farm-progress.test.mjs`; `npm run test:e2e -- tests/end-to-end/farm.spec.js tests/end-to-end/pixel-walking.spec.js tests/end-to-end/farm-projects.spec.js`. Tests cover navigation to all ten places, keyboard and mobile input, real task evaluation, project placement and deduplication, continuing across locations, replay, and reload recovery.

Task-exit and single-screen regression checks: `cargo test -p geb-core --test task_exit`; `npm run test:e2e -- tests/end-to-end/task-exit-layout.spec.js tests/end-to-end/bench-exit-queue.spec.js tests/end-to-end/arc-exit-draft.spec.js`. These cover exact recovery after leaving a task, exiting while operations are queued, draft isolation between runs, and desktop/mobile/landscape layouts.

## Legacy lakeside prologue prototype (compatibility retained)

The following lake area and old expedition story remain available for existing saves, but no longer serve as the home-screen entry. Their separate 3D renderer and API have not been removed.

The old “Enter Mist Harbor” entry starts an exploration in which you repair lights, drive a boat, and tow a vessel home directly in a 3D scene, without installing ARC or configuring a model. After returning, inspect the rescued boat at the dock, then actively track its signal to reach the native ARC-AGI-3 echo stations. Existing story saves can still enter the lake. The current home screen uses “Echo Mine” for ARC-AGI-3 and the “Guild Cottage” for the opening guild chapter.

The ferry light has gone out. Follow the path north of camp to the searchlight, approach it, and press **E** to switch on the power. Follow the visible beam to three mirrors. Each mirror has a bright reflective face and a dark back that absorbs light; **Q / E** turns it in either direction, with nearby rotation buttons available on touchscreens. Clicking a device approaches and faces it; only Q / E or the explicit power and mirror-turn buttons operate it. If the beam points the wrong way or hits a dark back, you can observe why and try again, without an answer box, countdown, or failure penalty.

The Rust server calculates the light source, mirror normals, and reflection segments; the client renders the same path. Sending light into the receiver for the first time lights the ferry lamp and opens the viewing platform west of it. Turning a mirror away or switching off the source actually extinguishes the lamp, while the unlocked platform remains open. Mirror angles, power, position, and repair records save with the expedition, and old saves receive initial optical-device state automatically. This original activity awards no ARC beacons, stele answers, or native bridge progress.

The lake fills the browser window by default, without scrolling or first enabling fullscreen. Only the top objective/menu and current action at the bottom remain on screen. Mobile movement buttons stay within the viewport; when driving, they clearly show left rudder, right rudder, slow down, and throttle, with continuous operation while held. Only short bearing markers appear in the scene. Approaching an optical device removes its waypoint marker so you can use its power or mirror-turn controls directly. Sailing bearings indicate the destination, not a route around rocks; players still choose mirror angles and channels themselves.

Expand “Hint” when you need details. Near targets that require slowing down, only a one-line speed reminder appears. Sound, view, manual, camp exploration, radio records, and save-and-leave are collected in the menu. Ordinary messages do not remain over the scene; failed operations display a direct notice. The menu and full chart commit the final movement interval and pause the game; held input from before the pause does not resume when they close. Esc releases the mouse and opens the same menu, and opening it in fullscreen keeps fullscreen active. Camp content and expanded observation tools can be scrolled.

The lake uses locally bundled photographic materials from Poly Haven: concrete, leaf-covered soil, old wood, painted metal, and rock each have color, normal, and roughness maps. One photographed overcast HDR supplies the sky, ambient light, and water reflections. Resources use 1K resolution and real scan dimensions, with textures reused when the scene rebuilds; playing does not contact asset websites. Sources, authors, CC0 licenses, and file checksums are listed in the [asset records](apps/web/public/assets/lake/CREDITS.md).

The distant shore has irregular headlands, ridges, and tree groups of varying density. Camp retains walkable worn paths and transitions into wet banks. Mossy gray rock surfaces keep their actual collision boundaries visible; the helm wheel and boat-speed gauge respond to server-recorded steering and speed.

Grass/soil and stone footsteps use Fantozzi's CC0 field recordings, organized through OhMyGame's wetland birdwatching example. The six local samples total about 49 KB; see [audio sources](apps/web/public/assets/lake/audio/CREDITS.md). They load and decode only after the player explicitly enables sound. Synthesized feedback remains while loading, and sounds stop immediately when audio is disabled or the scene is left.

The opening initially shows only the immediate light-path objective. Stage buttons on the quest bar choose between the original homeward voyage and native benchmark routes. This changes navigation only, without granting beacons or changing evaluation results; the choice saves per journey. “Camp and beyond” expands gardening, the paper-boat letter, the light spirit, and the camp journal, remembering that preference. Mirror mechanisms, power, and lamp feedback can be enabled through “Sound” at the top right. WASD / arrow keys support held movement, stopping on release, lost focus, opening a panel, or pausing. Lake walking is continuous in any direction, with body collisions against shore edges, mirror stands, and other objects, plus sliding along their edges. Left/right mouse drags and touch drags look around; a short tap on a target approaches it. Clicking a mirror does not rotate it: use Q / E or an explicit turn button. The browser predicts the camera immediately while Rust validates direction inputs with capped durations one by one. Stopping or interacting first saves the final walking interval. The guild retains its original tile-by-tile movement.

Once the light is repaired, the boat at the western dock can be driven. **W** applies throttle, **S** reverses or slows, and **A / D** steers; releasing throttle leaves momentum, and looking around with the mouse does not turn the bow. A powerless survey boat waits in the northwest rocky bay. Approach, slow down, and press **E** to attach a towline; return to the dock, slow again, and press **E** to moor. Yellow buoys mark a shorter route between rocks, while the broad eastern water has a stronger cross-current. Towing affects steering and speed; the line, both boats, and shallows participate in the server simulation. You can release the line, go around an obstacle, and reconnect if needed. There is no countdown, health bar, or failure reset.

After returning, the survey boat is physically moored at the dock, and the chart saves the actual outward and return tracks. Leaving mid-voyage also saves position, heading, momentum, and towing state; reopening resumes from that position. Boats accept only duration-capped throttle/rudder inputs, never client coordinates or completion flags. Neither light repairs nor the rescue increase native benchmark progress. Mooring preserves the homecoming view and objective; “Track the echo signal” explicitly directs you to the first echo station. Completing an actual level in a native environment grants a beacon, reconnects its wooden bridge, and guides you to the next island. The lens always shows ARC-AGI-3 identification, environment ID, actual levels, and action counts. Paper-boat and light-catching activities are optional tools by default; active mini-games can be continued or canceled. Native actions keep the board and input position stable, playing frames in the order responses arrive. Only one new explicit operation is buffered; operating-system key repeats do not dispatch repeated actions. Lost focus, errors, level changes, or a recovered beacon clear pending input. The first beacon recovery provides a clear handoff in the objective area, while native level completions remain separately displayed.

At unlocked echo stations, the lens shows the environment's real public initial frame, or the latest native save frame from this journey after you have played. Previews only read public environments or the player's own records and do not execute actions. Locked stations remain closed.

Returning to the lake gives connected devices and bridgehead lamps a brief response; existing saves do not repeat the celebration. The three echo stations distinguish locked, awaiting reception, and beacon-connected states. Bridge rails only line impassable edges, leaving real entrances open. “Routes and revisits” in the mission menu can track any unlocked station so you can follow actual paths back and continue its native save. Reloading keeps the selected station.

Automatic approach follows real paths, with the camera gently turning forward. After dragging to look around, the player keeps control of the view. Direction keys immediately take over, and “Stop” on the quest bar ends automatic approach at any time. A distant click only approaches a device; operating it requires another explicit action once nearby. E, the pointed-at target, and the action bar use the same target, with operation status shown while awaiting a response.

Native challenges use a single-screen stage by default: a large frame beside the controls on desktop, or a complete square frame and directional pad on mobile. Hold V or “Hold to view the previous step” to compare the real preceding frame; releasing it immediately restores the current frame without spending a native action. Persistent comparison, the journal, step-by-step replay, and mini-games are grouped under “Observation and records.” Click-based environments briefly mark the actual click position, preserving all native pixels and replay content.

Browser validation: `npm run test:e2e -- tests/end-to-end/lake-experience.spec.js tests/end-to-end/native-stage.spec.js tests/end-to-end/benchmark-route.spec.js tests/end-to-end/native-feedback.spec.js tests/end-to-end/look-input.spec.js tests/end-to-end/hud-layout.spec.js tests/end-to-end/optics.spec.js tests/end-to-end/continuous-motion.spec.js tests/end-to-end/ferry.spec.js`. Coverage includes native first-level completion and real bridge restoration, mission switching, native save recovery, canceling entry during delayed gate responses, mobile portrait/landscape layouts, slow drags and accidental mirror clicks, continuous walking, saved light paths, and persistent sailing state.

## Ten benchmark level sets

Each region in the “Expedition Map” represents a benchmark. Approach a station and open its **level workbench**: the left side contains the requester's original wording (the benchmark's task input), evaluation rules, action space, and provenance; the middle contains that benchmark's working interface. Every click, call, or run on the workbench is a game action through the same Rust core, counted in the action budget, event log, and replay. Humans and Agents use exactly the same action interface. The three levels progress through the benchmark's own difficulty scale, and the completion card reports its own metrics, such as `FAIL_TO_PASS 2/2 · PASS_TO_PASS 15/15`.

| Region | How the levels work | Evaluation | Content |
| --- | --- | --- | --- |
| GSM8K | Read a word problem, calculate step by step in a ledger (corresponding to the dataset's `<<expression=result>>` annotations), and submit the final number | Upstream `#### ` number extraction followed by character-for-character comparison | Public test tasks |
| MATH | Read a LaTeX problem and submit a LaTeX answer with a preview | hendrycks/math `is_equiv` string normalization; not symbolic equivalence | Public tasks, Level 1 / 3 / 5 |
| ARC-AGI-1 / 2 | Inspect example pairs and draw test outputs, with adjustable dimensions | Exact cell-by-cell matching; two attempts per test input | Public training / evaluation tasks |
| ARC-AGI-3 | Only frames, ACTION1–4, and RESET; discover rules and goals by experimenting without instructions | The environment reports WIN / GAME_OVER; no answer submission | GEB-original environments; see the story below for official environments |
| BFCL | Read user requests and function documentation, then assemble function calls | A port of the leaderboard's AST checker: function names, required arguments, types, accepted values, and unordered parallel calls | v4 source tasks and official reference answers |
| LiveCodeBench | Three scenarios: predict program output, write a program, and repair a faulty program; rerun public examples freely | Actual Python execution; all public and hidden cases must pass | GEB-original problems and hidden cases |
| SWE-bench | Read an issue, browse and edit a repository, run visible tests or your own reproduction script, and submit a patch | Actual execution after applying hidden test patches; all FAIL_TO_PASS and PASS_TO_PASS tests must pass to count as resolved | Small GEB-original Python repositories |
| WebArena | Click, type, filter, sort, and paginate through rendered websites; optionally inspect the accessibility tree seen by the Agent | `string_match` / `url_match` / `program_html`, evaluating the answer and final website state | A GEB-simulated commerce backend, with intents modeled on upstream templates |
| OSWorld | A simulated desktop with file manager, terminal (a bash subset), text editor, and settings; finish with DONE or FAIL | Only final system state is checked; infeasible tasks pass only with FAIL | Two original upstream instructions and one GEB-original instruction, on a simulated desktop |
| GAIA | Search, open pages, read attachments, and use a calculator to investigate offline archives, then submit a short answer | Official `question_scorer` normalized comparison | GEB-original archives and questions, Level 1–3 |

Each region's world card states what is reproduced and how it differs from the official benchmark. The same information appears in `packs/registry.json` and `/api/v1/benchmarks`. Level definitions live in `packs/levels/`: task input is in observable `data`, while evaluator configuration, hidden tests, and simulator seed data are in `private` / `answer`, which never enter observations or replays. The four source-task level packs can be regenerated from local datasets with `python3 scripts/build-levels.py`.

**Code execution.** SWE-bench and LiveCodeBench programs run in a local server-side sandbox: a separate temporary directory, cleared environment variables, and one process per case with time and resource limits. On macOS, the entire executor is additionally wrapped in `sandbox-exec`, disabling the network, allowing writes only in the temporary directory, and preventing reads of the user's home directory except interpreter directories. Other platforms currently provide only time and resource limits. This is process-level isolation, not the containers used for official evaluation; `code_sandbox_isolation` in `/api/v1/health` reports the current level. Executor failures are recorded as `runner.error` without consuming a submission attempt.

**Demonstration baseline.** The default baseline under “Watch Agent” follows movement rules and replays the reference action sequence stored for each level in `packs/levels/`. It uses the public action interface to demonstrate the levels and prove in tests that each is solvable. It reads private reference solutions, is not a model, and does not represent model capability. When a model is configured, it sees only the public observation.

Regional runs default to 1,000 actions and 7,200 seconds; the opening chapter remains at 200 actions and 1,800 seconds.

## A new playable expedition: Corridor of Other Laws

The old “Enter Mist Harbor” entry starts an independently saved expedition; the current home screen is the 2D farm. Choose “The Lost Route” on the quest bar to head directly to a native Echo Gate. Expand “Camp and beyond” in the menu to continue the optional camp activities below. Returning the rubbings in the main story also enters the same corridor map. Progress from the two entry points is saved separately.

The corridor consists of three islands, two broken bridges, three Echo Gates, and the camp's Homecoming Bell. WASD / arrow keys move relative to the view, and E interacts. Use the mouse to look around; mobile provides direction buttons.

Echo Lake is an original first-person 3D scene set in a rainy, misty bay. Walk at ground level through shores, maintenance piers, camp buildings, and echo devices, with water, fog, and amber navigation lights. The scene does not render a player body or NPC character models; communication terminals carry the existing character interactions. “Go to the flower bed / Go to the campfire / Find Eileen” below the map automatically approaches the corresponding place, and nearby actions appear directly below it. Optional daily-life quest: plant Echo Flowers → water them → spend the night by the campfire. After two watered nights, pick a flower and give it to Eileen; a flowerpot appears outside her cottage. Dry soil does not grow. Rest advances the day, while walking advances morning / afternoon / dusk, with no stamina penalty. Days, the flower bed, inventory, and the flower gift save automatically. Old saves keep exploration progress and receive initial camp state. Gardening neither unlocks bridges nor counts toward native level results.

- **Optional steles**: two pairs of input/output carvings provide evidence of a rule, and you draw the third output. The original mirror, translation, and completion exercises are available at any time. The mirror pattern can still be used to repair the Lakeside Guidelight; steles are no longer an entrance exam for the real environments.
- **Lakeside survey:** Approach an Echo Gate and open the “Echo Lens” to operate a real ARC-AGI-3 environment. The default layout focuses on the complete native frame, actions, and actual level progress, retaining 64×64 coordinates; the optional camp layout also shows a lake preview. Once a native checkpoint sends back a signal, return to the shore to see the restored wooden bridge, or continue exploring the remaining levels in the current environment.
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
2. Visit the Rune Ruins, complete three public ARC-AGI tasks (three rubbings; the third comes from the ARC-AGI-2 evaluation set and is substantially harder; hints are available in Adventure mode), and activate the region portal. Choose “Give the rubbings to Eileen” in the story log; the server verifies the full expedition record and credentials.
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
- `POST .../{guild_run_id}/runes`: `{"run_id":"Rune Ruins run ID","token":"matching session credential"}`; accepts only a completed ARC12 regional Adventure.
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

Use “Expedition Map → All Source Tasks” or a region's “Source Task Catalog” to search by benchmark, split, and prompt. Pages contain 24 tasks, with pagination across the complete catalog. Tasks with local verification can be started as human or model challenges; tasks requiring isolated environments provide readable prompts and public context. MATH compares final answers using hendrycks/math string normalization and does not claim mathematical equivalence checking.

Data stays in local `data/` and is not committed to Git; restart the service after importing to load it. The download script reports the actual number imported from each source, inaccessible data, and reasons in `data/benchmark-import-report.json`. Restricted data such as GAIA must be imported separately using existing access rights. Task loading and CLI import no longer silently truncate at 10,000 tasks. The original `fetch-sample-data.py --verify` remains available for a quick engineering check using five small samples. See [Static Task Documentation](docs/STATIC_TASKS.md) for complete formats, protocol differences, sources, and commands.

## How to play

- **Start an adventure:** Click a farm building or use “Full map” to choose a place. WASD / arrow keys support continuous and diagonal walking. Press E near a doorway to enter or leave. Inside a region, click a task station to approach it, then press E / Space to open the workbench or talk; arriving does not open it automatically. Mobile provides direction buttons.
- **Legacy lake first-person view (old story only):** “Enter view” locks the mouse so movement looks around. Esc releases the mouse and opens the paused view menu; click “RESUME” to continue. While unlocked and unpaused, right-drag to look around, or drag with one finger on mobile. Clicking the ground finds a walking route. “Reset facing” restores the initial direction, and “Fullscreen” enters or exits fullscreen. Rust still judges movement and collisions; existing tasks, saves, and replays use their original rules.
- Talk to the Guild mentor, finish the supply arithmetic, mirror grid, and dependency switch challenges, then return to the northern portal to complete the chapter.
- **Watch Agent:** Uses a free demonstration baseline by default. Pause, resume, single-step, and adjust speed; a human can take over at checkpoints outside challenges.
- **Expedition Map:** Choose one of ten regions to start an independent run. Each region has three levels of one benchmark, with each level unlocking the next. Click the task list to approach a station automatically. Starting a new expedition ends the current active run and keeps its record.
- **Continue last expedition**: restore the map, challenge, progress, and budgets after a refresh. Resuming an Agent does not automatically start model calls.
- **Run History**: search runs, view read-only replays, or export JSON. Replays support pausing, stepping, and changing speed.
- Adventure allows retries, leaving challenges, and three hints across the entire run. Challenge permits only three submissions across the entire run, with no hints or challenge resets. Three-stage expeditions therefore require passing each stage on its first submission. Each stage awards 100 XP / 25 coins; the portal adds 150 XP / 50 coins.

The three opening tutorial challenges are still solved by the rule baseline using public observations. For regional levels, the demonstration baseline replays reference solutions. User and Agent actions use the same Rust state machine and validators.

New regional expeditions use map version `0.5.0`, with maps, task order, and level definitions persisted in the session. Pre-upgrade saves keep their original maps, practice tasks, and single-level flow; old task definitions are stored in `packs/legacy.json`. The opening chapter and imported source tasks keep their existing layouts. Results and replays record the actual map version used by the run.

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
apps/web/              TypeScript, Canvas 2D farm/regions, input and UI; src/bench/ contains level workbenches
apps/server/           Axum REST / WebSocket, credentials, budgets, SQLite sessions
apps/cli/              Headless runs and GSM8K / ARC / Bundle imports
apps/worker/           Separate process with fixed static evaluators
crates/geb-protocol/   Versioned Observation / Action / Replay data structures
crates/geb-core/       Collision, range, quests, budgets, rewards, and control state machine
crates/geb-challenge/  Level engines (one per benchmark protocol), scoring-rule ports, legacy-task support
crates/geb-agent/      Movement rule baseline and model connector
crates/geb-eval/       Separate representations of game rewards and task results
crates/geb-replay/     SQLite transactions, event storage, and SHA-256 chains
crates/geb-runner/     Task catalog, provenance schema, importers, Worker client, code execution sandbox
packs/                Ten pack metadata/protocol definitions; levels/ holds thirty levels, legacy.json old tasks
worlds/guild/         Opening chapter / source-task camp tile map
worlds/regions.json   Terrain and stations for ten 16 × 12 regions
scripts/              Isolated local QA service launch scripts
tests/end-to-end/      Full browser flows, API tests, and model connector contract tests
```

The farm and regular regions use original Canvas 2D pixel buildings, terrain, and characters, without external image, model, or font dependencies or WebGL. The legacy Three.js lake remains for compatibility and requires WebGL 2 only when entering the old story. Real ARC-AGI-3 environments and snapshots retain their original pixels; the 3D camera does not change coordinates or action protocols. All ten regions have different pixel scenes and fixtures but still share the original walkable-map template; the specification's per-region tutorial, challenge, and boss rooms have not been built. The random seed is saved in run configuration, but current levels and maps are fixed rather than sampled by seed. Math prompts use a small built-in LaTeX renderer covering only fractions, sub/superscripts, roots, and common symbols.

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
npm run build
npx playwright install chromium
npm run test:e2e
```

End-to-end tests automatically start an independent game service on port `3100` and a model protocol simulator on port `3101`, using a temporary SQLite directory that is cleaned up afterward. They do not read production model keys or call paid services. To use an existing Chromium installation, set `GEB_CHROMIUM=/absolute/path/to/chromium`.

Tests cover keyboard/mouse completion of the opening chapter, 390px touch completion, Agent completion, and 100 deterministic resets; replay of reference solutions for all thirty levels through public actions, deterministic resets, and exclusion of private data from observations and replays; positive and negative cases for each scoring-rule port; WebArena and OSWorld simulator pages, terminals, and evaluators; code-sandbox timeouts, per-case isolation, and network/write restrictions on macOS; equivalent human/demonstration-baseline completion across ten regions, sequential unlocks, shared three-level budgets, and cross-level save recovery; visible-UI completion tests for every benchmark region; and existing checks for atomic state changes, budgets, illegal tools, credentials, idempotency, WebSocket reconnects, replay integrity, reload recovery, model-cost cutoffs, invalid model output and concurrent cancellation, real Worker protocol validation, and evidence redaction. Screenshots are in the ignored `test-results/` directory. Tests requiring Python explicitly skip when `python3` cannot be found.

3D rendering can be too slow in Playwright's headless shell, causing UI tests to time out. If this happens, point `GEB_CHROMIUM` to a full Chromium executable.

Run the opening chapter or a region without a GUI:

```sh
cargo run -p geb-cli
cargo run -p geb-cli -- bfcl
```

## Specification progress and remaining work

| Specification area | Current status |
| --- | --- |
| M1 · Playable Core | The opening chapter is completable, with collision/interactions/rewards judged by Rust; maps, terminal dialogue, challenges, inventory, and results are implemented |
| M2 · Agent Runtime | The demonstration baseline completes levels (regional levels replay reference solutions); mock-service tests cover model connectivity, budgets, and error billing; real-model completion is not verified |
| Ten benchmark regions | Ten independent maps and thirty levels, each using its benchmark interaction protocol and evaluation rules; four regions use public source tasks and six use original tasks under equivalent protocols; human/baseline completion and mobile validation are covered |
| M3 · Static / Grid | Full public-task downloads and paginated catalog; GSM8K / MATH / ARC local verification, map challenges, and evidence integrated; real source tasks requiring specialized environments are readable, restricted-source gaps are reported; all local verification is UNVERIFIED |
| M4 · External environments | ARC-AGI-3 uses the official SDK and real offline environments; code levels actually run in a local process sandbox; desktops and websites are local simulators; official Docker images, desktop VMs, and website clusters remain unconnected, and AC-05 / AC-06 remain unmet |
| M5 · Release Hardening | Local authentication, persistence, replay, and mobile testing exist; cloud multitenancy, resource queues, container-level sandboxes, and operational governance are not implemented |
| Extensibility | Existing validator types accept additional data definitions; entirely new task semantics still require a new Rust validator and corresponding UI |

Reaching the original v1.0 specification still requires completing data and native verification protocols for the remaining packs; deploying and connecting isolated environments such as OSWorld / WebArena / SWE-bench / LiveCodeBench; adding real-sample tests and evidence collection; and expanding regional stories and official evaluation configurations.

The backend listens only on `127.0.0.1` by default and is designed as a single-user local tool. The browser stores local session credentials. Clearing site storage leaves server history intact, but that browser can no longer read private replays of old sessions. The database contains verification answers and session credentials and is not offered as a public download. The event hash chain detects log corruption; it is not an independently issued official evaluation certificate.

This iteration’s gameplay design draws on the idea of turning themes into actions and consequences in [GameAnything’s gameplay flow](https://github.com/AetherLabsAI/GameAnything/blob/main/skills/gameanything/references/gameplay-flow.md) and [PhD example](https://github.com/AetherLabsAI/GameAnything/blob/main/docs/examples/phd_zh.md). GEB’s implementation and visuals are original; neither its runner nor commercial game assets are included. Automated tests verify state, input, and evidence consistency. Whether players want to retry, understand their goals, and keep exploring after completion still needs feedback from human playtesting.
