// The outline round a selected part in the drydock. The scene draws the part
// twice: once as a mask that writes only depth, in a slice in front of the
// hull, then grown by a few pixels just behind that mask. What is left is an
// even line round the whole part, and it shows through the hull, so a part
// under the belly stays findable. Same instance layout as ship.wgsl.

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
