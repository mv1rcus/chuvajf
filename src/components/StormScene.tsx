import { useEffect, useRef } from "react";

/**
 * Cena 3D de tempestade (WebGL puro, sem dependência nova):
 * aurora volumétrica ciano→índigo, anéis de varredura em profundidade
 * e chuva caindo em camadas, reagindo a ponteiro e rolagem.
 * Leve no celular: DPR limitado, pausa com aba escondida,
 * quadro estático com prefers-reduced-motion e fallback em CSS
 * (o fundo da página) se WebGL não estiver disponível.
 */
const VERT = `
attribute vec2 p;
void main(){ gl_Position = vec4(p, 0.0, 1.0); }
`;

const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uPointer;
uniform float uScroll;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.55;
  for(int i = 0; i < 5; i++){ v += a * noise(p); p = p * 2.03 + vec2(11.3, 7.7); a *= 0.55; }
  return v;
}
// Chuva em uma camada: riscos verticais rápidos com profundidade.
float rainLayer(vec2 uv, float scale, float speed, float seed){
  vec2 g = vec2(uv.x * scale, uv.y * scale * 0.32 + uTime * speed + seed);
  vec2 id = vec2(floor(g.x), floor(g.y));
  float h = hash(id + seed);
  float x = fract(g.x) - 0.5;
  float y = fract(g.y);
  float len = 0.35 + h * 0.5;
  float streak = smoothstep(0.06, 0.0, abs(x + (h - 0.5) * 0.3))
               * smoothstep(0.0, len, y) * smoothstep(len + 0.25, len, y);
  return streak * step(0.55, h);
}
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 asp = vec2(uRes.x / uRes.y, 1.0);
  vec2 p = (uv - 0.5) * asp;
  vec2 par = uPointer * 0.06;
  float t = uTime * 0.05;

  // Aurora volumétrica: fbm deformado, luz ambiente ciano -> índigo.
  vec2 q = p * 1.6 + vec2(t * 0.7, -t * 0.35) + par;
  float warp = fbm(q + fbm(q + vec2(1.7, 9.2)));
  float aurora = fbm(q * 1.4 + warp * 1.8);
  aurora = pow(smoothstep(0.25, 1.05, aurora), 1.6);
  float horizon = smoothstep(-0.75, 0.85, p.y + uScroll * 0.25);
  vec3 cyan = vec3(0.10, 0.85, 0.78);
  vec3 indigo = vec3(0.30, 0.36, 0.95);
  vec3 col = mix(cyan, indigo, clamp(uv.x + warp * 0.45, 0.0, 1.0));
  vec3 bg = mix(vec3(0.012, 0.035, 0.055), vec3(0.004, 0.012, 0.025), uv.y);
  col = bg + col * aurora * (0.16 + 0.30 * horizon);

  // Anéis de varredura em profundidade atrás do radar.
  vec2 c = p - vec2(0.0, 0.28) - par * 1.6;
  float d = length(c * vec2(1.0, 1.35));
  float rings = smoothstep(0.012, 0.0, abs(fract(d * 3.2 - uTime * 0.07) - 0.5) / 3.2)
              * smoothstep(1.15, 0.15, d);
  float sweep = pow(max(0.0, cos(atan(c.y, c.x) - uTime * 0.45)), 24.0)
              * smoothstep(1.05, 0.1, d) * smoothstep(0.03, 0.25, d);
  col += cyan * (rings * 0.10 + sweep * 0.16);

  // Chuva em três profundidades, mais forte no topo da página.
  float rainFade = clamp(1.15 - uScroll * 1.4, 0.25, 1.0);
  vec2 ruv = uv + vec2(uPointer.x * 0.012, 0.0);
  col += vec3(0.55, 0.85, 0.9) * rainLayer(ruv, 90.0, 1.15, 3.1) * 0.10 * rainFade;
  col += vec3(0.65, 0.92, 0.95) * rainLayer(ruv, 55.0, 1.7, 7.7) * 0.16 * rainFade;
  col += vec3(0.8, 0.98, 1.0) * rainLayer(ruv, 30.0, 2.5, 13.3) * 0.22 * rainFade;

  // Vinheta para profundidade.
  col *= 1.0 - dot(p, p) * 0.42;
  gl_FragColor = vec4(col, 1.0);
}
`;

export function StormScene() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false });
    if (!gl) return; // fallback: fundo em CSS da página

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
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
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const uRes = gl.getUniformLocation(prog, "uRes");
    const uTime = gl.getUniformLocation(prog, "uTime");
    const uPointer = gl.getUniformLocation(prog, "uPointer");
    const uScroll = gl.getUniformLocation(prog, "uScroll");

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    let raf = 0;
    let running = true;
    const start = performance.now();

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, window.innerWidth < 700 ? 1.35 : 1.5);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    const draw = (now: number) => {
      pointer.x += (pointer.tx - pointer.x) * 0.045;
      pointer.y += (pointer.ty - pointer.y) * 0.045;
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, reduced ? 12 : (now - start) / 1000);
      gl.uniform2f(uPointer, pointer.x, pointer.y);
      gl.uniform1f(uScroll, Math.min(1, window.scrollY / Math.max(1, window.innerHeight)));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (running && !reduced) raf = requestAnimationFrame(draw);
    };
    const onPointer = (e: PointerEvent) => {
      pointer.tx = (e.clientX / window.innerWidth - 0.5) * 2;
      pointer.ty = (e.clientY / window.innerHeight - 0.5) * -2;
    };
    const onVis = () => {
      if (document.hidden) {
        running = false;
        cancelAnimationFrame(raf);
      } else if (!running && !reduced) {
        running = true;
        raf = requestAnimationFrame(draw);
      }
    };

    resize();
    raf = requestAnimationFrame(draw);
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointer, { passive: true });
    document.addEventListener("visibilitychange", onVis);
    return () => {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointer);
      document.removeEventListener("visibilitychange", onVis);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, []);

  return <canvas ref={ref} className="storm-scene" aria-hidden="true" />;
}
