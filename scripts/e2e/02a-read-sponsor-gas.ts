import { readCurrentSponsorGasBalance } from './lib';

async function main() {
  const balance = await readCurrentSponsorGasBalance();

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
  console.error(error);
  process.exitCode = 1;
});
