import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { gsap } from 'gsap';
import { ArrowRight, Shield } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function CTASection() {
  const sectionRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const buttonRef = useRef<HTMLDivElement>(null);

  // Vortex Shader Background
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl');
    if (!gl) return;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    resize();
    window.addEventListener('resize', resize);

    const vertexShaderSource = `
      attribute vec2 position;
      void main() {
        gl_Position = vec4(position, 0.0, 1.0);
      }
    `;

    const fragmentShaderSource = `
      precision mediump float;
      uniform vec2 resolution;
      uniform float time;
      uniform vec2 center;

      void main() {
        vec2 uv = gl_FragCoord.xy / resolution.xy;
        vec2 p = uv - center;
        float r = length(p);
        float a = atan(p.y, p.x);
        
        // Vortex effect
        float vortex = sin(a * 3.0 + time * 2.0 - r * 10.0) * 0.5 + 0.5;
        
        // Spiral arms
        float spiral = sin(a * 5.0 + r * 20.0 - time * 3.0) * 0.5 + 0.5;
        
        // Colors
        vec3 darkBlue = vec3(0.059, 0.09, 0.165);
        vec3 blue = vec3(0.118, 0.251, 0.686);
        vec3 cyan = vec3(0.024, 0.714, 0.831);
        
        vec3 color = darkBlue;
        color = mix(color, blue, vortex * 0.5);
        color = mix(color, cyan, spiral * 0.3 * (1.0 - r));
        
        // Center glow
        float centerGlow = smoothstep(0.5, 0.0, r);
        color += cyan * centerGlow * 0.3;
        
        // Vignette
        float vignette = 1.0 - r * 0.8;
        color *= vignette;
        
        gl_FragColor = vec4(color, 1.0);
      }
    `;

    const compileShader = (source: string, type: number) => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      return shader;
    };

    const vertexShader = compileShader(vertexShaderSource, gl.VERTEX_SHADER);
    const fragmentShader = compileShader(fragmentShaderSource, gl.FRAGMENT_SHADER);
    if (!vertexShader || !fragmentShader) return;

    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    gl.useProgram(program);

    const vertices = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);

    const positionLocation = gl.getAttribLocation(program, 'position');
    gl.enableVertexAttribArray(positionLocation);
    gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);

    const resolutionLocation = gl.getUniformLocation(program, 'resolution');
    const timeLocation = gl.getUniformLocation(program, 'time');
    const centerLocation = gl.getUniformLocation(program, 'center');

    let animationId: number;
    const render = (time: number) => {
      gl.uniform2f(resolutionLocation, canvas.width, canvas.height);
      gl.uniform1f(timeLocation, time * 0.001);
      gl.uniform2f(centerLocation, 0.5, 0.5);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      animationId = requestAnimationFrame(render);
    };
    animationId = requestAnimationFrame(render);

    return () => {
      window.removeEventListener('resize', resize);
      cancelAnimationFrame(animationId);
    };
  }, []);

  // Button heartbeat animation
  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.to(buttonRef.current, {
        scale: 1.05,
        duration: 1.5,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
      });
    }, sectionRef);

    return () => ctx.revert();
  }, []);

  return (
    <section
      ref={sectionRef}
      className="relative py-24 lg:py-32 overflow-hidden"
    >
      {/* Vortex Canvas Background */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full"
        style={{ zIndex: 0 }}
      />

      {/* Content */}
      <div className="relative z-10 max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
        <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full glass mb-8">
          <Shield className="w-4 h-4 text-cyan-400" />
          <span className="text-sm font-medium text-cyan-400">
            Join 10M+ users worldwide
          </span>
        </div>

        <h2 className="text-3xl sm:text-4xl lg:text-6xl font-bold text-white mb-6">
          Ready to Secure Your{' '}
          <span className="text-gradient">Digital Life?</span>
        </h2>

        <p className="text-lg text-muted-foreground max-w-2xl mx-auto mb-10">
          Start protecting your passwords today. It takes less than a minute to set up your secure vault.
        </p>

        <div ref={buttonRef} className="inline-block">
          <Link to="/signup">
            <Button
              size="lg"
              className="bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-700 hover:to-cyan-700 text-white px-10 py-7 text-lg font-semibold rounded-xl gap-2 group"
            >
              Get Started Free
              <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
            </Button>
          </Link>
        </div>

        <p className="text-sm text-muted-foreground mt-6">
          No credit card required. Free forever plan available.
        </p>
      </div>
    </section>
  );
}
