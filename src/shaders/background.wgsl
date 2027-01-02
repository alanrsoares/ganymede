// The backdrop: dust and stars in open play, or the place an authored stage flies
// through. Self-contained — reads only the frame uniforms (resolution, time,
// camera, scene), no simulation buffers.
//
// This is a fullscreen triangle in clip space: there is no world position for
// `viewProj` to move, so the camera arrives as a pixel offset instead and each
// layer shifts by its own fraction of it. That fraction *is* the layer's depth —
// the near stars track the camera almost exactly, the nebula floor barely
// budges, and a stage scrolling past reads as distance rather than a treadmill.

struct Uniforms {
    resolution: vec2f,
    time: f32,
    // Which mask the last boss wears, 0..3 (render/scenery.ts): its court changes.
    mask: f32,
    // World pixels -> clip space. Shared by every pass (see render/view.ts).
    viewProj: mat4x4f,
    // The same camera in drawing-buffer pixels (see render/gpu.ts). Zero for
    // all-range play, where the field origin never moves.
    camera: vec2f,
    // Stage scenery: x = place (SCENERY order in render/scenery.ts, 0 = the open
    // field), y = how far through the stage the pilot is, 0..1.
    scene: vec2f,
    // The court: how full its columns of signs stand, left and right (0..1), and
    // how many of the three eyes are open. The womb has one eye: 0 is half shut.
    columns: vec2f,
    eyes: f32,
    // The trench (world/breath.ts). How far in its ice is drawn: to exp(-ice) of
    // its way from the middle, or from the door if this is below 0.
    ice: f32,
    // The middle of the door in world pixels, how far it is open, and the angle
    // of its dark lane.
    door: vec4f,
    // How far the light that burns comes out of it, in pixels.
    glare: f32,
    // How far the way down from this place to the next one is, 0..1. 0 is play.
    passage: f32,
    // The womb: where its eye looks, in world pixels across, and how hard, 0..1.
    gaze: vec2f,
    // From this camera down to the camera of the next place, in pixels.
    onward: f32,
}
@group(0) @binding(0) var<uniform> u: Uniforms;

// Pixels of the scene to each pixel that is drawn: above 1 at a level that
// draws the backdrop small (render/backdrop.ts). An edge is then one drawn pixel
// soft, or it turns into a stair.
override STEP: f32 = 1.0;

// 1 draws the way down too, and the ice of chapter 0. Its code alone would slow play, so render/backdrop.ts
// has a pipeline of its own for it.
override PASSES: bool = false;

// What the way down does to a place (see `Sight`). All are 0 in play.
var<private> loose: f32 = 0.0; // how far the drowned city has come off its floor
var<private> dry: f32 = 0.0; // 1 where the water of the trench has gone
var<private> behind: f32 = 0.0; // 1 where nothing stands before the deep of the trench
var<private> dilated: f32 = 0.0; // how far the pupil of the womb has opened

// The depth ladder: each layer's share of the camera, far to near. Nothing
// reaches 1.0 — a layer that tracked the camera exactly would sit in the play
// plane and read as debris the pilot should be dodging. The base gradient and
// the vignette take no share at all: they are the frame, not the world.
const PAR_FLOOR = 0.06;
const PAR_HAZE = 0.14;
const PAR_STAR_FAR = 0.28;
const PAR_STAR_MID = 0.55;
const PAR_STAR_NEAR = 0.9;

@vertex
fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  // Fullscreen triangle.
  let p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(p[vi], 0.0, 1.0);
}

// Value noise with its analytic slope: x = value, yz = d/dp. The slope is what
// lets every surface below be lit without sampling the noise again.
fn noised(p: vec2f) -> vec3f {
  let i = floor(p);
  let f = fract(p);
  let w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let dw = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  let a = hash21(i);
  let b = hash21(i + vec2f(1.0, 0.0));
  let c = hash21(i + vec2f(0.0, 1.0));
  let d = hash21(i + vec2f(1.0, 1.0));
  let k = a - b - c + d;
  return vec3f(a + (b - a) * w.x + (c - a) * w.y + k * w.x * w.y,
    dw * vec2f(b - a + k * w.y, c - a + k * w.x));
}

// Each octave is turned as well as doubled, which hides the noise grid.
fn fbmd(p: vec2f, octaves: i32) -> vec3f {
  let turn = mat2x2f(0.8, -0.6, 0.6, 0.8);
  let back = mat2x2f(0.8, 0.6, -0.6, 0.8);
  var x = p;
  var m = mat2x2f(1.0, 0.0, 0.0, 1.0);
  var sum = vec3f(0.0);
  var amp = 0.5;
  for (var i = 0; i < octaves; i++) {
    let n = noised(x);
    sum += amp * vec3f(n.x, m * n.yz);
    amp *= 0.5;
    x = 2.0 * (turn * x);
    m = 2.0 * (back * m);
  }
  return sum;
}

// Surface normal of a height field from its slope.
fn bumpNormal(slope: vec2f, k: f32) -> vec3f {
  return normalize(vec3f(-slope * k, 1.0));
}

// One star layer. Magnitudes follow a steep curve: many faint, few bright.
// `uv` already carries this layer's share of the camera, so new stars hash in
// off-screen and the field never loops.
fn starLayer(uv: vec2f, density: f32, drift: f32, tw: f32) -> f32 {
  let g = uv * density + vec2f(drift, drift * 0.3);
  let cell = floor(g);
  let rnd = hash21(cell);
  if (rnd < 0.9) { return 0.0; }
  let pos = 0.25 + 0.5 * vec2f(hash21(cell + 3.7), hash21(cell + 8.1));
  let d = length(fract(g) - pos);
  let mag = pow(hash21(cell + 1.3), 5.0);
  let core = smoothstep(0.05 + 0.05 * mag, 0.0, d) * (0.22 + 0.78 * mag);
  let halo = mag * 0.12 * exp(-d * 16.0) * smoothstep(0.25, 0.1, d);
  return (core + halo) * (0.8 + 0.2 * sin(tw + rnd * 400.0));
}

// --- the sky --------------------------------------------------------------------

struct Air {
  low: vec3f,   // empty space
  dust: vec3f,  // cloud in shadow
  lit: vec3f,   // cloud facing the light
  sun: vec2f,   // where that light comes from, screen space
}

fn airOf(place: f32) -> Air {
  if (place == 1.0) {
    return Air(vec3f(0.012, 0.014, 0.026), vec3f(0.030, 0.026, 0.036),
      vec3f(0.150, 0.095, 0.058), vec2f(-0.7, -0.71));
  }
  return Air(vec3f(0.010, 0.014, 0.030), vec3f(0.018, 0.030, 0.052),
    vec3f(0.050, 0.100, 0.112), vec2f(-0.6, -0.8));
}

// Dust lanes with a lit side, and stars that dim behind them.
fn sky(auv: vec2f, par: vec2f, air: Air) -> vec3f {
  let t = u.time * 0.006;
  let warp = fbmd((auv + par * PAR_FLOOR) * 0.9 + vec2f(t, 3.0), 2);
  let n = fbmd((auv + par * PAR_HAZE) * 1.5 + warp.yz * 0.4 + vec2f(7.0, t), 4);
  let cloud = smoothstep(0.34, 0.72, n.x);
  let lit = mix(air.lit, air.lit.zxy * vec3f(1.05, 0.9, 0.8), smoothstep(0.42, 0.62, warp.x));
  let facing = clamp(0.45 - dot(n.yz, air.sun) * 0.32, 0.0, 1.0);
  var col = air.low + mix(air.dust, lit * 1.25, facing * facing) * cloud;

  var stars = starLayer(auv + par * PAR_STAR_FAR, 60.0, u.time * 0.006, u.time * 1.1) * 0.7;
  stars += starLayer(auv + par * PAR_STAR_MID, 30.0, u.time * 0.012, u.time * 1.4);
  stars += starLayer(auv + par * PAR_STAR_NEAR, 13.0, u.time * 0.02, u.time * 1.7);
  if (stars <= 0.0) { return col; }
  let hue = noised((auv + par * PAR_STAR_MID) * 4.0).x;
  return col + stars * mix(vec3f(0.62, 0.8, 1.0), vec3f(1.0, 0.78, 0.55), hue)
    * (1.0 - 0.75 * cloud);
}

// --- stage scenery --------------------------------------------------------------
// One light and one idea per place. Everything stays darker than any bullet and
// slower than any hazard, so it reads as place and never as a target. Distance
// is haze: a far layer fades toward the air behind it, never toward black.

const PAR_SCENE_FAR = 0.2;
const PAR_SCENE_NEAR = 0.42;

// Jupiter, growing as the pilot closes in. Its storm looks back.
fn planet(auv: vec2f, par: vec2f, aspect: f32, progress: f32) -> vec3f {
  let size = mix(0.5, 0.86, progress);
  let q = (auv - vec2f(aspect * 0.90, mix(0.10, 0.26, progress))) / size;
  let r2 = dot(q, q);
  let sun = normalize(vec3f(-0.74, -0.36, 0.42));
  if (r2 >= 1.0) {
    let edge = sqrt(r2) - 1.0;
    let day = clamp(dot(normalize(q), sun.xy) * 0.7 + 0.45, 0.0, 1.0);
    return sky(auv, par, airOf(1.0)) + vec3f(0.15, 0.085, 0.045) * exp(-edge * 16.0) * day;
  }
  let n = vec3f(q, sqrt(1.0 - r2));
  let tilt = mat2x2f(0.94, 0.34, -0.34, 0.94);
  let m = tilt * q;
  let lon = m.x / sqrt(max(1.0 - m.y * m.y, 0.05)) + u.time * 0.004;
  // The storm bends the bands round itself.
  let s = (m - vec2f(-0.36, 0.30)) * vec2f(1.0, 1.9);
  let near = exp(-dot(s, s) * 26.0);
  let curl = fbmd(vec2f(lon * 3.0, m.y * 9.0), 4);
  let lat = m.y * 8.5 + (curl.x - 0.5) * 1.7 + near * 1.6 * s.y / (abs(s.y) + 0.16);
  let band = 0.5 + 0.5 * sin(lat) * (0.7 + 0.3 * sin(lat * 2.7 + 1.0));
  var col = mix(vec3f(0.17, 0.075, 0.042), vec3f(0.40, 0.31, 0.22), band);
  col *= 0.75 + 0.5 * curl.x;
  let ring = 0.5 + 0.5 * sin(length(s) * 60.0 + atan2(s.y, s.x) * 2.0);
  col = mix(col, vec3f(0.34, 0.075, 0.035) * (0.65 + 0.35 * ring), smoothstep(0.3, 0.7, near));
  col *= smoothstep(0.02, 0.05, length(s * vec2f(3.4, 0.55)));
  let day = smoothstep(-0.12, 0.75, dot(n, sun));
  let limb = 0.35 + 0.65 * n.z;
  return mix(vec3f(0.004, 0.004, 0.007), col * limb * 0.66, day);
}

