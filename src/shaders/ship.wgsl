// 3D ship-hull mesh pass. Hulls are instanced procedural part-assemblies
// (hull/bake.ts) positioned in screen pixels like rocks, with three ship
// rotations: heading (screen-plane), a fixed camera tilt that leans the hull
// so its 3D form reads under the top-down camera, and roll for continuous
// banking (replaces the 5-frame sprite bank flip). Shares the frame uniform
// layout with the other passes: resolution .xy, time .z, depth scale .w.

struct VSIn {
  @location(0) inst_loc: vec4f, // [cx, cy, radius(px), roll]
  @location(1) inst_att: vec4f, // [heading, tilt, wavePhase, bendCurve]
  @location(2) inst_art: vec4f, // [amp, freq, headStiff, segLen]
  @location(3) inst_col: vec4f, // team tint rgb + master alpha (cloak)
  @location(6) pos: vec3f,      // mesh vertex (fixed loc, see mesh-pass.ts)
  @location(7) nrm: vec3f,      // flat face normal
  @location(8) col: vec3f,      // baked part colour; components > 1 = emissive
}

struct VSOut {
  @builtin(position) position: vec4f,
  @location(0) normal: vec3f,
  @location(1) color: vec4f,
  @location(2) baseCol: vec3f,
  @location(3) localPos: vec3f,
  @location(4) tissue: vec4f, // [hull px when organic, 1-3 eye pupil or 4 throat, u, v;
                              //  on a limb, u its finish and v the inside of its curl]
  @location(5) look: vec4f,   // [gaze x, gaze y, lid, reach]
  @location(6) moult: vec3f,  // [heat, how new this part is, how far cast off;
                              //  on a pilot's hull, how hot its tips are]
}

// Per-vertex rig (hull/bake.ts rigRow) and the per-ship state that plays it.
struct RigIn {
  @location(4) state: vec4f, // [drag x, drag y, clench, gaze angle]
  @location(5) change: vec4f, // [moult: 1 just begun .. 0 settled, heat or -1: went dark, first limb row,
                              //  rend: 0 whole .. 1 all of it torn off and burnt]
  // [pivot x, pivot y, reach, kind: 0 limb 1 eye 2 jaw 3 throat], and the kind
  // carries +8 on a part this form sprouts, +16 on one it casts off.
  @location(9) root: vec4f,
  @location(10) play: vec4f, // [phase, swing, grip, lag, or 4 and up on a tentacle: finishOf]
  @location(12) arm: vec4f, // [heading, curl, length or 0 for a blade, its place among the limbs]
  // A limb with bones has below 0 in `arm.z`, and other things in the rest: `onBone`.
}

// Spine articulation: a travelling lateral wave nose→tail plus a parabolic
// turn lean, both zero forward of headStiff. Returns [offset, slope] — the
// x displacement at spine coordinate y and its d/dy for the normal fix.
// Mirror of hull/articulation.ts spineOffset — keep in sync.
fn spineDeform(y: f32, phase: f32, curve: f32, art: vec4f) -> vec2f {
  let amp = art.x; let freq = art.y; let headStiff = art.z; let segLen = art.w;
  // segLen > 0: hinge mode — snap to segment centres so plates stay rigid.
  let yq = select(y, (floor(y / segLen) + 0.5) * segLen, segLen > 0.0);
  // Envelope 0 at head → 1 at the tail (-1.1). Explicit clamp+hermite: the
  // edges are reversed, so spell smoothstep out rather than rely on it.
  let t = clamp((yq - headStiff) / (-1.1 - headStiff), 0.0, 1.0);
  let env = t * t * (3.0 - 2.0 * t);
  let d = headStiff - yq;
  let aft = step(yq, headStiff);
  let offset = sin(yq * freq - phase) * amp * env + curve * d * d * aft;
  let slope = cos(yq * freq - phase) * amp * freq * env - 2.0 * curve * d * aft;
  return vec2f(offset, slope);
}

// How every limb is bent, worked out in render/overlay/limbs.ts: one row of
// four vec4 each, its stretch and then the angle of JOINTS joints.
const JOINTS = 15;
/** The `rend` at which a dying body bursts: REND_BURST in render/overlay/ships.ts. */
const BURST_AT = 0.63;
@group(0) @binding(1) var<storage, read> limbs: array<vec4f>;

/** Turn of limb `row` at joint `i`, in radians clockwise from its rest. */
fn joint(row: i32, i: i32) -> f32 {
  if (row < 0 || i == 0) { return 0.0; }
  return limbs[row * 4 + i / 4][i % 4];
}

fn turnAt(row: i32, s: f32) -> f32 {
  let x = clamp(s, 0.0, 1.0) * f32(JOINTS);
  let i = min(i32(x), JOINTS - 1);
  return mix(joint(row, i), joint(row, i + 1), x - f32(i));
}

/** A limb with bones (render/overlay/arms.ts). Its row is the turn and the shift
 * of the upper arm, the forearm and the hand, then how its fingers bend: by how
 * much, and how much more as they drum. */
fn onBone(row: i32, rig: RigIn, clock: f32, v: VSIn) -> VSIn {
  var out = v;
  if (row < 0) { return out; }
  let grasp = limbs[row * 4 + 3];
  if (rig.arm.y > 0.0) {
    // A finger bends up from its knuckle along an arc of its own length.
    let f = max(grasp.x + grasp.y * sin(clock * 2.0 - rig.play.z), 0.02);
    let p = rig.arm.y;
    let ahead = vec2f(sin(rig.arm.x), cos(rig.arm.x));
    let c = cos(f * p); let s = sin(f * p);
    out.pos = v.pos + rig.play.y * vec3f(ahead * (s / f - p), (1.0 - c) / f);
    let n = dot(v.nrm.xy, ahead);
    out.nrm = vec3f(v.nrm.xy + ahead * (n * (c - 1.0) - v.nrm.z * s), n * s + v.nrm.z * c);
  }
  let b = -1.0 - rig.arm.z;
  let i = min(i32(b), 1);
  let m = mix(limbs[row * 4 + i], limbs[row * 4 + i + 1], b - f32(i));
  let turn = mat2x2f(m.x, -m.y, m.y, m.x);
  out.pos = vec3f(turn * out.pos.xy + m.zw, out.pos.z);
  out.nrm = vec3f(turn * out.nrm.xy, out.nrm.z);
  return out;
}

