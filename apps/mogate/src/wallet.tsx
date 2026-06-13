import { PrivyProvider, usePrivy } from '@privy-io/react-auth';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { WagmiProvider, createConfig, http, useAccount } from 'wagmi';
import { sepolia } from 'wagmi/chains';

const env = import.meta as ImportMeta & {
  env?: Record<string, string | undefined>;
};

const queryClient = new QueryClient();

const wagmiConfig = createConfig({
  chains: [sepolia],
  transports: {
    [sepolia.id]: http(env.env?.VITE_SEPOLIA_RPC_URL),
  },
});

export function MogateWalletProviders({ children }: { children: ReactNode }) {
  return (
    <PrivyProvider
      appId={env.env?.VITE_PRIVY_APP_ID ?? 'mogate-dev-placeholder'}
      config={{
        appearance: {
          accentColor: '#111827',
          theme: 'light',
        },
        embeddedWallets: {
          createOnLogin: 'users-without-wallets',
        },
        loginMethods: ['email', 'wallet'],
      }}
    >
      <QueryClientProvider client={queryClient}>
        <WagmiProvider config={wagmiConfig}>{children}</WagmiProvider>
      </QueryClientProvider>
    </PrivyProvider>
  );
}

export function WalletActionStrip() {
  const { authenticated, login, logout, ready, user } = usePrivy();
  const { address, isConnected } = useAccount();

  const walletLabel =
    address ??
    user?.wallet?.address ??
    (authenticated ? 'Connected' : 'Connect wallet');

  return (
    <div className="wallet-strip">
      <span>{isConnected ? 'Wagmi ready' : 'Wallet not connected'}</span>
      <button disabled={!ready} onClick={authenticated ? logout : login} type="button">
        {walletLabel}
      </button>
    </div>
  );
}