// One dead leviathan per cell. rgb = lit bone, a = coverage.
fn skeleton(p: vec2f, period: f32, seed: f32, sun: vec2f) -> vec4f {
  let id = floor(p.y / period);
  let rnd = hash21(vec2f(id, seed));
  let a = (hash21(vec2f(id, seed + 3.0)) - 0.5) * 1.7;
  let rot = mat2x2f(cos(a), sin(a), -sin(a), cos(a));
  var q = rot * vec2f(p.x - mix(0.2, 1.5, rnd), (fract(p.y / period) - 0.5) * period);
  let light = rot * sun;
  q.x += sin(q.y * 3.2 + rnd * 6.0) * 0.07;
  let len = period * 0.36;
  let along = 1.0 - pow(abs(q.y + 0.03) / len, 2.0);
  let ax = abs(q.x);
  let side = sign(q.x);

  // Ribs: every one its own length, spacing and thickness; some snapped off.
  let run = (q.y + ax * ax * 1.9 - ax * 0.12) / 0.074;
  let rib = floor(run);
  let h = hash21(vec2f(rib, side * 5.0 + seed + id * 3.0));
  let reach = 0.40 * sqrt(max(along, 0.0)) * select(0.72 + 0.4 * h, 0.16 + h, h < 0.2);
  let across = fract(run) - 0.5 + (h - 0.5) * 0.3;
  let thick = 0.24 * sqrt(clamp(1.0 - ax / max(reach, 0.001), 0.0, 1.0)) + 0.02;
  let s = across / thick;
  var cover = smoothstep(1.0, 0.72, abs(s)) * step(ax, reach);
  var n = vec3f(side * 0.35, s, 0.0);

  // Spine over the ribs, a knuckle to each vertebra.
  let knuckle = 0.5 + 0.5 * cos(run * 6.2832);
  let vert = (0.017 + 0.013 * knuckle) * sqrt(clamp(along, 0.0, 1.0));
  let onSpine = smoothstep(vert, vert * 0.75, ax);
  n = mix(n, vec3f(q.x / max(vert, 0.001), sin(run * 6.2832) * 0.5, 0.0), onSpine);
  cover = max(cover, onSpine * step(0.0, along));

  // Skull: a long wedge, small hollows set far back, a split running up the snout.
  let k = vec2f(ax, q.y + len + 0.10);
  let wide = 0.074 * smoothstep(-0.17, 0.05, k.y) * sqrt(clamp((0.11 - k.y) / 0.08, 0.0, 1.0));
  let onSkull = smoothstep(wide, wide * 0.86, ax) * step(-0.17, k.y);
  let hollow = smoothstep(0.024, 0.012, length(vec2f(k.x - 0.043 + (k.y - 0.045) * 0.5, (k.y - 0.045) * 0.6)) * 1.75);
  let split = smoothstep(0.007, 0.002, ax) * smoothstep(-0.03, -0.06, k.y) * 0.8;
  let socket = max(hollow, split);
  n = mix(n, vec3f(q.x / max(wide, 0.001), 0.0, 0.0) * 0.9, onSkull);
  cover = max(cover, onSkull);

  if (cover <= 0.0) { return vec4f(0.0); }
  let pit = fbmd(q * 26.0 + seed, 3);
  let nn = normalize(vec3f(n.xy - pit.yz * 0.10, 0.45 + sqrt(max(1.0 - dot(n.xy, n.xy), 0.0))));
  let key = pow(max(dot(nn, normalize(vec3f(light, 0.62))), 0.0), 1.4);
  let joint = 1.0 - 0.6 * smoothstep(0.07, 0.02, ax) * (1.0 - onSpine) * (1.0 - onSkull);
  let bone = vec3f(0.030, 0.032, 0.045) + vec3f(0.33, 0.235, 0.155) * key * (0.55 + 0.75 * pit.x);
  return vec4f(bone * joint * (1.0 - 0.9 * socket * onSkull), cover);
}

fn boneyard(auv: vec2f, par: vec2f, aspect: f32, progress: f32) -> vec3f {
  let sun = vec2f(-0.74, -0.67);
  // Front to back, so nothing hidden is ever computed.
  let near = skeleton(auv + par * PAR_SCENE_NEAR, 1.55, 9.0, sun);
  if (near.a >= 1.0) { return near.rgb; }
  var col = planet(auv, par, aspect, progress);
  let far = skeleton(auv * 2.1 + par * PAR_SCENE_FAR * 2.1, 1.35, 2.0, sun);
  col = mix(col, mix(vec3f(0.045, 0.036, 0.040), far.rgb, 0.42), far.a * 0.8);
  return mix(col, near.rgb, near.a);
}

// One ice wall per side. rgb = lit ice, a = coverage. `haze` is distance.
fn cliff(auv: vec2f, aspect: f32, shift: f32, depth: f32, haze: f32) -> vec4f {
  let right = auv.x > aspect * 0.5;
  let side = min(auv.x, aspect - auv.x);
  let y = auv.y + shift + select(0.0, 31.0, right);
  // Big buttresses first, then broken ledges.
  let big = noised(vec2f(y * 1.3, haze * 9.0)).x;
  let ledge = fbmd(vec2f(y * 5.0, 4.0 + haze * 9.0), 3).x;
  let edge = depth * (0.35 + 0.85 * big + 0.45 * ledge);
  if (side > edge) { return vec4f(0.0); }
  let inward = edge - side;
  let q = vec2f(side, y);
  let strata = fbmd(q * vec2f(5.0, 2.2) + vec2f(haze * 20.0, 0.0), 5);
  // Fracture planes: folding the noise turns soft hills into sharp ice.
  let fold = abs(strata.x * 2.0 - 0.94);
  let slope = strata.yz * sign(strata.x * 2.0 - 0.94) * vec2f(5.0, 2.2) * 0.30;
  let bank = exp(-inward * 14.0);
  let n = normalize(vec3f(-slope.x + bank * 1.5, -slope.y, 0.8));
  // The light is the abyss itself, so walls are lit from the open middle.
  let key = max(dot(n, normalize(vec3f(1.0, 0.35, 0.25))), 0.0);
  let fall = exp(-inward * 5.5);
  let vein = smoothstep(0.075, 0.0, fold) * exp(-inward * 4.0);
  let ice = vec3f(0.008, 0.017, 0.026)
    + vec3f(0.070, 0.190, 0.205) * key * key * (0.16 + 0.84 * fall)
    + vec3f(0.035, 0.150, 0.140) * vein * 0.55;
  return vec4f(ice, smoothstep(0.0, 0.004, inward));
}

// The swimmer: a long back sliding through the glow, lights along its flank.
fn swimmer(glow: vec3f, auv: vec2f, par: vec2f, aspect: f32) -> vec3f {
  let y = auv.y + par.y * 0.12 + u.time * 0.022;
  let period = 3.4;
  let k = fract(y / period);
  let id = floor(y / period);
  let sway = sin(y * 2.3 + u.time * 0.12) * 0.17 + (hash21(vec2f(id, 5.0)) - 0.5) * 0.4;
  let x = auv.x - aspect * 0.5 - sway;
  let body = 0.115 * smoothstep(0.08, 0.26, k) * pow(clamp((0.94 - k) / 0.68, 0.0, 1.0), 0.8);
  let fin = 0.17 * smoothstep(0.30, 0.38, k) * smoothstep(0.50, 0.38, k);
  let shape = smoothstep(0.05, -0.03, abs(x) - body - fin)
    * smoothstep(0.03, 0.16, k) * smoothstep(0.97, 0.88, k);
  let spots = smoothstep(0.17, 0.0, length(vec2f((abs(x) - body * 0.55) * 26.0, fract(y * 11.0) - 0.5)))
    * step(0.02, body) * (0.5 + 0.5 * sin(y * 7.0 - u.time * 0.9));
  return mix(glow, glow * 0.24, shape) + vec3f(0.05, 0.17, 0.14) * spots * shape;
}

// The open middle: fog, the swimmer, and drifting ice. The swimmer keeps away
// from the city: `alone` goes to 0 as it comes up.
fn abyss(auv: vec2f, par: vec2f, aspect: f32, alone: f32) -> vec3f {
  let mid = (auv.x - aspect * 0.5) / (aspect * 0.5);
  let t = u.time * 0.012;
  let warp = fbmd((auv + par * PAR_FLOOR) * 1.4 + t, 2);
  let fog = fbmd((auv + par * PAR_HAZE) * vec2f(2.2, 1.5) + warp.yz * 0.35, 4).x;
  let deep = exp(-mid * mid * 3.2);
  var col = mix(vec3f(0.006, 0.014, 0.024), vec3f(0.030, 0.105, 0.120), deep * (0.25 + 0.95 * fog * fog * 1.6));
  if (alone > 0.0) { col = mix(col, swimmer(col, auv, par, aspect), alone); }
  let motes = starLayer(auv + par * PAR_STAR_MID, 24.0, u.time * 0.03, u.time)
    + starLayer(auv + par * PAR_STAR_NEAR, 13.0, u.time * 0.05, u.time * 1.3);
  col += motes * vec3f(0.30, 0.52, 0.55);
  return col;
}