@vertex
fn vsRigged(in: VSIn, rig: RigIn) -> VSOut {
  let clock = in.inst_att.z;
  var moved = in;
  let arm = in.pos.xy - rig.root.xy;
  let age = floor(rig.root.w / 8.0);
  let kind = rig.root.w - age * 8.0;
  let sprouts = f32(age == 1.0);
  let sheds = f32(age == 2.0);
  // Every part turns in its own time, so a body comes apart limb by limb.
  let late = fract(abs(rig.play.x) * 0.73) * 0.4;
  let k = smoothstep(late, late + 0.6, 1.0 - rig.change.x);
  let limb = kind < 0.5 && rig.root.z > 0.0;
  let first = i32(rig.change.z);
  let row = select(-1, first + i32(rig.arm.w), first >= 0);
  // A new limb uncoils like a fern; an old one curls up as it withers.
  let furl = sprouts * (1.0 - k) * 3.4 + sheds * k * 2.2;
  var side = vec2f(0.0);
  if (limb && rig.arm.z > 0.0) {
    // Follow the centre line at rest and as posed, and carry the skin across.
    let roll = furl * select(-1.0, 1.0, rig.arm.y >= 0.0);
    var long = 1.0;
    if (row >= 0) { long = limbs[row * 4].x; }
    var rest = rig.root.xy;
    var posed = rig.root.xy;
    for (var i = 0; i < JOINTS; i++) {
      let from_ = f32(i) / f32(JOINTS);
      if (from_ >= rig.root.z) { break; }
      let ds = min(rig.root.z - from_, 1.0 / f32(JOINTS));
      let s = from_ + 0.5 * ds;
      let a = rig.arm.x + rig.arm.y * pow(s, 1.35);
      let b = a + turnAt(row, s) + roll * s;
      rest += vec2f(sin(a), cos(a)) * ds * rig.arm.z;
      posed += vec2f(sin(b), cos(b)) * ds * rig.arm.z * long;
    }
    let turn = turnAt(row, rig.root.z) + roll * rig.root.z;
    let c = cos(turn); let s = sin(turn);
    let m = mat2x2f(c, -s, s, c);
    moved.pos = vec3f(posed + m * (in.pos.xy - rest) / sqrt(long), in.pos.z);
    moved.nrm = vec3f(m * in.nrm.xy, in.nrm.z);
    // Where this is on the arm: along it in its own radii, and round it.
    let a = rig.arm.x + rig.arm.y * pow(rig.root.z, 1.35);
    side = vec2f(rig.play.w, dot(in.nrm.xy, vec2f(cos(a), -sin(a))) * select(-1.0, 1.0, rig.arm.y >= 0.0));
  } else if (limb && rig.arm.z < 0.0) {
    moved = onBone(row, rig, clock, in);
    // It comes folded to the body, and is folded there as it goes.
    let th = 0.5 * furl * select(-1.0, 1.0, rig.root.x >= 0.0);
    let m = mat2x2f(cos(th), sin(th), -sin(th), cos(th));
    moved.pos = vec3f(rig.root.xy + m * (moved.pos.xy - rig.root.xy), moved.pos.z);
    moved.nrm = vec3f(m * moved.nrm.xy, moved.nrm.z);
  } else if (limb) {
    let th = rig.root.z * furl * select(-1.0, 1.0, rig.play.z >= 0.0) - turnAt(row, rig.root.z);
    let c = cos(th); let s = sin(th);
    let m = mat2x2f(c, s, -s, c);
    moved.pos = vec3f(rig.root.xy + m * arm, in.pos.z);
    moved.nrm = vec3f(m * in.nrm.xy, in.nrm.z);
  }
  if (kind > 1.5 && kind < 2.5) {
    let bite = 0.5 + 0.5 * sin(clock + rig.play.x);
    let shut = rig.play.z * clamp(bite * 0.7 + rig.state.z, -0.4, 1.0);
    moved.pos = vec3f(rig.root.xy + arm * (1.0 - shut), in.pos.z);
  }
  let size = mix(1.0, k + 0.14 * sin(k * 3.1416), sprouts) * (1.0 - sheds * k * k * k);
  let away = select(vec2f(0.0, -1.0), normalize(rig.root.xy + vec2f(0.0001)), length(rig.root.xy) > 0.05);
  moved.pos = vec3f(rig.root.xy + (moved.pos.xy - rig.root.xy) * size + away * sheds * k * k * 0.7,
    moved.pos.z * size);
  // Death takes it apart: the limbs tear off one at a time, and the trunk goes
  // when the body bursts. Each piece flies from the middle, tumbles and burns.
  let lot = fract(sin(dot(rig.root.xy, vec2f(41.3, 17.9))) * 4373.17);
  let tears = select(BURST_AT, BURST_AT * (0.22 + 0.70 * lot), limb);
  let flown = max(rig.change.w - tears, 0.0);
  let burnt = smoothstep(0.30, 1.0, flown / (1.0 - tears));
  if (flown > 0.0) {
    let th = (lot - 0.5) * 9.0 * (1.0 - exp(-flown * 3.0));
    let c = cos(th); let s = sin(th);
    let out_ = away + 0.7 * vec2f(sin(lot * 40.0), cos(lot * 40.0));
    let far = (0.9 + 1.1 * lot) * (1.0 - exp(-flown * select(5.0, 2.4, limb)));
    let m = mat2x2f(c, s, -s, c);
    moved.pos = vec3f(rig.root.xy + out_ * far + m * (moved.pos.xy - rig.root.xy) * (1.0 - burnt * burnt),
      moved.pos.z);
    moved.nrm = vec3f(m * moved.nrm.xy, moved.nrm.z);
  }
  // What stays heaves from inside, as if something there were turning over.
  let heave = sin(u.time * 3.0 + in.pos.y * 5.0 + in.pos.x * 3.0);
  moved.pos *= 1.0 + 0.07 * max(rig.change.y, 0.0) * heave * (1.0 - rig.root.z);
  // A limb rides the spine at its root, so the body wave cannot shear it.
  let spineY = select(in.pos.y, rig.root.y, limb || kind > 0.5);
  var out = place(moved, spineY);
  out.localPos = in.pos;
  let eye = f32(kind > 0.5 && kind < 1.5);
  out.tissue = vec4f(in.inst_loc.z, eye * (1.0 + rig.play.w) + 4.0 * f32(kind > 2.5),
    select(arm / max(rig.root.z, 0.001), side, limb));
  // Saccades: the gaze holds, then jumps a little.
  let beat = floor(clock * 0.45 + rig.play.x);
  let jump = (fract(sin(vec2f(beat, beat + 7.0) * 12.9898) * 43758.5453) - 0.5) * 0.3;
  let blink = fract(clock * 0.055 + rig.play.x * 0.37);
  // It shuts its eyes to change, and a new one opens last.
  let shut = max(abs(rig.change.y), sprouts * (1.0 - smoothstep(0.7, 1.0, k)));
  let lid = max(1.0 - smoothstep(0.0, 0.018, abs(blink - 0.5)), shut);
  out.look = vec4f(vec2f(sin(rig.state.w), cos(rig.state.w)) * 0.26 + jump, lid,
    select(0.0, rig.root.z, limb && rig.play.w > 0.0)); // banding: tubes, not plates
  out.moult = vec3f(rig.change.y, sprouts * (1.0 - k), max(sheds * k, burnt));
  return out;
}

