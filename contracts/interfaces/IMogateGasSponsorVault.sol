// SPDX-License-Identifier: MIT
pragma solidity ^0.8.16;

interface IMogateGasSponsorVault {
    function reimburseGas(
        address collection,
        uint256 tokenId,
        address recipient,
        uint256 amount,
        bytes32 codeHash
    ) external;
}
