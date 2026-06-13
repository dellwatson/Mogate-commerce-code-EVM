import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as QRCode from 'qrcode';
import {
  type PaymentCodeEnvelope,
  decodePaymentCode,
  isExpired,
  isLockedRecipient,
  validatePaymentCodeEnvelope,
} from '@mogate/programmable-payment-sdk/payment-code';
import './styles.css';

type ApiResult = {
  ok: boolean;
  message?: string;
  txHash?: string;
  data?: unknown;
};

function App() {
  const [code, setCode] = useState('');
  const [status, setStatus] = useState('');
  const [qr, setQr] = useState('');
  const [busy, setBusy] = useState(false);

  const decoded = useMemo(() => {
    if (!code.trim()) return null;
    try {
      const envelope = decodePaymentCode(code.trim());
      validatePaymentCodeEnvelope(envelope);
      return envelope;
    } catch {
      return null;
    }
  }, [code]);

  useEffect(() => {
    let cancelled = false;
    if (!code.trim()) {
      setQr('');
      return;
    }
    QRCode.toDataURL(code.trim(), { width: 180, margin: 1 })
      .then((value) => {
        if (!cancelled) setQr(value);
      })
      .catch(() => {
        if (!cancelled) setQr('');
      });
    return () => {
      cancelled = true;
    };
  }, [code]);

  async function callApi(path: string) {
    if (!decoded) {
      setStatus('Paste a valid Mogate payment code first');
      return;
    }

    setBusy(true);
    setStatus('');
    try {
      const response = await fetch(path, {
        body: JSON.stringify({ code: code.trim() }),
        headers: { 'content-type': 'application/json' },
        method: 'POST',
      });
      const result = await response.json() as ApiResult;
      setStatus(result.txHash ?? result.message ?? JSON.stringify(result.data ?? result));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="app">
      <section className="checkout">
        <header className="topbar">
          <div>
            <h1>Merchant Checkout</h1>
            <p>Walletless merchant UI using Mogate SDK.</p>
          </div>
          <span className="badge">No Web3 Wallet</span>
        </header>

        <section className="summary">
          <div>
            <span>Order</span>
            <strong>Giftcard payment</strong>
          </div>
          <div>
            <span>Total</span>
            <strong>$100.00</strong>
          </div>
        </section>

        <label className="field">
          <span>Payment code</span>
          <textarea
            onChange={(event) => setCode(event.target.value)}
            placeholder="sep:MGPC1:..."
            value={code}
          />
        </label>

        {decoded ? <PaymentDetails envelope={decoded} qr={qr} /> : null}

        <div className="actions">
          <button disabled={!decoded || busy} onClick={() => callApi('/api/validate')} type="button">
            Validate
          </button>
          <button disabled={!decoded || busy} onClick={() => callApi('/api/consume')} type="button">
            Consume
          </button>
          <span>{status}</span>
        </div>
      </section>
    </main>
  );
}

function PaymentDetails({ envelope, qr }: { envelope: PaymentCodeEnvelope; qr: string }) {
  return (
    <section className="details">
      {qr ? <img alt="Payment code QR" src={qr} /> : null}
      <dl>
        <Row label="Network" value={envelope.network} />
        <Row label="Collection" value={envelope.intent.collection} />
        <Row label="Token ID" value={envelope.intent.tokenId.toString()} />
        <Row label="Holder" value={envelope.intent.holder} />
        <Row
          label="Recipient"
          value={isLockedRecipient(envelope.intent) ? envelope.intent.recipient : 'Unlocked: executor receives'}
        />
        <Row label="Generation" value={envelope.generationMode} />
        <Row label="Expiry" value={expiryLabel(envelope)} />
      </dl>
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="row">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function expiryLabel(envelope: PaymentCodeEnvelope) {
  if (envelope.intent.expiry === 0n) return 'None';
  const date = new Date(Number(envelope.intent.expiry) * 1000);
  return `${date.toLocaleString()}${isExpired(envelope.intent) ? ' expired' : ''}`;
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
