@group(0) @binding(1) var t_array: texture_2d_array<f32>;
@group(0) @binding(2) var s_sampler: sampler;
@group(0) @binding(3) var t_sign: texture_2d<f32>;

// Highest valid sprite-atlas layer index. Injected at pipeline creation from
// SPRITE_LAYER_COUNT - 1 (see gpu.ts `constants`); the default keeps this file
// valid WGSL on its own.
override LAYER_MAX: f32 = 0.0;

struct VSIn {
    @builtin(vertex_index) vi: u32,
    @location(0) posSize: vec4f,   // [cx, cy, hx, hy] in window pixels
    @location(1) rotShape: vec4f,  // [rot, shape, layer, _]
    @location(2) color: vec4f,
}

struct VSOut {
    @builtin(position) position: vec4f,
    @location(0) local: vec2f,     // [-1..1, -1..1]
    // Flat: `layer` packs a seed with an age, and a rounded blend can cross to the
    // next seed in a part of the quad.
    @location(1) @interpolate(flat) color: vec4f,
    @location(2) @interpolate(flat) shape: f32,
    @location(3) @interpolate(flat) layer: f32,
}

// 2D value noise — warps portal spirals so arms read organic, not geometric.
/** Three of them for the `f`th piece of a blast. */
fn hash3(f: f32, seed: f32) -> vec3f {
    return vec3f(hash21(vec2f(f, seed)), hash21(vec2f(seed, f + 3.1)), hash21(vec2f(f + 7.7, seed + 1.3)));
}

/** `pow(x, 2.0)` is undefined below zero: some GPUs give NaN, and the drawing ends
 * there in a hard edge. */
fn square(x: f32) -> f32 {
    return x * x;
}

