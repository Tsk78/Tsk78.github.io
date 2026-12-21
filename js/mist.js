import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// Look v2: low-lying mist. Rebuilds each pixel's world height from the ASCII
// pass's depth texture and lays a dim, ordered-dithered haze that is thickest
// near the ground and far away, so distant shapes sink into the dark and the
// near hero stays crisp. One full-screen pass, two texture reads.
const MistShader = {
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null },
    uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() },
    uCol: { value: new THREE.Color(0.04, 0.045, 0.05) },
    uBase: { value: 0.0 }, uFall: { value: 0.55 }, uDen: { value: 0.045 }, uAmt: { value: 1 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse, tDepth; uniform mat4 uInvProj, uCamWorld; uniform vec3 uCol;
    uniform float uBase, uFall, uDen, uAmt; varying vec2 vUv;
    float bayer4(vec2 p) {
      vec2 q = mod(floor(p), 4.0);
      float i = q.x + q.y * 4.0;
      float m[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
      float v = 0.0; for (int j = 0; j < 16; j++) if (float(j) == i) v = m[j];
      return (v + 0.5) / 16.0;
    }
    void main() {
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      float d = texture2D(tDepth, vUv).x;
      vec4 vp = uInvProj * vec4(vUv * 2.0 - 1.0, min(d, 0.9999) * 2.0 - 1.0, 1.0);
      vp /= vp.w;
      float dist = min(length(vp.xyz), 80.0);
      vec3 wp = (uCamWorld * vec4(vp.xyz * (dist / max(length(vp.xyz), 1e-4)), 1.0)).xyz;
      float h = exp(-max(wp.y - uBase, 0.0) * uFall);
      float f = h * (1.0 - exp(-max(dist - 7.0, 0.0) * uDen)) * uAmt;   // clear around the hero
      // stepped through a 4x4 ordered dither, so the haze reads as part of the print
      float q = floor(f * 6.0 + bayer4(gl_FragCoord.xy)) / 6.0;
      gl_FragColor = vec4(col * (1.0 - 0.55 * q) + uCol * q, 1.0);
    }`,
};

export class MistPass extends ShaderPass {
  constructor(camera, depthTexture) {
    super(MistShader);
    this.camera = camera;
    this.uniforms.tDepth.value = depthTexture;
  }
  render(renderer, writeBuffer, readBuffer, dt, mask) {
    this.uniforms.uInvProj.value.copy(this.camera.projectionMatrixInverse);
    this.uniforms.uCamWorld.value.copy(this.camera.matrixWorld);
    super.render(renderer, writeBuffer, readBuffer, dt, mask);
  }
}
