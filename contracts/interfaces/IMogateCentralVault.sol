// SPDX-License-Identifier: MIT
pragma solidity ^0.8.16;

interface IMogateCentralVault {
    function fundFromGateway(
        address collection,
        uint256 tokenId,
        address payer,
        bytes calldata fundingData
    ) external payable;
}
