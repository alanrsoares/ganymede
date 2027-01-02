// The team bases and the center pad (hull/stations.ts). A core lights its own
// body from the inside: a base has a living eye, the pad has a star. The
// instance color is the team, or the resource the pad gives now.

struct VSIn {
    @location(0) inst_loc: vec4f,  // [cx, cy, radius(px), form (center pad)]
    @location(1) inst_rot: vec4f,  // [rx, ry, rz] angles; w: 0 asleep, 1 awake, 2 closed on a ship
    @location(2) inst_col: vec4f,  // [r, g, b, damage 0..1]
    @location(6) pos: vec3f,       // mesh vertex (fixed loc, see mesh-pass.ts)
    @location(7) nrm: vec3f,
    @location(8) vcol: vec3f,      // palette color; components > 1 = emissive
    @location(9) root: vec4f,      // [pivot x, pivot y, reach, _]
    @location(10) play: vec4f,     // [phase, or 1 + when this plate breaks; swing; how far it grips; MORPHS]
}

struct VSOut {
    @builtin(position) position: vec4f,
    @location(0) normal: vec3f,
    @location(1) color: vec4f,
    @location(2) localPos: vec3f,
    @location(3) vcol: vec3f,
    @location(4) turned: vec3f, // localPos as it lies on the screen
    @location(5) hurt: f32,     // how near this plate is to breaking off
    @location(6) @interpolate(flat) form: vec4f, // [globes, eye, stone, how hard it is changing]
    @location(7) @interpolate(flat) wake: vec2f, // [awake, closed], 0..1 each
}

// The center pad has one form per resource, in the order of CENTER_PAD_PHASES,
// and `form` runs through them: 1.25 is the eye a quarter of the way to the stone.
fn formOf(form: f32) -> vec4f {
    let k = smoothstep(0.0, 1.0, fract(form));
    let at = u32(form) % 3u;
    var w = vec4f(0.0, 0.0, 0.0, 4.0 * k * (1.0 - k));
    w[at] = 1.0 - k;
    w[(at + 1u) % 3u] += k;
    return w;
}

/** How far a clasp has turned, in shares of its grip: back to let a ship in, and
 * forward over it. */
fn claspTurn(wake: vec2f) -> f32 {
    return mix(-0.5 * wake.x, 1.0, wake.y);
}

/** Where a part of the pad goes in each form. */
fn morph(q: vec3f, in: VSIn, w: vec4f, wake: vec2f) -> vec3f {
    if (in.vcol.r > 2.4) {
        // The orb is a cut octahedron, so it can fold flat into the stone.
        let r = length(q);
        let gem = q / max(abs(q.x) + abs(q.y) + abs(q.z), 0.001) * r * 1.12;
        let beat = 1.0 + 0.07 * pow(0.5 + 0.5 * sin(u.time * 5.2), 3.0);
        let boil = 1.06 + 0.12 * (noise3(q * 9.0 + vec3f(0.0, 0.0, u.time * 1.6)) - 0.35);
        return q * (0.92 * beat * w.x + boil * w.y) + gem * w.z;
    }
    let arm = q.xy - in.root.xy;
    var p = q;
    if (in.play.w > 1.5) { // stones: seeds, sparks, then a wall of shards
        p = vec3f(in.root.xy + arm * dot(w.xyz, vec3f(0.7, 1.0, 2.5)), q.z);
    } else if (in.play.w > 0.5) { // tusks: open petals, a tight grip, a ring
        let th = in.root.z * (dot(w.xyz, vec3f(-0.62, 0.55, 0.0)) + 0.35 * claspTurn(wake));
        let c = cos(th); let s = sin(th);
        p = vec3f(in.root.xy + mat2x2f(c, -s, s, c) * arm, q.z);
    }
    let reach = dot(w.xyz, vec3f(0.86, 0.94, 1.0)) - 0.10 * w.w;
    return vec3f(p.xy * reach, p.z);
}

fn wakeOf(w: f32) -> vec2f {
    return vec2f(smoothstep(0.0, 1.0, w), smoothstep(0.0, 1.0, w - 1.0));
}

const PLATES = 8.0; // BASE_PLATES in hull/stations.ts