fn valueNoise2(p: vec2f) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    let a = hash21(i);
    let b = hash21(i + vec2f(1.0, 0.0));
    let c = hash21(i + vec2f(0.0, 1.0));
    let d = hash21(i + vec2f(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn fbm2(p: vec2f) -> f32 {
    var v = 0.0;
    var a = 0.5;
    var pp = p;
    for (var i = 0; i < 3; i++) {
        v += a * valueNoise2(pp);
        pp = pp * 2.03 + vec2f(1.7, 9.2);
        a *= 0.5;
    }
    return v;
}

// Signed distance to a living shot (< 0 inside). +y is its heading. `k` matches
// BOLT_SPIT.. in world/types.ts; `t` runs per shot so a volley never syncs.
fn foeShot(k: i32, p: vec2f, t: f32) -> f32 {
    let r = length(p);
    let a = atan2(p.x, p.y);
    switch k {
        case 1: { // barb: a thorn with back-swept hooks
            let ax = abs(p.x);
            var d = ax - 0.31 * (1.0 - p.y * p.y);
            for (var i = 0; i < 2; i++) {
                let q = p.y - 0.42 + 0.62 * f32(i) + ax * 1.5;
                d = min(d, max(abs(q) - 0.17 * (1.0 - ax / 0.52), ax - 0.52));
            }
            return d * 0.8;
        }
        case 2: { // scale: a shell blade, edge first
            return max(length(p - vec2f(0.0, -0.18)) - 0.82, 0.70 - length(p - vec2f(0.0, -0.66)));
        }
        case 3: { // larva: segments that swim
            var d = 9.0;
            for (var i = 0; i < 5; i++) {
                let f = f32(i);
                let c = vec2f(sin(t * 11.0 + f * 1.2) * (0.06 + 0.05 * f), 0.62 - f * 0.36);
                d = min(d, length(p - c) - (0.34 - 0.045 * f));
            }
            return d;
        }
        case 4: { // spore: a pod in a coat of spines
            return (r - 0.50 - 0.44 * pow(0.5 + 0.5 * cos(a * 7.0 + t * 2.5), 5.0)) * 0.8;
        }
        case 5: { // hook: three claws wound round a hub
            let arm = pow(0.5 + 0.5 * cos(3.0 * (a + r * 1.7 - t * 6.0)), 1.5);
            return (r - 0.38 - 0.58 * arm) * 0.72;
        }
        case 6: { // splinter: a tumbling four-point shard of bone
            let c = cos(t * 4.0);
            let s = sin(t * 4.0);
            let q = abs(vec2f(p.x * c - p.y * s, p.x * s + p.y * c));
            return (pow(q.x, 0.74) + pow(q.y, 0.74) - 0.95) * 0.55;
        }
        case 7: { // tooth: a curved fang, point first
            let x = p.x - 0.30 * (p.y + 0.2) * (p.y + 0.2) + 0.08;
            return max(abs(x) - 0.42 * pow(max(0.0, 0.95 - p.y) / 1.6, 0.8), -0.72 - p.y) * 0.85;
        }
        case 8: { // eye: trailing its nerve
            let nerve = max(abs(p.x + sin(t * 9.0 + p.y * 7.0) * 0.12) - 0.09, max(p.y, -0.98 - p.y));
            return min(length(p - vec2f(0.0, 0.18)) - 0.60, nerve);
        }
        default: { // spit: a drop with a lashing tail
            let x = p.x + sin(t * 12.0 + p.y * 5.0) * 0.16 * max(0.0, 0.2 - p.y);
            let tail = max(abs(x) - 0.38 * smoothstep(-1.0, 0.35, p.y), max(-0.98 - p.y, p.y - 0.28));
            return min(length(p - vec2f(0.0, 0.30)) - 0.42, tail);
        }
    }
}

// Ink edge, hot rim, white heart: the ink holds the shape over any backdrop.
fn shadeShot(k: i32, p: vec2f, t: f32, rim: vec3f, px: f32) -> vec4f {
    let d = foeShot(k, p, t);
    let ink = 1.0 - smoothstep(0.10, 0.10 + px + 0.04, d);
    let skin = 1.0 - smoothstep(-px, px, d);
    let heart = smoothstep(0.06, 0.20, -d);
    var rgb = mix(vec3f(0.05, 0.0, 0.05), rim * 1.15, skin);
    rgb = mix(rgb, vec3f(1.0, 0.95, 0.98), heart);
    if k == 8 {
        let q = (p - vec2f(0.0, 0.26)) / vec2f(0.15, 0.36);
        rgb = mix(vec3f(0.16, 0.0, 0.05), rgb, smoothstep(0.75, 1.1, length(q)));
    }
    return vec4f(rgb, max(ink * 0.8, skin));
}

// A burst body: thick liquid thrown out in strands that stretch, thin and snap
// into drops, then rot away. `t` is its age, 0..1. The smooth union carries the
// surface direction along with the distance, so it is lit without resampling.
fn ichor(p: vec2f, seed: f32, t: f32, tint: vec3f, px: f32) -> vec4f {
    let grow = 1.0 - pow(1.0 - t, 5.0);
    let r = length(p);
    if r > 0.30 + 0.80 * grow { return vec4f(0.0); }
    var g = p / max(r, 0.001);
    let lump = valueNoise2(g * 1.9 + seed * 4.1);
    var d = r - (0.14 + 0.34 * lump) * sqrt(grow) * (1.0 - 0.6 * t);
    for (var i = 0; i < 11; i++) {
        let f = f32(i);
        let h = hash3(f, seed);
        let a = (f + h.x * 0.9) * 0.571;
        let dir = vec2f(cos(a), sin(a));
        let far = (0.24 + 0.62 * h.y) * grow;
        let s = clamp(dot(p, dir) / max(far, 0.001), 0.0, 1.0);
        let snap = smoothstep(0.14, 0.45 + 0.4 * h.z, t);
        let q = p - dir * far * s;
        let drop = p - dir * far;
        let strand = length(q) - mix(0.13, 0.028, sqrt(s)) + 0.15 * snap;
        let bead = length(drop) - (0.035 + 0.13 * h.z * h.z * (1.25 - h.y)) * (1.0 - 0.5 * t);
        let closest = select(q, drop, bead < strand);
        let e = min(strand, bead);
        let w = clamp(0.5 + 0.5 * (e - d) / 0.075, 0.0, 1.0);
        d = mix(e, d, w) - 0.075 * w * (1.0 - w);
        g = mix(closest / max(length(closest), 0.001), g, w);
    }
    // A big splash is one body seen closer, so it gains detail, not a fatter rim.
    let near = clamp(0.03 / px, 1.0, 3.0);
    let clot = fbm2(p * 5.0 * near + seed * 5.3);
    let rot = (1.35 * smoothstep(0.3, 1.0, t) - 0.35 - clot) * 0.4;
    let f = -max(d + (clot - 0.45) * 0.17, rot);
    if f <= 0.0 { return vec4f(0.0); }
    let bulge = smoothstep(0.0, 0.14 / near, f);
    // Ripples across the skin: the slope of a finer noise.
    let rp = p * 7.0 * near + seed * 2.9 + clot * 1.5;
    let r0 = valueNoise2(rp);
    let slope = vec2f(valueNoise2(rp + vec2f(0.25, 0.0)), valueNoise2(rp + vec2f(0.0, 0.25))) - r0;
    let n = normalize(vec3f(g * (1.0 - bulge) - slope * 3.0, 0.30 + 0.6 * bulge));
    let lit = max(0.0, dot(n, vec3f(-0.50, -0.62, 0.60)));
    let wet = pow(lit, 22.0);
    let edge = 1.0 - smoothstep(0.0, 0.07 / near, f);
    var rgb = mix(mix(vec3f(0.05, 0.10, 0.03), vec3f(0.24, 0.04, 0.20), smoothstep(0.32, 0.62, clot)), tint, edge * (1.0 - 0.7 * t));
    rgb *= 0.45 + 1.0 * lit;
    rgb += vec3f(0.9, 1.0, 0.75) * wet * 0.9 * (1.0 - t);
    rgb += tint * pow(1.0 - t, 8.0) * 0.7;
    return vec4f(rgb, smoothstep(0.0, 0.02, f) * (1.0 - smoothstep(0.75, 1.0, t)));
}

// --- blasts ----------------------------------------------------------------
// What a hit throws out. `t` is the age, 0..1. Every one opens fast, and its
// middle empties first, so a shot behind it is lost for a moment only.

/** Colour of burning gas: x = heat, 0 smoke .. 1 white. `cold` is proton fire. */
fn burning(heat: f32, cold: f32) -> vec3f {
    let ember = mix(vec3f(0.42, 0.045, 0.015), vec3f(0.02, 0.16, 0.24), cold);
    let flame = mix(vec3f(1.0, 0.36, 0.05), vec3f(0.12, 0.62, 0.80), cold);
    let core = mix(vec3f(1.0, 0.90, 0.62), vec3f(0.84, 0.98, 1.0), cold);
    var c = mix(vec3f(0.030, 0.024, 0.028), ember, smoothstep(0.0, 0.30, heat));
    c = mix(c, flame, smoothstep(0.22, 0.58, heat));
    return mix(c, core, smoothstep(0.55, 0.95, heat));
}

// Puffs of fire that roll out and burn from the middle, and pieces of the hull
// that outrun them, each with a tail of sparks. `tint` is the hull's colour.
fn fireball(p: vec2f, seed: f32, t: f32, tint: vec3f, cold: f32, px: f32) -> vec4f {
    let grow = 1.0 - 0.8 * pow(1.0 - t, 3.5);
    let r = length(p);
    // The gas rolls: the noise that tears it also carries it.
    if r > 1.0 { return vec4f(0.0); }
    let roll = vec2f(valueNoise2(p * 5.0 + seed * 1.7), valueNoise2(p * 5.0 + vec2f(5.2, 1.3) - seed)) - 0.5;
    let w = p + roll * 0.36 * grow;
    var gas = 0.0;
    var chip = vec4f(0.0);
    for (var i = 0; i < 9; i++) {
        let f = f32(i);
        let h = hash3(f, seed);
        let turn = (f + h.x * 0.9) * 0.6981 + seed;
        let dir = vec2f(cos(turn), sin(turn));
        let q = (w - dir * (0.06 + 0.50 * h.y) * grow) / ((0.13 + 0.17 * h.z) * (0.45 + 0.85 * grow));
        gas += exp(-dot(q, q) * 1.8) * (0.55 + 0.45 * h.z);

        // A shard: a sliver with a broken end, tumbling, lit from the upper left.
        let far = (0.30 + 0.64 * h.z) * grow;
        let spin = seed * 3.0 + f * 2.1 + (h.x - 0.5) * 11.0 * grow;
        let c = cos(spin); let s = sin(spin);
        let to = p - dir * far;
        let long = (0.030 + 0.085 * h.x * h.y) * (1.0 - 0.4 * t);
        let k = vec2f(c * to.x + s * to.y, c * to.y - s * to.x) / long;
        let d = max(abs(k.x + 0.25 * k.y) - 0.42 * (1.0 - 0.55 * k.y), abs(k.y + 0.5 * k.x) - 0.85);
        let solid = 1.0 - smoothstep(-0.5 * px / long, 0.5 * px / long, d);
        let lit = 0.25 + 0.95 * max(0.0, dot(vec2f(c, s) * sign(k.x + 0.001), vec2f(-0.63, -0.78)));
        let hot = smoothstep(0.55, 0.10, t);
        let skin = mix(mix(tint, vec3f(0.62, 0.58, 0.50), 0.5) * lit, burning(0.55 + 0.3 * h.y, cold), hot * 0.75);
        chip = mix(chip, vec4f(skin, 1.0), solid * smoothstep(0.02, 0.10, t));
        // Its tail burns out behind it.
        let along = clamp(dot(p, dir) / max(far, 0.001), 0.0, 2.0);
        let wide = abs(dot(p, vec2f(-dir.y, dir.x))) / (0.004 + 0.018 * along);
        gas += smoothstep(0.30, 1.0, along) * step(along, 1.0) * exp(-wide * wide) * (1.0 - t) * 0.8 * smoothstep(0.02, 0.10, t);
    }
    let boil = fbm2(w * 7.5 * (1.25 - 0.5 * grow) + seed * 5.3);
    // Dark folds run through it, and the middle goes out first.
    let fold = 1.0 - 2.0 * abs(roll.x + roll.y);
    let hole = smoothstep(0.12, 0.70, t) * exp(-r * r * 8.0) * 0.9;
    let heat = min(gas, 1.0) * (0.15 + 1.25 * boil + 0.35 * fold) - 0.80 * t * t - 0.42 * t - hole;
    var a = smoothstep(0.02, 0.30, heat) * (1.0 - smoothstep(0.55, 0.88, t));
    // Smoke stays where the fire was, too thin to hide a shot.
    let smoke = min(gas, 1.0) * boil * smoothstep(0.15, 0.40, t) * pow(1.0 - t, 1.5) * 0.55;
    var rgb = mix(burning(0.05, cold), burning(heat, cold), a / max(a + smoke, 0.001));
    a = max(a, smoke);
    // The first light comes out in tongues and falls away smoothly: it has no edge
    // to read as a disc.
    let tongue = 0.35 + 1.5 * valueNoise2(p / max(r, 0.001) * 3.1 + seed * 1.9);
    let flash = exp(-r * r * tongue * mix(30.0, 10.0, grow)) * pow(max(0.0, 1.0 - t * 4.5), 1.5);
    rgb = mix(rgb, burning(1.0, cold), flash);
    a = max(a, flash);
    let burnt = 1.0 - smoothstep(0.60, 1.0, t);
    return vec4f(mix(rgb, chip.rgb, chip.a), max(a, chip.a * burnt));
}

// The front of a blast: a thin bright edge that runs out to the rim of the quad.
// `burn` > 0 lets fire roll behind it; without it a cold ripple follows.
fn shockwave(p: vec2f, seed: f32, t: f32, tint: vec3f, burn: f32, px: f32) -> vec4f {
    let at = 0.94 * (1.0 - pow(1.0 - t, 2.4));
    let r = length(p);
    let dir = p / max(r, 0.001);
    let rag = fbm2(dir * 2.6 + seed * 3.7);
    let behind = at - r + (rag - 0.45) * 0.07;
    let fade = pow(1.0 - t, 1.3);
    let thin = (0.010 + 0.022 * (1.0 - t)) * mix(1.7, 1.0, burn);
    let front = exp(-square(behind / (thin + px))) * (0.45 + 0.9 * rag);
    let wake = step(0.0, behind) * exp(-behind * mix(16.0, 6.0, burn));
    let boil = fbm2(dir * 5.0 + vec2f(r * 5.0 - t * 3.0, seed));
    let heat = wake * (0.35 + 1.3 * boil) * burn * (1.1 - t) + 0.9 * exp(-r * r * 60.0 / (0.15 + t)) * max(0.0, 1.0 - 3.0 * t) * burn;
    let ripple = wake * pow(0.5 + 0.5 * cos(behind * 90.0), 3.0) * (0.25 + 0.75 * rag) * (1.0 - burn) * 0.9;
    var rgb = mix(tint, vec3f(1.0), 0.65);
    let glow = max(front, ripple) * fade;
    let gas = smoothstep(0.12, 0.60, heat) * fade * 0.85;
    rgb = mix(burning(heat, 0.0), mix(rgb, vec3f(1.0, 0.86, 0.60), burn * 0.6), clamp(glow, 0.0, 1.0));
    let flash = exp(-r * r * 70.0) * max(0.0, 1.0 - t * 5.0);
    rgb = mix(rgb, vec3f(1.0), flash);
    return vec4f(rgb, clamp(max(max(glow, gas), flash), 0.0, 1.0));
}

// Splinters of light off a hit. They fly along +y; `spread` is the half-angle.
fn sparks(p: vec2f, seed: f32, t: f32, tint: vec3f, spread: f32, px: f32) -> vec4f {
    let r = length(p);
    let grow = 1.0 - (1.0 - t) * (1.0 - t);
    var lum = 0.0;
    for (var i = 0; i < 7; i++) {
        let f = f32(i);
        let h = vec2f(hash21(vec2f(f, seed)), hash21(vec2f(seed, f + 3.1)));
        let turn = (f / 3.0 - 1.0 + (h.x - 0.5) * 0.55) * spread;
        let dir = vec2f(sin(turn), cos(turn));
        let far = (0.25 + 0.70 * h.y) * (0.45 + 0.55 * grow);
        let along = clamp(dot(p, dir), 0.0, far);
        let s = along / far;
        let wide = mix(0.060 + 0.050 * h.x, 0.010, s) * (1.0 - 0.75 * t);
        lum = max(lum, (1.0 - smoothstep(wide * 0.35, wide + px, length(p - dir * along))) * smoothstep(t * 0.95 - 0.25, t * 0.95, s));
    }
    let heart = exp(-r * r * 40.0) * pow(1.0 - t, 4.0);
    let halo = exp(-r * r * 12.0) * 0.40 * square(1.0 - t);
    let a = max(max(lum, heart), halo) * (1.0 - t * t);
    return vec4f(mix(tint, vec3f(1.0), clamp(lum * 0.55 + heart, 0.0, 1.0)), a);
}

// The light that was shut in a boss. It leaks out in shafts between the limbs,
// one step brighter with each part of the death; at BURST_AT the body bursts and
// the light leaves as one shock. `rend` is the clock of ship.wgsl.
const BURST_AT = 0.63 * 0.98;
fn deathLight(p: vec2f, rend: f32, clock: f32, tint: vec3f, px: f32) -> vec4f {
    let r = length(p);
    let dir = p / max(r, 0.001);
    let ray = valueNoise2(dir * 4.5 + vec2f(clock * 0.10, 3.0)) * valueNoise2(dir * 9.0 - vec2f(clock * 0.16, 1.0));
    let k = min(rend / BURST_AT, 1.0) * 4.0;
    let level = (floor(k) + smoothstep(0.0, 0.34, fract(k))) * 0.25;
    let gone = max(rend - BURST_AT, 0.0) / (0.98 - BURST_AT);
    let dim = pow(1.0 - gone, 2.2);
    let shaft = exp(-r * mix(11.0, 3.2, level) * (1.0 + gone)) * (0.25 + 3.2 * ray) * level * dim * (1.0 - smoothstep(0.45, 1.0, r));
    let well = exp(-r * r * mix(90.0, 26.0, level)) * level * dim;

    let at = 0.96 * (1.0 - pow(1.0 - gone, 2.6));
    let rag = fbm2(dir * 2.4 + 5.0);
    let behind = at - r + (rag - 0.45) * 0.022;
    let front = exp(-square(behind / (0.004 + 0.012 * (1.0 - gone) + px))) * (0.55 + 1.2 * rag);
    let wake = step(0.0, behind) * exp(-behind * 9.0) * (0.25 + 1.2 * ray) * 0.5;
    let shock = step(BURST_AT, rend) * max(front, wake) * pow(1.0 - gone, 1.4);

    let lum = max(max(shaft, well), shock);
    let rgb = mix(tint * vec3f(1.0, 0.62, 0.36), mix(tint, vec3f(1.0), 0.55), clamp(max(lum, front), 0.0, 1.0));
    return vec4f(rgb, clamp(lum, 0.0, 1.0) * 0.9 * (1.0 - smoothstep(0.96, 1.0, r)));
}

// The light at a muzzle: hollow tongues that lean on the way of the shot. It has
// no core, so the hull behind it stays in sight.
fn flare(p: vec2f, seed: f32, t: f32, tint: vec3f, px: f32) -> vec4f {
    let r = length(p);
    let a = atan2(p.x, p.y);
    let tongue = pow(max(0.0, cos(a * 5.0 + sin(seed) * 0.5)), 1.5) * max(0.0, cos(a * 0.9)) * step(abs(a), 1.8);
    let far = (0.22 + 0.70 * tongue) * (0.55 + 0.45 * sqrt(t));
    let body = 1.0 - smoothstep(far * 0.5, far + px, r);
    let hollow = smoothstep(0.02 + 0.5 * t, 0.16 + 0.6 * t, r);
    return vec4f(mix(tint, vec3f(1.0), 0.35 * body), body * hollow * pow(1.0 - t, 1.5) * 0.85);
}

// A wet hit: drops thrown off in a ring.
fn splash(p: vec2f, seed: f32, t: f32, tint: vec3f, px: f32) -> vec4f {
    let grow = 1.0 - pow(1.0 - t, 3.0);
    var d = abs(length(p) - 0.62 * grow) - 0.10 * (1.0 - t);
    for (var i = 0; i < 7; i++) {
        let f = f32(i);
        let h = hash21(vec2f(f * 3.1, seed));
        let a = (f + h * 0.8) * 0.8976;
        let far = (0.45 + 0.5 * h) * grow;
        d = min(d, length(p - vec2f(sin(a), cos(a)) * far) - (0.06 + 0.10 * h) * (1.0 - t));
    }
    let lit = 1.0 - smoothstep(-px, px, d);
    return vec4f(mix(tint, vec3f(1.0), 0.3), (lit * 0.9 + exp(-max(d, 0.0) * 14.0) * 0.3) * (1.0 - t));
}

// A bite: two jaws that shut on the place.
fn snap(p: vec2f, t: f32, tint: vec3f, px: f32) -> vec4f {
    let gape = 0.62 * square(max(1.0 - t * 2.6, 0.0));
    let arch = 0.30 * (1.0 - p.x * p.x);
    var d = 9.0;
    for (var jaw = -1.0; jaw < 2.0; jaw += 2.0) {
        let y = p.y * jaw - gape;
        let tooth = 1.0 - 2.0 * abs(fract(p.x * 3.2 + 0.25 * jaw) - 0.5);
        d = min(d, max(max(y - arch - 0.06, (0.22 * (1.0 - tooth) - y) * 0.6), abs(p.x) - 0.85 + 0.4 * y));
    }
    let lit = 1.0 - smoothstep(-px, px, d);
    let glow = max(exp(-max(d, 0.0) * 12.0) - 0.2, 0.0) * 0.31;
    return vec4f(mix(tint, vec3f(1.0), 0.35), (lit * 0.9 + glow) * (1.0 - smoothstep(0.45, 1.0, t)));
}

// A cut: a long thin line on the way of the shot, and a short one across it.
fn slash(p: vec2f, seed: f32, t: f32, tint: vec3f, px: f32) -> vec4f {
    let run = 1.0 - pow(1.0 - t, 3.0);
    let lean = 0.9 + 0.5 * hash21(vec2f(seed, 7.0));
    let q = vec2f(p.x * cos(lean) - p.y * sin(lean), p.x * sin(lean) + p.y * cos(lean));
    let long = abs(p.x) - 0.12 * (1.0 - t) * (1.0 - square((p.y - 0.15 * run) / (0.25 + 0.55 * run)));
    let short = abs(q.x) - 0.09 * (1.0 - t) * (1.0 - square(q.y / (0.15 + 0.35 * run)));
    let d = min(long, short);
    let lit = 1.0 - smoothstep(-px, px, d + px * 0.5);
    let edge = 1.0 - smoothstep(0.75, 1.0, length(p));
    return vec4f(mix(tint, vec3f(1.0), 0.4), (lit + exp(-max(d, 0.0) * 14.0) * 0.25) * (1.0 - t) * edge);
}

// A rock that falls to dust: lumps that roll out and stop, and the dust they
// leave. It has no light of its own.
fn rubble(p: vec2f, seed: f32, t: f32, tint: vec3f, px: f32) -> vec4f {
    let grow = 1.0 - pow(1.0 - t, 2.5);
    let grain = fbm2(p * 3.4 / (0.6 + 0.4 * grow) + seed * 2.3);
    let cloud = smoothstep(0.18, 0.62, grain) * exp(-dot(p, p) * mix(9.0, 3.4, grow)) * pow(1.0 - t, 1.3);
    var lump = 0.0;
    var face = 0.0;
    for (var i = 0; i < 11; i++) {
        let f = f32(i);
        let h = vec2f(hash21(vec2f(f, seed)), hash21(vec2f(seed, f + 3.1)));
        let a = f * 2.4 + h.x * 1.6; // the golden angle, so they make no ring
        let q = p - vec2f(sin(a), cos(a)) * (0.10 + 0.20 * h.x + (0.08 + 0.58 * h.y * h.y) * grow);
        let size = mix(0.17, 0.05, h.y) * (1.0 - 0.6 * t) * (0.85 + 0.5 * grain);
        // Straight cuts make a splinter of it, and not a ball.
        let turn = a * 3.0 + t * (h.y - 0.5) * 7.0;
        let e = vec2f(q.x * cos(turn) - q.y * sin(turn), q.x * sin(turn) + q.y * cos(turn));
        let d = max(max(abs(e.x) * 0.9 + e.y * 0.5, -e.y), abs(e.x * 0.6 - e.y * 0.8)) - size * 0.62;
        let on = 1.0 - smoothstep(-px, px, d);
        face = select(face, 0.62 + 0.42 * smoothstep(-0.05, 0.05, -q.x * 0.6 - q.y * 0.8), on > lump);
        lump = max(lump, on);
    }
    lump *= 1.0 - smoothstep(0.45, 0.95, t);
    let a = max(lump, cloud * 0.8);
    return vec4f(tint * mix(0.45 + 0.75 * grain, face * (0.55 + 0.9 * grain), lump / max(a, 0.001)), a);
}

/** One blast: `kind` is BLAST in sprites.ts. */
fn blast(kind: i32, p: vec2f, seed: f32, t: f32, tint: vec3f, px: f32) -> vec4f {
    var lit: vec4f;
    switch kind {
        case 1: { lit = fireball(p, seed, t, tint, 1.0, px); }
        case 2: { lit = shockwave(p, seed, t, tint, 1.0, px); }
        case 3: { lit = shockwave(p, seed, t, tint, 0.0, px); }
        case 4: { lit = sparks(p, seed, t, tint, 0.55, px); }
        case 5: { lit = sparks(p, seed, t, tint, 1.25, px); }
        case 6: { lit = sparks(p, seed, t, tint, 2.70, px); }
        case 7: { lit = deathLight(p, t, u.time, tint, px); }
        case 8: { lit = flare(p, seed, t, tint, px); }
        case 9: { lit = splash(p, seed, t, tint, px); }
        case 10: { lit = snap(p, t, tint, px); }
        case 11: { lit = slash(p, seed, t, tint, px); }
        case 12: { lit = rubble(p, seed, t, tint, px); }
        default: { lit = fireball(p, seed, t, tint, 0.0, px); }
    }
    // Nothing may still shine where the quad ends, or its border shows.
    lit.a *= 1.0 - smoothstep(0.92, 1.0, length(p));
    return lit;
}

// --- the pilot's gun ---------------------------------------------------------
// One drawing for each kind of shot in pilot-shots.ts. They are lit edges round
// cold glass: a white heart in ink is an enemy shot.

// A pair of spines out to `reach`, swept back by `sweep`. `x` is folded.
fn spines(x: f32, y: f32, reach: f32, thick: f32, sweep: f32) -> f32 {
    return max(abs(y + x * sweep) - thick * (1.0 - x / reach), x - reach) / (1.0 + sweep * 0.6);
}

// A crooked line along y, `wide` to each side, that strikes anew with `turn`.
fn crooked(p: vec2f, wide: f32, joints: f32, turn: f32) -> f32 {
    let at = clamp(p.y * 0.5 + 0.5, 0.0, 0.999) * joints;
    let i = floor(at);
    let a = (hash21(vec2f(i, turn)) - 0.5) * step(0.5, i);
    let b = (hash21(vec2f(i + 1.0, turn)) - 0.5) * step(i, joints - 1.5);
    let off = abs(p.x - mix(a, b, fract(at)) * 2.0 * wide);
    return max(off / (1.0 + abs(b - a) * wide * joints), abs(p.y) - 1.0);
}

// x: signed distance to what is lit (< 0 inside). y: a faint light behind it.
// Lengths are in halves of the shot's own length, `w` is half its width, and +y
// is its heading.
fn gunShot(k: i32, p: vec2f, w: f32, level: f32, t: f32) -> vec2f {
    let x = abs(p.x);
    let r = length(p);
    let stage = floor((level - 1.0) * 0.5); // 0, 1, 2 at levels 1, 3, 5
    switch k {
        case 1: { // teeth: a row of them in one gum, points first
            let n = 2.0 + stage;
            let y = p.y + 0.38 * (p.x / w) * (p.x / w);
            let tooth = 1.0 - 2.0 * abs(fract((p.x / w * 0.5 + 0.5) * n) - 0.5);
            let top = mix(-0.42, 1.0, pow(tooth, 0.85));
            return vec2f(max(max((y - top) * w / (w + 1.4 * n), -0.72 - y), x - w), 0.0);
        }
        case 2: { // bite: a round mouth that shuts and opens as it flies
            let tooth = max(1.0 - 2.4 * abs(fract((atan2(p.x, p.y) + t * 0.8) * 1.7507) - 0.5), 0.0);
            let inner = 0.80 - (0.36 + 0.14 * sin(t * 13.0)) * tooth;
            return vec2f(max(r - 0.88, (inner - r) * 0.5), 0.14 * smoothstep(0.1, 0.85, r) * step(r, 0.88));
        }
        case 3: { // minnow: a slip of a fish, with fins from level 3
            let s = 0.5 - 0.5 * p.y;
            let q = abs(p.x - sin(t * 19.0 + p.y * 3.0) * 0.30 * w * s);
            let body = (q - w * 0.58 * (1.0 - square((p.y - 0.28) / 0.72))) * 0.8;
            var d = min(max(body, -0.44 - p.y), spines(q, p.y + 0.42, w * 0.9, 0.15, 0.55 / w));
            for (var i = 0.0; i < stage; i += 1.0) {
                d = min(d, spines(q, p.y - 0.48 + 0.34 * i, w, 0.16, 0.34 / w));
            }
            return vec2f(d, 0.0);
        }
        case 4: { // bone: a splinter of spine, with one more pair of ribs at each level
            var d = max(x - w * 0.26 * sqrt(max((1.0 - p.y) * 0.5, 0.0)), abs(p.y) - 1.0);
            d = min(d, length(vec2f(x - w * 0.24, p.y + 0.84)) - w * 0.24);
            for (var i = 0.0; i < level; i += 1.0) {
                d = min(d, spines(x, p.y - 0.42 + 0.27 * i, w * (0.62 + 0.085 * i), 0.075, 0.12 / w));
            }
            return vec2f(d, 0.0);
        }
        case 5: { // rib: it bows outward, and skin hangs in the bow from level 3
            let bow = 1.0 - p.y * p.y;
            let at = w * (1.56 * bow - 0.80);
            let thick = w * 0.24 * sqrt(max(bow, 0.0)) + 0.012;
            var d = (abs(p.x - at) - thick) / sqrt(1.0 + square(3.1 * w * p.y));
            let skin = smoothstep(-w * 0.80, -w * 0.20, p.x) * step(p.x, at) * step(x, w) * step(abs(p.y), 1.0);
            if stage > 1.0 {
                let two = w * (0.95 * bow - 0.80);
                d = min(d, (abs(p.x - two) - thick * 0.6) / sqrt(1.0 + square(1.9 * w * p.y)));
            }
            return vec2f(max(d, abs(p.y) - 1.0), skin * 0.20 * stage);
        }
        case 6: { // spark: a crooked line that forks at level 3, and again at 5
            let turn = floor(t * 22.0);
            var d = crooked(p, w * 0.34, 5.0, turn) - w * 0.17 * (1.1 - abs(p.y));
            for (var i = 0.0; i < stage; i += 1.0) {
                let side = select(-1.0, 1.0, hash21(vec2f(turn, i)) > 0.5);
                let foot = vec2f(0.0, 0.45 - 0.75 * i);
                d = min(d, sdSeg(p, foot, vec2f(side * w * 0.85, foot.y - 0.42)) - w * 0.08);
            }
            return vec2f(d, 0.0);
        }
        case 7: { // ball: lightning wound up, with its line behind it
            let q = vec2f(p.x, p.y - 1.0 + w) / w;
            let turn = floor(t * 24.0);
            let a = atan2(q.y, q.x) * 0.9549 + turn * 0.37; // six arms
            let arm = pow(1.0 - 2.0 * abs(fract(a) - 0.5), 3.0) * (0.35 + 0.65 * hash21(vec2f(floor(a), turn)));
            let ring = abs(length(q) - 0.50) - 0.10;
            let d = min(ring, (length(q) - 0.40 - 0.58 * arm) * 0.35) * w;
            return vec2f(min(d, max(crooked(p, w * 0.55, 6.0, turn) - w * 0.10, p.y - 1.0 + w)), 0.30 * smoothstep(1.0, 0.2, length(q)));
        }
        case 8: { // slug: a rough lump of shell in rings, one more at level 3 and 5
            let rough = 0.80 + 0.26 * valueNoise2(vec2f(sign(p.x) * 3.0 + t, p.y * 4.0 + t));
            let nose = square(max(p.y + 0.05, 0.0) / 1.02);
            var d = max(x - w * rough * sqrt(max(1.0 - nose, 0.0)), max(-0.92 - p.y, p.y - 0.98));
            for (var i = 0.0; i < 1.0 + stage; i += 1.0) {
                d = max(d, 0.045 - abs(p.y + 0.50 - 0.36 * i + x * 0.5));
            }
            return vec2f(d, 0.25 * step(d, 0.05));
        }
        case 10: { // coral: a stem, then a fork, then a fork in the fork
            let q = vec2f(x, p.y);
            let thick = w * 0.15;
            var d = sdSeg(q, vec2f(0.0, -0.90), vec2f(0.0, 0.88)) - thick;
            if stage > 0.0 {
                d = min(d, sdSeg(q, vec2f(0.0, -0.45), vec2f(w * 0.82, 0.38)) - thick * 0.8);
            }
            if stage > 1.0 {
                d = min(d, sdSeg(q, vec2f(w * 0.42, -0.03), vec2f(w * 0.40, 0.66)) - thick * 0.7);
                d = min(d, sdSeg(q, vec2f(0.0, -0.75), vec2f(w * 0.86, -0.22)) - thick * 0.8);
            }
            return vec2f(d, 0.0);
        }
        case 11: { // sting: a needle with its sac, and drops that fall behind
            var d = max(x - w * 0.30 * (1.0 - p.y) * 0.62, max(p.y - 1.0, -0.60 - p.y));
            d = min(d, (length(vec2f(x / w, (p.y + 0.30) / 0.42)) - 0.72) * w * 0.8);
            for (var i = 0.0; i < stage; i += 1.0) {
                d = min(d, length(vec2f(p.x, p.y + 0.80 + 0.13 * i)) - w * (0.34 - 0.12 * i));
            }
            return vec2f(d, 0.0);
        }
        case 12: { // lance: a long point between two rails, and rings it leaves
            var d = max(x - w * 0.30 * (1.0 - p.y) * 0.55, abs(p.y) - 1.0);
            let rail = w * 0.80 * sqrt(clamp((0.92 - p.y) / 1.2, 0.0, 1.0));
            d = min(d, max(abs(x - rail) * 0.75 - w * 0.075, max(p.y - 0.92, -0.30 - 0.12 * level - p.y)));
            for (var i = 0.0; i < level; i += 1.0) {
                let y = 0.50 - 0.34 * i - 0.17 * fract(t * 3.0);
                d = min(d, max(abs(p.y - y + x * 0.5) - 0.012, x - rail));
            }
            return vec2f(d, 0.16 * step(x, rail) * smoothstep(-1.0, 0.6, p.y));
        }
        case 13: { // sickle: a thin blade that spins, and the air it cut
            let a = atan2(p.y, p.x) - t * 11.0;
            let n = 1.0 + step(1.5, stage);
            let turn = (fract(a / 6.2832 * n) - 0.5) * 6.2832 / n;
            let span = 1.75 / n + 0.35;
            let blade = sqrt(max(1.0 - square(turn / span), 0.0));
            let mid = 0.70 + 0.10 * turn / span;
            let d = max(abs(r - mid) - 0.16 * blade, (abs(turn) - span) * r);
            let cut = smoothstep(0.35, 0.75, r) * step(r, 0.88) * smoothstep(-3.1 / n, 0.0, turn) * step(turn, 0.0);
            return vec2f(d, 0.14 * cut * (1.0 + stage * 0.4));
        }
        default: { // leech: a head with a tail that swims, and gills from level 3
            let s = 0.5 - 0.5 * p.y;
            let q = abs(p.x - sin(t * 15.0 + p.y * 4.2) * 0.50 * w * s);
            var d = max(q - w * 0.50 * smoothstep(-0.03, 0.16, s) * pow(max(1.0 - s, 0.0), 0.55), abs(p.y) - 1.0);
            for (var i = 0.0; i < stage; i += 1.0) {
                d = min(d, spines(q, p.y - 0.42 + 0.36 * i, w * 0.95, 0.11, 0.28 / w));
            }
            return vec2f(d, 0.0);
        }
    }
}

// A coal: a black crust with cold fire in its cracks, and the fire it trails.
fn coal(p: vec2f, w: f32, level: f32, t: f32, tint: vec3f, px: f32) -> vec4f {
    let q = vec2f(p.x, p.y - 1.0 + w) / w;
    let r = length(q);
    let n = valueNoise2(q * 2.6 + t * 0.7) + 0.5 * valueNoise2(q * 5.3 - t * 1.1);
    let crack = 1.0 - smoothstep(0.03, 0.16 + 0.03 * level, abs(n - 0.75));
    let ball = 1.0 - smoothstep(0.72 - px / w, 0.72 + px / w, r);
    let rim = smoothstep(0.42, 0.70, r);
    // The fire licks round it and tears off behind.
    let back = clamp((1.0 - w - p.y) / (2.0 - w), 0.0, 1.0);
    let lick = valueNoise2(vec2f(p.x / w * 2.4, p.y * 3.0 / w + t * 9.0)) * 0.9 + valueNoise2(vec2f(p.x / w * 5.0, p.y * 6.0 / w + t * 14.0)) * 0.4;
    let wide = abs(q.x) / mix(0.95, 0.30, back);
    let flame = smoothstep(0.30, 0.85, (1.25 - wide - back * 1.05) * (0.35 + lick)) * step(p.y, 1.0 - w);
    let glow = exp(-max(r - 0.72, 0.0) * 5.0) * 0.55 * (1.0 - smoothstep(0.9, 1.0, r));
    let hot = mix(tint, vec3f(0.85, 1.0, 0.80), 0.45);
    let skin = mix(tint * 0.10, hot, clamp(crack + rim * 0.8, 0.0, 1.0));
    let fire = mix(tint * 0.8, hot, smoothstep(0.5, 1.0, flame) * (1.0 - back));
    return vec4f(mix(fire, skin, ball), max(ball, max(flame * (1.0 - back * 0.6), glow)));
}

fn dart(k: i32, local: vec2f, w: f32, level: f32, t: f32, tint: vec3f, px: f32) -> vec4f {
    let p = vec2f(local.x * w, local.y);
    if k == 9 { return coal(p, w, level, t, tint, px); }
    let shot = gunShot(k, p, w, level, t);
    let lit = 1.0 - smoothstep(-px, px, shot.x);
    let deep = smoothstep(0.0, 0.25 * w, -shot.x);
    let rim = 1.0 - smoothstep(0.65, 1.0, max(abs(local.x), abs(local.y)));
    let halo = exp(-max(shot.x, 0.0) * 7.0 / w) * (0.20 + 0.06 * level) * rim;
    // Light runs out along it, so it reads as thrown and not as a sign.
    let ahead = select(mix(0.45, 1.0, smoothstep(-0.9, 0.35, p.y)) * smoothstep(-1.0, -0.86, p.y), 1.0, k == 2 || k == 13);
    let rgb = mix(tint, mix(tint, vec3f(1.0), 0.34), lit * (1.0 - 0.7 * deep));
    return vec4f(rgb * mix(1.0, 0.68 + 0.05 * level, deep * lit), max(lit * ahead, max(halo, shot.y * rim)));
}

fn sdBox(p: vec2f, b: vec2f) -> f32 {
    let q = abs(p) - b;
    return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0);
}

// The elder sign (render/elder-sign.ts): signed distance to its ink, y down, `R`
// from its flame to the farthest point. It knows no distance above R / 4, so a
// glow must be dark by then.
fn elderSign(q: vec2f, R: f32) -> f32 {
    let c = clamp(q, vec2f(-R), vec2f(R));
    return (0.25 - 0.31 * textureSampleLevel(t_sign, s_sampler, c / R * 0.5 + 0.5, 0.0).r) * R + length(q - c);
}

// The organ held in a pickup, one per PickupKind. Signed distance, y up.
fn organ(kind: i32, q: vec2f, t: f32) -> f32 {
    let r = length(q);
    switch kind {
        case 0: { return min(sdBox(q, vec2f(0.24, 0.78)), sdBox(q, vec2f(0.78, 0.24))) - 0.04; } // heal: cross
        case 1: { // shield: a plate that bears the elder sign
            let w = 0.70 * sqrt(max(0.0, 1.0 - square(max(0.0, -q.y + 0.15) / 1.05)));
            let d = max(max(abs(q.x) - w, q.y - 0.72), -0.88 - q.y);
            return min(max(d, -(d + 0.17)), elderSign(vec2f(q.x, -q.y), 0.62) - 0.01);
        }
        case 2: { // speed: two chevrons
            let y = q.y + abs(q.x) * 0.9;
            return max(min(abs(y - 0.72), abs(y - 0.02)) - 0.19, abs(q.x) - 0.72);
        }
        case 3: { // overcharge: a bolt
            let a = q - vec2f(0.10, 0.40);
            let b = q + vec2f(0.10, 0.40);
            let top = max(abs(a.x - a.y * 0.42) - 0.26, abs(a.y) - 0.48);
            let low = max(abs(b.x - b.y * 0.42) - 0.26 * (0.5 + 0.5 * smoothstep(-0.5, 0.4, b.y)), abs(b.y) - 0.48);
            return min(min(top, low), sdBox(q, vec2f(0.44, 0.10)));
        }
        case 4: { return min(abs(r - 0.66) - 0.11, r - 0.26); } // EMP: a wave leaving a core
        case 5: { // rank up: a star
            let a = atan2(q.x, q.y);
            let s = abs(fract(a * 0.7958 + 0.5) - 0.5) * 2.0;
            return (r - mix(0.88, 0.40, pow(s, 0.8))) * 0.6;
        }
        case 6: { // cloak: an eye struck out
            let lens = max(length(q - vec2f(0.0, 0.60)), length(q + vec2f(0.0, 0.60))) - 1.04;
            let slash = sdBox(vec2f(q.x + q.y, q.y - q.x) * 0.7071, vec2f(0.09, 0.95));
            return min(min(max(lens, -(lens + 0.17)), r - 0.20), slash);
        }
        case 7: { // force field: a cell wall
            let h = abs(q);
            let d = max(h.y, h.x * 0.866 + h.y * 0.5) - 0.76;
            return min(max(d, -(d + 0.17)), r - 0.24);
        }
        case 8: { // fuel: a drop
            let w = 0.52 * pow(clamp((0.92 - q.y) / 1.2, 0.0, 1.0), 1.3);
            return min(length(q + vec2f(0.0, 0.28)) - 0.52, max(abs(q.x) - w, abs(q.y - 0.32) - 0.60));
        }
        case 9: { // muster: three hulls in a vee
            var d = 9.0;
            for (var i = -1; i < 2; i++) {
                let c = q - vec2f(f32(i) * 0.56, select(-0.36, 0.34, i == 0));
                d = min(d, max(abs(c.x) - 0.30 * clamp((0.40 - c.y) / 0.72, 0.0, 1.0), abs(c.y) - 0.34));
            }
            return d;
        }
        case 10: { // drones: two motes round a heart
            let c = vec2f(cos(t * 3.0), sin(t * 3.0)) * 0.68;
            return min(r - 0.26, min(length(q - c), length(q + c)) - 0.19);
        }
        case 12: { // sigil: a horned moon over a mote
            let horns = max(r - 0.82, -(length(q - vec2f(0.0, 0.42)) - 0.70));
            return min(horns, length(q - vec2f(0.0, 0.34)) - 0.20);
        }
        case 13: { // core: a seed, split down its length
            let seed = length(vec2f(abs(q.x) + 0.55, q.y)) - 1.20;
            return max(seed, 0.07 * (1.0 - q.y * q.y) - abs(q.x));
        }
        default: { return (pow(abs(q.x), 0.7) + pow(abs(q.y), 0.7) - 0.8) * 0.5; } // XP: a glint
    }
}

// A pickup: an organ that glows in a drop of dark water, clasped by talons
// of bone. The talons curl round it: a thing that gives points at nobody, and
// every hostile spine points out.
fn relic(kind: i32, p: vec2f, t: f32, tint: vec3f, px: f32) -> vec4f {
    let r = length(p);
    let a = atan2(p.y, p.x);
    let core = kind == 13;
    let pulse = pow(0.5 + 0.5 * sin(t * 4.2), 4.0);
    // Each beat of a core runs out from it as a ring.
    let ring = fract((t * 4.2 - 1.571) / 6.2832);
    let call = select(0.0, exp(-square((r - 0.6 - 0.4 * ring) * 24.0)) * (1.0 - ring), core);
    let halo = max(pow(max(0.0, 1.0 - r), 1.6), call);
    let beat = 1.0 + 0.07 * pulse;
    let scale = select(0.42, 0.62, kind == 11) * beat;
    let d = organ(kind, vec2f(p.x, -p.y) / scale, t) * scale;
    let glow = exp(-max(d, 0.0) * 13.0);
    let mark = 1.0 - smoothstep(-px, px, d);
    let hot = mix(tint, vec3f(1.0), select(0.72, 0.25, kind == 11));

    let wall = 0.60 + 0.016 * sin(a * 3.0 + t * 2.1) + 0.012 * sin(a * 5.0 - t * 1.4);
    let inside = 1.0 - smoothstep(-px, px, r - wall);
    let depth = clamp(r / wall, 0.0, 1.0);
    // Veins run in from the skin and stop short of the organ.
    let vein = pow(1.0 - abs(2.0 * valueNoise2(vec2f(a * 2.6, r * 3.0 - t * 0.15)) - 1.0), 9.0) * smoothstep(0.55, 0.95, depth);
    // The film of a shield, which slides round the drop.
    let film = pow(depth, 8.0) * (0.35 + 0.65 * square(0.5 + 0.5 * sin(a * 2.0 - t * 0.9 + 4.0 * depth)));
    let drop = tint * (select(0.035, 0.42 + 0.25 * pulse, core) + 0.22 * vein + 0.30 * glow + 0.75 * film);

    let s = fract((a + t * 0.22) * select(0.47746, 0.79577, core));
    let half = 0.125 * pow(1.0 - s, 0.9) * smoothstep(0.0, 0.06, s) * (1.0 + 0.16 * sin(s * 13.0)) + 0.004;
    let off = (r - 0.765 + 0.20 * s * s) / half;
    let claw = (1.0 - smoothstep(1.0 - px / half, 1.0 + px / half, abs(off))) * step(s, 0.94);
    let lit = max(0.0, dot(vec3f(p / max(r, 0.001) * off, sqrt(max(0.0, 1.0 - off * off))), vec3f(-0.50, -0.62, 0.60)));
    // Raw at the root and dry at the point.
    let age = mix(vec3f(0.36, 0.17, 0.16), vec3f(0.78, 0.71, 0.57), smoothstep(0.02, 0.26, s));
    let bone = age * (0.20 + 0.95 * lit) * (0.88 + 0.12 * sin(s * 55.0)) + tint * max(0.0, -off) * 0.38;
    let ink = 1.0 - smoothstep(1.0, 1.0 + 0.055 / half, abs(off));

    var rgb = mix(tint, vec3f(0.012, 0.010, 0.016), max(ink * step(s, 0.94), 0.0) * 0.8);
    var alpha = max(halo * 0.45, ink * 0.55 * step(s, 0.94));
    rgb = mix(rgb, mix(drop, hot, mark), inside);
    alpha = mix(alpha, mix(0.88, 1.0, max(depth, mark)), inside);
    return vec4f(mix(rgb, bone, claw), max(alpha, claw));
}

// A mine. Until it arms it is a shut black seed with stubs. Armed, it throws its
// spines out, hot to the tips, and stares; the broken ring is as near as a ship
// can come (`p` is 1.0 at MINE_RADIUS).
fn urchin(p: vec2f, t: f32, awake: f32, tint: vec3f, px: f32) -> vec4f {
    let r = length(p);
    let a = atan2(p.y, p.x);
    let pulse = 0.5 + 0.5 * sin(t * 6.0);
    let sway = sin(t * 1.7 + a * 2.0) * 0.12 * awake;
    let spine = pow(max(0.0, 0.5 + 0.5 * cos((a + sway * r) * 9.0)), mix(1.0, 2.6, awake)) * (0.84 + 0.16 * sin(a * 4.0 + 1.0));
    let d = (r - 0.30 - spine * mix(0.10, 0.50, awake)) * mix(0.9, 0.62, awake);
    let skin = 1.0 - smoothstep(-px, px, d);
    let n = normalize(vec3f(p * 2.6, 0.55 + 0.5 * (1.0 - smoothstep(0.0, 0.36, r))));
    let lit = max(0.0, dot(n, vec3f(-0.50, -0.62, 0.60)));
    let edge = 1.0 - smoothstep(0.0, 0.05, -d);
    let hot = mix(tint, vec3f(1.0), 0.30);
    let tip = smoothstep(0.30, 0.50, r) * awake;
    var rgb = vec3f(0.030, 0.025, 0.036) + vec3f(0.22, 0.19, 0.25) * lit * lit + tint * edge * mix(0.62, 0.75, awake);
    let ridge = smoothstep(0.0, 0.055, -d) * (0.86 + 0.14 * sin(r * 52.0));
    rgb = mix(rgb, mix(tint * 0.70, hot * 1.15, ridge) * (0.88 + 0.20 * pulse), tip * 0.92);

    // The lid: a seam while it sleeps, then wide open on a slit of black.
    let lid = abs(p.y) - mix(0.022, 0.21, awake) * max(0.0, 1.0 - p.x * p.x / 0.062);
    let open = (1.0 - smoothstep(-px, px, lid)) * step(abs(p.x), 0.25);
    var eye = mix(hot, vec3f(1.0, 0.98, 0.92), 1.0 - smoothstep(0.04, 0.21, r)) * (0.85 + 0.25 * pulse);
    let slit = 0.034 * (1.0 - p.y * p.y / 0.05);
    eye *= smoothstep(slit - 0.6 * px, slit + 0.6 * px, abs(p.x));
    rgb = mix(rgb, mix(tint * 0.9, eye, awake), open);

    // Ink keeps it off a bright floor, and its heat lifts it off a black one.
    let ink = 1.0 - smoothstep(0.02, 0.07, d);
    let heat = exp(-max(d, 0.0) * 9.0) * (0.24 + 0.14 * pulse) * awake * (1.0 - smoothstep(0.7, 0.95, r));
    let dash = smoothstep(0.0, 0.10, abs(fract(a * 1.9099 + t * 0.12) - 0.5) - 0.17);
    let ring = (1.0 - smoothstep(0.0, 1.2 * px, abs(r - 0.955))) * dash * (0.22 + 0.20 * pulse) * awake;
    let around = max(heat, ring);
    let under = mix(tint, vec3f(0.010, 0.008, 0.014), ink * 0.92);
    return vec4f(mix(under, rgb, skin), max(max(around, ink * 0.85), skin));
}

// A core opens in the hull: what it was made of is drawn in, then it breaks out as
// a crown of claws, one for each level of the gun. With `level` 0 the hull takes a
// new form, and claws stand all round it. It is drawn under the hull.
fn growth(p: vec2f, level: f32, t: f32, tint: vec3f, px: f32) -> vec4f {
    let r = length(p);
    let a = atan2(p.x, -p.y);
    let claws = select(level, 13.0, level < 0.5);
    // In: splinters close on the hull.
    let come = clamp(t / 0.2, 0.0, 1.0);
    let near = 0.98 - 0.74 * come * come;
    let ray = (fract(a / 6.2832 * 19.0) - 0.5) * 6.2832 / 19.0 * r;
    let which = hash21(vec2f(floor(a / 6.2832 * 19.0), level));
    let along = (r - near - 0.14 * which * (1.0 - come)) / (0.12 + 0.14 * come);
    let shard = max(abs(ray) - 0.045 * (1.0 - along), -along * 0.2);
    let inward = (1.0 - smoothstep(-px, px, shard + px * 0.5)) * step(t, 0.2) * smoothstep(0.0, 0.2, come);
    // Out: the crown.
    let go = clamp((t - 0.2) / 0.8, 0.0, 1.0);
    let open = 1.0 - pow(1.0 - go, 4.0);
    let base = 0.22 + 0.32 * open;
    let up = (r - base) / (0.40 * open + 0.02);
    // The claws hook over, all the same way.
    let turn = (fract((a - 0.5 * up * up * open) / 6.2832 * claws + 0.5) - 0.5) * 6.2832 / claws;
    let claw = max(abs(turn) * r - select(0.11, 0.085, claws > 12.0) * pow(clamp(1.0 - up, 0.0, 1.0), 0.8), max(-up * 0.4, up - 1.0));
    let rough = 0.020 * valueNoise2(vec2f(a * 4.0 + 20.0, level + 3.0));
    var d = min(claw, abs(r - base) - 0.008 - rough);
    if level > 4.5 { d = min(d, abs(r - base * 0.80) - rough); }
    let lit = 1.0 - smoothstep(-px, px, d);
    let deep = smoothstep(0.0, 0.05, -d);
    let crown = (lit * (1.0 - 0.75 * deep) + exp(-max(d, 0.0) * 14.0) * 0.35) * (1.0 - smoothstep(0.55, 1.0, go));
    let wash = exp(-r * r * 9.0) * pow(1.0 - go, 3.0) * 0.8;
    let lum = max(inward, step(0.2, t) * max(crown, wash)) * (1.0 - smoothstep(0.94, 1.0, r));
    return vec4f(mix(tint, vec3f(1.0), 0.15 + 0.35 * lit * (1.0 - deep)), clamp(lum, 0.0, 1.0));
}

fn sdSeg(p: vec2f, a: vec2f, b: vec2f) -> f32 {
    let ab = b - a;
    return length(p - a - ab * clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0));
}