// The pilot's own hull (hull/gear.ts): everything it can carry, grown by how
// much of it the pilot holds.
struct GearIn {
  @location(4) buffs: vec4f,  // [boost, overcharge, cloak, force], 0..1
  @location(5) arms: vec4f,   // [spread, power, haste, nova], in stacks
  @location(11) frame: vec4f, // [armour, thrust, rank, weapon]
  @location(13) form: vec4f,  // [path a, path b, brood, shield]
  @location(14) watch: vec4f, // [muster, drones, flux, depth: how much larger what is nearer is]
  @location(9) root: vec4f,   // [pivot x, pivot y, reach, 1 + channel, or 0]
  // [starts at, full grown at, worn by: 1 the hull with no path + 2 path a
  //  + 4 path b, gone again at, or 0]
  @location(10) grow: vec4f,
}

@vertex
fn vsPilot(in: VSIn, g: GearIn) -> VSOut {
  var held = array<f32, 20>(
    g.buffs.x, g.buffs.y, g.buffs.z, g.buffs.w,
    g.arms.x, g.arms.y, g.arms.z, g.arms.w,
    g.frame.x, g.frame.y, g.frame.z, g.frame.w,
    g.form.x, g.form.y, g.form.z, g.form.w,
    g.watch.x, g.watch.y, g.watch.z, g.watch.w);
  let channel = i32(g.root.w);
  var k = 1.0;
  if (channel > 0) {
    let h = held[channel - 1];
    k = smoothstep(g.grow.x, g.grow.y, h);
    if (g.grow.w > 0.0) { k *= 1.0 - smoothstep(g.grow.w - 1.0, g.grow.w, h); }
  }
  let by = vec3<bool>((vec3u(u32(g.grow.z)) & vec3u(1u, 2u, 4u)) != vec3u(0u));
  let forms = vec3f(1.0 - g.form.x - g.form.y, g.form.xy);
  k *= smoothstep(0.0, 1.0, dot(forms, vec3f(by)));
  let boost = g.buffs.x; let charge = g.buffs.y; let cloak = g.buffs.z; let force = g.buffs.w;
  let muster = g.watch.x; let drones = g.watch.y;

  // Each power-up has a stance. Boost sweeps the wings back, overcharge throws
  // them forward like claws, a cloak folds them flat, a force field bristles. A
  // call for wingmen flings the horns open, and drones make the wings give way.
  let arm = in.pos.xy - g.root.xy;
  let dir = arm / max(length(arm), 0.001);
  let wing = abs(dir.x);
  let sweep = wing * (0.75 * boost + 1.15 * cloak - 0.6 * charge - 0.35 * muster + 0.4 * drones)
    + max(dir.y, 0.0) * (0.45 * charge - 0.25 * boost + 0.35 * muster)
    + force * 0.10 * sin(u.time * 7.0 + g.root.y * 9.0);
  let th = -sign(g.root.x) * g.root.z * clamp(sweep, -1.2, 1.3);
  let c = cos(th); let s = sin(th);
  let m = mat2x2f(c, s, -s, c);

  var moved = in;
  // Grown parts spring a little past their size before they settle.
  let size = k + 0.22 * sin(k * 3.1416) * (1.0 - k);
  let stretch = vec2f(1.0 - 0.14 * boost - 0.28 * cloak + 0.08 * (force + drones),
    1.0 + 0.16 * boost + 0.06 * cloak + 0.08 * (force + muster)); // mirror: gearStretch
  moved.pos = vec3f((g.root.xy + m * arm * size) * stretch, in.pos.z * size);
  moved.nrm = vec3f(m * in.nrm.xy, in.nrm.z);
  var out = placeDeep(moved, moved.pos.y, g.watch.w);
  out.localPos = in.pos;
  // New growth glows until it hardens; an overcharge heats the wing tips.
  out.moult = vec3f(0.0, max(4.0 * k * (1.0 - k), 0.4 * g.watch.z), charge * g.root.z * g.root.z);
  return out;
}

@vertex
fn vs(in: VSIn) -> VSOut {
  return place(in, in.pos.y);
}

fn place(in: VSIn, spineY: f32) -> VSOut {
  return placeDeep(in, spineY, 0.0);
}

