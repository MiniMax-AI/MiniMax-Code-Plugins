<!-- Meanings, checks and symptom pairs adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853, plugins/z-stack/skills/game-audit; licence notice: NOTICE.md in this skill's folder. The Game Dev Atlas provides titles and URLs only, checked 2026-12-16. -->
# Game-dev glossary

One line per term: **term**: what it means. *Check:* how to tell it is there and working. *Aka:* other names. *Atlas:* a playable demo where you can toggle it on and off. Under each section heading, *Next* names the Pawstack workflow that acts on its terms.

Look terms up with `scripts/game_terms.py <term or acronym>` (exact names, aliases, acronyms, partial words, close spellings) or `--symptom "<what you see>"`. This file is also the vocabulary `game-audit` grades against.

## Symptoms: which term is it?

| symptom | likely terms | how to tell them apart |
|---|---|---|
| Jump did not register: pressed just AFTER running off a ledge, fell | Coyote time | Late press after leaving ground: needs a grace window (50-150 ms). |
| Jump did not register: pressed just BEFORE landing, nothing happened | Jump buffering | Early press before touchdown: queue it and fire on the landing frame. |
| Input did not register: pressed during an attack or landing recovery, it was eaten | Input buffering; Animation cancelling | Queue the press for the first legal frame, or open a cancel window. |
| Jump feels floaty | Apex hang / gravity modulation; Fast fall; Variable jump height | Compare rise and fall times; fall should be faster. |
| Head bonks a ceiling corner by a few pixels | Corner correction | Nudge around corners inside a small margin. |
| Missed a ledge by a hair and slid down the wall | Ledge forgiveness | Lift onto ledges reached within a margin. |
| Stopped dead by a tiny step or kerb | Step-up / step offset | Climb steps below a set height without a jump. |
| Feet slide or skate on the ground | Root motion; Inverse kinematics (IK) / foot planting | Compare foot world speed to ground speed while in contact. |
| Hits feel weak | Hitstop; Impact frame; Screen shake / trauma; Feedback layering | Frame-step the contact frame; list its sound, visual and haptic channels. |
| Objects float above the ground | Contact shadows; Shadow bias / acne / peter-panning; Ambient occlusion (SSAO / GTAO / RTAO) | Gap between object and its shadow: bias. No darkening at contact: contact shadows or AO. |
| Shadows look milky grey and flat | Unmotivated fill; Tone mapping (ACES / AgX); Global illumination (GI) | List every term brightening shadows; check the black floor (lookdev_check p01). |
| Bright lamps and neon turn into flat yellow or magenta blobs | Tone mapping (ACES / AgX); Path to white | Per-channel clipping; use a chromaticity-aware transform. |
| Wet crevices or doorways glow with sky reflection | Specular occlusion; Bent normals | Reflections need occlusion too, scaled by roughness. |
| Highlights sparkle or shimmer as the camera moves | Specular aliasing; Temporal stability / flicker | Fold normal variance into roughness; judge in motion. |
| Static scene flickers or crawls | Temporal stability / flicker; TAA (temporal anti-aliasing) | Diff two frames from a still camera; should be near zero. |
| Trails behind moving objects | Ghosting; Motion vectors | Stale history: check motion vectors on skinned and animated meshes. |
| Noisy or blurry edge revealed behind a moving object | Disocclusion | No history for newly visible pixels. |
| Stutter every few seconds | Hitches / stutter; Memory pools / allocation-free frames | Allocation or GC spikes: count allocations per frame. |
| Stutter the first time an effect or area appears | Shader precompilation / pipeline cache; Streaming | First-use pipeline compile or a load on the main thread. |
| Average FPS is fine but motion feels uneven | Frame pacing; Percentile frame times (p99 / 1 % lows) | Plot frame times; report p50, p99 and max. |
| Low FPS | CPU-bound vs GPU-bound; Draw calls; Overdraw; Culling (frustum, occlusion, distance, small-object) | Lower resolution: if FPS rises it is GPU-bound. |
| Far objects pop when the camera moves | LOD (level of detail); HLOD; Impostors | Check transition distances and hysteresis. |
| Jitter or wobble far from the world origin | Large-world coordinates / origin rebasing | Float precision loss: rebase or use camera-relative positions. |
| Other players snap back or teleport | Rubber-banding (network); Client-side prediction; Server reconciliation | Count corrections above a distance threshold under simulated latency. |
| Game quietly helps the losing player | Rubber-banding (difficulty) | Tunable catch-up; check it is not obvious enough to feel unfair. |
| Players desync in lockstep or replays drift | Determinism; Floating-point determinism; Fixed timestep | Hash state per frame on two machines and compare. |
| Same texture pattern repeats across the ground | Texture bombing / anti-tiling; Detail maps; Decals | Look from a distance and a low angle. |
| Everything looks too clean and new | Weathering / wear masks; Bevelled edges / edge wear; Detritus | Where do hands, feet, water and wind touch? |
| Players get lost or miss the goal | Weenies / landmarks; Golden path; Breadcrumbing; Wayfinding | Watch a fresh playtester without markers. |
| Players do not discover a mechanic | Teach by doing; Affordance; Signifiers; Contextual prompts | Time to first use in a playtest. |
| UI text hard to read on a TV | Readable text at distance (legibility); Safe area / overscan | Check minimum text size at 1080p and 4K from couch distance. |
| All footsteps or hits sound identical | Randomized variation (pitch, volume) | No identical back-to-back samples. |
| Sounds pass through walls unchanged | Occlusion / obstruction; Reverb zones / convolution reverb | Low-pass through walls; rooms sound different. |
| 'Occlusion' (which one?) | Ambient occlusion (SSAO / GTAO / RTAO); Specular occlusion; Culling (frustum, occlusion, distance, small-object); Occlusion / obstruction | Light (AO), reflections (specular), rendering cost (culling) or sound (audio). |
| 'Rubber-banding' (which one?) | Rubber-banding (difficulty); Rubber-banding (network) | Gameplay catch-up vs a network position snap. |
| 'LOD' (which one?) | LOD (level of detail); HLOD; Audio LOD | Mesh detail, merged far groups, or cheaper far sounds. |
| Rigged wing or limb deforms like a coat hanger | Weight painting; Skinning / blend shapes | Open sharp, motion-blur-off deformation sheets at extreme poses. |
| Movement feels sluggish or slow to respond | Acceleration curves; Turn rate / sensitivity curves; Animation cancelling; Input dead zones / response curves; Input-to-photon latency | Time from press to first visible motion: long means latency, short but slow to full speed means acceleration. |
| Character feels slippery or skates past the target | Deceleration / friction curves; Momentum preservation; Root motion; Inverse kinematics (IK) / foot planting | Measure stopping distance after release; compare foot speed to ground speed. |
| Animation looks robotic or stiff | Animation principles; Easing curves; Motion matching; Procedural animation | Frame-step a turn or stop: linear keys and no overshoot read as robotic. |
| Camera makes players sick or loses the action | Camera damping / smoothing; Camera lead / look-ahead; Motion blur | Record the camera path: sharp snaps or lag behind the player point to damping or lead. |
| Game is boring: nothing to do or chase | Core loop; Meta loop; Points of interest density; Emergence; Variable reward; Ambient life | State the core loop in one line, then count seconds between meaningful choices. |
| Game is too hard or too easy | Difficulty curve / pacing; Mastery curve; Risk vs reward; Readability / telegraphing | Deaths with no visible warning point to telegraphing; a flat death rate points to the curve. |
| UI is cluttered or hard to scan | Visual hierarchy; Gestalt principles; Hick's law | Squint at a screenshot: the one thing that matters should still stand out. |
| Online play feels laggy or delayed | Client-side prediction; Server reconciliation; Entity interpolation; Jitter buffer; Tick rate | Own movement lags: prediction. Others stutter: interpolation or jitter buffer. |
| Image looks washed out, dull or grey colours | Tone mapping (ACES / AgX); Exposure / eye adaptation; White balance; Physically based sun and sky intensity | Check the black floor and a grey card: lifted blacks are tone or fill, a colour cast is white balance. |
| Looks fake, flat or plastic | PBR (physically based rendering); Global illumination (GI); Ambient occlusion (SSAO / GTAO / RTAO); Contact shadows; Specular occlusion | Grazing close-up: uniform shine is materials, no darkening in corners is occlusion, flat shadows are GI. |
| World feels dead, empty or silent | Ambience beds; Ambient life; Spatial audio / HRTF; Reverb zones / convolution reverb | Stand still for ten seconds: nothing moving or audible means ambience and life are missing. |
| Foliage looks fake or cut out | Foliage translucency; Wind animation (trunk, branch, leaf); Alpha to coverage | Backlit leaves should glow; edges should not crawl; branches should not move as one block. |
| Is it actually better? | A/B captures; Blind review; Reference matching (photo targets); Visual regression testing | Same view, time and flags; judges blind to which is new. |

