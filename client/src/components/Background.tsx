import { useEffect, useRef } from 'react';

const VERT = `
attribute vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }
`;

// Posterised, slowly turning swirl. Rendered at low resolution and scaled up with
// nearest-neighbour filtering so it looks like chunky pixels.
const FRAG = `
precision mediump float;
uniform vec2 res;
uniform float t;
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * res) / min(res.x, res.y);
  float r = length(uv);
  float a = atan(uv.y, uv.x) + t * 0.07 + 1.4 / (r + 0.45);
  vec2 q = vec2(cos(a), sin(a)) * r * 3.2;
  for (int i = 0; i < 4; i++) {
    q += 0.55 * vec2(sin(q.y * 1.25 + t * 0.31), cos(q.x * 1.05 - t * 0.23));
  }
  float m = 0.62 * (0.5 + 0.5 * sin(q.x + q.y)) + 0.38 * (0.5 + 0.5 * sin(length(q) * 1.6 - t * 0.4));
  m = floor(m * 7.0) / 7.0;
  vec3 dark = vec3(0.24, 0.02, 0.05);
  vec3 mid  = vec3(0.62, 0.07, 0.10);
  vec3 lite = vec3(0.90, 0.24, 0.22);
  vec3 col = mix(dark, mid, smoothstep(0.05, 0.55, m));
  col = mix(col, lite, smoothstep(0.62, 1.0, m));
  col *= 1.0 - 0.5 * smoothstep(0.35, 1.25, r);
  gl_FragColor = vec4(col, 1.0);
}
`;

/** Full-screen animated backdrop. Falls back to the CSS gradient on body if WebGL is unavailable. */
export function Background() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const gl = canvas.getContext('webgl', { antialias: false, powerPreference: 'low-power' });
    if (!gl) return;

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const uRes = gl.getUniformLocation(prog, 'res');
    const uT = gl.getUniformLocation(prog, 't');

    const PIXEL = 5; // one background pixel = 5 CSS pixels
    const resize = () => {
      canvas.width = Math.max(1, Math.ceil(window.innerWidth / PIXEL));
      canvas.height = Math.max(1, Math.ceil(window.innerHeight / PIXEL));
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    resize();
    window.addEventListener('resize', resize);

    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const start = performance.now() - 40_000; // start mid-swirl, not at t=0
    let raf = 0;
    let last = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (now - last < 33 || document.hidden) return; // ~30 fps is plenty
      last = now;
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uT, (now - start) / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (still) cancelAnimationFrame(raf);
    };
    raf = requestAnimationFrame(draw);
    canvas.classList.add('ready');

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <>
      <canvas ref={ref} className="bg-swirl" aria-hidden />
      <div className="crt" aria-hidden />
    </>
  );
}
