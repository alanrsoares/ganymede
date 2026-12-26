// Engine exhaust: one soft strip per nozzle (hull/bake.ts makePlumeMesh), laid
// along the thrust axis and always turned to the viewer. The fragment stage
// draws the whole jet in it: the exhaust of the ship's own drive (CLASS_SLOT in
// hull/catalog.ts), the glow of the nozzle and a long faint wake. Blended additively with no depth write; the hull still occludes it.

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
  @location(1) inst_att: vec4f, // [heading, tilt, throttle, phase]
  @location(2) inst_noz: vec4f, // nozzle offset in ship-local units, .w its radius
  @location(3) inst_col: vec4f, // team color + master alpha
  @location(4) inst_wake: vec4f, // [bend, reach in ship radii, drive, depth as in ship.wgsl]
  @location(6) pos: vec3f, // x: -1..1 across, y: 0..1 along
  @location(7) nrm: vec3f,
}

struct VSOut {
  @builtin(position) position: vec4f,
  @location(0) color: vec4f,
  @location(1) q: vec2f, // across and along, in nozzle radii
  @location(2) @interpolate(flat) jet: vec4f, // [flame, wake (nozzle radii), throttle, phase]
  @location(3) @interpolate(flat) drive: u32,
}

// Half the strip in nozzle radii: room for the glow and for the flutter.
const REACH_X = 3.2;

const FURNACE = 2u;
// By drive (0 pulse, 1 burner, 2 furnace, 3 needle): how long the jet and its wake are.
const FLAME_LEN = array<f32, 4>(1.15, 1.0, 0.85, 1.75);
const WAKE_LEN = array<f32, 4>(0.8, 1.0, 0.75, 1.35);

fn shipMat(heading: f32, tilt: f32, roll: f32) -> mat3x3f {
  let ch = cos(heading); let sh = sin(heading);
  let ct = cos(tilt);    let st = sin(tilt);
  let cr = cos(roll);    let sr = sin(roll);
  let rz = mat3x3f(ch, sh, 0, -sh, ch, 0, 0, 0, 1);
  let rx = mat3x3f(1, 0, 0, 0, ct, st, 0, -st, ct);
  let ry = mat3x3f(cr, 0, -sr, 0, 1, 0, sr, 0, cr);
  return rz * rx * ry;
}

@vertex
fn vs(in: VSIn) -> VSOut {
  let R = in.inst_loc.z;
  let throttle = in.inst_att.z;
  let phase = in.inst_att.w;
  let m = shipMat(in.inst_att.x, in.inst_att.y, in.inst_loc.w);
  let deep = m * in.inst_noz.xyz;
  let nozzle = vec3f(deep.xy / (1.0 - in.inst_wake.w * deep.z), deep.z) * R;
  let axis = m * vec3f(0.0, -1.0, 0.0);
  // Seen end on, the strip shrinks to the round glow of the nozzle.
  let seen = length(axis.xy);
  let dir = select(vec2f(0.0, 1.0), axis.xy / seen, seen > 0.001);
  let side = vec2f(-dir.y, dir.x);

  // A nozzle never gets thinner than the pixels can show.
  let w = max(in.inst_noz.w * R, 1.6);
  let breath = 1.0 + 0.05 * sin(u.time * 23.0 + phase) + 0.04 * sin(u.time * 41.0 + phase * 2.3);
  let drive = min(u32(in.inst_wake.z), 3u);
  var flame_len = FLAME_LEN;
  var wake_len = WAKE_LEN;
  let flame = (0.45 + 1.15 * throttle) * breath * R * seen * flame_len[drive];
  let wake = in.inst_wake.y * R * seen * wake_len[drive];
  let pad = w * REACH_X;
  let along = mix(-pad, max(flame, wake) + pad, in.pos.y);

  // The jet leaves straight, then drifts to the side that the ship slides from.
  let far = max(along, 0.0);
  let drift = in.inst_wake.x * far * far / (far + R);
  let at = in.inst_loc.xy + nozzle.xy + dir * along + side * (in.pos.x * pad + drift);
  let z = nozzle.z + axis.z * clamp(along, 0.0, flame);
  var clip = u.viewProj * vec4f(at, z, 1.0);
  // Keep the near/far guard the hardcoded transform had.
  clip.z = clamp(clip.z, 0.0, clip.w);

  var out: VSOut;
  out.position = clip;
  out.color = in.inst_col;
  out.q = vec2f(in.pos.x * pad, along) / w;
  out.jet = vec4f(flame / w, wake / w, throttle, phase);
  out.drive = drive;
  return out;
}