@vertex
fn vsRigged(in: VSIn) -> VSOut {
    let damage = clamp(in.inst_col.a, 0.0, 1.0);
    var p = in.pos;
    var n = in.nrm;
    let arm = p.xy - in.root.xy;
    var hurt = 0.0;
    let wake = wakeOf(in.inst_rot.w);
    if (in.play.y > 0.0) {
        // A claw flexes from its root, and clenches as the base is hurt.
        let bends = select(in.root.z, 1.0, in.play.w > 2.5);
        let th = in.root.z * (in.play.y * sin(u.time * 1.3 + in.play.x) + 0.35 * damage)
               + bends * in.play.z * claspTurn(wake);
        let c = cos(th); let s = sin(th);
        let m = mat2x2f(c, -s, s, c);
        p = vec3f(in.root.xy + m * arm, p.z);
        n = vec3f(m * n.xy, n.z);
    } else if (in.play.x >= 1.0) {
        // Armor: each plate takes its share of the damage, comes loose, is gone.
        hurt = clamp(damage * PLATES - (in.play.x - 1.0), 0.0, 1.0);
        let away = normalize(in.root.xy);
        let shake = hurt * 0.02 * sin(u.time * 31.0 + in.play.x * 9.0);
        p = vec3f(in.root.xy + arm + away * (hurt * 0.1 + shake), p.z + hurt * 0.08)
          * step(hurt, 0.999);
    }

    let form = formOf(in.inst_loc.w);
    if (in.inst_loc.w > 0.0) { p = morph(p, in, form, wake); }

    let R = rotMat(in.inst_rot.xyz);
    let turned = R * p;
    var world = vec3f(in.inst_loc.xy, 0.0) + turned * in.inst_loc.z;
    // All but the clasps go down under a ship that comes in to rest. Nothing rests
    // on the star of the center pad.
    if (in.play.w < 2.5 && in.inst_loc.w == 0.0) { world.z -= 1.2 * in.inst_loc.z * wake.x; }
    var clip = u.viewProj * vec4f(world, 1.0);
    clip.z = clamp(clip.z, 0.0, clip.w);

    var out: VSOut;
    out.position = clip;
    out.normal = R * n;
    out.color = vec4f(in.inst_col.rgb, damage);
    out.localPos = in.pos;
    out.form = form;
    out.vcol = in.vcol;
    out.turned = turned;
    out.hurt = hurt;
    out.wake = wake;
    return out;
}

