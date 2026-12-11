precision highp float;
uniform vec2 u_mesh;
uniform float u_mode;
varying vec2 v_uv;
varying float v_level;
varying float v_shade;
varying float v_coverage;
void main() {
  vec3 cream = vec3(.84, .89, .73);
  vec3 olive = vec3(.48, .60, .39);
  vec3 ochre = vec3(.68, .53, .32);
  vec3 color = mix(cream, olive, smoothstep(.05, .54, v_level));
  color = mix(color, ochre, smoothstep(.43, .90, v_level));
  float contour = 1.0 - smoothstep(.018, .075, abs(fract(v_level * 9.0) - .5));
  vec2 cell = fract(v_uv * (u_mesh - 1.0));
  float wire = max(smoothstep(.95, 1.0, cell.x), smoothstep(.95, 1.0, cell.y));
  color = color * v_shade + vec3(.14, .17, .09) * contour * .23;
  color = mix(color, vec3(.95, .97, .88), wire * .10 * u_mode);
  float alpha = (.20 + .52 * u_mode) * smoothstep(0.0, .23, v_coverage);
  gl_FragColor = vec4(color * alpha, alpha);
}