fn hash(p: vec2f) -> f32 {
  var h = fract(vec3f(p.xyx) * 0.1031);
  h += dot(h, h.yzx + 33.33);
  return fract((h.x + h.y) * h.z);
}

fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2f(1.0, 0.0)), s.x),
    mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), s.x),
    s.y,
  );
}

/** A soft column: 1 on its axis, near 0 past `r`. */
fn column(x: f32, r: f32) -> f32 {
  let k = x / r;
  return exp(-2.2 * k * k);
}

/** One spot of the jet, in nozzle radii and seconds. */
struct Spot {
  x: f32, // across
  y: f32, // along
  t: f32, // along, 0 at the nozzle and 1 at the tip
  n: f32, // turbulence that runs down the jet, 0..1
  throttle: f32,
  phase: f32,
}

/** How much of each heat a drive puts in a spot: team color, hot, white. */
fn burner(s: Spot) -> vec3f {
  // Calm at the nozzle, frayed at the tip.
  let x = s.x + (s.n - 0.5) * 1.7 * s.t;
  let r = mix(1.0, 0.3, s.t) + 0.25 * smoothstep(0.0, 0.12, s.t) * (1.0 - s.t);
  let fray = mix(1.0, smoothstep(0.15, 0.75, s.n + 0.35 * (1.0 - s.t)), s.t);
  let flame = column(x, r) * pow(1.0 - s.t, 1.25) * fray;
  let core = column(x, r * 0.45) * pow(clamp(1.0 - s.t * 1.7, 0.0, 1.0), 1.4);
  // Shock diamonds stand in the jet, faint in cruise and bright under boost.
  let cell = abs(fract(s.y / 2.3) - 0.5) * 2.0;
  let diamond = smoothstep(0.15, 0.75, 1.0 - cell - abs(x) * 1.1)
              * smoothstep(0.5, 1.5, s.throttle) * pow(1.0 - s.t, 0.8);
  return vec3f(flame * 0.7, flame * flame * 0.4, core * 0.7 + diamond * 0.8);
}

/** Rings of light leave the gill one by one, widen and fade. */
fn pulse(s: Spot) -> vec3f {
  let gap = 2.6;
  let at = fract(s.y / gap - u.time * (2.2 + 2.2 * s.throttle) - s.phase) - 0.5;
  let wide = 0.7 + 0.75 * s.t;
  // A ring seen almost edge on is a flat ellipse.
  let d = length(vec2f(s.x / wide, at * gap / (0.42 * wide))) - 1.0;
  let ring = exp(-9.0 * d * d) * pow(1.0 - s.t, 0.9);
  let thread = column(s.x, 0.3) * pow(1.0 - s.t, 1.6);
  return vec3f(ring * 0.9 + thread * 0.6, ring * 0.45, ring * ring * 0.25 + thread * 0.6);
}