// How deep the city goes down: out of sight, and then its ground breaks away.
fn rootOf(x: f32) -> f32 {
  if (!PASSES || loose <= 0.0) { return -1e6; }
  return mix(-0.90, -0.10, smoothstep(0.0, 0.34, loose)) - 0.07 * hash21(vec2f(floor(x * 60.0), 5.0));
}

// A row of drowned towers, q.y up from their feet. x = coverage, y = light on
// the stone, z = lit windows. No two lean the same way and no top is level.
fn towers(q: vec2f, wide: f32, tall: f32, seed: f32) -> vec3f {
  let cell = floor(q.x / wide);
  for (var i = -1; i <= 1; i++) {
    let id = cell + f32(i);
    let r = hash21(vec2f(id, seed));
    let s = hash21(vec2f(seed, id + 40.0));
    let h = tall * (0.45 + 0.6 * r);
    // Loose, each one goes up in its own time, and shows the root it stood on.
    var y = q.y;
    if (PASSES && loose > 0.0) {
      y -= loose * (0.25 + 1.5 * hash21(vec2f(id + 3.0, seed)));
      if (y < rootOf(q.x) - 0.22 * s) { continue; }
    }
    let x = q.x - (id + 0.5) * wide - (s - 0.5) * 0.34 * y;
    let up = y / h;
    // Three blocks, each set back from the one below and pushed out of true.
    let level = clamp(floor(up * 3.0), 0.0, 2.0);
    let half = wide * (0.60 - 0.12 * level) * (0.75 + 0.4 * s) * (1.0 - 0.48 * smoothstep(0.0, 0.35, loose));
    let bx = x - (hash21(vec2f(id + level, seed + 9.0)) - 0.5) * wide * 0.22;
    let top = 1.0 + (r - 0.5) * 1.6 * bx / half * 0.2;
    // Some crowns are two horns.
    let gap = step(0.86, up) * step(abs(bx), half * 0.4) * step(0.5, s);
    let inside = min(half - abs(bx), (top - up) * h) - gap;
    if (inside <= 0.0) { continue; }
    let course = smoothstep(0.0, 0.16, fract(y * 24.0 + r));
    let face = smoothstep(-0.2, 0.9, -bx / half * sign(q.x + 0.0001));
    let g = vec2f(bx * 95.0, y * 48.0);
    let pane = step(0.93, hash21(floor(g) + id * 7.0)) * step(abs(fract(g.x) - 0.5), 0.17) * step(abs(fract(g.y) - 0.5), 0.33);
    return vec3f(smoothstep(0.0, 0.003, inside), (0.25 + 0.75 * face) * (0.6 + 0.4 * course) * (0.45 + 0.55 * up), pane);
  }
  return vec3f(0.0);
}

// The elder sign on a door: a star with bent arms, and an eye in the middle.
// `c` is from its middle, y up.
fn sealOn(c: vec2f) -> f32 {
  let r = length(c);
  let turn = 6.28318 / 5.0;
  let a = abs(fract((atan2(c.x, c.y) + r * 3.2) / turn + 0.5) - 0.5) * turn;
  let edge = dot(vec2f(cos(a), sin(a)) * r - vec2f(0.082, 0.0), normalize(vec2f(0.36, 0.63)));
  let lid = abs(length(vec2f(c.x, abs(c.y) + 0.016)) - 0.0272);
  return smoothstep(0.0060, 0.0020, abs(edge)) + 0.35 * exp(-abs(edge) * 80.0)
    + smoothstep(0.0032, 0.0008, lid) * step(abs(c.x), 0.022)
    + smoothstep(1.0, 0.6, length(c * vec2f(260.0, 95.0)));
}

// The house where he lies dreaming: two pylons, a lintel, and a door with a
// star on it. The door parts as `open` goes to 1. rgb = stone, a = coverage.
fn gate(q: vec2f, open: f32) -> vec4f {
  let x = abs(q.x);
  let wall = 0.215 - 0.10 * q.y;
  let roof = 0.50 + 0.035 * step(x, 0.075) + 0.10 * x;
  let inside = min(min(wall - x, roof - q.y), q.y - rootOf(q.x));
  if (inside <= 0.0) { return vec4f(0.0); }
  let worn = fbmd(q * vec2f(11.0, 17.0), 3).x;
  let course = smoothstep(0.0, 0.10, fract(q.y * 15.0));
  var stone = vec3f(0.012, 0.034, 0.038) + vec3f(0.060, 0.150, 0.142) * worn * smoothstep(0.0, 0.5, q.y);
  stone *= 0.6 + 0.4 * course;
  // The door has a sill, which nobody sees while the towers stand before it.
  let frame = min(min(0.128 - 0.07 * q.y - x, 0.40 - q.y), select(1.0, q.y, loose > 0.0));
  stone *= 1.0 + 0.9 * smoothstep(0.020, 0.0, abs(frame + 0.010));
  if (frame > 0.0) {
    // Behind the door there is only the light he dreams in.
    let breath = 0.85 + 0.15 * sin(u.time * 0.8);
    let within = vec3f(0.070, 0.330, 0.190) * breath * (0.35 + 0.65 * exp(-x * 14.0)) * (1.0 - 0.94 * dry);
    let leaf = x - 0.075 * open;
    let c = vec2f(q.x - sign(q.x) * 0.075 * open, q.y - 0.225);
    let seal = sealOn(c);
    var door = vec3f(0.010, 0.024, 0.027) * (0.6 + 0.9 * worn) * (0.7 + 0.3 * smoothstep(0.0, 0.10, fract(q.y * 7.5)));
    door += vec3f(0.230, 0.140, 0.036) * seal * (1.0 - 0.8 * open);
    door += within * 0.9 * exp(-leaf * 60.0) * (0.25 + open);
    stone = mix(within, door, smoothstep(0.0, 0.002, leaf));
  }
  return vec4f(stone, smoothstep(0.0, 0.003, inside));
}

// The sunken city. It stands on the floor of the trench, so it comes up into
// the window as the pilot goes down.
fn city(deep: vec3f, q: vec2f, open: f32) -> vec3f {
  let glint = vec3f(0.090, 0.330, 0.240);
  let clear = smoothstep(0.10, 0.36, abs(q.x));
  let near = towers(q, 0.19, 0.08 + 0.30 * clear, 3.0);
  let nearCol = vec3f(0.003, 0.009, 0.013) + vec3f(0.014, 0.040, 0.044) * near.y + glint * near.z * 0.7;
  behind = 1.0 - near.x;
  if (near.x >= 1.0) { return nearCol; }
  let house = gate(q - vec2f(0.0, 0.7 * loose), open);
  behind *= 1.0 - house.a;
  var col = deep;
  if (house.a < 1.0) {
    // The water shines behind the city, so its rows stand dark in front of it.
    let haze = vec3f(0.028, 0.120, 0.126) * smoothstep(1.35, 0.30, length((q - vec2f(0.0, 0.30)) * vec2f(0.8, 1.0)));
    col += haze;
    let far = towers(q + vec2f(0.03, 0.0), 0.085, 0.42 + 0.38 * clear, 11.0);
    col = mix(col, vec3f(0.012, 0.050, 0.056) + haze * (0.15 + 0.35 * far.y), far.x * 0.85);
    let mid = towers(q, 0.13, 0.60, 7.0);
    col = mix(col, vec3f(0.006, 0.022, 0.028) + vec3f(0.018, 0.062, 0.066) * mid.y + glint * mid.z * 0.4, mid.x);
    behind *= (1.0 - 0.75 * far.x) * (1.0 - mid.x);
  }
  col = mix(col, house.rgb, house.a);
  // Light spills from the open door over the water in front of it.
  col += vec3f(0.018, 0.085, 0.050) * open * (1.0 - dry) * exp(-length((q - vec2f(0.0, 0.2)) * vec2f(1.0, 0.75)) * 5.0);
  return mix(col, nearCol, near.x);
}

// The light that falls from the open door. It has one dark lane, and the gap of
// every ring lies there. `p` is from the middle of the door, y down.
const LANE_HALF = 0.3; // DOOR.half in world/breath.ts
fn doorLight(p: vec2f) -> vec3f {
  let open = u.door.z;
  if (open == 0.0) { return vec3f(0.0); }
  let r = length(p) + 0.0001;
  let a = atan2(p.x, p.y + 0.0001);
  let edge = (abs(a - u.door.w) - LANE_HALF) * r;
  let ray = noised(vec2f(a * 7.0, u.time * 0.20)).x * 0.6 + noised(vec2f(a * 19.0 + 5.0, u.time * 0.33)).x * 0.4;
  let down = smoothstep(-0.10, 0.10, p.y);
  let fan = smoothstep(0.0, 0.016, edge) * (0.45 + 0.75 * ray) * exp(-r * 1.1) * down;
  let rim = exp(-abs(edge) * 170.0) * smoothstep(0.05, 0.16, r) * exp(-r * 0.8) * down;
  var col = vec3f(0.050, 0.225, 0.130) * fan + vec3f(0.150, 0.480, 0.290) * rim;
  // The part of it that burns has a hard rim.
  let g = u.glare / u.resolution.y;
  let burn = smoothstep(g, g - 0.006, r) * step(0.001, g);
  col += (vec3f(0.140, 0.330, 0.170) * (0.35 + 0.5 * ray) + vec3f(0.40, 0.62, 0.34) * exp(min(r - g, 0.0) * 90.0)) * burn;
  return col * open;
}

// Splinters of ice in the water, `p` in screen heights. They show how it moves.
fn floes(p: vec2f, density: f32) -> f32 {
  let g = p * density;
  let cell = floor(g);
  let rnd = hash21(cell + 17.0);
  if (rnd < 0.62) { return 0.0; }
  let r1 = hash21(cell + 5.3);
  let turn = r1 * 6.28318 + u.time * (r1 - 0.5) * 0.5;
  let d = fract(g) - (0.3 + 0.4 * vec2f(hash21(cell + 3.1), hash21(cell + 9.7)));
  let q = vec2f(d.x * cos(turn) + d.y * sin(turn), d.y * cos(turn) - d.x * sin(turn));
  // A long kite, lit on one side of its ridge.
  let long = 0.10 + 0.14 * r1;
  let inside = 1.0 - abs(q.x) / long - abs(q.y) / (long * 0.34);
  return smoothstep(0.0, 0.18, inside) * select(0.45, 1.0, q.y > 0.0) * (0.4 + 0.6 * r1);
}

