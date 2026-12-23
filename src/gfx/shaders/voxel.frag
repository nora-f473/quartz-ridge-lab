in vec3 vWorld;
in vec3 vLocal;
in float vAo;
flat in vec3 vN;
flat in vec3 vNl;
flat in vec3 vAlb;
flat in vec3 vEmi;
flat in vec4 vMisc;

out vec4 outColor;

void main() {
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  int cls = int(vMisc.x + 0.5);
  vec3 alb = vAlb;
  vec3 emi = vEmi;
  bool glass = cls == 1 || cls == 8 || cls == 11;

  // Merged faces still read as single voxels up close: each cell gets its own tint and a soft edge.
  vec3 fw3 = fwidth(vLocal);
  float fw = max(fw3.x, max(fw3.y, fw3.z));
  float detail = clamp(1.3 - fw * 1.5, 0.0, 1.0);
  if (!glass) {
    vec3 cell = floor(vLocal - vNl * 0.5);
    float h = hash13(cell + vMisc.z * 19.0);
    vec3 g = abs(fract(vLocal) - 0.5) * (1.0 - abs(vNl));
    float e = max(g.x, max(g.y, g.z));
    alb *= 1.0 + detail * ((h - 0.5) * 0.17 - 0.15 * smoothstep(0.5 - max(0.05, fw), 0.5, e));
  }

  if (cls == 11) {
    float u = abs(vNl.x) > 0.5 ? vLocal.z : vLocal.x;
    float h = hash12(vec2(floor(u / 6.0) + floor(vMisc.z * 97.0), floor(vMisc.y * 255.0)));
    float lit = step(h, uNight * 0.46) * vMisc.w;
    float m = abs(fract(u / 3.0) - 0.5) * 2.0;
    float w = fwidth(u) * 0.7;
    float mullion = smoothstep(0.84 - w, 0.84 + w, m) * clamp(1.2 - w, 0.0, 1.0);
    alb = mix(alb, vec3(0.05), mullion * 0.7);
    vec3 tint = mix(vec3(1.0, 0.72, 0.42), vec3(0.66, 0.84, 1.0), step(0.55, fract(h * 17.3)));
    emi += tint * (lit * (0.3 + 0.75 * fract(h * 29.7)) * (1.0 - mullion * 0.85));
  }

  float ao = mix(0.36, 1.0, vAo);
  float ndl = max(dot(vN, uSunDir), 0.0);
  float sh = ndl > 0.0 ? shadowAt(vWorld, vN) : 0.0;
  vec3 light = mix(uAmbBot, uAmbTop, vN.y * 0.5 + 0.5) * ao
    + uSunCol * (ndl * sh * mix(0.72, 1.0, ao))
    + lampAt(vWorld, vN) * ao
    + dynLights(vWorld, vN)
    + uFlash * vec3(0.5, 0.56, 0.7);
  vec3 col = alb * light;

  if (glass || cls == 9) {
    float f = pow(1.0 - max(dot(V, vN), 0.0), 3.0);
    float k = glass ? 0.2 + 0.6 * f : 0.06 + 0.26 * f;
    vec3 R = reflect(-V, vN);
    col = mix(col, skyColor(R) * mix(0.35, 1.0, sh * 0.5 + 0.5), k);
    float spec = pow(max(dot(R, uSunDir), 0.0), glass ? 180.0 : 40.0);
    col += uSunCol * (spec * sh * (glass ? 1.4 : 0.35));
  }
  if (uWet > 0.01) {
    float f = pow(1.0 - max(dot(V, vN), 0.0), 4.0);
    col = mix(col * (1.0 - 0.25 * uWet), skyColor(reflect(-V, vN)), 0.3 * f * uWet * max(vN.y, 0.25));
  }

  col = applyFog(col + emi, -V, dist);
  outColor = vec4(tone(col), 1.0);
}
