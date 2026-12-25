#version 300 es
// The app icon: Ganymede, half asleep, and one ship on its way in.
// scripts/capture-icons.ts draws it at each size.
precision highp float;
uniform float uSize; // pixels
uniform float uArt;  // 1 fills the icon; less leaves a margin for a mask
out vec4 outColor;

float hash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x),
        mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x),
        mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 7.1; a *= 0.5; }
  return v;
}

// Bowls with raised rims, scattered by cell.
float craters(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  float h = 0.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 c = vec3(x, y, z);
    vec3 at = c + vec3(hash(i + c), hash(i + c + 19.0), hash(i + c + 47.0)) - f;
    float r = 0.18 + 0.34 * hash(i + c + 71.0);
    float d = length(at) / r;
    h += (smoothstep(0.75, 1.0, d) * (1.0 - smoothstep(1.0, 1.45, d)) * 0.7
        - (1.0 - smoothstep(0.35, 0.95, d))) * r;
  }
  return h;
}

const float LID_W = 0.80, LID_H = 0.44;
// Distance to the opening: under 0 is the eye, over 0 is the crust.
float lids(vec2 q) {
  float a = (LID_W * LID_W + LID_H * LID_H) / (2.0 * LID_H);
  return max(length(q - vec2(0, LID_H - a)), length(q + vec2(0, LID_H - a))) - a;
}

// The crust splits along these lines, most of all near the eye.
float cracks(vec3 n, float d) {
  float w = abs(noise(n * 5.0 + fbm(n * 6.0) * 1.8) - 0.5);
  return (1.0 - smoothstep(0.0, 0.045, w)) * exp(-max(d, 0.0) * 6.5);
}

float land(vec3 n) {
  vec2 q = n.xy;
  float d = lids(q);
  float h = fbm(n * 3.2) * 0.30 + craters(n * 3.4) * 0.20 + craters(n * 8.0 + 3.0) * 0.07;
  h += 0.34 * exp(-pow((d - 0.055) / 0.055, 2.0)); // swollen lids
  return h - 0.10 * cracks(n, d);
}

vec3 iris(vec2 q) {
  float r = length(q), a = atan(q.y, q.x);
  const float R = 0.415;
  float fibre = fbm(vec3(cos(a) * 9.0, sin(a) * 9.0, r * 3.0));
  float fine = noise(vec3(cos(a) * 34.0, sin(a) * 34.0, r * 5.0));
  float k = r / R;
  vec3 col = mix(vec3(1.0, 0.86, 0.42), vec3(0.98, 0.50, 0.07), smoothstep(0.12, 0.62, k));
  col = mix(col, vec3(0.42, 0.07, 0.02), smoothstep(0.58, 1.0, k));
  col *= 0.45 + 0.85 * fibre + 0.45 * fine * (1.0 - k * 0.5);
  col *= 1.0 - 0.92 * smoothstep(0.86, 1.02, k);
  float slit = abs(q.x) - 0.088 * pow(max(1.0 - pow(abs(q.y) / 0.43, 2.0), 0.0), 0.75);
  col += vec3(1.0, 0.72, 0.25) * exp(-max(slit, 0.0) * 26.0) * 0.55;
  return mix(vec3(0.012, 0.004, 0.006), col, smoothstep(-0.004, 0.014, slit));
}

vec3 eye(vec2 q, float d) {
  float r = length(q);
  float vein = 1.0 - smoothstep(0.0, 0.09, abs(noise(vec3(q * 11.0, 2.0) + fbm(vec3(q * 7.0, 1.0)) * 2.2) - 0.5));
  vec3 wet = vec3(0.20, 0.045, 0.035) * (0.6 + 0.8 * fbm(vec3(q * 6.0, 5.0))) + vec3(0.55, 0.08, 0.04) * vein * 0.6;
  vec3 col = mix(iris(q), wet, smoothstep(0.405, 0.425, r));
  col *= smoothstep(0.0, 0.13, -d) * 0.86 + 0.14; // the lids shade it
  col += vec3(1.0, 0.95, 0.85) * exp(-dot(q - vec2(-0.16, 0.19), q - vec2(-0.16, 0.19)) * 420.0) * 1.1;
  col += vec3(0.6, 0.75, 0.9) * exp(-dot(q - vec2(0.19, -0.15), q - vec2(0.19, -0.15)) * 900.0) * 0.4;
  return col;
}