fn placeDeep(in: VSIn, spineY: f32, depth: f32) -> VSOut {
  let ds = spineDeform(spineY, in.inst_att.z, in.inst_att.w, in.inst_art);
  var lp = in.pos;
  lp.x += ds.x;
  // Small-angle Rz(atan(slope)) on the normal — enough for flat shading.
  let ln = normalize(vec3f(
    in.nrm.x - ds.y * in.nrm.y, in.nrm.y + ds.y * in.nrm.x, in.nrm.z));

  let R = shipMat(in.inst_att.x, in.inst_att.y, in.inst_loc.w);
  let p = R * (lp * in.inst_loc.z);
  let n = R * ln;

  let grown = 1.0 / (1.0 - depth * p.z / in.inst_loc.z);
  let wx = in.inst_loc.x + p.x * grown;
  let wy = in.inst_loc.y + p.y * grown;
  let wz = p.z; // + toward viewer

  var clip = u.viewProj * vec4f(wx, wy, wz, 1.0);

  // Keep the near/far guard the hardcoded transform had.

  clip.z = clamp(clip.z, 0.0, clip.w);

  var out: VSOut;
  out.position = clip;
  out.normal = n;
  out.color = in.inst_col;
  out.baseCol = in.col;
  out.localPos = in.pos;
  out.tissue = vec4f(0.0);
  out.look = vec4f(0.0);
  // A tint below 0 is no colour: this hull went dark.
  out.moult = vec3f(min(in.inst_col.r, 0.0), 0.0, 0.0);
  return out;
}

// 3D hash & procedural noise functions for procedural chitin/bone textures
fn hash3(p: vec3f) -> vec3f {
  var q = fract(p * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}

fn noise3D(p: vec3f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);

  let n000 = dot(hash3(i + vec3f(0.0, 0.0, 0.0)) - 0.5, f - vec3f(0.0, 0.0, 0.0));
  let n100 = dot(hash3(i + vec3f(1.0, 0.0, 0.0)) - 0.5, f - vec3f(1.0, 0.0, 0.0));
  let n010 = dot(hash3(i + vec3f(0.0, 1.0, 0.0)) - 0.5, f - vec3f(0.0, 1.0, 0.0));
  let n110 = dot(hash3(i + vec3f(1.0, 1.0, 0.0)) - 0.5, f - vec3f(1.0, 1.0, 0.0));
  let n001 = dot(hash3(i + vec3f(0.0, 0.0, 1.0)) - 0.5, f - vec3f(0.0, 0.0, 1.0));
  let n101 = dot(hash3(i + vec3f(1.0, 0.0, 1.0)) - 0.5, f - vec3f(1.0, 0.0, 1.0));
  let n011 = dot(hash3(i + vec3f(0.0, 1.0, 1.0)) - 0.5, f - vec3f(0.0, 1.0, 1.0));
  let n111 = dot(hash3(i + vec3f(1.0, 1.0, 1.0)) - 0.5, f - vec3f(1.0, 1.0, 1.0));

  let lx0 = mix(n000, n100, u.x);
  let lx1 = mix(n001, n101, u.x);
  let ly0 = mix(n010, n110, u.x);
  let ly1 = mix(n011, n111, u.x);

  return mix(mix(lx0, ly0, u.y), mix(lx1, ly1, u.y), u.z) * 2.0;
}

// --- hides ---------------------------------------------------------------------
// Every class wears its own skin. HIDE is a pipeline constant that travels with
// the mesh (Mesh.constants), so each class compiles only its own.
override HIDE: u32 = 0u; // CLASS_SLOT in hull/catalog.ts

struct Hide {
  albedo: vec3f,
  bump: vec2f, // tilts the normal
  spec: f32,
  gloss: f32,
  glow: vec3f,
}

/** What a hide is grown on. `near` is 0 where a hull is too small for detail. */
struct Flesh {
  p: vec3f, // ship-local
  sym: vec2f, // the same on both sides
  base: vec3f,
  team: vec3f,
  bone: f32,
  shell: f32,
  facing: f32,
  near: f32,
}

// Cells: x = how near a cell wall is (0 on it), y = distance to the cell's
// middle, z = a number for each cell.
fn cells(p: vec2f) -> vec3f {
  let at = floor(p);
  var f1 = 9.0; var f2 = 9.0; var id = 0.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let c = at + vec2f(f32(i), f32(j));
      let h = hash3(vec3f(c, 4.7));
      let d = length(c + 0.15 + 0.7 * h.xy - p);
      if (d < f1) { f2 = f1; f1 = d; id = h.z; } else if (d < f2) { f2 = d; }
    }
  }
  return vec3f(f2 - f1, f1, id);
}

fn bandAt(x: f32, mid: f32, half: f32, soft: f32) -> f32 {
  return 1.0 - smoothstep(half - soft, half + soft, abs(x - mid));
}

// scout "Lamprey": wet eel skin. Marbled back, rays in the fins, and a lateral
// line of light organs that ripples from nose to tail.
fn eelHide(f: Flesh) -> Hide {
  let marble = noise3D(vec3f(f.sym * vec2f(6.0, 4.0), 2.0)) + 0.45 * noise3D(vec3f(f.sym * 11.0, 6.0));
  let blot = smoothstep(-0.10, 0.10, marble);
  let halo = bandAt(marble, 0.02, 0.05, 0.05);
  var col = f.base * mix(0.40, 1.12, blot) + f.team * halo * 0.16;

  // Fins: rays from the shoulder, and thin skin that lets the light through.
  let arm = f.sym - vec2f(0.08, 0.36);
  let fin = smoothstep(0.24, 0.42, f.sym.x);
  let ray = pow(0.5 + 0.5 * cos(atan2(arm.y, arm.x) * 34.0), 4.0) * f.near;
  col *= mix(1.0, 0.80 + 0.45 * ray, fin);
  let web = f.team * fin * (0.10 + 0.14 * (1.0 - ray)) * smoothstep(0.3, 0.8, f.sym.x);

  let run = 0.155 * smoothstep(-1.25, 0.25, f.p.y);
  let step_ = 0.145;
  let organ = vec2f(f.sym.x - run, (fract(f.p.y / step_) - 0.5) * step_);
  let lit = (1.0 - smoothstep(0.016, 0.040, length(organ))) * step(f.p.y, 0.24);
  let wave = pow(0.5 + 0.5 * sin(u.time * 4.4 + f.p.y * 5.0), 5.0);
  let glow = mix(f.team, vec3f(1.0), 0.35) * lit * (0.30 + 1.5 * wave);
  return Hide(col, vec2f(marble) * 0.10 * f.near, 0.75, 70.0, web + glow);
}