Sections: [Game feel](#game-feel) · [Fun and motivation](#fun-and-motivation) · [Responsiveness](#responsiveness) · [Interface](#interface) · [Multiplayer](#multiplayer) · [Systems correctness](#systems-correctness) · [Testing](#testing) · [Performance](#performance) · [Light](#light) · [Shadows and darkness](#shadows-and-darkness) · [Materials and surfaces](#materials-and-surfaces) · [Reflections](#reflections) · [Sky, air and water](#sky-air-and-water) · [Camera](#camera) · [Anti-aliasing and temporal](#anti-aliasing-and-temporal) · [Geometry and detail](#geometry-and-detail) · [Nature](#nature) · [Audio](#audio) · [Production and quality](#production-and-quality)

## Game feel

*Next:* `game-audit` focused audit; prove a change with a frame-step capture or an input log, before and after.

- **Coyote time**: a jump still works for a few frames after walking off a ledge. *Check:* jump pressed 50-150 ms after leaving ground still jumps. *Aka:* coyote frames, ledge grace, late jump grace. *Atlas:* [Coyote Time](https://gamedev-atlas.pages.dev/worlds/platformer/coyote-time)
- **Jump buffering**: a jump pressed just before landing fires on landing. *Check:* press 50-150 ms before touchdown, jump happens on the landing frame. *Aka:* jump buffer, early jump, pre-landing jump. *Atlas:* [Jump Buffer](https://gamedev-atlas.pages.dev/worlds/platformer/jump-buffering)
- **Input buffering**: any action pressed slightly early is queued, not dropped. *Check:* input log shows early presses executing at the first legal frame. *Aka:* Input Buffer, input queue, buffered input. *Atlas:* [Input Buffer](https://gamedev-atlas.pages.dev/worlds/platformer/input-buffering)
- **Hitstop**: both attacker and target freeze for a few frames on impact. *Check:* frame-step capture shows 3-6 held frames on a heavy hit. *Aka:* hit stop, hit pause, hitlag, freeze frames. *Atlas:* [Hitstop](https://gamedev-atlas.pages.dev/worlds/platformer/hitstop)
- **Impact frame**: one stylised frame (flash, inverted colours, smear) at the moment of contact. *Check:* frame-step shows a single distinct frame at contact. *Atlas:* [Impact Frame](https://gamedev-atlas.pages.dev/worlds/platformer/impact-frame)
- **Screen shake / trauma**: camera shake driven by a decaying trauma value, squared for falloff. *Check:* shake scales with hit size and returns to zero smoothly; off switch for comfort. *Aka:* Screen Shake, camera shake, trauma shake. *Atlas:* [Screen Shake](https://gamedev-atlas.pages.dev/worlds/platformer/screen-shake-trauma)
- **Camera lead / look-ahead**: camera shifts toward where the player is moving or aiming. *Check:* more screen space ahead of motion than behind. *Aka:* look ahead, camera lead. *Atlas:* [Look-Ahead](https://gamedev-atlas.pages.dev/worlds/platformer/camera-lead-look-ahead)
- **Camera damping / smoothing**: camera follows with a spring or exponential lag, not rigidly. *Check:* no 1-frame snaps; frame-rate independent (same feel at 30 and 120 fps). *Aka:* Camera Damping, camera lag, camera smoothing, camera follow. *Atlas:* [Camera Damping](https://gamedev-atlas.pages.dev/worlds/platformer/camera-damping-smoothing)
- **Acceleration curves**: how quickly speed builds from rest. *Check:* time-to-max-speed is a named tunable; plot speed vs time. *Atlas:* [Acceleration Curves](https://gamedev-atlas.pages.dev/worlds/platformer/acceleration-curves)
- **Deceleration / friction curves**: how quickly speed bleeds off on release or turn. *Check:* stop distance and turnaround time are tunables; no ice-skating. *Aka:* Friction Curves. *Atlas:* [Friction Curves](https://gamedev-atlas.pages.dev/worlds/platformer/deceleration-friction-curves)
- **Air control**: how much the player can steer mid-air. *Check:* air acceleration is a separate tunable from ground. *Atlas:* [Air Control](https://gamedev-atlas.pages.dev/worlds/platformer/air-control)
- **Variable jump height**: releasing jump early cuts the jump short. *Check:* tap vs hold give clearly different apex heights. *Aka:* Variable Jump, short hop, jump cut. *Atlas:* [Variable Jump](https://gamedev-atlas.pages.dev/worlds/platformer/variable-jump-height)
- **Apex hang / gravity modulation**: lower gravity near the top of a jump, higher on the way down. *Check:* rise time longer than fall time; fall feels snappy. *Aka:* Apex Hang, hang time, jump apex, half gravity at apex. *Atlas:* [Apex Hang](https://gamedev-atlas.pages.dev/worlds/platformer/apex-hang-gravity-modulation)
- **Fast fall**: an input that increases fall speed. *Check:* down-input in air raises terminal velocity. *Atlas:* [Fast Fall](https://gamedev-atlas.pages.dev/worlds/platformer/fast-fall)
- **Corner correction**: nudges the player around a ceiling corner instead of bonking. *Check:* clipping a corner by a few px still passes. *Aka:* corner nudge, head bonk fix. *Atlas:* [Corner Correction](https://gamedev-atlas.pages.dev/worlds/platformer/corner-correction)
- **Ledge forgiveness**: snaps or lifts the player onto a ledge they almost reached. *Check:* near-miss within a set margin climbs. *Aka:* Ledge Forgive, ledge assist, ledge snap, mantle assist. *Atlas:* [Ledge Forgive](https://gamedev-atlas.pages.dev/worlds/platformer/ledge-forgiveness)
- **Step-up / step offset**: walks up small steps and kerbs without jumping. *Check:* kerb-height step is climbed without a hitch. *Aka:* Step-Up, step height, stair stepping, kerb step. *Atlas:* [Step-Up](https://gamedev-atlas.pages.dev/worlds/platformer/step-up-step-offset)
- **Slope handling**: speed, sticking and sliding on inclines. *Check:* no launching off crests, no bouncing down slopes. *Atlas:* [Slope Handling](https://gamedev-atlas.pages.dev/worlds/platformer/slope-handling)
- **Animation cancelling**: later frames of an action can be interrupted by another input. *Check:* cancel windows are data, not hard-coded. *Aka:* Anim Cancel, animation cancel, cancel window. *Atlas:* [Anim Cancel](https://gamedev-atlas.pages.dev/worlds/platformer/animation-cancelling)
- **Animation principles**: anticipation, follow-through, overshoot (from classic animation). *Check:* wind-up before, settle after, visible in frame-step. *Aka:* Anim Principles. *Atlas:* [Anim Principles](https://gamedev-atlas.pages.dev/worlds/platformer/animation-principles-anticipation-follow-through-overshoot)
- **Squash and stretch**: deforming a shape to show speed and impact while keeping volume. *Check:* volume roughly constant across squash frames. *Aka:* squash & stretch. *Atlas:* [Squash & Stretch](https://gamedev-atlas.pages.dev/worlds/platformer/squash-and-stretch)
- **Easing curves**: non-linear interpolation (ease in/out, back, elastic). *Check:* no linear tweens on things the player watches. *Aka:* ease in out, tween curve, easing. *Atlas:* [Easing Curves](https://gamedev-atlas.pages.dev/worlds/platformer/easing-curves)
- **Root motion**: movement driven by the animation's root bone instead of code. *Check:* feet do not slide relative to ground. *Aka:* animation-driven movement. *Atlas:* [Root Motion](https://gamedev-atlas.pages.dev/worlds/platformer/root-motion)
- **Motion matching**: picks animation frames from a database to match desired motion. *Check:* transitions without visible blends or pops. *Aka:* Motion Match. *Atlas:* [Motion Match](https://gamedev-atlas.pages.dev/worlds/platformer/motion-matching)
- **Inverse kinematics (IK) / foot planting**: bones solved to reach targets, feet placed on uneven ground. *Check:* feet on stairs and slopes touch the surface. *Aka:* foot ik, ik, foot placement, two-bone ik. *Atlas:* [Foot IK](https://gamedev-atlas.pages.dev/worlds/platformer/inverse-kinematics-ik-foot-planting)
- **Procedural animation**: motion generated at runtime (legs, tails, look-at). *Check:* responds to terrain and speed without authored clips. *Aka:* Procedural Anim. *Atlas:* [Procedural Anim](https://gamedev-atlas.pages.dev/worlds/platformer/procedural-animation)
- **Ragdoll / active ragdoll**: physics-driven body, or physics that tries to hold a pose. *Check:* no explosions, limbs stay inside joint limits. *Aka:* Ragdoll, physics ragdoll. *Atlas:* [Ragdoll](https://gamedev-atlas.pages.dev/worlds/platformer/ragdoll-active-ragdoll)
- **Juice**: lots of small responsive feedback that makes actions satisfying. *Check:* remove it with a switch; the A/B difference should be obvious. *Aka:* game juice, polish feedback. *Atlas:* [Juice](https://gamedev-atlas.pages.dev/worlds/platformer/juice)
- **Feedback layering**: sound + visual + haptic fired together for one event. *Check:* each important event lists its three channels. *Aka:* Feedback Layer. *Atlas:* [Feedback Layer](https://gamedev-atlas.pages.dev/worlds/platformer/feedback-layering-sound-visual-haptic)
- **Haptics / rumble**: controller vibration matched to events. *Check:* intensity and duration scale with event weight. *Aka:* Haptics & Rumble, vibration, controller rumble, force feedback. *Atlas:* [Haptics & Rumble](https://gamedev-atlas.pages.dev/worlds/platformer/haptics-rumble)
- **Adaptive triggers**: trigger resistance that changes with context. *Check:* resistance profiles per weapon or action. *Atlas:* [Adaptive Triggers](https://gamedev-atlas.pages.dev/worlds/platformer/adaptive-triggers)
- **Aim assist / magnetism**: slows or bends aim near targets. *Check:* assist strength is tunable and off-able; does not snap through walls. *Aka:* Aim Assist, aim magnetism, bullet magnetism, sticky aim. *Atlas:* [Aim Assist](https://gamedev-atlas.pages.dev/worlds/platformer/aim-assist-magnetism)
- **Input dead zones / response curves**: ignore stick drift and shape stick-to-motion mapping. *Check:* radial dead zone, no axis snapping; curve is tunable. *Aka:* Dead Zones, dead zone, deadzone, stick drift, response curve. *Atlas:* [Dead Zones](https://gamedev-atlas.pages.dev/worlds/platformer/input-dead-zones-response-curves)
- **Turn rate / sensitivity curves**: how fast the camera turns per stick or mouse input. *Check:* separate x/y, acceleration optional, options menu. *Aka:* Turn Curves, look sensitivity, mouse sensitivity, turn speed. *Atlas:* [Turn Curves](https://gamedev-atlas.pages.dev/worlds/platformer/turn-rate-sensitivity-curves)
- **Readability / telegraphing**: the player can see what is about to happen. *Check:* every enemy attack has a wind-up the player can react to. *Aka:* Telegraphing, telegraph, wind-up, attack tell. *Atlas:* [Telegraphing](https://gamedev-atlas.pages.dev/worlds/platformer/readability-telegraphing)
- **Weight / heft**: the sense that things have mass. *Check:* combine accel curves, anticipation, camera and sound; A/B against a weightless version. *Aka:* Weight & Heft. *Atlas:* [Weight & Heft](https://gamedev-atlas.pages.dev/worlds/platformer/weight-heft)
- **Momentum preservation**: speed carries through jumps, slides and transitions. *Check:* speed in = speed out across a chain of moves. *Aka:* momentum, speed carry. *Atlas:* [Momentum](https://gamedev-atlas.pages.dev/worlds/platformer/momentum-preservation)

## Fun and motivation

*Next:* `game-audit` (Play and interface track); prove with a playtest note or telemetry, not code reading.

- **Core loop**: the action repeated every few seconds. *Check:* can be stated in one sentence and is fun on its own. *Atlas:* [Core Loop](https://gamedev-atlas.pages.dev/worlds/platformer/core-loop)
- **Meta loop**: the progression wrapping many core loops (upgrades, unlocks). *Check:* each session moves it forward. *Atlas:* [Meta Loop](https://gamedev-atlas.pages.dev/worlds/platformer/meta-loop)
- **Flow**: challenge matched to skill so the player is absorbed. *Check:* playtest: no long frustration or boredom stretches. *Aka:* Flow Channel. *Atlas:* [Flow Channel](https://gamedev-atlas.pages.dev/worlds/platformer/flow)
- **Emergence**: interesting outcomes from simple interacting rules. *Check:* testers do things nobody scripted. *Atlas:* [Emergence](https://gamedev-atlas.pages.dev/worlds/platformer/emergence)
- **Systemic design**: objects follow shared rules (fire burns wood everywhere). *Check:* one rule applies to all matching objects, not special cases. *Atlas:* [Systemic Design](https://gamedev-atlas.pages.dev/worlds/platformer/systemic-design)
- **Affordance**: what an object lets you do. *Check:* players try the intended action without being told. *Atlas:* [Affordance](https://gamedev-atlas.pages.dev/worlds/platformer/affordance)
- **Signifiers**: the cue that shows the affordance (handle, paint, glow). *Check:* climbable ledges look climbable, consistently. *Atlas:* [Signifiers](https://gamedev-atlas.pages.dev/worlds/platformer/signifiers)
- **Discoverability / secrets**: rewards for exploring off the path. *Check:* telemetry shows some but not all players find them. *Aka:* Secrets & Clues, secrets, hidden areas. *Atlas:* [Secrets & Clues](https://gamedev-atlas.pages.dev/worlds/platformer/discoverability-secrets)
- **Variable reward**: unpredictable rewards that keep players engaged. *Check:* reward distribution is designed, not accidental; avoid exploitative loops. *Atlas:* [Variable Reward](https://gamedev-atlas.pages.dev/worlds/platformer/variable-reward)
- **Intrinsic vs extrinsic motivation**: playing for the activity vs for the reward. *Check:* would the player still do it with rewards removed? *Aka:* Motivation. *Atlas:* [Motivation](https://gamedev-atlas.pages.dev/worlds/platformer/intrinsic-vs-extrinsic-motivation)
- **Mastery curve**: how skill grows and stays rewarded. *Check:* experts have more to do than novices. *Atlas:* [Mastery Curve](https://gamedev-atlas.pages.dev/worlds/platformer/mastery-curve)
- **Difficulty curve / pacing**: how challenge rises and rests over time. *Check:* plot intensity per minute; peaks have valleys. *Aka:* Difficulty Pacing. *Atlas:* [Difficulty Pacing](https://gamedev-atlas.pages.dev/worlds/platformer/difficulty-curve-pacing)
- **Rubber-banding (difficulty)**: game quietly helps losers and slows leaders. *Check:* tunable, and not obvious enough to feel unfair. *Aka:* rubber banding, catch-up mechanic, dynamic difficulty. *Atlas:* [Rubber-Banding](https://gamedev-atlas.pages.dev/worlds/platformer/rubber-banding-difficulty)
- **Risk vs reward**: bigger payoff for riskier choices. *Check:* the safe option is never strictly best. *Atlas:* [Risk vs Reward](https://gamedev-atlas.pages.dev/worlds/platformer/risk-vs-reward)
- **Meaningful choice**: options with real trade-offs and visible results. *Check:* players disagree on the best pick. *Atlas:* [Meaningful Choice](https://gamedev-atlas.pages.dev/worlds/platformer/meaningful-choice)
- **Player agency**: the player's actions change the world. *Check:* list what persists from player action. *Atlas:* [Player Agency](https://gamedev-atlas.pages.dev/worlds/platformer/player-agency)
- **Player expression**: room for personal style (builds, routes, looks). *Check:* telemetry shows varied strategies. *Aka:* Expression. *Atlas:* [Expression](https://gamedev-atlas.pages.dev/worlds/platformer/player-expression)
- **Sandbox / toybox**: open space with tools and no fixed goal. *Check:* fun with no objective active. *Atlas:* [Sandbox Toybox](https://gamedev-atlas.pages.dev/worlds/platformer/sandbox-toybox)
- **Environmental storytelling**: the world tells the story through placement and detail. *Check:* a tester can retell what happened in a room. *Aka:* Env Storytelling. *Atlas:* [Env Storytelling](https://gamedev-atlas.pages.dev/worlds/platformer/environmental-storytelling)
- **Ambient life**: background people, animals, traffic, weather. *Check:* no empty stretches; ambient actors react to the player. *Atlas:* [Ambient Life](https://gamedev-atlas.pages.dev/worlds/platformer/ambient-life)
- **Points of interest density**: how often something interesting is in view or reach. *Check:* time or distance between POIs along the main routes. *Aka:* poi, poi density. *Atlas:* [POI Density](https://gamedev-atlas.pages.dev/worlds/platformer/points-of-interest-density)
- **Weenies / landmarks**: tall, distinctive objects that pull the player toward them. *Check:* visible from most of the area; testers head to them unprompted. *Aka:* Landmarks, weenie, landmark, navigation magnet. *Atlas:* [Landmarks](https://gamedev-atlas.pages.dev/worlds/platformer/weenies-landmarks-navigation-magnets)
- **Golden path**: the intended main route. *Check:* walkable end to end; most testers find it. *Atlas:* [Golden Path](https://gamedev-atlas.pages.dev/worlds/platformer/golden-path)
- **Breadcrumbing**: small cues (lights, pickups, colour) leading along a path. *Check:* testers follow without a marker. *Atlas:* [Breadcrumbing](https://gamedev-atlas.pages.dev/worlds/platformer/breadcrumbing)
- **Onboarding / FTUE**: the first-time user experience. *Check:* time to first fun; drop-off in the first minutes. *Aka:* FTUE Onboarding, first time user experience, tutorial, onboarding. *Atlas:* [FTUE Onboarding](https://gamedev-atlas.pages.dev/worlds/platformer/onboarding-first-time-user-experience-ftue)
- **Teach by doing**: introduce a mechanic in a safe space where using it is required. *Check:* no text wall; failure costs little. *Atlas:* [Teach by Doing](https://gamedev-atlas.pages.dev/worlds/platformer/teach-by-doing)
- **Diegetic UI**: information shown inside the world (a watch, a dashboard). *Check:* readable at play distance and in all light. *Atlas:* [Diegetic UI](https://gamedev-atlas.pages.dev/worlds/platformer/diegetic-ui)
- **Social presence**: feeling other players are there. *Check:* visible traces of others (ghosts, messages, shared spaces). *Atlas:* [Social Presence](https://gamedev-atlas.pages.dev/worlds/platformer/social-presence)
- **Collections / completionism**: sets to complete. *Check:* progress is visible; final items are findable. *Aka:* Collectibles. *Atlas:* [Collectibles](https://gamedev-atlas.pages.dev/worlds/platformer/collections-completionism)
- **Daily rhythm / day-night routines**: world changes by time of day. *Check:* NPCs, light and traffic differ by hour. *Aka:* Day/Night Rhythm, day night cycle, time of day. *Atlas:* [Day/Night Rhythm](https://gamedev-atlas.pages.dev/worlds/platformer/daily-rhythm-day-night-routines)
- **Photo mode**: free camera with framing and grading controls. *Check:* pauses sim, hides UI, keeps TAA stable. *Atlas:* [Photo Mode](https://gamedev-atlas.pages.dev/worlds/platformer/photo-mode)
- **Replayability**: reasons to play again. *Check:* second-run telemetry and tester intent. *Atlas:* [Replayability](https://gamedev-atlas.pages.dev/worlds/platformer/replayability)

## Responsiveness

*Next:* `game-audit` (Feel track); prove with a frame-step capture showing the reaction frame.

- **Perceived latency**: how slow it feels, not how slow it is. *Check:* immediate acknowledgement under 100 ms even if the work takes longer. *Aka:* feels slow. *Atlas:* [Perceived Latency](https://gamedev-atlas.pages.dev/worlds/ui-net/perceived-latency)
- **Optimistic UI**: show the result before the server confirms, roll back on failure. *Check:* rollback path exists and is tested. *Atlas:* [Optimistic UI](https://gamedev-atlas.pages.dev/worlds/ui-net/optimistic-ui)
- **Graceful degradation**: lower quality instead of failing when resources run short. *Check:* low-end path runs; nothing hard-crashes. *Aka:* Graceful Degrade. *Atlas:* [Graceful Degrade](https://gamedev-atlas.pages.dev/worlds/ui-net/graceful-degradation)
- **Progressive enhancement**: base experience everywhere, extras where supported. *Check:* feature detection, not device lists. *Aka:* Prog Enhance. *Atlas:* [Prog Enhance](https://gamedev-atlas.pages.dev/worlds/ui-net/progressive-enhancement)
- **Skeleton screens / placeholders**: show the shape of content while it loads. *Check:* no layout jump when the real content arrives. *Aka:* Skeleton Screens. *Atlas:* [Skeleton Screens](https://gamedev-atlas.pages.dev/worlds/ui-net/skeleton-screens-placeholders)
- **Instant feedback**: every input gets a response the same frame or next. *Check:* frame-step shows a reaction on press. *Atlas:* [Instant Feedback](https://gamedev-atlas.pages.dev/worlds/ui-net/instant-feedback)
- **Debounce / throttle**: collapse or rate-limit rapid events. *Check:* rapid input does not flood work or double-fire. *Aka:* Debounce & Throttle. *Atlas:* [Debounce & Throttle](https://gamedev-atlas.pages.dev/worlds/ui-net/debounce-throttle)
- **Prefetching**: load what is likely needed next before it is asked for. *Check:* hit rate and wasted bytes measured. *Atlas:* [Prefetching](https://gamedev-atlas.pages.dev/worlds/ui-net/prefetching)
- **Loading masking**: hide loads behind corridors, elevators, fades, squeezes. *Check:* no visible loading screen on the main path. *Aka:* masked loading, elevator loading, squeeze through. *Atlas:* [Loading Masking](https://gamedev-atlas.pages.dev/worlds/ui-net/loading-masking-corridors-elevators-fades)

## Interface

*Next:* `game-audit` (Play and interface track); web UI also `ui-route` (web-ui pack); prove with a gamepad-only pass and a TV-distance capture.

- **Progressive disclosure**: show basics first, details on demand. *Check:* first screen has few choices. *Atlas:* [Progressive Disclosure](https://gamedev-atlas.pages.dev/worlds/ui-net/progressive-disclosure)
- **Information scent**: labels that tell users they are on the right track. *Check:* testers pick the right menu first time. *Aka:* Info Scent. *Atlas:* [Info Scent](https://gamedev-atlas.pages.dev/worlds/ui-net/information-scent)
- **Visual hierarchy**: size, contrast and position show what matters most. *Check:* blur test: the most important item still stands out. *Atlas:* [Visual Hierarchy](https://gamedev-atlas.pages.dev/worlds/ui-net/visual-hierarchy)
- **Gestalt principles**: proximity, similarity, alignment group things. *Check:* related controls look related. *Aka:* Gestalt UI. *Atlas:* [Gestalt UI](https://gamedev-atlas.pages.dev/worlds/ui-net/gestalt-principles)
- **Fitts's law**: big, close targets are faster to hit. *Check:* frequent actions have large targets near the pointer or thumb. *Aka:* fitts law, fitts. *Atlas:* [Fitts’s Law](https://gamedev-atlas.pages.dev/worlds/ui-net/fitts-s-law)
- **Hick's law**: more choices, slower decisions. *Check:* count options per screen; group or hide rare ones. *Aka:* hicks law, hick-hyman law, choice overload. *Atlas:* [Hick’s Law](https://gamedev-atlas.pages.dev/worlds/ui-net/hick-s-law)
- **Recognition over recall**: show options instead of making users remember them. *Check:* no hidden commands needed for core tasks. *Aka:* Recognition. *Atlas:* [Recognition](https://gamedev-atlas.pages.dev/worlds/ui-net/recognition-over-recall)
- **Consistency / standards**: same thing, same look and place everywhere. *Check:* one confirm button style, one back button place. *Aka:* Consistency. *Atlas:* [Consistency](https://gamedev-atlas.pages.dev/worlds/ui-net/consistency-standards)
- **Mental model**: what users believe the system does. *Check:* ask testers to explain it; compare with reality. *Atlas:* [Mental Model](https://gamedev-atlas.pages.dev/worlds/ui-net/mental-model)
- **Wayfinding**: knowing where you are and how to get where you want. *Check:* testers can point toward a goal without the map. *Atlas:* [Wayfinding](https://gamedev-atlas.pages.dev/worlds/ui-net/wayfinding)
- **Minimap / compass**: small map or bearing strip. *Check:* readable at a glance; does not replace landmarks. *Aka:* Minimap & Compass. *Atlas:* [Minimap & Compass](https://gamedev-atlas.pages.dev/worlds/ui-net/minimap-compass)
- **Waypoints / markers**: world or screen markers for goals. *Check:* clamp to screen edge, distance shown, occlusion handled. *Aka:* Waypoints. *Atlas:* [Waypoints](https://gamedev-atlas.pages.dev/worlds/ui-net/waypoints-markers)
- **Contextual prompts**: "Press X to open" near the object. *Check:* appear only when actionable; match the current input device. *Aka:* Context Prompts. *Atlas:* [Context Prompts](https://gamedev-atlas.pages.dev/worlds/ui-net/contextual-prompts)
- **Focus states / controller navigation**: every control reachable and visibly focused without a mouse. *Check:* full UI pass with only a gamepad. *Aka:* Focus & Nav. *Atlas:* [Focus & Nav](https://gamedev-atlas.pages.dev/worlds/ui-net/focus-states-controller-navigation)
- **Readable text at distance (legibility)**: text size for a TV across a room. *Check:* minimum size at 1080p and 4K at couch distance. *Aka:* 10-Foot UI Text, 10-foot ui, ten foot ui, tv text size. *Atlas:* [10-Foot UI Text](https://gamedev-atlas.pages.dev/worlds/ui-net/readable-text-at-distance-legibility)
- **Safe area / overscan**: keep UI away from screen edges that TVs crop. *Check:* UI inside a 90 % safe frame. *Aka:* Safe Area, title safe, action safe. *Atlas:* [Safe Area](https://gamedev-atlas.pages.dev/worlds/ui-net/safe-area-overscan)
- **Accessibility**: remapping, subtitles, colour-blind modes, motion comfort, hold-to-toggle. *Check:* each option exists and works. *Aka:* a11y, remapping, subtitles, colour-blind mode, color blind mode, motion comfort. *Atlas:* [Accessibility](https://gamedev-atlas.pages.dev/worlds/ui-net/accessibility-remapping-subtitles-colour-blind-modes-motion-comfort)
- **Localization**: translated text, formats and layouts. *Check:* pseudo-localization with long strings; no clipped text. *Aka:* l10n, i18n, translation. *Atlas:* [Localization](https://gamedev-atlas.pages.dev/worlds/ui-net/localization)

## Multiplayer

*Next:* `game-audit` (Systems track); prove under simulated latency, jitter and loss, numbers before and after.

- **Client-side prediction**: client applies its own input immediately. *Check:* own movement feels local at high ping. *Aka:* Client Prediction, prediction, csp. *Atlas:* [Client Prediction](https://gamedev-atlas.pages.dev/worlds/ui-net/client-side-prediction)
- **Server reconciliation**: client replays unacknowledged inputs on top of the server's state. *Check:* corrections are small and smoothed. *Aka:* reconciliation, replay unacked inputs. *Atlas:* [Reconciliation](https://gamedev-atlas.pages.dev/worlds/ui-net/server-reconciliation)
- **Rubber-banding (network)**: visible snap back when prediction was wrong. *Check:* rate of corrections above a distance threshold. *Aka:* Network Rubber-Banding, rubber banding, snapback, warping. *Atlas:* [Network Rubber-Banding](https://gamedev-atlas.pages.dev/worlds/ui-net/rubber-banding-network)
- **Entity interpolation**: render others slightly in the past between known snapshots. *Check:* smooth motion at low tick rate. *Aka:* interpolation delay, snapshot interpolation. *Atlas:* [Entity Interpolation](https://gamedev-atlas.pages.dev/worlds/ui-net/entity-interpolation)
- **Extrapolation / dead reckoning**: guess others' positions forward from velocity. *Check:* error bound before it snaps. *Aka:* dead reckoning. *Atlas:* [Dead Reckoning](https://gamedev-atlas.pages.dev/worlds/ui-net/extrapolation-dead-reckoning)
- **Lag compensation / rewind**: server checks hits against where targets were on the shooter's screen. *Check:* hit registration at high ping; rewind window capped. *Aka:* Lag Compensation, lag comp, favor the shooter, backwards reconciliation. *Atlas:* [Lag Compensation](https://gamedev-atlas.pages.dev/worlds/ui-net/lag-compensation-rewind)
- **Rollback netcode**: predict remote input, rewind and resimulate when wrong. *Check:* needs determinism and cheap resim; measure resim frames. *Aka:* rollback, ggpo-style netcode. *Atlas:* [Rollback Netcode](https://gamedev-atlas.pages.dev/worlds/ui-net/rollback-netcode)
- **Authoritative server**: server decides truth, clients only request. *Check:* client cannot set its own position or score. *Aka:* Auth Server. *Atlas:* [Auth Server](https://gamedev-atlas.pages.dev/worlds/ui-net/authoritative-server)
- **Tick rate**: simulation and send rate per second. *Check:* stated; bandwidth and CPU measured at that rate. *Atlas:* [Tick Rate](https://gamedev-atlas.pages.dev/worlds/ui-net/tick-rate)
- **Snapshot compression / delta encoding**: send only changes since an acked state. *Check:* bytes per snapshot vs full state. *Aka:* Delta Encoding, delta compression, delta snapshots. *Atlas:* [Delta Encoding](https://gamedev-atlas.pages.dev/worlds/ui-net/snapshot-compression-delta-encoding)
- **Interest management / relevancy**: send each client only what concerns it. *Check:* bytes per client stay flat as world grows. *Aka:* Interest Mgmt, area of interest, aoi, relevancy. *Atlas:* [Interest Mgmt](https://gamedev-atlas.pages.dev/worlds/ui-net/interest-management-relevancy)
- **Jitter buffer**: small delay that absorbs uneven packet arrival. *Check:* smooth playback under simulated jitter. *Atlas:* [Jitter Buffer](https://gamedev-atlas.pages.dev/worlds/ui-net/jitter-buffer)
- **Clock synchronization**: client and server agree on time. *Check:* offset and drift measured. *Aka:* clock sync, time sync. *Atlas:* [Clock Sync](https://gamedev-atlas.pages.dev/worlds/ui-net/clock-synchronization)
- **Input-to-photon latency**: time from button press to pixels changing. *Check:* high-speed camera or latency tester; report ms. *Aka:* Input-to-Photon, input lag, motion-to-photon, end-to-end latency, click to photon. *Atlas:* [Input-to-Photon](https://gamedev-atlas.pages.dev/worlds/ui-net/input-to-photon-latency)
- **Bandwidth budget**: max bytes per second per client. *Check:* worst-case scene stays under it. *Atlas:* [Bandwidth Budget](https://gamedev-atlas.pages.dev/worlds/ui-net/bandwidth-budget)
- **Cheat resistance**: hiding information and validating actions server-side. *Check:* client never receives what it should not see. *Aka:* Cheat Resist. *Atlas:* [Cheat Resist](https://gamedev-atlas.pages.dev/worlds/ui-net/cheat-resistance)

## Systems correctness

*Next:* `game-audit` (Systems track); stateful or concurrent code: `tear-model-test` (verify-and-qa pack); bugs: `diagnose` (verify-and-qa pack).

*Overview:* Game state follows the rules even when updates race or repeat. *Check:* Deliver the same pickup twice and verify that the inventory gains one item. *Atlas:* [Sys Correctness](https://gamedev-atlas.pages.dev/worlds/ui-net/systems-correctness)

- **Liveness**: something good eventually happens. *Check:* every request eventually completes or fails. *Atlas:* [Liveness](https://gamedev-atlas.pages.dev/worlds/ui-net/liveness)
- **Deadlock freedom**: no set of tasks waits on each other forever. *Check:* consistent lock order; timeouts. *Aka:* Deadlock Free. *Atlas:* [Deadlock Free](https://gamedev-atlas.pages.dev/worlds/ui-net/deadlock-freedom)
- **Livelock**: tasks keep running but make no progress. *Check:* progress counters, not just CPU use. *Atlas:* [Livelock](https://gamedev-atlas.pages.dev/worlds/ui-net/livelock)
- **Starvation**: one task never gets a turn. *Check:* fairness or max wait time. *Atlas:* [Starvation](https://gamedev-atlas.pages.dev/worlds/ui-net/starvation)
- **Race conditions**: result depends on timing between threads. *Check:* thread sanitizer; stress tests. *Atlas:* [Race Conditions](https://gamedev-atlas.pages.dev/worlds/ui-net/race-conditions)
- **Linearizability**: each operation appears to happen at one instant in real-time order. *Check:* history checker on concurrent ops. *Atlas:* [Linearizability](https://gamedev-atlas.pages.dev/worlds/ui-net/linearizability)
- **Serializability**: concurrent transactions equal some serial order. *Check:* conflict tests. *Atlas:* [Serializability](https://gamedev-atlas.pages.dev/worlds/ui-net/serializability)
- **Eventual consistency**: replicas agree once updates stop. *Check:* convergence test after partition. *Aka:* Eventual Consist. *Atlas:* [Eventual Consist](https://gamedev-atlas.pages.dev/worlds/ui-net/eventual-consistency)
- **Idempotency**: doing it twice equals doing it once. *Check:* replay every message twice in tests. *Atlas:* [Idempotency](https://gamedev-atlas.pages.dev/worlds/ui-net/idempotency)
- **Atomicity**: all or nothing. *Check:* crash mid-operation leaves no half state. *Atlas:* [Atomicity](https://gamedev-atlas.pages.dev/worlds/ui-net/atomicity)
- **Determinism**: same inputs give the same outputs. *Check:* run twice, hash state each frame, compare. *Aka:* desync, lockstep. *Atlas:* [Determinism](https://gamedev-atlas.pages.dev/worlds/ui-net/determinism)
- **Fixed timestep**: simulation advances in constant steps decoupled from frame rate. *Check:* same result at 30 and 144 fps; render interpolates. *Aka:* fixed update, fixed dt, deterministic step. *Atlas:* [Fixed Timestep](https://gamedev-atlas.pages.dev/worlds/ui-net/fixed-timestep)
- **Floating-point determinism**: identical float results across machines and builds. *Check:* cross-platform state hashes; strict float flags or fixed point. *Aka:* float determinism, fp determinism, cross-platform desync. *Atlas:* [Float Determinism](https://gamedev-atlas.pages.dev/worlds/ui-net/floating-point-determinism)
- **Large-world coordinates / origin rebasing**: keep numbers near zero far from the origin. *Check:* no jitter at the world's far edge; 64-bit or camera-relative positions. *Aka:* Origin Rebasing, floating origin, origin shift, far from origin jitter, double precision world. *Atlas:* [Origin Rebasing](https://gamedev-atlas.pages.dev/worlds/ui-net/large-world-coordinates-origin-rebasing)
- **Invariants**: facts that must always hold. *Check:* asserted in code and tests. *Atlas:* [Invariants](https://gamedev-atlas.pages.dev/worlds/ui-net/invariants)
- **Vacuously true**: a check that passes because it tested nothing. *Check:* every gate reports how many items it checked; zero is a failure. *Aka:* vacuous test, test that checks nothing. *Atlas:* [Vacuously True](https://gamedev-atlas.pages.dev/worlds/ui-net/vacuously-true)

## Testing

*Next:* `game-headless-qa`; a new gate must be seen failing on a planted fault first.

- **Fuzzing**: random or mutated inputs to find crashes. *Check:* runs in CI with a corpus. *Atlas:* [Fuzzing](https://gamedev-atlas.pages.dev/worlds/ui-net/fuzzing)
- **Property-based testing**: assert rules over generated inputs. *Check:* properties stated; shrinking finds minimal failures. *Aka:* property tests, pbt, quickcheck. *Atlas:* [Property Tests](https://gamedev-atlas.pages.dev/worlds/ui-net/property-based-testing)
- **Golden / snapshot tests**: compare output to a stored known-good result. *Check:* update only with review; tolerance stated. *Aka:* Golden Snapshots, golden files, snapshot tests, approval tests. *Atlas:* [Golden Snapshots](https://gamedev-atlas.pages.dev/worlds/ui-net/golden-snapshot-tests)
- **Regression gates**: CI fails when a metric gets worse. *Check:* threshold, baseline and owner named; never loosened to pass. *Atlas:* [Regression Gates](https://gamedev-atlas.pages.dev/worlds/ui-net/regression-gates)

## Performance

*Next:* `game-headless-qa` (p50/p95 frame times with load and margin) and `heavy-run` (ops-and-platform pack) for long captures.

- **Frame budget**: time allowed per frame (16.6 ms at 60 fps, 8.3 at 120). *Check:* per-pass timings sum under it. *Aka:* Frame Budget (16.6ms), 16.6 ms, 8.3 ms, ms budget. *Atlas:* [Frame Budget (16.6ms)](https://gamedev-atlas.pages.dev/worlds/profiler/frame-budget)
- **Frame pacing**: frames delivered at even intervals. *Check:* frame-time graph is flat, not alternating. *Aka:* microstutter, uneven frame times. *Atlas:* [Frame Pacing](https://gamedev-atlas.pages.dev/worlds/profiler/frame-pacing)
- **Percentile frame times (p99 / 1 % lows)**: worst frames, not averages. *Check:* report p50, p99, max. *Aka:* p99 & 1% Lows, 1% lows, p99, p95, frame time percentiles. *Atlas:* [p99 & 1% Lows](https://gamedev-atlas.pages.dev/worlds/profiler/percentile-frame-times-p99-1-lows)
- **Hitches / stutter**: single long frames. *Check:* count frames over 2x budget per minute. *Aka:* Hitches & Stutter, hitch, stutter, spike, gc pause. *Atlas:* [Hitches & Stutter](https://gamedev-atlas.pages.dev/worlds/profiler/hitches-stutter)
- **CPU-bound vs GPU-bound**: which side limits the frame. *Check:* GPU timer vs CPU frame time; lower resolution and see if fps changes. *Aka:* CPU vs GPU Bound, cpu bound, gpu bound, bottleneck. *Atlas:* [CPU vs GPU Bound](https://gamedev-atlas.pages.dev/worlds/profiler/cpu-bound-vs-gpu-bound)
- **Bandwidth-bound / fill-rate-bound**: memory traffic or pixel writes limit the GPU. *Check:* scales with resolution and target formats. *Aka:* Fill & Bandwidth, fill rate, memory bandwidth. *Atlas:* [Fill & Bandwidth](https://gamedev-atlas.pages.dev/worlds/profiler/bandwidth-bound-fill-rate-bound)
- **Draw calls**: CPU commands to draw. *Check:* count per frame. *Atlas:* [Draw Calls](https://gamedev-atlas.pages.dev/worlds/profiler/draw-calls)
- **State changes**: pipeline, material and buffer switches between draws. *Check:* sort by state; count switches. *Atlas:* [State Changes](https://gamedev-atlas.pages.dev/worlds/profiler/state-changes)
- **Instancing / batching**: many objects in one draw. *Check:* draws per unique mesh. *Aka:* Instancing & Batching. *Atlas:* [Instancing & Batching](https://gamedev-atlas.pages.dev/worlds/profiler/instancing-batching)
- **GPU-driven rendering**: GPU culls and builds its own draw list. *Check:* CPU cost flat as object count grows. *Aka:* GPU-Driven. *Atlas:* [GPU-Driven](https://gamedev-atlas.pages.dev/worlds/profiler/gpu-driven-rendering)
- **Indirect draws**: draw arguments written by the GPU. *Check:* used with GPU culling. *Atlas:* [Indirect Draws](https://gamedev-atlas.pages.dev/worlds/profiler/indirect-draws)
- **LOD (level of detail)**: simpler meshes far away. *Check:* triangle count vs distance; no visible pops. *Aka:* Level of Detail (LOD), lods, pop-in, popping. *Atlas:* [Level of Detail (LOD)](https://gamedev-atlas.pages.dev/worlds/profiler/lod-level-of-detail)
- **HLOD**: merge groups of far objects into one proxy. *Check:* far draw count; transition seams. *Atlas:* [HLOD](https://gamedev-atlas.pages.dev/worlds/profiler/hlod)
- **Impostors**: billboards or baked cards standing in for far meshes. *Check:* silhouette and lighting match at switch distance. *Aka:* Impostors (Billboards), billboards, octahedral impostors. *Atlas:* [Impostors (Billboards)](https://gamedev-atlas.pages.dev/worlds/profiler/impostors)
- **Culling (frustum, occlusion, distance, small-object)**: skip what cannot be seen. *Check:* drawn vs total objects per view. *Aka:* frustum culling, occlusion culling, distance culling. *Atlas:* [Frustum Culling](https://gamedev-atlas.pages.dev/worlds/profiler/culling-frustum-occlusion-distance-small-object)
- **Hierarchical Z-buffer (HZB)**: depth pyramid for fast occlusion tests. *Check:* occluded objects skipped; no popping on camera cuts. *Aka:* Hi-Z (HZB), hi-z, hiz, depth pyramid. *Atlas:* [Hi-Z (HZB)](https://gamedev-atlas.pages.dev/worlds/profiler/hierarchical-z-buffer-hzb)
- **Streaming**: load and unload data as the player moves. *Check:* no hitches crossing cells; memory stays bounded. *Aka:* World Streaming. *Atlas:* [World Streaming](https://gamedev-atlas.pages.dev/worlds/profiler/streaming)
- **Asset compression (texture, mesh)**: BC/ASTC textures, quantized meshes. *Check:* memory and load time vs quality. *Aka:* Asset Compress, bc7, bcn, astc, texture compression, mesh quantization. *Atlas:* [Asset Compress](https://gamedev-atlas.pages.dev/worlds/profiler/asset-compression-texture-mesh)
- **Shader precompilation / pipeline cache**: build GPU pipelines before they are needed. *Check:* no first-use hitch. *Aka:* pso cache, shader compile stutter, pipeline state cache, shader warmup. *Atlas:* [PSO Cache](https://gamedev-atlas.pages.dev/worlds/profiler/shader-precompilation-pipeline-cache)
- **Shader permutations**: variants per feature combination. *Check:* count; prune unused. *Aka:* shader variants, uber shader variants. *Atlas:* [Shader Variants](https://gamedev-atlas.pages.dev/worlds/profiler/shader-permutations)
- **Register pressure / occupancy**: too many registers per thread means fewer threads in flight. *Check:* GPU profiler occupancy per pass. *Aka:* vgpr, gpu occupancy. *Atlas:* [GPU Occupancy](https://gamedev-atlas.pages.dev/worlds/profiler/register-pressure-occupancy)
- **Async compute**: compute work overlapped with graphics. *Check:* overlap visible in a GPU timeline. *Atlas:* [Async Compute](https://gamedev-atlas.pages.dev/worlds/profiler/async-compute)
- **Time slicing / amortization**: spread expensive work across frames. *Check:* per-frame cost bounded; latency of the result acceptable. *Aka:* Time Slicing. *Atlas:* [Time Slicing](https://gamedev-atlas.pages.dev/worlds/profiler/time-slicing-amortization)
- **Job system / multithreading**: split CPU work into parallel jobs. *Check:* core utilization; main-thread time. *Aka:* Job System. *Atlas:* [Job System](https://gamedev-atlas.pages.dev/worlds/profiler/job-system-multithreading)
- **Data-oriented design / cache locality**: lay out data for how it is processed. *Check:* cache misses; struct-of-arrays where hot. *Aka:* Cache Locality. *Atlas:* [Cache Locality](https://gamedev-atlas.pages.dev/worlds/profiler/data-oriented-design-cache-locality)
- **Memory pools / allocation-free frames**: no heap allocations during a steady frame. *Check:* allocation counter per frame is zero. *Aka:* Memory Pools, object pool, pooling, zero alloc. *Atlas:* [Memory Pools](https://gamedev-atlas.pages.dev/worlds/profiler/memory-pools-allocation-free-frames)
- **Dynamic resolution / upscaling**: lower render resolution under load, upscale. *Check:* holds frame time; quality floor stated. *Aka:* drs, dynamic res, upscaling, dlss, fsr, xess. *Atlas:* [Dynamic Res](https://gamedev-atlas.pages.dev/worlds/profiler/dynamic-resolution-upscaling)
- **Variable rate shading (VRS)**: shade fewer pixels in low-detail regions. *Check:* savings vs visible blur. *Aka:* Variable Rate, vrs. *Atlas:* [Variable Rate](https://gamedev-atlas.pages.dev/worlds/profiler/variable-rate-shading-vrs)
- **Profiling / GPU timers**: measured cost per pass. *Check:* timers around every pass; report per path. *Aka:* GPU Timers, gpu profiler, timestamp queries, renderdoc, pix. *Atlas:* [GPU Timers](https://gamedev-atlas.pages.dev/worlds/profiler/profiling-gpu-timers)
- **Overdraw**: pixels shaded more than once. *Check:* overdraw view; transparent layers counted. *Aka:* Overdraw Heatmap. *Atlas:* [Overdraw Heatmap](https://gamedev-atlas.pages.dev/worlds/profiler/overdraw)
- **Thermal throttling**: device slows down when hot. *Check:* 20+ minute soak test; sustained, not first-minute, numbers. *Aka:* thermal throttle, soak test. *Atlas:* [Thermal Throttle](https://gamedev-atlas.pages.dev/worlds/profiler/thermal-throttling)

## Light

*Next:* `game-lookdev` pillar A; prove with matched captures and `lookdev_check.py compare`.

- **PBR (physically based rendering)**: lighting and materials that follow physics and conserve energy. *Check:* material values inside real-world ranges. *Aka:* physically based, pbr lighting. *Atlas:* [PBR Lighting](https://gamedev-atlas.pages.dev/worlds/3d-diorama/pbr-physically-based-rendering)
- **Linear colour space**: lighting maths on linear values, gamma only at output. *Check:* textures tagged sRGB vs linear correctly. *Aka:* linear color space, gamma correct, srgb vs linear. *Atlas:* [Linear Color Space](https://gamedev-atlas.pages.dev/worlds/3d-diorama/linear-colour-space)
- **HDR rendering**: light values beyond 0-1, tone-mapped at the end. *Check:* float render targets; sun and sky at real ratios. *Aka:* high dynamic range, float render target. *Atlas:* [HDR Rendering](https://gamedev-atlas.pages.dev/worlds/3d-diorama/hdr-rendering)
- **Global illumination (GI)**: light bouncing off surfaces onto others. *Check:* coloured bounce under overhangs and in rooms. *Aka:* Global Illum (GI), bounce light, indirect lighting, colour bleeding, color bleeding. *Atlas:* [Global Illum (GI)](https://gamedev-atlas.pages.dev/worlds/3d-diorama/global-illumination-gi)
- **Multi-bounce GI**: more than one bounce. *Check:* interiors not black away from openings. *Atlas:* [Multi-Bounce GI](https://gamedev-atlas.pages.dev/worlds/3d-diorama/multi-bounce-gi)
- **Path tracing**: random light paths per pixel, the reference for correct light. *Check:* converges to ground truth; use to judge real-time approximations. *Atlas:* [Path Tracing](https://gamedev-atlas.pages.dev/worlds/3d-diorama/path-tracing)
- **Ray tracing (hardware ray queries)**: GPU tests rays against scene geometry. *Check:* feature switch; cost per ray type. *Aka:* rt, dxr, ray queries, hardware rt, hwrt. *Atlas:* [Ray Queries](https://gamedev-atlas.pages.dev/worlds/3d-diorama/ray-tracing-hardware-ray-queries)
- **BVH / BLAS / TLAS**: bounding-volume trees for ray tracing (per mesh / per scene). *Check:* build and refit cost per frame. *Aka:* acceleration structure, bvh. *Atlas:* [BVH / BLAS / TLAS](https://gamedev-atlas.pages.dev/worlds/3d-diorama/bvh-blas-tlas)
- **Radiance cache / irradiance cache**: stored lighting reused across pixels and frames. *Check:* lag on light changes; leaks. *Aka:* surface cache, radiance cache. *Atlas:* [Radiance Cache](https://gamedev-atlas.pages.dev/worlds/3d-diorama/radiance-cache-irradiance-cache)
- **DDGI (dynamic diffuse GI probes)**: grid of probes updated by rays. *Check:* light leaks through thin walls. *Aka:* DDGI Probes, ddgi, probe gi, rtxgi. *Atlas:* [DDGI Probes](https://gamedev-atlas.pages.dev/worlds/3d-diorama/ddgi-dynamic-diffuse-gi-probes)
- **Surfels**: small surface discs caching lighting. *Check:* coverage and stability. *Aka:* GI Surfels. *Atlas:* [GI Surfels](https://gamedev-atlas.pages.dev/worlds/3d-diorama/surfels)
- **Voxel GI**: lighting traced through a voxel copy of the scene. *Check:* resolution vs leaks. *Atlas:* [Voxel GI](https://gamedev-atlas.pages.dev/worlds/3d-diorama/voxel-gi)
- **Screen-space GI (SSGI)**: bounce from what is on screen only. *Check:* disappears at screen edges and behind objects. *Aka:* Screen-Space GI, ssgi, ssil. *Atlas:* [Screen-Space GI](https://gamedev-atlas.pages.dev/worlds/3d-diorama/screen-space-gi-ssgi)
- **ReSTIR (DI / GI)**: reuses good light samples across pixels and frames. *Check:* many-light scenes converge with low noise. *Aka:* restir, reservoir resampling, many lights. *Atlas:* [ReSTIR DI / GI](https://gamedev-atlas.pages.dev/worlds/3d-diorama/restir-di-gi)
- **Importance sampling**: shoot more rays where light contributes most. *Check:* noise per sample count. *Atlas:* [Importance Sampling](https://gamedev-atlas.pages.dev/worlds/3d-diorama/importance-sampling)
- **Next-event estimation**: sample lights directly at each bounce. *Check:* small bright lights converge fast. *Atlas:* [Next-Event Estimation](https://gamedev-atlas.pages.dev/worlds/3d-diorama/next-event-estimation)
- **Russian roulette**: randomly end low-value paths, unbiased. *Check:* same mean, less cost. *Atlas:* [Russian Roulette](https://gamedev-atlas.pages.dev/worlds/3d-diorama/russian-roulette)
- **Light probes / reflection probes**: baked or captured lighting at points. *Check:* placement density; blend seams. *Aka:* Light & Reflection Probes, probes, sh probes, irradiance volume, spherical harmonics. *Atlas:* [Light & Reflection Probes](https://gamedev-atlas.pages.dev/worlds/3d-diorama/light-probes-reflection-probes)
- **Image-based lighting (IBL)**: lighting from an environment image. *Check:* pre-filtered by roughness; matches sky. *Aka:* IBL, environment lighting, hdri lighting, cubemap lighting. *Atlas:* [IBL](https://gamedev-atlas.pages.dev/worlds/3d-diorama/image-based-lighting-ibl)
- **Area lights**: lights with size, giving soft highlights and shadows. *Check:* highlight shape matches emitter. *Aka:* ltc, rect lights, linearly transformed cosines. *Atlas:* [Area Lights](https://gamedev-atlas.pages.dev/worlds/3d-diorama/area-lights)
- **Photometric lights / IES profiles**: real lamp intensity and beam shape. *Check:* lumens/candela, IES pattern on walls. *Aka:* IES Photometric Lights, ies, lumens, candela. *Atlas:* [IES Photometric Lights](https://gamedev-atlas.pages.dev/worlds/3d-diorama/photometric-lights-ies-profiles)
- **Light clustering / tiled lighting**: bin lights per screen tile or 3D cluster. *Check:* overflow per cluster; cost vs light count. *Aka:* Clustered / Tiled Lighting, forward+, clustered shading, tiled deferred. *Atlas:* [Clustered / Tiled Lighting](https://gamedev-atlas.pages.dev/worlds/3d-diorama/light-clustering-tiled-lighting)
- **Emissive surfaces**: surfaces that give off light. *Check:* do they light their surroundings or only glow? *Aka:* Emissive Light. *Atlas:* [Emissive Light](https://gamedev-atlas.pages.dev/worlds/3d-diorama/emissive-surfaces)
- **Caustics**: focused light through or off water and glass. *Check:* present where expected; not noisy. *Aka:* Water Caustics. *Atlas:* [Water Caustics](https://gamedev-atlas.pages.dev/worlds/3d-diorama/caustics)
- **Physically based sun and sky intensity**: real lux values for sun and sky. *Check:* sun:sky ratio at the time and place; exposure in EV. *Aka:* Physical Sun & Sky (Lux), lux, sun intensity. *Atlas:* [Physical Sun & Sky (Lux)](https://gamedev-atlas.pages.dev/worlds/3d-diorama/physically-based-sun-and-sky-intensity)

## Shadows and darkness

*Next:* `game-lookdev` pillars A and D; grazing close-up captures before and after.

- **Shadow maps**: depth from the light's view. *Check:* resolution per metre on screen. *Atlas:* [Shadow Maps](https://gamedev-atlas.pages.dev/worlds/3d-diorama/shadow-maps)
- **Cascaded shadow maps**: several shadow maps at growing distances. *Check:* cascade seams; far shadow quality. *Aka:* csm, shadow cascades. *Atlas:* [Shadow Cascades](https://gamedev-atlas.pages.dev/worlds/3d-diorama/cascaded-shadow-maps)
- **Virtual shadow maps**: very large sparse shadow map paged on demand. *Check:* page budget; cache invalidation cost. *Aka:* Virtual Shadows. *Atlas:* [Virtual Shadows](https://gamedev-atlas.pages.dev/worlds/3d-diorama/virtual-shadow-maps)
- **Ray-traced shadows**: shadows by tracing to the light. *Check:* soft penumbra by light size; denoise stability. *Aka:* Ray-Traced Shadow. *Atlas:* [Ray-Traced Shadow](https://gamedev-atlas.pages.dev/worlds/3d-diorama/ray-traced-shadows)
- **PCF / PCSS soft shadows**: filtered and contact-hardening soft shadows. *Check:* sharp at contact, soft far away. *Aka:* pcf, pcss, soft shadows, contact-hardening shadows. *Atlas:* [Soft Shadows](https://gamedev-atlas.pages.dev/worlds/3d-diorama/pcf-pcss-soft-shadows)
- **Contact shadows**: short screen-space rays for small-scale shadows. *Check:* objects sit on the ground. *Aka:* screen-space shadows, sss shadows. *Atlas:* [Contact Shadows](https://gamedev-atlas.pages.dev/worlds/3d-diorama/contact-shadows)
- **Shadow bias / acne / peter-panning**: offset to stop self-shadow stripes, too much and shadows detach. *Check:* no stripes, no floating. *Aka:* Shadow Bias, shadow acne, peter panning, floating shadows, normal bias. *Atlas:* [Shadow Bias](https://gamedev-atlas.pages.dev/worlds/3d-diorama/shadow-bias-acne-peter-panning)
- **Ambient occlusion (SSAO / GTAO / RTAO)**: darkening in creases where sky light is blocked. *Check:* subtle, only on indirect light. *Aka:* Ambient Occlusion, ao, ssao, gtao, hbao, rtao. *Atlas:* [Ambient Occlusion](https://gamedev-atlas.pages.dev/worlds/3d-diorama/ambient-occlusion-ssao-gtao-rtao)
- **Specular occlusion**: reflections dimmed in occluded areas. *Check:* no glowing reflections in crevices. *Aka:* Specular Occl, spec occ, glowing crevices. *Atlas:* [Specular Occl](https://gamedev-atlas.pages.dev/worlds/3d-diorama/specular-occlusion)
- **Bent normals**: the average unoccluded direction, for better AO and lighting. *Check:* used in indirect lookup. *Atlas:* [Bent Normals](https://gamedev-atlas.pages.dev/worlds/3d-diorama/bent-normals)
- **Capsule shadows (characters)**: soft character shadows from capsule proxies. *Check:* characters grounded in indirect light. *Aka:* Capsule Shadows. *Atlas:* [Capsule Shadows](https://gamedev-atlas.pages.dev/worlds/3d-diorama/capsule-shadows-characters)

## Materials and surfaces

*Next:* `game-lookdev` pillar C; roughness-only debug view plus grazing captures.

- **BRDF**: how a surface reflects light by direction. *Check:* one model used consistently. *Aka:* BRDF Model. *Atlas:* [BRDF Model](https://gamedev-atlas.pages.dev/worlds/3d-diorama/brdf)
- **GGX / microfacet model**: standard specular model with long highlight tails. *Check:* roughness maps to highlight size sensibly. *Aka:* GGX Microfacet, ggx, trowbridge-reitz, microfacet. *Atlas:* [GGX Microfacet](https://gamedev-atlas.pages.dev/worlds/3d-diorama/ggx-microfacet-model)
- **Multi-scatter / energy compensation**: restores energy lost at high roughness. *Check:* rough metals not too dark. *Aka:* Multi-Scatter PBR, energy conservation, kulla-conty. *Atlas:* [Multi-Scatter PBR](https://gamedev-atlas.pages.dev/worlds/3d-diorama/multi-scatter-energy-compensation)
- **Clear coat**: second specular layer (car paint, varnish). *Check:* two highlights visible. *Atlas:* [Clear Coat](https://gamedev-atlas.pages.dev/worlds/3d-diorama/clear-coat)
- **Sheen**: soft rim reflection of cloth and velvet. *Check:* rim brightening at grazing angles. *Aka:* Sheen (Velvet). *Atlas:* [Sheen (Velvet)](https://gamedev-atlas.pages.dev/worlds/3d-diorama/sheen)
- **Anisotropy**: stretched highlights (brushed metal, hair). *Check:* highlight follows the tangent direction. *Atlas:* [Anisotropy](https://gamedev-atlas.pages.dev/worlds/3d-diorama/anisotropy)
- **Subsurface scattering (SSS)**: light entering and exiting elsewhere (skin, wax, leaves). *Check:* red ears in backlight; soft shadow edges on skin. *Aka:* Subsurface (SSS), sss, ssss, skin shading. *Atlas:* [Subsurface (SSS)](https://gamedev-atlas.pages.dev/worlds/3d-diorama/subsurface-scattering-sss)
- **Translucency / transmission**: light passing through thin or clear surfaces. *Check:* backlit leaves glow. *Aka:* Glass & Transmit, transmission, thin translucency, backlit leaves. *Atlas:* [Glass & Transmit](https://gamedev-atlas.pages.dev/worlds/3d-diorama/translucency-transmission)
- **Thin-film interference**: rainbow tints (soap, oil, coated lenses). *Check:* hue shifts with angle. *Aka:* Thin-Film. *Atlas:* [Thin-Film](https://gamedev-atlas.pages.dev/worlds/3d-diorama/thin-film-interference)
- **Fresnel**: reflections stronger at grazing angles. *Check:* water and floors mirror-like at low angles. *Aka:* Fresnel Rim. *Atlas:* [Fresnel Rim](https://gamedev-atlas.pages.dev/worlds/3d-diorama/fresnel)
- **Roughness / metalness workflow**: standard PBR texture set. *Check:* metal is 0 or 1 except at transitions; albedo in valid range. *Aka:* Metal/Rough PBR, metal rough, orm, metallic roughness. *Atlas:* [Metal/Rough PBR](https://gamedev-atlas.pages.dev/worlds/3d-diorama/roughness-metalness-workflow)
- **Normal mapping**: per-pixel surface direction from a texture. *Check:* correct tangent space; no inverted green channel. *Aka:* normal map, tangent space, dx vs gl normals. *Atlas:* [Normal Mapping](https://gamedev-atlas.pages.dev/worlds/3d-diorama/normal-mapping)
- **Parallax occlusion mapping (POM)**: fake depth by marching a height map. *Check:* silhouettes stay flat; cost per pixel. *Aka:* Parallax (POM), pom, parallax mapping. *Atlas:* [Parallax (POM)](https://gamedev-atlas.pages.dev/worlds/3d-diorama/parallax-occlusion-mapping-pom)
- **Displacement / tessellation**: real geometry moved by a height map. *Check:* silhouettes show the detail. *Aka:* Displacement. *Atlas:* [Displacement](https://gamedev-atlas.pages.dev/worlds/3d-diorama/displacement-tessellation)
- **Detail maps**: small tiling textures added up close. *Check:* fade in at near distance. *Atlas:* [Detail Maps](https://gamedev-atlas.pages.dev/worlds/3d-diorama/detail-maps)
- **Triplanar mapping**: project textures from three axes, no UVs. *Check:* no stretching on cliffs; blend zones. *Aka:* Triplanar Map. *Atlas:* [Triplanar Map](https://gamedev-atlas.pages.dev/worlds/3d-diorama/triplanar-mapping)
- **Texture bombing / anti-tiling**: randomize tiles to hide repetition. *Check:* no visible grid from a distance. *Aka:* Anti-Tiling, tiling, texture repetition, stochastic tiling. *Atlas:* [Anti-Tiling](https://gamedev-atlas.pages.dev/worlds/3d-diorama/texture-bombing-anti-tiling)
- **Decals**: projected details (stains, cracks, markings). *Check:* sort order; no stretching on edges. *Aka:* Projected Decals. *Atlas:* [Projected Decals](https://gamedev-atlas.pages.dev/worlds/3d-diorama/decals)
- **Weathering / wear masks**: dirt, rust and wear where they would form. *Check:* driven by curvature, AO, height, exposure. *Aka:* Weathering Masks, wear, grime, edge wear, dirt masks. *Atlas:* [Weathering Masks](https://gamedev-atlas.pages.dev/worlds/3d-diorama/weathering-wear-masks)
- **Wetness / puddles**: darker albedo, lower roughness, standing water. *Check:* puddles in low spots only. *Aka:* Wetness & Puddles, wet surfaces, rain wetness, puddles. *Atlas:* [Wetness & Puddles](https://gamedev-atlas.pages.dev/worlds/3d-diorama/wetness-puddles)
- **Snow / dust accumulation**: build-up on upward faces. *Check:* driven by world normal and occlusion. *Aka:* Snow & Dust. *Atlas:* [Snow & Dust](https://gamedev-atlas.pages.dev/worlds/3d-diorama/snow-dust-accumulation)
- **Texel density**: texture pixels per metre. *Check:* consistent across neighbouring assets. *Aka:* px per metre, pixels per meter. *Atlas:* [Texel Density](https://gamedev-atlas.pages.dev/worlds/3d-diorama/texel-density)
- **Virtual texturing**: page huge textures on demand. *Check:* page-in lag; feedback cost. *Aka:* Virtual Texture. *Atlas:* [Virtual Texture](https://gamedev-atlas.pages.dev/worlds/3d-diorama/virtual-texturing)
- **Scanned / photogrammetry materials**: captured from real surfaces. *Check:* lighting removed from albedo. *Aka:* Photogrammetry. *Atlas:* [Photogrammetry](https://gamedev-atlas.pages.dev/worlds/3d-diorama/scanned-photogrammetry-materials)
- **Material layering / blending**: combine materials by masks. *Check:* blends follow height, not linear fades. *Aka:* Material Blending. *Atlas:* [Material Blending](https://gamedev-atlas.pages.dev/worlds/3d-diorama/material-layering-blending)

## Reflections

*Next:* `game-lookdev` pillar D; wet or glossy capture at a low camera angle.

- **Screen-space reflections (SSR)**: reflect what is on screen. *Check:* missing reflections at edges; needs fallback. *Aka:* SSR Reflections, ssr, hi-z ssr. *Atlas:* [SSR Reflections](https://gamedev-atlas.pages.dev/worlds/3d-diorama/screen-space-reflections-ssr)
- **Ray-traced reflections**: trace reflected rays. *Check:* cost per roughness; denoise stability. *Aka:* RT Reflections. *Atlas:* [RT Reflections](https://gamedev-atlas.pages.dev/worlds/3d-diorama/ray-traced-reflections)
- **Planar reflections**: render the scene mirrored for flat surfaces. *Check:* doubles draw cost; use sparingly. *Aka:* Planar Reflect. *Atlas:* [Planar Reflect](https://gamedev-atlas.pages.dev/worlds/3d-diorama/planar-reflections)
- **Reflection probes / box projection**: cube maps fitted to rooms. *Check:* reflections line up with walls. *Aka:* Box-Proj Probe, parallax-corrected cubemap, box projected cubemap. *Atlas:* [Box-Proj Probe](https://gamedev-atlas.pages.dev/worlds/3d-diorama/reflection-probes-box-projection)
- **Glossy reflections**: blurred by roughness. *Check:* blur grows with roughness and distance. *Aka:* Glossy Reflect. *Atlas:* [Glossy Reflect](https://gamedev-atlas.pages.dev/worlds/3d-diorama/glossy-reflections)
- **Hybrid reflections**: SSR, then ray trace, then probe fallback. *Check:* no visible seams between tiers. *Aka:* Hybrid Reflect. *Atlas:* [Hybrid Reflect](https://gamedev-atlas.pages.dev/worlds/3d-diorama/hybrid-reflections-screen-space-ray-traced-probe-fallback)

## Sky, air and water

*Next:* `game-lookdev` pillars D and E; wide shot plus a frame with the sun or a lamp in view.

- **Physically based sky / atmospheric scattering**: sky colour from Rayleigh and Mie scattering. *Check:* matches time of day and sun height. *Aka:* Sky Scattering, rayleigh, mie, sky model, nishita. *Atlas:* [Sky Scattering](https://gamedev-atlas.pages.dev/worlds/3d-diorama/physically-based-sky-atmospheric-scattering)
- **Aerial perspective**: distant objects fade toward sky colour. *Check:* far hills bluer and lighter. *Aka:* Aerial Perspect. *Atlas:* [Aerial Perspect](https://gamedev-atlas.pages.dev/worlds/3d-diorama/aerial-perspective)
- **Volumetric fog / froxels**: fog in a frustum-aligned 3D grid. *Check:* light shafts and local lights in fog. *Aka:* Volumetric Fog, froxel, froxels, volumetrics. *Atlas:* [Volumetric Fog](https://gamedev-atlas.pages.dev/worlds/3d-diorama/volumetric-fog-froxels)
- **God rays / light shafts**: visible beams through gaps. *Check:* come from volumetrics, not a post effect, where possible. *Aka:* God Rays, godrays, crepuscular rays, light shafts. *Atlas:* [God Rays](https://gamedev-atlas.pages.dev/worlds/3d-diorama/god-rays-light-shafts)
- **Volumetric clouds**: raymarched 3D clouds. *Check:* lit from the sun; shadows on ground. *Atlas:* [Volumetric Clouds](https://gamedev-atlas.pages.dev/worlds/3d-diorama/volumetric-clouds)
- **Participating media**: anything light scatters through (fog, smoke, water). *Check:* absorption and scattering coefficients stated. *Aka:* Particip. Media. *Atlas:* [Particip. Media](https://gamedev-atlas.pages.dev/worlds/3d-diorama/participating-media)
- **Height fog**: fog thicker near the ground. *Check:* falloff with height. *Aka:* Atmospheric Fog. *Atlas:* [Atmospheric Fog](https://gamedev-atlas.pages.dev/worlds/3d-diorama/height-fog)
- **Rain / rain streaks / splashes**: particles plus wet surfaces. *Check:* streaks lit by lights; splashes on ground. *Aka:* Rain & Splashes. *Atlas:* [Rain & Splashes](https://gamedev-atlas.pages.dev/worlds/3d-diorama/rain-rain-streaks-splashes)
- **FFT ocean**: wave spectrum simulated by Fourier transform. *Check:* wind speed and fetch drive the spectrum; no visible tiling. *Aka:* tessendorf, spectral ocean. *Atlas:* [Spectral Ocean](https://gamedev-atlas.pages.dev/worlds/3d-diorama/fft-ocean)
- **Foam / whitecaps**: white water on crests and shores. *Check:* from wave steepness, decays over time. *Aka:* Foam & Whitecaps. *Atlas:* [Foam & Whitecaps](https://gamedev-atlas.pages.dev/worlds/3d-diorama/foam-whitecaps)
- **Shoreline wetness**: darker, glossier sand above the waterline. *Check:* band follows wave reach. *Aka:* Shore Wetness. *Atlas:* [Shore Wetness](https://gamedev-atlas.pages.dev/worlds/3d-diorama/shoreline-wetness)
- **Underwater scattering / absorption**: colour shift and murk with depth. *Check:* reds vanish first; visibility in metres. *Aka:* Underwater Light. *Atlas:* [Underwater Light](https://gamedev-atlas.pages.dev/worlds/3d-diorama/underwater-scattering-absorption)
- **Refraction**: bending of light through water and glass. *Check:* distortion strength matches depth. *Atlas:* [Refraction](https://gamedev-atlas.pages.dev/worlds/3d-diorama/refraction)

## Camera

*Next:* `game-lookdev` pillar F; check the post order and run `lookdev_check.py curve` for tone curves.

- **Tone mapping (ACES / AgX)**: maps HDR light to display range. *Check:* highlights roll off without hue shifts. *Aka:* Tone Mapping (ACES), tonemapping, tonemap, aces, agx, filmic. *Atlas:* [Tone Mapping (ACES)](https://gamedev-atlas.pages.dev/worlds/3d-diorama/tone-mapping-aces-agx)
- **Exposure / eye adaptation**: auto brightness like an eye or camera. *Check:* speed and limits in EV; no pumping. *Aka:* auto exposure, eye adaptation. *Atlas:* [Eye Adaptation](https://gamedev-atlas.pages.dev/worlds/3d-diorama/exposure-eye-adaptation)
- **Colour grading / LUT**: final colour look. *Check:* applied after tone mapping; neutral LUT is identity. *Aka:* color grading, lut, 3d lut, grade. *Atlas:* [Color Grading](https://gamedev-atlas.pages.dev/worlds/3d-diorama/colour-grading-lut)
- **White balance**: neutral greys under the scene's light. *Check:* grey card reads grey. *Atlas:* [White Balance](https://gamedev-atlas.pages.dev/worlds/3d-diorama/white-balance)
- **Physical camera (aperture, shutter, ISO)**: exposure and effects from real camera settings. *Check:* DOF and blur follow the settings. *Aka:* Physical Camera. *Atlas:* [Physical Camera](https://gamedev-atlas.pages.dev/worlds/3d-diorama/physical-camera-aperture-shutter-iso)
- **Depth of field / bokeh**: focus falloff and blurred highlight shapes. *Check:* foreground and background handled; no halos. *Aka:* dof, bokeh. *Atlas:* [Depth of Field (Bokeh)](https://gamedev-atlas.pages.dev/worlds/3d-diorama/depth-of-field-bokeh)
- **Motion blur**: blur from movement during exposure. *Check:* per-object; shutter-based length. *Atlas:* [Motion Blur](https://gamedev-atlas.pages.dev/worlds/3d-diorama/motion-blur)
- **Bloom / glare**: bright light spreading. *Check:* energy-conserving and subtle. *Atlas:* [Bloom / Glare](https://gamedev-atlas.pages.dev/worlds/3d-diorama/bloom-glare)
- **Lens flare**: internal lens reflections from bright sources. *Check:* only when a bright source is on screen. *Atlas:* [Lens Flare](https://gamedev-atlas.pages.dev/worlds/3d-diorama/lens-flare)
- **Chromatic aberration**: colour fringes at edges. *Check:* subtle, edges only; off switch. *Atlas:* [Chromatic Aberration](https://gamedev-atlas.pages.dev/worlds/3d-diorama/chromatic-aberration)
- **Vignetting**: darker corners. *Check:* subtle. *Atlas:* [Vignetting](https://gamedev-atlas.pages.dev/worlds/3d-diorama/vignetting)
- **Film grain / sensor noise**: fine noise like real cameras. *Check:* luminance-weighted, temporally varying. *Aka:* Film Grain, grain, noise overlay. *Atlas:* [Film Grain](https://gamedev-atlas.pages.dev/worlds/3d-diorama/film-grain-sensor-noise)
- **Lens distortion**: barrel or pincushion. *Check:* matched to the reference lens. *Atlas:* [Lens Distortion](https://gamedev-atlas.pages.dev/worlds/3d-diorama/lens-distortion)
- **Halation**: red glow around bright edges from film. *Check:* only for film looks. *Aka:* Film Halation. *Atlas:* [Film Halation](https://gamedev-atlas.pages.dev/worlds/3d-diorama/halation)
- **Image stability**: no flicker, crawl or swimming. *Check:* static camera capture over seconds is stable. *Atlas:* [Image Stability](https://gamedev-atlas.pages.dev/worlds/3d-diorama/image-stability)

## Anti-aliasing and temporal

*Next:* `game-lookdev` round 3 (motion); judge from real-fps video, never a still (`media-qa`, verify-and-qa pack).

- **TAA (temporal anti-aliasing)**: jitter and accumulate frames. *Check:* stable edges without blur. *Aka:* Temporal AA (TAA), taa, temporal aa. *Atlas:* [Temporal AA (TAA)](https://gamedev-atlas.pages.dev/worlds/3d-diorama/taa-temporal-anti-aliasing)
- **TAAU / temporal upscaling**: TAA that also raises resolution. *Check:* detail at upscaled output vs native. *Aka:* TAAU Upscaling, taau, tsr, temporal upscaling. *Atlas:* [TAAU Upscaling](https://gamedev-atlas.pages.dev/worlds/3d-diorama/taau-temporal-upscaling)
- **MSAA / FXAA / SMAA**: multisample and post-process AA. *Check:* cost and quality vs TAA. *Aka:* msaa, fxaa, smaa, anti-aliasing. *Atlas:* [Anti-Aliasing](https://gamedev-atlas.pages.dev/worlds/3d-diorama/msaa-fxaa-smaa)
- **Ghosting**: trails behind moving objects from stale history. *Check:* capture a moving object on a contrasting background. *Aka:* Temporal Ghosting. *Atlas:* [Temporal Ghosting](https://gamedev-atlas.pages.dev/worlds/3d-diorama/ghosting)
- **Disocclusion**: newly revealed pixels have no history. *Check:* noisy or blurry edges behind moving objects. *Atlas:* [Disocclusion](https://gamedev-atlas.pages.dev/worlds/3d-diorama/disocclusion)
- **Motion vectors**: per-pixel motion for temporal effects. *Check:* correct for skinned, animated and vertex-moved geometry. *Atlas:* [Motion Vectors](https://gamedev-atlas.pages.dev/worlds/3d-diorama/motion-vectors)
- **Denoising (SVGF / a-trous)**: clean noisy ray-traced results. *Check:* detail preserved; no blotches; history stable. *Aka:* SVGF Denoiser, svgf, a-trous, atrous, denoiser. *Atlas:* [SVGF Denoiser](https://gamedev-atlas.pages.dev/worlds/3d-diorama/denoising-svgf-a-trous)
- **Specular aliasing**: shimmering highlights on bumpy shiny surfaces. *Check:* roughness raised from normal variance (Toksvig / LEAN). *Aka:* shimmer, sparkle, toksvig, lean mapping, specular aa, ndf filtering, specular anti-aliasing. *Atlas:* [Specular Aliasing](https://gamedev-atlas.pages.dev/worlds/3d-diorama/specular-aliasing)
- **Mip mapping**: pre-filtered smaller textures for distance. *Check:* no moiré far away. *Aka:* Mipmapping. *Atlas:* [Mipmapping](https://gamedev-atlas.pages.dev/worlds/3d-diorama/mip-mapping)
- **Anisotropic filtering**: sharp textures at grazing angles. *Check:* 8-16x on ground. *Aka:* Aniso Filtering. *Atlas:* [Aniso Filtering](https://gamedev-atlas.pages.dev/worlds/3d-diorama/anisotropic-filtering)
- **Temporal stability / flicker**: frame-to-frame changes on static scenes. *Check:* frame difference on a still camera near zero. *Aka:* Temporal Flicker, flicker, crawl. *Atlas:* [Temporal Flicker](https://gamedev-atlas.pages.dev/worlds/3d-diorama/temporal-stability-flicker)
- **Blue noise / dithering**: noise with no low-frequency clumps. *Check:* used for sampling and banding removal. *Aka:* Blue Noise, dither, banding. *Atlas:* [Blue Noise](https://gamedev-atlas.pages.dev/worlds/3d-diorama/blue-noise-dithering)

## Geometry and detail

*Next:* `game-lookdev` pillar C; skinning and blend shapes: `bird-rig` (blender-rigs pack) critique sheets.

- **Virtualized geometry / meshlets**: tiny clusters streamed and culled on the GPU. *Check:* triangle density near one per pixel. *Aka:* Meshlets (Nanite), nanite, meshlets, cluster lod. *Atlas:* [Meshlets (Nanite)](https://gamedev-atlas.pages.dev/worlds/3d-diorama/virtualized-geometry-meshlets)
- **Mesh shaders**: GPU stage that emits meshlets directly. *Check:* hardware support and fallback. *Atlas:* [Mesh Shaders](https://gamedev-atlas.pages.dev/worlds/3d-diorama/mesh-shaders)
- **Alpha to coverage**: MSAA-friendly cutout edges. *Check:* soft foliage edges without sorting. *Atlas:* [Alpha-to-Coverage](https://gamedev-atlas.pages.dev/worlds/3d-diorama/alpha-to-coverage)
- **Alpha testing vs alpha blending**: cut out vs see-through. *Check:* cutouts for foliage, blend only for glass and particles. *Aka:* Alpha Test vs Blend. *Atlas:* [Alpha Test vs Blend](https://gamedev-atlas.pages.dev/worlds/3d-diorama/alpha-testing-vs-alpha-blending)
- **Order-independent transparency**: correct layering without sorting. *Check:* overlapping glass and smoke look right. *Aka:* oit, weighted blended oit. *Atlas:* [Order-Independent Transparency](https://gamedev-atlas.pages.dev/worlds/3d-diorama/order-independent-transparency)
- **Hair and fur strands**: individual strands or cards. *Check:* shading model and LOD. *Atlas:* [Hair & Fur Strands](https://gamedev-atlas.pages.dev/worlds/3d-diorama/hair-and-fur-strands)
- **Cloth simulation**: fabric moved by physics. *Check:* no tunnelling; stable at frame drops. *Aka:* Cloth Sim. *Atlas:* [Cloth Sim](https://gamedev-atlas.pages.dev/worlds/3d-diorama/cloth-simulation)
- **Skinning / blend shapes**: bone and morph deformation. *Check:* volume at joints; corrective shapes. *Aka:* Skinning & Blend Shapes, skinning, blend shapes, shape keys, morph targets, linear blend skinning. *Atlas:* [Skinning & Blend Shapes](https://gamedev-atlas.pages.dev/worlds/3d-diorama/skinning-blend-shapes)
- **Silhouette detail**: shape against the sky or background. *Check:* no straight lines where real things are irregular. *Aka:* Silhouette. *Atlas:* [Silhouette](https://gamedev-atlas.pages.dev/worlds/3d-diorama/silhouette-detail)
- **Bevelled edges / edge wear**: rounded edges that catch light. *Check:* highlight on every hard edge. *Aka:* Bevels & Wear, bevel, rounded edges. *Atlas:* [Bevels & Wear](https://gamedev-atlas.pages.dev/worlds/3d-diorama/bevelled-edges-edge-wear)

## Nature

*Next:* `game-lookdev`; wind and growth judged in motion, scatter rules checked from above.

- **Foliage translucency**: light through leaves. *Check:* backlit canopy glows yellow-green. *Aka:* Foliage Glow. *Atlas:* [Foliage Glow](https://gamedev-atlas.pages.dev/worlds/3d-diorama/foliage-translucency)
- **Wind animation (trunk, branch, leaf)**: layered sway at different frequencies. *Check:* gusts propagate; no synchronized swaying. *Aka:* Wind Animation, foliage wind, vertex wind. *Atlas:* [Wind Animation](https://gamedev-atlas.pages.dev/worlds/3d-diorama/wind-animation-trunk-branch-leaf)
- **Grass blades**: individual blades or clumps, not flat cards. *Check:* density and LOD vs distance. *Aka:* grass, instanced grass. *Atlas:* [Instanced Grass](https://gamedev-atlas.pages.dev/worlds/3d-diorama/grass-blades)
- **Procedural scattering**: rules place rocks, plants and debris. *Check:* slope, height, moisture and spacing rules. *Atlas:* [Procedural Scattering](https://gamedev-atlas.pages.dev/worlds/3d-diorama/procedural-scattering)
- **Biome / ecotope rules**: which plants grow where. *Check:* matches real species distributions for the place. *Aka:* Biome & Ecotope Rules. *Atlas:* [Biome & Ecotope Rules](https://gamedev-atlas.pages.dev/worlds/3d-diorama/biome-ecotope-rules)
- **Tree growth models (space colonization, L-systems)**: grow branching structure procedurally. *Check:* branch angles and taper match the species. *Aka:* Tree Growth (L-Systems), l-system, space colonization. *Atlas:* [Tree Growth (L-Systems)](https://gamedev-atlas.pages.dev/worlds/3d-diorama/tree-growth-models-space-colonization-l-systems)
- **Leaf litter**: fallen leaves under trees. *Check:* density follows canopy and wind. *Aka:* Leaf Litter & Detritus. *Atlas:* [Leaf Litter & Detritus](https://gamedev-atlas.pages.dev/worlds/3d-diorama/leaf-litter)
- **Terrain blending**: rocks and objects merging into ground. *Check:* no hard line where object meets terrain. *Atlas:* [Terrain Blending](https://gamedev-atlas.pages.dev/worlds/3d-diorama/terrain-blending-objects-into-ground)
- **Erosion / hydrology**: terrain shaped by water flow. *Check:* valleys drain; rivers run downhill. *Aka:* Erosion & Hydrology. *Atlas:* [Erosion & Hydrology](https://gamedev-atlas.pages.dev/worlds/3d-diorama/erosion-hydrology)

## Audio

*Next:* `media-qa` (verify-and-qa pack; lossless audition, loudness and peaks); spatial behaviour checked in the running game.

- **Spatial audio / HRTF**: 3D positioning, head-related transfer for headphones. *Check:* above/below and front/back distinguishable. *Aka:* hrtf, 3d audio, binaural. *Atlas:* [Spatial Audio (HRTF)](https://gamedev-atlas.pages.dev/worlds/audio/spatial-audio-hrtf)
- **Occlusion / obstruction**: muffling by walls and objects. *Check:* low-pass through walls. *Aka:* audio occlusion, sound occlusion, muffled through walls. *Atlas:* [Audio Occlusion](https://gamedev-atlas.pages.dev/worlds/audio/occlusion-obstruction)
- **Reverb zones / convolution reverb**: room acoustics. *Check:* street, tunnel and room sound different. *Aka:* Reverb Zones, reverb, impulse response. *Atlas:* [Reverb Zones](https://gamedev-atlas.pages.dev/worlds/audio/reverb-zones-convolution-reverb)
- **Doppler effect**: pitch shift from relative motion. *Check:* passing cars. *Atlas:* [Doppler Effect](https://gamedev-atlas.pages.dev/worlds/audio/doppler-effect)
- **Ambience beds**: layered background sound per area. *Check:* never silent; smooth crossfades. *Atlas:* [Ambience Beds](https://gamedev-atlas.pages.dev/worlds/audio/ambience-beds)
- **Randomized variation (pitch, volume)**: avoid machine-gun repetition. *Check:* no identical back-to-back samples. *Aka:* sfx variation, round robin, machine-gun effect. *Atlas:* [SFX Variation](https://gamedev-atlas.pages.dev/worlds/platformer/randomized-variation-pitch-volume)
- **Audio LOD**: cheaper sound far away. *Check:* voice count vs distance. *Atlas:* [Audio LOD](https://gamedev-atlas.pages.dev/worlds/audio/audio-lod)
- **Adaptive / dynamic music**: music follows game state. *Check:* transitions on beat; layers by intensity. *Aka:* Adaptive Music, interactive music, vertical layering, horizontal resequencing. *Atlas:* [Adaptive Music](https://gamedev-atlas.pages.dev/worlds/audio/adaptive-dynamic-music)
- **Sound priority / voice limiting**: cap simultaneous sounds by importance. *Check:* important sounds never culled. *Aka:* Voice Limiting, voice stealing, voice limit. *Atlas:* [Voice Limiting](https://gamedev-atlas.pages.dev/worlds/audio/sound-priority-voice-limiting)

## Production and quality

*Next:* `look-change` for visible changes, `game-headless-qa` for gates, `eval-blind` (meta-and-specialized pack) for blind review.

- **Kill switches / feature flags**: turn a feature off to get the old output. *Check:* off equals previous output. *Aka:* Kill Switches, feature flag, kill switch, toggle. *Atlas:* [Kill Switches](https://gamedev-atlas.pages.dev/worlds/profiler/kill-switches-feature-flags)
- **A/B captures**: matched before and after images. *Check:* same pose, time, settings and build flags. *Aka:* before and after, ab captures. *Atlas:* [A/B Captures](https://gamedev-atlas.pages.dev/worlds/profiler/a-b-captures)
- **Blind review**: judges pick without knowing which is new. *Check:* randomized, labels hidden, verdict recorded. *Atlas:* [Blind Review](https://gamedev-atlas.pages.dev/worlds/profiler/blind-review)
- **Reference matching (photo targets)**: compare against real photos. *Check:* side by side at the same view and light. *Aka:* Photo Reference. *Atlas:* [Photo Reference](https://gamedev-atlas.pages.dev/worlds/profiler/reference-matching-photo-targets)
- **Look development**: tuning materials and light in a controlled scene. *Check:* turntable under neutral and target light. *Aka:* Look Dev, lookdev, turntable. *Atlas:* [Look Dev](https://gamedev-atlas.pages.dev/worlds/profiler/look-development)
- **Telemetry / heatmaps**: record where players go and what they do. *Check:* privacy reviewed; question decided before collecting. *Aka:* Telemetry & Heatmaps. *Atlas:* [Telemetry & Heatmaps](https://gamedev-atlas.pages.dev/worlds/profiler/telemetry-heatmaps)
- **Playtesting**: watch real players. *Check:* observe silently; note where they stall. *Atlas:* [Playtesting](https://gamedev-atlas.pages.dev/worlds/profiler/playtesting)
- **Crash reporting**: automatic crash capture with stacks. *Check:* symbolicated; grouped; rate per session. *Atlas:* [Crash Reporting](https://gamedev-atlas.pages.dev/worlds/profiler/crash-reporting)
- **Bisecting regressions**: binary search over commits for the one that broke it. *Check:* reproducible test first. *Aka:* git bisect, bisect. *Atlas:* [Git Bisect](https://gamedev-atlas.pages.dev/worlds/profiler/bisecting-regressions)
- **Visual regression testing**: automated image comparison in CI. *Check:* tolerance and masked regions stated. *Aka:* Visual QA, screenshot diff, image diff test. *Atlas:* [Visual QA](https://gamedev-atlas.pages.dev/worlds/profiler/visual-regression-testing)

## Pawstack terms: lookdev, rigging and pipeline

*Next:* per term. These are words this pack's skills use that the 308-term vocabulary does not define; no Atlas demo exists for them.

- **Unmotivated fill**: light added to brighten shadows with no source in the scene (flat ambient, unoccluded hemisphere, world rim lights, shadow-lift hacks); it makes shadows milky and the image flat. *Check:* remove each term behind a switch and compare captures; open shade should sit 2-3 stops under sunlit faces outdoors. *Aka:* fake fill, ambient floor, shadow lift. *Next:* game-lookdev pillar A.
- **Key / fill ratio**: brightness of the main light against the light filling its shadows; low ratios read bright and open (high-key), high ratios moody (low-key). *Check:* measure lit vs shadowed luminance on a neutral surface; roughly 1.5:1-3:1 high-key, 6:1-16:1 low-key. *Aka:* lighting ratio, high-key, low-key, chiaroscuro. *Next:* game-lookdev pillar B.
- **Practical light**: a light whose source is visible in the scene (lamp, sign, screen, window) and so justifies the light it casts. *Check:* every artificial light maps to a visible practical or an opening. *Aka:* practicals, motivated light. *Next:* game-lookdev pillar B.
- **Three-point lighting**: key, fill (or negative fill) and back/rim light on a subject to model its form and separate it from the background; for characters and cutscenes, not world geometry. *Check:* rim light never fires inside occluded areas or onto world surfaces. *Aka:* key light, fill light, rim light, kicker, rembrandt, butterfly lighting, short lighting, broad lighting. *Next:* game-lookdev pillar B.
- **Gobo / light cookie**: a pattern projected through a light (blinds, leaves, railings) to break up flat surfaces at almost no cost. *Check:* pattern scale matches the motivating object and moves with it. *Aka:* gobo, cookie, light cookie. *Next:* game-lookdev pillar B.
- **Value hierarchy / squint test**: brightness arranged so the eye reads the focal point first, the path second and the rest last; checked by shrinking the frame to a small grey thumbnail. *Check:* `lookdev_check.py squint`: the intended anchor reads first in the thumbnail. *Aka:* squint test, focal anchor, value structure. *Next:* game-lookdev pillar B.
- **Raking light**: light skimming a surface at a low angle so every bump, chip and pore casts a shadow. *Check:* worn relief visible in a grazing-angle capture. *Aka:* grazing light, side light. *Next:* game-lookdev pillar B.
- **EV / EV100**: exposure value: a log2 brightness scale where one step doubles or halves light; EV100 is the value at ISO 100, used for physical exposure. *Check:* exposure limits and adaptation speed stated in EV. *Aka:* exposure value, stops. *Next:* game-lookdev pillar A.
- **Path to white**: how very bright coloured light desaturates toward white as it brightens, as film and eyes do; naive per-channel clipping instead turns it flat yellow, magenta or cyan. *Check:* `lookdev_check.py curve` stress rows: saturated emitters approach white. *Aka:* notorious six, hue skew, highlight desaturation. *Next:* game-lookdev pillar F.
- **Toe and shoulder (H&D curve)**: the soft dark end (toe) and bright end (shoulder) of a film-like tone curve; the Hurter-Driffield curve is film's density-vs-exposure plot. *Check:* `lookdev_check.py curve`: f(0)=0, smooth joins, monotonic, grey anchored, reaches white. *Aka:* h&d, hurter-driffield, toe, shoulder, sensitometric curve. *Next:* game-lookdev pillar F.
- **Henyey-Greenstein phase function**: a one-parameter model of how much light scatters forward vs backward in fog (g near 0.7-0.8 gives strong glow around a low sun). *Check:* fog brighter looking toward the light than away. *Aka:* hg phase, phase function, forward scattering. *Next:* game-lookdev pillar E.
- **Beer-Lambert absorption**: light fading exponentially with distance through a medium, faster for some colours (water drops red first). *Check:* colour shift grows with depth or distance. *Aka:* beer's law, extinction. *Next:* game-lookdev pillar D.
- **Porosity wetness**: porous surfaces (asphalt, stone, concrete) darken and lose roughness when wet because water fills their pores; metal and glass only gain a thin water film. *Check:* wet porous albedo near 0.45-0.60x dry; metals unchanged under the film. *Aka:* porous wetness, wet darkening. *Next:* game-lookdev pillar D.
- **Micro-bevel / chamfer**: a small rounded or angled edge (4-8 mm on architecture) that catches a highlight; real edges are never mathematically sharp. *Check:* grazing capture shows a thin highlight on hard edges. *Aka:* micro bevel, chamfer, arris. *Next:* game-lookdev pillar C.
- **Detritus**: litter, leaves, grit and stains that collect where wind, water and people trap them (corners, gutters, steps), never spread evenly. *Check:* clusters sit in plausible traps; open walkways stay cleaner. *Aka:* litter, grime, street dirt. *Next:* game-lookdev pillar C.
- **Desire line**: the path people actually walk, worn into a surface (polished stair centres, paths across grass). *Check:* wear peaks where traffic goes, not uniformly. *Aka:* walking corridor, traffic wear. *Next:* game-lookdev pillar C.
- **Light portal**: a hint at a window or door telling the renderer where sky light enters a room, cutting noise and leaks. *Check:* interiors lit from openings, no sky leaking through walls. *Aka:* sky portal, portal light. *Next:* game-lookdev pillar A.
- **Turnaround sheet**: matching orthographic views (front, back, left, right) of one subject at the same scale, used as modelling and rigging reference. *Check:* `align_turnaround.py check` passes; crown and feet on the same rows. *Aka:* turnaround, model sheet, orthographic views, 4-view. *Next:* turnaround-sheets.
- **T-pose / A-pose**: neutral rigging poses: arms straight out sideways (T) or angled down about 45° (A); quadrupeds use a standing bind pose instead. *Check:* limbs fully visible, symmetric, nothing crossing the body. *Aka:* tpose, apose, t-pose, a-pose. *Next:* turnaround-sheets.
- **Bind pose**: the pose a mesh is in when it is attached to its skeleton; all deformation is measured from it. *Check:* rest pose matches the mesh; applying the armature at frame 0 changes nothing. *Aka:* rest pose. *Next:* bird-rig.
- **Armature / rig**: the skeleton of bones (plus controls) that moves a mesh; deform bones move vertices, helper bones only drive others. *Check:* every deform bone has weighted vertices; helpers deform nothing. *Aka:* skeleton, rig, bones, deform bones. *Next:* bird-rig.
- **Weight painting**: assigning how strongly each bone moves each vertex; weights per vertex normally sum to 1. *Check:* zero unweighted vertices; no rigid shelves or tearing at extreme poses. *Aka:* vertex weights, skin weights, unweighted vertices. *Next:* bird-rig.
- **Mesh swap**: replacing one mesh with another that shares the same skeleton at a moment the change cannot be seen (a bird's folded-wing mesh for its open-wing mesh at takeoff). *Check:* no pop in a frame-by-frame view of the swap. *Aka:* dual mesh, model swap. *Next:* bird-rig.
- **Foot slip**: a planted foot moving relative to the ground; the most visible animation fault. *Check:* foot world velocity near zero while in contact. *Aka:* foot sliding, skating. *Next:* bird-rig; Root motion.
- **Critique sheet / contact sheet**: a grid of frames from an animation or render laid out on one image for inspection. *Check:* frames sharp (motion blur off), extreme poses included, every panel opened. *Aka:* contact sheet, critique sheet, frame strip. *Next:* bird-rig; media-qa.
- **glTF / GLB**: the standard open format for 3D scenes and models; GLB is the single-file binary form. *Check:* file opens in Blender or a glTF viewer; scale, up-axis and facing as expected. *Aka:* gltf, glb. *Next:* bird-rig; game-headless-qa.
- **EEVEE / Cycles**: Blender's two renderers: EEVEE is real-time rasterised, Cycles is path-traced and slower but physically closer. *Check:* name the renderer and version in every capture manifest. *Aka:* eevee, cycles, blender renderer. *Next:* bird-rig; game-lookdev.
- **Headless run**: running an engine or tool without a window (blender -b, godot --headless) for scripts, imports and tests. *Check:* exits zero, prints a positive smoke marker, logs no script errors. *Aka:* headless, background mode. *Next:* game-headless-qa.
- **Smoke marker**: a line a test run prints only when the real work happened, so success is positive evidence instead of just exit 0. *Check:* remove the fixture and the marker disappears. *Aka:* positive marker. *Next:* game-headless-qa.
- **Loudness (LUFS) / true peak**: perceived loudness in LUFS and the highest inter-sample level in dBTP; the numbers audio review is judged on. *Check:* `ffmpeg -af ebur128` on the lossless file. *Aka:* lufs, true peak, dbtp, ebu r128. *Next:* media-qa.
