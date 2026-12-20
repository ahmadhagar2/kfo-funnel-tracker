import { useCallback, useEffect, useState } from 'react';
import { api, post, setUnauthorizedHandler } from '../lib/api';
import { User } from '../types';

export function useAuth() {
  const [me, setMe] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    setUnauthorizedHandler(() => setMe(null));
    api<User>('/me')
      .then(setMe)
      .catch(() => setMe(null))
      .finally(() => setChecking(false));
  }, []);

  const login = useCallback(async (name: string, pin: string) => {
    const u = await post<User>('/login', { name, pin });
    setMe(u);
    return u;
  }, []);

  const logout = useCallback(async () => {
    await post('/logout', {}).catch(() => undefined);
    setMe(null);
  }, []);

  return { me, checking, login, logout };
}
