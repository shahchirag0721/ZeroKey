import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import { useState, useEffect, useRef } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Copy, RefreshCw, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import { copyTextToClipboardSecure } from '@/lib/clipboardSecurity';
import { securePick, secureRandomString } from '@/lib/cryptoRandom';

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
  return secureRandomString(length, validChars);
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

    let iterations = 0;
    const maxIterations = 15;
    const interval = setInterval(() => {
      const tempPassword = Array(length)
        .fill(null)
        .map(() => securePick(validChars))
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
    if (score <= 60) return { label: 'Fair', color: 'bg-yellow-600', width: score };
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
        { opacity: 0, y: 30 },
        {
          opacity: 1,
          y: 0,
          duration: 0.6,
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
      className="bg-white py-20 px-6"
    >
      <div className="max-w-[1248px] mx-auto">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">

          <div>
            <h2 className="text-5xl font-light tracking-tight text-[#1A1A1A] mb-6">
              Generate Unbreakable Passwords
            </h2>
            <p className="text-lg text-[#3D3D3D] mb-8">
              Create strong, unique passwords instantly. Customize length and complexity to match any security requirement.
            </p>
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <Check className="w-5 h-5 text-[#145FE4] flex-shrink-0" />
                <span className="text-[#3D3D3D]">Up to 64 characters long</span>
              </div>
              <div className="flex items-center gap-3">
                <Check className="w-5 h-5 text-[#145FE4] flex-shrink-0" />
                <span className="text-[#3D3D3D]">Include symbols, numbers, and mixed case</span>
              </div>
              <div className="flex items-center gap-3">
                <Check className="w-5 h-5 text-[#145FE4] flex-shrink-0" />
                <span className="text-[#3D3D3D]">Real-time strength indicator</span>
              </div>
            </div>
          </div>

          <div>
            <div className="bg-[#F5F5F5] rounded-2xl p-8 border border-gray-200">

              <div
                ref={displayRef}
                className="bg-white border border-gray-200 p-4 rounded-xl mb-6"
              >
                <div className="font-mono text-lg text-[#1A1A1A] break-all tracking-wider mb-4">
                  {password || 'Generating...'}
                </div>
                
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-[#3D3D3D]">Strength</span>
                    <span className={`text-xs font-medium ${
                      strength.label === 'Weak' ? 'text-red-500' :
                      strength.label === 'Fair' ? 'text-yellow-600' :
                      strength.label === 'Good' ? 'text-blue-500' :
                      strength.label === 'Strong' ? 'text-green-500' : 'text-[#3D3D3D]'
                    }`}>
                      {strength.label}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-gray-200 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-500 ${strength.color}`}
                      style={{ width: `${strength.width}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-6">
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-sm text-[#3D3D3D]">Password Length</span>
                    <span className="text-sm font-mono text-[#145FE4]">{length}</span>
                  </div>
                  <Slider
                    value={[length]}
                    onValueChange={(value) => setLength(value[0])}
                    min={8}
                    max={64}
                    step={1}
                    className="w-full"
                  />
                  <div className="flex justify-between mt-1 text-xs text-gray-500">
                    <span>8</span>
                    <span>64</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  {Object.entries(options).map(([key, value]) => (
                    <div key={key} className="flex items-center justify-between p-3 rounded-lg bg-white border border-gray-200">
                      <span className="text-sm text-[#3D3D3D] capitalize">{key}</span>
                      <Switch
                        checked={value}
                        onCheckedChange={(checked) =>
                          setOptions((prev) => ({ ...prev, [key]: checked }))
                        }
                      />
                    </div>
                  ))}
                </div>

                <div className="flex gap-3">
                  <Button
                    onClick={generatePassword}
                    disabled={isGenerating}
                    className="flex-1 bg-[#145FE4] text-white hover:bg-[#145FE4]/90 rounded-full h-11"
                  >
                    {isGenerating ? <ZeroKeyMark  className="w-4 h-4 mr-2" /> : <RefreshCw  className="w-4 h-4 mr-2" />}
                    Generate
                  </Button>
                  <Button
                    onClick={copyToClipboard}
                    variant="outline"
                    className="border-gray-300 hover:bg-gray-50 rounded-full h-11 px-6 text-[#1A1A1A]"
                  >
                    {copied ? (
                      <Check className="w-4 h-4 text-green-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
