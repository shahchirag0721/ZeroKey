import { useState, useEffect, useRef } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Copy, RefreshCw, Check, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import { copyTextToClipboardSecure } from '@/lib/clipboardSecurity';

gsap.registerPlugin(ScrollTrigger);

const PASSWORD_CHARSETS = {
  uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lowercase: 'abcdefghijklmnopqrstuvwxyz',
  numbers: '0123456789',
  symbols: '!@#$%^&*()_+-=[]{}|;:,.<>?',
};

function getValidChars(options: {
  uppercase: boolean;
  lowercase: boolean;
  numbers: boolean;
  symbols: boolean;
}) {
  let validChars = '';
  if (options.uppercase) validChars += PASSWORD_CHARSETS.uppercase;
  if (options.lowercase) validChars += PASSWORD_CHARSETS.lowercase;
  if (options.numbers) validChars += PASSWORD_CHARSETS.numbers;
  if (options.symbols) validChars += PASSWORD_CHARSETS.symbols;
  return validChars || PASSWORD_CHARSETS.lowercase;
}

function generateRandomPassword(
  length: number,
  options: {
    uppercase: boolean;
    lowercase: boolean;
    numbers: boolean;
    symbols: boolean;
  }
) {
  const validChars = getValidChars(options);
  return Array(length)
    .fill(null)
    .map(() => validChars[Math.floor(Math.random() * validChars.length)])
    .join('');
}