fn trench(auv: vec2f, par: vec2f, aspect: f32, progress: f32) -> vec3f {
  let door = u.door.xy / u.resolution.y - par;
  var col = canyon(auv, par, aspect, progress, door.y);
  col += doorLight(auv - vec2f(aspect * 0.5, door.y)) * (1.0 - dry);
  // Where this ice was before the water drew it in.
  let k = exp(abs(u.ice));
  let was = door + (auv - door) * vec2f(k, select(1.0, k, u.ice < 0.0));
  let ice = 0.55 * floes(was + par * 0.55, 11.0) + floes(was + par * PAR_STAR_NEAR, 6.5);
  return col + ice * (1.0 - dry) * vec3f(0.070, 0.135, 0.150);
}

fn canyon(auv: vec2f, par: vec2f, aspect: f32, progress: f32, doorAt: f32) -> vec3f {
  // Two walls, hazier with distance; the canyon narrows as the stage runs.
  // Front to back, so nothing hidden is ever computed. A narrow window gets
  // thinner walls, or they would meet and hide the city.
  let room = min(1.0, aspect / 1.35);
  let squeeze = (1.0 + 0.15 * progress) * room;
  let a = cliff(auv, aspect, par.y * PAR_SCENE_NEAR + 11.0, 0.20 * squeeze, 0.0);
  if (a.a >= 1.0) { return a.rgb; }
  let b = cliff(auv, aspect, par.y * 0.27 + 5.0, 0.32 * squeeze, 0.3);
  let mid = mix(vec3f(0.012, 0.040, 0.050), b.rgb, 0.75);
  if (b.a >= 1.0) { return mix(mid, a.rgb, a.a); }
  // From the feet of the house to the middle of its door is 0.225 of its size.
  let q = vec2f(auv.x - aspect * 0.5, doorAt - auv.y) / mix(0.72, 1.0, room) + vec2f(0.0, 0.225);
  var col = abyss(auv, par, aspect, smoothstep(0.34, 0.12, progress));
  col = city(col, q, max(u.door.z, smoothstep(0.86, 1.0, progress)));
  behind *= (1.0 - b.a) * (1.0 - a.a);
  return mix(mix(col, mid, b.a), a.rgb, a.a);
}

// Chapter 0: the ice before anything lay in it. A warm light is under it. It
// grows, and in the end it is a door.
fn firstIce(auv: vec2f, par: vec2f, aspect: f32, progress: f32) -> vec3f {
  let door = u.door.xy / u.resolution.y - par;
  let p = auv - door;
  let warm = vec3f(1.0, 0.76, 0.46);
  let breath = 0.92 + 0.08 * sin(u.time * 0.8);
  let near = breath * exp(-length(p * vec2f(0.85, 1.0)) * mix(5.0, 1.9, progress));
  let light = (0.16 + 0.80 * progress * progress) * near;
  let room = min(1.0, aspect / 1.35);
  let a = cliff(auv, aspect, par.y * PAR_SCENE_NEAR + 11.0, 0.15 * room, 0.0);
  let b = cliff(auv, aspect, par.y * 0.27 + 5.0, 0.25 * room, 0.3);
  // Clear ice lets the light through, most where it is thin.
  let lit = vec3f(0.55, 0.50, 0.42) * light;
  var col = sky(auv, par, airOf(0.0)) + warm * light
    + vec3f(0.10, 0.20, 0.34) * progress * progress * near * near;
  col = mix(col, b.rgb * 1.5 + vec3f(0.012, 0.030, 0.042) + lit * 0.8, b.a);
  let ice = 0.55 * floes(auv + par * 0.55, 11.0) + floes(auv + par * PAR_STAR_NEAR, 6.5);
  col += ice * (vec3f(0.060, 0.110, 0.130) + lit);
  let open = u.door.z;
  if (open > 0.0) {
    let out = max(abs(p.x) - 0.086, abs(p.y) - 0.125);
    let leaf = smoothstep(0.003, -0.003, out);
    let gap = smoothstep(0.004, 0.001, abs(p.x));
    col += warm * open * 0.55 * exp(-max(out, 0.0) * 16.0) * (1.0 - leaf);
    // The sign is cut into the light.
    let cut = min(0.8 * sealOn(vec2f(p.x, -p.y) * 1.05), 1.0) * (1.0 - gap);
    let slab = vec3f(1.0, 0.86, 0.62) * (0.80 + 0.25 * exp(-abs(p.x) * 22.0)) + 0.3 * gap;
    col = mix(col, mix(slab, vec3f(0.36, 0.15, 0.04), cut), leaf * open);
  }
  return mix(col, a.rgb * 1.4 + lit * 0.5, a.a);
}

// Where the pupil is, from the middle of the eye. It searches, slowly, and never
// settles on the centre. Then it finds the pilot.
fn lookOf(prey: vec2f) -> vec2f {
  let idle = vec2f(sin(u.time * 0.23) + 0.6 * sin(u.time * 0.61), 0.5 * sin(u.time * 0.37)) * vec2f(0.075, 0.018);
  return mix(idle, vec2f(clamp(prey.x * 0.32, -0.2, 0.2), 0.012), prey.y);
}

// Below 1 in the pupil. `g` is from the middle of it.
fn slitAt(g: vec2f, looks: f32) -> f32 {
  return length(g * vec2f(1.0, 0.21 + 0.10 * dilated)) / ((0.017 + 0.004 * sin(u.time * 0.8) - 0.006 * looks) * (1.0 + 2.6 * dilated));
}

// The middle of the eye in the wall, and where the prey is from it.
fn eyeAt(aspect: f32) -> vec2f { return vec2f(aspect * 0.5 + 0.05, 0.36); }
fn preyOf(par: vec2f, aspect: f32) -> vec2f {
  return vec2f(u.gaze.x / u.resolution.y - par.x - eyeAt(aspect).x, u.gaze.y);
}

// The eye in the wall. Returns rgb and how much of the flesh it replaces.
fn eyeIn(e: vec2f, open: f32, prey: vec2f) -> vec4f {
  // An uneven almond: the inner corner droops and the lids differ.
  let x = e.x / 0.52;
  let arch = max(1.0 - x * x, 0.0);
  let bow = e.y + 0.05 * x + 0.03 * x * x;
  let upper = open * 0.23 * pow(arch, 0.8) * (1.0 + 0.25 * x);
  let lower = open * 0.13 * arch;
  let gap = min(upper + bow, lower - bow);
  if (gap <= -0.004 || arch <= 0.0) { return vec4f(0.0); }
  let g = e - lookOf(prey);
  let r = length(g);
  let ang = atan2(g.y, g.x);
  let fibre = noised(vec2f(cos(ang), sin(ang)) * 9.0 + r * 5.0).x * 0.6
    + noised(vec2f(cos(ang), sin(ang)) * 23.0 - r * 9.0).x * 0.4;
  let vein = fbmd(e * 7.0 + 3.0, 3).x;
  let white = mix(vec3f(0.105, 0.080, 0.066), vec3f(0.13, 0.022, 0.022), smoothstep(0.09, 0.0, abs(vein - 0.44)) * smoothstep(0.1, 0.4, r));
  let iris = mix(vec3f(0.30, 0.150, 0.026), vec3f(0.060, 0.050, 0.014), smoothstep(0.05, 0.155, r)) * (0.35 + 1.1 * fibre);
  var col = mix(iris, white, smoothstep(0.150, 0.166, r));
  col *= 1.0 + 1.3 * prey.y * smoothstep(0.166, 0.150, r);
  let slit = slitAt(g, prey.y);
  col *= smoothstep(0.85, 1.25, slit);
  // Round it, then drop the upper lid's shadow across the top.
  col *= clamp(1.12 - dot(e, e) * 4.2, 0.1, 1.0) * smoothstep(-0.02, 0.10, upper + bow);
  let wet = smoothstep(0.020, 0.006, length((e - vec2f(-0.055, -0.045)) * vec2f(1.0, 1.4)));
  col += vec3f(0.22, 0.17, 0.15) * wet;
  return vec4f(col, smoothstep(-0.004, 0.004, gap));
}

