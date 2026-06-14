import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Address, Hex } from "viem";
import { formatEther } from "viem";
import {
  assertNetworkReady,
  getAccount,
  getChainId,
  getContractAddresses,
  getNetworkTarget,
  getPublicClient,
  getRpcUrl,
  getWalletClient,
  loadArtifact,
  readState,
  updateConfigContractAddress,
  writeState,
} from "./lib";

const rootDir = fileURLToPath(new URL("../..", import.meta.url));

type DeployRecord = {
  contract: string;
  address: Address;
  txHash: Hex;
  blockNumber: string;
  gasUsed: string;
};

type TxRecord = {
  label: string;
  txHash: Hex;
  blockNumber: string;
  gasUsed: string;
};

async function deploy(contract: string, args: readonly unknown[] = []): Promise<DeployRecord> {
  const publicClient = getPublicClient();
  const wallet = getWalletClient("deployer");
  const artifact = loadArtifact(contract);

  const hash = await wallet.deployContract({
    abi: artifact.abi,
    bytecode: artifact.bytecode.object,
    args,
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (!receipt.contractAddress) {
    throw new Error(`${contract} deployment did not return a contract address`);
  }

  return {
    contract,
    address: receipt.contractAddress,
    txHash: hash,
    blockNumber: receipt.blockNumber.toString(),
    gasUsed: receipt.gasUsed.toString(),
  };
}

async function writeContractTx(input: {
  label: string;
  contract: string;
  address: Address;
  functionName: string;
  args: readonly unknown[];
}): Promise<TxRecord> {
  const publicClient = getPublicClient();
  const wallet = getWalletClient("deployer");
  const artifact = loadArtifact(input.contract);

  const hash = await wallet.writeContract({
    address: input.address,
    abi: artifact.abi,
    functionName: input.functionName,
    args: input.args,
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });

  return {
    label: input.label,
    txHash: hash,
    blockNumber: receipt.blockNumber.toString(),
    gasUsed: receipt.gasUsed.toString(),
  };
}

function logDeploy(record: DeployRecord) {
  console.log(
    `- ${record.contract}: ${record.address} (tx ${record.txHash}, gas ${record.gasUsed})`,
  );
}

async function main() {
  const target = getNetworkTarget();
  if (target !== "arbitrumSepolia") {
    throw new Error(
      `This script deploys Arbitrum Sepolia only. Run with --network=arbitrumSepolia, got ${target}.`,
    );
  }

  await assertNetworkReady("00 deploy arbitrum stack");

  const publicClient = getPublicClient();
  const deployer = getAccount("deployer");
  const deployerBalance = await publicClient.getBalance({ address: deployer.address });
  const owner = deployer.address;

  console.log("00 deploy Arbitrum Sepolia programmable stack");
  console.log(`- network: arbitrumSepolia (chainId ${getChainId(target).toString()})`);
  console.log(`- rpc: ${getRpcUrl(target)}`);
  console.log(`- deployer/owner: ${deployer.address}`);
  console.log(`- deployer balance before: ${formatEther(deployerBalance)} ETH`);

  const deployments: DeployRecord[] = [];
  const setupTxs: TxRecord[] = [];

  const gasSponsorVault = await deploy("MogateGasSponsorVault", [owner]);
  deployments.push(gasSponsorVault);
  logDeploy(gasSponsorVault);

  const centralVault = await deploy("MogateCentralVault", [owner]);
  deployments.push(centralVault);
  logDeploy(centralVault);

  const paymentCodeGateway = await deploy("MogatePaymentCodeGateway7702", [
    owner,
    gasSponsorVault.address,
  ]);
  deployments.push(paymentCodeGateway);
  logDeploy(paymentCodeGateway);

  const mogate7702Account = await deploy("Mogate7702Account");
  deployments.push(mogate7702Account);
  logDeploy(mogate7702Account);

  const mintFundGateway = await deploy("MogateMintFundGateway", [owner]);
  deployments.push(mintFundGateway);
  logDeploy(mintFundGateway);

  const erc721Basic = await deploy("ERC721Basic");
  deployments.push(erc721Basic);
  logDeploy(erc721Basic);

  const erc721mg = await deploy("ERC721MG", ["Mogate Giftcode", "MG"]);
  deployments.push(erc721mg);
  logDeploy(erc721mg);

  const mockUSDC = await deploy("MockERC20", ["Mock USDC", "mUSDC", 6]);
  deployments.push(mockUSDC);
  logDeploy(mockUSDC);

  setupTxs.push(
    await writeContractTx({
      label: "GasSponsorVault authorizes PaymentCodeGateway reimbursement",
      contract: "MogateGasSponsorVault",
      address: gasSponsorVault.address,
      functionName: "setAuthorizedReimburser",
      args: [paymentCodeGateway.address, true],
    }),
  );
  setupTxs.push(
    await writeContractTx({
      label: "CentralVault authorizes PaymentCodeGateway reimbursement",
      contract: "MogateCentralVault",
      address: centralVault.address,
      functionName: "setAuthorizedReimburser",
      args: [paymentCodeGateway.address, true],
    }),
  );
  setupTxs.push(
    await writeContractTx({
      label: "ERC721Basic authorizes PaymentCodeGateway direct-NFT reimbursement",
      contract: "ERC721Basic",
      address: erc721Basic.address,
      functionName: "setAuthorizedReimburser",
      args: [paymentCodeGateway.address, true],
    }),
  );
  for (const collection of [erc721Basic.address, erc721mg.address]) {
    setupTxs.push(
      await writeContractTx({
        label: `PaymentCodeGateway allows collection ${collection}`,
        contract: "MogatePaymentCodeGateway7702",
        address: paymentCodeGateway.address,
        functionName: "setCollectionAllowed",
        args: [collection, true],
      }),
    );
    setupTxs.push(
      await writeContractTx({
        label: `MintFundGateway allows collection ${collection}`,
        contract: "MogateMintFundGateway",
        address: mintFundGateway.address,
        functionName: "setCollectionAllowed",
        args: [collection, true],
      }),
    );
  }
  setupTxs.push(
    await writeContractTx({
      label: "MintFundGateway allows CentralVault",
      contract: "MogateMintFundGateway",
      address: mintFundGateway.address,
      functionName: "setVaultAllowed",
      args: [centralVault.address, true],
    }),
  );
  setupTxs.push(
    await writeContractTx({
      label: "ERC721MG allows MintFundGateway to mint",
      contract: "ERC721MG",
      address: erc721mg.address,
      functionName: "setMinter",
      args: [mintFundGateway.address, true],
    }),
  );

  updateConfigContractAddress("paymentCodeGateway", paymentCodeGateway.address, target);
  updateConfigContractAddress("mogate7702Account", mogate7702Account.address, target);
  updateConfigContractAddress("nft_erc721", erc721Basic.address, target);
  updateConfigContractAddress("nft_erc721mg", erc721mg.address, target);
  updateConfigContractAddress("gasSponsorVault", gasSponsorVault.address, target);
  updateConfigContractAddress("centralVault", centralVault.address, target);
  updateConfigContractAddress("mockUSDC", mockUSDC.address, target);

  const existing = readState();
  writeState({
    ...existing,
    network: target,
    chainId: getChainId(target).toString(),
    contracts: {
      ...getContractAddresses(target),
      ...existing.contracts,
      paymentCodeGateway: paymentCodeGateway.address,
      mogate7702Account: mogate7702Account.address,
      nft_erc721: erc721Basic.address,
      nft_erc721mg: erc721mg.address,
      gasSponsorVault: gasSponsorVault.address,
      centralVault: centralVault.address,
      mockUSDC: mockUSDC.address,
    },
  });

  const balanceAfter = await publicClient.getBalance({ address: deployer.address });
  const report = {
    network: target,
    chainId: getChainId(target).toString(),
    rpcUrl: getRpcUrl(target),
    deployer: deployer.address,
    owner,
    deployerBalanceBeforeWei: deployerBalance.toString(),
    deployerBalanceAfterWei: balanceAfter.toString(),
    deployments,
    setupTxs,
  };
  const outPath = join(rootDir, ".mogate-flow", "arbitrum-sepolia-deployment.json");
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);

  console.log("setup txs");
  for (const tx of setupTxs) {
    console.log(`- ${tx.label}: ${tx.txHash} (gas ${tx.gasUsed})`);
  }
  console.log(`- deployment json: ${outPath}`);
  console.log(`- deployer balance after: ${formatEther(balanceAfter)} ETH`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
