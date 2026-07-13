import { useState, useEffect } from 'react';
import { Copy, RefreshCw, Check, History, Settings2, Sparkles, AtSign } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from 'sonner';
import AboutSection from '@/components/AboutSection';
import { checkPasswordWithPwned } from '@/lib/pwnedPasswords';
import { appendLocalActivityEvent } from '@/lib/activityLocal';
import { copyTextToClipboardSecure } from '@/lib/clipboardSecurity';

const PASSPHRASE_WORDS = [
  'apple', 'banana', 'cherry', 'dragon', 'eagle', 'falcon', 'garden', 'harbor',
  'island', 'jungle', 'kite', 'lemon', 'mountain', 'nebula', 'ocean', 'piano',
  'quantum', 'river', 'sunset', 'tiger', 'unicorn', 'violet', 'whale', 'xenon',
  'yellow', 'zenith', 'amber', 'brave', 'crystal', 'diamond', 'emerald', 'forest'
];

const PASSWORD_CHARSETS = {
  uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lowercase: 'abcdefghijklmnopqrstuvwxyz',
  numbers: '0123456789',
  symbols: '!@#$%^&*()_+-=[]{}|;:,.<>?',
};

type UsernameOptions = {
  type: 'random-word' | 'two-words' | 'name-number';
  capitalize: boolean;
  includeNumber: boolean;
};

type GeneratedItemType = 'password' | 'passphrase' | 'username';

type GeneratorHistoryItem = {
  id: string;
  value: string;
  itemType: GeneratedItemType;
  createdAt: string;
  dayKey: string;
};

const GENERATOR_HISTORY_STORAGE_KEY = 'zerokey_generator_history_v1';
const MAX_HISTORY_ITEMS = 10;

function getLocalDayKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function saveHistoryToStorage(items: GeneratorHistoryItem[]) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(GENERATOR_HISTORY_STORAGE_KEY, JSON.stringify(items));
}

function parseStoredHistory(raw: string | null): GeneratorHistoryItem[] {
  if (!raw) return [];

  const todayKey = getLocalDayKey();

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const normalized = parsed
      .map((entry, index) => {
        if (!entry || typeof entry !== 'object') {
          if (typeof entry === 'string' && entry.trim()) {
            return {
              id: `legacy-${Date.now()}-${index}`,
              value: entry.trim(),
              itemType: 'password' as GeneratedItemType,
              createdAt: new Date().toISOString(),
              dayKey: todayKey,
            };
          }
          return null;
        }

        const value = typeof entry.value === 'string' ? entry.value.trim() : '';
        if (!value) return null;

        const itemType: GeneratedItemType =
          entry.itemType === 'passphrase' || entry.itemType === 'username' ? entry.itemType : 'password';

        const createdAt = typeof entry.createdAt === 'string' ? entry.createdAt : new Date().toISOString();
        const createdDate = new Date(createdAt);
        const safeCreatedAt = Number.isNaN(createdDate.getTime()) ? new Date().toISOString() : createdDate.toISOString();
        const dayKey = typeof entry.dayKey === 'string' ? entry.dayKey : getLocalDayKey(new Date(safeCreatedAt));

        if (dayKey !== todayKey) return null;

        return {
          id: typeof entry.id === 'string' && entry.id ? entry.id : `${Date.now()}-${index}`,
          value,
          itemType,
          createdAt: safeCreatedAt,
          dayKey,
        };
      })
      .filter((entry): entry is GeneratorHistoryItem => Boolean(entry))
      .slice(0, MAX_HISTORY_ITEMS);

    return normalized;
  } catch {
    return [];
  }
}

function loadTodayHistoryFromStorage(): GeneratorHistoryItem[] {
  if (typeof window === 'undefined') return [];
  const parsed = parseStoredHistory(localStorage.getItem(GENERATOR_HISTORY_STORAGE_KEY));
  saveHistoryToStorage(parsed);
  return parsed;
}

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

function generateRandomPassphrase(
  wordCount: number,
  options: {
    capitalize: boolean;
    includeNumber: boolean;
  }
) {
  const words = [];
  for (let i = 0; i < wordCount; i++) {
    let word = PASSPHRASE_WORDS[Math.floor(Math.random() * PASSPHRASE_WORDS.length)];
    if (options.capitalize) {
      word = word.charAt(0).toUpperCase() + word.slice(1);
    }
    words.push(word);
  }

  if (options.includeNumber) {
    words.push(Math.floor(Math.random() * 100).toString());
  }

  return words.join('-');
}

