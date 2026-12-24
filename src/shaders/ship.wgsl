// 3D ship-hull mesh pass. Hulls are instanced procedural part-assemblies
// (hull/bake.ts) positioned in screen pixels like rocks, with three ship
// rotations: heading (screen-plane), a fixed camera tilt that leans the hull
// so its 3D form reads under the top-down camera, and roll for continuous
// banking (replaces the 5-frame sprite bank flip). Shares the frame uniform
// layout with the other passes: resolution .xy, time .z, depth scale .w.

struct Uniforms {
  resolution: vec2f,
  time: f32,
  _pad: f32,
  // World pixels -> clip space. Shared by every pass (see render/view.ts);
  // identity ortho today, so the depth scale it folds in is the old one.
  viewProj: mat4x4f,
}
@group(0) @binding(0) var<uniform> u: Uniforms;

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
  @location(4) tissue: vec4f, // [hull px when organic, 1-3 eye pupil or 4 throat, u, v]
  @location(5) look: vec4f,   // [gaze x, gaze y, lid, reach]
}

// Per-vertex rig (hull/bake.ts rigRow) and the per-ship state that plays it.
struct RigIn {
  @location(4) state: vec4f, // [drag x, drag y, clench, gaze angle]
  @location(9) root: vec4f,  // [pivot x, pivot y, reach, kind: 0 limb 1 eye 2 jaw]
  @location(10) play: vec4f, // [phase, swing, grip, lag]
}

