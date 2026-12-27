<!-- Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853, plugins/z-stack/skills/game-cinematic/references/aging-and-roughness.md. Licence notice: NOTICE.md in this skill's folder. -->
# Roughness-First Surface Contrast & Anthropogenic Aging ("Scratches of Time")

Concrete rules for pillar C (materials, roughness and wear): turning mathematically perfect CG surfaces into materials shaped by decades of human contact, footwear, weather, and gravity.

---

## 1. Roughness-First Lookdev

Human eyes judge physical realism and surface history **primarily from how specular roughness breaks up grazing light**, not from base color smudges.

1. **Audit roughness dynamic range first:**
   - Render a **roughness-only AOV** (0.0 black mirror → 1.0 white chalk).
   - If stone, concrete, stucco, wood, or plaster shows a uniform grey band (e.g., `0.78–0.85` everywhere due to a shader clamp), light will read flat and synthetic no matter how sharp the albedo texture is.
   - Remove artificial minimum-roughness floors where wear, moisture, or polishing physically occur.
2. **Three-frequency roughness layering (world-space + surface-local):**
   - **Macro (2–12 m):** broad weather exposure, moisture patches, sunlit fade vs. sheltered grime, foot/vehicle lane corridors.
   - **Meso (15–80 cm):** slab-to-slab pour variation, joint mortar, puddle rims, localized oil/coffee/water stains, wear paths across individual steps.
   - **Micro (2–40 mm):** exposed stone aggregate, concrete pores, wood grain, fine abrasion scratches, troweling marks—modulated via high-frequency detail normal/roughness maps.
3. **Couple all micro-detail to Specular Anti-Aliasing:**
   - Adding micro-scratches, chamfered edges, and sharp roughness transitions will shimmer under camera motion unless normal variance is folded into GGX roughness (Tokuyoshi & Kaplanyan projected-space NDF filtering):
     ```text
     sigma2 = min(0.5 * (dot(dpdx(N), dpdx(N)) + dot(dpdy(N), dpdy(N))), 0.18)
     rough_eff = sqrt(clamp(rough * rough + sigma2, 0.0009, 1.0))
     ```
   - Filter every procedural band/chip/crack by pixel footprint (`fw = max(length(dpdx(P)), length(dpdy(P)))`) so sub-pixel details blend smoothly to their spatial mean instead of aliasing.

---

## 2. Eliminating "Too Perfect" Edges (Micro-Bevel / Chamfered Arris)

Nothing screams CG faster than a razor-sharp 90° geometric edge—especially on stairs, kerbs, stone steps, and architectural trim. Real masonry, cast concrete, timber, and metal *never* hold a zero-radius mathematical corner.

| Strategy | When to use | Implementation |
|---|---|---|
| **1-segment chamfered geometry** (4–8 mm bevel) | Hero stairs, entry stoops, curbs, plinths, railings, foreground props | Emit a 45° chamfer strip (or rounded bullnose) along leading edges with smooth-weighted normals so grazing light catches a broken specular highlight line. |
| **Edge-distance shader normal bevel** | Instanced/procedural kits where vertex budget is tight | Pass distance-to-arris (`d_edge`) in vertex attributes or UV channel; blend surface normal smoothly toward the 45° edge bisector within `r = 5–10 mm`, perturbed by spall noise. |
| **Ray-traced Bevel node / baked curvature normal** | Offline lookdev (Blender Cycles) or baked hero assets | Use Cycles Bevel node (`radius 0.004–0.008 m`) or bake high-poly chamfer + curvature mask to low-poly normal/wear textures. |

---

## 3. Flagship Pattern: Aging Stairs & Stoops (Walked by Thousands of People)

Stairs fail photorealism when every step is an identical crisp box with uniform roughness. Real stairs carry an unmistakable **human traffic signature** across four distinct anatomical zones:

### Required Semantic Coordinates (Emit in Mesh/UV or Compute Locally)
Avoid generic world-space noise alone. Give stair shaders three step-local scalars:
1. **`u_across` (`0..1`)**: normalized position across the stair width (`0` and `1` at side cheek walls/railings; `0.5` down the walking center; or dual peaks at `0.30` and `0.70` on wide two-way public/subway stairs).
2. **`d_nosing` (meters)**: distance back from the leading front edge of each tread (`0.0` at the front arris, increasing toward the back riser cove).
3. **`h_riser` (meters)**: height above the tread directly below (`0.0` at the inside tread-riser corner, increasing up to the next nosing underside).

