import { useState, useRef, useEffect } from 'react';

// Namen, die sich auf diesem Gerät schon angemeldet haben (nur lokal gespeichert),
// damit der Wechsel am Empfang mit einem Tipp auf den Namen + PIN geht.
const KNOWN_KEY = 'kfo_bekannte_namen';
export function rememberName(name: string) {
  const list: string[] = JSON.parse(localStorage.getItem(KNOWN_KEY) || '[]');
  const next = [name, ...list.filter((n) => n.toLowerCase() !== name.toLowerCase())].slice(0, 8);
  localStorage.setItem(KNOWN_KEY, JSON.stringify(next));
}
function knownNames(): string[] {
  try {
    return JSON.parse(localStorage.getItem(KNOWN_KEY) || '[]');
  } catch {
    return [];
  }
}

interface Props {
  onLogin: (name: string, pin: string) => Promise<unknown>;
}

export default function LoginScreen({ onLogin }: Props) {
  const known = knownNames();
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const pinRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    (known.length > 0 ? null : nameRef.current)?.focus();
  }, []);

  const pick = (n: string) => {
    setName(n);
    setError(null);
    setPin('');
    setTimeout(() => pinRef.current?.focus(), 0);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !pin) return;
    setBusy(true);
    try {
      await onLogin(name.trim(), pin);
      rememberName(name.trim());
    } catch (err) {
      setError((err as Error).message);
      setPin('');
      pinRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pin-gate">
      <div className="pin-card">
        <h1>KFO Funnel Tracker</h1>
        <p className="pin-subtitle">hagar.kollegen · Anmeldung</p>
        {known.length > 0 && (
          <div className="login-known">
            {known.map((n) => (
              <button
                key={n}
                type="button"
                className={'login-name' + (n === name ? ' active' : '')}
                onClick={() => pick(n)}
              >
                {n}
              </button>
            ))}
          </div>
        )}
        <form onSubmit={handleSubmit}>
          <input
            ref={nameRef}
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
            placeholder="Name"
            className="pin-input login-name-input"
            autoComplete="username"
            autoCapitalize="words"
          />
          <input
            ref={pinRef}
            type="password"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={12}
            value={pin}
            onChange={(e) => {
              setPin(e.target.value.replace(/\D/g, ''));
              setError(null);
            }}
            placeholder="PIN"
            className={error ? 'pin-input error' : 'pin-input'}
            autoComplete="current-password"
          />
          {error && <p className="pin-error">{error}</p>}
          <button type="submit" className="pin-button" disabled={busy}>
            {busy ? 'Anmelden …' : 'Anmelden'}
          </button>
        </form>
      </div>
    </div>
  );
}
