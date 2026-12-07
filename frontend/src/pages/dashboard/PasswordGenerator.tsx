import { useState, useEffect, useRef } from 'react';
import GeneratorWorkspace from '@/components/workspace/GeneratorWorkspace';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import { toast } from 'sonner';
import { checkPasswordWithPwned } from '@/lib/pwnedPasswords';
import { appendLocalActivityEvent } from '@/lib/activityLocal';
import { copyTextToClipboardSecure } from '@/lib/clipboardSecurity';
import { securePick, secureRandomId, secureRandomInt, secureRandomString } from '@/lib/cryptoRandom';
import { EFF_LONG_WORDLIST } from '@/lib/security/eff-long-wordlist';
import {
  GENERATOR_HISTORY_UPDATED_EVENT,
  isGeneratorHistoryStorageEvent,
  readGeneratorHistory,
  saveGeneratorHistory,
  type GeneratedItemType,
  type GeneratorHistoryItem,
} from '@/lib/generatorHistory';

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

type PasswordOptions = {
  uppercase: boolean;
  lowercase: boolean;
  numbers: boolean;
  symbols: boolean;
};

function getEnabledCharsets(options: PasswordOptions) {
  const names = Object.keys(PASSWORD_CHARSETS) as (keyof PasswordOptions)[];
  const enabled = names.filter((name) => options[name]).map((name) => PASSWORD_CHARSETS[name]);
  return enabled.length ? enabled : [PASSWORD_CHARSETS.lowercase];
}

function generateRandomPassword(
  length: number,
  options: PasswordOptions,
) {
  const charsets = getEnabledCharsets(options);
  if (length < charsets.length) throw new Error('Password length cannot fit the selected character sets.');
  const alphabet = charsets.join('');
  let password: string;
  // Rejection sampling stays uniform over passwords that use every enabled set.
  do {
    password = secureRandomString(length, alphabet);
  } while (!charsets.every((charset) => [...password].some((character) => charset.includes(character))));
  return password;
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
    let word = securePick(EFF_LONG_WORDLIST);
    if (options.capitalize) {
      word = word.charAt(0).toUpperCase() + word.slice(1);
    }
    words.push(word);
  }

  if (options.includeNumber) {
    words.push(secureRandomInt(100).toString().padStart(2, '0'));
  }

  return words.join('-');
}

function generateRandomUsername(options: UsernameOptions) {
  const pick = () => securePick(EFF_LONG_WORDLIST);
  const format = (word: string) =>
    options.capitalize ? word.charAt(0).toUpperCase() + word.slice(1) : word.toLowerCase();
  const suffix = options.includeNumber ? `${secureRandomInt(90) + 10}` : '';

  if (options.type === 'two-words') {
    const first = format(pick());
    const second = format(pick());
    return `${first}.${second}${suffix}`;
  }

  if (options.type === 'name-number') {
    const first = format(pick());
    const second = format(pick());
    return `${first}${second}${suffix || secureRandomInt(900) + 100}`;
  }

  return `${format(pick())}${suffix}`;
}

