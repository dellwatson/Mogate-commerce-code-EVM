import { useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  type Address,
  type Hex,
  type PaymentCodeEnvelope,
  type PaymentIntent,
  PAYMENT_INTENT_TYPES,
  PaymentCodeGenerationMode,
  SponsorMode,
  VisibilityPaymentCode,
  ZERO_ADDRESS,
  ZERO_BYTES32,
  createOnchainActivatedEnvelope,
  createPaymentCodeSecret,
  createSignatureOnlyEnvelope,
  encodePaymentCode,
  evmNetworks,
  paymentCodeDomain,
  withPaymentCodeSecret,
} from '@mogate/programmable-payment-core/evm';
import { PaymentCodeQr } from './PaymentCodeQr';

type RecipientMode = 'locked' | 'free';

export type PaymentCodeGeneratorProps = {
  defaults?: Partial<{
    network: string;
    paymentCodeGateway: Address;
    collection: Address;
    holder: Address;
    tokenId: bigint;
    chainId: bigint;
    rulesHash: Hex;
    lockedRecipient: Address;
  }>;
  onActivateOnchain?: (intent: PaymentIntent, envelope: PaymentCodeEnvelope) => Promise<void> | void;
  onSignIntent?: (
    intent: PaymentIntent,
    domain: ReturnType<typeof paymentCodeDomain>,
    types: typeof PAYMENT_INTENT_TYPES,
  ) => Promise<Hex> | Hex;
  onCodeGenerated?: (paymentCode: string, envelope: PaymentCodeEnvelope) => void;
};

