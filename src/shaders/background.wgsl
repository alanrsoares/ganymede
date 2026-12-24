// Calm deep-space backdrop: a dark vertical gradient, a drifting nebula haze,
// and a couple of parallax star layers. Self-contained — reads only the frame
// uniforms (resolution + time + camera), no simulation buffers.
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
    // Stage scenery: x = place (SCENERY order in render/scenery.ts, 0 = open
    // space), y = how far through the stage the pilot is, 0..1.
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
  return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453123);
}

fn valueNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let a = hash21(i);
  let b = hash21(i + vec2f(1.0, 0.0));
  let c = hash21(i + vec2f(0.0, 1.0));
  let d = hash21(i + vec2f(1.0, 1.0));
  let uv = f * f * (3.0 - 2.0 * f);
  return mix(mix(a, b, uv.x), mix(c, d, uv.x), uv.y);
}

// One twinkling star layer at a given grid density + drift. `uv` already
// carries this layer's share of the camera, so the cell grid slides with it and
// new stars hash in off-screen — the field is infinite, never a looping tile.
fn starLayer(uv: vec2f, density: f32, drift: f32, tw: f32) -> f32 {
  let g = uv * density + vec2f(drift, drift * 0.3);
  let cell = floor(g);
  let f = fract(g);
  let rnd = hash21(cell);
  // Only the brightest cells hold a star; place it at a per-cell offset.
  if (rnd > 0.92) {
    let pos = vec2f(hash21(cell + 3.7), hash21(cell + 8.1));
    let d = length(f - pos);
    let star = smoothstep(0.08, 0.0, d);
    let flicker = 0.6 + 0.4 * sin(tw + rnd * 40.0);
    return star * flicker;
  }
  return 0.0;
}

// --- stage scenery --------------------------------------------------------------
// Colossal shapes behind the play plane. All of it stays darker than any bullet
// and slower than any hazard, so it reads as place and never as a target.

const PAR_SCENE_FAR = 0.2;
const PAR_SCENE_NEAR = 0.42;

fn fbm(p: vec2f) -> f32 {
  return valueNoise(p) * 0.55 + valueNoise(p * 2.1 + 5.2) * 0.3
    + valueNoise(p * 4.3 + 1.7) * 0.15;
}

// One dead leviathan per cell: a spine of vertebrae with ribs curling off it.
// Returns x = bone coverage, y = roundness for shading.
fn skeleton(p: vec2f, period: f32, seed: f32) -> vec2f {
  let id = floor(p.y / period);
  let rnd = hash21(vec2f(id, seed));
  var q = vec2f(p.x - mix(0.25, 1.5, rnd), (fract(p.y / period) - 0.5) * period);
  let a = (hash21(vec2f(id, seed + 3.0)) - 0.5) * 1.5;
  q = vec2f(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a));
  q.x += sin(q.y * 4.0 + rnd * 6.0) * 0.05;
  let along = clamp(1.0 - pow(abs(q.y) / (period * 0.4), 2.0), 0.0, 1.0);
  let ax = abs(q.x);
  // Ribs sag aft as they leave the spine, so the cage reads as curved.
  let r = (q.y + ax * ax * 2.2) / 0.085;
  let d = abs(fract(r) - 0.5);
  let thick = 0.32 * (1.0 - ax / 0.42);
  let rib = smoothstep(thick, thick - 0.07, d) * step(ax, 0.36 * sqrt(along));
  let vert = 0.034 + 0.014 * cos(r * 6.2832);
  let spine = smoothstep(vert, vert - 0.008, ax) * step(0.02, along);
  let round = max(rib * (1.0 - d / max(thick, 0.01)), spine * (1.0 - ax / vert));
  return vec2f(max(rib, spine), round);
}

fn boneyard(auv: vec2f, par: vec2f) -> vec3f {
  let far = skeleton(auv * 1.7 + par * PAR_SCENE_FAR * 1.7, 1.5, 2.0);
  let near = skeleton(auv + par * PAR_SCENE_NEAR, 1.35, 9.0);
  let grain = 0.6 + 0.6 * fbm((auv + par * PAR_SCENE_NEAR) * 14.0);
  let farCol = vec3f(0.055, 0.075, 0.095) * far.x * (0.4 + 0.6 * far.y);
  let nearCol = vec3f(0.21, 0.18, 0.14) * (0.2 + 0.75 * near.y) * grain;
  return mix(farCol, nearCol, near.x);
}

