import React from 'react';
import { createRoot } from 'react-dom/client';
import { PaymentCodeGenerator } from '@mogate/programmable-payment-ui';
import type { Hex, PaymentIntent } from '@mogate/programmable-payment-core/evm';
import { MogateWalletProviders, WalletActionStrip } from './wallet';
import './styles.css';

type BrowserEthereumProvider = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
};

function App() {
  return (
    <main className="app">
      <section className="topbar">
        <div>
          <h1>Mogate Utility</h1>
          <p>Generate pre-unwrap programmable payment codes.</p>
        </div>
        <span className="badge">Mogate App</span>
      </section>

      <WalletActionStrip />

      <PaymentCodeGenerator
        defaults={{
          network: 'sep',
          chainId: 11155111n,
        }}
        onActivateOnchain={async () => {
          throw new Error('Connect wagmi/AppKit/Privy and call generatePaymentCode through 7702.');
        }}
        onSignIntent={signPaymentIntent}
      />
    </main>
  );
}

async function signPaymentIntent(
  intent: PaymentIntent,
  domain: Record<string, unknown>,
  types: Record<string, unknown>,
): Promise<Hex> {
  const ethereum = window.ethereum as BrowserEthereumProvider | undefined;
  if (!ethereum?.request) {
    throw new Error('Browser wallet missing. Add wagmi/AppKit or Privy for production UX.');
  }

  const signature = await ethereum.request({
    method: 'eth_signTypedData_v4',
    params: [
      intent.holder,
      JSON.stringify({
        domain,
        types,
        primaryType: 'PaymentIntent',
        message: stringifyBigInts(intent),
      }),
    ],
  });

  return signature as Hex;
}

function stringifyBigInts(value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.map(stringifyBigInts);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, stringifyBigInts(item)]),
    );
  }
  return value;
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <MogateWalletProviders>
      <App />
    </MogateWalletProviders>
  </React.StrictMode>,
);
