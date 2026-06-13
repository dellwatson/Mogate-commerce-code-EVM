import { useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  type Address,
  type Hex,
  type PaymentCodeEnvelope,
  PaymentCodeGenerationMode,
  decodePaymentCode,
  encodePaymentCodePackageBytes,
  isExpired,
  isLockedRecipient,
  paymentCodeExecutionFunction,
  validatePaymentCodeEnvelope,
} from '@mogate/programmable-payment-core/evm';

export type MerchantValidationResult = {
  ok: boolean;
  message?: string;
  owner?: Address;
  generated?: boolean;
  consumed?: boolean;
};

export type MerchantPaymentCodePanelProps = {
  expectedNetwork?: string;
  merchantExecutor?: Address;
  onValidateGiftcard?: (envelope: PaymentCodeEnvelope) => Promise<MerchantValidationResult>;
  onConsumePaymentCode?: (input: {
    envelope: PaymentCodeEnvelope;
    functionName: ReturnType<typeof paymentCodeExecutionFunction>;
    paymentCodePackage: Hex;
  }) => Promise<string | void> | string | void;
};

export function MerchantPaymentCodePanel({
  expectedNetwork,
  onConsumePaymentCode,
  onValidateGiftcard,
}: MerchantPaymentCodePanelProps) {
  const [rawCode, setRawCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  const decoded = useMemo(() => {
    if (!rawCode.trim()) return null;
    try {
      return decodePaymentCode(rawCode.trim());
    } catch {
      return null;
    }
  }, [rawCode]);

  const localProblem = useMemo(() => {
    if (!decoded) return rawCode.trim() ? 'Invalid payment code' : '';
    try {
      validatePaymentCodeEnvelope(decoded, expectedNetwork);
      return '';
    } catch (error) {
      return error instanceof Error ? error.message : 'Invalid payment code';
    }
  }, [decoded, expectedNetwork, rawCode]);

  async function validate() {
    if (!decoded) {
      setStatus('Invalid payment code');
      return;
    }

    setBusy(true);
    setStatus('');

    try {
      validatePaymentCodeEnvelope(decoded, expectedNetwork);
      const result = await onValidateGiftcard?.(decoded);
      if (!result) {
        setStatus('Local validation passed');
      } else {
        setStatus(result.message ?? (result.ok ? 'Validation passed' : 'Validation failed'));
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Validation failed');
    } finally {
      setBusy(false);
    }
  }

  async function consume() {
    if (!decoded) {
      setStatus('Invalid payment code');
      return;
    }

    setBusy(true);
    setStatus('');

    try {
      validatePaymentCodeEnvelope(decoded, expectedNetwork);
      const paymentCodePackage = encodePaymentCodePackageBytes(decoded);
      const functionName = paymentCodeExecutionFunction(decoded);
      const result = await onConsumePaymentCode?.({
        envelope: decoded,
        functionName,
        paymentCodePackage,
      });
      setStatus(result ? `Submitted ${result}` : 'Submitted');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Consume failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section style={styles.shell}>
      <header style={styles.header}>
        <div>
          <h2 style={styles.title}>Redeem Payment Code</h2>
          <p style={styles.meta}>{decoded ? modeLabel(decoded) : 'Paste or scan'}</p>
        </div>
      </header>

      <textarea
        onChange={(event) => setRawCode(event.target.value)}
        placeholder="arb:MGPC1:..."
        style={styles.textarea}
        value={rawCode}
      />

      {decoded ? (
        <dl style={styles.summary}>
          <Row label="Network" value={decoded.network} />
          <Row label="Collection" value={decoded.intent.collection} />
          <Row label="Token ID" value={decoded.intent.tokenId.toString()} />
          <Row label="Holder" value={decoded.intent.holder} />
          <Row label="Recipient" value={recipientLabel(decoded)} />
          <Row label="Expiry" value={expiryLabel(decoded)} />
          <Row label="Call" value={paymentCodeExecutionFunction(decoded)} />
        </dl>
      ) : null}

      {localProblem ? <p style={styles.problem}>{localProblem}</p> : null}

      <div style={styles.actions}>
        <button disabled={busy || !decoded} onClick={validate} style={styles.secondaryButton} type="button">
          Validate
        </button>
        <button disabled={busy || !decoded || Boolean(localProblem)} onClick={consume} style={styles.primaryButton} type="button">
          Consume
        </button>
        <span style={styles.status}>{status}</span>
      </div>
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div style={styles.summaryRow}>
      <dt style={styles.summaryLabel}>{label}</dt>
      <dd style={styles.summaryValue}>{value}</dd>
    </div>
  );
}

function modeLabel(envelope: PaymentCodeEnvelope) {
  return envelope.generationMode === PaymentCodeGenerationMode.SignatureOnly
    ? 'Signature-only'
    : 'Onchain activated';
}

function recipientLabel(envelope: PaymentCodeEnvelope) {
  if (isLockedRecipient(envelope.intent)) return envelope.intent.recipient;
  return 'Unlocked: executor receives';
}

function expiryLabel(envelope: PaymentCodeEnvelope) {
  if (envelope.intent.expiry === 0n) return 'None';
  const date = new Date(Number(envelope.intent.expiry) * 1000);
  return `${date.toLocaleString()}${isExpired(envelope.intent) ? ' expired' : ''}`;
}

const styles: Record<string, CSSProperties> = {
  actions: {
    alignItems: 'center',
    display: 'flex',
    gap: 10,
    marginTop: 16,
  },
  header: {
    alignItems: 'center',
    display: 'flex',
    justifyContent: 'space-between',
    gap: 12,
  },
  meta: {
    color: '#647386',
    fontSize: 13,
    margin: '4px 0 0',
  },
  primaryButton: {
    background: '#111827',
    border: 0,
    borderRadius: 8,
    color: '#fff',
    cursor: 'pointer',
    fontSize: 14,
    fontWeight: 700,
    minHeight: 40,
    padding: '0 16px',
  },
  problem: {
    color: '#b42318',
    fontSize: 13,
    margin: '10px 0 0',
  },
  secondaryButton: {
    background: '#fff',
    border: '1px solid #cfd6df',
    borderRadius: 8,
    color: '#111827',
    cursor: 'pointer',
    fontSize: 14,
    fontWeight: 700,
    minHeight: 40,
    padding: '0 16px',
  },
  shell: {
    border: '1px solid #dfe5ec',
    borderRadius: 8,
    color: '#111827',
    padding: 18,
  },
  status: {
    color: '#526071',
    fontSize: 13,
  },
  summary: {
    border: '1px solid #e1e7ef',
    borderRadius: 8,
    display: 'grid',
    gap: 0,
    margin: '14px 0 0',
    overflow: 'hidden',
  },
  summaryLabel: {
    color: '#526071',
    fontSize: 12,
    fontWeight: 700,
    margin: 0,
  },
  summaryRow: {
    alignItems: 'start',
    borderBottom: '1px solid #edf1f5',
    display: 'grid',
    gap: 10,
    gridTemplateColumns: '120px minmax(0, 1fr)',
    padding: '10px 12px',
  },
  summaryValue: {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: 12,
    margin: 0,
    overflowWrap: 'anywhere',
  },
  textarea: {
    border: '1px solid #cfd6df',
    borderRadius: 8,
    boxSizing: 'border-box',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: 12,
    marginTop: 14,
    minHeight: 118,
    padding: 12,
    resize: 'vertical',
    width: '100%',
  },
  title: {
    fontSize: 20,
    lineHeight: 1.2,
    margin: 0,
  },
};