// fighter "Ossuary": old dry bone. Fissures, growth rings along the fingers of
// the wing, and bars of war paint that show the team from afar.
fn boneHide(f: Flesh) -> Hide {
  let warp = noise3D(vec3f(f.sym * 4.0, 1.0));
  let c = cells(f.sym * 6.5 + warp * 1.4);
  let crack = (1.0 - smoothstep(0.0, 0.07, c.x)) * step(0.45, c.z) * f.near;
  let stain = 0.80 + 0.35 * noise3D(vec3f(f.sym * 2.6, 9.0)) + 0.10 * c.z;
  let root = length(f.sym - vec2f(0.08, 0.16));
  let rings = sin(root * 74.0 + warp * 5.0);
  var col = f.base * stain * (1.0 + 0.09 * rings * f.near * f.bone);
  col = mix(col, vec3f(0.10, 0.065, 0.055), crack * 0.75);

  // Brushed on by hand: the edge is ragged and the bone shows through.
  let rough = 0.022 * noise3D(vec3f(f.sym * 26.0, 3.0));
  let wing = smoothstep(0.30, 0.36, f.sym.x);
  let bars = (bandAt(root + rough, 0.62, 0.055, 0.012) + bandAt(root + rough, 0.78, 0.028, 0.012)) * wing
    + bandAt(f.sym.x + rough, 0.115, 0.020, 0.010) * step(0.42, f.p.y);
  let worn = 0.78 + 0.35 * noise3D(vec3f(f.sym * 15.0, 5.0)) - crack * 0.6;
  col = mix(col, f.team * 0.95 + 0.03, clamp(bars * worn, 0.0, 1.0));
  return Hide(col, vec2f(0.0, rings * 0.07 * f.bone * f.near) - crack * 0.2, 0.16, 14.0,
    f.team * clamp(bars, 0.0, 1.0) * 0.16);
}

// heavy "Leviathan": a shell so thick it has weather. Tubercles, barnacles, and
// the fire of its furnace in the seams.
fn shellHide(f: Flesh) -> Hide {
  let warp = noise3D(vec3f(f.sym * 3.0, 7.0));
  let seam = cells(f.sym * 2.6 + warp * 0.7);
  let split = 1.0 - smoothstep(0.0, 0.055, seam.x);
  let lump = cells(f.sym * 9.0 + 3.0);
  let bump = 1.0 - smoothstep(0.10, 0.42, lump.y);
  let ridge = sin((f.p.y + 0.10 * f.sym.x * f.sym.x + warp * 0.05) * 62.0);
  var col = (f.base + f.team * 0.10) * (0.80 + 0.26 * seam.z + 0.16 * warp) * (1.0 + 0.10 * ridge * f.near);
  col *= 1.0 + 0.34 * bump * f.shell * f.near;

  // Barnacles keep to a few patches: a pale ring round a dark mouth.
  let patch_ = smoothstep(0.10, 0.22, noise3D(vec3f(f.sym * 2.3, 14.0))) * f.bone * f.near;
  let rim = bandAt(lump.y, 0.27, 0.07, 0.05);
  col = mix(col, vec3f(0.66, 0.62, 0.52) * rim, patch_ * step(lump.y, 0.36) * 0.85);

  let beat = 0.55 + 0.45 * pow(0.5 + 0.5 * sin(u.time * 3.5 - f.p.y * 2.0), 2.0);
  let fire = mix(vec3f(1.0, 0.36, 0.07), f.team, 0.55) * split * f.shell * beat * 1.15;
  col = mix(col, col * 0.25, split);
  return Hide(col, vec2f(0.0, ridge * 0.10 * f.near) + (lump.xy - 0.3) * 0.22 * bump * f.near,
    0.20, 16.0, fire);
}

// interceptor "Stinger": beetle glass. The colour turns with the angle, over
// warning bands on the abdomen and a mesh of tiny scales.
fn chitinHide(f: Flesh) -> Hide {
  let turn = f.facing * 0.85 + f.p.y * 0.35 + f.sym.x * 0.5;
  let sheen = 0.5 + 0.5 * cos(6.2832 * (turn + vec3f(0.02, 0.36, 0.68)));
  let scale = cells(f.sym * vec2f(17.0, 13.0));
  let mesh = smoothstep(0.02, 0.14, scale.x);
  var col = f.base * mix(vec3f(0.85), sheen * 1.25 + f.team * 0.25, 0.35 + 0.35 * f.shell);
  col *= mix(1.0, 0.72 + 0.34 * mesh + 0.10 * scale.z, f.near);

  let aft = smoothstep(-0.22, -0.32, f.p.y) * step(f.sym.x, 0.24);
  let bend = f.p.y + f.sym.x * f.sym.x * 1.6;
  let dark = smoothstep(-0.25, 0.25, sin(bend * 44.0));
  col = mix(col, mix(vec3f(0.035, 0.028, 0.05), f.team * 0.9 + 0.06, dark), aft * 0.9);
  // Notches along the scythes, closer together toward the tip.
  let reach = length(f.sym - vec2f(0.1, 0.12));
  let notch = smoothstep(0.55, 0.95, sin(reach * reach * 34.0)) * smoothstep(0.36, 0.46, f.sym.x);
  col = mix(col, vec3f(0.04, 0.03, 0.06), notch * 0.75);
  let edge = pow(1.0 - f.facing, 2.0);
  return Hide(col, (scale.xy - 0.3) * 0.16 * f.near, 0.95, 95.0,
    mix(sheen, f.team, 0.5) * edge * 0.40 + f.team * dark * aft * 0.12);
}

fn hideOf(f: Flesh) -> Hide {
  if (HIDE == 1u) { return boneHide(f); }
  if (HIDE == 2u) { return shellHide(f); }
  if (HIDE == 3u) { return chitinHide(f); }
  return eelHide(f);
}

// Rings of muscle round the dark sinew of an engine.
fn muscle(p: vec2f) -> f32 {
  return mix(0.62, 1.12, smoothstep(0.10, 0.42, abs(fract(p.y * 9.0 + 0.6 * p.x) - 0.5)));
}