// heading about Z (screen plane, y-down), tilt about X, roll about Y (the
// ship's forward axis) — applied Rz(heading) * Rx(tilt) * Ry(roll).
fn shipMat(heading: f32, tilt: f32, roll: f32) -> mat3x3f {
  let ch = cos(heading); let sh = sin(heading);
  let ct = cos(tilt);    let st = sin(tilt);
  let cr = cos(roll);    let sr = sin(roll);
  let rz = mat3x3f(ch, sh, 0, -sh, ch, 0, 0, 0, 1);
  let rx = mat3x3f(1, 0, 0, 0, ct, st, 0, -st, ct);
  let ry = mat3x3f(cr, 0, -sr, 0, 1, 0, sr, 0, cr);
  return rz * rx * ry;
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

// Limb bend at this vertex. Two detuned waves run root to tip so the cycle
// never visibly repeats; drag trails the limb behind the body's own motion;
// clench coils it ahead of a shot and throws it open as the shot leaves.
fn limbAngle(rig: RigIn, clock: f32, dir: vec2f) -> f32 {
  let r = rig.root.z;
  let a = clock + rig.play.x - rig.play.w * r;
  let b = clock * 0.43 + rig.play.x * 2.1 - rig.play.w * 0.6 * r;
  let wave = rig.play.y * (sin(a) + 0.4 * sin(b));
  let pull = dir.y * rig.state.x - dir.x * rig.state.y;
  return r * (wave * (1.0 - 0.6 * abs(rig.state.z))) + r * r * (pull + rig.play.z * rig.state.z);
}

@vertex
fn vsRigged(in: VSIn, rig: RigIn) -> VSOut {
  let clock = in.inst_att.z;
  var moved = in;
  let arm = in.pos.xy - rig.root.xy;
  let kind = rig.root.w;
  let limb = kind < 0.5 && rig.root.z > 0.0;
  if (limb) {
    let th = limbAngle(rig, clock, arm / max(length(arm), 0.001));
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
  // A limb rides the spine at its root, so the body wave cannot shear it.
  let spineY = select(in.pos.y, rig.root.y, limb || kind > 0.5);
  var out = place(moved, spineY);
  out.localPos = in.pos;
  let eye = f32(kind > 0.5 && kind < 1.5);
  out.tissue = vec4f(in.inst_loc.z, eye * (1.0 + rig.play.w) + 4.0 * f32(kind > 2.5), arm / max(rig.root.z, 0.001));
  // Saccades: the gaze holds, then jumps a little.
  let beat = floor(clock * 0.45 + rig.play.x);
  let jump = (fract(sin(vec2f(beat, beat + 7.0) * 12.9898) * 43758.5453) - 0.5) * 0.3;
  let blink = fract(clock * 0.055 + rig.play.x * 0.37);
  let lid = 1.0 - smoothstep(0.0, 0.018, abs(blink - 0.5));
  out.look = vec4f(vec2f(sin(rig.state.w), cos(rig.state.w)) * 0.26 + jump, lid,
    select(0.0, rig.root.z, limb && rig.play.w > 0.0)); // banding: tubes, not plates
  return out;
}

@vertex
fn vs(in: VSIn) -> VSOut {
  return place(in, in.pos.y);
}

fn place(in: VSIn, spineY: f32) -> VSOut {
  let ds = spineDeform(spineY, in.inst_att.z, in.inst_att.w, in.inst_art);
  var lp = in.pos;
  lp.x += ds.x;
  // Small-angle Rz(atan(slope)) on the normal — enough for flat shading.
  let ln = normalize(vec3f(
    in.nrm.x - ds.y * in.nrm.y, in.nrm.y + ds.y * in.nrm.x, in.nrm.z));

  let R = shipMat(in.inst_att.x, in.inst_att.y, in.inst_loc.w);
  let p = R * (lp * in.inst_loc.z);
  let n = R * ln;

  let wx = in.inst_loc.x + p.x;
  let wy = in.inst_loc.y + p.y;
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

// Multi-scale machined starfighter paneling: large primary armor sheets with
// selective sub-panel hatches (avoids repetitive brick tiling). Returns:
//   x = hairline seam AO (0 in groove, 1 on plate)
//   y = subtle per-plate alloy tone variation
//   z, w = local seam bevel gradient (for bump-mapped metallic edge glints)
fn hullPlating(p: vec2f) -> vec4f {
  let g1 = p * vec2f(2.4, 2.1);
  let c1 = floor(g1);
  let f1 = fract(g1);
  let h1 = hash3(vec3f(c1, 1.3));

  // Subdivide ~45% of primary sheets into smaller inspection hatches
  let sub = step(0.55, h1.z);
  let g2 = g1 * 2.0;
  let c2 = floor(g2);
  let f2 = fract(g2);
  let h2 = hash3(vec3f(c2, 7.9));

  let f = mix(f1, f2, sub);
  let h = mix(h1, h2, sub);

  let dx = min(f.x, 1.0 - f.x);
  let dy = min(f.y, 1.0 - f.y);
  let edge = min(dx, dy);
  let seam = smoothstep(0.018, 0.048, edge);

  // Directional bevel normal kick near panel grooves so key light catches edges
  let bx = (step(0.5, f.x) * 2.0 - 1.0) * (1.0 - smoothstep(0.02, 0.08, dx));
  let by = (step(0.5, f.y) * 2.0 - 1.0) * (1.0 - smoothstep(0.02, 0.08, dy));

  // Subtle alloy tone shift per plate (±8%, never loud)
  let tone = 0.92 + h.x * 0.16;
  return vec4f(seam, tone, bx, by);
}

// Fine longitudinal brushed-alloy micro-grain (reads like machined metal).
fn brushedAlloy(sym: vec3f) -> f32 {
  let streak = noise3D(vec3f(sym.x * 44.0, sym.y * 6.5, sym.z * 26.0));
  let micro = noise3D(sym * 32.0 + vec3f(2.1, 4.3, 1.7)) * 0.45;
  return 1.0 + (streak * 0.045 + micro * 0.03);
}

// Subtle recessed mechanical radiator ribs for dark sinew internals.
fn mechanicalLouvers(p: vec2f) -> f32 {
  let rib = smoothstep(0.18, 0.34, abs(fract(p.y * 14.0) - 0.5));
  let frame = smoothstep(0.06, 0.16, abs(fract(p.x * 4.0) - 0.5));
  return mix(0.76, 1.04, rib * frame);
}

// Clean squadron trim accent (narrow machined stripe along wings / nose).
fn squadronTrim(sym: vec3f) -> f32 {
  let wingTrim = smoothstep(0.50, 0.525, sym.x) * (1.0 - smoothstep(0.57, 0.595, sym.x));
  let spineTrim = (1.0 - smoothstep(0.07, 0.095, sym.x))
    * smoothstep(0.35, 0.38, sym.y) * (1.0 - smoothstep(0.68, 0.72, sym.y));
  return clamp(wingTrim + spineTrim * 0.65, 0.0, 1.0);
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

// Horror skin: ink with a colour drowned in it. The form comes from a violet
// sheen and from amber light behind the body, never from flat paint, so the
// silhouette stays black and its edge stays lit.
fn horrorSkin(in: VSOut, N: vec3f, L: vec3f, folds: f32) -> vec3f {
  let limb = step(0.001, in.look.w);
  let p = in.localPos;
  // Squaring drowns every tone but keeps their order: bone, then flesh, then ink.
  let pigment = in.baseCol * in.baseCol * 0.36 + vec3f(0.014, 0.009, 0.026);
  let blotch = 0.72 + 0.9 * noise3D(p * 4.3 + vec3f(9.0));
  let sunk = mix(1.0, mix(0.3, 1.2, smoothstep(0.0, 0.4, in.look.w)), limb);
  let key = max(dot(N, L), 0.0);
  var col = pigment * blotch * (1.0 + folds * 22.0) * sunk * (0.28 + 1.15 * key);

  let H = normalize(L + vec3f(0.0, 0.0, 1.0));
  let nh = max(dot(N, H), 0.0);
  col += vec3f(0.13, 0.09, 0.36) * pow(nh, 7.0) * 0.5 * sunk;
  col += vec3f(0.62, 0.66, 0.95) * pow(nh, 64.0) * 0.42;

  // Engraved: ink lines thicken as the form turns from the light. They run
  // round a limb and along the skin, and fade out where a hull is too small.
  let run = select((p.x * 0.62 + p.y + 0.10 * noise3D(p * 3.0)) * 30.0, in.look.w * 46.0, limb > 0.5);
  let line = abs(fract(run) - 0.5) * 2.0;
  let tone = clamp(key * 1.25 + nh * 0.25, 0.0, 1.0);
  let ink = 1.0 - smoothstep(tone - 0.16, tone + 0.16, line * 0.92);
  col *= mix(1.0, mix(0.34, 1.12, ink), 0.8 * smoothstep(34.0, 80.0, in.tissue.x));

  // A few pixels across there is no room for shadow: lift the skin and its edge.
  let near = smoothstep(18.0, 70.0, in.tissue.x);
  col *= mix(2.6, 1.0, near);

  let edge = 1.0 - max(N.z, 0.0);
  let behind = 0.45 + 0.55 * clamp(dot(N.xy, vec2f(-0.35, -0.94)), 0.0, 1.0);
  col += mix(vec3f(0.95, 0.50, 0.20), in.color.rgb, 0.18) * pow(edge, mix(1.5, 2.4, near)) * behind * mix(1.0, 0.62, near);

  // Cold light runs in the veins, strongest where the skin is thin.
  let vein = 1.0 - smoothstep(0.0, 0.07, abs(noise3D(p * 5.2 + vec3f(3.0))));
  let surge = 0.5 + 0.5 * sin(u.time * 1.6 - p.y * 5.0 + p.x * 2.0);
  return col + vec3f(0.02, 0.23, 0.25) * vein * vein * (0.15 + 0.85 * surge * surge) * (1.0 - limb * 0.75);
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
  let folds = sin(in.look.w * 60.0 + noise3D(in.localPos * 5.0) * 5.0) * 0.007 * step(0.001, in.look.w);
  let height = noise3D(in.localPos * 9.0) * 0.022 + folds;
  let bump = clamp(vec2f(dpdx(height), dpdy(height)) * in.tissue.x, vec2f(-0.7), vec2f(0.7));
  let k = 0.55;
  let tint = (1.0 - k) + k * in.color.rgb;

  if (in.tissue.y > 3.5) { return vec4f(gullet(in), in.color.a); }
  if (in.tissue.y > 0.5) { return vec4f(eyeball(in), in.color.a); }

  // Emissive parts (baked colour components > 1) skip the lambert term and
  // breathe slowly with procedural bio-luminescent pulse waves.
  let emissive = max(max(in.baseCol.r, in.baseCol.g), in.baseCol.b) > 1.0;
  if (emissive) {
    let n = noise3D(in.localPos * 10.0 + vec3f(0.0, u.time * 2.5, 0.0));
    let pulse = 0.84 + 0.16 * sin(u.time * 2.6 + in.localPos.y * 3.0) + 0.08 * n;
    // A burning limb is an ember at the root and white-hot at the tip.
    let heat = select(1.0, mix(0.22, 1.25, in.look.w * in.look.w), in.look.w > 0.0);
    // Grown light is hot iron: white at the core, ember where it turns away.
    let core = max(baseN.z, 0.0);
    let iron = in.baseCol * mix(0.2, 0.62, core * core) + vec3f(0.55, 0.6, 0.5) * pow(core, 5.0);
    return vec4f(mix(in.baseCol * tint, iron, organic) * pulse * heat, in.color.a);
  }

  if (organic > 0.5) {
    return vec4f(horrorSkin(in, normalize(baseN - vec3f(bump, 0.0)), L, folds), in.color.a);
  }

  // Bilaterally symmetric hull coordinates for crisp surface patterns
  let sym = vec3f(abs(in.localPos.x), in.localPos.y, in.localPos.z);
  let baseLum = dot(in.baseCol, vec3f(0.3, 0.59, 0.11));

  let isBone = smoothstep(0.58, 0.68, baseLum);
  let isCarapace = smoothstep(0.28, 0.36, baseLum) * (1.0 - isBone);
  let isSinew = smoothstep(0.14, 0.2, baseLum) * (1.0 - smoothstep(0.28, 0.36, baseLum));

  // 1. Multi-scale machined plating + bump-perturbed normal at seams
  let plate = hullPlating(sym.xy);
  let bumpStrength = (isBone * 0.22 + isCarapace * 0.16);
  let N = normalize(baseN + vec3f(plate.z, plate.w, 0.0) * bumpStrength);

  let seamAO = mix(0.84, 1.0, plate.x);
  let alloy = brushedAlloy(sym);
  let louvers = mechanicalLouvers(sym.xy);

  let machined = mix(1.0, plate.y * seamAO, isBone)
    * mix(1.0, mix(0.92, 1.04, plate.y) * mix(0.88, 1.0, plate.x), isCarapace)
    * mix(1.0, louvers, isSinew)
    * alloy;

  // 2. Subtle squadron trim painted onto bone armor (respects panel seams)
  let trim = squadronTrim(sym) * isBone * plate.x;
  let trimCol = mix(in.baseCol, in.color.rgb * 1.1, 0.52);
  let albedo = mix(in.baseCol, trimCol, trim * 0.55) * machined;

  // 3. Cavity depth AO + subtle weathering in lower recesses
  let cavityAO = clamp(0.82 + 0.24 * (in.localPos.z + 0.2), 0.76, 1.06);

  // 4. Two-point metallic shading (warm key + cool bounce + crisp rim)
  let diffKey = max(dot(N, L), 0.0);
  let diffFill = max(dot(N, L2), 0.0) * 0.22;
  let amb = 0.22;

  let H = normalize(L + V);
  let roughSpec = mix(22.0, 42.0, isBone * clamp((plate.y - 0.9) * 5.0, 0.0, 1.0));
  let specAmt = (0.24 + 0.18 * isBone) * plate.x;
  let spec = pow(max(dot(N, H), 0.0), roughSpec) * specAmt;
  let specTint = mix(vec3f(0.85, 0.92, 1.0), tint, 0.45);

  let fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  let rim = fresnel * 0.28 * mix(vec3f(0.65, 0.85, 1.0), tint, 0.5);

  let shade = albedo * cavityAO * tint * (amb + diffKey * 0.92 + diffFill) + specTint * spec + rim;
  return vec4f(shade, in.color.a);
}