// An arc round `c`: only the side that `keep` points to.
fn sickle(q: vec2f, c: vec2f, r: f32, keep: vec2f) -> f32 {
    let d = q - c;
    let ends = vec2f(-keep.y, keep.x) * r;
    return select(min(length(d - ends), length(d + ends)), abs(length(d) - r), dot(d, keep) > 0.0);
}

// One invented letter in a [-1, 1] box: a crescent turned any of four ways,
// then a stem, a foot and dots picked by `h`. No straight staves, which read as
// Norse, and no closed loops, which read as our own letters.
fn rune(q: vec2f, h: f32) -> f32 {
    let bits = i32(h * 255.0);
    var p = select(q, vec2f(q.y, q.x), (bits & 1) == 1);
    p.y *= select(-1.0, 1.0, (bits & 2) == 2);
    var d = sickle(p, vec2f(0.0, 0.22), 0.62, vec2f(0.0, -1.0));
    if (bits & 4) != 0 { d = min(d, sdSeg(p, vec2f(0.0, -0.40), vec2f(0.0, -0.95))); }
    if (bits & 8) != 0 { d = min(d, sdSeg(p, vec2f(-0.42, -0.95), vec2f(0.42, -0.80))); }
    if (bits & 16) != 0 { d = min(d, sdSeg(p, vec2f(0.0, -0.40), vec2f(0.0, 0.30))); }
    if (bits & 48) != 16 { d = min(d, max(length(p - vec2f(0.0, 0.42)) - 0.13, 0.0)); }
    if (bits & 64) != 0 { d = min(d, max(length(p - vec2f(0.62, -0.55)) - 0.11, 0.0)); }
    return d;
}

