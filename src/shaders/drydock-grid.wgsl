// The drydock's work plane: a grid in hull units with the hull axes in colour.
// The camera has no perspective, so each pixel is one straight ray; the shader
// finds where that ray meets the plane and draws the lines there.

struct Grid {
  centre: vec2f,  // hull centre, drawing-buffer pixels
  radius: f32,    // pixels in one hull unit
  dpr: f32,
  right: vec4f,   // rows of the view turn: screen x, y and depth in hull space
  down: vec4f,
  toward: vec4f,
  depth: vec4f,   // [near, far of the hull's depth slice, depth per unit, unused]
}
@group(0) @binding(0) var<uniform> g: Grid;

const AXIS_X = vec3f(0.89, 0.27, 0.33);
const AXIS_Y = vec3f(0.49, 0.76, 0.24);
const AXIS_Z = vec3f(0.26, 0.56, 0.94);

@vertex
fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(p[i], 0.0, 1.0);
}

struct Out {
  @location(0) color: vec4f,
  @builtin(frag_depth) depth: f32,
}

// Coverage of the lines at every `step`, faded out before they crowd.
fn lines(at: vec2f, px: vec2f, step: f32) -> f32 {
  let cell = px / step;
  let gap = abs(fract(at / step - 0.5) - 0.5) / cell;
  let cover = 1.0 - clamp(gap / g.dpr, vec2f(0.0), vec2f(1.0));
  let room = smoothstep(vec2f(0.25), vec2f(0.06), cell * g.dpr);
  return max(cover.x * room.x, cover.y * room.y);
}

@fragment
fn fs(@builtin(position) frag: vec4f) -> Out {
  let s = (frag.xy - g.centre) / g.radius;
  let base = s.x * g.right.xyz + s.y * g.down.xyz;
  let dir = g.toward.xyz;

  // The hull lies flat on x-y. Seen edge-on that plane is only a line, so take
  // the upright one that faces the viewer.
  let edge_on = abs(dir.z) < 0.09;
  let side_on = edge_on && abs(dir.x) > abs(dir.y);
  let n = select(vec3f(0.0, 0.0, 1.0),
                 select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), side_on),
                 edge_on);
  let t = -dot(base, n) / dot(dir, n);
  let p = base + t * dir;
  let at = select(p.xy, select(p.xz, p.yz, side_on), edge_on);
  let first = select(AXIS_X, AXIS_Y, side_on);
  let second = select(AXIS_Y, AXIS_Z, edge_on);

  let px = max(fwidth(at), vec2f(1e-6));
  var alpha = max(lines(at, px, 0.1) * 0.07, lines(at, px, 0.5) * 0.15);
  var color = vec3f(1.0);
  let axis = 1.0 - clamp(abs(at) / px / (1.3 * g.dpr), vec2f(0.0), vec2f(1.0));
  color = mix(color, first, step(0.01, axis.y));
  alpha = max(alpha, axis.y * 0.75);
  color = mix(color, second, step(0.01, axis.x));
  alpha = max(alpha, axis.x * 0.75);
  alpha *= 1.0 - smoothstep(1.6, 4.2, length(at));

  let z = clamp(0.5 - t * g.depth.z, 0.0, 1.0);
  return Out(vec4f(color, alpha), mix(g.depth.x, g.depth.y, z));
}