// A point of cold light at the bottom of a pit. `shape` stretches it: round,
// slit or bar. Two lids of dark skin close over it.
fn eyeball(in: VSOut) -> vec3f {
  let uv = in.tissue.zw;
  let shape = in.tissue.y - 1.0;
  var q = uv - in.look.xy * 1.3;
  if (shape > 0.5) { q *= vec2f(1.7, 0.75); }
  if (shape > 1.5) { q *= vec2f(0.26, 2.3); }
  let d = length(q);
  let light = in.baseCol / max(max(in.baseCol.r, in.baseCol.g), in.baseCol.b);
  let flare = 0.88 + 0.12 * sin(u.time * 2.1 + in.localPos.x * 9.0);
  var col = vec3f(0.008, 0.005, 0.014);
  col += light * (0.62 * exp(-d * d * 5.0) + 1.1 * (1.0 - smoothstep(0.24, 0.42, d))) * flare;
  col = mix(col, vec3f(0.93, 1.0, 1.0), 1.0 - smoothstep(0.12, 0.28, d));
  let open = mix(0.62, -0.1, in.look.z) - uv.x * uv.x * 0.5;
  let skin = vec3f(0.030, 0.020, 0.046) * (0.7 + 0.5 * uv.y) + light * 0.05;
  return mix(col, skin, smoothstep(open - 0.05, open + 0.06, abs(uv.y + 0.03)));
}
const PAL_FLESH = vec3f(0.34, 0.12, 0.17);

// Rings of muscle falling away to an ember. log(d) makes them read as depth.
fn gullet(in: VSOut) -> vec3f {
  let d = max(length(in.tissue.zw), 0.02);
  let wob = noise3D(vec3f(in.tissue.zw * 3.0, u.time * 0.25));
  let ring = 0.5 + 0.5 * sin(log(d) * 11.0 + u.time * 2.2 + wob * 3.0);
  let wall = PAL_FLESH * pow(d, 1.3) * (0.35 + 0.9 * ring);
  let ember = vec3f(1.0, 0.42, 0.08) * exp(-d * 7.0) * (0.7 + 0.3 * sin(u.time * 2.2));
  return wall + ember;
}

// Suckers of a tentacle: x is the pale rim of one, y the dark cup in it. They
// sit in a row on the inside of the curl and shrink with the arm, so the row is
// measured in radii of the arm at that point.
fn suckers(in: VSOut) -> vec2f {
  let long = in.tissue.z; // of the whole arm, in root radii
  if (long < 4.0) { return vec2f(0.0); }
  let left = 1.04 - in.look.w;
  let run = (fract(0.0 - long * log(left) / 0.95) - 0.5) * 0.95;
  let round_ = acos(clamp(in.tissue.w, -1.0, 1.0)) - 0.82;
  let d = length(vec2f(run, round_));
  let px = in.tissue.x * 1.8 / long * left;
  let seen = smoothstep(2.0, 5.0, px) * smoothstep(0.05, 0.16, in.look.w);
  return vec2f(1.0 - smoothstep(0.34, 0.42, d), 1.0 - smoothstep(0.12, 0.24, d)) * seen;
}

// Woven cloth, known by its colour: x is the silk of every colour, y the yellow.
fn woven(c: vec3f) -> vec2f {
  return vec2f(step(0.36, c.b) * step(c.b, 0.45) * step(c.r, 0.15),
    step(0.70, c.g) * step(c.g, 0.75) * step(c.b, 0.2));
}