// A ring of letters: x = distance to the nearest stroke, y = which letter.
fn runeRing(p: vec2f, turn: f32, slots: f32, mid: f32, half: f32) -> vec2f {
    let band = (atan2(p.y, p.x) - turn) * slots / 6.2832;
    // Wrapped, or the letter that sits on the atan2 seam is two half letters.
    let id = floor(band) - slots * floor(floor(band) / slots);
    let q = vec2f((fract(band) - 0.5) * 1.64, (mid - length(p)) * 1.05 / half);
    let d = select(1.0, rune(q, hash21(vec2f(id, 7.0))) * half * 0.94, abs(q.y) < 1.26);
    return vec2f(d, id);
}

// The stone a portal is held in. Its letters light one after another, the way
// the vortex turns. `r` runs from 1.0 at the hole to 1.5 at the outer edge.
fn portalStone(p: vec2f, r: f32, t: f32, spin: f32, tint: vec3f, px: f32) -> vec4f {
    let turn = t * 0.05 * spin;
    let band = smoothstep(0.96, 0.96 + 2.0 * px, r) * (1.0 - smoothstep(1.5 - 2.0 * px, 1.5, r));
    let a = atan2(p.y, p.x) - turn;
    let block = abs(fract(a * 7.0 / 6.2832) - 0.5) * r * 0.8976;
    let chip = fbm2(p * 7.0 + 2.0);
    let lit = dot(p / r, vec2f(-0.63, -0.78)); // the same key light as the rocks
    let bevel = smoothstep(1.39, 1.49, r) - (1.0 - smoothstep(0.98, 1.06, r));
    var col = vec3f(0.115, 0.120, 0.110) * (0.35 + 1.25 * chip) * (1.0 + 0.75 * lit * bevel);
    col *= 0.25 + 0.75 * smoothstep(0.004, 0.022, 0.4488 * r - block);
    col += tint * exp((0.98 - r) * 20.0) * 0.3;

    let ring = runeRing(p, turn, 14.0, 1.235, 0.165);
    let w = max(px * 0.45, 0.012);
    let cut = 1.0 - smoothstep(w, w + px, ring.x);
    let chase = pow(0.5 + 0.5 * cos(ring.y * 0.4488 - t * 1.4 * spin), 5.0);
    col = mix(col, vec3f(0.008, 0.014, 0.008), cut * 0.85);
    col += tint * (cut * (0.22 + 1.05 * chase) + exp(-ring.x * 30.0) * 0.12 * chase);
    return vec4f(col, band);
}

// A portal: a throat in a ring of old stone. Folds of wet skin wind down it, bone
// teeth stand round its lip, and a cold light shows between the folds. `p` is 1.0
// at the lip and 1.5 at the edge of the stone; `spin` tells the pair apart.
fn portal(p: vec2f, t: f32, spin: f32, tint: vec3f, px: f32) -> vec4f {
    let r = length(p);
    if r > 1.5 { return vec4f(0.0); }
    let dir = p / max(r, 0.001);
    let a = atan2(p.y, p.x);
    let deep = log(r + 0.06);
    let slack = fbm2(dir * 1.7 + vec2f(deep * 1.4 + t * 0.12, t * 0.05));
    let wind = 5.0 * a + spin * (6.5 * deep + t * 1.3) + slack * 7.0;
    let fold = 0.5 + 0.5 * cos(wind);
    let n = normalize(vec3f(vec2f(-dir.y, dir.x) * sin(wind) * 1.2 - dir * 0.8, 0.8));
    let lit = max(0.0, dot(n, vec3f(-0.50, -0.62, 0.60)));
    let near = smoothstep(0.08, 0.95, r);
    var col = mix(vec3f(0.018, 0.016, 0.022), vec3f(0.260, 0.175, 0.185), fold) * near * (0.25 + 1.2 * lit);
    col += vec3f(0.55, 0.68, 0.64) * pow(lit, 14.0) * fold * near * 0.55;
    let far = exp(-r * 2.4);
    col += tint * pow(1.0 - fold, 2.6) * (0.10 + 1.35 * far);
    col += mix(tint, vec3f(1.0), 0.35) * exp(-r * r * 16.0) * (0.70 + 0.25 * sin(t * 1.1));

    let slot = fract(a * 1.7507 + 0.5) - 0.5;
    let up = clamp((1.03 - r) / 0.30, 0.0, 1.0);
    let wide = 0.30 * (1.0 - up);
    let side = (slot + 0.20 * spin * up * up) / max(wide, 0.001);
    let tooth = (1.0 - smoothstep(1.0 - px * 1.8 / max(wide, 0.02), 1.0, abs(side))) * step(0.001, up) * step(up, 0.999);
    let round_ = max(0.0, dot(normalize(vec3f(vec2f(-dir.y, dir.x) * side, 0.7)), vec3f(-0.50, -0.62, 0.60)));
    col *= 1.0 - 0.6 * smoothstep(0.62, 1.0, r);
    col = mix(col, vec3f(0.66, 0.60, 0.48) * (0.22 + 0.95 * round_) * mix(0.45, 1.0, up), tooth);

    let stone = portalStone(p, r, t, spin, tint, px);
    let hole = 1.0 - smoothstep(1.0, 1.0 + px, r);
    return vec4f(mix(col, stone.rgb, stone.a), max(hole, stone.a));
}

// A heal pad: a heart laid open in a ring of knuckle bones. It beats, and with
// each beat light runs in along its veins to the cross.
fn healPad(p: vec2f, t: f32, tint: vec3f, px: f32) -> vec4f {
    let r = length(p);
    let dir = p / max(r, 0.001);
    let a = atan2(p.y, p.x);
    let beat = pow(0.5 + 0.5 * sin(t * 2.6), 3.0);
    let q = p * (1.0 - 0.035 * beat * (1.0 - r));
    let slack = fbm2(q * 3.2 + 7.0);
    let strand = 0.5 + 0.5 * cos(a * 19.0 + slack * 9.0 + r * 4.0);
    let lit = 0.45 + 0.55 * dot(vec2f(-dir.y, dir.x) * sin(a * 19.0 + slack * 9.0 + r * 4.0), vec2f(-0.63, -0.78));
    var col = mix(vec3f(0.050, 0.018, 0.026), vec3f(0.235, 0.085, 0.092), strand) * (0.45 + 0.9 * lit) * smoothstep(0.0, 0.5, r + 0.25);
    let vein = pow(1.0 - abs(2.0 * valueNoise2(q * 5.0 + 3.0) - 1.0), 10.0);
    col += tint * vein * (0.10 + 0.65 * pow(0.5 + 0.5 * cos(r * 9.0 + t * 2.6), 4.0));
    let mark = organ(0, vec2f(p.x, -p.y) / 0.36, t) * 0.36;
    col *= 1.0 - 0.75 * exp(-max(mark, 0.0) * 9.0);
    col += tint * exp(-max(mark, 0.0) * 14.0) * (0.30 + 0.25 * beat);
    // The cross glows from its edge in, so it is lit flesh and not a painted sign.
    let core = mix(tint * 0.55, mix(tint, vec3f(1.0), 0.45), exp(-max(-mark, 0.0) * 20.0));
    col = mix(col, core * (0.75 + 0.40 * beat), 1.0 - smoothstep(-px, px, mark));

    // A ring of knuckles closes it in.
    let slot = fract(a * 18.0 / 6.2832) - 0.5;
    let bead = vec2f(slot * 0.3491 * r / 0.160, (r - 0.865) / (0.088 + 0.014 * sin(floor(a * 18.0 / 6.2832) * 2.4)));
    let edge = pow(pow(abs(bead.x), 2.6) + pow(abs(bead.y), 2.6), 1.0 / 2.6);
    let up = sqrt(max(0.0, 1.0 - min(edge * edge, 1.0)));
    let turned = vec2f(-dir.y, dir.x) * bead.x + dir * bead.y;
    let shine = max(0.0, dot(vec3f(turned, up), vec3f(-0.50, -0.62, 0.60)));
    let grain = 0.80 + 0.40 * valueNoise2(p * 13.0);
    let run = pow(0.5 + 0.5 * cos(a * 2.0 - t * 1.3), 6.0);
    let bone = vec3f(0.50, 0.45, 0.36) * grain * (0.16 + 0.95 * shine) + tint * run * 0.20;
    let knuckle = 1.0 - smoothstep(1.0 - px * 8.0, 1.0, edge);
    // Raw flesh shows between them, and light runs under it.
    let gum = (vec3f(0.10, 0.035, 0.042) + tint * (0.10 + 0.55 * run)) * (1.0 - smoothstep(0.93, 0.965, r));
    let rim = smoothstep(0.76, 0.79, r);
    let body = 1.0 - smoothstep(0.945, 0.970, r);
    return vec4f(mix(mix(col, gum, rim), bone, knuckle), max(body * mix(0.88, 0.95, rim), knuckle));
}

// Old paper lit from behind, torn at its edge.
fn oldPaper(p: vec2f, anger: f32) -> vec4f {
    let r = length(p);
    let a = atan2(p.y, p.x);
    let grain = fbm2(p * 5.0 + 3.0);
    let torn = r + (fbm2(vec2f(a * 2.0, 4.0) + p * 2.0) - 0.5) * 0.34;
    let page = 1.0 - smoothstep(0.42, 0.96, torn);
    let warm = mix(vec3f(0.34, 0.185, 0.072), vec3f(0.86, 0.62, 0.33), exp(-r * r * 5.0));
    return vec4f(mix(warm, vec3f(0.52, 0.12, 0.05), anger * 0.35) * (0.62 + 0.70 * grain), page);
}

// The page of the Elder: a quasicrystal, five sets of lines that cross. It has an
// order of five, which no crystal can have, and it never repeats. The lines move
// in step, so stars open and close while the one in the middle holds still.
fn crystal(p: vec2f, t: f32, anger: f32, px: f32) -> vec4f {
    let paper = oldPaper(p, anger);
    let k = 27.0;
    var q = 0.0;
    var line = 1.0;
    for (var i = 0; i < 5; i++) {
        let a = f32(i) * 1.25664 + 1.5708;
        let x = dot(p, vec2f(cos(a), sin(a))) * k + t * 0.16 + anger * 2.0;
        q += cos(x);
        line = min(line, abs(fract(x / 6.28319) - 0.5) * 6.28319 / k);
    }
    let w = max(px * 0.7, 0.0032);
    let etch = 1.0 - smoothstep(w * 0.4, w * 1.6, line);
    let worn = 0.35 + 0.65 * smoothstep(0.30, 0.55, fbm2(p * 9.0));
    let star = smoothstep(1.2, 4.2, q);
    var col = paper.rgb * (0.78 + 1.0 * star);
    col = mix(col, vec3f(0.035, 0.016, 0.010), etch * worn * 0.85);
    return vec4f(col, paper.a * (0.72 + 0.22 * max(etch * worn, star)));
}