// Inside the moon: a gullet of wet muscle, and an eye buried in its folds.
fn womb(auv: vec2f, par: vec2f, aspect: f32, progress: f32) -> vec3f {
  let p = auv + par * PAR_SCENE_NEAR;
  let mid = (auv.x - aspect * 0.5) / (aspect * 0.5);
  let e = auv - eyeAt(aspect);
  // Early on it opens only to look.
  let looks = u.gaze.y;
  let lids = mix(0.38, 1.0, u.eyes) * max(smoothstep(0.35, 0.6, progress), looks);
  // It does not blink at who goes in.
  let blink = smoothstep(0.985, 1.0, sin(u.time * 0.31)) * step(u.passage, 0.0);
  let open = lids * (1.0 - 0.9 * (1.0 - looks) * blink);
  let eye = eyeIn(e, open, preyOf(par, aspect));
  if (eye.a >= 1.0) { return eye.rgb; }
  let shown = max(smoothstep(0.22, 0.5, progress), looks);
  let bulge = shown * exp(-dot(e * vec2f(1.0, 1.7), e * vec2f(1.0, 1.7)) * 4.5);

  let warp = fbmd(p * 1.3, 3);
  // Rings of muscle bowing along the tunnel, parting round the eye.
  let phase = (p.y + mid * mid * 0.30) * 11.0 + (warp.x - 0.5) * 11.0;
  let crease = (e.y + 0.05 * e.x) * 26.0;
  let ringSlope = mix(vec2f(cos(phase) * mid * 0.5, cos(phase)) * 1.25,
    vec2f(e.x * 2.5, 0.75 * cos(crease + e.x * e.x * 20.0 * sign(e.y))), bulge * 0.85);
  let ring = 0.5 + 0.5 * mix(sin(phase), sin(crease + e.x * e.x * 20.0 * sign(e.y)), bulge * 0.85);
  let skin = fbmd(p * vec2f(3.0, 6.0) + warp.x * 3.0, 4);
  let n = bumpNormal(ringSlope + skin.yz * 0.38 + warp.yz * 0.22, 1.0);

  let beat = pow(0.5 + 0.5 * sin(u.time * 1.3 - p.y * 1.6), 5.0);
  let sun = normalize(vec3f(-0.35, -0.75, 0.42));
  let key = max(dot(n, sun), 0.0);
  let wet = pow(max(dot(n, normalize(sun + vec3f(0.0, 0.0, 1.0))), 0.0), 38.0);
  let pit = mix(0.22, 1.0, ring) * (0.45 + 0.9 * skin.x);
  // The middle of the tunnel is deepest, which also keeps the play lane dark.
  let deep = mix(0.52, 1.25, smoothstep(0.05, 0.95, abs(mid)));
  let vein = smoothstep(0.035, 0.0, abs(warp.x - 0.46)) * (0.35 + 0.65 * beat);
  var col = vec3f(0.018, 0.005, 0.012)
    + vec3f(0.200, 0.046, 0.052) * key * pit
    + vec3f(0.080, 0.016, 0.040) * pit * 0.35
    + vec3f(0.150, 0.085, 0.080) * wet * 0.5;
  col = col * max(deep, bulge * 0.8) + vec3f(0.115, 0.030, 0.012) * vein * 0.55;

  let socket = shown * open * exp(-abs(length(e * vec2f(0.52, 1.25)) - 0.20) * 22.0);
  return mix(col * (1.0 - 0.55 * socket), eye.rgb, eye.a);
}

// --- the Black Court -------------------------------------------------------------
// A walk up an aisle, in one-point perspective. A thing at depth `z` is drawn at
// 1 / z of its size round the vanishing point, so the feet of the obelisks and
// the steps between them keep one ground. Lengths are in window heights at z = 1.

const RANK = 0.86; // from one pair of obelisks to the next
const RANKS = 7.0;
const TALL = 0.27; // of an obelisk over the eye; its foot is 1 below it
const CAP = 0.87; // where its gold begins, as a share of its height
const ROWS = 15.0; // of signs down an obelisk
const TREADS = 13.0; // steps for each unit of depth
const WALK = 1.1; // the pilot's share of the camera, in depth
const MIST = vec3f(0.056, 0.024, 0.042);

// What the mask on the throne makes of the place, 0..1 each. None: the walk.
struct Rite {
  king: f32, // the Pharaoh: every light is lit, and burns in step
  dark: f32, // the Yellow Monk: every light is out
  howl: f32, // the Howler: the sky winds tight and the stones come apart
}

struct Aisle {
  mid: f32,  // from the middle line to the axis of an obelisk
  half: f32, // half the width of an obelisk
  stair: f32, // half the width of the steps
}

// A narrow window gets a narrow aisle, or its obelisks would stand outside it.
fn aisleOf(aspect: f32) -> Aisle {
  let half = 0.040 + 0.040 * aspect;
  let mid = 0.24 + 0.37 * aspect;
  return Aisle(mid, half, mid - 1.45 * half - 0.03);
}

// A sign cut in stone: 1 on its stroke.
fn glyph(g: vec2f, pick: f32) -> f32 {
  let r = length(g);
  var d = min(abs(g.x), abs(g.y + 0.15)); // a cross
  if (pick > 0.80) { d = min(max(abs(g.x), -g.y), abs(g.y + 0.72)); } // a pillar
  else if (pick > 0.58) { d = abs(r - 0.62); } // a sun
  else if (pick > 0.44) { d = max(abs(r - 0.66), -g.y - 0.1); } // horns
  else if (pick > 0.28) { d = min(abs(length(g + vec2f(0.0, 0.46)) - 0.32), max(min(abs(g.x), abs(g.y - 0.10)), -g.y - 0.14)); } // a life
  return smoothstep(0.24, 0.10, d) * step(max(abs(g.x), abs(g.y)), 0.92);
}

// The aisle side of an obelisk: old stone that rain has run down. Small things
// have bored it, in two patches. `f` runs across the face.
fn weathered(f: f32, v: f32, z: f32, id: f32) -> f32 {
  let rain = noised(vec2f(f * 6.0 + id * 5.0, v * 4.0)).x;
  if (z > 2.4) { return 0.72 + 0.56 * rain; }
  let rub = noised(vec2f(f * 16.0 + id, v * 90.0 + f * 9.0)).x;
  let tone = 0.62 + 0.40 * rain + 0.34 * rub;
  let lot = hash21(vec2f(id, 8.1));
  let off = min(abs(v - 0.16 - 0.16 * lot), abs(v - 0.56 - 0.20 * lot));
  let patch_ = 1.0 - off * 13.0 - abs(f - 0.30 - 0.45 * lot) * 1.3;
  if (patch_ < 0.0) { return tone; }
  let c = vec2f(f * 8.0, v * 72.0);
  let pick = hash21(floor(c) + id * 13.0);
  let r = length(fract(c) - 0.36 - 0.28 * vec2f(pick, fract(pick * 9.0)));
  let wide = 0.10 + 0.24 * fract(pick * 5.0);
  let bored = step(pick, 0.30 + 0.75 * patch_) * smoothstep(0.0, 0.25, patch_);
  return tone * (1.0 + bored * (0.55 * smoothstep(0.14, 0.02, abs(r - wide)) - 0.62 * smoothstep(wide, wide - 0.10, r)));
}

// One obelisk. `ax` runs out from the middle line, `y` down from the eye.
// `fill` is how far its signs burn, from the foot up. rgb = stone, a = coverage.
fn obelisk(ax: f32, y: f32, z: f32, id: f32, a: Aisle, w: Rite, fill: f32) -> vec4f {
  let s = 1.0 / z;
  let back = 1.0 / (z + 2.6 * a.half);
  if (ax < (a.mid - a.half) * back - 0.02 || ax > (a.mid + a.half) * s + 0.02) { return vec4f(0.0); }
  let px = 1.5 * STEP / u.resolution.y;
  var v = (s - y) / (s * (1.0 + TALL)); // 0 at the foot, 1 at the point
  var x = ax;
  let lot = hash21(vec2f(id, 3.7));
  // The Howler: each one snaps, and the top hangs where it was thrown.
  let snap = 0.40 + 0.34 * lot + 0.13 * (fbmd(vec2f((ax * z - a.mid) / a.half * 2.6, id * 9.1), 3).x - 0.45);
  let gap = w.howl * (0.030 + 0.055 * fract(lot * 7.3)) * (1.0 + 0.16 * sin(u.time * 0.5 + id * 2.1));
  var ember = 0.0;
  if (w.howl > 0.0) {
    let near_ = v - snap;
    if (near_ > 0.0) {
      v -= gap;
      x += s * w.howl * (fract(lot * 3.1) - 0.5) * (0.10 + 0.55 * near_) * a.half * 2.2;
      if (v < snap) { return vec4f(0.0); }
    }
    ember = w.howl * exp(-abs(v - snap) * 60.0);
  }
  if (v < 0.0 || v > 1.0) { return vec4f(0.0); }

  let taper = 1.0 - 0.34 * min(v, CAP);
  let c = max(0.0, (v - CAP) / (1.0 - CAP));
  let point = a.mid / (z + 1.3 * a.half);
  let outer = mix((a.mid + a.half * taper) * s, point, c);
  let edge = mix((a.mid - a.half * taper) * s, point, c);
  let inner = mix((a.mid - a.half * taper) * back, point, c);
  let cover = smoothstep(0.0, px, min(x - inner, outer - x)) * smoothstep(0.0, 0.10, v);
  if (cover <= 0.0) { return vec4f(0.0); }

  // Two faces: the aisle side looks at the light, the front carries the signs.
  let aisleSide = 1.0 - smoothstep(-px * 0.5, px * 0.5, x - edge);
  let across = (x - a.mid * s) / (a.half * s);
  let grain = noised(vec2f(across * 2.2 + id * 7.0, v * 24.0)).x * 0.6 + 0.14;
  let lamp = 0.45 + 0.75 * v;
  let capped = v > CAP || abs(v - CAP + 0.018) < 0.006;
  // The fill climbs the stone, and its front is the brightest.
  let front = fill * 1.03 - v / CAP;
  let burns = smoothstep(0.0, 0.02, front) * step(0.001, fill);
  let lip = exp(-abs(front) * 26.0) * step(0.001, fill);
  var stone: vec3f;
  if (capped) {
    // The capstone still has its gold, and a band under it.
    let shine = 0.55 + 1.35 * w.king - 0.42 * w.dark;
    stone = mix(vec3f(0.30, 0.165, 0.045), vec3f(0.62, 0.37, 0.115), aisleSide) * (0.62 + 0.62 * grain) * shine;
  } else {
    stone = mix(vec3f(0.038, 0.026, 0.040) * (0.45 + 1.1 * grain), vec3f(0.168, 0.112, 0.104) * lamp, aisleSide);
    if (aisleSide > 0.0) {
      stone *= mix(1.0, weathered((x - inner) / max(edge - inner, 0.001), v, z, id), aisleSide);
    }
    // An edge that is not quite sharp any more catches the light all the way up.
    stone += mix(vec3f(0.17, 0.095, 0.07), vec3f(0.24, 0.17, 0.52), w.dark) * exp(-abs(x - edge) * z * 210.0) * lamp;

    // A column of signs, and a light that reads down it. For the king the ranks
    // read in step, from the throne to the gate.
    let run = v * ROWS;
    let g = vec2f(across / (taper * 0.52), (fract(run) - 0.5) * -2.2);
    let tall = s * u.resolution.y * (1.0 + TALL) / ROWS; // of one sign, in pixels
    if (aisleSide < 1.0 && abs(g.x) < 0.92 && run > 1.0 && run < ROWS * CAP - 1.0 && tall > 4.0) {
      let cut = glyph(g, hash21(vec2f(floor(run) + id * 31.0, 2.0))) * smoothstep(4.0, 9.0, tall) * (1.0 - aisleSide);
      let read = pow(0.5 + 0.5 * sin(v * 5.0 + u.time * 0.7 + id * mix(2.0, 0.9, w.king)), 6.0);
      let iron = mix(vec3f(0.40, 0.150, 0.036), vec3f(0.62, 0.36, 0.10), w.king);
      let red = vec3f(0.62, 0.050, 0.030) * (0.55 + 0.45 * sin(u.time * 2.3 + run * 1.7 + id));
      stone += mix(iron * (0.26 + 0.86 * read), red, w.howl) * cut * (1.0 - 0.88 * w.dark);
      stone += vec3f(1.50, 0.86, 0.32) * cut * burns;
    }
    stone += vec3f(0.150, 0.074, 0.024) * burns + vec3f(0.95, 0.50, 0.17) * lip;
  }
  if (capped) { stone += vec3f(1.30, 0.74, 0.26) * smoothstep(0.94, 1.0, fill); }
  stone += vec3f(0.62, 0.085, 0.035) * ember;

  // Distance is haze.
  let far = 1.0 - exp(-max(z - 0.7, 0.0) * 0.20);
  let air = mix(MIST, vec3f(0.020, 0.013, 0.036), w.dark);
  return vec4f(mix(stone * (1.0 - 0.45 * w.dark), air, far), cover);
}