// Horror skin: ink with a colour drowned in it. The form comes from a sheen of
// that colour and from amber light behind the body, never from flat paint, so
// the silhouette stays black and its edge stays lit. Bone is dry, skin is wet.
fn horrorSkin(in: VSOut, N: vec3f, L: vec3f, folds: f32) -> vec3f {
  let weave = woven(in.baseCol);
  // A sleeve moves with its arm, and has none of the arm's rings.
  let limb = step(0.001, in.look.w) * (1.0 - max(weave.x, weave.y));
  let p = in.localPos;
  // Squaring drowns every tone but keeps their order: bone, then flesh, then ink.
  let own = mix(vec3f(dot(in.baseCol, vec3f(0.3, 0.59, 0.11))), in.baseCol, 0.78);
  let pigment = own * own * 0.36 + vec3f(0.013, 0.010, 0.018);
  let blotch = 0.72 + 0.9 * noise3D(p * 4.3 + vec3f(9.0));
  let sunk = mix(1.0, mix(0.3, 1.2, smoothstep(0.0, 0.4, in.look.w)), limb);
  let key = max(dot(N, L), 0.0);
  var col = pigment * blotch * (1.0 + folds * 22.0) * sunk * (0.28 + 1.15 * key);
  let cup = suckers(in);
  let pale = mix(in.baseCol, vec3f(0.62, 0.50, 0.44), 0.6);
  col = mix(col, pale * pale * (0.35 + 0.9 * key) * mix(0.5, 1.0, sunk), cup.x * 0.85);
  col *= 1.0 - 0.85 * cup.y;

  let H = normalize(L + vec3f(0.0, 0.0, 1.0));
  let nh = max(dot(N, H), 0.0);
  let hue = mix(vec3f(0.62), in.baseCol / max(max(in.baseCol.r, in.baseCol.g), in.baseCol.b), 0.7);
  let dry = smoothstep(0.55, 0.70, dot(in.baseCol, vec3f(0.3, 0.59, 0.11)));
  col += hue * hue * pow(nh, mix(6.0, 3.0, dry)) * mix(0.17, 0.09, dry) * sunk;
  // A wet skin breaks the light into beads; a smooth one looks like plastic.
  let beads = smoothstep(0.35, 0.75, noise3D(p * 17.0));
  col += mix(vec3f(0.7), hue, 0.5) * pow(nh, 40.0) * 0.34 * beads * (1.0 - dry);

  // Engraved: ink lines thicken as the form turns from the light. They run
  // round a limb and along the skin, and fade out where a hull is too small.
  let run = select((p.x * 0.62 + p.y + 0.10 * noise3D(p * 3.0)) * 30.0, in.look.w * 46.0, limb > 0.5);
  let line = abs(fract(run) - 0.5) * 2.0;
  let tone = clamp(key * 1.25 + nh * 0.25, 0.0, 1.0);
  let ink = 1.0 - smoothstep(tone - 0.16, tone + 0.16, line * 0.92);
  col *= mix(1.0, mix(0.34, 1.12, ink), 0.8 * smoothstep(34.0, 80.0, in.tissue.x));

  // Gold leaf and lapis, known by their colour: they throw the sky back in one
  // hard band, and no vein runs in them.
  let gold = step(0.75, in.baseCol.g) * step(in.baseCol.b, 0.45);
  let worn = max(gold, step(0.90, in.baseCol.b) * step(in.baseCol.r, 0.3));
  let band = smoothstep(0.55, 0.95, sin(N.y * 4.2 + N.x * 1.4 + 2.6)) * (0.45 + 0.55 * blotch);
  col += in.baseCol * in.baseCol * worn * (0.20 * band + 0.60 * pow(nh, 18.0)) * mix(0.5, 1.0, gold);
  // Old gold: green has got into it where no light falls.
  col = mix(col, vec3f(0.030, 0.050, 0.040), gold * 0.5 * smoothstep(0.75, 0.45, blotch));

  // Fresh blood keeps its colour where everything else is drowned.
  let red = smoothstep(0.45, 0.85, in.baseCol.r - max(in.baseCol.g, in.baseCol.b));
  let wet = vec3f(0.60, 0.026, 0.030) * (0.06 + 0.80 * key * key) * blotch * mix(1.0, 0.35 + 0.75 * ink, 0.7 * smoothstep(34.0, 80.0, in.tissue.x));
  col += red * mix(wet + vec3f(0.42, 0.13, 0.11) * pow(nh, 22.0), vec3f(0.60, 0.17, 0.14) * (0.25 + 0.75 * key), cup.x) * (1.0 - 0.9 * cup.y);

  // Silk of every colour: a film that changes as the fold turns. The palette's
  // own blue, which no other skin has, says which cloth it is.
  let silk = weave.x;
  let film = 0.5 + 0.5 * cos(6.2832 * (N.x * 0.55 + p.y * 0.35 + u.time * 0.03 + vec3f(0.80, 0.42, 0.12)));
  col += silk * film * vec3f(0.74, 0.46, 1.0) * (0.04 + 0.22 * key * key + 0.40 * pow(nh, 10.0));

  // Yellow silk, sickly, with red thread in its borders. The dark climbs it from the hem, so
  // that the look goes up to the hood.
  let robe = weave.y;
  // Few pixels are cloth, and its noise costs as much on those that are not.
  if (robe > 0.0) {
    let sink = mix(1.0, 0.40, smoothstep(-0.55, 0.9, p.y)) * (0.85 + 0.2 * blotch)
      * mix(1.0, mix(0.5, 1.15, smoothstep(0.02, 0.36, p.z)), smoothstep(-0.25, 0.0, p.y)); // a layer below another is darker
    let scroll = abs(noise3D(vec3f(p.xy * 13.0, 2.0)));
    let border = step(in.baseCol.g, 0.725);
    let thread = (1.0 - smoothstep(0.05, 0.13, scroll)) * smoothstep(60.0, 130.0, in.tissue.x);
    let cloth = mix(vec3f(0.74, 0.53, 0.05), vec3f(0.42, 0.06, 0.02), border * (0.25 + 0.6 * thread));
    col = mix(col, (cloth * (0.06 + 0.84 * key * key) + vec3f(0.95, 0.80, 0.40) * 0.26 * pow(nh, 16.0)) * sink, robe);
  }

  // Ivory is the one pale thing on the body: teeth and starved hands.
  let ivory = step(0.90, in.baseCol.r) * step(0.90, in.baseCol.g);
  col = mix(col, vec3f(0.80, 0.72, 0.52) * (0.09 + 0.80 * key) * blotch + vec3f(0.30) * pow(nh, 24.0), ivory);

  // A few pixels across there is no room for shadow: lift the skin and its edge.
  let near = smoothstep(18.0, 70.0, in.tissue.x);
  col *= mix(2.6, 1.0, near);

  let edge = 1.0 - max(N.z, 0.0);
  let behind = 0.45 + 0.55 * clamp(dot(N.xy, vec2f(-0.35, -0.94)), 0.0, 1.0);
  col += mix(vec3f(0.95, 0.50, 0.20), in.color.rgb, 0.18) * pow(edge, mix(1.5, 2.4, near)) * behind * mix(1.0, 0.62, near);

  // Cold light runs in the veins, strongest where the skin is thin.
  let vein = 1.0 - smoothstep(0.0, 0.07, abs(noise3D(p * 5.2 + vec3f(3.0))));
  let surge = 0.5 + 0.5 * sin(u.time * 1.6 - p.y * 5.0 + p.x * 2.0);
  col += vec3f(0.02, 0.23, 0.25) * vein * vein * (0.15 + 0.85 * surge * surge) * (1.0 - limb * 0.75) * (1.0 - max(worn, max(silk, robe))) * (1.0 - red);
  // Cloth is a sheet. What shows of its far side is in shadow.
  let sheet = max(max(silk, robe), max(worn, red));
  col *= mix(1.0, mix(0.14, 1.0, smoothstep(-0.25, 0.05, N.z)), sheet);
  // Nothing comes back out of a hole.
  return col * smoothstep(0.03, 0.09, max(in.baseCol.r, in.baseCol.b));
}

/** A hull that went dark: grey, with no colour and no light of its own. */
fn unlit(c: vec3f) -> vec3f {
  return dot(c, vec3f(0.3, 0.59, 0.11)) * vec3f(0.50, 0.56, 0.62);
}

// A body changing form: light leaks through the splits in its skin, what grows
// comes in raw and pale, and what is cast off chars away from the edges in.
fn moulting(in: VSOut, skin: vec3f, N: vec3f) -> vec3f {
  // Most bodies are not changing: spare them the noise.
  if (all(in.moult == vec3f(0.0))) { return skin; }
  if (in.moult.x < 0.0) { return unlit(skin); }
  let p = in.localPos;
  let grain = noise3D(p * 3.4 + vec3f(5.0)) + 0.5 * noise3D(p * 8.0);
  let heat = in.moult.x;
  // The light is in the trunk: it splits the body wide, a limb hardly at all.
  let deep = exp(-dot(p.xy, p.xy) * 1.5) * (1.0 - 0.6 * in.look.w);
  let crack = (1.0 - smoothstep(0.0, 0.012 + 0.10 * heat * (0.25 + deep), abs(grain))) * (0.22 + deep);
  let raw = vec3f(0.56, 0.34, 0.36) * (0.25 + 0.75 * max(N.z, 0.0));
  var col = mix(skin, raw, 0.75 * smoothstep(0.0, 0.5, in.moult.y));
  col = mix(col, vec3f(0.030, 0.024, 0.024), smoothstep(0.0, 0.4, in.moult.z));
  col += vec3f(0.62, 0.20, 0.05) * deep * heat * 0.55;
  col += mix(vec3f(0.95, 0.34, 0.07), vec3f(1.0, 0.90, 0.66), crack * heat) * crack * heat * 1.6;
  if (in.moult.z > 0.0) {
    let left = 0.5 + 0.5 * grain - in.moult.z * 1.1;
    if (left < 0.0) { discard; }
    col += vec3f(1.0, 0.42, 0.10) * (1.0 - smoothstep(0.0, 0.09, left));
  }
  return col;
}

