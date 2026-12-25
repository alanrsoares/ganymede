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
    _pad: f32,
    // World pixels -> clip space. Shared by every pass (see render/view.ts).
    viewProj: mat4x4f,
    // The same camera in drawing-buffer pixels (see render/gpu.ts). Zero for
    // all-range play, where the field origin never moves.
    camera: vec2f,
    // Stage scenery: x = place (SCENERY order in render/scenery.ts, 0 = the open
    // field), y = how far through the stage the pilot is, 0..1.
    scene: vec2f,
}
@group(0) @binding(0) var<uniform> u: Uniforms;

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

fn hash21(p: vec2f) -> f32 {
  var q = fract(vec3f(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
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

// A row of drowned towers, q.y up from their feet. x = coverage, y = light on
// the stone, z = lit windows. No two lean the same way and no top is level.
fn towers(q: vec2f, wide: f32, tall: f32, seed: f32) -> vec3f {
  let cell = floor(q.x / wide);
  for (var i = -1; i <= 1; i++) {
    let id = cell + f32(i);
    let r = hash21(vec2f(id, seed));
    let s = hash21(vec2f(seed, id + 40.0));
    let h = tall * (0.45 + 0.6 * r);
    let x = q.x - (id + 0.5) * wide - (s - 0.5) * 0.34 * q.y;
    let up = q.y / h;
    // Three blocks, each set back from the one below and pushed out of true.
    let level = clamp(floor(up * 3.0), 0.0, 2.0);
    let half = wide * (0.60 - 0.12 * level) * (0.75 + 0.4 * s);
    let bx = x - (hash21(vec2f(id + level, seed + 9.0)) - 0.5) * wide * 0.22;
    let top = 1.0 + (r - 0.5) * 1.6 * bx / half * 0.2;
    // Some crowns are two horns.
    let gap = step(0.86, up) * step(abs(bx), half * 0.4) * step(0.5, s);
    let inside = min(half - abs(bx), (top - up) * h) - gap;
    if (inside <= 0.0) { continue; }
    let course = smoothstep(0.0, 0.16, fract(q.y * 24.0 + r));
    let face = smoothstep(-0.2, 0.9, -bx / half * sign(q.x + 0.0001));
    let g = vec2f(bx * 95.0, q.y * 48.0);
    let pane = step(0.93, hash21(floor(g) + id * 7.0)) * step(abs(fract(g.x) - 0.5), 0.17) * step(abs(fract(g.y) - 0.5), 0.33);
    return vec3f(smoothstep(0.0, 0.003, inside), (0.25 + 0.75 * face) * (0.6 + 0.4 * course) * (0.45 + 0.55 * up), pane);
  }
  return vec3f(0.0);
}

// The house where he lies dreaming: two pylons, a lintel, and a door with a
// star on it. The door parts as `open` goes to 1. rgb = stone, a = coverage.
fn gate(q: vec2f, open: f32) -> vec4f {
  let x = abs(q.x);
  let wall = 0.215 - 0.10 * q.y;
  let roof = 0.50 + 0.035 * step(x, 0.075) + 0.10 * x;
  let inside = min(wall - x, roof - q.y);
  if (inside <= 0.0) { return vec4f(0.0); }
  let worn = fbmd(q * vec2f(11.0, 17.0), 3).x;
  let course = smoothstep(0.0, 0.10, fract(q.y * 15.0));
  var stone = vec3f(0.012, 0.034, 0.038) + vec3f(0.060, 0.150, 0.142) * worn * smoothstep(0.0, 0.5, q.y);
  stone *= 0.6 + 0.4 * course;
  let frame = min(0.128 - 0.07 * q.y - x, 0.40 - q.y);
  stone *= 1.0 + 0.9 * smoothstep(0.020, 0.0, abs(frame + 0.010));
  if (frame > 0.0) {
    // Behind the door there is only the light he dreams in.
    let breath = 0.85 + 0.15 * sin(u.time * 0.8);
    let within = vec3f(0.070, 0.330, 0.190) * breath * (0.35 + 0.65 * exp(-x * 14.0));
    let leaf = x - 0.075 * open;
    let c = vec2f(q.x - sign(q.x) * 0.075 * open, q.y - 0.225);
    let r = length(c);
    // The elder sign: a star with bent arms, and an eye in the middle.
    let turn = 6.28318 / 5.0;
    let a = abs(fract((atan2(c.x, c.y) + r * 3.2) / turn + 0.5) - 0.5) * turn;
    let edge = dot(vec2f(cos(a), sin(a)) * r - vec2f(0.082, 0.0), normalize(vec2f(0.36, 0.63)));
    let lid = abs(length(vec2f(c.x, abs(c.y) + 0.016)) - 0.0272);
    let seal = smoothstep(0.0060, 0.0020, abs(edge)) + 0.35 * exp(-abs(edge) * 80.0)
      + smoothstep(0.0032, 0.0008, lid) * step(abs(c.x), 0.022)
      + smoothstep(1.0, 0.6, length(c * vec2f(260.0, 95.0)));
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
  if (near.x >= 1.0) { return nearCol; }
  let house = gate(q, open);
  var col = deep;
  if (house.a < 1.0) {
    // The water shines behind the city, so its rows stand dark in front of it.
    let haze = vec3f(0.028, 0.120, 0.126) * smoothstep(1.35, 0.30, length((q - vec2f(0.0, 0.30)) * vec2f(0.8, 1.0)));
    col += haze;
    let far = towers(q + vec2f(0.03, 0.0), 0.085, 0.42 + 0.38 * clear, 11.0);
    col = mix(col, vec3f(0.012, 0.050, 0.056) + haze * (0.15 + 0.35 * far.y), far.x * 0.85);
    let mid = towers(q, 0.13, 0.60, 7.0);
    col = mix(col, vec3f(0.006, 0.022, 0.028) + vec3f(0.018, 0.062, 0.066) * mid.y + glint * mid.z * 0.4, mid.x);
  }
  col = mix(col, house.rgb, house.a);
  // Light spills from the open door over the water in front of it.
  col += vec3f(0.018, 0.085, 0.050) * open * exp(-length((q - vec2f(0.0, 0.2)) * vec2f(1.0, 0.75)) * 5.0);
  return mix(col, nearCol, near.x);
}

fn trench(auv: vec2f, par: vec2f, aspect: f32, progress: f32) -> vec3f {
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
  let floorAt = mix(1.62, 0.98, smoothstep(0.0, 0.62, progress));
  let q = vec2f(auv.x - aspect * 0.5, floorAt - auv.y) / mix(0.72, 1.0, room);
  var col = abyss(auv, par, aspect, smoothstep(0.34, 0.12, progress));
  col = city(col, q, smoothstep(0.86, 1.0, progress));
  return mix(mix(col, mid, b.a), a.rgb, a.a);
}

// The eye in the wall. Returns rgb and how much of the flesh it replaces.
fn eyeIn(e: vec2f, open: f32) -> vec4f {
  // An uneven almond: the inner corner droops and the lids differ.
  let x = e.x / 0.52;
  let arch = max(1.0 - x * x, 0.0);
  let bow = e.y + 0.05 * x + 0.03 * x * x;
  let upper = open * 0.23 * pow(arch, 0.8) * (1.0 + 0.25 * x);
  let lower = open * 0.13 * arch;
  let gap = min(upper + bow, lower - bow);
  if (gap <= -0.004 || arch <= 0.0) { return vec4f(0.0); }
  // It searches, slowly, and never settles on the centre.
  let look = vec2f(sin(u.time * 0.23) + 0.6 * sin(u.time * 0.61), 0.5 * sin(u.time * 0.37)) * vec2f(0.075, 0.018);
  let g = e - look;
  let r = length(g);
  let ang = atan2(g.y, g.x);
  let fibre = noised(vec2f(cos(ang), sin(ang)) * 9.0 + r * 5.0).x * 0.6
    + noised(vec2f(cos(ang), sin(ang)) * 23.0 - r * 9.0).x * 0.4;
  let vein = fbmd(e * 7.0 + 3.0, 3).x;
  let white = mix(vec3f(0.105, 0.080, 0.066), vec3f(0.13, 0.022, 0.022), smoothstep(0.09, 0.0, abs(vein - 0.44)) * smoothstep(0.1, 0.4, r));
  let iris = mix(vec3f(0.30, 0.150, 0.026), vec3f(0.060, 0.050, 0.014), smoothstep(0.05, 0.155, r)) * (0.35 + 1.1 * fibre);
  var col = mix(iris, white, smoothstep(0.150, 0.166, r));
  let slit = length(g * vec2f(1.0, 0.21)) / (0.017 + 0.004 * sin(u.time * 0.8));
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
  let e = vec2f(auv.x - aspect * 0.5 - 0.05, auv.y - 0.36);
  let open = smoothstep(0.35, 0.9, progress) * (1.0 - 0.9 * smoothstep(0.985, 1.0, sin(u.time * 0.31)));
  let eye = eyeIn(e, open);
  if (eye.a >= 1.0) { return eye.rgb; }
  let shown = smoothstep(0.22, 0.5, progress);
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

// One obelisk per cell down each side of the aisle. rgb = stone, a = coverage.
fn obelisks(auv: vec2f, aspect: f32, shift: f32, period: f32, size: f32, inset: f32) -> vec4f {
  let right = auv.x > aspect * 0.5;
  let side = min(auv.x, aspect - auv.x);
  let y = auv.y + shift;
  let id = floor(y / period);
  // Foot at the bottom of its cell, point at the top.
  let up = (1.0 - fract(y / period)) * period / size;
  let x = (side - inset) / size;
  let body = 0.105 - 0.036 * up;
  let point = (1.0 - up) * 0.62;
  let half = min(body, point);
  if (up > 1.0 || abs(x) > half) { return vec4f(0.0); }
  // Two faces meet at an edge; the aisle side takes the light.
  let lit = smoothstep(-0.012, 0.012, x - half * 0.15);
  var stone = mix(vec3f(0.010, 0.008, 0.016), vec3f(0.085, 0.056, 0.050), lit);
  stone *= 0.7 + 0.5 * fbmd(vec2f(x * 14.0, up * 9.0) + id * 7.0, 3).x;
  // The capstone still has its gold.
  stone = mix(stone, vec3f(0.24, 0.135, 0.040) * (0.4 + 0.6 * lit), step(0.84, up));
  // A column of signs, and a light that reads down it.
  let row = floor(up * 17.0);
  let g = vec2f((x + half * 0.42) / 0.030, (fract(up * 17.0) - 0.5) * 2.0);
  let pick = hash21(vec2f(row + id * 31.0, select(2.0, 5.0, right)));
  let bar = min(abs(g.x), abs(g.y - (pick - 0.5)));
  let ring = abs(length(g) - 0.55);
  let glyph = smoothstep(0.26, 0.12, select(bar, ring, pick > 0.55)) * step(max(abs(g.x), abs(g.y)), 0.9);
  let read = pow(0.5 + 0.5 * sin(up * 5.0 + u.time * 0.7 + id * 2.0), 6.0);
  stone += vec3f(0.26, 0.105, 0.022) * glyph * step(up, 0.80) * step(0.10, up) * (0.25 + 0.75 * read);
  return vec4f(stone, smoothstep(0.0, 0.006, half - abs(x)));
}

// The three-lobed eye, hung over the pyramid. It is gone when the pilot
// arrives: it has come down.
fn burningEye(q: vec2f, open: f32) -> vec3f {
  var fire = 0.0;
  var slit = 1.0;
  for (var i = 0; i < 3; i++) {
    let a = f32(i) * 2.0944 + 1.5708;
    let l = q - vec2f(cos(a), sin(a)) * 0.062;
    let r = length(l);
    fire += smoothstep(0.060, 0.030, r) + 0.35 * exp(-r * 15.0);
    slit *= smoothstep(0.7, 1.3, length(l * vec2f(1.0, 0.26)) / 0.0085);
  }
  let lick = 0.75 + 0.5 * fbmd(q * 16.0 + vec2f(0.0, u.time * 0.5), 3).x;
  return vec3f(0.40, 0.125, 0.026) * min(fire, 1.3) * slit * lick * open;
}

// Outside: a black pyramid under a sky with no stars left in it.
fn court(auv: vec2f, par: vec2f, aspect: f32, progress: f32) -> vec3f {
  let near = obelisks(auv, aspect, par.y * PAR_SCENE_NEAR, 1.25, 0.92, 0.10);
  if (near.a >= 1.0) { return near.rgb; }
  let far = obelisks(auv, aspect, par.y * PAR_SCENE_FAR + 0.4, 0.62, 0.42, 0.25);

  // The sky turns slowly round the apex, as if it drained there.
  let rise = mix(0.0, 0.07, progress);
  let apex = vec2f(aspect * 0.5, 0.34 - rise);
  let q = auv - apex;
  let r = length(q);
  let ang = atan2(q.y, q.x);
  let swirl = ang + 0.55 / (r + 0.22) + u.time * 0.010;
  let cloud = fbmd(vec2f(cos(swirl), sin(swirl)) * (1.2 + r * 2.6) + r * 1.5, 5);
  var col = mix(vec3f(0.010, 0.006, 0.022), vec3f(0.105, 0.040, 0.075), cloud.x * cloud.x * 1.5);
  col += vec3f(0.150, 0.052, 0.022) * exp(-r * 3.4) * (0.5 + cloud.x);

  // Two faces, laid in courses. Its foot is below the window.
  let wide = 0.66 * (q.y);
  let edge = wide - abs(q.x);
  if (q.y > 0.0 && edge > 0.0) {
    let ridge = q.x + q.y * 0.17;
    let lit = smoothstep(-0.004, 0.004, 0.0 - ridge);
    let course = fract(q.y * 26.0);
    let worn = fbmd(q * vec2f(13.0, 30.0), 3).x;
    var stone = mix(vec3f(0.008, 0.007, 0.014), vec3f(0.060, 0.038, 0.044), lit);
    stone *= (0.55 + 0.75 * worn) * mix(0.55, 1.0, smoothstep(0.0, 0.22, course));
    // Haze climbs it, so it stands far away.
    stone = mix(stone, vec3f(0.036, 0.017, 0.030), smoothstep(0.1, 0.75, q.y) * 0.65);
    stone += vec3f(0.20, 0.085, 0.025) * exp(-q.y * 16.0);
    col = mix(col, stone, smoothstep(0.0, 0.003, edge));
  }
  let open = smoothstep(0.12, 0.45, progress) * smoothstep(1.0, 0.86, progress);
  col += burningEye(q + vec2f(0.0, 0.15), open);
  col = mix(col, mix(vec3f(0.040, 0.020, 0.034), far.rgb, 0.55), far.a);
  return mix(col, near.rgb, near.a);
}

// --- the open field ---------------------------------------------------------------
// Ganymede from low orbit, asleep: old dark ground, pale lanes of furrows, and a
// shut lid as wide as a sea. What it dreams shines out along the seam.
fn orbit(auv: vec2f, par: vec2f, aspect: f32) -> vec3f {
  let room = min(1.0, aspect / 1.1); // a tall window gets a smaller moon
  let size = mix(0.62, 0.98, room);
  let q = (auv + par * PAR_FLOOR - vec2f(aspect * 0.5 + 0.10 * room, mix(0.24, 0.10, room) + size)) / size;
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
  let e = (g - vec2f(-0.08, mix(-0.50, -0.60, room))) / (0.30 + 0.25 * room);
  let bow = e.y - 0.34 * (1.0 - e.x * e.x);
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

@fragment
fn fs(@builtin(position) fragCoord: vec4f) -> @location(0) vec4f {
  let uv = fragCoord.xy / u.resolution;
  let aspect = u.resolution.x / u.resolution.y;
  // Both components of `auv` are fragCoord / resolution.y, so the camera
  // converts to this space by that one divide — no aspect correction needed.
  let auv = vec2f(uv.x * aspect, uv.y);
  let par = u.camera / u.resolution.y;
  let place = u.scene.x;

  var col = vec3f(0.0);
  if (place == 2.0) { col = trench(auv, par, aspect, u.scene.y); }
  else if (place == 3.0) { col = womb(auv, par, aspect, u.scene.y); }
  else if (place == 4.0) { col = court(auv, par, aspect, u.scene.y); }
  else if (place == 1.0) { col = boneyard(auv, par, aspect, u.scene.y); }
  else if (place == 0.0) { col = orbit(auv, par, aspect); }
  else { col = sky(auv, par, airOf(0.0)); }

  // Vignette to focus the play area.
  let vig = 1.0 - 0.5 * pow(length(uv - 0.5) * 1.3, 2.2);
  col *= clamp(vig, 0.4, 1.0);
  // Half a step of grain: gradients this dark show 8-bit bands without it.
  col += (hash21(fragCoord.xy) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}
