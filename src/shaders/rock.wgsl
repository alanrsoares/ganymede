// 3D asteroid mesh pass. Rocks are instanced lumps positioned in screen pixels
// (orthographic, so they stay pinned to their 2D grid spot) but carry real depth
// and lit normals. Shares the frame uniform layout with the sprite/bg passes:
// resolution in .xy, time in .z, and a depth-compression scale in .w.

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
    @location(0) inst_loc: vec4f,  // [cx, cy, radius(px), _]
    @location(1) inst_rot: vec4f,  // [rx, ry, rz] tumble angles, what it is made of
    @location(2) inst_col: vec4f,  // rock base color
    @location(6) pos: vec3f,       // mesh vertex (fixed loc, see mesh-pass.ts)
    @location(7) nrm: vec3f,       // flat face normal
}

struct VSOut {
    @builtin(position) position: vec4f,
    @location(0) normal: vec3f,
    @location(1) color: vec4f,
    @location(2) localPos: vec3f,
    @location(3) @interpolate(flat) stuff: f32,
}

// Compose Rz * Ry * Rx from a vector of angles.
fn rotMat(a: vec3f) -> mat3x3f {
    let cx = cos(a.x); let sx = sin(a.x);
    let cy = cos(a.y); let sy = sin(a.y);
    let cz = cos(a.z); let sz = sin(a.z);
    let rx = mat3x3f(1, 0, 0, 0, cx, sx, 0, -sx, cx);
    let ry = mat3x3f(cy, 0, -sy, 0, 1, 0, sy, 0, cy);
    let rz = mat3x3f(cz, sz, 0, -sz, cz, 0, 0, 0, 1);
    return rz * ry * rx;
}

@vertex
fn vs(in: VSIn) -> VSOut {
    let R = rotMat(in.inst_rot.xyz);
    let p = R * (in.pos * in.inst_loc.z);   // scale to pixel radius, then tumble
    let n = R * in.nrm;

    let wx = in.inst_loc.x + p.x;
    let wy = in.inst_loc.y + p.y;
    let wz = p.z;                            // + toward viewer

    var clip = u.viewProj * vec4f(wx, wy, wz, 1.0);

    // Keep the near/far guard the hardcoded transform had.

    clip.z = clamp(clip.z, 0.0, clip.w);

    var out: VSOut;
    out.position = clip;
    out.normal = n;
    out.color = in.inst_col;
    out.localPos = in.pos;
    out.stuff = in.inst_rot.w;
    return out;
}

