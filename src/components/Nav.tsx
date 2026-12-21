type View = 'empfang' | 'heute' | 'planbesprechung' | 'dashboard';

interface NavProps {
  current: View;
  onChange: (view: View) => void;
  realtimeConnected: boolean;
  benutzer: string;
  onLogout: () => void;
  heuteAnzahl: number;
}

export default function Nav({ current, onChange, realtimeConnected, benutzer, onLogout, heuteAnzahl }: NavProps) {
  return (
    <nav className="nav">
      <div className="nav-brand">KFO Funnel</div>
      <div className="nav-links">
        <button
          className={current === 'empfang' ? 'nav-link active' : 'nav-link'}
          onClick={() => onChange('empfang')}
        >
          Empfang
        </button>
        <button
          className={current === 'heute' ? 'nav-link active' : 'nav-link'}
          onClick={() => onChange('heute')}
        >
          Heute{heuteAnzahl > 0 && <span className="nav-badge">{heuteAnzahl}</span>}
        </button>
        <button
          className={current === 'planbesprechung' ? 'nav-link active' : 'nav-link'}
          onClick={() => onChange('planbesprechung')}
        >
          Planbesprechung
        </button>
        <button
          className={current === 'dashboard' ? 'nav-link active' : 'nav-link'}
          onClick={() => onChange('dashboard')}
        >
          Dashboard
        </button>
      </div>
      <button className="nav-link nav-user" onClick={onLogout} title="Abmelden">
        {benutzer} · Abmelden
      </button>
      <div className={realtimeConnected ? 'live-indicator connected' : 'live-indicator'}>
        <span className="live-dot" />
        {realtimeConnected ? 'Live' : 'Offline'}
      </div>
    </nav>
  );
}