fn hash3(p: vec3f) -> f32 {
    var q = fract(p * vec3f(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}

fn noise3(p: vec3f) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let k = f * f * (3.0 - 2.0 * f);
    let a = mix(mix(hash3(i), hash3(i + vec3f(1, 0, 0)), k.x),
                mix(hash3(i + vec3f(0, 1, 0)), hash3(i + vec3f(1, 1, 0)), k.x), k.y);
    let b = mix(mix(hash3(i + vec3f(0, 0, 1)), hash3(i + vec3f(1, 0, 1)), k.x),
                mix(hash3(i + vec3f(0, 1, 1)), hash3(i + vec3f(1, 1, 1)), k.x), k.y);
    return mix(a, b, k.z);
}

/** The eye of a base: a burning iris round a slit that never stops looking. */
fn eyeCore(q: vec2f, facing: f32, tint: vec3f, damage: f32) -> vec3f {
    // It looks about in jumps, not in a drift.
    let beat = floor(u.time * 0.7);
    let look = vec2f(hash3(vec3f(beat, 3.0, 1.0)), hash3(vec3f(beat, 8.0, 5.0))) - 0.5;
    let p = q - look * 0.3;
    let r = length(p);
    let a = atan2(p.y, p.x);
    let fibre = noise3(vec3f(a * 5.0, r * 3.0 - u.time * 0.5, 2.0));
    let iris = exp(-r * r * 1.7) * (0.75 + 0.7 * fibre);
    let hot = mix(tint, vec3f(1.0), 0.7);
    var col = tint * (0.22 + 1.05 * iris) + hot * exp(-r * r * 7.0) * 0.9;
    // The pupil is a black flame: this is the eye of the elder sign that the
    // base stands on (overlay.wgsl `ward`).
    let up = clamp(0.5 - p.y * 0.66, 0.0, 1.0);
    let lick = (noise3(vec3f(p.y * 3.0 + u.time * 2.6, 5.0, u.time * 0.6)) - 0.5) * 0.7 * up * up;
    let gape = 0.27 * smoothstep(0.0, 0.16, up) * pow(1.0 - up, 1.3) * 1.5 * (1.0 - 0.4 * damage);
    let slit = abs(p.x + lick) - gape;
    col = mix(vec3f(0.01, 0.008, 0.02), col, smoothstep(0.0, 0.07, slit));
    // Lids, so it is an eye at any size and not a lamp.
    let lid = abs(q.y) - 0.74 * (1.0 - q.x * q.x * 0.92);
    let skin = vec3f(0.07, 0.05, 0.09) * (0.5 + 0.9 * facing) + tint * 0.10;
    col = mix(col * (1.0 - 0.55 * smoothstep(-0.22, 0.0, lid)), skin, smoothstep(-0.02, 0.04, lid));
    // A wet edge, and a flicker once the base is nearly gone.
    col += hot * pow(1.0 - facing, 2.0) * 0.5;
    return col * mix(1.0, 0.55 + 0.45 * sin(u.time * 21.0), damage * damage);
}

/** The gate and the key: a cluster of iridescent globes, always moving. Alpha is
 * 0 between them. */
fn globesCore(q: vec2f, tint: vec3f) -> vec4f {
    var best = vec4f(0.0);
    var top = -9.0;
    for (var i = 0; i < 9; i++) {
        let k = f32(i);
        let a = k * 2.4 + u.time * (0.35 + 0.06 * k) * select(-1.0, 1.0, i % 2 == 0);
        let far = select(0.215 + 0.03 * sin(u.time * 0.9 + k * 1.7), 0.05, i == 0);
        let R = select(0.115 + 0.022 * sin(k * 2.1 + u.time * 1.3), 0.19, i == 0);
        let d = q - vec2f(cos(a), sin(a)) * far;
        let h = R * R - dot(d, d);
        let z = sqrt(max(h, 0.0)) + 0.05 * sin(k * 1.9);
        if (h < 0.0 || z < top) { continue; }
        top = z;
        let n = vec3f(d / R, sqrt(h) / R);
        let film = 0.5 + 0.5 * cos(6.2832 * (n.z * 0.9 + k * 0.21 + u.time * 0.07 + vec3f(0.0, 0.33, 0.67)));
        let rim = pow(1.0 - n.z, 1.6);
        let glint = pow(max(dot(n, normalize(vec3f(-0.42, -0.52, 0.8))), 0.0), 34.0);
        best = vec4f(tint * (0.16 + 0.55 * n.z * n.z) + mix(film, tint, 0.45) * rim * 1.1
             + vec3f(0.95, 1.0, 0.75) * exp(-dot(d, d) / (R * R) * 6.0) * 0.55 + glint, 1.0);
    }
    return best;
}

/** The three-lobed burning eye: cells of fire round a pupil of three lobes. */
fn burningEye(p: vec3f, facing: f32, tint: vec3f) -> vec3f {
    let t = u.time * 0.22;
    let warp = vec3f(noise3(p * 6.0 + t), noise3(p * 6.0 - t + 7.0), 0.0) - 0.5;
    let cell = noise3(p * 13.0 + warp * 3.0 + vec3f(0.0, 0.0, t * 2.0));
    let fine = noise3(p * 30.0 + warp * 5.0 - vec3f(0.0, 0.0, t * 5.0));
    let heat = clamp(cell * 0.8 + fine * 0.35, 0.0, 1.0);
    var col = mix(vec3f(0.62, 0.13, 0.02), vec3f(1.0, 0.56, 0.12), smoothstep(0.2, 0.55, heat));
    col = mix(col, vec3f(1.0, 0.93, 0.68), smoothstep(0.52, 0.85, heat));
    let limb = pow(1.0 - facing, 1.6);
    col = col * (0.72 + 0.5 * facing) + mix(tint, vec3f(1.0), 0.25) * limb * 1.1;

    let r = length(p.xy) + 0.02 * warp.x;
    let lobe = 0.055 + 0.135 * pow(0.5 + 0.5 * cos(atan2(p.y, p.x) * 3.0 + 1.5708), 0.8);
    let gape = lobe * (0.94 + 0.10 * sin(u.time * 1.7));
    col = mix(col, vec3f(1.0, 0.22, 0.03) * 1.1, 1.0 - smoothstep(gape, gape + 0.05, r));
    return mix(col, vec3f(0.035, 0.004, 0.0), 1.0 - smoothstep(gape - 0.022, gape, r));
}

/** The shining trapezohedron: a nearly black stone, bright edges, thin veins,
 * and something far away that turns inside. */
fn stoneCore(p: vec3f, tint: vec3f) -> vec3f {
    let face = normalize(sign(p) + vec3f(0.0001));
    let glint = pow(max(dot(face, normalize(vec3f(-0.42, -0.52, 0.74))), 0.0), 2.0);
    let edge = 1.0 - smoothstep(0.0, 0.03, min(abs(p.x), abs(p.y)));
    let vein = 1.0 - smoothstep(0.0, 0.07, abs(noise3(p * 14.0 + 3.0) - 0.5));
    let deep = noise3(p * 6.0 + vec3f(u.time * 0.5, 0.0, u.time * 0.3));
    let far = exp(-dot(p.xy, p.xy) * 26.0) * (0.6 + 0.4 * sin(u.time * 1.9));
    return tint * (0.10 + 0.42 * glint + 0.5 * deep * deep) + tint * vein * 0.28
         + vec3f(0.8, 0.95, 1.0) * (edge * 0.85 + far * 0.8);
}

/** The heart of the pad, in the form it has now. It flares as it changes.
 * Alpha is 0 where the globes leave a gap. */
fn padCore(in: VSOut, facing: f32, tint: vec3f) -> vec4f {
    let p = in.localPos;
    let w = in.form;
    let globes = globesCore(p.xy, tint);
    let rgb = globes.rgb * w.x + burningEye(p, facing, tint) * w.y + stoneCore(p, tint) * w.z
            + vec3f(1.0, 0.95, 0.85) * w.w * 0.7;
    return vec4f(rgb, max(globes.a, step(w.x, 0.6)));
}

@fragment
fn fs(in: VSOut) -> @location(0) vec4f {
    let N = normalize(in.normal);
    let facing = max(N.z, 0.0);
    let tint = in.color.rgb;
    let damage = in.color.a;

    if (in.vcol.r > 2.4) {
        let core = padCore(in, facing, tint);
        if (core.a < 0.5) { discard; }
        return vec4f(core.rgb, 1.0);
    }
    if (in.vcol.b > 2.0) { return vec4f(eyeCore(in.turned.xy / 0.39, facing, tint, damage), 1.0); }
    let ember = vec3f(1.0, 0.36, 0.08);
    if (in.vcol.g > 2.0) { // a lamp, which goes out as its plate comes loose
        // It burns up as a ship comes in, and beats while it holds one.
        let beat = in.wake.y * 0.35 * sin(u.time * 7.0 + in.turned.x * 4.0);
        let glow = mix(tint, vec3f(1.0), 0.45 * facing * facing) * (1.05 + 0.75 * in.wake.x + beat);
        return vec4f(mix(glow, ember * (0.4 + 0.6 * step(0.3, fract(u.time * 6.0))), in.hurt), 1.0);
    }

    // Worn bone and shell: large blotches, fine grain, dark in the pits.
    let grain = noise3(in.localPos * 9.0) * 0.6 + noise3(in.localPos * 26.0) * 0.4;
    let pit = smoothstep(0.2, 0.5, grain);
    var albedo = in.vcol * mix(vec3f(1.0), tint, 0.22) * (0.55 + 0.6 * grain) * (0.6 + 0.4 * pit);

    let L = normalize(vec3f(-0.42, -0.52, 0.74)); // same key light as the hulls
    let key = max(dot(N, L), 0.0);
    let spec = pow(max(dot(N, normalize(L + vec3f(0.0, 0.0, 1.0))), 0.0), 30.0) * 0.35 * pit;
    let rim = pow(1.0 - facing, 3.0) * 0.3;

    // The core lights its own body from the inside.
    let back = vec3f(0.0, 0.0, 0.35) - in.turned;
    let far = length(back);
    let inner = max(dot(N, back / far) + 0.25, 0.0) / (0.35 + 2.6 * far * far);
    var rgb = albedo * (0.2 + 0.95 * key) + spec + tint * rim
            + (albedo + 0.08) * tint * inner * 1.25 * (1.0 - 0.6 * damage);

    // Cracks open as the armor takes its share of the damage.
    let crack = 1.0 - smoothstep(0.0, 0.05 + 0.07 * in.hurt, abs(noise3(in.localPos * 7.0 + 4.0) - 0.5));
    let torn = max(in.hurt, damage * 0.5);
    rgb = mix(rgb, rgb * 0.55, torn);
    rgb += ember * crack * torn * 1.3;
    return vec4f(rgb, 1.0);
}