// --- cheap 3D value noise (hash from Dave Hoskins' hash13) ---
fn hash13(p3in: vec3f) -> f32 {
    var p3 = fract(p3in * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
}

fn noise3(x: vec3f) -> f32 {
    let i = floor(x);
    let f = fract(x);
    let u2 = f * f * (3.0 - 2.0 * f);
    let n000 = hash13(i + vec3f(0.0, 0.0, 0.0));
    let n100 = hash13(i + vec3f(1.0, 0.0, 0.0));
    let n010 = hash13(i + vec3f(0.0, 1.0, 0.0));
    let n110 = hash13(i + vec3f(1.0, 1.0, 0.0));
    let n001 = hash13(i + vec3f(0.0, 0.0, 1.0));
    let n101 = hash13(i + vec3f(1.0, 0.0, 1.0));
    let n011 = hash13(i + vec3f(0.0, 1.0, 1.0));
    let n111 = hash13(i + vec3f(1.0, 1.0, 1.0));
    let nx00 = mix(n000, n100, u2.x);
    let nx10 = mix(n010, n110, u2.x);
    let nx01 = mix(n001, n101, u2.x);
    let nx11 = mix(n011, n111, u2.x);
    return mix(mix(nx00, nx10, u2.y), mix(nx01, nx11, u2.y), u2.z);
}

// Height of the surface at a mesh point: broad lumps, then round pits worn or
// eaten into them.
fn relief(p: vec3f) -> f32 {
    let pit = smoothstep(0.62, 0.30, noise3(p * 3.4 + 7.3));
    return noise3(p * 2.1) * 0.9 + noise3(p * 9.0) * 0.22 - (1.0 - pit) * 0.34;
}

// The rock of a belt belongs to its stage: `stuff` is that of `beltRock` in
// overlay/hazards.ts. rgb is its colour, and a is how much it shines by itself.
fn madeOf(stuff: f32, base: vec3f, plain: vec3f, p: vec3f, h: f32) -> vec4f {
    if stuff < 0.5 { return vec4f(plain, 0.0); }
    if stuff < 1.5 {
        // Stone of a graveyard: bones that stick out of dark earth.
        let bone = smoothstep(0.60, 0.68, noise3(vec3f(p.x * 1.6, p.y * 5.5, p.z * 1.6) + 4.0));
        return vec4f(mix(plain * 0.80, vec3f(0.95, 0.86, 0.68), bone), 0.04 * bone);
    }
    if stuff < 2.5 {
        // Ice: clear and deep, with white cracks through it.
        let crack = pow(1.0 - abs(noise3(p * 2.7) * 2.0 - 1.0), 14.0);
        let deep = mix(base * vec3f(0.42, 0.62, 0.78), base * 1.15, smoothstep(0.1, 0.8, h));
        return vec4f(mix(deep, vec3f(0.92, 1.0, 1.0), crack * 0.8), 0.16 + 0.3 * crack);
    }
    // What was flesh: pale stone in folds, with dark blood still in them.
    let fold = 0.5 + 0.5 * sin(p.y * 9.0 + noise3(p * 2.2) * 9.0);
    return vec4f(mix(base * vec3f(0.50, 0.11, 0.10), base * 1.12, smoothstep(0.04, 0.36, fold)), 0.03);
}

@fragment
fn fs(in: VSOut) -> @location(0) vec4f {
    let p = in.localPos;
    let L = normalize(vec3f(-0.4, -0.55, 0.75));  // key light, upper-left, toward us
    let V = vec3f(0.0, 0.0, 1.0);                 // view direction (orthographic)

    // Bump the flat face normal by the slope of the relief. Screen-space slopes
    // need no tangent frame and follow the tumble on their own.
    let h = relief(p);
    let px = 1.0 / max(length(dpdx(p)) + length(dpdy(p)), 0.0001);
    let ice = in.stuff > 1.5 && in.stuff < 2.5;
    let N = normalize(normalize(in.normal) - vec3f(dpdx(h), dpdy(h), 0.0) * px * select(0.75, 0.35, in.stuff > 0.5));

    let diff = max(dot(N, L), 0.0);
    let spec = pow(max(dot(reflect(-L, N), V), 0.0), 20.0) * 0.22;
    let rim = pow(1.0 - max(N.z, 0.0), 3.0) * 0.20;

    // Layered stone, as if it was laid down round something: pale bands, dark
    // pits, a cold tint in the shade.
    let band = 0.5 + 0.5 * sin((p.y * 7.0 + p.x * 2.0) + noise3(p * 2.6) * 6.0);
    let hollow = smoothstep(0.25, 0.75, h);
    let plain = in.color.rgb * mix(vec3f(0.62, 0.66, 0.80), vec3f(1.12, 1.02, 0.90), band * 0.6 + hollow * 0.4);
    let stone = madeOf(in.stuff, in.color.rgb, plain, p, h);

    // Something stirs in the cracks as it breaks: ridged veins that beat.
    let damage = clamp(in.color.a, 0.0, 1.0);
    let crack = noise3(p * 4.2);
    let vein = pow(1.0 - abs(crack * 2.0 - 1.0), 10.0);
    let pulse = 0.75 + 0.25 * sin(u.time * 6.5 + crack * 10.0);
    let glow = select(vec3f(1.0, 0.28, 0.04), vec3f(0.55, 1.0, 1.0), ice) * vein * damage * 1.8 * pulse;

    let shade = stone.rgb * (0.10 + stone.a + diff * 1.05) * (0.45 + 0.55 * hollow);
    return vec4f(shade + vec3f(0.55, 0.62, 0.80) * rim + spec * hollow + glow, 1.0);
}