// The page of the Dreamer: the hyperbolic plane, tiled with sevens that meet in
// threes. All of its triangles are one size there, and there is no room for them
// here, so they crowd without end toward the rim. It drifts as the sleeper turns.
fn sunken(p: vec2f, t: f32, anger: f32, px: f32) -> vec4f {
    let paper = oldPaper(p, anger);
    let rim = 0.84;
    var z = p / rim;
    let out2 = dot(z, z);
    if out2 > 0.995 { return vec4f(paper.rgb * 0.55, paper.a * 0.72); }
    // A step of the plane: it takes the disc to itself.
    let go = 0.42 * vec2f(cos(t * 0.11 + anger * 3.0), sin(t * 0.083));
    let below = vec2f(1.0 + dot(go, z), go.x * z.y - go.y * z.x);
    let over = z + go;
    let b2 = dot(below, below);
    z = vec2f(dot(over, below), over.y * below.x - over.x * below.y) / b2;
    var grown = (1.0 - dot(go, go)) / b2; // how much larger a length is now
    // Fold it into one triangle; `odd` counts the mirrors.
    let c = vec2f(2.01224, 0.0); // the circle that holds one side of a seven
    let r2 = 3.04911;
    let wedge = 6.28319 / 7.0;
    var odd = 0.0;
    for (var i = 0; i < 12; i++) {
        let a = atan2(z.y, z.x);
        let turned = a - wedge * round(a / wedge);
        odd += step(turned, 0.0);
        z = length(z) * vec2f(cos(turned), abs(sin(turned)));
        let d = z - c;
        let d2 = dot(d, d);
        if d2 >= r2 { break; }
        z = c + d * r2 / d2;
        grown *= r2 / d2;
        odd += 1.0;
    }
    let side = (length(z - c) - sqrt(r2)) / grown * rim;
    let w = max(px * 0.7, 0.0032);
    let etch = 1.0 - smoothstep(w * 0.4, w * 1.6, abs(side));
    // Past this a triangle is smaller than a pixel: one even tone.
    let clear = smoothstep(1.0, 5.0, 0.25 / grown * rim / max(px, 0.0001));
    let dark = mix(0.5, odd % 2.0, clear);
    let worn = 0.35 + 0.65 * smoothstep(0.30, 0.55, fbm2(p * 9.0));
    var col = paper.rgb * mix(1.14, 0.60, dark);
    col = mix(col, vec3f(0.035, 0.016, 0.010), etch * clear * worn * 0.85);
    return vec4f(col, paper.a * (0.74 + 0.20 * max(etch * clear * worn, 1.0 - dark)));
}

// The page a boss is drawn on: a star chart and a ring of letters etched into
// old paper. It gives a black body an edge.
fn sigil(p: vec2f, t: f32, anger: f32, px: f32) -> vec4f {
    let r = length(p);
    let a = atan2(p.y, p.x);
    let paper = oldPaper(p, anger);
    var col = paper.rgb;
    let w = max(px * 0.7, 0.0032);
    var d = min(min(abs(r - 0.40), abs(r - 0.415)), min(abs(r - 0.60), abs(r - 0.775)));
    d = min(d, abs(r - 0.80));
    // Degree marks, longer at every fifth.
    let turn = t * 0.035;
    let mark = (a + turn) * 60.0 / 6.2832;
    let fifth = step(abs(fract(floor(mark + 0.5) / 5.0) - 0.0), 0.01);
    let tick = abs(fract(mark + 0.5) - 0.5) * r * 0.1047;
    d = min(d, max(tick, abs(r - 0.80 + 0.012 + 0.012 * fifth) - 0.012 - 0.012 * fifth));
    // Five circles strung on the inner ring, and the star that joins them.
    let fold = 6.2832 / 5.0;
    let b = a - turn * 1.6;
    let near = (floor(b / fold) + 0.5) * fold + turn * 1.6;
    let hub = vec2f(cos(near), sin(near)) * 0.505;
    d = min(d, min(abs(length(p - hub) - 0.075), abs(length(p - hub) - 0.028)));
    let other = near + fold * 2.0;
    d = min(d, sdSeg(p, hub, vec2f(cos(other), sin(other)) * 0.505));
    let mirror = near - fold * 2.0;
    d = min(d, sdSeg(p, hub, vec2f(cos(mirror), sin(mirror)) * 0.505));
    // Letters.
    d = min(d, runeRing(p, turn * 0.7, 34.0, 0.6875, 0.062).x - 0.002);

    let etch = 1.0 - smoothstep(w * 0.4, w * 1.5, d);
    let worn = 0.35 + 0.65 * smoothstep(0.30, 0.55, fbm2(p * 9.0));
    col = mix(col, vec3f(0.035, 0.016, 0.010), etch * worn * 0.85);
    return vec4f(col, paper.a * (0.72 + 0.22 * etch * worn));
}

// Noise round a circle: `x` counts `n` cells to the turn and meets itself.
fn roundNoise(x: f32, y: f32, n: f32) -> f32 {
    let i = vec2f(floor(x), floor(y));
    let f = vec2f(x, y) - i;
    let w = f * f * (3.0 - 2.0 * f);
    let a = i.x - n * floor(i.x / n);
    let b = (a + 1.0) % n;
    return mix(mix(hash21(vec2f(a, i.y)), hash21(vec2f(b, i.y)), w.x),
        mix(hash21(vec2f(a, i.y + 1.0)), hash21(vec2f(b, i.y + 1.0)), w.x), w.y);
}

// Heat of one burning rim of radius `rim`. Its flames stand `tall`, lean back
// from the way it turns, and tear off at their ends.
fn rimFire(r: f32, turn: f32, rim: f32, tall: f32, n: f32, way: f32, t: f32) -> f32 {
    let h = (r - rim) / tall;
    let up = max(h, 0.0);
    let x = turn + way * (0.055 * up - 0.045 * t);
    let x1 = x - floor(x);
    let lick = 0.62 * roundNoise(x1 * n, h * 1.5 - t * 1.7, n)
        + 0.38 * roundNoise(x1 * n * 2.0, h * 3.2 - t * 3.0, n * 2.0);
    return clamp(1.75 * lick + 0.02 - 1.05 * up - 6.0 * max(-h, 0.0), 0.0, 1.0);
}

// The wheels of the Seraph: one in the other, and they turn against each other.
// The middle stays clear, so that the eye and its shots are not lost in them.
fn wheelFire(p: vec2f, t: f32) -> vec4f {
    let q = p * 1.76; // half-lengths of the hull: WHEEL_REACH in ships.ts, times the 1.1 of `vs`
    let r = length(q);
    let turn = atan2(q.x, q.y) / 6.2832 + 0.5;
    let outer = rimFire(r, turn, 1.05, 0.56, 38.0, 1.0, t);
    let inner = rimFire(r, turn, 0.76, 0.24, 30.0, -1.0, t + 9.0);
    let heat = max(outer, inner * 0.85);
    let glow = 0.16 * exp(-abs(r - 0.95) * 4.5);
    let edge = 1.0 - smoothstep(0.90, 1.0, length(p));
    let lit = smoothstep(0.16, 0.50, heat);
    return vec4f(mix(vec3f(0.85, 0.30, 0.06), burning(heat * 0.74, 0.0), lit), max(lit * 0.9, glow) * edge);
}

// The light behind the crawling chaos, by its mask: 1 the rays of a sun, 2 smoke
// over embers, 3 a howl that runs outward. It has no edge, so it never reads as
// a disc, and it is thin in the middle, where the shots start.
fn halo(p: vec2f, t: f32, mask: f32) -> vec4f {
    let r = length(p);
    let a = atan2(p.y, p.x);
    let away = 1.0 - smoothstep(0.30, 1.0, r);
    let king = clamp(2.0 - mask, 0.0, 1.0);
    let howl = clamp(mask - 2.0, 0.0, 1.0);
    let smoke = fbm2(p * 2.6 + vec2f(sin(a * 2.0) * 0.4, t * 0.16));
    let long = pow(abs(cos(a * 8.0 + t * 0.05)), 14.0) * (1.0 - smoothstep(0.55, 1.0, r));
    let short = pow(abs(sin(a * 8.0 + t * 0.05)), 26.0) * (1.0 - smoothstep(0.35, 0.80, r));
    let rays = (0.20 + 0.75 * max(long, short)) * away;
    let ember = away * away * (0.18 + 1.05 * smoothstep(0.35, 0.80, smoke));
    let rings = pow(0.5 + 0.5 * sin(r * 30.0 - t * 2.2 + smoke * 4.0), 3.0);
    let cry = away * (0.30 + 0.62 * rings * smoothstep(0.12, 0.40, r));
    let shine = mix(mix(ember, rays, king), cry, howl);
    let hue = mix(mix(vec3f(0.58, 0.17, 0.07), vec3f(0.74, 0.44, 0.16), king), vec3f(0.27, 0.075, 0.155), howl);
    return vec4f(hue, clamp(shine, 0.0, 1.0) * 0.66);
}

// The elder sign as Break throws it: it snaps open, burns, and is gone. `k` is
// its age, 0 to 1.
fn castSign(p: vec2f, k: f32, tint: vec3f, px: f32) -> vec4f {
    let open = 0.30 + 0.70 * (1.0 - pow(1.0 - min(k * 2.6, 1.0), 3.0));
    let d = elderSign(p, open);
    let ink = 1.0 - smoothstep(-px, px, d);
    let hot = mix(tint, vec3f(1.0), 0.75 * pow(1.0 - k, 4.0));
    let glow = max(exp(-max(d, 0.0) * 18.0) - exp(-4.5 * open), 0.0) * 0.40 * (1.0 - smoothstep(0.96, 1.0, length(p)));
    return vec4f(hot, (ink * 0.85 + glow) * pow(1.0 - k, 1.4));
}

// The circle a structure stands in: a ring of letters, and light that flows
// along the floor to the middle of a base and out of the center pad. The pad also
// shows an outer arc that runs down until its gift changes. `kind`: 0 base, 2
// center pad on health, 3 on fuel, 4 on shield. `left`: how much of the clock is
// left on a center pad, and of its health on a base.
fn ward(kind: i32, left: f32, p: vec2f, t: f32, tint: vec3f, px: f32) -> vec4f {
    let r = length(p);
    let a = atan2(p.y, p.x);
    let hub = kind > 1;
    let flow = select(-1.0, 1.0, kind > 0);
    let w = max(px * 0.5, 0.004);

    // Rays of dust, bent a little, so the floor never looks like a dial.
    let bend = a + r * 0.9;
    let ray = fbm2(vec2f(cos(bend), sin(bend)) * 5.0 + vec2f(3.0));
    let run = fbm2(vec2f(cos(a), sin(a)) * 2.0 + vec2f(r * 6.0 - t * 0.9 * flow, 1.7));
    let floor_ = exp(-r * r * 3.2) * 0.30 + smoothstep(0.45, 0.75, ray) * run * (1.0 - r) * 0.75;

    let turn = t * 0.06 * flow;
    let letters = select(20.0, 34.0, hub);
    let half = select(0.085, 0.055, hub);
    let ring = runeRing(p, turn, letters, 0.84, half);
    let stroke = 1.0 - smoothstep(w, w + px, ring.x);
    let chase = pow(0.5 + 0.5 * cos(ring.y * 6.2832 / letters - t * 1.1 * flow), 6.0);
    let line = 1.0 - smoothstep(w * 0.6, w * 0.6 + px, min(abs(r - 0.955), abs(r - 0.735)));

    var a_out = floor_ + stroke * (0.30 + 0.70 * chase) + line * 0.34;
    var white = stroke * chase * 0.5;
    if kind == 0 {
        // A base stands on the elder sign and nothing else: letters round it
        // hid the star. The base's own eye is the eye of the sign. The points go
        // dark one by one as the base fails.
        var tips = array<vec2f, 5>(vec2f(-0.13, -0.99), vec2f(0.98, -0.20),
            vec2f(0.72, 0.70), vec2f(-0.45, 0.89), vec2f(-0.83, -0.56));
        var point = 0;
        for (var i = 1; i < 5; i++) {
            if dot(p, tips[i]) > dot(p, tips[point]) { point = i; }
        }
        let d = elderSign(p, 1.0);
        let ink = 1.0 - smoothstep(-px, px, d);
        let burns = smoothstep(0.0, 0.05, left - f32(point) * 0.2);
        let live = (0.80 + 0.20 * sin(t * 1.4 - r * 5.0)) * burns;
        a_out = max(floor_ * 0.8, ink * max(live, 0.16)) + exp(-max(d, 0.0) * 20.0) * 0.30 * burns;
        white = ink * 0.35 * burns;
    }
    if hub {
        let clock = fract(atan2(p.x, -p.y) / 6.2832 + 1.0);
        let arc = (1.0 - smoothstep(0.016, 0.016 + px, abs(r - 0.955))) * step(clock, left);
        a_out = max(a_out, arc * 0.95);
        white = max(white, arc * 0.35);
    }
    a_out *= 1.0 - smoothstep(0.97, 1.0, r);
    // The heart of the center pad lights the floor round it.
    let sun = select(0.0, exp(-max(r - 0.33, 0.0) * 8.0) * 0.6, hub);
    let warm = select(mix(tint, vec3f(1.0), 0.25), vec3f(1.0, 0.55, 0.15), kind == 3);
    let rgb = mix(mix(tint, vec3f(1.0), white), warm, sun);
    return vec4f(rgb, clamp(max(a_out, sun), 0.0, 1.0));
}

// A rib of a dead leviathan, thick at one end. It stops shots, so it is paler
// than the painted bones behind it and has a dark edge. `arc` and `width` are
// packed as SHAPE.bone says. `sun` points to the light, in the frame of `p`.
const BONE_TAPER = 0.62; // as in world/bones.ts
fn ribBone(p: vec2f, arc: vec4f, width: f32, sun: vec2f, px: f32) -> vec4f {
    let q = vec2f(arc.z + p.x * arc.x, p.y * arc.y);
    let r = length(q);
    let a = atan2(q.y, q.x);
    let t = 0.5 + 0.5 * sign(width) * a / arc.w;
    let ends = min(t, 1.0 - t) * 2.0 * arc.w; // how far the nearer end is
    // Worn: the edge wanders, and the thick end is a knuckle.
    let grain = fbm2(vec2f(a * 9.0, r * 21.0) + arc.w * 40.0);
    let knuckle = 0.20 * exp(-square((t - 0.04) * 16.0));
    let half = abs(width) * (1.0 - BONE_TAPER * t * t + knuckle - 0.16 * grain);
    let round = clamp(1.0 - ends / half, 0.0, 1.0);
    let s = length(vec2f((r - 1.0) / half, round));
    let soft = px * max(arc.x, arc.y) / half;
    let solid = 1.0 - smoothstep(1.0 - soft, 1.0, s);
    let edge = 1.0 - smoothstep(1.0, 1.35, s);
    let n = vec3f(q / max(r, 0.001) * (r - 1.0) / half, 0.0);
    let up = sqrt(max(1.0 - s * s, 0.0));
    let key = max(dot(normalize(vec3f(n.xy, up + 0.25)), normalize(vec3f(sun, 0.55))), 0.0);
    let crack = 1.0 - smoothstep(0.0, 0.05, abs(fbm2(vec2f(a * 4.0, r * 34.0) + 7.0) - 0.47));
    let bone = (vec3f(0.10, 0.09, 0.10) + vec3f(0.80, 0.63, 0.44) * pow(key, 1.3)) * (0.62 + 0.55 * grain) * (1.0 - 0.45 * crack);
    return vec4f(mix(vec3f(0.012, 0.010, 0.014), bone, solid), max(solid, edge * 0.8));
}

// A dead star: a black disc, a thin ring of light bent round it, and a disc of
// fire seen from low down, near side in front. Dust runs in from as far as it
// pulls. `core` is the radius of the black.
fn deadStar(p: vec2f, t: f32, core: f32, tint: vec3f, px: f32) -> vec4f {
    let r = length(p);
    let a = atan2(p.y, p.x);
    let fade = 1.0 - smoothstep(0.72, 1.0, r);
    // Dust winds in faster the nearer it is.
    let wind = a + 1.9 * log(r + 0.02);
    let dust = fbm2(vec2f(cos(wind), sin(wind)) * 3.4 + vec2f(log(r + 0.05) * 1.6 + t * 0.22));
    let arm = smoothstep(0.42, 0.80, dust) * fade * smoothstep(core, core * 3.0, r);
    var rgb = tint * 0.55;
    var alpha = arm * 0.42 + exp(-r * 5.5) * 0.35;

    // The disc of fire, tilted. `e` is where this point lies on it.
    let tilt = vec2f(0.94, 0.34);
    let q = vec2f(dot(p, tilt), dot(p, vec2f(-tilt.y, tilt.x)));
    let e = vec2f(q.x, q.y * 3.4);
    let er = length(e) / core;
    let ea = atan2(e.y, e.x);
    // One speed for the whole disc: rings at their own speeds wind up for ever.
    let turn = ea - t * 1.1 + er * 0.9;
    let band = smoothstep(1.25, 1.7, er) * (1.0 - smoothstep(2.6, 4.3, er));
    let fire = fbm2(vec2f(cos(turn), sin(turn)) * 2.6 + vec2f(er * 2.4 + t * 0.5, 5.0));
    // The side that turns toward us burns brighter.
    let near = 1.0 - 0.62 * q.x / (core * 4.3);
    let heat = band * (0.12 + 0.95 * fire) * near;
    // Light from the far side of the disc, bent over the top of the star.
    let over = exp(-abs(r / core - 1.42) * 7.0) * (0.55 + 0.45 * near) * (0.7 + 0.5 * fire);
    let ring = (1.0 - smoothstep(px * 0.3, px * 0.3 + px, abs(r - core * 1.08))) * 0.8;

    let glow = clamp(max(max(over * 0.8, ring), heat), 0.0, 1.3);
    let hot = mix(tint, vec3f(1.0, 0.93, 0.80), smoothstep(0.55, 1.4, glow));
    rgb = mix(rgb, hot, clamp(glow * 1.6, 0.0, 1.0));
    alpha = max(alpha, clamp(glow, 0.0, 1.0));
    // The black hides everything but the near half of the disc.
    let black = 1.0 - smoothstep(core - px, core + px, r);
    let front = heat * step(0.0, q.y);
    rgb = mix(rgb, mix(vec3f(0.0), hot, clamp(front * 1.4, 0.0, 1.0)), black);
    return vec4f(rgb, max(alpha, black));
}

