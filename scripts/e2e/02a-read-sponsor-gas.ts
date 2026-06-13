import { assertNetworkReady, getChainId, getNetworkTarget, readCurrentSponsorGasBalance } from './lib';

async function main() {
  await assertNetworkReady('02a-read-sponsor-gas');
  const balance = await readCurrentSponsorGasBalance();

  console.log('02a sponsor gas balance');
  console.log(`- network: ${getNetworkTarget()} (chainId ${getChainId().toString()})`);
  console.log(
    JSON.stringify(
      {
        sponsorGasType: balance.sponsorGasType,
        reservationType: balance.reservationType,
        collection: balance.collection,
        tokenId: balance.tokenId,
        location: balance.location,
        sponsorAddress: balance.sponsorAddress ?? null,
        amountWei: balance.amountWei.toString(),
        amountEth: balance.amountEth,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