export default function PasswordGenerator() {
  const { isUnlocked, encryptSecret, decryptSecret } = useVaultKey();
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
  const generationTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (generationTimer.current !== null) clearInterval(generationTimer.current);
    };
  }, []);
  const [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<GeneratorHistoryItem[]>([]);
  const [historyStatus, setHistoryStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [pwnedStatus, setPwnedStatus] = useState<{
    status: 'idle' | 'checking' | 'safe' | 'pwned' | 'unavailable';
    count: number;
  }>({
    status: 'idle',
    count: 0,
  });

  const addToHistory = async (itemType: GeneratedItemType, value: string) => {
    try {
      await saveGeneratorHistory({
        id: secureRandomId('generator-history'),
        itemType,
        createdAt: new Date().toISOString(),
        value,
      }, encryptSecret);
    } catch {
      if (mounted.current) toast.warning('Unable to save this value to Generator History. You can still copy it here.');
    }
  };

  const generatePassword = () => {
    const finalPassword = generateRandomPassword(length, options);
    if (generationTimer.current !== null) clearInterval(generationTimer.current);
    const saving = addToHistory('password', finalPassword);
    setIsGenerating(true);
    const validChars = getEnabledCharsets(options).join('');

    // Scramble animation
    let iterations = 0;
    const maxIterations = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 10;
    const interval = setInterval(() => {
      const tempPassword = Array(length)
        .fill(null)
        .map(() => securePick(validChars))
        .join('');
      setPassword(tempPassword);
      iterations++;

      if (iterations >= maxIterations) {
        clearInterval(interval);
        void saving.then(() => {
          if (!mounted.current || generationTimer.current !== interval) return;
          generationTimer.current = null;
          setPassword(finalPassword);
          appendLocalActivityEvent({
            category: 'security',
            action: 'generator_password_generated',
            status: 'success',
            targetType: 'generator',
            targetLabel: 'Password generated',
            metadata: { length, options },
          });
          setIsGenerating(false);
        });
      }
    }, 50);
    generationTimer.current = interval;
  };

  const generatePassphrase = async () => {
    const newPassphrase = generateRandomPassphrase(wordCount, passphraseOptions);
    setIsGenerating(true);
    await addToHistory('passphrase', newPassphrase);
    if (!mounted.current) return;
    setPassphrase(newPassphrase);
    setIsGenerating(false);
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

  const generateUsername = async () => {
    const newUsername = generateRandomUsername(usernameOptions);
    setIsGenerating(true);
    await addToHistory('username', newUsername);
    if (!mounted.current) return;
    setUsername(newUsername);
    setIsGenerating(false);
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

  const copyToClipboard = async (text: string, source: GeneratedItemType) => {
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
      targetLabel: `${source} copied`,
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
    if (!isUnlocked) return;
    let active = true;
    let request = 0;
    const refreshHistory = async () => {
      if (!active) return;
      const currentRequest = ++request;
      try {
        const entries = await readGeneratorHistory(decryptSecret);
        if (!active || currentRequest !== request) return;
        setHistory(entries);
        setHistoryStatus('ready');
      } catch {
        if (!active || currentRequest !== request) return;
        setHistory([]);
        setHistoryStatus('error');
      }
    };

    const handleUpdate = () => { void refreshHistory(); };
    const handleStorage = (event: StorageEvent) => {
      if (isGeneratorHistoryStorageEvent(event)) handleUpdate();
    };
    const handleLock = () => {
      active = false;
      setHistory([]);
      setHistoryStatus('loading');
    };

    window.addEventListener('storage', handleStorage);
    window.addEventListener(GENERATOR_HISTORY_UPDATED_EVENT, handleUpdate);
    window.addEventListener('zerokey:vault-locked', handleLock);
    handleUpdate();
    return () => {
      active = false;
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(GENERATOR_HISTORY_UPDATED_EVENT, handleUpdate);
      window.removeEventListener('zerokey:vault-locked', handleLock);
    };
  }, [decryptSecret, isUnlocked]);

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
    <GeneratorWorkspace
      password={password} passphrase={passphrase} username={username}
      length={length} wordCount={wordCount} options={options}
      passphraseOptions={passphraseOptions} usernameOptions={usernameOptions}
      onLength={setLength} onWordCount={setWordCount} onOptions={setOptions}
      onPhraseOptions={setPassphraseOptions} onUsernameOptions={setUsernameOptions}
      onGenerate={kind => { if (kind === 'password') generatePassword(); else if (kind === 'passphrase') void generatePassphrase(); else void generateUsername(); }}
      onCopy={(value, kind) => { void copyToClipboard(value, kind); }}
      isGenerating={isGenerating} copied={copied} strength={strength}
      pwnedStatus={pwnedStatus} history={isUnlocked ? history : []} historyStatus={historyStatus}
    />
  );
}
