import { datumKurz, KT_LABEL, STATUS_LABEL, Konflikt } from '../../lib/faelle';

// Rückfrage, wenn eine Pat.-Nr. schon einen Fall hat. Ein Tipp genügt.
interface Props {
  konflikt: Konflikt;
  onWahl: (w: 'folge' | 'neu') => void;
  onKorrigieren: () => void;
}

export default function KonfliktAuswahl({ konflikt: k, onWahl, onKorrigieren }: Props) {
  return (
    <div className="modal-overlay" onClick={onKorrigieren}>
      <div className="modal konflikt-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Pat.-Nr. {k.patientennummer} gibt es schon</h2>
        </div>
        <div className="modal-body">
          <p className="fall-meta">
            Bisher: PB {datumKurz(k.pb_datum)} · {k.arzt} · {k.standort}
            {k.kostentraeger ? ` · ${KT_LABEL[k.kostentraeger]}` : ''} · {STATUS_LABEL[k.status]}
          </p>
          <div className="konflikt-knoepfe">
            <button className="gruen" onClick={() => onWahl('folge')}>
              Folgegespräch<span>gleicher Plan, kein neuer Fall</span>
            </button>
            <button onClick={() => onWahl('neu')}>
              Neuer Behandlungsplan<span>z. B. neue Phase oder anderer Plan</span>
            </button>
            <button className="leise" onClick={onKorrigieren}>
              Nummer falsch<span>zurück und korrigieren</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