// Ice cliffs closing in from both sides, with something frozen inside them.
fn cliff(auv: vec2f, aspect: f32, shift: f32, depth: f32) -> vec3f {
  let p = vec2f(auv.x, auv.y + shift);
  let side = min(auv.x, aspect - auv.x);
  let flip = select(0.0, 31.0, auv.x > aspect * 0.5);
  let q = vec2f(side, p.y) + vec2f(0.0, flip);
  let edge = depth * (0.55 + 0.9 * fbm(vec2f(q.y * 2.6, flip)));
  let wall = smoothstep(edge, edge - 0.012, side);
  let facet = fbm(q * vec2f(9.0, 4.0) + fbm(q * 5.0) * 1.6);
  let crack = 1.0 - smoothstep(0.0, 0.035, abs(facet - 0.5));
  let lip = smoothstep(edge - 0.05, edge, side) * wall;
  // The sleepers: pale coils under the surface, one every couple of screens.
  let c = vec2f(side - depth * 0.45, (fract(q.y / 1.7) - 0.5) * 1.7);
  let coil = abs(fract((length(c) + 0.1 * facet) * 11.0 - atan2(c.y, c.x) / 6.2832) - 0.5);
  let sleeper = smoothstep(0.3, 0.12, coil) * smoothstep(0.22, 0.05, length(c * vec2f(1.5, 0.8)));
  let ice = vec3f(0.018, 0.055, 0.075) * (0.5 + facet)
    + vec3f(0.05, 0.13, 0.15) * (crack * 0.45 + lip * 0.9)
    + vec3f(0.08, 0.05, 0.1) * sleeper;
  return ice * wall;
}

fn trench(auv: vec2f, par: vec2f, aspect: f32, progress: f32) -> vec3f {
  let far = cliff(auv, aspect, par.y * PAR_SCENE_FAR, 0.44 + 0.1 * progress) * 0.5;
  let near = cliff(auv, aspect, par.y * PAR_SCENE_NEAR + 7.0, 0.24 + 0.08 * progress);
  return mix(far, near, step(0.0001, near.g));
}

// Inside the moon: living walls, and an eye that opens as the pilot nears it.
fn womb(auv: vec2f, par: vec2f, aspect: f32, progress: f32) -> vec3f {
  let p = auv + par * PAR_SCENE_NEAR;
  let warp = vec2f(fbm(p * 2.0), fbm(p * 2.0 + 9.0));
  let n = fbm(p * 3.0 + warp * 2.4);
  let vein = 1.0 - smoothstep(0.0, 0.045, abs(n - 0.5));
  let beat = pow(0.5 + 0.5 * sin(u.time * 1.6 - p.y * 2.0), 6.0);
  let fold = smoothstep(0.3, 0.75, n);
  var col = vec3f(0.075, 0.018, 0.04) * fold
    + vec3f(0.16, 0.045, 0.04) * vein * (0.35 + 0.65 * beat);

  let e = vec2f(auv.x - aspect * 0.5, auv.y - 0.4) + par * vec2f(0.03, 0.0);
  let shown = smoothstep(0.3, 0.45, progress);
  let open = 0.3 * smoothstep(0.35, 1.0, progress);
  let lid = open * (1.0 - pow(abs(e.x) / 0.62, 2.0));
  let gap = smoothstep(-0.01, 0.02, lid - abs(e.y)) * step(abs(e.x), 0.62) * shown;
  let r = length(e);
  let ray = 0.6 + 0.4 * valueNoise(vec2f(atan2(e.y, e.x) * 9.0, r * 9.0 - u.time * 0.15));
  let iris = smoothstep(0.27, 0.24, r) * ray * (0.35 + 0.65 * smoothstep(0.04, 0.22, r));
  let slit = smoothstep(0.0, 0.02, length(e * vec2f(4.5, 1.0)) - 0.2);
  let globe = vec3f(0.035, 0.02, 0.03) + vec3f(0.17, 0.06, 0.15) * iris * slit;
  let rim = smoothstep(0.05, 0.0, abs(lid - abs(e.y))) 
    * clamp(1.0 - pow(abs(e.x) / 0.62, 2.0), 0.0, 1.0) * shown;
  col = mix(col, globe, gap) + vec3f(0.09, 0.025, 0.035) * rim;
  return col;
}

