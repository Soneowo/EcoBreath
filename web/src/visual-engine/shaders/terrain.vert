precision highp float;
attribute vec2 a_uv;
attribute vec2 a_levels;
attribute vec2 a_previous_gradient;
attribute vec2 a_target_gradient;
attribute float a_coverage;
uniform mat4 u_matrix;
uniform vec4 u_extent;
uniform float u_height;
uniform float u_mode;
uniform float u_morph;
varying vec2 v_uv;
varying float v_level;
varying float v_shade;
varying float v_coverage;
void main() {
  float level = mix(a_levels.x, a_levels.y, u_morph);
  vec2 gradient = mix(a_previous_gradient, a_target_gradient, u_morph);
  vec3 normal = normalize(vec3(-gradient.x * 3.8 * u_mode, -gradient.y * 3.8 * u_mode, 1.0));
  v_shade = .75 + .25 * max(0.0, dot(normal, normalize(vec3(-.4, -.55, .9))));
  v_uv = a_uv;
  v_level = level;
  v_coverage = a_coverage;
  vec2 position = mix(u_extent.xy, u_extent.zw, a_uv);
  gl_Position = u_matrix * vec4(position, level * u_height * u_mode, 1.0);
}
