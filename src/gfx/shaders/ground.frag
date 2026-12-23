uniform sampler2D uTiles;
uniform sampler2D uOcc;
uniform vec3 uTileCol[16];

in vec3 vWorld;
in vec3 vNor;
in vec2 vTile;
flat in float vKind;
out vec4 outColor;

void main() {
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec3 N = normalize(vNor);
  vec3 alb;
  float ao = 1.0;
  float wet = 0.0;

  if (vKind < 0.5) {
    vec2 xz = vWorld.xz;
    vec2 corner = floor(vTile);
    vec4 tile = texelFetch(uTiles, clamp(ivec2(corner), ivec2(0), ivec2(int(uWorld) - 1)), 0);
    int type = int(tile.r * 255.0 + 0.5);
    int mark = int(tile.g * 255.0 + 0.5);
    alb = uTileCol[type];
    vec2 fw2 = fwidth(xz);
    float fw = max(fw2.x, fw2.y);
    float fine = clamp(1.3 - fw * 5.0, 0.0, 1.0);
    float mid = clamp(1.3 - fw * 1.3, 0.0, 1.0);
    float h1 = hash12(floor(xz * 4.0));
    float h2 = hash12(floor(xz) + 91.0);
    float h3 = hash12(floor(xz / 7.0) + 17.0);
    bool soft = type == 4 || type == 5 || type == 6;
    float amt = soft ? 0.36 : 0.15;
    alb *= 1.0 + (h1 - 0.5) * amt * fine + (h2 - 0.5) * amt * 0.55 * mid + (h3 - 0.5) * 0.1;
    if (type == 2 || type == 7) {
      vec2 g = abs(fract(xz * (type == 7 ? 0.5 : 1.0)) - 0.5);
      alb *= 1.0 - 0.17 * mid * smoothstep(0.5 - max(0.035, fw), 0.5, max(g.x, g.y));
    }
    if (type == 10) {
      vec2 q = xz * 2.0 + vec2(0.5 * mod(floor(xz.y * 2.0), 2.0), 0.0);
      vec2 g = abs(fract(q) - 0.5);
      alb *= 1.0 + mid * ((hash12(floor(q)) - 0.5) * 0.3 - 0.2 * smoothstep(0.38, 0.5, max(g.x, g.y)));
    }
    if (mark != 0) {
      // Measured from the tile that was read, or pixels right on a border pick up paint from the far side.
      vec2 f = clamp(xz - corner, 0.0, 1.0);
      float w = 0.13;
      float c = 0.0;
      if ((mark & 1) != 0) c = max(c, 1.0 - smoothstep(w - fw, w + fw, f.x));
      if ((mark & 2) != 0) c = max(c, 1.0 - smoothstep(w - fw, w + fw, 1.0 - f.x));
      if ((mark & 4) != 0) c = max(c, 1.0 - smoothstep(w - fw, w + fw, f.y));
      if ((mark & 8) != 0) c = max(c, 1.0 - smoothstep(w - fw, w + fw, 1.0 - f.y));
      if ((mark & 32) != 0) c *= step(fract(((mark & 3) != 0 ? xz.y : xz.x) / 6.0), 0.5);
      if ((mark & 192) != 0) {
        float s = (mark & 64) != 0 ? xz.x : xz.y;
        float b = abs(fract(s) - 0.5) * 2.0;
        c = max(c, mix(smoothstep(0.5 - fw * 2.0, 0.5 + fw * 2.0, b), 0.5, clamp(fw * 1.6 - 0.3, 0.0, 1.0)));
      }
      vec3 paint = (mark & 16) != 0 ? vec3(0.62, 0.37, 0.05) : vec3(0.58, 0.57, 0.53);
      alb = mix(alb, paint, clamp(c, 0.0, 1.0) * (0.72 + 0.2 * h1));
    }
    ao = mix(0.42, 1.0, texture(uOcc, xz / uWorld).r);
    wet = uWet * (soft ? 0.3 : 1.0);
  } else {
    // Kerbs and sea walls: pattern comes from height and the axis along the wall.
    vec2 q = vec2(abs(vNor.x) > 0.5 ? vWorld.z : vWorld.x, vWorld.y);
    if (vKind < 1.5) {
      alb = vec3(0.36, 0.35, 0.33);
      ao = 0.8;
    } else {
      vec2 c = floor(q * vec2(1.0, 2.0) + vec2(0.5 * mod(floor(q.y * 2.0), 2.0), 0.0));
      alb = mix(vec3(0.17, 0.155, 0.14), vec3(0.27, 0.25, 0.225), hash12(c));
      alb *= mix(0.35, 1.0, smoothstep(-1.3, 0.6, vWorld.y));
    }
  }

  float ndl = max(dot(N, uSunDir), 0.0);
  float sh = ndl > 0.0 ? shadowAt(vWorld, N) : 0.0;
  vec3 lamps = lampAt(vWorld, N);
  vec3 light = mix(uAmbBot, uAmbTop, N.y * 0.5 + 0.5) * ao
    + uSunCol * (ndl * sh * mix(0.7, 1.0, ao))
    + lamps * ao
    + dynLights(vWorld, N)
    + uFlash * vec3(0.5, 0.56, 0.7);
  vec3 col = alb * mix(1.0, 0.62, wet) * light;
  if (wet > 0.01) {
    float rip = hash12(floor(vWorld.xz * 2.0) + floor(uTime * 9.0)) - 0.5;
    vec3 R = reflect(-V, normalize(N + vec3(rip, 0.0, -rip) * 0.06));
    float f = 0.06 + 0.74 * pow(1.0 - max(dot(V, N), 0.0), 4.0);
    col = mix(col, skyColor(R) + lamps * 0.22, f * wet);
  }
  col = applyFog(col, -V, dist);
  outColor = vec4(tone(col), 1.0);
}
