in vec3 vWorld;
out vec4 outColor;
void main() {
  vec3 d = vWorld - cameraPosition;
  float dist = length(d);
  outColor = vec4(tone(applyFog(vec3(0.012) + uAmbTop * 0.03, d / dist, dist)), 1.0);
}
