# Mechanical Kinematics, Actuator & Surface-Clearance Rigging Guide

Read during **Stage 1 & Stage 3** whenever an object has articulated linkages, hydraulic cylinders, rotating waist/turret joints, or mirrored armor plating (legged robots, robotic arms, excavator booms, camera gimbals, foldable stands). Import shared builders from `src/core/kinematics.ts` instead of duplicating local strut/link helpers.

---

## 1. Rigid-Body Polar Forward Kinematics (Zero Rubber Stretching)

Never linearly interpolate joint vertex coordinates across an extension slider (`0% -> 100%`), which silently elongates links.
- Define constant metric bone lengths (`FEMUR_LEN`, `MID_LEN`, `UPPER_ARM_LEN`, etc.) and drive every child joint strictly via angle interpolation `THREE.MathUtils.lerp(minRad, maxRad, extT)`:
  - `child = parent + [cos(angle) * LEN, sin(angle) * LEN, 0]` (or plane equivalents).
- Compute assembled `hipHeight` / base elevation directly from the minimum local Y across all limb chains (`-lowestFootY + cleatOffset`) so every pose remains cleanly seated on `y = 0` (`minY = 0.00000m`).

---

## 2. Hydraulic Actuator Rules (`1 Joint = 1 Actuator` & Telescoping Invariant)

Every hydraulic damper (`addCenteredHydraulicStrut`) must cross **exactly one** rotary hinge joint connecting Link `i` -> Joint `i` -> Link `i+1`:
- **Never span two rotary joints** with one cylinder unless explicitly designed as a fixed bellcrank pushrod, and never leave floating/unanchored cylinder rods.
- **Solve `minSpan` and `maxSpan` across all `slider` extremes (`0%..100%`) before writing code**, choosing constant `fixedSleeveLen` and `fixedRodLen` that satisfy:
  1. **No Pulling Apart**: `fixedSleeveLen + fixedRodLen >= maxSpan + 0.004` (`>= 4 mm` piston overlap inside barrel at full extension).
  2. **No Poking Past Clevis**: `Math.max(fixedSleeveLen, fixedRodLen) <= minSpan - 0.002` (barrel and chrome rod never pierce behind the opposite pin eye at full retraction).
  3. **Joint Hub Clearance**: `pointToSegmentDistance(jointCenter, a, b) >= jointHubRadius + 0.0015` across `0%..100%` so the cylinder never slices through hinge drums.
- Pass `{ label, hubCenter, minHubRadius }` to `addCenteredHydraulicStrut` so `verify-glb.mjs` automatically validates every pose in headless sweep checks.

---

## 3. Surface-Proud Clevises, Trim-Before-Hub & Socket Offsets

- **Surface-Proud Clevises**: Never bury clevis ears or pins inside link geometry. Require:
  ```text
  clevisNormalStandoff >= parentLinkHalfThickness + bodyRadius * 1.25
  ```
  Use `addClevisPedestal(..., { label, parentHalfHeight })` so the slim pedestal stops cleanly at the clevis eye boss collar without enveloping the cylindrical pin, and `verify-glb.mjs` enforces `standoff >= parentHalfHeight + bodyRadius * 1.15` automatically across all poses.
- **Trim-Before-Hub Armor Links (`addCleanArmorLink`)**: Stop beveled armor links `3–6 mm` short of hinge centers (`trimEnds`) with width `<= jointHubWidth` so chamfered link corners never protrude as sharp wedges inside circular joint drums.
- **Hip / Socket Clearances**: Space articulated limb housings outside pelvis/torso socket collars (`legOffset >= socketLength + chamferClearance`) and trim the inner face of thigh/arm hulls slightly distal to the pivot (`+2..6 mm`) so rotating `-25°..+45°` never intersects the socket collar rim.
- **Seam-Free Multi-Tier Sleeves (`addMachinedSocketSleeve`)**: Prefer stepped solid `CylinderGeometry` (`>= 48` segments) + `TorusGeometry` collars over overlapping `HollowLatheGeometry` cylinders when coaxially mating turntable shafts, avoiding `phi=0` seams and Z-fighting.

---

## 4. Bilateral Mirror Discipline & Rotating Waist Hierarchies

- **Bilateral Mirror Geometry**: For sculpted asymmetric outer armor (pauldrons, cheek cowls, grippers), use `createMirroredTriangleCollector(tracker, side)` from `../core/kinematics.ts` (parameterizes `x * side` and flips triangle winding when `side === -1` so normals never invert). Align neutral paired shields straight along `Z` (`rotation = (0, 0, 0)`) coaxially with `shoulderBoss`, leaving explicit `>= 6 mm` rear/top clearance behind adjacent front manipulator joints.
- **Waist / Turret Pivots (`Waist Yaw`)**: Group all upper-body parts (`neck-swivel-ring`, torso, battery pack, head cowl, pauldrons, upper arms) inside a single `waistPivot` `THREE.Group` located at the swivel axis `(0, waistY, waistZ)`.
  - Mark every `PartSpec` inside `waistPivot` with `explodeSpace: 'world'` so `Exploded Assembly` keeps clean orthogonal/radial separation at any yaw angle.

---

## 5. Functional-First Detailing

Omit purely decorative interior lattices, overlapping fake inner struts, or proud flank pipes whenever they obscure mechanical actuators, cause bevel Z-fighting, or risk colliding with moving joints. Keep clean functional hardware (louvre vents, structural trusses, cylindrical power drums, tread cleats).
