import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import {
  WagmiProvider,
  createConfig,
  http,
  useAccount,
  useChainId,
  useConnect,
  useDisconnect,
  useSwitchChain,
} from 'wagmi';
import { arbitrumSepolia, sepolia } from 'wagmi/chains';
import { injected } from 'wagmi/connectors';
import type { EvmNetworkTarget } from '@mogate/programmable-payment-core/evm';

const env = import.meta as ImportMeta & {
  env?: Record<string, string | undefined>;
};

const queryClient = new QueryClient();

const wagmiConfig = createConfig({
  chains: [arbitrumSepolia, sepolia],
  connectors: [injected({ target: 'metaMask' })],
  transports: {
    [sepolia.id]: http(env.env?.VITE_SEPOLIA_RPC_URL),
    [arbitrumSepolia.id]: http(env.env?.VITE_ARBITRUM_SEPOLIA_RPC_URL),
  },
});

const networkOptions = [
  { target: 'arbitrumSepolia', label: 'Arbitrum Sepolia', chainId: arbitrumSepolia.id },
  { target: 'sepolia', label: 'Sepolia', chainId: sepolia.id },
] as const satisfies ReadonlyArray<{
  target: EvmNetworkTarget;
  label: string;
  chainId: number;
}>;

export function MogateWalletProviders({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <WagmiProvider config={wagmiConfig}>{children}</WagmiProvider>
    </QueryClientProvider>
  );
}

export function WalletActionStrip({
  network,
  onNetworkChange,
}: {
  network: EvmNetworkTarget;
  onNetworkChange: (network: EvmNetworkTarget) => void;
}) {
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChainAsync, isPending: isSwitching } = useSwitchChain();
  const [switchMessage, setSwitchMessage] = useState('');
  const metaMask = connectors[0];

  const walletLabel = address ?? 'Connect MetaMask';
  const selectedOption = networkOptions.find((option) => option.target === network) ?? networkOptions[0];
  const walletOnTargetChain = chainId === selectedOption.chainId;

  async function selectNetwork(nextNetwork: EvmNetworkTarget) {
    const nextOption = networkOptions.find((option) => option.target === nextNetwork);
    if (!nextOption) return;

    onNetworkChange(nextNetwork);
    setSwitchMessage('');

    if (!isConnected || chainId === nextOption.chainId) return;

    try {
      await switchChainAsync({ chainId: nextOption.chainId });
      setSwitchMessage(`Wallet switched to ${nextOption.label}`);
    } catch (error) {
      setSwitchMessage(error instanceof Error ? error.message : 'Wallet network switch failed');
    }
  }

  return (
    <div className="wallet-strip">
      <div className="wallet-copy">
        <span>{isConnected ? 'MetaMask connected' : 'Wallet not connected'}</span>
        <small>
          {isConnected
            ? walletOnTargetChain
              ? selectedOption.label
              : `Wallet chain ${chainId}; app target ${selectedOption.label}`
            : `App target ${selectedOption.label}`}
        </small>
        {switchMessage ? <small className={walletOnTargetChain ? 'ok-text' : 'bad-text'}>{switchMessage}</small> : null}
      </div>
      <div className="wallet-actions">
        <label className="network-picker">
          <span>Network</span>
          <select
            disabled={isSwitching}
            onChange={(event) => selectNetwork(event.target.value as EvmNetworkTarget)}
            value={network}
          >
            {networkOptions.map((option) => (
              <option key={option.target} value={option.target}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        {isConnected && !walletOnTargetChain ? (
          <button
            disabled={isSwitching}
            onClick={() => selectNetwork(network)}
            type="button"
          >
            {isSwitching ? 'Switching' : 'Switch wallet'}
          </button>
        ) : null}
        <button
          disabled={!metaMask || isPending}
          onClick={() => {
            if (isConnected) disconnect();
            else if (metaMask) connect({ connector: metaMask });
          }}
          type="button"
        >
          {walletLabel}
        </button>
      </div>
    </div>
  );
}
