// Effet WebGL 1 : halo animé et éclats, chargé seulement au premier usage.
// Toute erreur de contexte ou de compilation lève, et l'overlay retombe sur Canvas puis DOM.

import type { MountedVictoryEffect, VictoryEffect, VictoryEffectContext } from './effect.ts';

const DURATION_MS = 3600;

const VERTEX = 'attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }';

const FRAGMENT = `
precision mediump float;
uniform float uTime;
uniform vec2 uSize;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec2 centered = uv - 0.5;
  float glow = smoothstep(0.55, 0.0, length(centered)) * (0.55 + 0.45 * sin(uTime * 2.5));
  float cell = fract(sin(dot(floor(uv * 48.0), vec2(12.9898, 78.233))) * 43758.5453);
  float spark = step(0.986, cell) * (0.5 + 0.5 * sin(uTime * 4.0 + cell * 20.0));
  vec3 color = mix(vec3(0.12, 0.42, 0.95), vec3(0.62, 0.95, 1.0), spark);
  gl_FragColor = vec4(color, clamp(glow * 0.5 + spark * 0.4, 0.0, 0.9));
}
`;

const compile = (gl: WebGLRenderingContext, type: number, source: string): WebGLShader => {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('shader indisponible');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    throw new Error('compilation de shader échouée');
  }
  return shader;
};

export const shaderEffect: VictoryEffect = {
  mount(host: HTMLElement, ctx: VictoryEffectContext): MountedVictoryEffect {
    const canvas = document.createElement('canvas');
    canvas.className = 'fx-shader';
    const gl = canvas.getContext('webgl');
    if (!gl) throw new Error('webgl indisponible');
    host.append(canvas);

    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(Math.max(1, window.innerWidth) * ratio);
    canvas.height = Math.round(Math.max(1, window.innerHeight) * ratio);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram();
    if (!program) throw new Error('programme indisponible');
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('liaison de shader échouée');
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const attribute = gl.getAttribLocation(program, 'a');
    gl.enableVertexAttribArray(attribute);
    gl.vertexAttribPointer(attribute, 2, gl.FLOAT, false, 0, 0);

    const time = gl.getUniformLocation(program, 'uTime');
    const size = gl.getUniformLocation(program, 'uSize');
    gl.uniform2f(size, canvas.width, canvas.height);

    const start = performance.now();
    const draw = (now: number): void => {
      gl.uniform1f(time, (now - start) / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    let frame = 0;
    if (ctx.reducedMotion) {
      draw(start);
    } else {
      const tick = (now: number): void => {
        draw(now);
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }

    let disposed = false;
    const dispose = (): void => {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(frame);
      gl.deleteShader(vertex);
      gl.deleteShader(fragment);
      gl.deleteProgram(program);
      gl.deleteBuffer(buffer);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove();
    };
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      dispose();
    });

    return { durationMs: DURATION_MS, dispose };
  },
};
