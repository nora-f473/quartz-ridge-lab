uniform sampler2D uOcc;
in vec3 vWorld;
out vec4 outColor;

float wave(vec2 p) {
  return sin(p.x * 0.31 + uTime * 0.9) * 0.5 + sin(p.y * 0.27 - uTime * 0.7 + p.x * 0.11) * 0.5
    + sin((p.x + p.y) * 0.63 + uTime * 1.7) * 0.25;
}

void main() {
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec2 q = floor(vWorld.xz) + 0.5;
  float w = wave(q);
  float chop = (0.05 + 0.09 * uWet) / (1.0 + dist * 0.012);
  vec3 N = normalize(vec3((wave(q + vec2(1.0, 0.0)) - w) * chop * 6.0, 1.0, (wave(q + vec2(0.0, 1.0)) - w) * chop * 6.0));
  float f = 0.05 + 0.95 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
  vec3 R = reflect(-V, N);
  R.y = abs(R.y);
  vec2 uv = vWorld.xz / uWorld;
  float shore = 0.0;
  if (uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0) shore = texture(uOcc, uv).g;
  vec3 deep = mix(vec3(0.012, 0.055, 0.075), vec3(0.03, 0.16, 0.16), shore);
  vec3 col = deep * (uAmbTop * 1.4 + uSunCol * 0.35);
  col = mix(col, skyColor(R), f * 0.85);
  col += uSunCol * pow(max(dot(R, uSunDir), 0.0), 220.0) * 2.2;
  if (shore > 0.0) {
    vec3 lamps = lampAt(vec3(vWorld.x, 0.0, vWorld.z), vec3(0.0, 1.0, 0.0));
    col += lamps * (0.05 + 0.1 * step(0.62, hash12(q + floor(uTime * 3.0))));
    float swash = shore + 0.05 * sin(uTime * 1.1 + (q.x - q.y) * 0.23) + 0.03 * hash12(q);
    float foam = smoothstep(0.86, 0.94, swash) * (0.55 + 0.45 * step(0.5, hash12(q + floor(uTime * 1.2))));
    col = mix(col, (uAmbTop + uSunCol * 0.6) * 0.62, foam * 0.42);
  }
  col += dynLights(vWorld, N) * 0.06;
  col = applyFog(col, -V, dist);
  outColor = vec4(tone(col), 1.0);
}
