precision highp float;
in vec2 vUv;
in vec3 vCol;
out vec4 outColor;
void main() {
  float d = length(vUv);
  float a = max(1.0 - d, 0.0);
  a = a * a * a + 0.6 * smoothstep(0.16, 0.0, d);
  outColor = vec4(vCol * a, 1.0);
}
