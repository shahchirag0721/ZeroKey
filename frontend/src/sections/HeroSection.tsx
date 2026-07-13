import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { gsap } from 'gsap';
import { ArrowRight, Key, Lock, Shield, Zap, Fingerprint } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function HeroSection() {
  const heroRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const subtitleRef = useRef<HTMLParagraphElement>(null);
  const ctaRef = useRef<HTMLDivElement>(null);
  const dashboardRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // WebGL Shader Background - Encrypted Mesh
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

    // Vertex shader
    const vertexShaderSource = `
      attribute vec2 position;
      void main() {
        gl_Position = vec4(position, 0.0, 1.0);
      }
    `;

    // Fragment shader - Encrypted Key Pattern
    const fragmentShaderSource = `
      precision mediump float;
      uniform vec2 resolution;
      uniform float time;
      uniform vec2 mouse;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        vec2 uv = gl_FragCoord.xy / resolution.xy;
        vec2 p = uv * 4.0;
        
        float t = time * 0.2;
        
        // Create flowing key pattern
        float n1 = noise(p + t);
        float n2 = noise(p * 2.0 - t * 0.5);
        float n3 = noise(p * 0.5 + t * 0.3);
        
        // Mouse influence
        vec2 mouseInfluence = (mouse - uv) * 0.5;
        float dist = length(mouseInfluence);
        float mouseGlow = smoothstep(0.8, 0.0, dist) * 0.4;
        
        // Color palette - dark blue base with cyan/blue accents
        vec3 darkBlue = vec3(0.039, 0.063, 0.114);
        vec3 blue = vec3(0.071, 0.153, 0.427);
        vec3 cyan = vec3(0.024, 0.714, 0.831);
        vec3 purple = vec3(0.294, 0.106, 0.573);
        
        vec3 color = darkBlue;
        color = mix(color, blue, n1 * 0.5);
        color = mix(color, cyan, n2 * 0.3 + mouseGlow);
        color = mix(color, purple, n3 * 0.15);
        
        // Add hexagonal grid pattern (key-like structure)
        vec2 hexUV = uv * 8.0;
        float hex = abs(sin(hexUV.x * 3.14159)) * abs(sin(hexUV.y * 3.14159));
        hex = smoothstep(0.95, 1.0, hex) * 0.08;
        color += cyan * hex;
        
        // Vignette
        float vignette = 1.0 - length(uv - 0.5) * 0.7;
        color *= vignette;
        
        gl_FragColor = vec4(color, 1.0);
      }
    `;

    // Compile shaders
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

    // Create buffer
    const vertices = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);

    const positionLocation = gl.getAttribLocation(program, 'position');
    gl.enableVertexAttribArray(positionLocation);
    gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);

    // Uniforms
    const resolutionLocation = gl.getUniformLocation(program, 'resolution');
    const timeLocation = gl.getUniformLocation(program, 'time');
    const mouseLocation = gl.getUniformLocation(program, 'mouse');

    let mouseX = 0.5;
    let mouseY = 0.5;
    const handleMouseMove = (e: MouseEvent) => {
      mouseX = e.clientX / window.innerWidth;
      mouseY = 1.0 - e.clientY / window.innerHeight;
    };
    window.addEventListener('mousemove', handleMouseMove);

    let animationId: number;
    const render = (time: number) => {
      gl.uniform2f(resolutionLocation, canvas.width, canvas.height);
      gl.uniform1f(timeLocation, time * 0.001);
      gl.uniform2f(mouseLocation, mouseX, mouseY);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      animationId = requestAnimationFrame(render);
    };
    animationId = requestAnimationFrame(render);

    return () => {
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', handleMouseMove);
      cancelAnimationFrame(animationId);
    };
  }, []);

  // GSAP Animations
  useEffect(() => {
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });

      tl.fromTo(
        titleRef.current,
        { y: 100, opacity: 0 },
        { y: 0, opacity: 1, duration: 1 }
      )
        .fromTo(
          subtitleRef.current,
          { x: -50, opacity: 0 },
          { x: 0, opacity: 1, duration: 0.8 },
          '-=0.6'
        )
        .fromTo(
          ctaRef.current,
          { scale: 0.8, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.8, ease: 'elastic.out(1, 0.5)' },
          '-=0.4'
        )
        .fromTo(
          dashboardRef.current,
          { rotateX: 45, y: 100, opacity: 0 },
          { rotateX: 0, y: 0, opacity: 1, duration: 1.2 },
          '-=0.8'
        );
    }, heroRef);

    return () => ctx.revert();
  }, []);

  return (
    <section
      ref={heroRef}
      className="relative min-h-screen flex items-center justify-center overflow-hidden pt-20"
    >
      {/* WebGL Canvas Background */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full"
        style={{ zIndex: 0 }}
      />

      {/* Content */}
      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
        <div className="text-center mb-16">
          {/* Badge */}
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-border bg-background mb-8 animate-on-scroll">
            <Fingerprint className="w-4 h-4 text-primary" />
            <span className="text-sm font-medium text-foreground">Zero-Knowledge Security</span>
          </div>

          {/* Title */}
          <h1
            ref={titleRef}
            className="text-4xl sm:text-5xl lg:text-7xl font-extrabold tracking-tight mb-6"
          >
            <span className="text-foreground">Your Passwords.</span>
            <br />
            <span className="text-primary">Your Keys.</span>
            <br />
            <span className="text-foreground text-3xl sm:text-4xl lg:text-5xl">Zero Knowledge.</span>
          </h1>

          {/* Subtitle */}
          <p
            ref={subtitleRef}
            className="text-lg sm:text-xl text-muted-foreground max-w-2xl mx-auto mb-10"
          >
            ZeroKey Password Manager encrypts your saved password values on-device before sync. 
            Military-grade AES-256 encryption with Argon2id key derivation. 
            Your master password never leaves your device.
          </p>

          {/* CTA Buttons */}
          <div ref={ctaRef} className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link to="/signup">
              <Button
                size="lg"
                className="bg-primary hover:bg-primary/90 text-primary-foreground px-8 py-6 text-lg font-semibold rounded-xl gap-2 group"
              >
                <Key className="w-5 h-5" />
                Create Your Vault
                <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
              </Button>
            </Link>
            <Link to="/login">
              <Button
                size="lg"
                variant="outline"
                className="border-border hover:bg-muted px-8 py-6 text-lg font-semibold rounded-xl gap-2"
              >
                <Lock className="w-5 h-5" />
                Unlock Vault
              </Button>
            </Link>
          </div>

          {/* Trust Badges */}
          <div className="flex flex-wrap items-center justify-center gap-6 mt-12 text-sm text-muted-foreground">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-green-400" />
              <span>AES-256 Encryption</span>
            </div>
            <div className="flex items-center gap-2">
              <Key className="w-4 h-4 text-primary" />
              <span>Argon2id Key Derivation</span>
            </div>
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-primary" />
              <span>Zero-Knowledge</span>
            </div>
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-yellow-400" />
              <span>Auto-fill</span>
            </div>
          </div>
        </div>

        {/* Vault Preview */}
        <div
          ref={dashboardRef}
          className="relative mx-auto max-w-5xl perspective-1000"
          style={{ transformStyle: 'preserve-3d' }}
        >
          <div className="relative rounded-2xl overflow-hidden border border-border bg-card">
            {/* Mock Vault UI */}
            <div className="bg-card p-6">
              {/* Header */}
              <div className="flex items-center justify-between mb-6 pb-6 border-b border-border">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-primary/20 flex items-center justify-center">
                    <Key className="w-5 h-5 text-primary" />
                  </div>
                  <div>
                    <span className="text-lg font-bold text-foreground">My Vault</span>
                    <span className="ml-2 px-2 py-0.5 rounded-full bg-green-500/20 text-green-400 text-xs font-medium">Encrypted</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-green-500/20">
                  <div className="w-3 h-3 rounded-full bg-green-500 animate-pulse" />
                  <span className="text-xs text-green-400 font-medium">Master Key Active</span>
                </div>
              </div>

              {/* Search Bar */}
              <div className="flex items-center gap-4 mb-6">
                <div className="flex-1 h-10 rounded-lg bg-muted flex items-center px-4 border border-border">
                  <span className="text-muted-foreground text-sm">Search encrypted vault...</span>
                </div>
                <div className="h-10 px-4 rounded-lg bg-primary flex items-center cursor-pointer">
                  <span className="text-primary-foreground text-sm font-medium">+ Add Item</span>
                </div>
              </div>

              {/* Password List */}
              <div className="space-y-3">
                {[
                  { name: 'Google', email: 'user@gmail.com', color: 'bg-red-500', strength: 'Strong' },
                  { name: 'GitHub', email: 'developer@github.com', color: 'bg-muted', strength: 'Strong' },
                  { name: 'Netflix', email: 'viewer@netflix.com', color: 'bg-red-600', strength: 'Medium' },
                  { name: 'Spotify', email: 'listener@spotify.com', color: 'bg-green-500', strength: 'Strong' },
                ].map((item, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between p-4 rounded-xl bg-muted border border-border hover:bg-muted/80 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-lg ${item.color} flex items-center justify-center text-foreground font-bold`}>
                        {item.name[0]}
                      </div>
                      <div>
                        <p className="text-foreground font-medium">{item.name}</p>
                        <p className="text-muted-foreground text-sm">{item.email}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className={`text-xs px-2 py-1 rounded-full font-medium ${
                        item.strength === 'Strong' ? 'bg-green-500/20 text-green-400' : 'bg-yellow-500/20 text-yellow-400'
                      }`}>
                        {item.strength}
                      </span>
                      <div className="w-24 h-2 rounded-full bg-muted border border-border overflow-hidden">
                        <div className={`h-full ${
                          item.strength === 'Strong' ? 'bg-green-500' : 'bg-yellow-500'
                        }`} style={{ width: item.strength === 'Strong' ? '90%' : '60%' }} />
                      </div>
                      <Lock className="w-4 h-4 text-muted-foreground" />
                    </div>
                  </div>
                ))}
              </div>

              {/* Encryption Footer */}
              <div className="mt-6 pt-4 border-t border-border flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Shield className="w-4 h-4" />
                  <span>Password field encrypted with AES-256-GCM</span>
                </div>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Fingerprint className="w-4 h-4" />
                  <span>Master Key: Active</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
