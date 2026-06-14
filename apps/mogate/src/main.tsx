import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  type Address,
  type Hex,
  createPublicClient,
  createWalletClient,
  custom,
  encodeFunctionData,
  getAddress,
  http,
  isAddress,
  recoverTypedDataAddress,
} from 'viem';
import { useAccount } from 'wagmi';
import {
  PAYMENT_INTENT_TYPES,
  type PaymentIntent,
  PaymentCodeGenerationMode,
  SponsorMode,
  VisibilityPaymentCode,
  ZERO_ADDRESS,
  ZERO_BYTES32,
  createPaymentCodeSecret,
  createSignatureOnlyEnvelope,
  encodePaymentCode,
  evmNetworks,
  paymentCodeDomain,
  withPaymentCodeSecret,
} from '@mogate/programmable-payment-core/evm';
import { PaymentCodeQr } from '@mogate/programmable-payment-ui';
import { MogateWalletProviders, WalletActionStrip } from './wallet';
import './styles.css';

type BrowserEthereumProvider = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
};

type NftItem = {
  tokenId: bigint;
  owner: Address;
  tokenUri: string;
  metadataName: string | undefined;
  image: string | undefined;
  gasReserveWei: string | undefined;
  unwrapped: boolean | undefined;
};

type RecipientMode = 'locked' | 'free';

const env = import.meta as ImportMeta & {
  env?: Record<string, string | undefined>;
};

type MogateNetwork = keyof typeof evmNetworks;

const defaultMogateNetwork = 'arbitrumSepolia' satisfies MogateNetwork;
const fallbackUiDefaults = {
  lockedRecipient: ZERO_ADDRESS,
  scanTokenIdFrom: 1,
  scanTokenIdTo: 60,
};

const mogate_ui_config = {
  // Network selector is intentionally simple for now. Expand this when network
  // switching is finalized.
  network: resolveMogateNetwork(env.env?.VITE_MOGATE_NETWORK),
  collectionAddress: env.env?.VITE_MOGATE_COLLECTION_ADDRESS,
  paymentCodeGateway: env.env?.VITE_MOGATE_PAYMENT_CODE_GATEWAY,
  mogate7702Account: env.env?.VITE_MOGATE_7702_ACCOUNT,
  lockedRecipient: env.env?.VITE_MOGATE_LOCKED_RECIPIENT,
};

