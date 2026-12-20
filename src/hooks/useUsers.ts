import { useEffect, useState, useCallback } from 'react';
import { api, post, patch } from '../lib/api';
import { Rolle, User } from '../types';

export function useUsers(enabled: boolean) {
  const [users, setUsers] = useState<User[]>([]);

  const fetchUsers = useCallback(async () => {
    try {
      setUsers(await api<User[]>('/users'));
    } catch (error) {
      console.error('Error fetching users:', error);
    }
  }, []);

  useEffect(() => {
    if (enabled) fetchUsers();
  }, [enabled, fetchUsers]);

  // Fehler werden an die Oberfläche durchgereicht (z. B. "Name existiert bereits").
  const addUser = useCallback(
    async (name: string, rolle: Rolle = 'erfassung', pin?: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      await post('/users', { name: trimmed, rolle, pin: pin || undefined });
      await fetchUsers();
    },
    [fetchUsers]
  );

  const updateUser = useCallback(
    async (id: string, changes: { name?: string; rolle?: Rolle; aktiv?: boolean; pin?: string }) => {
      await patch('/users/' + id, changes);
      await fetchUsers();
    },
    [fetchUsers]
  );

  return { users, addUser, updateUser, refreshUsers: fetchUsers };
}
