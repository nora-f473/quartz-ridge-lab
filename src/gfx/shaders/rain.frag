precision highp float;
uniform vec3 uAmbTop;
uniform float uFlash;
in float vA;
out vec4 outColor;
void main() {
  outColor = vec4(sqrt(uAmbTop) * 0.9 + 0.12 + uFlash, vA);
}