float seg(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  return length(p - a - ab * clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0));
}
const int N = 12;
float ship(vec2 p) {
  vec2 v[N] = vec2[](vec2(0, 1), vec2(0.17, 0.30), vec2(0.24, 0.12), vec2(0.92, -0.62), vec2(0.70, -0.76),
    vec2(0.22, -0.40), vec2(0, -0.58), vec2(-0.22, -0.40), vec2(-0.70, -0.76), vec2(-0.92, -0.62),
    vec2(-0.24, 0.12), vec2(-0.17, 0.30));
  float d = 9.0, s = 1.0;
  for (int i = 0, j = N - 1; i < N; j = i, i++) {
    d = min(d, seg(p, v[i], v[j]));
    bvec3 c = bvec3(p.y >= v[i].y, p.y < v[j].y,
      (v[j].x - v[i].x) * (p.y - v[i].y) > (v[j].y - v[i].y) * (p.x - v[i].x));
    if (all(c) || all(not(c))) s = -s;
  }
  return s * d;
}

vec3 scene(vec2 p) {
  const float R = 0.86;
  vec2 q = p / R;
  float r = length(q);
  vec3 key = normalize(vec3(-0.50, 0.62, 0.52));

  vec3 col = mix(vec3(0.090, 0.022, 0.030), vec3(0.012, 0.016, 0.026), smoothstep(0.75, 1.55, r));
  col += vec3(0.95, 0.36, 0.10) * exp(-max(r - 1.0, 0.0) * 9.0) * 0.55;
  vec3 cell = vec3(floor(p * 11.0) * 37.0, 4.0);
  vec2 off = fract(p * 11.0) - 0.5 - 0.6 * (vec2(hash(cell + 5.0), hash(cell + 9.0)) - 0.5);
  float star = step(0.80, hash(cell)) * (0.3 + 0.9 * hash(cell + 21.0));
  col += star * exp(-dot(off, off) * 110.0) * smoothstep(1.05, 1.25, r);

  if (r < 1.0) {
    vec3 n = vec3(q, sqrt(1.0 - r * r));
    float d = lids(q) + (fbm(n * 9.0) - 0.5) * 0.05;
    const float E = 0.004;
    float h = land(n);
    vec3 slope = vec3(land(normalize(n + vec3(E, 0, 0))) - h, land(normalize(n + vec3(0, E, 0))) - h, 0) / E;
    vec3 N = normalize(n - 0.62 * (slope - n * dot(slope, n)));
    float lit = max(dot(N, key), 0.0);
    float tone = fbm(n * 4.0 + 9.0);
    vec3 crust = mix(vec3(0.20, 0.16, 0.17), vec3(0.74, 0.66, 0.56), smoothstep(0.25, 0.72, tone));
    vec3 land_ = crust * (0.05 + 1.35 * lit) * (0.45 + 0.75 * smoothstep(0.0, 0.6, h + 0.35));
    land_ += vec3(0.55, 0.18, 0.08) * pow(1.0 - n.z, 3.0) * 0.55;
    // The light of the eye runs out over the lids and down the cracks.
    land_ += vec3(1.0, 0.46, 0.11) * exp(-max(d, 0.0) * 11.0) * (0.22 + 0.5 * max(dot(N, normalize(vec3(-q, 0.15))), 0.0));
    land_ += vec3(1.0, 0.42, 0.08) * cracks(n, d) * 0.95;
    vec3 ball = mix(eye(q, d), land_, smoothstep(-0.006, 0.010, d));
    col = mix(ball, col, smoothstep(0.992, 1.0, r));
  }

  // The ship: the one cold light here.
  vec2 at = vec2(0.0, -0.60);
  const float S = 0.205;
  float hull = ship((p - at) / S) * S;
  vec2 w = p - at - vec2(0, -0.55 * S);
  float trail = exp(-pow(w.x / (0.018 + 0.030 * clamp(-w.y, 0.0, 1.0)), 2.0)) * smoothstep(0.02, -0.03, w.y) * exp(w.y * 2.2);
  col *= 1.0 - 0.75 * exp(-max(hull, 0.0) * 20.0);
  col += vec3(0.20, 0.85, 1.0) * (exp(-max(hull, 0.0) * 26.0) * 0.45 + trail * 1.5);
  col += vec3(0.8, 1.0, 1.0) * pow(trail, 3.0) * 0.8;
  float shade = 0.72 + 0.38 * step(p.x, 0.0) * smoothstep(-0.8, 0.6, (p.y - at.y) / S);
  vec3 plate = mix(vec3(0.10, 0.42, 0.56), vec3(0.88, 1.0, 1.0), smoothstep(-0.045, -0.002, hull)) * shade;
  return mix(plate, col, smoothstep(-0.002, 0.004, hull));
}

void main() {
  vec3 sum = vec3(0);
  const int AA = 4;
  for (int i = 0; i < AA * AA; i++) {
    vec2 sub = (vec2(i % AA, i / AA) + 0.5) / float(AA);
    vec2 p = ((floor(gl_FragCoord.xy) + sub) / uSize * 2.0 - 1.0) / uArt;
    vec3 c = scene(p);
    sum += c / (1.0 + 0.22 * max(max(c.r, c.g), c.b)); // hold the hot parts
  }
  outColor = vec4(pow(sum / float(AA * AA) * 1.12, vec3(0.86)), 1.0);
}
