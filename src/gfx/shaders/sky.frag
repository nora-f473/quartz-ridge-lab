uniform vec3 uSunPos;
uniform vec3 uMoonPos;
uniform float uCloud;
in vec3 vRay;
out vec4 outColor;

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);
}

// Blocky disc: distance from the centre measured along two axes, so the sun and moon are square.
float square(vec3 d, vec3 c, float size) {
  float k = dot(d, c);
  if (k <= 0.0) return 0.0;
  vec3 r = normalize(cross(c, vec3(0.0, 1.0, 0.001)));
  vec3 u = cross(r, c);
  vec2 q = abs(vec2(dot(d, r), dot(d, u))) / k;
  return step(max(q.x, q.y), size);
}

void main() {
  vec3 d = normalize(vRay);
  vec3 c = skyColor(d);
  float up = smoothstep(0.0, 0.12, d.y);
  c += vec3(5.0, 3.9, 2.4) * square(d, uSunPos, 0.035) * step(0.0, d.y);
  float moon = square(d, uMoonPos, 0.03) * step(0.0, d.y);
  if (moon > 0.0) {
    float crater = hash12(floor(vec2(dot(d, vec3(1.0, 0.0, 0.3)), d.y) * 150.0));
    c += vec3(0.75, 0.82, 0.95) * uNight * (0.7 + 0.5 * step(0.35, crater));
  }

  float clear = 1.0;
  // Three stacked slices of one blocky density field give the clouds visible sides.
  if (d.y > 0.02) {
    vec3 lit = uAmbTop * 1.7 + uSunCol * 0.42 + uFlash * vec3(0.7, 0.8, 1.0);
    vec3 dark = uAmbTop * 0.95 + uSkyHor * 0.12;
    float cover = mix(0.66, 0.24, uCloud);
    for (int i = 0; i < 3; i++) {
      float h = 210.0 + float(i) * 11.0;
      vec2 p = cameraPosition.xz + d.xz / d.y * h + vec2(uTime * 3.0, uTime * 1.1);
      vec2 cell = floor(p / 17.0);
      float n = vnoise(cell * 0.17) * 0.7 + vnoise(cell * 0.45 + 9.0) * 0.3;
      if (n > cover + float(i) * 0.045) {
        float far = exp(-length(d.xz / d.y) * 0.16);
        c = mix(c, mix(lit, dark, float(2 - i) * 0.34 + uCloud * 0.35), (0.6 + 0.36 * uCloud) * far * up);
        clear = 1.0 - far;
        break;
      }
    }
  }
  float dark = smoothstep(0.55, 1.0, uNight);
  if (dark > 0.0 && d.y > 0.0) {
    float s = hash13(floor(d * 190.0));
    c += vec3(0.8, 0.88, 1.0) * (step(0.9968, s) * dark * up * clear * (0.25 + 0.75 * fract(s * 917.0)) * (1.0 - uCloud * 0.8));
  }
  outColor = vec4(tone(c), 1.0);
}
