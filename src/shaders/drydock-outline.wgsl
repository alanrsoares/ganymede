// The outline round a selected part in the drydock. The scene draws the part
// twice: once as a mask that writes only depth, in a slice in front of the
// hull, then grown by a few pixels just behind that mask. What is left is an
// even line round the whole part, and it shows through the hull, so a part
// under the belly stays findable. Same instance layout as ship.wgsl.

struct Uniforms {
  resolution: vec2f,
  time: f32,
  _pad: f32,
  // World pixels -> clip space. Shared by every pass (see render/view.ts).
  viewProj: mat4x4f,
}
@group(0) @binding(0) var<uniform> u: Uniforms;

struct VSIn {
  @location(0) inst_loc: vec4f, // [cx, cy, radius(px), roll]
  @location(1) inst_att: vec4f, // [heading, tilt, line width(px), unused]
  @location(6) pos: vec3f,
  @location(7) nrm: vec3f,      // smooth across edges, so the shell has no gaps
  @location(8) col: vec3f,      // line colour
}

struct VSOut {
  @builtin(position) position: vec4f,
  @location(0) color: vec3f,
}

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
  let R = shipMat(in.inst_att.x, in.inst_att.y, in.inst_loc.w);
  let p = R * (in.pos * in.inst_loc.z);
  // Push sideways on screen only, so the line is as thick at every zoom.
  let side = (R * in.nrm).xy;
  let out_px = side / max(length(side), 0.3) * in.inst_att.z;
  var clip = u.viewProj * vec4f(in.inst_loc.xy + p.xy + out_px, p.z, 1.0);
  clip.z = clamp(clip.z, 0.0, clip.w);
  return VSOut(clip, in.col);
}

@fragment
fn fs(in: VSOut) -> @location(0) vec4f {
  return vec4f(in.color, 1.0);
}