const ownerOfAbi = [
  {
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    name: 'ownerOf',
    outputs: [{ name: 'owner', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

const tokenUriAbi = [
  {
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    name: 'tokenURI',
    outputs: [{ name: 'uri', type: 'string' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

const nftWriteAbi = [
  {
    inputs: [
      { name: 'from', type: 'address' },
      { name: 'to', type: 'address' },
      { name: 'tokenId', type: 'uint256' },
    ],
    name: 'transferFrom',
    outputs: [],
    stateMutability: 'nonpayable',
    type: 'function',
  },
  {
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    name: 'unwrap',
    outputs: [],
    stateMutability: 'nonpayable',
    type: 'function',
  },
] as const;

const optionalNftReadAbi = [
  {
    inputs: [
      { name: 'collection', type: 'address' },
      { name: 'tokenId', type: 'uint256' },
    ],
    name: 'gasReserve',
    outputs: [{ name: 'amount', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    name: 'unwrappedOfToken',
    outputs: [{ name: 'unwrapped', type: 'bool' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    name: 'isUnwrapped',
    outputs: [{ name: 'unwrapped', type: 'bool' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

function App() {
  const [activeNetwork, setActiveNetwork] = useState<MogateNetwork>(mogate_ui_config.network);
  const networkConfig = evmNetworks[activeNetwork];
  const uiDefaults = networkConfig.uiDefaults ?? fallbackUiDefaults;
  const defaultCollection = safeAddress(
    mogate_ui_config.collectionAddress,
    networkConfig.contracts.nftErc721mg !== ZERO_ADDRESS
      ? networkConfig.contracts.nftErc721mg
      : networkConfig.contracts.nftErc721,
  );
  const defaultGateway = safeAddress(
    mogate_ui_config.paymentCodeGateway,
    networkConfig.contracts.paymentCodeGateway7702,
  );
  const default7702Account = safeAddress(
    mogate_ui_config.mogate7702Account,
    networkConfig.contracts.mogate7702Account,
  );
  const defaultLockedRecipient = safeAddress(
    mogate_ui_config.lockedRecipient,
    uiDefaults.lockedRecipient,
  );
  const scanTokenIdFrom = Number(env.env?.VITE_MOGATE_SCAN_FROM ?? uiDefaults.scanTokenIdFrom);
  const scanTokenIdTo = Number(env.env?.VITE_MOGATE_SCAN_TO ?? uiDefaults.scanTokenIdTo);
  const { address: connectedAddress, isConnected } = useAccount();
  const [collectionAddress, setCollectionAddress] = useState<Address>(defaultCollection);
  const [holderAddress, setHolderAddress] = useState<Address>(
    safeAddress(connectedAddress, ZERO_ADDRESS),
  );
  const [manualTokenId, setManualTokenId] = useState('');
  const [items, setItems] = useState<NftItem[]>([]);
  const [selectedTokenId, setSelectedTokenId] = useState('');
  const [sendTo, setSendTo] = useState('');
  const [recipientMode, setRecipientMode] = useState<RecipientMode>('locked');
  const [generationRoute, setGenerationRoute] =
    useState<PaymentCodeGenerationMode>(PaymentCodeGenerationMode.SignatureOnly);
  const [lockedRecipient, setLockedRecipient] = useState(defaultLockedRecipient);
  const [useExpiry, setUseExpiry] = useState(true);
  const [expiryMinutes, setExpiryMinutes] = useState('1');
  const [sponsorMode, setSponsorMode] = useState(SponsorMode.RecipientPays.toString());
  const [paymentCodeGateway, setPaymentCodeGateway] = useState<Address>(defaultGateway);
  const [mogate7702Account, setMogate7702Account] = useState<Address>(default7702Account);
  const [paymentCode, setPaymentCode] = useState('');
  const [loadState, setLoadState] = useState<'idle' | 'loading' | 'error' | 'success'>('idle');
  const [loadMessage, setLoadMessage] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [codeMessage, setCodeMessage] = useState('');

  useEffect(() => {
    setCollectionAddress(defaultCollection);
    setPaymentCodeGateway(defaultGateway);
    setMogate7702Account(default7702Account);
    setLockedRecipient(defaultLockedRecipient);
    setItems([]);
    setSelectedTokenId('');
    setPaymentCode('');
    setLoadState('idle');
    setLoadMessage('');
    setCodeMessage('');
  }, [activeNetwork, default7702Account, defaultCollection, defaultGateway, defaultLockedRecipient]);

  useEffect(() => {
    if (connectedAddress && isAddress(connectedAddress)) {
      setHolderAddress(getAddress(connectedAddress));
    }
  }, [connectedAddress]);

  useEffect(() => {
    if (mogate7702Account === ZERO_ADDRESS && default7702Account !== ZERO_ADDRESS) {
      setMogate7702Account(default7702Account);
    }
  }, [default7702Account, mogate7702Account]);

  useEffect(() => {
    if ((!lockedRecipient || lockedRecipient === ZERO_ADDRESS) && defaultLockedRecipient !== ZERO_ADDRESS) {
      setLockedRecipient(defaultLockedRecipient);
    }
  }, [defaultLockedRecipient, lockedRecipient]);

  const selected = items.find((item) => item.tokenId.toString() === selectedTokenId);
  const readClient = useMemo(
    () => createPublicClient({
      chain: {
        id: Number(networkConfig.chainId),
        name: activeNetwork,
        nativeCurrency: { decimals: 18, name: 'Ether', symbol: 'ETH' },
        rpcUrls: { default: { http: [env.env?.VITE_MOGATE_RPC_URL ?? networkConfig.defaultRpcUrl] } },
      },
      transport: http(env.env?.VITE_MOGATE_RPC_URL ?? networkConfig.defaultRpcUrl),
    }),
    [activeNetwork, networkConfig.chainId, networkConfig.defaultRpcUrl],
  );

  async function loadNfts() {
    setLoadState('loading');
    setLoadMessage('');
    setPaymentCode('');

    try {
      if (!isAddress(collectionAddress)) {
        throw new Error('Collection address is invalid');
      }

      const holderFilter = isAddress(holderAddress) && holderAddress !== ZERO_ADDRESS
        ? getAddress(holderAddress)
        : undefined;
      const ids = tokenIdsToScan(manualTokenId, scanTokenIdFrom, scanTokenIdTo);
      const nextItems: NftItem[] = [];

      await Promise.all(ids.map(async (tokenId) => {
        try {
          const owner = getAddress(await readClient.readContract({
            address: collectionAddress,
            abi: ownerOfAbi,
            functionName: 'ownerOf',
            args: [tokenId],
          }) as Address);

          if (holderFilter && owner.toLowerCase() !== holderFilter.toLowerCase()) return;

          const tokenUri = await readTokenUri(collectionAddress, tokenId);
          const metadata = await loadMetadata(tokenUri);
          const gasReserveWei = await readGasReserve(collectionAddress, tokenId);
          const unwrapped = await readUnwrapped(collectionAddress, tokenId);
          if (unwrapped) return;

          nextItems.push({
            tokenId,
            owner,
            tokenUri,
            metadataName: metadata?.name,
            image: metadata?.image,
            gasReserveWei,
            unwrapped,
          });
        } catch {
          // Sparse token IDs are expected when scanning a collection without an indexer.
        }
      }));

      const sorted = nextItems.sort((left, right) => Number(left.tokenId - right.tokenId));
      setItems(sorted);
      setSelectedTokenId(sorted[0]?.tokenId.toString() ?? '');
      setLoadState('success');
      setLoadMessage(sorted.length ? `Loaded ${sorted.length} transferable NFT${sorted.length === 1 ? '' : 's'}` : 'No transferable NFT found in this scan range');
    } catch (error) {
      setLoadState('error');
      setLoadMessage(error instanceof Error ? error.message : 'Unable to load NFTs');
    }
  }

  async function walletTransaction(label: string, data: Hex) {
    const ethereum = getEthereum();
    const [from] = await ethereum.request({ method: 'eth_requestAccounts' }) as Address[];
    if (!from || !isAddress(from)) throw new Error('Wallet account missing');

    setActionMessage(`${label} submitted`);
    const hash = await ethereum.request({
      method: 'eth_sendTransaction',
      params: [{ from, to: collectionAddress, data }],
    }) as Hex;
    setActionMessage(`${label} tx: ${hash}`);
    await loadNfts();
  }

  async function sendSelected() {
    if (!selected) {
      setActionMessage('Select an NFT first');
      return;
    }
    if (!isAddress(sendTo)) {
      setActionMessage('Send recipient is invalid');
      return;
    }

    const data = encodeFunctionData({
      abi: nftWriteAbi,
      functionName: 'transferFrom',
      args: [selected.owner, getAddress(sendTo), selected.tokenId],
    });
    await walletTransaction('Send', data);
  }

  async function unwrapSelected() {
    if (!selected) {
      setActionMessage('Select an NFT first');
      return;
    }

    const data = encodeFunctionData({
      abi: nftWriteAbi,
      functionName: 'unwrap',
      args: [selected.tokenId],
    });
    await walletTransaction('Unwrap', data);
  }

  async function generatePaymentCode() {
    setCodeMessage('');
    setPaymentCode('');

    try {
      if (!selected) throw new Error('Select an NFT first');
      if (generationRoute !== PaymentCodeGenerationMode.SignatureOnly) {
        throw new Error('Onchain payment-code activation is TBC in the UI. Use offchain for this Sepolia pass.');
      }
      if (!isAddress(paymentCodeGateway) || paymentCodeGateway === ZERO_ADDRESS) {
        throw new Error('Payment-code gateway is not configured');
      }
      if (!isAddress(mogate7702Account) || mogate7702Account === ZERO_ADDRESS) {
        throw new Error('Mogate 7702 account implementation is not configured');
      }

      const recipient =
        recipientMode === 'locked'
          ? safeAddress(lockedRecipient, ZERO_ADDRESS)
          : ZERO_ADDRESS;

      if (recipientMode === 'locked' && recipient === ZERO_ADDRESS) {
        throw new Error('Locked recipient address is required');
      }

      const expiry = useExpiry
        ? BigInt(Math.floor(Date.now() / 1000) + Math.max(1, Number(expiryMinutes) || 1) * 60)
        : 0n;
      const paymentCodeSecret = createPaymentCodeSecret();
      const intent = withPaymentCodeSecret(
        {
          collection: collectionAddress,
          tokenId: selected.tokenId,
          holder: selected.owner,
          recipient,
          nonce: BigInt(Date.now()),
          expiry,
          chainId: networkConfig.chainId,
          rulesHash: ZERO_BYTES32,
          visibilityPaymentCode:
            recipientMode === 'free'
              ? VisibilityPaymentCode.PrivateFHE
              : VisibilityPaymentCode.Public,
          sponsorMode: Number(sponsorMode) as SponsorMode,
          gasReimbursementLimit: 0n,
        },
        paymentCodeSecret,
      );

      const domain = paymentCodeDomain(networkConfig.chainId, paymentCodeGateway);
      const holderSignature = await signPaymentIntent(selected.owner, domain, intent, activeNetwork);
      const recoveredHolder = await recoverTypedDataAddress({
        domain,
        types: PAYMENT_INTENT_TYPES,
        primaryType: 'PaymentIntent',
        message: intent,
        signature: holderSignature,
      });
      if (recoveredHolder.toLowerCase() !== selected.owner.toLowerCase()) {
        throw new Error(
          `Wallet produced a signature for ${shortAddress(recoveredHolder)}, but this NFT is held by ${shortAddress(selected.owner)}.`,
        );
      }
      const envelope = createSignatureOnlyEnvelope({
        network: networkConfig.codePrefix,
        paymentCodeGateway,
        intent,
        paymentCodeSecret,
        holderSignature,
      });

      setPaymentCode(encodePaymentCode(envelope));
      setCodeMessage('Payment code generated with EIP-712 holder signature. QR is ready.');
    } catch (error) {
      setCodeMessage(error instanceof Error ? error.message : 'Unable to generate payment code');
    }
  }

  async function copyPaymentCode() {
    if (!paymentCode) return;
    await navigator.clipboard.writeText(paymentCode);
    setCodeMessage('Copied');
  }

  return (
    <main className="app-shell">
      <section className="page-head">
        <div>
          <p className="eyebrow">Mogate app</p>
          <h1>Giftcard control</h1>
          <p className="muted">Load a giftcard NFT, unwrap or send it, or generate a programmable payment code before unwrap.</p>
        </div>
        <span className="network-pill">
          {activeNetwork} / {networkConfig.codePrefix}:MGPC1
        </span>
      </section>

      <WalletActionStrip network={activeNetwork} onNetworkChange={setActiveNetwork} />

      <section className="notice-card" role="status">
        <strong>Mint or get NFT from scripts first.</strong>
        <span>For Sepolia, use the existing deployed ERC721MG collection address. This app does not deploy ERC721MG.</span>
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Load NFTs</h2>
            <p>Collection X is defined in the app config for now. This scans token IDs because the basic test collection has no indexer.</p>
          </div>
          <button className="primary-button" disabled={loadState === 'loading'} onClick={loadNfts} type="button">
            {loadState === 'loading' ? 'Loading' : 'Load collection'}
          </button>
        </div>

        <div className="form-grid">
          <label className="field">
            <span>Collection</span>
            <input
              autoComplete="off"
              spellCheck={false}
              value={collectionAddress}
              onChange={(event) => setCollectionAddress(event.target.value as Address)}
            />
          </label>
          <label className="field">
            <span>Holder filter</span>
            <input
              autoComplete="off"
              spellCheck={false}
              value={holderAddress}
              onChange={(event) => setHolderAddress(event.target.value as Address)}
            />
          </label>
          <label className="field">
            <span>Manual token ID</span>
            <input
              inputMode="numeric"
              pattern="[0-9]*"
              value={manualTokenId}
              onChange={(event) => setManualTokenId(event.target.value)}
              placeholder="optional"
            />
          </label>
        </div>

        <StateLine state={loadState} message={loadMessage} />

        {loadState === 'loading' ? <SkeletonList /> : null}
        {loadState === 'success' && items.length === 0 ? (
          <div className="empty-state">
            <strong>No NFT found</strong>
            <span>Mint from scripts, transfer one to this holder, or add a manual token ID.</span>
          </div>
        ) : null}

        {items.length ? (
          <div className="nft-grid">
            {items.map((item) => (
              <button
                className={item.tokenId.toString() === selectedTokenId ? 'nft-card selected' : 'nft-card'}
                key={item.tokenId.toString()}
                onClick={() => setSelectedTokenId(item.tokenId.toString())}
                type="button"
              >
                <div className="nft-media">
                  {item.image ? <img alt={`Token #${item.tokenId.toString()}`} src={item.image} /> : <span>#{item.tokenId.toString()}</span>}
                </div>
                <div>
                  <strong>Token #{item.tokenId.toString()}</strong>
                  {item.metadataName ? <span>{item.metadataName}</span> : null}
                  <span>{shortAddress(item.owner)}</span>
                </div>
                <small>{item.unwrapped ? 'unwrapped/SBT' : 'transferable'} · gas {formatWeiLabel(item.gasReserveWei)}</small>
              </button>
            ))}
          </div>
        ) : null}
      </section>

      <section className="workspace-grid">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>NFT actions</h2>
              <p>{selected ? `Token #${selected.tokenId.toString()}` : 'Select a loaded NFT first.'}</p>
            </div>
          </div>

          <div className="form-grid single">
            <label className="field">
              <span>Send recipient</span>
              <input
                autoComplete="off"
                spellCheck={false}
                value={sendTo}
                onChange={(event) => setSendTo(event.target.value)}
                placeholder="0x..."
              />
            </label>
          </div>

          <div className="button-row">
            <button className="secondary-button" disabled={!selected} onClick={unwrapSelected} type="button">
              Unwrap
            </button>
            <button className="primary-button" disabled={!selected || !sendTo} onClick={sendSelected} type="button">
              Send
            </button>
          </div>
          <p className="inline-status">{actionMessage}</p>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Generate programmable payment</h2>
              <p>Offchain generation signs the EIP-712 payment intent. Merchant consume uses the backend and requires the holder account to be available through the 7702 execution path.</p>
            </div>
            <span className="mode-chip">{generationRoute}</span>
          </div>

          <div className="form-grid">
            <fieldset className="segmented-field">
              <legend>Generation</legend>
              <div className="segments">
                <button
                  className={generationRoute === PaymentCodeGenerationMode.SignatureOnly ? 'active' : ''}
                  onClick={() => setGenerationRoute(PaymentCodeGenerationMode.SignatureOnly)}
                  type="button"
                >
                  Offchain
                </button>
                <button
                  className={generationRoute === PaymentCodeGenerationMode.OnchainActivated ? 'active' : ''}
                  onClick={() => setGenerationRoute(PaymentCodeGenerationMode.OnchainActivated)}
                  type="button"
                >
                  Onchain
                </button>
              </div>
            </fieldset>
            <fieldset className="segmented-field">
              <legend>Recipient</legend>
              <div className="segments">
                <button className={recipientMode === 'locked' ? 'active' : ''} onClick={() => setRecipientMode('locked')} type="button">Locked</button>
                <button className={recipientMode === 'free' ? 'active' : ''} onClick={() => setRecipientMode('free')} type="button">Free</button>
              </div>
            </fieldset>
            <label className="field">
              <span>Locked recipient</span>
              <input
                autoComplete="off"
                disabled={recipientMode === 'free'}
                spellCheck={false}
                value={lockedRecipient}
                onChange={(event) => setLockedRecipient(event.target.value as Address)}
                placeholder={networkConfig.uiDefaults.lockedRecipient}
              />
            </label>
            <label className="field">
              <span>Payment-code gateway</span>
              <input
                autoComplete="off"
                spellCheck={false}
                value={paymentCodeGateway}
                onChange={(event) => setPaymentCodeGateway(event.target.value as Address)}
              />
            </label>
            <label className="field">
              <span>7702 account implementation</span>
              <input
                autoComplete="off"
                spellCheck={false}
                value={mogate7702Account}
                onChange={(event) => setMogate7702Account(event.target.value as Address)}
              />
            </label>
            <label className="field">
              <span>Gas mode</span>
              <select value={sponsorMode} onChange={(event) => setSponsorMode(event.target.value)}>
                <option value={SponsorMode.RecipientPays.toString()}>var_B recipient/merchant pays</option>
                <option value={SponsorMode.ReservedFixed.toString()}>reserved fixed</option>
                <option value={SponsorMode.ReservedMeasured.toString()}>reserved measured</option>
              </select>
            </label>
          </div>

          <label className="checkbox-row">
            <input
              checked={useExpiry}
              onChange={(event) => setUseExpiry(event.target.checked)}
              type="checkbox"
            />
            <span>Use expiry</span>
          </label>
          {useExpiry ? (
            <label className="field compact-field">
              <span>Expiry minutes</span>
              <input
                inputMode="numeric"
                pattern="[0-9]*"
                value={expiryMinutes}
                onChange={(event) => setExpiryMinutes(event.target.value)}
              />
            </label>
          ) : null}
          {recipientMode === 'free' ? (
            <p className="warning-line">Free/unlocked code uses private/FHE visibility by default so the bearer code is not intentionally exposed as public instructions.</p>
          ) : null}

          <div className="button-row">
            <button className="primary-button" disabled={!selected} onClick={generatePaymentCode} type="button">
              Generate code
            </button>
            <button className="secondary-button" disabled={!paymentCode} onClick={copyPaymentCode} type="button">
              Copy code
            </button>
          </div>
          <p className="inline-status">{codeMessage}</p>

          {paymentCode ? (
            <div className="code-output">
              <PaymentCodeQr value={paymentCode} size={420} />
              <textarea readOnly spellCheck={false} value={paymentCode} />
            </div>
          ) : null}
        </section>
      </section>
    </main>
  );

  async function readTokenUri(collection: Address, tokenId: bigint) {
    try {
      return await readClient.readContract({
        address: collection,
        abi: tokenUriAbi,
        functionName: 'tokenURI',
        args: [tokenId],
      }) as string;
    } catch {
      return '';
    }
  }

  async function readGasReserve(collection: Address, tokenId: bigint) {
    try {
      const reserve = await readClient.readContract({
        address: collection,
        abi: optionalNftReadAbi,
        functionName: 'gasReserve',
        args: [collection, tokenId],
      }) as bigint;
      return reserve.toString();
    } catch {
      return undefined;
    }
  }

  async function readUnwrapped(collection: Address, tokenId: bigint) {
    try {
      return await readClient.readContract({
        address: collection,
        abi: optionalNftReadAbi,
        functionName: 'isUnwrapped',
        args: [tokenId],
      }) as boolean;
    } catch {
      try {
        return await readClient.readContract({
          address: collection,
          abi: optionalNftReadAbi,
          functionName: 'unwrappedOfToken',
          args: [tokenId],
        }) as boolean;
      } catch {
        return undefined;
      }
    }
  }
}

function StateLine({ message, state }: { state: string; message: string }) {
  if (!message) return null;
  return <p className={`state-line ${state}`}>{message}</p>;
}

function SkeletonList() {
  return (
    <div className="nft-grid" aria-hidden="true">
      {Array.from({ length: 3 }).map((_, index) => (
        <div className="nft-skeleton" key={index} />
      ))}
    </div>
  );
}

function tokenIdsToScan(manualTokenId: string, scanTokenIdFrom: number, scanTokenIdTo: number) {
  const ids = new Set<bigint>();
  for (let id = scanTokenIdFrom; id <= scanTokenIdTo; id += 1) {
    ids.add(BigInt(id));
  }
  if (/^\d+$/.test(manualTokenId.trim())) {
    ids.add(BigInt(manualTokenId.trim()));
  }
  return [...ids];
}

async function signPaymentIntent(
  holder: Address,
  domain: ReturnType<typeof paymentCodeDomain>,
  intent: PaymentIntent,
  network: MogateNetwork,
): Promise<Hex> {
  const ethereum = getEthereum();
  const networkConfig = evmNetworks[network];
  const walletClient = createWalletClient({
    account: holder,
    chain: {
      id: Number(networkConfig.chainId),
      name: network,
      nativeCurrency: { decimals: 18, name: 'Ether', symbol: 'ETH' },
      rpcUrls: { default: { http: [env.env?.VITE_MOGATE_RPC_URL ?? networkConfig.defaultRpcUrl] } },
    },
    transport: custom(ethereum),
  });

  return walletClient.signTypedData({
    account: holder,
    domain,
    types: PAYMENT_INTENT_TYPES,
    primaryType: 'PaymentIntent',
    message: intent,
  });
}

async function loadMetadata(uri: string): Promise<{ name?: string; image?: string } | undefined> {
  if (!uri) return undefined;

  try {
    if (uri.startsWith('data:application/json;base64,')) {
      return JSON.parse(atob(uri.replace('data:application/json;base64,', ''))) as { name?: string; image?: string };
    }
    if (uri.startsWith('data:application/json,')) {
      return JSON.parse(decodeURIComponent(uri.replace('data:application/json,', ''))) as { name?: string; image?: string };
    }
    if (uri.startsWith('http://') || uri.startsWith('https://')) {
      const response = await fetch(uri);
      if (!response.ok) return undefined;
      return await response.json() as { name?: string; image?: string };
    }
  } catch {
    return undefined;
  }

  return undefined;
}

function getEthereum() {
  const ethereum = (window as unknown as { ethereum?: BrowserEthereumProvider }).ethereum;
  if (!ethereum?.request) {
    throw new Error('Browser wallet missing. Connect MetaMask through wagmi or install a wallet.');
  }
  return ethereum;
}

function safeAddress(value: string | undefined, fallback: Address): Address {
  return value && isAddress(value) ? getAddress(value) : fallback;
}

function shortAddress(address: string) {
  if (!address.startsWith('0x') || address.length < 12) return address;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function formatWeiLabel(value: string | undefined) {
  if (!value || value === '0') return '0 wei';
  return `${value} wei`;
}

function resolveMogateNetwork(value: string | undefined): MogateNetwork {
  return value && value in evmNetworks ? value as MogateNetwork : defaultMogateNetwork;
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <MogateWalletProviders>
      <App />
    </MogateWalletProviders>
  </React.StrictMode>,
);