export default function PasswordGeneratorSection() {
  const sectionRef = useRef<HTMLDivElement>(null);
  const displayRef = useRef<HTMLDivElement>(null);
  const [password, setPassword] = useState('');
  const [length, setLength] = useState(16);
  const [options, setOptions] = useState({
    uppercase: true,
    lowercase: true,
    numbers: true,
    symbols: true,
  });
  const [isGenerating, setIsGenerating] = useState(false);
  const [copied, setCopied] = useState(false);

  const generatePassword = () => {
    setIsGenerating(true);
    const validChars = getValidChars(options);

    // Scramble animation
    let iterations = 0;
    const maxIterations = 15;
    const interval = setInterval(() => {
      const tempPassword = Array(length)
        .fill(null)
        .map(() => validChars[Math.floor(Math.random() * validChars.length)])
        .join('');
      setPassword(tempPassword);
      iterations++;

      if (iterations >= maxIterations) {
        clearInterval(interval);
        const finalPassword = generateRandomPassword(length, options);
        setPassword(finalPassword);
        setIsGenerating(false);
      }
    }, 50);
  };

  const copyToClipboard = async () => {
    if (!password) return;
    const copiedOk = await copyTextToClipboardSecure(password);
    if (!copiedOk) {
      toast.error('Unable to copy password.');
      return;
    }
    setCopied(true);
    toast.success('Password copied to clipboard!');
    setTimeout(() => setCopied(false), 2000);
  };

  const getPasswordStrength = () => {
    if (!password) return { label: '', color: '', width: 0 };
    
    let score = 0;
    if (password.length >= 12) score += 25;
    if (password.length >= 16) score += 25;
    if (/[A-Z]/.test(password)) score += 15;
    if (/[a-z]/.test(password)) score += 15;
    if (/[0-9]/.test(password)) score += 10;
    if (/[^A-Za-z0-9]/.test(password)) score += 10;

    if (score <= 30) return { label: 'Weak', color: 'bg-red-500', width: score };
    if (score <= 60) return { label: 'Fair', color: 'bg-yellow-500', width: score };
    if (score <= 80) return { label: 'Good', color: 'bg-blue-500', width: score };
    return { label: 'Strong', color: 'bg-green-500', width: score };
  };

  useEffect(() => {
    setPassword(
      generateRandomPassword(16, {
        uppercase: true,
        lowercase: true,
        numbers: true,
        symbols: true,
      })
    );
  }, []);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.fromTo(
        sectionRef.current,
        { opacity: 0, y: 50 },
        {
          opacity: 1,
          y: 0,
          duration: 0.8,
          ease: 'power3.out',
          scrollTrigger: {
            trigger: sectionRef.current,
            start: 'top 80%',
            toggleActions: 'play none none none',
          },
        }
      );
    }, sectionRef);

    return () => ctx.revert();
  }, []);

  const strength = getPasswordStrength();

  return (
    <section
      id="generator"
      ref={sectionRef}
      className="relative py-24 lg:py-32 overflow-hidden"
    >
      {/* Background */}
      <div className="absolute inset-0">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[800px] bg-blue-500/10 rounded-full blur-3xl" />
      </div>

      <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid lg:grid-cols-2 gap-12 lg:gap-16 items-center">
          {/* Left: Content */}
          <div>
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full glass mb-6">
              <Settings2 className="w-4 h-4 text-cyan-400" />
              <span className="text-sm font-medium text-cyan-400">Security Forge</span>
            </div>

            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-white mb-6">
              Generate{' '}
              <span className="text-gradient">Unbreakable</span> Passwords
            </h2>

            <p className="text-lg text-muted-foreground mb-8">
              Create strong, unique passwords instantly. Customize length and complexity to match any security requirement.
            </p>

            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-6 h-6 rounded-full bg-green-500/20 flex items-center justify-center">
                  <Check className="w-4 h-4 text-green-500" />
                </div>
                <span className="text-slate-300">Up to 64 characters long</span>
              </div>
              <div className="flex items-center gap-3">
                <div className="w-6 h-6 rounded-full bg-green-500/20 flex items-center justify-center">
                  <Check className="w-4 h-4 text-green-500" />
                </div>
                <span className="text-slate-300">Include symbols, numbers, and mixed case</span>
              </div>
              <div className="flex items-center gap-3">
                <div className="w-6 h-6 rounded-full bg-green-500/20 flex items-center justify-center">
                  <Check className="w-4 h-4 text-green-500" />
                </div>
                <span className="text-slate-300">Real-time strength indicator</span>
              </div>
            </div>
          </div>

          {/* Right: Generator */}
          <div className="relative">
            <div className="p-6 lg:p-8 rounded-2xl glass-strong border border-white/10">
              {/* Password Display */}
              <div
                ref={displayRef}
                className="relative mb-6 p-4 lg:p-6 rounded-xl bg-slate-900/80 border border-white/10"
              >
                <div className="font-mono text-xl lg:text-2xl text-white break-all tracking-wider">
                  {password || 'Generating...'}
                </div>
                
                {/* Strength Bar */}
                <div className="mt-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-muted-foreground">Strength</span>
                    <span className={`text-xs font-medium ${
                      strength.label === 'Weak' ? 'text-red-400' :
                      strength.label === 'Fair' ? 'text-yellow-400' :
                      strength.label === 'Good' ? 'text-blue-400' :
                      strength.label === 'Strong' ? 'text-green-400' : 'text-muted-foreground'
                    }`}>
                      {strength.label}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-700 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-500 ${strength.color}`}
                      style={{ width: `${strength.width}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Controls */}
              <div className="space-y-6">
                {/* Length Slider */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-sm text-slate-300">Password Length</span>
                    <span className="text-sm font-mono text-cyan-400">{length}</span>
                  </div>
                  <Slider
                    value={[length]}
                    onValueChange={(value) => setLength(value[0])}
                    min={8}
                    max={64}
                    step={1}
                    className="w-full"
                  />
                  <div className="flex justify-between mt-1 text-xs text-muted-foreground">
                    <span>8</span>
                    <span>64</span>
                  </div>
                  <p className="mt-2 text-xs text-slate-400">
                    Drag the line to adjust password length precisely.
                  </p>
                </div>

                {/* Options */}
                <div className="grid grid-cols-2 gap-4">
                  {Object.entries(options).map(([key, value]) => (
                    <div key={key} className="flex items-center justify-between p-3 rounded-lg bg-slate-800/50">
                      <span className="text-sm text-slate-300 capitalize">{key}</span>
                      <Switch
                        checked={value}
                        onCheckedChange={(checked) =>
                          setOptions((prev) => ({ ...prev, [key]: checked }))
                        }
                      />
                    </div>
                  ))}
                </div>

                {/* Actions */}
                <div className="flex gap-3">
                  <Button
                    onClick={generatePassword}
                    disabled={isGenerating}
                    className="flex-1 bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-700 hover:to-cyan-700"
                  >
                    <RefreshCw className={`w-4 h-4 mr-2 ${isGenerating ? 'animate-spin' : ''}`} />
                    Generate
                  </Button>
                  <Button
                    onClick={copyToClipboard}
                    variant="outline"
                    className="border-white/20 hover:bg-white/5"
                  >
                    {copied ? (
                      <Check className="w-4 h-4 text-green-500" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </Button>
                </div>
              </div>
            </div>

            {/* Decorative */}
            <div className="absolute -top-4 -right-4 w-24 h-24 bg-cyan-500/20 rounded-full blur-2xl" />
            <div className="absolute -bottom-4 -left-4 w-24 h-24 bg-blue-500/20 rounded-full blur-2xl" />
          </div>
        </div>
      </div>
    </section>
  );
}
