precision highp float;
uniform sampler2D u_field;
uniform sampler2D u_flow;
uniform sampler2D u_previous_field;
uniform sampler2D u_previous_flow;
uniform float u_morph;
uniform float u_time;
uniform float u_breath;
uniform float u_trend;
uniform float u_stress;
uniform float u_opacity;
uniform float u_global_local;
uniform float u_has_components;
uniform float u_mode;
varying vec2 v_uv;

float cloud(vec2 point) {
  return sin(point.x * 29.0 + sin(point.y * 19.0)) * .5 + sin(point.y * 37.0 - point.x * 17.0) * .3;
}

void main() {
  vec4 motion = mix(texture2D(u_previous_flow, v_uv),texture2D(u_flow, v_uv),u_morph);
  vec2 wind = motion.gb * 2.0 - 1.0;
  float phase = sin(u_time * u_breath);
  // Small metaphorical contraction/release preserves the geographic field underneath.
  vec2 breathingUV = .5 + (v_uv - .5) * (1.0 + phase * .008 + u_trend * .012);
  vec2 drift = wind * motion.a * sin(u_time * .18) * .009;
  vec2 fieldUV = clamp(breathingUV - drift, .001, .999);
  vec4 fieldSample = mix(texture2D(u_previous_field,fieldUV),texture2D(u_field,fieldUV),u_morph);
  float value = fieldSample.r;
  float local = fieldSample.a - .5;
  // RGBA8 cannot store exact .5. This <=0.4 ug/m3 neutral band avoids false sign at zero.
  if (abs(local) <= .4 / 180.0) local = 0.0;
  bool membrane = u_mode > .5 && u_mode < 1.5 && u_has_components > .5;
  if (membrane) value = u_global_local < 0.0 ? mix(value,fieldSample.b,-u_global_local) : mix(value,local,u_global_local);
  float level = clamp(value, 0.0, 1.0);
  vec3 color = mix(vec3(.38,.55,.34), vec3(.70,.57,.29), smoothstep(.22,.72,level));
  color = mix(color, vec3(.74,.42,.25), smoothstep(.72,1.0,level) * .55);
  if (membrane && u_global_local > 0.0) {
    float signedLevel = clamp(value * 2.0,-1.0,1.0);
    vec3 negativeColor = vec3(.4706,.6157,.6510);
    vec3 positiveColor = vec3(.7059,.6039,.4118);
    vec3 residualColor = mix(vec3(.9020,.9255,.8471),signedLevel < 0.0 ? negativeColor : positiveColor,abs(signedLevel));
    color = mix(color,residualColor,u_global_local);
    level = abs(signedLevel);
  }
  float contours = .5 + .5 * sin((value * 40.0 + cloud(v_uv * 2.0) * .25) * 6.283185);
  float vein = pow(contours, 8.0);
  float organic = .92 + cloud(v_uv * 4.0 + drift * 3.0) * .07;
  float stress = fieldSample.g * u_stress;
  float alpha = motion.r * (.11 + level * .23 + vein * .085) * organic * u_opacity;
  alpha *= 1.0 + phase * .09;
  alpha += stress * motion.r * (.05 + .02 * sin(u_time * .28 + v_uv.x * 11.0));
  color = mix(color, vec3(.64,.68,.57), stress * .38);
  gl_FragColor = vec4(color * alpha, alpha);
}