// rgb = scenery light, a = how much open space it hides.
fn scenery(auv: vec2f, par: vec2f, aspect: f32) -> vec4f {
  var col = vec3f(0.0);
  if (u.scene.x == 1.0) { col = boneyard(auv, par); }
  else if (u.scene.x == 2.0) { col = trench(auv, par, aspect, u.scene.y); }
  else if (u.scene.x == 3.0) { col = womb(auv, par, aspect, u.scene.y); }
  return vec4f(col, smoothstep(0.004, 0.03, max(col.r, max(col.g, col.b))));
}

@fragment
fn fs(@builtin(position) fragCoord: vec4f) -> @location(0) vec4f {
  let uv = fragCoord.xy / u.resolution;
  let aspect = u.resolution.x / u.resolution.y;
  // Both components of `auv` are fragCoord / resolution.y, so the camera
  // converts to this space by that one divide — no aspect correction needed.
  let auv = vec2f(uv.x * aspect, uv.y);
  let par = u.camera / u.resolution.y;

  // Base gradient: deep blue-black, a touch lighter toward the bottom.
  var col = mix(vec3f(0.015, 0.02, 0.04), vec3f(0.03, 0.05, 0.09), uv.y);

  // Deep nebula floor — the art-directed base layer: large, slow, teal-dominant
  // clouds with warm pockets (matching the SpaceRage BG palette). Low frequency
  // + slow drift so it reads as far-away depth beneath everything else.
  let ft = u.time * 0.008;
  let fuv = auv + par * PAR_FLOOR;
  let fn1 = valueNoise(fuv * 1.3 + vec2f(ft, ft * 0.4));
  let fn2 = valueNoise(fuv * 2.4 - vec2f(ft * 0.3, ft * 0.6));
  let floorMask = smoothstep(0.35, 0.95, fn1 * 0.6 + fn2 * 0.4);
  let floorTint = mix(vec3f(0.02, 0.09, 0.11), vec3f(0.11, 0.05, 0.03), fn2);
  col += floorMask * floorTint;

  // Nearer drifting haze — two octaves of value noise, faint teal-violet, on top
  // of the floor for a second depth plane.
  let t = u.time * 0.02;
  let huv = auv + par * PAR_HAZE;
  let n = valueNoise(huv * 3.0 + vec2f(t, t * 0.5)) * 0.6
        + valueNoise(huv * 7.0 - vec2f(t * 0.7, t)) * 0.4;
  let nebula = smoothstep(0.6, 1.0, n);
  col += nebula * vec3f(0.05, 0.05, 0.12) * 0.5;

  // Parallax star layers (far = dim/slow, near = bright/fast).
  var stars = 0.0;
  stars += starLayer(auv + par * PAR_STAR_FAR, 60.0, u.time * 0.006, u.time * 2.0) * 0.5;
  stars += starLayer(auv + par * PAR_STAR_MID, 30.0, u.time * 0.012, u.time * 3.0) * 0.8;
  stars += starLayer(auv + par * PAR_STAR_NEAR, 16.0, u.time * 0.02, u.time * 4.0);
  // Colored stars: cluster toward cool-white, warm, or teal by a slow color
  // field, so the field isn't a uniform white sprinkle (matches the art).
  // The hue field travels with the star layers it tints (mid depth, so the
  // clusters stay put relative to the stars rather than sliding through them).
  let starHue = valueNoise((auv + par * PAR_STAR_MID) * 4.0 + vec2f(11.0, 7.0));
  let starTint = mix(vec3f(0.72, 0.86, 1.0), vec3f(1.0, 0.82, 0.6), starHue);
  col += vec3f(stars) * mix(vec3f(1.0), starTint, 0.55);

  if (u.scene.x > 0.0) {
    let sc = scenery(auv, par, aspect);
    col = mix(col, sc.rgb, sc.a);
  }

  // Vignette to focus the play area.
  let vig = 1.0 - 0.5 * pow(length(uv - 0.5) * 1.3, 2.2);
  col *= clamp(vig, 0.4, 1.0);

  return vec4f(col, 1.0);
}
