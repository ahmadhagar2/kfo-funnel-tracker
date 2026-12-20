import { useState } from 'react';
import { Rolle, User } from '../types';

interface Props {
  users: User[];
  meId: string;
  addUser: (name: string, rolle: Rolle, pin?: string) => Promise<void>;
  updateUser: (id: string, changes: { name?: string; rolle?: Rolle; aktiv?: boolean; pin?: string }) => Promise<void>;
  onClose: () => void;
}

const ROLLEN_LABEL: Record<Rolle, string> = { erfassung: 'Erfassung', leitung: 'Leitung' };
const PIN_OK = /^\d{6,12}$/;

export default function UserModal({ users, meId, addUser, updateUser, onClose }: Props) {
  const [newName, setNewName] = useState('');
  const [newRolle, setNewRolle] = useState<Rolle>('erfassung');
  const [newPin, setNewPin] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    try {
      await fn();
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    }
  };

  const handleAdd = async () => {
    if (!newName.trim()) return;
    if (newPin && !PIN_OK.test(newPin)) return setError('PIN muss 6 bis 12 Ziffern haben.');
    if (await run(() => addUser(newName, newRolle, newPin || undefined))) {
      setNewName('');
      setNewPin('');
      setNewRolle('erfassung');
    }
  };

  const handleRename = async (id: string) => {
    if (await run(() => updateUser(id, { name: editName }))) setEditingId(null);
  };

  const handlePin = async (u: User) => {
    const pin = prompt(`Neue persönliche PIN für ${u.name} (6 bis 12 Ziffern):`);
    if (pin === null) return;
    if (!PIN_OK.test(pin)) return setError('PIN muss 6 bis 12 Ziffern haben.');
    if (await run(() => updateUser(u.id, { pin }))) alert(`PIN für ${u.name} gesetzt. Bitte persönlich mitteilen.`);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Benutzer verwalten</h2>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="modal-body">
          <div className="user-list">
            {users.map((u) => (
              <div key={u.id} className={'user-row' + (u.aktiv ? '' : ' inaktiv')}>
                {editingId === u.id ? (
                  <>
                    <input
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="user-edit-input"
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleRename(u.id);
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                    />
                    <button className="btn-small" onClick={() => handleRename(u.id)}>Speichern</button>
                    <button className="btn-small secondary" onClick={() => setEditingId(null)}>Abbrechen</button>
                  </>
                ) : (
                  <>
                    <span className="user-name">
                      {u.name}
                      {!u.hat_pin && u.aktiv && <span className="user-role">· ohne PIN</span>}
                    </span>
                    <select
                      value={u.rolle}
                      disabled={u.id === meId}
                      onChange={(e) => run(() => updateUser(u.id, { rolle: e.target.value as Rolle }))}
                    >
                      {(Object.keys(ROLLEN_LABEL) as Rolle[]).map((r) => (
                        <option key={r} value={r}>{ROLLEN_LABEL[r]}</option>
                      ))}
                    </select>
                    <button className="btn-small" onClick={() => { setEditingId(u.id); setEditName(u.name); }}>
                      Umbenennen
                    </button>
                    <button className="btn-small" onClick={() => handlePin(u)}>PIN</button>
                    {u.id !== meId && (
                      <button
                        className={'btn-small' + (u.aktiv ? ' danger' : '')}
                        onClick={() => {
                          if (!u.aktiv || confirm(`"${u.name}" deaktivieren? Bisherige Einträge bleiben erhalten.`)) {
                            run(() => updateUser(u.id, { aktiv: !u.aktiv }));
                          }
                        }}
                      >
                        {u.aktiv ? 'Deaktivieren' : 'Aktivieren'}
                      </button>
                    )}
                  </>
                )}
              </div>
            ))}
          </div>

          <div className="user-add">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Neuer Benutzer"
              onKeyDown={(e) => { if (e.key === 'Enter') handleAdd(); }}
            />
            <input
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
              placeholder="PIN (6–12 Ziffern)"
              inputMode="numeric"
              maxLength={12}
            />
            <select value={newRolle} onChange={(e) => setNewRolle(e.target.value as Rolle)}>
              {(Object.keys(ROLLEN_LABEL) as Rolle[]).map((r) => (
                <option key={r} value={r}>{ROLLEN_LABEL[r]}</option>
              ))}
            </select>
            <button className="btn-small" onClick={handleAdd}>Hinzufügen</button>
          </div>
          {error && <p className="user-error">{error}</p>}
          <p className="user-hint">
            Erfassung: Tippen und heutige Einträge korrigieren. Leitung: zusätzlich Export, ältere Einträge löschen,
            Benutzer verwalten. Deaktivierte Personen können sich nicht mehr anmelden.
          </p>
        </div>
      </div>
    </div>
  );
}