### The Four Physical Wear Zones on Every Step
| Zone | Spatial mask | Roughness change | Normal / Geometry change | Albedo & Cavity change |
|---|---|---|---|---|
| **1. Central Walking Corridor (Desire Line)** | Gaussian/bell peak across `u_across` (width ~50–65% of stair; dual-lane on wide public flights) × mid-to-front tread (`0.02..0.22 m` from nosing), varied slightly per step | **Drops sharply** (stone/concrete polishes from ~0.85 matte down to **0.38–0.55 satin**; painted wood wears to matte exposed fiber or burnished grain) | Subtle micro-cupping/polish flattening high-frequency grit; micro-scratches oriented mostly **along walking direction** | Slightly lighter/exposed aggregate on concrete/granite, or darkened compacted shoe-oil sheen in heavy urban transit; subtle per-step variation |
| **2. Leading Nosing Edge (Arris)** | `d_nosing < 0.035 m`, weighted strongest across the traffic corridor | **Most polished spot** on the step (`~0.32–0.48`) where soles pivot and roll off | **4–8 mm chamfer/bevel** catching grazing specular + **localized spalling/chips** (5–25 mm jagged recesses, ~10–25% of edge length broken up irregularly) | Exposed fresher/darker inner aggregate inside chips; subtle yellow/safety-paint abrasion if painted nosing strip exists |
| **3. Tread-Riser Inner Cove & Cheek-Wall Margins** | `u_across < 0.14` or `> 0.86`, and back corner `d_nosing > tread_depth - 0.05 m` / `h_riser < 0.04 m` | **Stays high chalky matte (`0.84–0.96`)**—shoes never polish corners | Fine settled grit, dust grain, or micro-debris bump | Darkened albedo (15–35% darker dirt/grit band) + **strong micro-cavity AO** (0.35–0.65); faint green moss/algae hint in sheltered damp outdoor corners |
| **4. Riser Face (Toe-Kick & Drip Band)** | Lower `h_riser = 0.02..0.11 m` across walking corridor + top `0.02 m` under overhanging nosing lip | Slight rubber-scuff roughness shift (matte black rubber marks ~0.60–0.75 vs. dusty masonry ~0.88) | Subtle horizontal scuff marks where shoe toes strike; shadow line under nosing overhang | Dark rubber toe-kick streaks concentrated in walking corridor; faint vertical water-runoff drip trails beneath overhanging nosing |

### Step-to-Step Variation (Breaking Procedural Repetition)
- Hash each step index (`step_id`) to subtly vary:
  - Slight tone/pour shift (`±4–7%` albedo) and hairline crack occurrence (only 15–30% of steps get a distinct crack, never every single step).
  - Spall/chip placement along the nosing (non-periodic across steps so adjacent steps never show identical chip silhouettes).
  - Higher wear intensity on the bottom 2–3 steps (where street grit enters on shoes) and landing transition zones.

---

## 4. Universal Human-Use Wear Map (Every Other Surface in a Scene)

Apply the exact same *"where do hands, feet, wheels, rain, and gravity touch?"* rule across the whole scene:

- **Walkways, floors & thresholds:** heavier polish/soiling at doorways, corners, and crosswalk funnels; packed dirt in expansion joints; occasional repaired/replaced newer slabs (`±10%` lighter, cleaner) breaking uniform age.
- **Handrails & balustrades:** top grasp surface burnished smooth (low roughness, rubbed metal patina or worn paint exposing primer/substrate); underside and post bases hold dust, oxidation, and dark cavity grime.
- **Doors, frames & walls near reach height (0.8–1.4 m):** finger-oil sheen (`roughness -0.15`) and micro-scratches around handles/push-plates; kick-plate scuffs along the bottom 15 cm.
- **Curbs, plinths & exterior bases:** chipped top arris facing traffic; gutter grime/splash-back darkening rising 20–45 cm from ground; salt efflorescence or damp capillary dark band near wet bases.
- **Facades & overhangs:** gravity-driven dark drip trails starting under window sills, ledges, and fasteners; stronger paint fade/chalking on sun-facing elevations; sheltered under-eave crevices stay dusty matte.
- **Roads & parking:** dark tire-track polish/oil corridors centered in each lane; lighter dusty aggregate at edges/gutters; faded/chipped thermoplastic markings mostly worn through inside wheel tracks.

---

## 5. Environmental Detritus, Street-Level Litter & Urban Stains (Trash, Dirt, Urine/Liquid Runoff, Oil, Weeds)

