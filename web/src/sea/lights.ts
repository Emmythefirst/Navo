import { Buffer, BufferUsage, Geometry, Mesh, Shader } from 'pixi.js';
import type { Lights } from '../../../shared/overview.ts';

// Every ship at sea as one point of light. One draw call, and the phone never touches the points again.
const vertex = `
precision highp float;
attribute vec2 aSpot;
attribute vec2 aKind;
uniform vec2 uCam;
uniform vec2 uView;
uniform vec3 uScale; // zoom, pixel ratio, strength
varying vec4 vColor;
void main() {
  vec2 at = (aSpot - uCam) * uScale.x;
  gl_Position = vec4(at.x / (uView.x * 0.5), at.y / (uView.y * 0.5) - 1.0, 0.0, 1.0);
  float grow = clamp(uScale.x / 0.12, 1.0, 3.0);
  float c = aKind.x;
  float size = c < 0.5 ? 1.3 : c < 1.5 ? 1.7 : c < 2.5 ? 2.3 : c < 3.5 ? 3.6 : c < 4.5 ? 6.0 : 12.0;
  gl_PointSize = size * grow * uScale.y;
  vec3 tone = aKind.y > 0.5 ? vec3(0.58, 0.74, 0.86) : c > 3.5 ? vec3(1.0, 0.45, 0.35) : vec3(0.98, 1.0, 0.99);
  float strength = c < 0.5 ? 0.6 : c < 1.5 ? 0.75 : 0.95;
  vColor = vec4(tone, 1.0) * strength * uScale.z;
}`;

const fragment = `
precision mediump float;
varying vec4 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  gl_FragColor = vColor * (1.0 - smoothstep(0.38, 0.5, d));
}`;

export class LightField {
  readonly mesh: Mesh<Geometry, Shader>;
  private readonly spot = new Buffer({ data: new Float32Array(2), usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
  private readonly kind = new Buffer({ data: new Float32Array(2), usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
  private readonly shader: Shader;

  constructor() {
    this.shader = Shader.from({
      gl: { vertex, fragment },
      resources: {
        camera: {
          uCam: { value: new Float32Array(2), type: 'vec2<f32>' },
          uView: { value: new Float32Array(2), type: 'vec2<f32>' },
          uScale: { value: new Float32Array(3), type: 'vec3<f32>' },
        },
      },
    });
    const geometry = new Geometry({
      topology: 'point-list',
      attributes: { aSpot: { buffer: this.spot, format: 'float32x2' }, aKind: { buffer: this.kind, format: 'float32x2' } },
    });
    this.mesh = new Mesh({ geometry, shader: this.shader });
    this.mesh.visible = false;
  }

  show(lights: Lights) {
    const spot = new Float32Array(lights.count * 2);
    const kind = new Float32Array(lights.count * 2);
    for (let i = 0; i < lights.count; i += 1) {
      spot[i * 2] = lights.x[i]!;
      spot[i * 2 + 1] = lights.y[i]!;
      kind[i * 2] = lights.c[i]!;
      kind[i * 2 + 1] = lights.ghost[i]!;
    }
    this.spot.data = spot;
    this.kind.data = kind;
  }

  aim(x: number, y: number, zoom: number, width: number, height: number, ratio: number, strength: number) {
    const u = this.shader.resources.camera.uniforms;
    u.uCam[0] = x;
    u.uCam[1] = y;
    u.uView[0] = width;
    u.uView[1] = height;
    u.uScale[0] = zoom;
    u.uScale[1] = ratio;
    u.uScale[2] = strength;
    this.mesh.visible = strength > 0.01;
  }
}