// The steps, from under the pilot to the foot of the pyramid. `p` is from the
// vanishing point. rgb = stone, a = coverage.
fn stairs(p: vec2f, travel: f32, a: Aisle, w: Rite) -> vec4f {
  let d = p.y;
  let ax = abs(p.x);
  if (d < 0.004 || ax > (a.stair + 0.06) * d) { return vec4f(0.0); }
  let px = STEP / u.resolution.y;
  let z = 1.0 / d;
  let run = (z + travel) * TREADS;
  let id = floor(run);
  let g = 1.0 - fract(run); // down one step: its tread, its nose, its riser
  let wide = d * d / TREADS / px; // of a step, in pixels
  let x = p.x * z; // across, in the units of the ground
  // The Howler lets go of the stones: the edge is eaten step by step.
  let eaten = w.howl * a.stair * (0.04 + 0.30 * hash21(vec2f(id, sideOf(p.x))) * smoothstep(0.02, 0.3, d));
  let kerb = 0.050 * (1.0 - w.howl);
  let edge = (a.stair + kerb - eaten) * d - ax;
  if (edge < 0.0) { return vec4f(0.0); }

  let worn = noised(vec2f(x * 11.0 + id * 3.1, id * 5.3 + g * 0.8)).x * 0.7 + 0.03;
  let soft = clamp(1.6 / wide, 0.05, 0.5);
  let tread = 1.0 - smoothstep(0.40 - soft, 0.40 + soft, g);
  let nose = exp(-abs(g - 0.42) * mix(16.0, 5.0, soft * 2.0));
  var step_ = mix(vec3f(0.030, 0.018, 0.026), vec3f(0.098, 0.058, 0.060), tread) + vec3f(0.115, 0.066, 0.052) * nose;
  step_ *= 0.40 + 1.1 * worn;
  // A step is a few pixels far off: there it is one tone and never a moire.
  step_ = mix(vec3f(0.052, 0.031, 0.036), step_, smoothstep(1.6, 4.5, wide));
  // Feet kept to the middle. It is worn dark there, which keeps the lane dark.
  let lane = abs(x) / a.stair;
  step_ *= mix(0.50, 1.0, smoothstep(0.0, 0.85, lane));

  let onKerb = smoothstep(-px, px, ax - a.stair * d) * (1.0 - w.howl);
  let slabs = smoothstep(0.0, 0.10, abs(fract(run / 6.0) - 0.5));
  step_ = mix(step_, vec3f(0.128, 0.076, 0.070) * (0.55 + 0.8 * worn) * mix(0.5, 1.0, slabs), onKerb);
  // The king's road: two lines of gold let into the steps, and lit kerbs.
  let line = exp(-abs(abs(x) - a.stair * 0.42) * 95.0) + 0.55 * exp(-abs(abs(x) - a.stair * 0.36) * 140.0);
  let chase = 0.55 + 0.45 * sin(z * 2.6 + travel * 2.6 - u.time * 1.1);
  step_ += vec3f(0.42, 0.235, 0.060) * (line + 0.55 * onKerb * slabs) * w.king * chase * (0.5 + 0.5 * tread);

  let far = 1.0 - exp(-max(z - 1.2, 0.0) * 0.13);
  let air = mix(MIST * 1.15, vec3f(0.022, 0.015, 0.040), w.dark);
  return vec4f(mix(step_ * (1.0 - 0.5 * w.dark), air, far), smoothstep(0.0, px * 1.5, edge));
}

fn sideOf(x: f32) -> f32 {
  return select(-1.0, 1.0, x >= 0.0);
}

// The three-lobed eye, hung over the pyramid. Its lobes open in turn on the last
// steps (`u.eyes`). Then it is gone: it has come down.
fn burningEye(q: vec2f, open: f32) -> vec3f {
  if (open <= 0.0) { return vec3f(0.0); }
  var fire = 0.0;
  var slit = 1.0;
  for (var i = 0; i < 3; i++) {
    let a = f32(i) * 2.0944 + 1.5708;
    let l = q - vec2f(cos(a), sin(a)) * 0.062;
    let r = length(l);
    let wide = smoothstep(0.0, 1.0, clamp(u.eyes - f32(i), 0.0, 1.0));
    let ball = smoothstep(0.060, 0.030, r) + 0.35 * exp(-r * 15.0);
    fire += ball * (1.0 + 1.5 * wide);
    slit *= smoothstep(0.7, 1.3, length(l * vec2f(1.0, 0.26 + 0.30 * wide)) / mix(0.0085, 0.017, wide));
  }
  let lick = 0.75 + 0.5 * fbmd(q * 16.0 + vec2f(0.0, u.time * 0.5), 3).x;
  return vec3f(0.40, 0.125, 0.026) * min(fire, 1.3 + 1.2 * min(u.eyes, 1.0)) * slit * lick * open;
}

// The black pyramid at the end of the aisle, tier on tier. `q` is from its
// point. rgb = stone, a = coverage.
fn pyramid(q: vec2f, size: f32, w: Rite) -> vec4f {
  let tier = 0.030 * size;
  if (q.y < 0.0 || q.y > tier * 13.0) { return vec4f(0.0); }
  let n = floor(q.y / tier);
  let f = fract(q.y / tier);
  let edge = (n + 0.35) * tier * 1.12 - abs(q.x);
  if (edge < 0.0) { return vec4f(0.0); }
  let px = STEP / u.resolution.y;
  let ledge = smoothstep(0.30, 0.0, f);
  let worn = noised(vec2f(q.x * 60.0, n * 9.0 + f)).x;
  var stone = mix(vec3f(0.024, 0.014, 0.026), vec3f(0.120, 0.062, 0.056), ledge) * (0.6 + 0.7 * worn);
  stone += vec3f(0.17, 0.07, 0.03) * exp(-q.y * 24.0) * (1.0 - w.dark);
  stone = mix(stone, MIST * (1.0 - 0.6 * w.dark), 0.30 + 0.55 * smoothstep(0.0, 0.26, q.y));
  return vec4f(stone, smoothstep(0.0, px * 1.5, edge) * (1.0 - smoothstep(tier * 8.0, tier * 13.0, q.y)));
}

// The sky turns slowly round the point of the pyramid, as if it drained there.
fn drain(q: vec2f, w: Rite) -> vec3f {
  let r = length(q * vec2f(0.86, 1.0));
  // The Howler winds it tight; the king all but stops it.
  let wind = mix(0.62, 1.55, w.howl) / (r + 0.20);
  let swirl = atan2(q.y, q.x) + wind + u.time * 0.010;
  let cloud = fbmd(vec2f(cos(swirl), sin(swirl)) * (1.2 + r * 2.5) + r * 1.5, 3) * 1.10;
  let thick = cloud.x * cloud.x;
  var low = mix(vec3f(0.013, 0.007, 0.024), vec3f(0.004, 0.003, 0.014), w.dark);
  low = mix(low, vec3f(0.012, 0.004, 0.014), w.howl);
  var lit = mix(vec3f(0.265, 0.092, 0.155), vec3f(0.300, 0.112, 0.118), w.king);
  lit = mix(lit, vec3f(0.108, 0.064, 0.215), w.dark);
  lit = mix(lit, vec3f(0.225, 0.062, 0.122), w.howl);
  var col = low + lit * thick;
  // Light on the side of each cloud that looks down the drain.
  col += lit * 0.30 * clamp(-dot(cloud.yz, normalize(q + 0.0001)), 0.0, 1.0) * cloud.x;
  let throat = mix(vec3f(0.215, 0.074, 0.034), vec3f(0.060, 0.022, 0.070), w.dark);
  col += mix(throat, vec3f(0.170, 0.050, 0.075), w.howl) * exp(-r * 4.2) * (0.35 + cloud.x);
  return col;
}