@fragment
fn fs(in: VSOut) -> @location(0) vec4f {
  let baseN = normalize(in.normal);
  let L = normalize(vec3f(-0.42, -0.52, 0.74)); // same key light as rock.wgsl
  let L2 = normalize(vec3f(0.55, 0.35, 0.45));  // cool fill/bounce light
  let V = vec3f(0.0, 0.0, 1.0);

  // Team tint: near-white multiply (k = 0.55), the same read the sprite
  // hulls had — carapace keeps its bone/void palette, team hue soaks in.
  let organic = min(in.tissue.x, 1.0);
  // Wrinkles, taken in uniform control flow because they need derivatives.
  let folds = sin(in.look.w * 60.0 + noise3D(in.localPos * 5.0) * 5.0) * 0.007 * step(0.001, in.look.w)
    * (1.0 - max(woven(in.baseCol).x, woven(in.baseCol).y));
  let height = noise3D(in.localPos * 9.0) * 0.022 + folds;
  let bump = clamp(vec2f(dpdx(height), dpdy(height)) * in.tissue.x, vec2f(-0.7), vec2f(0.7));
  // How much of a hull a pixel covers decides how much detail it can show.
  let near = 1.0 - smoothstep(0.018, 0.05, length(fwidth(in.localPos.xy)));
  let k = 0.55;
  let tint = (1.0 - k) + k * in.color.rgb;

  // No lamp and no throat of a hull that went dark is lit.
  let emissive = max(max(in.baseCol.r, in.baseCol.g), in.baseCol.b) > 1.0;
  if (in.moult.x < 0.0 && (emissive || in.tissue.y > 3.5)) { return vec4f(vec3f(0.012), in.color.a); }

  if (in.tissue.y > 3.5) { return vec4f(gullet(in), in.color.a); }
  if (in.tissue.y > 0.5) { return vec4f(eyeball(in), in.color.a); }

  // Emissive parts (baked colour components > 1) skip the lambert term and
  // breathe slowly with procedural bio-luminescent pulse waves.
  if (emissive) {
    let n = noise3D(in.localPos * 10.0 + vec3f(0.0, u.time * 2.5, 0.0));
    let pulse = 0.84 + 0.16 * sin(u.time * 2.6 + in.localPos.y * 3.0) + 0.08 * n;
    // A burning limb is an ember at the root and white-hot at the tip.
    let heat = select(1.0, mix(0.22, 1.25, in.look.w * in.look.w), in.look.w > 0.0);
    // Grown light is hot iron: white at the core, ember where it turns away.
    let core = max(baseN.z, 0.0);
    let iron = in.baseCol * mix(0.2, 0.62, core * core) + vec3f(0.55, 0.6, 0.5) * pow(core, 5.0);
    // A hull is lit by its own lamps, so they burn hotter than a creature's.
    let spark = vec3f(0.9, 1.0, 0.8) * pow(core, 3.0) * (1.0 - organic) * 0.35;
    return vec4f((iron * mix(tint, vec3f(1.0), organic) + spark) * pulse * heat, in.color.a);
  }

  if (organic > 0.5) {
    let skin = horrorSkin(in, normalize(baseN - vec3f(bump, 0.0)), L, folds);
    return vec4f(moulting(in, skin, baseN), in.color.a);
  }

  let baseLum = dot(in.baseCol, vec3f(0.3, 0.59, 0.11));
  let isBone = smoothstep(0.58, 0.68, baseLum);
  let isShell = smoothstep(0.28, 0.36, baseLum) * (1.0 - isBone);
  let isSinew = 1.0 - smoothstep(0.24, 0.32, baseLum);

  // Only bone and shell carry the hide; sinew and a dark mouth stay bare.
  let hide = hideOf(Flesh(in.localPos, vec2f(abs(in.localPos.x), in.localPos.y), in.baseCol,
    in.color.rgb, isBone, isShell, max(baseN.z, 0.0), near));
  let bare = in.baseCol * mix(1.0, muscle(in.localPos.xy), near);
  let albedo = mix(hide.albedo, bare, isSinew);
  let N = normalize(baseN + vec3f(hide.bump * (1.0 - isSinew), 0.0));

  // Cavity depth AO, then two lights (warm key, cool bounce) and a crisp rim.
  let cavityAO = clamp(0.82 + 0.24 * (in.localPos.z + 0.2), 0.76, 1.06);
  let diffKey = max(dot(N, L), 0.0);
  let diffFill = max(dot(N, L2), 0.0) * 0.22;
  let amb = 0.22;

  let H = normalize(L + V);
  let spec = pow(max(dot(N, H), 0.0), mix(hide.gloss, 26.0, isSinew)) * mix(hide.spec, 0.3, isSinew);
  let specTint = mix(vec3f(0.85, 0.92, 1.0), tint, 0.45);

  let fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  let rim = fresnel * 0.28 * mix(vec3f(0.65, 0.85, 1.0), tint, 0.5);

  let shade = albedo * cavityAO * tint * (amb + diffKey * 0.92 + diffFill) + specTint * spec + rim;
  // A pilot must find a wreck in the dark, so it still takes the light of others.
  if (in.moult.x < 0.0) { return vec4f(unlit(shade) * 2.2, in.color.a); }
  let glow = hide.glow * (1.0 - isSinew);
  let growth = in.color.rgb * in.moult.y * 1.1 + vec3f(1.0, 0.40, 0.10) * in.moult.z * 0.55;
  return vec4f(shade + glow + growth, in.color.a);
}
