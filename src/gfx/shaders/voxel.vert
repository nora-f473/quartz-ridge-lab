precision highp float;
precision highp int;

uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform highp sampler2D uPalette;
uniform float uPower[8];
uniform float uNight;
uniform float uTime;

in vec3 position;
in vec4 aInfo;
in mat4 instanceMatrix;
in vec4 aInst;

out vec3 vWorld;
out vec3 vLocal;
out float vAo;
flat out vec3 vN;
flat out vec3 vNl;
flat out vec3 vAlb;
flat out vec3 vEmi;
flat out vec4 vMisc;

const vec3 NORMALS[6] = vec3[6](
  vec3(1.0, 0.0, 0.0), vec3(-1.0, 0.0, 0.0), vec3(0.0, 1.0, 0.0),
  vec3(0.0, -1.0, 0.0), vec3(0.0, 0.0, 1.0), vec3(0.0, 0.0, -1.0)
);

void main() {
  int bits = int(aInfo.y + 0.5);
  vec3 nl = NORMALS[bits & 7];
  vec4 wp = instanceMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vLocal = position;
  vNl = nl;
  vN = normalize(mat3(instanceMatrix) * nl);
  vAo = float((bits >> 3) & 3) / 3.0;

#ifdef DIRECT
  // Particles and tracers carry their colour in the instance data.
  vAlb = aInst.rgb;
  vEmi = aInst.rgb * aInst.w;
  vMisc = vec4(0.0);
#else
  vec4 pal = texelFetch(uPalette, ivec2(int(aInfo.x + 0.5), int(aInst.x + 0.5)), 0);
  vec3 alb = pow(pal.rgb, vec3(2.2));
  int cls = int(pal.a * 255.0 + 0.5);
  int flags = int(aInst.w + 0.5);
  float rnd = aInfo.z / 255.0;
  float seed = aInst.z;
  float power = uPower[int(aInst.y + 0.5)];
  vec3 emi = vec3(0.0);

  if (cls == 1) {
    float h = fract(rnd * 7.31 + seed * 3.77);
    float lit = step(h, uNight * 0.5) * power;
    vec3 tint = mix(vec3(1.0, 0.58, 0.24), vec3(0.62, 0.8, 1.0), step(0.8, fract(h * 13.7 + seed)));
    emi = tint * lit * (0.45 + 0.95 * fract(h * 31.1));
  } else if (cls == 2) {
    emi = alb * power * mix(0.3, 2.1, uNight);
  } else if (cls == 3) {
    emi = (flags & 1) != 0 ? vec3(3.0, 2.7, 2.1) : vec3(0.0);
  } else if (cls == 4) {
    emi = (flags & 2) != 0 ? vec3(2.6, 0.12, 0.06) : ((flags & 1) != 0 ? vec3(0.75, 0.03, 0.02) : vec3(0.0));
  } else if (cls == 5 || cls == 6) {
    float beat = fract(uTime * 1.9 + (cls == 6 ? 0.5 : 0.0));
    emi = (flags & 4) != 0 ? alb * 4.5 * step(beat, 0.5) * step(0.25, fract(beat * 6.0)) : vec3(0.0);
  } else if (cls == 7) {
    emi = alb * 1.9;
  } else if (cls == 10) {
    emi = alb * power * uNight * 2.8;
  }
  if ((flags & 8) != 0) {
    alb *= 0.16;
    emi *= 0.0;
  }
  if ((flags & 16) != 0) emi += vec3(0.5, 0.16, 0.1);

  vAlb = alb;
  vEmi = emi;
  vMisc = vec4(float(cls), rnd, seed, power);
#endif
  gl_Position = projectionMatrix * viewMatrix * wp;
}