export function PaymentCodeGenerator({
  defaults,
  onActivateOnchain,
  onCodeGenerated,
  onSignIntent,
}: PaymentCodeGeneratorProps) {
  const defaultNetwork = evmNetworks.arbitrumSepolia;
  const [network, setNetwork] = useState(defaults?.network ?? defaultNetwork.codePrefix);
  const [paymentCodeGateway, setPaymentCodeGateway] = useState(defaults?.paymentCodeGateway ?? defaultNetwork.contracts.paymentCodeGateway7702);
  const [collection, setCollection] = useState(defaults?.collection ?? defaultNetwork.contracts.nftErc721mg);
  const [holder, setHolder] = useState(defaults?.holder ?? ZERO_ADDRESS);
  const [tokenId, setTokenId] = useState((defaults?.tokenId ?? 1n).toString());
  const [chainId, setChainId] = useState((defaults?.chainId ?? defaultNetwork.chainId).toString());
  const [nonce, setNonce] = useState(Date.now().toString());
  const [expiryMinutes, setExpiryMinutes] = useState('1');
  const [recipientMode, setRecipientMode] = useState<RecipientMode>('locked');
  const [lockedRecipient, setLockedRecipient] = useState(defaults?.lockedRecipient ?? defaultNetwork.uiDefaults.lockedRecipient);
  const [generationMode, setGenerationMode] = useState(PaymentCodeGenerationMode.SignatureOnly);
  const [visibilityPaymentCode, setVisibilityPaymentCode] = useState(VisibilityPaymentCode.Public);
  const [sponsorMode, setSponsorMode] = useState(SponsorMode.RecipientPays);
  const [gasReimbursementLimit, setGasReimbursementLimit] = useState('0');
  const [paymentCode, setPaymentCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  const expiryPreview = useMemo(() => {
    const minutes = Number(expiryMinutes);
    if (!Number.isFinite(minutes) || minutes <= 0) return 'No expiry';
    return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  }, [expiryMinutes]);

  async function generate() {
    setBusy(true);
    setStatus('');

    try {
      const secret = createPaymentCodeSecret();
      const expiry =
        Number(expiryMinutes) > 0
          ? BigInt(Math.floor(Date.now() / 1000) + Math.floor(Number(expiryMinutes) * 60))
          : 0n;

      const intent = withPaymentCodeSecret(
        {
          collection,
          tokenId: BigInt(tokenId),
          holder,
          recipient: recipientMode === 'locked' ? lockedRecipient : ZERO_ADDRESS,
          nonce: BigInt(nonce),
          expiry,
          chainId: BigInt(chainId),
          rulesHash: defaults?.rulesHash ?? ZERO_BYTES32,
          visibilityPaymentCode:
            recipientMode === 'free' && visibilityPaymentCode === VisibilityPaymentCode.Public
              ? VisibilityPaymentCode.PrivateFHE
              : visibilityPaymentCode,
          sponsorMode,
          gasReimbursementLimit: BigInt(gasReimbursementLimit || '0'),
        },
        secret,
      );

      const baseEnvelope = {
        network,
        paymentCodeGateway,
        intent,
        paymentCodeSecret: secret,
      };

      let envelope: PaymentCodeEnvelope;

      if (generationMode === PaymentCodeGenerationMode.SignatureOnly) {
        if (!onSignIntent) {
          throw new Error('Signature-only mode needs an onSignIntent callback');
        }

        const holderSignature = await onSignIntent(
          intent,
          paymentCodeDomain(BigInt(chainId), paymentCodeGateway),
          PAYMENT_INTENT_TYPES,
        );

        envelope = createSignatureOnlyEnvelope({
          ...baseEnvelope,
          holderSignature,
        });
      } else {
        envelope = createOnchainActivatedEnvelope(baseEnvelope);
        await onActivateOnchain?.(intent, envelope);
      }

      const encoded = encodePaymentCode(envelope);
      setPaymentCode(encoded);
      setStatus('Ready');
      onCodeGenerated?.(encoded, envelope);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to generate payment code');
    } finally {
      setBusy(false);
    }
  }

  async function copyCode() {
    if (!paymentCode) return;
    await navigator.clipboard.writeText(paymentCode);
    setStatus('Copied');
  }

  return (
    <section style={styles.shell}>
      <header style={styles.header}>
        <div>
          <h2 style={styles.title}>Create Payment Code</h2>
          <p style={styles.meta}>{expiryPreview}</p>
        </div>
        <select
          aria-label="Generation mode"
          onChange={(event) => setGenerationMode(event.target.value as PaymentCodeGenerationMode)}
          style={styles.select}
          value={generationMode}
        >
          <option value={PaymentCodeGenerationMode.SignatureOnly}>Sign only</option>
          <option value={PaymentCodeGenerationMode.OnchainActivated}>Activate onchain</option>
        </select>
      </header>

      <div style={styles.grid}>
        <Field label="Network" value={network} onChange={setNetwork} />
        <Field label="Gateway" value={paymentCodeGateway} onChange={(value) => setPaymentCodeGateway(value as Address)} />
        <Field label="Collection" value={collection} onChange={(value) => setCollection(value as Address)} />
        <Field label="Holder" value={holder} onChange={(value) => setHolder(value as Address)} />
        <Field label="Token ID" value={tokenId} onChange={setTokenId} />
        <Field label="Chain ID" value={chainId} onChange={setChainId} />
        <Field label="Nonce" value={nonce} onChange={setNonce} />
        <Field label="Expiry minutes" value={expiryMinutes} onChange={setExpiryMinutes} />
      </div>

      <div style={styles.row}>
        <Segmented
          label="Recipient"
          onChange={(value) => setRecipientMode(value as RecipientMode)}
          options={[
            ['locked', 'Locked'],
            ['free', 'Free'],
          ]}
          value={recipientMode}
        />
        <Segmented
          label="Visibility"
          onChange={(value) => setVisibilityPaymentCode(Number(value) as VisibilityPaymentCode)}
          options={[
            [VisibilityPaymentCode.Public.toString(), 'Public'],
            [VisibilityPaymentCode.PrivateFHE.toString(), 'Private/FHE'],
          ]}
          value={visibilityPaymentCode.toString()}
        />
        <Segmented
          label="Gas"
          onChange={(value) => setSponsorMode(Number(value) as SponsorMode)}
          options={[
            [SponsorMode.RecipientPays.toString(), 'Recipient pays'],
            [SponsorMode.ReservedFixed.toString(), 'Fixed reserve'],
            [SponsorMode.ReservedMeasured.toString(), 'Measured reserve'],
          ]}
          value={sponsorMode.toString()}
        />
      </div>

      <div style={styles.grid}>
        {recipientMode === 'locked' ? (
          <Field label="Locked recipient" value={lockedRecipient} onChange={(value) => setLockedRecipient(value as Address)} />
        ) : null}
        {recipientMode === 'free' ? (
          <p style={styles.notice}>Unlocked code: executor receives the NFT.</p>
        ) : null}
        <Field label="Gas limit wei" value={gasReimbursementLimit} onChange={setGasReimbursementLimit} />
      </div>

      <div style={styles.actions}>
        <button disabled={busy} onClick={generate} style={styles.primaryButton} type="button">
          {busy ? 'Working' : 'Generate'}
        </button>
        <button disabled={!paymentCode} onClick={copyCode} style={styles.secondaryButton} type="button">
          Copy
        </button>
        <span style={styles.status}>{status}</span>
      </div>

      {paymentCode ? (
        <div style={styles.output}>
          <PaymentCodeQr value={paymentCode} />
          <textarea readOnly style={styles.code} value={paymentCode} />
        </div>
      ) : null}
    </section>
  );
}

function Field({
  label,
  onChange,
  value,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label style={styles.field}>
      <span style={styles.label}>{label}</span>
      <input onChange={(event) => onChange(event.target.value)} style={styles.input} value={value} />
    </label>
  );
}

function Segmented({
  label,
  onChange,
  options,
  value,
}: {
  label: string;
  value: string;
  options: Array<[string, string]>;
  onChange: (value: string) => void;
}) {
  return (
    <fieldset style={styles.segmentShell}>
      <legend style={styles.label}>{label}</legend>
      <div style={styles.segmentGroup}>
        {options.map(([optionValue, optionLabel]) => (
          <button
            key={optionValue}
            onClick={() => onChange(optionValue)}
            style={{
              ...styles.segmentButton,
              ...(value === optionValue ? styles.segmentActive : null),
            }}
            type="button"
          >
            {optionLabel}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

const styles: Record<string, CSSProperties> = {
  actions: {
    alignItems: 'center',
    display: 'flex',
    gap: 10,
    marginTop: 16,
  },
  code: {
    border: '1px solid #cfd6df',
    borderRadius: 8,
    flex: 1,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: 12,
    minHeight: 112,
    padding: 12,
    resize: 'vertical',
  },
  field: {
    display: 'grid',
    gap: 6,
  },
  grid: {
    display: 'grid',
    gap: 12,
    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
    marginTop: 14,
  },
  header: {
    alignItems: 'center',
    display: 'flex',
    justifyContent: 'space-between',
    gap: 12,
  },
  input: {
    border: '1px solid #cfd6df',
    borderRadius: 8,
    fontSize: 14,
    minHeight: 38,
    padding: '8px 10px',
  },
  label: {
    color: '#526071',
    fontSize: 12,
    fontWeight: 700,
  },
  meta: {
    color: '#647386',
    fontSize: 13,
    margin: '4px 0 0',
  },
  notice: {
    alignSelf: 'end',
    color: '#647386',
    fontSize: 13,
    margin: 0,
    minHeight: 38,
    paddingTop: 10,
  },
  output: {
    alignItems: 'stretch',
    display: 'flex',
    gap: 14,
    marginTop: 16,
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
  row: {
    display: 'grid',
    gap: 12,
    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
    marginTop: 14,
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
  segmentActive: {
    background: '#e7f0ff',
    borderColor: '#6b9cff',
    color: '#102a56',
  },
  segmentButton: {
    background: '#fff',
    border: '1px solid #d8dee7',
    borderRadius: 8,
    color: '#2e3846',
    cursor: 'pointer',
    fontSize: 13,
    minHeight: 34,
    padding: '0 10px',
  },
  segmentGroup: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 8,
  },
  segmentShell: {
    border: 0,
    display: 'grid',
    gap: 6,
    margin: 0,
    padding: 0,
  },
  select: {
    border: '1px solid #cfd6df',
    borderRadius: 8,
    minHeight: 38,
    padding: '8px 10px',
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
  title: {
    fontSize: 20,
    lineHeight: 1.2,
    margin: 0,
  },
};
