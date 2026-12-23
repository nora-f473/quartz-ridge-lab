precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DShadow;

#define NL 6

uniform vec3 cameraPosition;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbTop;
uniform vec3 uAmbBot;
uniform vec3 uSkyTop;
uniform vec3 uSkyHor;
uniform vec3 uGlowCol;
uniform float uFog;
uniform float uNight;
uniform float uTime;
uniform float uExposure;
uniform float uWet;
uniform float uFlash;
uniform mat4 uShadowMat;
uniform sampler2DShadow uShadow;
uniform vec2 uShadowCfg;
uniform sampler2D uLamp;
uniform float uWorld;
uniform int uLN;
uniform vec4 uLP[NL];
uniform vec4 uLC[NL];
uniform vec4 uLD[NL];

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 skyColor(vec3 d) {
  float y = max(d.y, 0.0);
  float k = 1.0 - y;
  vec3 c = mix(uSkyTop, uSkyHor, k * k * k);
  float s = max(dot(d, uSunDir), 0.0);
  float s2 = s * s;
  float s4 = s2 * s2;
  c += uGlowCol * (s4 * 0.35 + pow(s, 48.0) * 0.7);
  return c + uFlash * vec3(0.42, 0.48, 0.62);
}

// Share of sunlight reaching a point: four filtered taps, fading out at the edge of the shadow map.
float shadowAt(vec3 p, vec3 n) {
  if (uShadowCfg.x < 0.5) return 1.0;
  vec3 c = (uShadowMat * vec4(p + n * 0.11, 1.0)).xyz;
  vec2 e = abs(c.xy - 0.5) * 2.0;
  float edge = max(e.x, e.y);
  if (edge >= 1.0 || c.z >= 1.0) return 1.0;
  float t = uShadowCfg.y;
  float z = c.z - 0.0006;
  float s = texture(uShadow, vec3(c.xy + vec2(-0.6, -0.2) * t, z))
    + texture(uShadow, vec3(c.xy + vec2(0.2, -0.6) * t, z))
    + texture(uShadow, vec3(c.xy + vec2(0.6, 0.2) * t, z))
    + texture(uShadow, vec3(c.xy + vec2(-0.2, 0.6) * t, z));
  return mix(s * 0.25, 1.0, smoothstep(0.86, 1.0, edge));
}

// Street lamps and signs are baked into a top-down map, so hundreds of lights cost one texture read.
vec3 lampAt(vec3 p, vec3 n) {
  if (uNight < 0.02) return vec3(0.0);
  vec4 l = texture(uLamp, (p.xz + n.xz * 1.5) / uWorld);
  float h = p.y - l.a * 32.0;
  float fall = exp(-max(h - 3.5, 0.0) * 0.26) * mix(0.75, 1.0, clamp(n.y, 0.0, 1.0));
  return l.rgb * l.rgb * (5.0 * fall * uNight);
}

vec3 dynLights(vec3 p, vec3 n) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < uLN; i++) {
    vec3 l = uLP[i].xyz - p;
    float d2 = dot(l, l);
    float r = uLP[i].w;
    if (d2 > r * r) continue;
    float d = sqrt(d2);
    l /= max(d, 0.001);
    float a = 1.0 - d / r;
    a *= a;
    if (uLC[i].w > -0.5) a *= smoothstep(uLC[i].w, mix(uLC[i].w, 1.0, 0.5), dot(-l, uLD[i].xyz));
    sum += uLC[i].rgb * (a * (max(dot(n, l), 0.0) * 0.85 + 0.15));
  }
  return sum;
}

vec3 applyFog(vec3 c, vec3 dir, float dist) {
  float x = dist * uFog;
  float f = 1.0 - exp(-x * sqrt(x));
  return mix(c, skyColor(normalize(vec3(dir.x, max(dir.y, 0.015), dir.z))), f);
}

vec3 tone(vec3 c) {
  c *= uExposure;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}
