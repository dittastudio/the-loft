// The shaders behind scene.ts. Positions are in CSS pixels from the hero's top left, with y going down.

const photoVertex = /* glsl */ `#version 300 es
precision highp float;

in vec3 position;

uniform vec2 uResolution;
uniform vec2 uCentre;
uniform vec2 uSize;
uniform vec2 uBend; // fraction of the photo's shorter side
uniform float uZoom;

out vec2 vUv;
out float vShade;

const float PI = 3.14159265;

void main() {
  vec2 p = vec2(position.x, -position.y);
  vec2 local = p * uSize;

  // Held by its middle, so the edges trail behind like a sheet of paper pushed through the air.
  vec2 arc = cos(p * PI);
  local += uBend * (arc.yx - 0.6) * min(uSize.x, uSize.y);
  local *= 1.0 + abs(uBend) * 0.35;

  vec2 middle = uResolution / 2.0;
  vec2 screen = middle + (uCentre + local - middle) * uZoom;

  vUv = p + 0.5;
  vShade = dot(sin(p * PI), uBend);
  gl_Position = vec4((screen / uResolution * 2.0 - 1.0) * vec2(1.0, -1.0), 0.0, 1.0);
}
`

const photoFragment = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
in float vShade;

uniform sampler2D tMap;
uniform vec2 uCrop; // fraction of the texture in view each way, the same as object-fit: cover
uniform vec2 uSize;
uniform float uDevelop;

out vec4 colour;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);

  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);

  return mix(
    mix(hash(i), hash(i + vec2(1, 0)), f.x),
    mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x),
    f.y
  );
}

void main() {
  vec3 photo = texture(tMap, (vUv - 0.5) * uCrop + 0.5).rgb;

  float ink = 1.0;

  photo *= 1.0 + vShade * 1.1;

  // Comes up like a darkroom print: the shadows first, unevenly, and through the grain of the paper.
  if (uDevelop < 1.0) {
    vec2 p = vUv * uSize;
    float light = dot(photo, vec3(0.299, 0.587, 0.114));
    float cloud = noise(p / 70.0) * 0.65 + noise(p / 24.0) * 0.35;
    float when = light * 0.45 + cloud * 0.4 + hash(floor(p * 1.5)) * 0.15;

    ink = smoothstep(when, when + 0.4, uDevelop * 1.4);
  }

  colour = vec4(min(photo, 1.0) * ink, ink);
}
`

const glassVertex = /* glsl */ `#version 300 es
precision highp float;

in vec3 position;

uniform vec2 uResolution;
uniform vec2 uCentre;
uniform float uRadius; // half the cube's side

out vec2 vPoint; // in half sides from the cube's middle, y up

const float REACH = 2.6; // how far the quad goes past the middle, to fit a corner pointing outwards and the shadow

void main() {
  vPoint = position.xy * 2.0 * REACH;

  vec2 screen = uCentre + vec2(vPoint.x, -vPoint.y) * uRadius;

  gl_Position = vec4((screen / uResolution * 2.0 - 1.0) * vec2(1.0, -1.0), 0.0, 1.0);
}
`

// Traces a ray through a rounded glass cube with a corner cut off, in half sides, and on to the photos lying behind it.
const glassFragment = /* glsl */ `#version 300 es
precision highp float;

in vec2 vPoint;

uniform sampler2D tScene;
uniform vec2 uResolution;
uniform vec2 uCentre;
uniform float uRadius;
uniform mat3 uToCube; // from the world to the cube, undoing its turn
uniform float uFlatness; // 0 to 1, as it turns square on
uniform float uPresence; // 0 to 1, as it fades in

// From GlassLook in glass.ts, which says what each one is.
uniform vec3 uTint;
uniform float uRound;
uniform float uSoftness;
uniform float uIndex;
uniform float uDepth;
uniform float uEdgeFalloff;
uniform float uEdgeOnLight;
uniform float uEdgeOnLightTone;
uniform float uEdgeOnDark;
uniform float uEdgeOnDarkTone;
uniform float uGlint;
uniform float uReflection;
uniform float uReflectionEdge;
uniform float uReflectionFalloff;
uniform float uFloor;
uniform float uSky;
uniform float uSoftbox;
uniform float uShadow;
uniform float uShadowSize;
uniform float uShadowDrop;

out vec4 colour;

const float CAMERA = 7.0;

// What's cut off the front's top left corner, the same as the shape BlockHero's box rests in: this far along the top,
// down the side, and back towards the photos. The whole cube is 2 deep, so a lot more than that cuts it evenly.
const vec3 CUT = vec3(0.6, 0.36, 1000.0);
const vec3 CUT_NORMAL = normalize(vec3(-1.0, 1.0, 1.0) / CUT);
const vec3 CUT_THROUGH = vec3(CUT.x - 1.0, 1.0, 1.0);

float cube(vec3 p) {
  vec3 q = abs(p) - (1.0 - uRound);

  float box = length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
  float cut = dot(p - CUT_THROUGH, CUT_NORMAL) + uRound;
  float blend = max(0.0, uRound - abs(box - cut)); // rounds the edges the cut makes, like the others

  return max(box, cut) + blend * blend / max(4.0 * uRound, 0.0001) - uRound;
}