function generateRandomUsername(options: UsernameOptions) {
  const pick = () => PASSPHRASE_WORDS[Math.floor(Math.random() * PASSPHRASE_WORDS.length)];
  const format = (word: string) =>
    options.capitalize ? word.charAt(0).toUpperCase() + word.slice(1) : word.toLowerCase();
  const suffix = options.includeNumber ? `${Math.floor(Math.random() * 90 + 10)}` : '';

  if (options.type === 'two-words') {
    const first = format(pick());
    const second = format(pick());
    return `${first}.${second}${suffix}`;
  }

  if (options.type === 'name-number') {
    const first = format(pick());
    const second = format(pick());
    return `${first}${second}${suffix || Math.floor(Math.random() * 900 + 100)}`;
  }

  return `${format(pick())}${suffix}`;
}

export default function PasswordGenerator() {
  const [password, setPassword] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [username, setUsername] = useState('');
  const [length, setLength] = useState(16);
  const [wordCount, setWordCount] = useState(4);
  const [options, setOptions] = useState({
    uppercase: true,
    lowercase: true,
    numbers: true,
    symbols: true,
  });
  const [passphraseOptions, setPassphraseOptions] = useState({
    capitalize: true,
    includeNumber: true,
  });
  const [usernameOptions, setUsernameOptions] = useState<UsernameOptions>({
    type: 'random-word',
    capitalize: false,
    includeNumber: true,
  });
  const [isGenerating, setIsGenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<GeneratorHistoryItem[]>(() => loadTodayHistoryFromStorage());
  const [pwnedStatus, setPwnedStatus] = useState<{
    status: 'idle' | 'checking' | 'safe' | 'pwned' | 'unavailable';
    count: number;
  }>({
    status: 'idle',
    count: 0,
  });

  const addToHistory = (value: string, itemType: GeneratedItemType) => {
    const trimmed = value.trim();
    if (!trimmed) return;

    const now = new Date();
    const todayKey = getLocalDayKey(now);

    setHistory((prev) => {
      const todayEntries = prev.filter((entry) => entry.dayKey === todayKey);
      const nextEntries = [
        {
          id: `${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
          value: trimmed,
          itemType,
          createdAt: now.toISOString(),
          dayKey: todayKey,
        },
        ...todayEntries,
      ].slice(0, MAX_HISTORY_ITEMS);

      saveHistoryToStorage(nextEntries);
      return nextEntries;
    });
  };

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
        addToHistory(finalPassword, 'password');
        appendLocalActivityEvent({
          category: 'security',
          action: 'generator_password_generated',
          status: 'success',
          targetType: 'generator',
          targetLabel: 'Password generated',
          metadata: {
            length,
            options,
          },
        });
        setIsGenerating(false);
      }
    }, 50);
  };

  const generatePassphrase = () => {
    const newPassphrase = generateRandomPassphrase(wordCount, passphraseOptions);
    setPassphrase(newPassphrase);
    addToHistory(newPassphrase, 'passphrase');
    appendLocalActivityEvent({
      category: 'security',
      action: 'generator_passphrase_generated',
      status: 'success',
      targetType: 'generator',
      targetLabel: 'Passphrase generated',
      metadata: {
        wordCount,
        passphraseOptions,
      },
    });
  };

  const generateUsername = () => {
    const newUsername = generateRandomUsername(usernameOptions);
    setUsername(newUsername);
    addToHistory(newUsername, 'username');
    appendLocalActivityEvent({
      category: 'security',
      action: 'generator_username_generated',
      status: 'success',
      targetType: 'generator',
      targetLabel: 'Username generated',
      metadata: {
        usernameOptions,
      },
    });
  };

  const copyToClipboard = async (text: string, source: GeneratedItemType | 'history') => {
    if (!text) return;
    const copiedOk = await copyTextToClipboardSecure(text);
    if (!copiedOk) {
      toast.error('Unable to copy value.');
      return;
    }
    appendLocalActivityEvent({
      category: 'security',
      action: 'generator_value_copied',
      status: 'info',
      targetType: 'generator',
      targetLabel: source === 'history' ? 'Generator history copy' : `${source} copied`,
      metadata: { source },
    });
    setCopied(true);
    toast.success('Copied to clipboard!');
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
    setPassphrase(
      generateRandomPassphrase(4, {
        capitalize: true,
        includeNumber: true,
      })
    );
    setUsername(
      generateRandomUsername({
        type: 'random-word',
        capitalize: false,
        includeNumber: true,
      })
    );
  }, []);

  useEffect(() => {
    setHistory(loadTodayHistoryFromStorage());

    const handleStorage = (event: StorageEvent) => {
      if (event.key === GENERATOR_HISTORY_STORAGE_KEY) {
        setHistory(loadTodayHistoryFromStorage());
      }
    };
    window.addEventListener('storage', handleStorage);

    let midnightTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleMidnightCleanup = () => {
      const now = new Date();
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
      const delay = nextMidnight.getTime() - now.getTime() + 50;

      midnightTimer = setTimeout(() => {
        setHistory([]);
        saveHistoryToStorage([]);
        scheduleMidnightCleanup();
      }, delay);
    };

    scheduleMidnightCleanup();

    return () => {
      window.removeEventListener('storage', handleStorage);
      if (midnightTimer) clearTimeout(midnightTimer);
    };
  }, []);

  useEffect(() => {
    if (!password || isGenerating) {
      setPwnedStatus({ status: 'idle', count: 0 });
      return;
    }

    let active = true;
    setPwnedStatus((prev) => ({ ...prev, status: 'checking' }));

    const timeoutId = window.setTimeout(async () => {
      const result = await checkPasswordWithPwned(password);
      if (!active) return;
      if (result.unavailable) {
        setPwnedStatus({ status: 'unavailable', count: 0 });
        return;
      }
      if (result.pwned) {
        setPwnedStatus({ status: 'pwned', count: result.count });
        return;
      }
      setPwnedStatus({ status: 'safe', count: 0 });
    }, 500);

    return () => {
      active = false;
      window.clearTimeout(timeoutId);
    };
  }, [isGenerating, password]);

  const strength = getPasswordStrength();

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl lg:text-3xl font-bold text-white">Password Generator</h1>
        <p className="text-muted-foreground">Create strong, secure passwords instantly</p>
      </div>

      <Tabs defaultValue="password" className="w-full">
        <TabsList className="bg-background/40 backdrop-blur-xl shadow-glass border border-white/10 mb-6 p-1 rounded-xl">
          <TabsTrigger value="password" className="data-[state=active]:bg-primary/20 data-[state=active]:text-primary data-[state=active]:shadow-neon rounded-lg transition-all">
            <Sparkles className="w-4 h-4 mr-2" />
            Password
          </TabsTrigger>
          <TabsTrigger value="passphrase" className="data-[state=active]:bg-primary/20 data-[state=active]:text-primary data-[state=active]:shadow-neon rounded-lg transition-all">
            <Settings2 className="w-4 h-4 mr-2" />
            Passphrase
          </TabsTrigger>
          <TabsTrigger value="username" className="data-[state=active]:bg-primary/20 data-[state=active]:text-primary data-[state=active]:shadow-neon rounded-lg transition-all">
            <AtSign className="w-4 h-4 mr-2" />
            Username
          </TabsTrigger>
          <TabsTrigger value="history" className="data-[state=active]:bg-primary/20 data-[state=active]:text-primary data-[state=active]:shadow-neon rounded-lg transition-all">
            <History className="w-4 h-4 mr-2" />
            History
          </TabsTrigger>
        </TabsList>

        {/* Password Generator */}
        <TabsContent value="password" className="mt-0">
          <div className="grid lg:grid-cols-2 gap-6">
            {/* Generator */}
            <div className="p-5 md:p-6 rounded-2xl bg-background/40 backdrop-blur-3xl shadow-glass border border-white/10 relative overflow-hidden">
              {/* Decorative Glow */}
              <div className="absolute top-0 right-0 w-64 h-64 bg-primary/10 rounded-full blur-[80px] pointer-events-none mix-blend-screen" />

              {/* Display */}
              <div className="relative z-10 mb-6 p-4 rounded-xl bg-white/5 backdrop-blur-md border border-white/10 shadow-inner">
                <div className="font-mono text-xl lg:text-2xl text-white break-all tracking-wider text-center py-1 text-shadow-sm">
                  {password || 'Generating...'}
                </div>

                {/* Strength Bar */}
                <div className="mt-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-muted-foreground">Strength</span>
                    <span className={`text-xs font-medium ${strength.label === 'Weak' ? 'text-red-400' :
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

                {pwnedStatus.status !== 'idle' && (
                  <div className={`mt-4 rounded-lg border px-3 py-2 text-xs font-medium ${pwnedStatus.status === 'pwned'
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                    : pwnedStatus.status === 'safe'
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      : pwnedStatus.status === 'unavailable'
                        ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                        : 'border-slate-500/30 bg-slate-500/10 text-slate-300'
                    }`}>
                    {pwnedStatus.status === 'checking' && 'Checking breach dataset...'}
                    {pwnedStatus.status === 'safe' && 'No known breach match found for this password.'}
                    {pwnedStatus.status === 'pwned' && `Compromised: seen ${pwnedStatus.count.toLocaleString()} time(s) in breaches.`}
                    {pwnedStatus.status === 'unavailable' && 'Breach check unavailable right now.'}
                  </div>
                )}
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
                </div>

                {/* Options */}
                <div className="grid grid-cols-2 gap-3 relative z-10">
                  {Object.entries(options).map(([key, value]) => (
                    <div key={key} className="flex items-center justify-between px-4 py-3 rounded-xl bg-white/5 backdrop-blur-md border border-white/5 hover:border-white/10 hover:bg-white/10 transition-all">
                      <span className="text-sm font-medium text-slate-200 capitalize">{key}</span>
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
                <div className="flex gap-3 relative z-10 pt-1">
                  <Button
                    onClick={generatePassword}
                    disabled={isGenerating}
                    className="flex-1 h-10 text-sm font-semibold rounded-xl bg-gradient-to-r from-primary to-secondary hover:from-primary/90 hover:to-secondary/90 shadow-neon border-0 transition-all"
                  >
                    <RefreshCw className={`w-4 h-4 mr-2 ${isGenerating ? 'animate-spin' : ''}`} />
                    Generate
                  </Button>
                  <Button
                    onClick={() => copyToClipboard(password, 'password')}
                    variant="outline"
                    className="border-white/20 hover:bg-white/5 h-10 w-12 rounded-xl"
                  >
                    <div className="relative w-4 h-4">
                      <Copy className={`absolute inset-0 transition-all duration-300 transform ${copied ? 'opacity-0 scale-50 rotate-90' : 'opacity-100 scale-100 rotate-0'}`} />
                      <Check className={`absolute inset-0 text-emerald-500 transition-all duration-300 transform ${copied ? 'opacity-100 scale-100 rotate-0' : 'opacity-0 scale-150 -rotate-90'}`} />
                    </div>
                  </Button>
                </div>
              </div>
            </div>

            {/* Tips */}
            <div className="space-y-6">
              <div className="p-5 md:p-6 rounded-2xl bg-background/40 backdrop-blur-3xl shadow-glass border border-white/10">
                <h3 className="text-lg font-bold text-white mb-4">Password Tips</h3>
                <ul className="space-y-3">
                  {[
                    'Use at least 12 characters for better security',
                    'Include a mix of uppercase, lowercase, numbers, and symbols',
                    'Avoid using personal information or common words',
                    'Use a unique password for each account',
                    'Consider using a passphrase for easier memorization',
                  ].map((tip, index) => (
                    <li key={index} className="flex items-start gap-3 text-sm text-slate-300">
                      <div className="w-4 h-4 rounded-full bg-green-500/20 flex items-center justify-center flex-shrink-0 mt-0.5">
                        <Check className="w-2.5 h-2.5 text-green-500" />
                      </div>
                      {tip}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="p-5 md:p-6 rounded-2xl bg-background/40 backdrop-blur-3xl shadow-glass border border-white/10">
                <h3 className="text-lg font-bold text-white mb-4">Strength Guide</h3>
                <div className="space-y-4">
                  {[
                    { label: 'Weak', color: 'bg-red-500', desc: 'Less than 8 characters' },
                    { label: 'Fair', color: 'bg-yellow-500', desc: '8-11 characters' },
                    { label: 'Good', color: 'bg-blue-500', desc: '12-15 characters' },
                    { label: 'Strong', color: 'bg-green-500', desc: '16+ characters with mix' },
                  ].map((item, index) => (
                    <div key={index} className="flex items-center gap-3">
                      <div className={`w-3 h-3 rounded-full ${item.color}`} />
                      <span className="text-sm font-medium text-white w-16">{item.label}</span>
                      <span className="text-sm text-muted-foreground">{item.desc}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </TabsContent>

        {/* Passphrase Generator */}
        <TabsContent value="passphrase" className="mt-0">
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="p-5 md:p-6 rounded-2xl bg-background/40 backdrop-blur-3xl shadow-glass border border-white/10 relative overflow-hidden">
              <div className="absolute top-0 right-0 w-64 h-64 bg-secondary/10 rounded-full blur-[80px] pointer-events-none mix-blend-screen" />
              {/* Display */}
              <div className="relative z-10 mb-6 p-4 rounded-xl bg-white/5 backdrop-blur-md border border-white/10 shadow-inner">
                <div className="font-mono text-xl lg:text-2xl text-white break-all text-center text-shadow-sm py-1">
                  {passphrase || 'Generating...'}
                </div>
              </div>

              {/* Controls */}
              <div className="space-y-6">
                {/* Word Count Slider */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-sm text-slate-300">Number of Words</span>
                    <span className="text-sm font-mono text-cyan-400">{wordCount}</span>
                  </div>
                  <Slider
                    value={[wordCount]}
                    onValueChange={(value) => setWordCount(value[0])}
                    min={3}
                    max={10}
                    step={1}
                    className="w-full"
                  />
                </div>

                {/* Options */}
                <div className="flex flex-col sm:flex-row gap-3 relative z-10">
                  <div className="flex items-center justify-between flex-1 px-4 py-3 rounded-xl bg-white/5 backdrop-blur-md border border-white/5 hover:border-white/10 hover:bg-white/10 transition-all">
                    <span className="text-sm font-medium text-slate-200">Capitalize Words</span>
                    <Switch
                      checked={passphraseOptions.capitalize}
                      onCheckedChange={(checked) =>
                        setPassphraseOptions((prev) => ({ ...prev, capitalize: checked }))
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between flex-1 px-4 py-3 rounded-xl bg-white/5 backdrop-blur-md border border-white/5 hover:border-white/10 hover:bg-white/10 transition-all">
                    <span className="text-sm font-medium text-slate-200">Include Number</span>
                    <Switch
                      checked={passphraseOptions.includeNumber}
                      onCheckedChange={(checked) =>
                        setPassphraseOptions((prev) => ({ ...prev, includeNumber: checked }))
                      }
                    />
                  </div>
                </div>

                {/* Actions */}
                <div className="flex gap-3 relative z-10 pt-1">
                  <Button
                    onClick={generatePassphrase}
                    className="flex-1 h-10 text-sm font-semibold rounded-xl bg-gradient-to-r from-primary to-secondary hover:from-primary/90 hover:to-secondary/90 shadow-neon border-0 transition-all"
                  >
                    <RefreshCw className="w-4 h-4 mr-2" />
                    Generate Passphrase
                  </Button>
                  <Button
                    onClick={() => copyToClipboard(passphrase, 'passphrase')}
                    variant="outline"
                    className="border-white/20 hover:bg-white/5 h-10 w-12 rounded-xl"
                  >
                    <div className="relative w-4 h-4">
                      <Copy className={`absolute inset-0 transition-all duration-300 transform ${copied ? 'opacity-0 scale-50 rotate-90' : 'opacity-100 scale-100 rotate-0'}`} />
                      <Check className={`absolute inset-0 text-emerald-500 transition-all duration-300 transform ${copied ? 'opacity-100 scale-100 rotate-0' : 'opacity-0 scale-150 -rotate-90'}`} />
                    </div>
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </TabsContent>

        {/* Username Generator */}
        <TabsContent value="username" className="mt-0">
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="p-5 md:p-6 rounded-2xl bg-background/40 backdrop-blur-3xl shadow-glass border border-white/10 relative overflow-hidden">
              <div className="absolute top-0 right-0 w-64 h-64 bg-primary/10 rounded-full blur-[80px] pointer-events-none mix-blend-screen" />
              <div className="relative z-10 mb-6 p-4 rounded-xl bg-white/5 backdrop-blur-md border border-white/10 shadow-inner">
                <div className="font-mono text-xl lg:text-2xl text-white break-all text-center py-1 text-shadow-sm">
                  {username || 'Generating...'}
                </div>
              </div>

              <div className="space-y-6">
                <div className="space-y-2">
                  <label className="text-sm text-slate-300">Type</label>
                  <select
                    value={usernameOptions.type}
                    onChange={(e) =>
                      setUsernameOptions((prev) => ({
                        ...prev,
                        type: e.target.value as 'random-word' | 'two-words' | 'name-number',
                      }))
                    }
                    className="w-full rounded-xl border border-white/10 bg-white/5 backdrop-blur-md px-4 py-3.5 text-sm text-white focus:border-primary/60 hover:border-white/20 hover:bg-white/10 transition-all outline-none"
                  >
                    <option value="random-word">Random word</option>
                    <option value="two-words">Two words</option>
                    <option value="name-number">Name + number</option>
                  </select>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 relative z-10">
                  <div className="flex items-center justify-between flex-1 px-4 py-3 rounded-xl bg-white/5 backdrop-blur-md border border-white/5 hover:border-white/10 hover:bg-white/10 transition-all">
                    <span className="text-sm font-medium text-slate-200">Capitalize</span>
                    <Switch
                      checked={usernameOptions.capitalize}
                      onCheckedChange={(checked) =>
                        setUsernameOptions((prev) => ({ ...prev, capitalize: checked }))
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between flex-1 px-4 py-3 rounded-xl bg-white/5 backdrop-blur-md border border-white/5 hover:border-white/10 hover:bg-white/10 transition-all">
                    <span className="text-sm font-medium text-slate-200">Include number</span>
                    <Switch
                      checked={usernameOptions.includeNumber}
                      onCheckedChange={(checked) =>
                        setUsernameOptions((prev) => ({ ...prev, includeNumber: checked }))
                      }
                    />
                  </div>
                </div>

                <div className="flex gap-3 relative z-10 pt-1">
                  <Button
                    onClick={generateUsername}
                    className="flex-1 h-10 text-sm font-semibold rounded-xl bg-gradient-to-r from-primary to-secondary hover:from-primary/90 hover:to-secondary/90 shadow-neon border-0 transition-all"
                  >
                    <RefreshCw className="w-4 h-4 mr-2" />
                    Generate Username
                  </Button>
                  <Button
                    onClick={() => copyToClipboard(username, 'username')}
                    variant="outline"
                    className="border-white/20 hover:bg-white/5 h-10 w-12 rounded-xl"
                  >
                    <div className="relative w-4 h-4">
                      <Copy className={`absolute inset-0 transition-all duration-300 transform ${copied ? 'opacity-0 scale-50 rotate-90' : 'opacity-100 scale-100 rotate-0'}`} />
                      <Check className={`absolute inset-0 text-emerald-500 transition-all duration-300 transform ${copied ? 'opacity-100 scale-100 rotate-0' : 'opacity-0 scale-150 -rotate-90'}`} />
                    </div>
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="history" className="mt-0 relative z-10">
          <div className="grid lg:grid-cols-2 gap-6">
            {history.length > 0 ? (
              <div className="space-y-4">
                {history.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-2xl bg-background/40 backdrop-blur-3xl shadow-glass border border-white/5 hover:border-white/20 transition-all group gap-4"
                  >
                    <div className="min-w-0 pr-3">
                      <div className="text-[10px] uppercase tracking-widest text-cyan-400/80 mb-1">
                        {item.itemType}
                      </div>
                      <code className="text-white font-mono break-all">{item.value}</code>
                    </div>
                    <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0 mt-2 sm:mt-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-white/5">
                      <span className="text-xs text-slate-400 font-medium">
                        {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => copyToClipboard(item.value, 'history')}
                      >
                        <Copy className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-12 text-muted-foreground">
                <History className="w-12 h-12 mx-auto mb-4 opacity-50" />
                <p>No generated items for today</p>
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>

      <AboutSection
        title="About Password Generator"
        description="Generate passwords, passphrases, and usernames locally before you save anything."
        bullets={[
          'Use passphrases for memorability and passwords for maximum entropy.',
          'Usernames are randomized to reduce reuse and credential stuffing risk.',
          'Generator history stays for today only and auto-clears at 12:00 AM.',
        ]}
      />
    </div>
  );
}
