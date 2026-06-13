// SPDX-License-Identifier: MIT
pragma solidity ^0.8.16;

interface IMogatePaymentCodeGateway7702 {
    struct PaymentIntent {
        address collection;
        uint256 tokenId;
        address holder;
        address recipient; // address(0) = unlocked/free recipient, executor receives.
        uint256 nonce;
        uint256 expiry; // 0 = no expiry.
        uint256 chainId;
        bytes32 rulesHash;
        uint8 visibilityPaymentCode; // 0 = public code, 1 = private/CoFHE code variant.
        uint8 sponsorMode; // 0 = recipient pays, 1 = reserved fixed, 2 = reserved measured.
        uint256 gasReimbursementLimit;
        bytes32 paymentCodeCommitment; // keccak256(secret) or CoFHE commitment/handle.
    }

    function generatePaymentCode(PaymentIntent calldata intent) external returns (bytes32 codeHash);

    function consumePaymentIntent(
        PaymentIntent calldata intent,
        bytes32 paymentCodeSecret,
        address executor
    ) external returns (address recipient, bytes32 codeHash);

    function consumeSignedPaymentIntent(
        PaymentIntent calldata intent,
        bytes32 paymentCodeSecret,
        bytes calldata holderSignature,
        address executor
    ) external returns (address recipient, bytes32 codeHash);

    function reimburseGas(
        PaymentIntent calldata intent,
        bytes32 codeHash,
        address executor,
        uint256 gasUsed
    ) external returns (uint256 reimbursed);
}
