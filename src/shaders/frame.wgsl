// What the passes that draw in screen pixels share: the uniforms of the frame and
// the turns of a body. `index.ts` joins this in front of them.

struct Uniforms {
    resolution: vec2f,
    time: f32,
    _pad: f32,
    // World pixels -> clip space. Shared by every pass (see render/view.ts);
    // identity ortho today, so the depth scale it folds in is the old one.
    viewProj: mat4x4f,
}
@group(0) @binding(0) var<uniform> u: Uniforms;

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
