import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { WagmiProvider, createConfig, http, useAccount, useConnect, useDisconnect } from 'wagmi';
import { arbitrumSepolia, sepolia } from 'wagmi/chains';
import { injected } from 'wagmi/connectors';

const env = import.meta as ImportMeta & {
  env?: Record<string, string | undefined>;
};

const queryClient = new QueryClient();

const wagmiConfig = createConfig({
  chains: [sepolia, arbitrumSepolia],
  connectors: [injected({ target: 'metaMask' })],
  transports: {
    [sepolia.id]: http(env.env?.VITE_SEPOLIA_RPC_URL),
    [arbitrumSepolia.id]: http(env.env?.VITE_ARBITRUM_SEPOLIA_RPC_URL),
  },
});

export function MogateWalletProviders({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <WagmiProvider config={wagmiConfig}>{children}</WagmiProvider>
    </QueryClientProvider>
  );
}

export function WalletActionStrip() {
  const { address, isConnected } = useAccount();
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const metaMask = connectors[0];

  const walletLabel = address ?? 'Connect MetaMask';

  return (
    <div className="wallet-strip">
      <span>{isConnected ? 'MetaMask connected' : 'Wallet not connected'}</span>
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
  );
}