Even worn stone and aged stairs look like an empty museum diorama if every corner is scrubbed clean. Real lived-in environments accumulate **detritus and urban grime strictly where wind, gravity, water, and human habits trap them**—never scattered uniformly in open space.

*Gate density during the whole-game analysis (step 1):* full urban grime for gritty cities, alleys, transit stations, and backstreets; light leaf/dust/joint grit for affluent plazas or interiors; setting-appropriate debris for non-urban worlds.

### A. Where Debris & Stains Physically Collect (Anchor Rules)
| Detail type | Physical trap / placement zones | Visual & PBR signature (albedo, roughness, normal, cavity—never baked light) |
|---|---|---|
| **Wind-trapped trash & litter** | Curb flow lines, storm-drain grates, recessed doorway alcoves, stair cheek-wall corners, fence bases, bench/dumpster legs | Crumpled receipts, flattened paper cups/cans, wrappers, cigarette butts, torn flyers/stickers, dead leaves and twigs clustered in leeward pockets—**never** evenly spaced on open asphalt. |
| **Accumulated dirt, grit & silt** | Wall-to-ground plinth seams, tread-riser inner coves, sidewalk scoring joints, gutter corners, steps nearest the street | Fine wedge of matte granular grit (`roughness 0.88–0.98`), subtle bump/height fill, darkened crevice cavity AO (`0.35–0.65`). |
| **Liquid & urine runoff stains** | Sheltered alley corners, dark stair cheek walls, recessed doorways, bridge/overpass pier bases, utility boxes, dumpster pads | Gravity-driven vertical dark streak starting ~0.4–0.9 m up the wall and fanning into an irregular capillary puddle stain across the slab below. **Fresh/damp:** porous darkening (`0.45–0.60×` albedo) + lower satin/wet roughness (`0.18–0.40`). **Dried:** faint dark-amber/mineral stain with a subtle pale chalky salt/mineral tide-line rim (`roughness 0.82–0.92`). |
| **Trodden gum, coffee/grease & motor oil** | Bus stops, shop entrances, stair landings (gum/coffee); parking bays, curbs, alleys (oil/grease); ledges & lamp bases (bird droppings) | Gum: clustered 1–4 cm flattened dark-to-grey discs (`roughness 0.55–0.75`). Oil/grease: dark low-roughness blotches (`0.15–0.35`) with optional subtle thin-film iridescence on damp asphalt. |
| **Opportunistic weeds & moss** | Asphalt/concrete expansion cracks, shaded damp stair corners, curb joints, unwalked base seams | Sparse, stunted tufts sprouting **only** out of cracks/joints where soil and moisture collect—never clean grass mats piercing solid concrete. |

### B. High-FPS Implementation (60–120+ FPS)
1. **Stains & grime cost nearly nothing (`< 0.2 ms`):** Author urine/liquid runoff, oil blotches, trodden gum, salt tide lines, and plinth dirt via **deferred/projected decals** or **anchored shader masks** (using kerb/wall/stair-corner distance fields), filtered by pixel footprint `fw` so they fade cleanly to their mean at distance with zero aliasing.
2. **Micro-trash & leaf clusters via GPU-instanced scatter (`1–2` draw calls):** Batch low-poly litter, cigarette butts, dead leaves, and crack weeds into instanced meshes anchored deterministically to curb corners, doorway recesses, and stair margins, with aggressive **distance culling (15–35 m)** and **screen-space contact shadows** so tiny trash never floats above the pavement.
3. **Avoid uniform "noise dirt":** Group detritus into believable localized clusters (a bus stop, an alley corner, a stairwell landing, a storm drain) while leaving active sweeping/walking paths relatively clear—contrast between clean trodden zones and filthy trapped corners is what makes scenes feel real.

---

## 6. Strict PBR Aging Guardrails

1. **Never paint shadows or directional highlights into albedo.** If you need a dark crevice, put it in **cavity AO** + real **grime albedo** (physically dark dirt reflectance, not black `0.0`); if you need an edge highlight, put it in **beveled normals + lower roughness**.
2. **Respect physical dielectric albedo floors:** Even dark soot/rubber scuffs rarely drop below `0.03–0.05` linear reflectance; wet aged concrete stays around `0.06–0.18` linear.
3. **Keep wear legible at gameplay distance AND close-up:** Combine macro wear corridors (readable at 5–20 m) with meso chips/scuffs (1–5 m) and micro pores/scratches (< 1.5 m), fading smoothly by pixel footprint.
