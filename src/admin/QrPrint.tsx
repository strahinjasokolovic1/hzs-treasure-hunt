import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import { admin, qrPayload, type AdminCheckpoint } from '@/lib/api';
import { toApiError } from '@/lib/errors';
import './QrPrint.scss';

/** Stranica za stampu: jedan checkpoint po A4 listu (QR + rucni kod). */
export default function QrPrint() {
  const [items, setItems] = useState<{ cp: AdminCheckpoint; svg: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const pw = sessionStorage.getItem('hzs-th-admin');
    if (!pw) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- jednokratna provera
      setError('Prvo se prijavite u admin panel (#/admin), pa otvorite ovu stranicu.');
      return;
    }
    admin
      .state(pw)
      .then(async (s) =>
        setItems(
          await Promise.all(
            // Foto-checkpointi nemaju QR kod (zavrsavaju se fotkom iz aplikacije).
            s.checkpoints.filter((cp) => !cp.photo).map(async (cp) => ({
              cp,
              svg: await QRCode.toString(qrPayload(cp.qr_secret), {
                type: 'svg',
                errorCorrectionLevel: 'H',
                margin: 2,
                color: { dark: '#1C160D', light: '#FFFFFF' },
              }),
            })),
          ),
        ),
      )
      .catch((e) => setError(toApiError(e).message));
  }, []);

  if (error) return <p className="qrp-msg">{error}</p>;
  if (!items) return <p className="qrp-msg">Generišem QR kodove...</p>;

  return (
    <div className="qrp">
      <div className="qrp-toolbar">
        <Link to="/admin">← Admin</Link>
        <button type="button" onClick={() => window.print()}>
          Štampaj
        </button>
        <span>Jedan list po checkpointu. Broj i lokacija u dnu lista su samo za organizatore.</span>
      </div>
      {items.map(({ cp, svg }) => (
        <section key={cp.id} className="qrp-page">
          <h1>HZS Treasure Hunt</h1>
          <p className="qrp-lead">Pronašli ste checkpoint! Slikajte QR kod u aplikaciji.</p>
          <div className="qrp-code" dangerouslySetInnerHTML={{ __html: svg }} />
          <p className="qrp-manual">
            Ručni kod: <b>{cp.qr_secret}</b>
          </p>
          <p className="qrp-foot">
            CP {cp.id} · {cp.name}
          </p>
        </section>
      ))}
    </div>
  );
}