fn court(auv: vec2f, par: vec2f, aspect: f32, progress: f32, mask: f32) -> vec3f {
  let w = Rite(clamp(1.0 - abs(mask - 1.0), 0.0, 1.0),
    clamp(1.0 - abs(mask - 2.0), 0.0, 1.0), clamp(mask - 2.0, 0.0, 1.0));
  let a = aisleOf(aspect);
  let near = max(progress, min(mask, 1.0)); // the walk is over when the fight is on
  let p = auv - vec2f(aspect * 0.5, mix(0.395, 0.345, near));
  let travel = 0.0 - par.y * WALK;

  // Front to back, and only the ranks that this column of the window can cross:
  // one or two of them, except close to the middle line.
  var front = vec4f(0.0);
  let ax = max(abs(p.x), 0.001);
  let gone = floor(travel / RANK);
  let slack = 0.03 + 0.05 * w.howl; // the howl throws the tops aside
  let first = max(gone + 1.0, ceil(((a.mid - a.half) / (ax + slack) - 2.6 * a.half + travel) / RANK));
  let last = min(gone + RANKS, floor(((a.mid + a.half) / max(ax - slack, 0.001) + travel) / RANK));
  for (var id = first; id <= last; id += 1.0) {
    let z = id * RANK - travel;
    if (z < 0.42) { continue; }
    let o = obelisk(ax, p.y, z, id + select(0.0, 0.37, p.x > 0.0), a, w, select(u.columns.x, u.columns.y, p.x > 0.0));
    front += vec4f(o.rgb * o.a, o.a) * (1.0 - front.a);
    if (front.a > 0.995) { return front.rgb; }
  }
  let floor_ = stairs(p, travel, a, w);
  front += vec4f(floor_.rgb * floor_.a, floor_.a) * (1.0 - front.a);
  if (front.a > 0.995) { return front.rgb; }

  let size = mix(0.72, 1.0, near);
  let tip = p + vec2f(0.0, 0.085 * size + 0.010);
  let tomb = pyramid(tip, size, w);
  var col = drain(tip + vec2f(0.0, 0.055), w);
  let open = smoothstep(0.12, 0.45, progress) * (1.0 - min(mask, 1.0));
  col += burningEye(tip + vec2f(0.0, 0.105), open);
  // There is no floor beside the steps, only the dark that the feet go down into.
  col *= 1.0 - 0.62 * smoothstep(0.05, 0.60, p.y);
  col = mix(col, tomb.rgb, tomb.a);
  return front.rgb + col * (1.0 - front.a);
}

// --- the open field ---------------------------------------------------------------
// Ganymede from low orbit, asleep: old dark ground, pale lanes of furrows, and a
// shut lid as wide as a sea. What it dreams shines out along the seam.
struct Moon {
  room: f32, // a tall window gets a smaller moon
  size: f32,
  mid: vec2f,
}

fn moonOf(aspect: f32) -> Moon {
  let room = min(1.0, aspect / 1.1);
  let size = mix(0.62, 0.98, room);
  return Moon(room, size, vec2f(aspect * 0.5 + 0.10 * room, mix(0.24, 0.10, room) + size));
}

// Where the shut lid lies on the ground of the moon.
fn lidOf(room: f32) -> vec3f { return vec3f(-0.08, mix(-0.50, -0.60, room), 0.30 + 0.25 * room); }
const SAG = 0.34; // of the seam in the middle of the lid

fn orbit(auv: vec2f, par: vec2f, aspect: f32) -> vec3f {
  let m = moonOf(aspect);
  let room = m.room;
  let q = (auv + par * PAR_FLOOR - m.mid) / m.size;
  let r2 = dot(q, q);
  let sun = normalize(vec3f(-0.62, -0.60, 0.50));
  if (r2 >= 1.0) {
    let day = clamp(dot(normalize(q), sun.xy) * 0.8 + 0.35, 0.0, 1.0);
    return sky(auv, par, airOf(0.0)) + vec3f(0.050, 0.090, 0.095) * exp((1.0 - sqrt(r2)) * 26.0) * day;
  }
  let z = sqrt(1.0 - r2);
  // The ground crowds together toward the limb, as it does on a ball.
  let g = q / (0.45 + 0.55 * z);

  // `e.x` runs along the seam, which sags like the lashes of a sleeper; `bow` is
  // how far a point lies below it.
  let l = lidOf(room);
  let e = (g - l.xy) / l.z;
  let bow = e.y - SAG * (1.0 - e.x * e.x);
  let up = step(bow, 0.0);
  let far = length(vec2f(e.x * 0.80, bow * mix(1.75, 0.86, up)));
  let lid = 1.0 - smoothstep(0.80, 1.04, far);

  let broad = fbmd(g * 1.9 + vec2f(3.7, 9.1), 2);
  let fine = fbmd(g * 13.0 + broad.yz * 0.30, 2);
  // A lane keeps to one level line of the broad noise, and its furrows run with it.
  let uphill = broad.yz / max(length(broad.yz), 0.05);
  let off = (broad.x - 0.40) / max(length(broad.yz), 0.35);
  let lane = (1.0 - smoothstep(0.045, 0.058, abs(off + 0.03 * (fine.x - 0.41)))) * (1.0 - lid);

  // One crater to a cell, and not in every cell.
  let c = g * 4.6 + 20.0;
  let rnd = hash21(floor(c));
  let hole = fract(c) - 0.5 - 0.3 * (vec2f(rnd, hash21(floor(c) + 7.0)) - 0.5);
  let k = length(hole) / (0.05 + 0.30 * rnd * rnd * rnd) + 0.5 * (fine.x - 0.41);
  let pit = step(0.35, rnd) * (1.0 - lid);
  let rim = pit * exp(-(k - 1.05) * (k - 1.05) * 40.0);

  var slope = fine.yz * 0.15 + broad.yz * 0.10;
  slope += uphill * cos(off * 420.0) * 0.55 * lane * smoothstep(0.15, 0.45, z);
  slope += normalize(hole + vec2f(0.0001)) * (step(k, 1.0) * smoothstep(0.35, 0.9, k) - 0.8 * step(1.0, k) * smoothstep(1.6, 1.0, k)) * pit * 0.9;
  // The lid swells over what it covers, and folds along the seam.
  let away = vec2f(e.x * 0.64, bow * mix(1.75, 0.86, up)) / max(far, 0.05);
  let swell = away * smoothstep(0.0, 0.8, far);
  slope -= swell * 0.55 * lid;
  slope += away * cos(far * far * 40.0 + fine.x * 1.8) * 0.85 * lid * smoothstep(0.40, 0.72, far);
  // Something rolls to and fro under it.
  let roll = (e - vec2f(0.30 * sin(u.time * 0.31) + 0.10 * sin(u.time * 0.83), -0.02)) * vec2f(1.0, 1.2);
  slope -= roll * exp(-dot(roll, roll) * 8.0) * 3.0 * lid * up;

  let n = normalize(vec3f(q - slope * 0.7, z + 0.10));
  let key = max(dot(n, sun), 0.0);
  let old = mix(vec3f(0.078, 0.062, 0.058), vec3f(0.032, 0.041, 0.060), smoothstep(0.30, 0.62, broad.x));
  let ground = mix(old, vec3f(0.122, 0.166, 0.192), max(lane * 0.9, max(rim * 0.55, lid * 0.55)));
  let edge = smoothstep(0.0, 0.10, z); // soft, or the limb is a stair of pixels
  var col = vec3f(0.005, 0.008, 0.013) + edge * ground * (0.39 + 1.5 * fine.x) * key * key * 1.5;
  col += vec3f(0.030, 0.060, 0.064) * pow(1.0 - z, 3.0) * key * edge;

  let ends = smoothstep(1.05, 0.50, abs(e.x));
  let breath = 0.75 + 0.25 * sin(u.time * 0.45);
  let seam = abs(bow + 0.05 * (fine.x - 0.41));
  // It stirs: the light gathers and runs along the seam.
  let run = 0.5 + 0.25 * sin(e.x * 5.0 - u.time * 0.6) + 0.25 * sin(e.x * 8.3 + u.time * 0.37);
  let leak = ends * breath * (0.30 + 1.1 * run);
  col *= 1.0 - 0.8 * exp(-seam * 20.0) * ends;
  return col + vec3f(0.095, 0.340, 0.235) * leak * (exp(-seam * 70.0) + 0.30 * exp(-seam * mix(9.0, 6.0, up)));
}

// --- the way down -----------------------------------------------------------------
// Between two stages. Each pixel still looks at one place, the last or the next,
// through an opening that grows: the seam of the moon, a drain, a pupil.

struct Sight {
  place: f32, // 0 is the moon here, and NOWHERE is `light` alone
  auv: vec2f,
  par: vec2f,
  progress: f32,
  tint: vec3f,
  light: vec3f, // laid over it
  back: vec3f, // the light in the deep of the trench
}
const NOWHERE = -1.0;

// 0 before `a`, 1 after `b`.
fn span(a: f32, b: f32, t: f32) -> f32 { return clamp((t - a) / (b - a), 0.0, 1.0); }

// The next place, from further off, and what stands between shades it.
fn beyond(p: vec2f, mid: vec2f, off: f32, par: vec2f, shade: f32) -> Sight {
  return Sight(u.scene.x + 1.0, mid + p * off, par + vec2f(0.0, u.onward / u.resolution.y), 0.0, vec3f(shade), vec3f(0.0), vec3f(0.0));
}