// Measured over a spread, which softens the edges when it's wide.
vec3 normalAt(vec3 p, float spread) {
  vec2 e = vec2(spread, 0.0);

  return normalize(vec3(
    cube(p + e.xyy) - cube(p - e.xyy),
    cube(p + e.yxy) - cube(p - e.yxy),
    cube(p + e.yyx) - cube(p - e.yyx)
  ));
}

float softbox(vec3 ray) {
  return smoothstep(0.75, 0.92, dot(ray, normalize(vec3(-0.5, 0.7, 0.55))));
}

// A white studio with a darker floor and one bright softbox, for the glass to reflect.
vec3 studio(vec3 ray) {
  return vec3(mix(uFloor, uSky, smoothstep(-0.7, 0.5, ray.y)) + softbox(ray) * uSoftbox);
}

vec4 trace(vec2 spot) {
  vec3 origin = vec3(0.0, 0.0, CAMERA);
  vec3 ray = normalize(vec3(spot, -CAMERA));
  vec3 from = uToCube * origin;
  vec3 to = uToCube * ray;

  float travelled = CAMERA - 2.2;
  bool isHit = false;

  for (int i = 0; i < 56; i++) {
    float d = cube(from + to * travelled);

    if (d < 0.001) {
      isHit = true;
      break;
    }

    travelled += d;

    if (travelled > CAMERA + 2.5) {
      break;
    }
  }

  float shadow = uShadow * smoothstep(uShadowSize, 0.5, length(spot + vec2(0.0, uShadowDrop)));

  if (!isHit) {
    return vec4(vec3(0.0), shadow);
  }

  vec3 point = from + to * travelled;
  vec3 normal = normalAt(point, 0.002);
  vec3 inside = refract(to, normal, 1.0 / uIndex);

  // Square on, light goes straight from front to back, or perspective would show the sides through the glass.
  inside = normalize(mix(inside, vec3(0.0, 0.0, -1.0), uFlatness));

  vec3 at = point - normal * 0.01;
  float path = 0.0;

  for (int i = 0; i < 64; i++) {
    float d = -cube(at + inside * path);

    if (d < 0.001 && path > 0.02) {
      break;
    }

    path += max(d, 0.002);
  }

  vec3 leaving = at + inside * path;
  vec3 back = -normalAt(leaving, uSoftness);
  vec3 outside = refract(inside, back, uIndex);

  if (dot(outside, outside) < 0.01) {
    outside = reflect(inside, back);
  }

  // Times the matrix from the left turns it the other way, back to the world.
  vec3 exit = leaving * uToCube;
  vec3 exitRay = outside * uToCube;
  float reach = (exit.z + uDepth) / max(-exitRay.z, 0.12);
  vec2 hit = exit.xy + exitRay.xy * min(reach, 9.0);
  vec2 uv = (uCentre + vec2(hit.x, -hit.y) * uRadius) / uResolution;

  // Mirrored past the edges of the hero, where nothing is drawn, as repeating the last pixel would smear.
  uv = 1.0 - abs(1.0 - mod(uv, 2.0));

  vec3 seen = texture(tScene, vec2(uv.x, 1.0 - uv.y)).rgb;

  seen = mix(studio(exitRay), seen, smoothstep(-0.02, -0.25, exitRay.z));
  seen *= mix(vec3(1.0), uTint, min(1.0, path / 2.4));

  float facing = max(0.0, dot(-to, normal));
  float fresnel = min(1.0, uReflection + uReflectionEdge * pow(1.0 - min(1.0, facing), uReflectionFalloff));
  vec3 bounce = reflect(to, normal) * uToCube;
  vec3 reflected = studio(bounce);

  // The rounded edges catch a darker line over plain white, and a lighter one over dark photos, which draws the cube.
  float flatness = max(max(abs(normal.x), abs(normal.y)), max(abs(normal.z), dot(normal, CUT_NORMAL)));
  float rim = pow(max(0.0, 1.0 - flatness), uEdgeFalloff);

  float light = dot(seen, vec3(0.299, 0.587, 0.114));

  float isLight = smoothstep(0.25, 0.7, light);

  seen = mix(seen, vec3(mix(uEdgeOnDarkTone, uEdgeOnLightTone, isLight)), min(1.0, rim * mix(uEdgeOnDark, uEdgeOnLight, isLight)));

  return vec4(mix(seen, reflected, fresnel) + softbox(bounce) * rim * uGlint, 1.0);
}

// Four rays a pixel, as the edges seen through the glass have no antialiasing of their own.
void main() {
  vec2 dx = dFdx(vPoint) / 4.0;
  vec2 dy = dFdy(vPoint) / 4.0;
  vec4 sum = vec4(0.0);

  for (int i = 0; i < 4; i++) {
    vec2 corner = vec2(i % 2, i / 2) * 2.0 - 1.0;
    vec4 traced = trace(vPoint + dx * corner.x + dy * corner.y);

    sum += vec4(traced.rgb * traced.a, traced.a);
  }

  colour = vec4(min(sum.rgb, sum.a), sum.a) / 4.0 * uPresence;
}
`

export { glassFragment, glassVertex, photoFragment, photoVertex }
