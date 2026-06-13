import { rmSync } from "node:fs";
import { type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { flowConfig, type ContractAddressBook } from "./config";
import {
  assertNetworkReady,
  deployContract,
  getAccount,
  getNetworkTarget,
  getPaymentCodePath,
  getPublicClient,
  getStatePath,
  getWalletClient,
  normalizePrivateKey,
  updateConfigContractAddress,
  writeState,
} from "./lib";

async function main() {
  const target = getNetworkTarget();
  if (target !== "anvil") {
    throw new Error("00-prepare-anvil.ts must be run with --network=anvil");
  }
  await assertNetworkReady("00-prepare-anvil");

  rmSync(getStatePath(), { force: true });
  rmSync(getPaymentCodePath(), { force: true });

  const publicClient = getPublicClient();
  const deployer = getWalletClient("deployer");
  const alice = getAccount("alice");
  const bob = getAccount("bob");
  const fundedExecutors = new Map<string, Address>();

  await setNativeBalance(deployer.account.address, "0x3635c9adc5dea00000"); // 1000 ETH
  await setNativeBalance(alice.address, "0x3635c9adc5dea00000"); // 1000 ETH
  await fundOptionalExecutor(
    "PVT_KEY_MERCHANT_EXECUTOR",
    process.env[flowConfig.accounts.merchantExecutor.privateKeyEnv],
    fundedExecutors,
  );
  await fundOptionalExecutor(
    "merchant_consume.executor / PVT_KEY_MERCHANT_EXECUTOR",
    flowConfig.merchant_consume.executor,
    fundedExecutors,
  );

  const gasSponsorVault = await ensureContract(
    "gasSponsorVault",
    "MogateGasSponsorVault",
    [deployer.account.address],
  );
  const paymentCodeGateway = await ensureContract(
    "paymentCodeGateway",
    "MogatePaymentCodeGateway7702",
    [deployer.account.address, gasSponsorVault],
  );

  const nftErc721 = await ensureContract("nft_erc721", "ERC721Basic", []);
  await zeroNativeBalance(bob.address);

  writeState({
    network: "anvil",
    chainId: flowConfig.network.chainIds.anvil.toString(),
    contracts: {
      gasSponsorVault,
      paymentCodeGateway,
      nft_erc721: nftErc721,
    },
  });

  const bobBalance = await publicClient.getBalance({ address: bob.address });
  const executorBalances = await Promise.all(
    Array.from(fundedExecutors.entries()).map(async ([label, address]) => ({
      label,
      address,
      nativeWei: (await publicClient.getBalance({ address })).toString(),
    })),
  );
  console.log(
    JSON.stringify(
      {
        ok: true,
        gasSponsorVault,
        paymentCodeGateway,
        nft_erc721: nftErc721,
        alice: alice.address,
        bob: bob.address,
        bobNativeWei: bobBalance.toString(),
        fundedExecutors: executorBalances,
        note: "Anvil preparation is ERC721Basic-only. ERC721MG/ERC721MG-VA stay Sepolia/CoFHE-only.",
      },
      null,
      2,
    ),
  );
}

async function ensureContract(
  key: keyof ContractAddressBook,
  artifactName: string,
  args: readonly unknown[],
) {
  const address = await deployContract(artifactName, args);
  updateConfigContractAddress(key, address, "anvil");
  console.log(`prepared ${key}: ${address}`);
  return address;
}

async function fundOptionalExecutor(
  label: string,
  privateKeyValue: string | undefined,
  fundedExecutors: Map<string, Address>,
) {
  const privateKey = normalizePrivateKey(privateKeyValue, label);
  if (!privateKey) {
    console.log(`skipped executor funding: ${label} is not set`);
    return;
  }

  const address = privateKeyToAccount(privateKey).address;
  const dedupeKey = address.toLowerCase();
  if (fundedExecutors.has(dedupeKey)) {
    console.log(`executor already funded: ${label} -> ${address}`);
    return;
  }

  await setNativeBalance(address, "0x3635c9adc5dea00000"); // 1000 ETH
  fundedExecutors.set(dedupeKey, address);
  console.log(`funded executor: ${label} -> ${address}`);
}

async function setNativeBalance(address: Address, hexWei: `0x${string}`) {
  const publicClient = getPublicClient();
  await (
    publicClient as {
      request: (args: {
        method: string;
        params: unknown[];
      }) => Promise<unknown>;
    }
  ).request({
    method: "anvil_setBalance",
    params: [address, hexWei],
  });
}

async function zeroNativeBalance(address: Address) {
  const publicClient = getPublicClient();
  await (
    publicClient as {
      request: (args: {
        method: string;
        params: unknown[];
      }) => Promise<unknown>;
    }
  ).request({
    method: "anvil_setBalance",
    params: [address, "0x0"],
  });
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