// Down to the moon, and in by the seam that its dream shines out of. The ice
// parts like two lids, and the trench is under it.
fn bySeam(here: Sight, aspect: f32, t: f32) -> Sight {
  let mid = vec2f(aspect * 0.5, 0.42);
  let p = here.auv - mid;
  let m = moonOf(aspect);
  let l = lidOf(m.room);
  let near = span(0.05, 0.80, t);
  // Heights of the moon's picture in the window. It comes out of a point.
  let off = exp(mix(3.6, -3.2, near * (0.55 + 0.45 * near))) * (1.0 + 12.0 * pow(1.0 - span(0.05, 0.18, t), 3.0));
  // A point of the ground is 0.955 of the way out that it looks to be: a ball.
  let seam = m.mid + (l.xy + vec2f(0.0, SAG * l.z)) * 0.955 * m.size;
  let at = seam + p * off;
  let q = (at - m.mid) / m.size;

  let scale = 0.955 * m.size * l.z / off; // of the lid, in heights of the window
  let x = p.x / scale;
  let arch = max(1.0 - x * x, 0.0);
  let across = p.y + SAG * x * x * scale;
  let parted = 1.5 * pow(span(0.40, 0.76, t), 2.6);
  // The edge is broken, and its breaks grow as they come near.
  let run = p.x / (0.10 + parted) + 40.0 * step(0.0, across);
  let broken = noised(vec2f(run * 2.2, 3.0)).x * 0.7 + noised(vec2f(run * 7.0, 9.0)).x * 0.3;
  let gap = parted * arch * (0.72 + 0.5 * broken) - abs(across);
  if (gap > 0.0) {
    let thick = 0.30 * parted * (0.7 + 0.6 * broken) + 0.002;
    if (gap > thick) {
      let clear = smoothstep(0.0, 0.10 + 0.35 * parted, gap - thick);
      let back = 1.0 - span(0.42, 1.0, t);
      var s = beyond(p, mid, 1.0 + 1.9 * back * back, here.par, mix(0.25, 1.0, max(clear, span(0.72, 0.9, t))));
      s.light = vec3f(0.050, 0.180, 0.125) * (1.0 - clear) * (1.0 - span(0.60, 0.85, t));
      return s;
    }
    // The ice in section, lit from below.
    let d = gap / thick;
    let strata = fbmd(vec2f(run * 1.6, d * 2.6 + run * 0.15), 4);
    let fold = smoothstep(0.10, 0.0, abs(strata.x * 2.0 - 0.94));
    let ice = vec3f(0.010, 0.022, 0.032) + vec3f(0.075, 0.215, 0.205) * d * d * (0.35 + 1.1 * strata.x)
      + vec3f(0.040, 0.170, 0.130) * fold * d;
    return Sight(NOWHERE, at, here.par, 0.0, vec3f(0.0), ice, vec3f(0.0));
  }
  if (dot(q, q) < 1.0 && near > 0.0) {
    // Far off it is a spark, and comes out of the dark.
    return Sight(0.0, at, vec2f(0.0), 0.0, vec3f(smoothstep(3.6, 2.4, log(off))), vec3f(0.0), vec3f(0.0));
  }
  var s = here;
  s.auv = mid + p * exp(-1.5 * t * t);
  let halo = max(length(q) - 1.0, 0.0) / off;
  s.light = vec3f(0.030, 0.070, 0.072) * exp(-halo * 14.0) * smoothstep(3.6, 1.5, log(off));
  return s;
}

// The water runs out by a hole in the floor. What it held up falls the other
// way, and the hole is a throat.
fn byDrain(here: Sight, aspect: f32, t: f32) -> Sight {
  let falls = span(0.36, 0.82, t);
  let mid = vec2f(aspect * 0.5, mix(0.90, 0.50, smoothstep(0.0, 0.8, falls)));
  // From above it is round, and from the side it is flat.
  let p = here.auv - mid;
  let r = length(p * vec2f(1.0, mix(2.6, 1.0, smoothstep(0.0, 0.6, falls)))) + 0.0001;
  let hole = 1.9 * pow(falls, 2.8);
  let a = atan2(p.y, p.x);
  let turn = a + 2.2 * log(r) + t * 9.0;
  let ragged = noised(vec2f(cos(a), sin(a)) * 2.6 + 7.0).x * 0.7 + noised(vec2f(cos(a), sin(a)) * 8.0).x * 0.3;
  let inside = hole * (0.75 + 0.5 * ragged) - r;
  if (inside > 0.0) {
    let clear = smoothstep(0.0, 0.05 + 0.55 * hole, inside);
    let back = 1.0 - span(0.40, 1.0, t);
    var s = beyond(p, mix(vec2f(aspect * 0.5, 0.5), mid, back), 1.0 + 1.7 * back * back, here.par, mix(clear, 1.0, span(0.70, 0.92, t)));
    // The wet edge of the throat.
    let lip = exp(-inside / (0.012 + 0.10 * hole)) * (1.0 - span(0.62, 0.85, t));
    s.light = vec3f(0.150, 0.030, 0.034) * lip * (0.5 + ragged);
    return s;
  }
  // The surface goes down past the window, and what is over it is air.
  let level = 1.35 * pow(span(0.02, 0.46, t), 1.7) - 0.08;
  let wave = 0.012 * sin(here.auv.x * 9.0 + u.time * 2.3) + 0.020 * (noised(vec2f(here.auv.x * 5.0 - u.time, t * 9.0)).x - 0.5);
  let deep = here.auv.y - level - wave - 0.10 * exp(-p.x * p.x * 14.0) * span(0.10, 0.35, t);
  dry = smoothstep(0.0, -0.004 * STEP, deep);
  loose = 1.9 * pow(span(0.20, 0.72, t), 1.9);
  var s = here;
  // What still runs down the walls, and the foam round the hole.
  let runs = pow(noised(vec2f(here.auv.x * 70.0, here.auv.y * 2.5 - u.time * 5.0)).x, 6.0) * exp(deep * 3.0) * dry;
  let whirl = pow(noised(vec2f(cos(turn), sin(turn)) * 3.0 + log(r)).x, 3.0) * exp(-(r - hole) * mix(9.0, 2.5, falls)) * span(0.20, 0.45, t);
  let skin = exp(-abs(deep) * 160.0) * (0.15 + 1.1 * noised(vec2f(here.auv.x * 13.0 + u.time * 0.7, t * 14.0)).x)
    + 0.22 * exp(-abs(deep) * 16.0) * step(0.0, deep);
  s.light = vec3f(0.110, 0.330, 0.310) * (skin + runs * 0.7 + whirl * 1.1)
    * (1.0 - span(0.70, 0.80, t)) * step(0.0, level + 0.08);
  // The next place glows up out of the hole, so what falls stands dark before it.
  let ray = noised(vec2f(cos(a), sin(a)) * 5.0 + u.time * 0.15).x * 0.65 + noised(vec2f(cos(a), sin(a)) * 13.0 - u.time * 0.1).x * 0.35;
  s.back = vec3f(0.230, 0.040, 0.032) * exp(-length(p * vec2f(0.9, 1.0)) * 2.3) * (0.25 + 1.3 * ray * ray)
    * smoothstep(0.16, 0.42, t) * mix(0.3, 1.0, dry);
  s.light += s.back * 0.12 * dry;
  return s;
}

// Into the eye that has opened, by its pupil.
fn byPupil(here: Sight, aspect: f32, t: f32) -> Sight {
  let pupil = eyeAt(aspect) + lookOf(preyOf(here.par, aspect));
  let far = vec2f(aspect * 0.5, 0.395); // where the lines of the court meet
  let mid = mix(pupil, far, smoothstep(0.0, 0.55, t));
  let p = here.auv - mid;
  let near = span(0.0, 0.80, t);
  let off = exp(-4.4 * near * near * (1.6 - 0.6 * near));
  dilated = smoothstep(0.05, 0.70, t);
  let slit = slitAt(p * off, u.gaze.y);
  if (slit < 1.0) {
    let clear = mix(smoothstep(1.0, 0.45, slit), 1.0, span(0.70, 0.88, t)) * smoothstep(0.10, 0.60, t);
    let back = 1.0 - span(0.15, 1.0, t);
    return beyond(p, far, 1.0 + 2.4 * back * back, here.par, clear);
  }
  var s = here;
  s.auv = pupil + p * off;
  return s;
}

fn sightOf(here: Sight, aspect: f32) -> Sight {
  let t = u.passage;
  if (!PASSES || t <= 0.0) { return here; }
  if (here.place == 1.0) { return bySeam(here, aspect, t); }
  if (here.place == 2.0) { return byDrain(here, aspect, t); }
  return byPupil(here, aspect, t);
}

// Half a step of grain: gradients this dark show 8-bit bands without it.
fn grain(at: vec2f) -> f32 {
  return (hash21(at) - 0.5) / 255.0;
}

@fragment
fn fs(@builtin(position) fragCoord: vec4f) -> @location(0) vec4f {
  let at = fragCoord.xy * STEP;
  let uv = at / u.resolution;
  let aspect = u.resolution.x / u.resolution.y;
  // Both components of `auv` are fragCoord / resolution.y, so the camera
  // converts to this space by that one divide — no aspect correction needed.
  let auv = vec2f(uv.x * aspect, uv.y);
  let par = u.camera / u.resolution.y;
  let s = sightOf(Sight(u.scene.x, auv, par, u.scene.y, vec3f(1.0), vec3f(0.0), vec3f(0.0)), aspect);

  var col = vec3f(0.0);
  if (s.place == 2.0) { col = trench(s.auv, s.par, aspect, s.progress); }
  else if (s.place == 3.0) { col = womb(s.auv, s.par, aspect, s.progress); }
  else if (s.place == 4.0) { col = court(s.auv, s.par, aspect, s.progress, u.mask); }
  else if (s.place == 1.0) { col = boneyard(s.auv, s.par, aspect, s.progress); }
  else if (PASSES && s.place == 6.0) { col = firstIce(s.auv, s.par, aspect, s.progress); }
  else if (s.place == 0.0) { col = orbit(s.auv, s.par, aspect); }
  else if (s.place != NOWHERE) { col = sky(s.auv, s.par, airOf(0.0)); }
  if (PASSES) {
    // Without its water the stone is grey, and nothing shines behind it.
    col = mix(col, dot(col, vec3f(0.3, 0.5, 0.2)) * vec3f(0.62, 0.56, 0.72), 0.85 * dry);
    col = col * s.tint + s.light + s.back * behind;
  }

  // Vignette to focus the play area.
  let vig = 1.0 - 0.5 * pow(length(uv - 0.5) * 1.3, 2.2);
  col *= clamp(vig, 0.4, 1.0);
  // A small picture takes its grain when it is stretched, or the grain grows.
  if (STEP == 1.0) { col += grain(fragCoord.xy); }
  return vec4f(col, 1.0);
}

@group(0) @binding(1) var small: texture_2d<f32>;
@group(0) @binding(2) var smooth_: sampler;

@fragment
fn fs_stretch(@builtin(position) fragCoord: vec4f) -> @location(0) vec4f {
  let uv = fragCoord.xy / (STEP * vec2f(textureDimensions(small)));
  let col = textureSampleLevel(small, smooth_, uv, 0.0).rgb;
  return vec4f(col + grain(fragCoord.xy), 1.0);
}