/** Slow fire that rolls, beats like a heart and throws embers. */
fn furnace(s: Spot) -> vec3f {
  let beat = 0.85 + 0.15 * sin(u.time * 7.0 + s.phase);
  let roll = noise(vec2f(s.x * 0.7 + s.phase, s.y * 0.6 - u.time * 6.0));
  let x = s.x + (roll - 0.5) * 2.4 * s.t;
  let r = 1.25 - 0.55 * s.t;
  let billow = smoothstep(0.1, 0.65, roll * 0.7 + s.n * 0.3 + 0.55 * (1.0 - s.t));
  let fire = column(x, r) * pow(1.0 - s.t, 0.8) * billow * beat;
  let coal = column(x, r * 0.55) * pow(clamp(1.0 - s.t * 2.0, 0.0, 1.0), 1.2) * beat;
  let grid = vec2f(s.x * 1.6 + s.phase, s.y * 0.9 - u.time * 9.0);
  let spark = step(0.93, hash(floor(grid)))
            * smoothstep(0.45, 0.05, length(fract(grid) - 0.5))
            * smoothstep(0.1, 0.35, s.t) * (1.0 - s.t);
  // Heavies carry their nozzles side by side, so each burns lower.
  return vec3f(fire * 0.55, fire * fire * 0.38 + spark * 1.2, coal * 0.32);
}

/** A straight thin beam, with two threads of charge wound round it. */
fn needle(s: Spot) -> vec3f {
  let beam = column(s.x, 0.3 * (1.0 - 0.7 * s.t)) * pow(1.0 - s.t, 0.7);
  let sheath = column(s.x, 0.75 * (1.0 - 0.6 * s.t)) * pow(1.0 - s.t, 1.1);
  let turn = s.y * 1.25 - u.time * (22.0 + 12.0 * s.throttle) + s.phase;
  let wide = 0.95 * smoothstep(0.0, 0.1, s.t) * (1.0 - s.t);
  let a = column(s.x - sin(turn) * wide, 0.17) * (0.55 + 0.45 * cos(turn));
  let b = column(s.x + sin(turn) * wide, 0.17) * (0.55 - 0.45 * cos(turn));
  let arc = (a + b) * smoothstep(0.02, 0.12, s.t) * (1.0 - s.t);
  return vec3f(sheath * 0.45 + arc * 0.5, arc * 0.7, beam * 0.95);
}

fn burn(drive: u32, s: Spot) -> vec3f {
  // Literals: the shader check cannot resolve a const in a case.
  switch drive {
    case 0u: { return pulse(s); }
    case 2u: { return furnace(s); }
    case 3u: { return needle(s); }
    default: { return burner(s); }
  }
}

@fragment
fn fs(in: VSOut) -> @location(0) vec4f {
  let throttle = in.jet.z;
  let phase = in.jet.w;
  let x = in.q.x;
  let y = in.q.y;
  let run = u.time * (9.0 + 9.0 * throttle);
  let n = noise(vec2f(x * 0.8 + phase * 7.0, y * 0.55 - run)) * 0.65
        + noise(vec2f(x * 1.9 - phase * 3.0, y * 1.3 - run * 1.7)) * 0.35;
  let lit = smoothstep(-0.6, 0.25, y); // nothing burns in front of the nozzle

  let t = clamp(y / max(in.jet.x, 0.001), 0.0, 1.0);
  let heat = burn(in.drive, Spot(x, y, t, n, throttle, phase))
           * lit * (0.5 + 0.5 * min(throttle, 1.2));

  let s = clamp(y / max(in.jet.y, 0.001), 0.0, 1.0);
  let wake = column(x + (n - 0.5) * s, 0.55 + 0.6 * s) * pow(1.0 - s, 1.8)
           * (0.65 + 0.7 * n) * lit * step(0.001, in.jet.y);
  let glow = exp(-1.1 * dot(in.q, in.q)) * (0.25 + 0.35 * throttle);

  // Team color outside, white heat inside. A furnace burns dirtier.
  let team = in.color.rgb;
  let ember = vec3f(1.0, 0.5, 0.16);
  let hot = mix(mix(team, vec3f(1.0), 0.45), ember, select(0.0, 0.6, in.drive == FURNACE));
  let white = mix(team, vec3f(1.0), 0.88);
  let rgb = team * (heat.x + wake * 0.3) + hot * (heat.y + glow) + white * heat.z;
  // Fade to nothing before the strip ends, so its edge never shows.
  let edge = 1.0 - smoothstep(0.7, 1.0, abs(x) / REACH_X);
  return vec4f(rgb * edge * in.color.a, 1.0);
}
