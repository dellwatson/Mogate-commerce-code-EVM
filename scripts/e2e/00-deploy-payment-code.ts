import { ZERO_ADDRESS } from "../../packages/sdk/payment-code";
import { type ContractAddressBook } from "./config";
import {
  assertNetworkReady,
  configAddress,
  deployContract,
  getAccount,
  getContractAddresses,
  getNetworkTarget,
  getPublicClient,
  readState,
  updateConfigContractAddress,
  writeState,
} from "./lib";

async function main() {
  await assertNetworkReady("00-deploy-payment-code");

  const target = getNetworkTarget();
  const addressBook = getContractAddresses(target);
  const state = readState();
  const deployOwner = process.env.DEPLOY_OWNER ?? getAccount("deployer").address;

  console.log("00 deploy payment-code contracts");
  console.log(`- network: ${target}`);
  console.log(`- note: this does not deploy or replace ERC721MG`);

  const gasSponsorVault = await ensureContract(
    "gasSponsorVault",
    "MogateGasSponsorVault",
    [deployOwner],
  );

  const paymentCodeGateway = await ensureContract(
    "paymentCodeGateway",
    "MogatePaymentCodeGateway7702",
    [deployOwner, gasSponsorVault],
  );

  const mogate7702Account = await ensureContract(
    "mogate7702Account",
    "Mogate7702Account",
    [],
  );

  writeState({
    ...state,
    network: target,
    contracts: {
      ...state.contracts,
      gasSponsorVault,
      paymentCodeGateway,
      mogate7702Account,
    },
  });

  console.log("deploy result");
  console.log(`- gasSponsorVault: ${gasSponsorVault}`);
  console.log(`- paymentCodeGateway: ${paymentCodeGateway}`);
  console.log(`- mogate7702Account: ${mogate7702Account}`);

  async function ensureContract(
    key: keyof ContractAddressBook,
    artifactName: string,
    args: readonly unknown[],
  ) {
    const configured =
      configAddress(addressBook[key]) ??
      configAddress(state.contracts[key]);

    if (configured && await hasCode(configured)) {
      console.log(`- ${key}: using existing ${configured}`);
      return configured;
    }

    if (configured && configured !== ZERO_ADDRESS) {
      console.log(`- ${key}: configured address has no code, redeploying (${configured})`);
    }

    const deployArgs = args.map((arg) => arg === undefined ? ZERO_ADDRESS : arg);
    const deployed = await deployContract(artifactName, deployArgs);
    updateConfigContractAddress(key, deployed, target);
    console.log(`- ${key}: deployed ${deployed}`);
    return deployed;
  }
}

async function hasCode(address: `0x${string}`) {
  const code = await getPublicClient().getCode({ address });
  return Boolean(code && code !== "0x");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