// The elder gate: two horns of old stone, and the elder sign burning between
// them. `state` is 1 once the pilot has flown through: only cold stone is left.
// From 2 on the gate shuts: 3 when its horns have met, 4 when the sign burns.
fn elderGate(p: vec2f, t: f32, state: f32, tint: vec3f, px: f32) -> vec4f {
    let spent = select(state, 1.0 - saturate(state - 3.0), state >= 2.0);
    let live = 1.0 - spent;
    let r = length(p);
    // Each horn is a disc less a wider disc set off to the far side. As the gate
    // shuts, that disc comes to the middle, and two horns are one ring.
    let off = 0.916 * (1.0 - saturate(state - 2.0));
    let outer = r - 0.96;
    let inner = 0.72 + off - length(vec2f(abs(p.x) + off, p.y));
    let d = max(outer, inner);

    // A sheet of light hangs from horn to horn, and the sign burns in it.
    let run = fbm2(vec2f(p.x * 3.0 + t * 0.25, p.y * 9.0 - t * 0.6));
    let veil = exp(-abs(p.y) * 8.0) * (0.20 + 0.85 * smoothstep(0.30, 0.70, run));
    let breath = 0.82 + 0.18 * sin(t * 1.8);
    let s = elderSign(p, 0.60);
    let ink = 1.0 - smoothstep(-px, px, s);
    // The sign's distance stops growing at its edge, so its glow must end first.
    let halo = max(exp(-max(s, 0.0) * 14.0) - 0.14, 0.0) * 0.55 * (1.0 - smoothstep(0.58, 0.68, r));
    let inside = 1.0 - smoothstep(-px, px, -inner);
    var a = (veil + ink * 0.95 + halo) * breath * live * inside;
    var rgb = mix(tint, vec3f(1.0, 0.96, 0.84), ink * 0.6);
    // The dead sign is a scorch on the floor.
    a = max(a, ink * 0.30 * spent);
    rgb = mix(rgb, vec3f(0.20, 0.17, 0.12), spent);

    let chip = fbm2(p * 7.0 + 2.0);
    let turn = atan2(p.y, abs(p.x));
    let block = abs(fract(turn * 2.4 + 0.5) - 0.5) * r * 0.4167;
    let lit = dot(p / max(r, 0.001), vec2f(-0.63, -0.78)); // the same key light as the rocks
    let bevel = smoothstep(-0.09, 0.0, outer) - smoothstep(-0.07, 0.0, inner);
    var col = vec3f(0.150, 0.146, 0.128) * (0.35 + 1.25 * chip) * (1.0 + 0.85 * lit * bevel);
    col *= 0.25 + 0.75 * smoothstep(0.004, 0.020, block);
    col += tint * exp(inner * 16.0) * 0.55 * breath * live;
    let ring = runeRing(p, 0.0, 22.0, 0.845, 0.062);
    let w = max(px * 0.45, 0.008);
    let cut = (1.0 - smoothstep(w, w + px, ring.x)) * step(d, -0.035);
    col = mix(col, vec3f(0.010, 0.012, 0.008), cut * 0.85);
    let chase = pow(0.5 + 0.5 * cos(ring.y * 0.5712 - t * 1.4), 4.0);
    col += tint * cut * (0.35 + 0.95 * chase) * live;

    let stone = 1.0 - smoothstep(-px, px, d);
    return vec4f(mix(rgb, col, stone), max(a, stone));
}

// The pulsar: a small fierce star that throws two beams along x (the quad turns,
// not the drawing). `core` is the star's share of the reach, and half the width
// of a beam at its end: what is inside that edge burns.
fn pulsar(p: vec2f, t: f32, core: f32, tint: vec3f, px: f32) -> vec4f {
    let r = length(p);
    let x = abs(p.x);
    let wide = max(x * core, 0.0005);
    let edge = abs(p.y) / wide;
    let soft = px / wide;
    let far = 1.0 - smoothstep(0.80, 1.0, x);
    // Rays run out along the beam, so the noise is stretched from the star.
    let ray = fbm2(vec2f(p.y / wide * 3.2 + sign(p.x) * 9.0, x * 2.6 - t * 1.5));
    let flow = smoothstep(0.25, 0.75, ray);
    let body = (1.0 - smoothstep(1.0 - soft, 1.0 + soft, edge)) * far;
    let heart = exp(-edge * edge * 16.0) * far * (1.0 - 0.55 * x) * (0.55 + 0.6 * flow);
    let spill = exp(-max(edge - 1.0, 0.0) * 1.6) * 0.22 * far;

    // A colour out of space: it is never the same one twice.
    let shift = 0.5 + 0.5 * sin(x * 9.0 - t * 1.7 + flow * 3.0);
    let hue = mix(tint, vec3f(0.30, 1.0, 0.62), shift * 0.75);
    var rgb = mix(hue, vec3f(0.97, 1.0, 0.98), clamp(heart, 0.0, 1.0) * 0.85);
    var a = max(body * (0.30 + 0.55 * flow), spill) + heart * 0.6;

    // Lines of force loop from pole to pole, across the beams.
    let y2 = max(p.y * p.y, 0.00001);
    let shell = r * r * r / y2;
    let slope = shell / max(r, 0.001) * sqrt(1.0 + 4.0 * p.x * p.x / y2);
    let gap = abs(fract(shell * 4.5 - t * 0.12) - 0.5) / 4.5 / max(slope, 0.001);
    let loop_ = (1.0 - smoothstep(px * 0.3, px * 0.3 + px, gap)) * (1.0 - smoothstep(0.55, 0.92, shell));
    let field = loop_ * 0.34 * (1.0 - smoothstep(0.35, 0.92, r));
    rgb = mix(rgb, tint, clamp(field - a, 0.0, 1.0));
    a = max(a, field);

    // The star itself, and the glare round it.
    let glare = exp(-max(r - core, 0.0) * 15.0) * (0.70 + 0.12 * sin(t * 5.0));
    let boil = fbm2(p / core * 1.6 + vec2f(t * 0.5, -t * 0.4));
    let disc = 1.0 - smoothstep(core - px, core + px, r);
    let limb = smoothstep(0.10, 1.0, r / core);
    let skin = mix(vec3f(1.0), mix(tint * 0.75, vec3f(0.80, 1.0, 0.92), smoothstep(0.30, 0.70, boil)), limb);
    rgb = mix(rgb, mix(tint, vec3f(1.0), glare * 0.6), glare);
    a = max(a, glare);
    return vec4f(mix(rgb, skin, disc), clamp(max(a, disc), 0.0, 1.0));
}

// The seal of a caller: a star of seven points, each line a strap that goes over
// one and under the next, in a ring of letters. `k` is the share of the rite
// that is done; the points light one after another. From 1.0 it is the flare: the
// seal opens, burns and is gone.
fn seal(p: vec2f, k: f32, t: f32, tint: vec3f, px: f32) -> vec4f {
    let flare = max(k - 1.0, 0.0);
    let q = p * (1.0 + 0.45 * flare);
    let r = length(q);
    // The last one lights half a second before the end, so the pilot sees seven.
    let lights = floor(min(k, 1.0) * 7.5);
    let fold = 6.2832 / 7.0;
    // One point hangs toward the pilot (+y).
    let w = 0.020;
    let line = max(px * 0.45, 0.004);
    var ink = 0.0;
    var hot = 0.0;
    for (var i = 0; i < 7; i++) {
        let a0 = 1.5708 + f32(i) * fold;
        let a1 = a0 + 2.0 * fold;
        let a = vec2f(cos(a0), sin(a0)) * 0.72;
        let b = vec2f(cos(a1), sin(a1)) * 0.72;
        let along = dot(q - a, normalize(b - a)) / length(b - a);
        let d = sdSeg(q, a, b);
        // The strap runs over its neighbour on one half and under on the other.
        let strap = 1.0 - smoothstep(w, w + px, d);
        let rail = 1.0 - smoothstep(line, line + px, abs(d - w));
        let over = step(along, 0.5);
        ink = mix(ink, max(ink * (1.0 - strap), rail), max(strap, rail) * over)
            + rail * (1.0 - over) * (1.0 - ink);
        // It burns along from a point that is lit.
        let lit = step(f32(i) + 0.5, lights);
        hot = max(hot, exp(-d * 34.0) * lit * (1.0 - 0.6 * clamp(along, 0.0, 1.0)));
        let cup = length(q - a);
        hot = max(hot, exp(-cup * 16.0) * lit * 1.5);
        ink = max(ink, 1.0 - smoothstep(line, line + px, abs(cup - 0.045)));
    }
    let rings = min(abs(r - 0.79), abs(r - 0.955));
    ink = max(ink, 1.0 - smoothstep(line, line + px, rings));
    let letters = runeRing(q, t * 0.05, 28.0, 0.872, 0.062);
    let cut = 1.0 - smoothstep(line, line + px, letters.x);
    let awake = step(letters.y / 28.0, min(k, 1.0));
    // The letters of a small one would be one thick band.
    ink = max(ink, cut * (0.35 + 0.65 * awake) * (1.0 - smoothstep(0.035, 0.055, px)));

    // The floor inside goes dark, then something under it starts to glow.
    let done = min(k, 1.0);
    let well = 1.0 - smoothstep(0.30, 0.80, r);
    let pulse = 0.75 + 0.25 * sin(t * (2.0 + 5.0 * done));
    let under = exp(-r * r * 7.0) * done * done * pulse;
    let lum = ink * (0.45 + 0.35 * done) + hot * pulse + under * 0.8;
    var rgb = mix(tint * 0.05, mix(tint, vec3f(1.0, 0.80, 0.62), clamp(hot - 0.45, 0.0, 1.0)), clamp(lum * 1.6, 0.0, 1.0));
    var a = max(clamp(lum, 0.0, 1.0), well * (0.25 + 0.45 * done));
    if flare > 0.0 {
        rgb = mix(rgb, vec3f(1.0, 0.75, 0.6), (1.0 - flare) * 0.5 * clamp(lum, 0.0, 1.0));
        a = clamp(lum * 1.3, 0.0, 1.0) * pow(1.0 - flare, 1.4);
    }
    return vec4f(rgb, a * (1.0 - smoothstep(0.985, 1.0, length(p))));
}

// The light of the eye in the wall (world/gaze.ts). It is thin while it closes in,
// and white when it burns. Dust drifts in it.
fn eyeLight(burns: bool, p: vec2f, lit: f32, t: f32, tint: vec3f, pixel: vec2f) -> vec4f {
    let half = 1.0 / max(pixel, vec2f(0.0001));
    let side = (1.0 - abs(p.x)) * half.x;
    let inside = smoothstep(0.0, 1.0, side);
    let q = p * half * 0.02;
    let dust = 0.75 + 0.5 * valueNoise2(vec2f(q.x * 2.0, q.y * 0.5 - t * 1.5));
    if burns {
        let core = 1.0 - 0.45 * p.x * p.x;
        let hot = mix(tint, vec3f(1.0), 0.6) * (0.70 + 0.30 * dust + 0.3 * exp(-side * 0.4));
        return vec4f(hot, clamp(core * 0.80 + exp(-side * 0.4) * 0.6, 0.0, 1.0) * lit * inside);
    }
    // It falls from the eye, and its edge gets sharper as the time runs out.
    let falls = smoothstep(0.0, 0.12, lit * 10.0 - 0.5 * (p.y + 1.0));
    let edge = exp(-side * 0.40) * (0.35 + 0.65 * lit);
    return vec4f(tint, (edge + (0.07 + 0.20 * lit * lit) * dust) * inside * falls);
}

// The floor of the halfway fight (render/overlay/halfway.ts). Its edges and the
// ring that lights them are one light, that of the portals: it means a way
// through.
const HALFWAY_LIGHT = vec3f(0.36, 0.78, 0.62);
const EDGE_DEPTH = 16.0; // cells, each way
const EDGE_PAST = 12.0; // cells past each corner

// An edge that a ship flies through: mist with no line in it, or it reads as a
// wall, and motes that drift out over it. `p.y` is -1 outside the field. `way`:
// where the pilot is along it, how near, and how much of it the ring has lit, all
// in half lengths. The mist swells where the pilot can go out or come in. `lit`:
// half its length in cells / 1024, and 0.5 more where nothing may move.
fn openEdge(p: vec2f, lit: f32, way: vec3f, t: f32) -> vec4f {
    let still = lit >= 0.5;
    let long = (lit - select(0.0, 0.5, still)) * 1024.0;
    let clock = select(t, 0.0, still);
    let along = p.x * long;
    let deep = p.y * EDGE_DEPTH;
    let part = way.y * exp(-square((p.x - way.x) * long / 22.0));
    var mote = 0.0;
    for (var i = 0.0; i < 2.0; i += 1.0) {
        let slot = along / 17.0 + i * 0.5;
        let h = hash21(vec2f(floor(slot), 5.0 + i));
        let run = fract(clock * (0.30 + 0.30 * h) + h * 9.0);
        // Dust, and not streaks: a row of those points into the field like spikes.
        let fall = (deep - EDGE_DEPTH * (0.8 - 1.5 * run)) / 1.9;
        let aside = (fract(slot) - 0.2 - 0.6 * fract(h * 17.0)) * 17.0 / (0.5 + 0.4 * h);
        let seen = smoothstep(0.0, 0.3, run) * (1.0 - smoothstep(0.6, 1.0, run));
        mote = max(mote, exp(-fall * fall - aside * aside) * seen);
    }
    // Tongues of mist, round at the top, so that no straight border shows.
    let off = length(vec2f(deep, 4.0)) - 4.0;
    let tongue = valueNoise2(vec2f(along * 0.11 + clock * 0.10, clock * 0.23));
    let mist = (0.12 + 0.26 * tongue) * exp(-off / (2.5 + 7.0 * tongue * tongue + 5.0 * part));
    let front = abs(way.z - abs(p.x)) * long;
    let lum = mist * (1.0 + part) + 0.16 * part * exp(-off / 9.0) + 0.45 * mote
        + 0.4 * exp(-front / 10.0 - off / 5.0);
    let shown = (1.0 - smoothstep(way.z - 14.0 / long, way.z, abs(p.x)))
        * (1.0 - smoothstep(long - 1.2 * EDGE_PAST, long, abs(along)));
    return vec4f(mix(HALFWAY_LIGHT, vec3f(1.0), 0.4 * mote), lum * shown * (1.0 - smoothstep(0.2, 1.0, abs(p.y))));
}

// The ring that runs out over the floor. It ends at the edges, `half` away in
// its own radii, and `cells` is its radius.
fn openRing(p: vec2f, half: vec2f, cells: f32, px: f32) -> vec4f {
    let r = length(p);
    if r > 1.0 || any(abs(p) > half) { return vec4f(0.0); }
    let back = (1.0 - r) * cells;
    // Too faint to see from here in, and the noise costs much on a full screen.
    if back > 80.0 { return vec4f(0.0); }
    let a = atan2(p.y, p.x);
    let rays = 0.45 + 0.9 * valueNoise2(vec2f(a * 14.0, 3.0));
    let room = half - abs(p);
    let lum = (0.75 * exp(-back / 1.4) + 0.24 * rays * exp(-back / 16.0)) * smoothstep(0.0, 6.0, min(room.x, room.y) * cells);
    return vec4f(mix(HALFWAY_LIGHT, vec3f(1.0), 0.45 * exp(-back / 1.4)), lum * (1.0 - smoothstep(1.0 - 2.0 * px, 1.0, r)));
}

// The elder sign as it burns into the floor, from its flame outward. `burnt` is
// 1 when only embers are left.
fn floorFire(p: vec2f, burnt: f32, t: f32, tint: vec3f, px: f32) -> vec4f {
    let r = length(p);
    if r > 1.0 || burnt * 1.5 + 0.1 < r { return vec4f(0.0); }
    let past = burnt * 1.5 - r - 0.22 * (fbm2(p * 5.0) - 0.45);
    let d = elderSign(p, 0.96);
    if past <= 0.0 || d > 0.25 { return vec4f(0.0); }
    let ink = 1.0 - smoothstep(-px, px, d);
    let on = smoothstep(0.0, 0.06, past);
    let hot = on * exp(-past * 5.5);
    let glow = max(exp(-max(d, 0.0) * 16.0) - 0.02, 0.0) * (0.10 + 0.55 * hot);
    var ember = 0.0;
    if ink > 0.0 { ember = 0.12 + 0.30 * smoothstep(0.35, 0.75, fbm2(p * 7.0 + vec2f(0.0, t * 0.25))); }
    let lum = (ink * mix(ember, 0.8, hot) + glow) * on;
    return vec4f(mix(tint * vec3f(1.0, 0.72, 0.5), mix(tint, vec3f(1.0), 0.5), hot), lum * (1.0 - smoothstep(0.97, 1.0, r)));
}

// The row that Father Dagon swims next (world/dagon.ts). The water runs along it
// the way that he will go, its own +x, from the edge where he comes in. `share`:
// half of how lit it is, and 0.5 more where nothing may move.
fn swimRow(p: vec2f, share: f32, t: f32, tint: vec3f, pixel: vec2f) -> vec4f {
    let still = share >= 0.5;
    let lit = (share - select(0.0, 0.5, still)) * 2.0;
    let clock = select(t, 0.0, still);
    let size = 1.0 / max(pixel, vec2f(0.0001));
    let q = p * size / size.y; // the row is 1 to each side of its middle
    let off = abs(q.y);
    let long = size.x / size.y;
    // Bow waves: each one points the way that he will go.
    let slot = q.x * 0.55 + off * 0.45 - clock * 0.9;
    let torn = valueNoise2(vec2f(q.x * 2.2 - clock * 2.0, q.y * 3.0));
    let wave = exp(-abs(fract(slot) - 0.5) * 16.0) * (0.35 + 0.65 * torn) * smoothstep(1.0, 0.5, off);
    let foam = exp(-abs(off - 0.90) * 20.0) * (0.35 + 0.65 * valueNoise2(vec2f(q.x * 3.0 - clock * 3.0, 7.0)));
    let door = exp(-(q.x + long) * 0.85) * (0.75 + 0.25 * sin(clock * 5.0)) * smoothstep(1.05, 0.2, off);
    // He leaves the row behind the middle of it.
    let along = mix(1.0, 0.25, smoothstep(0.0, 0.5, p.x));
    let glow = clamp((wave * 0.45 + foam * 0.75) * along + door * 0.95, 0.0, 1.0);
    let dark = 0.42 * smoothstep(1.0, 0.8, off) * along;
    let rgb = mix(tint, vec3f(1.0, 0.86, 0.66), door * 0.5) * glow;
    return vec4f(rgb / max(max(dark, glow), 0.001), max(dark, glow) * lit * smoothstep(1.0, 0.94, off));
}

// The rings that the Piper plays (world/piper.ts), 0 to 2 and over again. `which`:
// the ring that sounds next, the one that has just sounded, and how long ago, 0..1.
// `share`: the way to the beat in 0..0.5, and 0.5 more where nothing may move.
// `RING` in world/piper.ts, in cells.
const SONG_FROM = 30.0;
const SONG_WIDE = 30.0;
const SONG_MOST = 14.0;
const SONG_REACH = SONG_FROM + SONG_WIDE * SONG_MOST;
// Sand on a plate that sounds runs to the lines that hold still: the figures of
// Chladni, one for each of the three notes. x: how far the plate moves here, yz:
// how fast that changes.
fn plate(p: vec2f, note: f32) -> vec3f {
    let nm = select(select(vec2f(17.3, 29.8), vec2f(14.1, 36.1), note > 0.5), vec2f(23.6, 33.0), note > 1.5);
    let c = cos(p.xyxy * nm.xyyx);
    let s = sin(p.xyxy * nm.xyyx) * nm.xyyx;
    return vec3f(c.x * c.y - c.z * c.w, -s.x * c.y + s.z * c.w, -c.x * s.y + c.z * s.w);
}
fn sand(p: vec2f, note: f32, before: f32, since: f32, px: f32) -> f32 {
    let f = mix(plate(p, before), plate(p, note), smoothstep(0.0, 1.0, since));
    let off = abs(f.x) / max(length(f.yz), 2.5);
    let grain = 0.45 + 0.55 * hash21(floor(p * SONG_REACH * 1.4));
    return (1.0 - smoothstep(px * 0.5, px * 0.5 + 0.0085 * grain, off)) * grain;
}
fn songRings(p: vec2f, share: f32, which: vec3f, pixel: vec2f) -> vec4f {
    let still = share >= 0.5;
    let come = (share - select(0.0, 0.5, still)) * 2.0;
    let k = (length(p) * SONG_REACH - SONG_FROM) / SONG_WIDE;
    if k < 0.0 || k > SONG_MOST { return vec4f(0.0); }
    let ring = floor(k) % 3.0;
    let across = fract(k);
    let side = min(across, 1.0 - across) * 2.0; // 0 at an edge, 1 in the middle
    let edge = max(max(pixel.x, pixel.y) * SONG_REACH * 2.0 / SONG_WIDE, 0.05);
    let kerb = smoothstep(edge * 2.0, edge * 0.5, side);
    let gold = vec3f(1.0, 0.72, 0.34);
    var rgb = gold;
    var a = 0.16 + 0.16 * side + 0.20 * kerb;
    // Only where it is safe, so that the dark ring stays clean.
    let drift = sand(p, which.x, which.y, select(which.z, 1.0, still), pixel.x + pixel.y);
    a += 0.34 * drift * (1.0 - kerb);
    if abs(ring - which.x) < 0.5 {
        // Ink comes up from the middle of the ring, and it is full on the beat.
        let ink = smoothstep(1.0 - come - 0.15, 1.0 - come + 0.10, side);
        let front = exp(-abs(side - 1.0 + come) * 14.0) * smoothstep(0.0, 0.1, come);
        let ember = clamp(front * 0.55 + kerb * (0.35 + 0.65 * come), 0.0, 1.0);
        a = max(0.30 + 0.50 * ink, ember);
        rgb = vec3f(1.0, 0.30, 0.12) * ember / a;
    }
    if abs(ring - which.y) < 0.5 && which.z < 1.0 {
        // The note goes out through the ring that it has struck.
        let crest = select(exp(-abs(across - which.z) * 9.0), 0.6, still);
        let hot = crest * (1.0 - which.z);
        rgb = mix(rgb, vec3f(1.0, 0.42, 0.20), hot);
        a = max(a, 0.8 * hot);
    }
    return vec4f(rgb, a);
}

const WET = vec3f(0.42, 0.80, 1.0); // the light that the smoke of the Hound drips

// Smoke of violet ink that rolls along +x, with cold light in it. `thick`: how
// much of it there is, 0..1. `plain`: with one noise and not six, for low graphics.
fn wetSmoke(q: vec2f, thick: f32, clock: f32, plain: bool) -> vec4f {
    let drift = vec2f(clock * 0.55, 0.0);
    var roll = 0.0;
    if plain {
        roll = 0.15 + 0.6 * valueNoise2(q * 1.5 - drift);
    } else {
        let warp = fbm2(q * 0.8 - drift * 0.6);
        roll = fbm2(q * 1.5 - drift + vec2f(warp * 1.6, warp * 2.2));
    }
    let body = smoothstep(1.0 - thick, 1.35 - thick, roll + 0.22);
    let fold = smoothstep(0.42, 0.72, roll) * body;
    let rgb = mix(vec3f(0.035, 0.018, 0.065), vec3f(0.23, 0.18, 0.38), fold) + WET * pow(fold, 4.0) * 0.26;
    return vec4f(rgb, body * 0.86);
}

// The line that the Hound takes (world/hound.ts), from its corner to the angle at
// its own +x. All of it shows at once, and the smoke comes along it like a fuse:
// when it is at the end, the Hound goes. `share` as in `swimRow`.
fn scentLine(p: vec2f, share: f32, t: f32, tint: vec3f, pixel: vec2f, plain: bool) -> vec4f {
    let still = share >= 0.5;
    let come = (share - select(0.0, 0.5, still)) * 2.0;
    let clock = select(t, 0.0, still);
    let size = 1.0 / max(pixel, vec2f(0.0001));
    let unit = size.y / 1.5; // the line is 1 to each side of its middle
    let q = vec2f(p.x - 1.0, p.y) * size / unit; // from the angle, which stands
    let long = 2.0 * size.x / unit;
    let off = abs(q.y);
    let ragged = valueNoise2(vec2f(q.x * 1.3 - clock * 1.6, q.y * 2.0));
    // How far the smoke has come past this place, in half widths of the line.
    let past = (come * 1.06 - 1.0) * long - q.x + 1.4 * (ragged - 0.5);
    let here = smoothstep(-0.2, 1.2, past);
    let smoke = wetSmoke(q, here * smoothstep(1.5, 0.5, off) * 0.95, clock, plain);
    let kerb = exp(-abs(off - 1.0) * 10.0) * (0.22 + 0.40 * here) * (0.45 + 0.9 * ragged);
    // Scratches that point the way that it will go.
    let slot = fract(q.x * 0.30 + off * 0.34 - clock * 1.1);
    let barb = exp(-abs(slot - 0.5) * 13.0) * smoothstep(1.0, 0.4, off) * ragged * (0.26 + 0.30 * here);
    let head = exp(-abs(past - 0.4) * 0.9) * smoothstep(1.2, 0.1, off) * step(0.02, come) * step(come, 0.99);
    let glow = tint * (kerb + barb) + WET * head * 0.55;
    let lum = clamp(max(kerb + barb, head * 0.6), 0.0, 1.0);
    let a = max(smoke.a, lum);
    let ends = smoothstep(1.5, 1.3, off) * smoothstep(0.0, 0.9, q.x + long);
    return vec4f((smoke.rgb * smoke.a + glow) / max(a, 0.001), a * ends);
}

// What the Hound folds itself out of: a tesseract that turns in two planes at
// once, so it passes through itself. Only the light of its 32 edges, so that the
// line under it shows. `share` as in `swimRow`: it opens as the smoke comes.
fn folded(local: vec2f, share: f32, t: f32, tint: vec3f) -> vec4f {
    let still = share >= 0.5;
    let come = (share - select(0.0, 0.5, still)) * 2.0;
    let clock = select(t, 0.0, still);
    let p = local / (0.25 + 0.75 * come);
    if dot(p, p) > 1.0 { return vec4f(0.0); }
    let a = clock * 0.62 + 0.5;
    let b = clock * 0.41 + 0.3;
    var at: array<vec3f, 16>;
    for (var i = 0u; i < 16u; i++) {
        let v = vec4f(vec4u(i, i >> 1u, i >> 2u, i >> 3u) & vec4u(1u)) * 2.0 - 1.0;
        let x = v.x * cos(a) - v.w * sin(a);
        let w = v.x * sin(a) + v.w * cos(a);
        let y = v.y * cos(b) - v.z * sin(b);
        let z = v.y * sin(b) + v.z * cos(b);
        let near = 1.0 / (2.6 - w); // the fourth way is depth as well
        let q = vec3f(x * 0.86 + z * 0.5, y, z * 0.86 - x * 0.5) * near;
        at[i] = vec3f(q.xy * 1.25 / (2.4 - q.z), near);
    }
    var lit = 0.0;
    for (var i = 0u; i < 16u; i++) {
        for (var k = 1u; k < 16u; k = k << 1u) {
            if (i & k) != 0u { continue; }
            let here = at[i];
            let there = at[i | k];
            lit = max(lit, exp(-sdSeg(p, here.xy, there.xy) * 26.0) * (here.z + there.z) * 0.95);
        }
    }
    lit = clamp(lit, 0.0, 1.0);
    return vec4f(mix(tint, vec3f(1.0), 0.5 * lit * lit), lit * (0.25 + 0.60 * come));
}

// A corner that the Hound comes out of, or an angle that it goes into. It opens
// along its own +x at a right angle, so both of its arms lie on the edges of the
// window. The smoke creeps out along them. `share` as in `swimRow`.
fn smokingAngle(p: vec2f, share: f32, t: f32, tint: vec3f, plain: bool) -> vec4f {
    let still = share >= 0.5;
    let come = (share - select(0.0, 0.5, still)) * 2.0;
    let clock = select(t, 0.0, still);
    let r = length(p);
    let a = vec2f(p.x + abs(p.y), p.x - abs(p.y)) * 0.7071; // along an arm, and off it
    let reach = 0.30 + 0.70 * come;
    // Thick at the point, and it keeps to the arms as it goes out.
    let thick = (1.0 - r / reach) * 1.25 - 0.55 * smoothstep(0.05, 0.6, a.y) * r;
    let q = vec2f(a.x, a.y * sign(p.y + 0.0001)) * 4.2;
    let smoke = wetSmoke(q, clamp(thick, 0.0, 1.0), clock, plain) * smoothstep(-0.12, 0.02, a.y);
    // Light runs down the arms in drops.
    let bead = pow(0.5 + 0.5 * sin(a.x * 24.0 - clock * 2.4), 3.0);
    let arm = exp(-abs(a.y - 0.03) * 46.0) * smoothstep(reach, reach * 0.2, a.x) * step(-0.02, a.x);
    let heart = exp(-r * 9.0) * come;
    let glow = clamp(arm * (0.30 + 0.70 * bead) + heart, 0.0, 1.0);
    let alpha = max(smoke.a, glow);
    let rgb = (smoke.rgb * smoke.a + mix(tint, vec3f(1.0), 0.6 * heart) * glow) / max(alpha, 0.001);
    return vec4f(rgb, alpha * smoothstep(1.0, 0.85, r));
}

// A cord from a dock to the ship in it (render/overlay/dock.ts): a slack gut with
// rings round it, and light that is swallowed along it in lumps. `p.y` runs from the
// dock to the ship, and `grown` is how much of the way the cord has come.
fn feedCord(p: vec2f, grown: f32, t: f32, tint: vec3f, pixel: vec2f) -> vec4f {
    let along = 0.5 * (p.y + 1.0);
    let cells = vec2f(3.0, 3.0 * pixel.x / max(pixel.y, 0.0001));
    let run = along * 2.0 * cells.y;
    let slack = sin(along * 3.1416) * (0.9 * sin(run * 0.42 + t * 1.3) + 0.5 * sin(run * 0.9 - t * 2.1));
    let flows = max(tint.r, max(tint.g, tint.b));
    let lump = pow(0.5 + 0.5 * cos(run * 0.85 - t * 9.0), 6.0) * flows;
    let wide = 0.55 + 0.28 * lump + 0.25 * smoothstep(0.12, 0.0, along);
    let x = (p.x * cells.x - slack * 0.7) / wide;
    let edge = pixel.x * cells.x / wide;
    let skin = 1.0 - smoothstep(1.0 - edge, 1.0 + edge, abs(x));
    let tip = 1.0 - smoothstep(grown, grown + 0.03, along);
    let round_ = sqrt(max(0.0, 1.0 - x * x));
    let rings = 0.72 + 0.28 * cos(run * 5.0);
    let gut = vec3f(0.20, 0.13, 0.17) * (0.35 + 0.9 * round_) * rings + vec3f(0.20) * pow(round_, 12.0);
    let glow = tint * (0.25 + 1.5 * lump) * round_;
    let halo = exp(-abs(x) * 1.5) * lump * 0.45;
    return vec4f(mix(tint, gut + glow, skin), max(skin, halo) * tip);
}

// What the last boss puts on the steps (world/court.ts). `lit` runs 0..1 as it
// comes. Light is safe, and a shadow is not. Kinds as in SIGN (sprites.ts).
fn floorSign(kind: i32, p: vec2f, lit: f32, t: f32, tint: vec3f, pixel: vec2f) -> vec4f {
    let r = length(p);
    let px = pixel.x + pixel.y;
    if kind <= 1 {
        // A lane down the steps, or a rung across them: light with a kerb.
        let half = 1.0 / max(pixel, vec2f(0.0001));
        let e = (1.0 - abs(p)) * half;
        let down = kind == 0;
        let side = select(e.y, e.x, down);
        let kerb = exp(-side * 0.55);
        let ends = smoothstep(0.0, 12.0, select(e.x, e.y, down));
        let steps = 0.80 + 0.20 * sin(p.y * half.y * 0.32);
        return vec4f(tint, (0.20 * steps + 0.55 * kerb) * lit * ends * smoothstep(0.0, 1.0, side));
    }
    if kind == 2 {
        // A pool: the ring says where, and the light spreads out to it.
        let full = smoothstep(0.97, 1.0, lit);
        let ring = exp(-abs(r - 0.955) * 30.0) * (0.30 + 0.45 * full);
        let spread = smoothstep(lit + 0.02, lit - 0.22, r);
        let steps = 0.93 + 0.07 * sin(p.y / max(pixel.y, 0.0001) * 0.32);
        let body = (0.10 + 0.34 * (1.0 - r) * (1.0 - r)) * steps * (0.94 + 0.06 * sin(t * 2.0));
        let a = ring + spread * body * mix(0.6, 1.0, full);
        return vec4f(mix(tint, vec3f(1.0), 0.35 * (1.0 - r)), a * (1.0 - smoothstep(0.96, 1.0, r)));
    }
    if kind == 3 {
        // A shadow that grows until the stone is down.
        let dark = smoothstep(lit + 0.02, lit - 0.16, r);
        let edge = exp(-abs(r - lit) * 20.0) * smoothstep(0.0, 0.15, lit);
        let ring = exp(-abs(r - 0.945) * 30.0) * (0.85 + 0.15 * sin(t * 9.0));
        let ember = clamp(edge * 0.8 + ring, 0.0, 1.0);
        return vec4f(tint * ember * 1.25, max(dark * 0.82, ember) * (1.0 - smoothstep(0.985, 1.0, r)));
    }
    if kind >= 5 {
        return eyeLight(kind == 6, p, lit, t, tint, pixel);
    }
    // The top of an obelisk, on its side: broken stone below, gold above.
    let c = cos(0.62);
    let s = sin(0.62);
    let q = vec2f(p.x * c - p.y * s, p.x * s + p.y * c);
    let rough = 0.05 * (valueNoise2(q * 7.0) - 0.5);
    let up = clamp((q.y + 0.86) / 1.72, 0.0, 1.0); // 0 at the break, 1 at the point
    let cap = 0.56;
    let wide = select(0.66 - 0.20 * up, 0.55 * (1.0 - (up - cap) / (1.0 - cap)), up > cap);
    let torn = -0.80 + 0.16 * valueNoise2(vec2f(q.x * 6.0, 3.0));
    let d = max(abs(q.x) + rough - wide, max(torn - q.y, q.y - 0.86));
    let a = 1.0 - smoothstep(-px, px * 0.5, d);
    // Two faces meet at an edge that catches the light, as they did upright.
    let ridge = q.x - 0.16 * (1.0 - up);
    let sun = mix(1.0, 0.50, smoothstep(-px, px, ridge));
    let grain = 0.60 + 0.8 * fbm2(q * 6.0);
    var rgb = vec3f(0.245, 0.165, 0.150) * grain * sun;
    if up > cap { rgb = tint * vec3f(0.95, 0.74, 0.46) * grain * sun; }
    rgb *= 1.0 - 0.55 * exp(-abs(up - cap - 0.02) * 60.0);
    for (var i = 0; i < 2; i++) {
        let cut = rune(vec2f(q.x + 0.18, q.y + 0.52 - 0.40 * f32(i)) / 0.17, f32(i) * 0.37 + 0.21) * 0.17;
        rgb += vec3f(0.62, 0.06, 0.03) * smoothstep(0.030 + px, 0.018, cut) * step(up, cap - 0.03);
    }
    rgb += vec3f(0.34, 0.20, 0.12) * exp(-abs(ridge) * 42.0);
    rgb += vec3f(0.80, 0.12, 0.05) * exp(-(q.y - torn) * 14.0); // still hot at the break
    let dust = 0.55 * smoothstep(1.0, 0.55, r) * (1.0 - a);
    return vec4f(mix(vec3f(0.0), rgb, a), max(a, dust));
}

@vertex
fn vs(in: VSIn) -> VSOut {
    var corners = array<vec2f, 6>(
        vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1),
        vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1)
    );
    let local = corners[in.vi];

    let scale = in.posSize.zw * 1.1;
    let angle = in.rotShape.x;
    let rot = mat2x2f(cos(angle), -sin(angle), sin(angle), cos(angle));
    let rotated = rot * (local * scale);

    let world = in.posSize.xy + rotated;
    // Sprites sit on the z = 0 plane; the pass never tests or writes depth
    // (2D layering by draw order), so whatever depth the view yields is inert.
    let clip = u.viewProj * vec4f(world, 0.0, 1.0);

    var out: VSOut;
    out.position = clip;
    out.local = local;
    out.color = in.color;
    out.shape = in.rotShape.y;
    out.layer = in.rotShape.z;
    return out;
}

// The reticle: four claws that close on what it marks, along one thin line.
// The code calls it a ring, and its colour says what it means.
fn talons(p: vec2f, px: f32) -> f32 {
    let r = length(p);
    let s = clamp((fract(atan2(p.y, p.x) * 0.6366) - 0.06) / 0.80, 0.0, 1.0);
    // Thick near the root, drawn out to a point that hooks inward.
    let body = smoothstep(0.0, 0.16, s) * pow(1.0 - s, 0.75);
    let thorn = max(0.0, 1.0 - abs(s - 0.30) * 11.0) * 0.09;
    let mid = 0.90 - 0.13 * s * s * s;
    let off = r - mid;
    let edge = select(off, -off - thorn, off < 0.0) - 0.062 * body;
    let ends = step(0.001, s) * step(s, 0.999);
    let claw = (1.0 - smoothstep(-px * 0.5, px * 0.5, edge)) * ends;
    let glow = 0.22 * exp(-max(edge, 0.0) * 26.0) * body;
    let line = 0.20 * (1.0 - smoothstep(0.0, px, abs(r - 0.90)));
    return max(claw * (0.75 + 0.6 * body), max(glow, line)) * (1.0 - smoothstep(0.96, 1.0, r));
}

// A bar with round ends, one pixel of dark rim, and a lit upper edge. Sizes come
// from the quad's own pixels, so the ends stay round however long the bar is.
fn gauge(p: vec2f, full: f32, tint: vec3f, pixel: vec2f) -> vec4f {
    let half = 1.0 / max(pixel, vec2f(0.0001));
    let q = p * half;
    let d = length(vec2f(max(abs(q.x) - half.x + half.y, 0.0), q.y)) - half.y;
    let inside = clamp(0.5 - d, 0.0, 1.0);
    let core = clamp(-0.5 - d, 0.0, 1.0);
    let lit = core * clamp((full * 2.0 - 1.0 - p.x) * half.x + 0.5, 0.0, 1.0);
    let fill = tint * (1.0 - 0.28 * smoothstep(-0.4, 0.9, p.y));
    let rgb = mix(tint * 0.1 + vec3f(0.01, 0.02, 0.03), fill, lit);
    return vec4f(rgb, inside * mix(0.78, 1.0, lit));
}

@fragment
fn fs(in: VSOut) -> @location(0) vec4f {
    var alpha = in.color.a;
    let d = length(in.local);
    let pixel = vec2f(fwidth(in.local.x), fwidth(in.local.y));
    let px = pixel.x + pixel.y;

    // Sample the sprite atlas in uniform control flow. WGSL forbids textureSample
    // inside branches that depend on a non-uniform value (in.shape), so hoist it
    // here; only the sprite branch below actually consumes the result.
    // local.y = +1 is the quad's bottom on screen (the vertex stage negates
    // clip.y), so v tracks local.y directly — flipping it hangs the silhouette
    // upside down.
    let tex_coord = vec2f((in.local.x + 1.0) / 2.0, (in.local.y + 1.0) / 2.0);
    let layer_idx = u32(clamp(round(in.layer), 0.0, LAYER_MAX));
    let texColor = textureSample(t_array, s_sampler, tex_coord, layer_idx);

    // Which way the light comes from, in the frame of the quad.
    let light = normalize(-0.74 * dpdx(in.local) - 0.67 * dpdy(in.local));

    if in.shape > 26.5 {
        let fire = wheelFire(in.local, u.time);
        if fire.a < 0.01 { discard; }
        return vec4f(fire.rgb, fire.a * in.color.a);
    } else if in.shape > 25.5 {
        let rib = ribBone(in.local, in.color, in.layer, light, px);
        if rib.a < 0.004 { discard; }
        return rib;
    } else if in.shape > 24.5 {
        let kind = i32(floor(in.layer));
        let share = fract(in.layer);
        var lit = vec4f(0.0);
        switch kind {
            case 7: { lit = openEdge(in.local, share, in.color.rgb, u.time); }
            case 8: { lit = openRing(in.local, in.color.rg, share * 1024.0, px); }
            case 9: { lit = floorFire(in.local, share, u.time, in.color.rgb, px); }
            case 10: { lit = vec4f(in.color.rgb, mix(0.45, 0.88, share)); } // behind a rock
            case 11: { lit = swimRow(in.local, share, u.time, in.color.rgb, pixel); }
            case 12, 14: { lit = scentLine(in.local, share, u.time, in.color.rgb, pixel, kind == 14); }
            case 13, 15: { lit = smokingAngle(in.local, share, u.time, in.color.rgb, kind == 15); }
            case 17, 19: { lit = folded(in.local, share, u.time, in.color.rgb); }
            case 20: { lit = feedCord(in.local, share, u.time, in.color.rgb, pixel); }
            case 16: { lit = songRings(in.local, share, in.color.rgb, pixel); }
            default: { lit = floorSign(kind, in.local, share, u.time, in.color.rgb, pixel); }
        }
        if lit.a < 0.004 { discard; }
        return vec4f(lit.rgb, lit.a * in.color.a);
    } else if in.shape > 23.5 {
        let gift = growth(in.local, floor(in.layer), fract(in.layer), in.color.rgb, px);
        if gift.a < 0.004 { discard; }
        return vec4f(gift.rgb, gift.a * in.color.a);
    } else if in.shape > 22.5 {
        let kind = floor(in.layer / 8.0);
        let shot = dart(i32(kind), in.local, pixel.y / pixel.x, floor(in.layer) - kind * 8.0,
            u.time + fract(in.layer) * 6.28, in.color.rgb, pixel.y);
        if shot.a < 0.01 { discard; }
        return vec4f(shot.rgb, shot.a * in.color.a);
    } else if in.shape > 21.5 {
        let hit = blast(i32(in.layer / 32.0), in.local, floor(in.layer) % 32.0, fract(in.layer), in.color.rgb, px);
        if hit.a < 0.01 { discard; }
        return vec4f(hit.rgb, hit.a * in.color.a);
    } else if in.shape > 20.5 {
        let bar = gauge(in.local, in.layer, in.color.rgb, pixel);
        return vec4f(bar.rgb, bar.a * in.color.a);
    } else if in.shape > 19.5 {
        let rite = seal(in.local, in.layer, u.time, in.color.rgb, px);
        if rite.a < 0.004 { discard; }
        return vec4f(rite.rgb, rite.a * in.color.a);
    } else if in.shape > 18.5 {
        let beam = pulsar(in.local, u.time, in.layer, in.color.rgb, px);
        if beam.a < 0.004 { discard; }
        return vec4f(beam.rgb, beam.a * in.color.a);
    } else if in.shape > 17.5 {
        let gate = elderGate(in.local, u.time, in.layer, in.color.rgb, px);
        if gate.a < 0.004 { discard; }
        return vec4f(gate.rgb, gate.a * in.color.a);
    } else if in.shape > 16.5 {
        let star = deadStar(in.local, u.time, in.layer, in.color.rgb, px);
        if star.a < 0.004 { discard; }
        return vec4f(star.rgb, star.a * in.color.a);
    } else if in.shape > 15.5 {
        let kind = i32(floor(in.layer));
        var lit: vec4f;
        if kind == 5 { lit = castSign(in.local, fract(in.layer), in.color.rgb, px); }
        else if kind == 1 { lit = healPad(in.local, u.time, in.color.rgb, px); }
        else { lit = ward(kind, fract(in.layer), in.local, u.time, in.color.rgb, px); }
        if lit.a < 0.004 { discard; }
        return vec4f(lit.rgb, lit.a * in.color.a);
    } else if in.shape > 14.5 {
        if in.layer >= 5.0 {
            var page: vec4f;
            if in.layer >= 6.0 { page = sunken(in.local, u.time, fract(in.layer), px); }
            else { page = crystal(in.local, u.time, fract(in.layer), px); }
            if page.a < 0.01 { discard; }
            return vec4f(page.rgb * in.color.rgb, page.a * in.color.a);
        }
        if in.layer >= 2.0 {
            let lit = halo(in.local, u.time, in.layer - 1.0);
            return vec4f(lit.rgb * in.color.rgb, lit.a * in.color.a);
        }
        if in.layer >= 1.0 {
            // Bare lamplight: the same page, too small to carry any writing.
            let smoke = 0.55 + 0.9 * fbm2(in.local * 2.2 + vec2f(in.layer * 7.0, u.time * 0.12));
            let fade = exp(-d * d * 3.6) * (1.0 - smoothstep(0.65, 1.0, d));
            return vec4f(in.color.rgb, clamp(fade * smoke, 0.0, 1.0) * in.color.a);
        }
        let page = sigil(in.local, u.time, fract(in.layer), px);
        if page.a < 0.01 { discard; }
        return vec4f(page.rgb * in.color.rgb, page.a * in.color.a);
    } else if in.shape > 13.5 {
        let mine = urchin(in.local, u.time + fract(in.layer) * 6.28, floor(in.layer), in.color.rgb, px);
        if mine.a < 0.02 { discard; }
        return vec4f(mine.rgb, mine.a * in.color.a);
    } else if in.shape > 12.5 {
        let gift = relic(i32(floor(in.layer)), in.local, u.time + fract(in.layer) * 6.28, in.color.rgb, px);
        if gift.a < 0.02 { discard; }
        return vec4f(gift.rgb, gift.a * in.color.a);
    } else if in.shape > 11.5 {
        let splash = ichor(in.local, floor(in.layer), fract(in.layer), in.color.rgb, px);
        if splash.a < 0.02 { discard; }
        return vec4f(splash.rgb, splash.a * in.color.a);
    } else if in.shape > 10.5 {
        let shot = shadeShot(i32(floor(in.layer)), in.local, u.time + fract(in.layer) * 6.28, in.color.rgb, px);
        if shot.a < 0.02 { discard; }
        return vec4f(shot.rgb, shot.a * in.color.a);
    } else if in.shape > 9.5 {
        // Sprite silhouette: alpha mask from texture, color purely from instance tint
        if texColor.a < 0.15 { discard; }
        return vec4f(in.color.rgb * 1.25, texColor.a * in.color.a);
    } else if in.shape > 8.5 {
        let gate = portal(in.local * 1.52, u.time, select(-1.0, 1.0, in.layer >= 0.0), in.color.rgb, px * 1.52);
        if gate.a < 0.02 { discard; }
        return vec4f(gate.rgb, gate.a * in.color.a);
    } else if in.shape > 7.5 {
        // Plasma bolt: an elongated energy streak. The quad is scaled thin +
        // long and rotated to the bullet's heading, so local.x is the width and
        // local.y runs along travel. A hot white spine down the center melts
        // into a team-colored glow across the width, and both tips taper so the
        // bolt reads as a lozenge of light rather than a hard rod.
        let ax = abs(in.local.x);          // across the width
        let ay = abs(in.local.y);          // along the length
        let glow = 1.0 - smoothstep(0.0, 1.0, ax);      // soft team halo
        let core = 1.0 - smoothstep(0.0, 0.42, ax);     // tight bright spine
        let taper = 1.0 - smoothstep(0.5, 1.0, ay);     // round off both tips
        let body = glow * taper;
        if body < 0.02 { discard; }
        let hot = pow(core * taper, 1.5);               // white-hot near center
        let rgb = mix(in.color.rgb * 1.4, vec3f(1.0), hot);
        return vec4f(rgb, clamp(body, 0.0, 1.0) * in.color.a);
    } else if in.shape > 6.5 {
        // Neon soundwave pad: concentric rings whose radius ripples like an
        // oscilloscope trace. in.layer carries a per-pad collision drift [0..1].
        let theta = atan2(in.local.y, in.local.x);
        let t = u.time;
        let drift = in.layer;
        let wave = (0.038 + 0.035 * drift) * sin(theta * 6.0 + t * 1.8)
             + 0.020 * sin(theta * 11.0 - t * 1.2)
             + 0.014 * sin(theta * 3.0 + t * 0.8 + drift * 6.28);
        var glow = 0.0;
        for (var i = 0; i < 3; i++) {
            let r = 0.42 + f32(i) * 0.22 + wave * (1.0 + f32(i) * 0.6);
            let dist = abs(d - r);
            let thickness = 0.05 + 0.025 * drift;
            // Wider, softer falloff for a gentler neon bloom.
            glow += (1.0 - smoothstep(0.0, thickness, dist)) * 0.8;
        }
        if glow < 0.02 { discard; }
        let neon = in.color.rgb * (1.2 + drift * 0.5);
        return vec4f(neon, clamp(glow, 0.0, 1.0) * in.color.a);
    } else if in.shape > 5.5 {
        // Laser Beam capsule: thin glowing vertical strip
        if abs(in.local.x) > 0.18 { discard; }
        alpha *= (1.0 - smoothstep(0.0, 0.18, abs(in.local.x))) * (1.0 - abs(in.local.y));
        return vec4f(in.color.rgb, alpha);
    } else if in.shape > 2.5 {
        // SpaceRage Sprite texture sample! Transparent sprite pixels discard so no
        // colored disc bleeds out from behind the ship/explosion/exhaust art.
        if texColor.a < 0.15 { discard; }
        // Boost brightness slightly to make them glow with neon grid environment
        return vec4f(texColor.rgb * 1.35, texColor.a * in.color.a);
    } else if in.shape > 1.5 {
        // The layer turns the claws inside a quad that lies flat on the floor.
        let c = cos(in.layer);
        let s = sin(in.layer);
        let mark = talons(vec2f(c * in.local.x - s * in.local.y, s * in.local.x + c * in.local.y), px);
        if mark < 0.004 { discard; }
        alpha *= mark;
    } else if in.shape > 0.5 {
        // Solid circle
        if d > 1.0 { discard; }
        alpha *= 1.0 - smoothstep(0.7, 1.0, d);
    }
    return vec4f(in.color.rgb, alpha);
}
