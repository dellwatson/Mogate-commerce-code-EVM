// SPDX-License-Identifier: MIT
pragma solidity ^0.8.16;

import {IERC721Giftcard} from "./interfaces/IERC721Giftcard.sol";
import {IMogatePaymentCodeGateway7702} from "./interfaces/IMogatePaymentCodeGateway7702.sol";

/// @title Mogate 7702 Account Template
/// @notice Delegated EOA code for executing scoped Mogate payment-code transfers.
/// @dev Under EIP-7702 this code runs in the user's EOA context.
contract Mogate7702Account {
    struct PaymentCodePackage {
        address paymentCodeGateway;
        IMogatePaymentCodeGateway7702.PaymentIntent intent;
        bytes32 paymentCodeSecret;
    }

    struct SignedPaymentCodePackage {
        address paymentCodeGateway;
        IMogatePaymentCodeGateway7702.PaymentIntent intent;
        bytes32 paymentCodeSecret;
        bytes holderSignature;
    }

    event PaymentCodeGenerated(
        address indexed gateway,
        bytes32 indexed codeHash,
        address indexed collection,
        uint256 tokenId,
        address holder
    );
    event PaymentCodeTransferExecuted(
        address indexed gateway,
        bytes32 indexed codeHash,
        address indexed collection,
        uint256 tokenId,
        address holder,
        address executor,
        address recipient,
        uint256 gasReimbursed
    );

    error NotDelegatedHolder();
    error BadGateway();

    /// @notice Holder-side activation of a programmable-payment-code package.
    /// @dev The merchant cannot consume the code until this has been executed.
    function generatePaymentCode(
        address paymentCodeGateway,
        IMogatePaymentCodeGateway7702.PaymentIntent calldata intent
    ) external returns (bytes32 codeHash) {
        if (paymentCodeGateway == address(0)) revert BadGateway();
        if (address(this) != intent.holder) revert NotDelegatedHolder();

        codeHash = IMogatePaymentCodeGateway7702(paymentCodeGateway).generatePaymentCode(intent);

        emit PaymentCodeGenerated(
            paymentCodeGateway,
            codeHash,
            intent.collection,
            intent.tokenId,
            intent.holder
        );
    }

    /// @notice Merchant-side execution of one opaque programmable-payment-code package.
    /// @dev Merchant apps can pass the decoded bytes from `arb:MGPC1:...`.
    function executePaymentCode(
        bytes calldata paymentCodePackage
    ) external payable returns (address recipient, bytes32 codeHash, uint256 gasReimbursed) {
        PaymentCodePackage memory package = abi.decode(paymentCodePackage, (PaymentCodePackage));
        return _consumePaymentCode(
            package.paymentCodeGateway,
            package.intent,
            package.paymentCodeSecret
        );
    }

    /// @notice Merchant-side execution of one holder-signed programmable-payment-code package.
    /// @dev This variant does not require a prior onchain generation transaction.
    function executeSignedPaymentCode(
        bytes calldata signedPaymentCodePackage
    ) external payable returns (address recipient, bytes32 codeHash, uint256 gasReimbursed) {
        SignedPaymentCodePackage memory package =
            abi.decode(signedPaymentCodePackage, (SignedPaymentCodePackage));
        return _consumeSignedPaymentCode(
            package.paymentCodeGateway,
            package.intent,
            package.paymentCodeSecret,
            package.holderSignature
        );
    }

    /// @notice Execute a generated programmable payment intent.
    /// @dev `address(this)` is the holder EOA when executed through EIP-7702.
    function consumePaymentCode(
        address paymentCodeGateway,
        IMogatePaymentCodeGateway7702.PaymentIntent calldata intent,
        bytes32 paymentCodeSecret
    ) external payable returns (address recipient, bytes32 codeHash, uint256 gasReimbursed) {
        return _consumePaymentCode(paymentCodeGateway, intent, paymentCodeSecret);
    }

    /// @notice Execute a holder-signed payment intent without prior onchain activation.
    /// @dev `holderSignature` is part of the user-facing code package.
    function consumeSignedPaymentCode(
        address paymentCodeGateway,
        IMogatePaymentCodeGateway7702.PaymentIntent calldata intent,
        bytes32 paymentCodeSecret,
        bytes calldata holderSignature
    ) external payable returns (address recipient, bytes32 codeHash, uint256 gasReimbursed) {
        return _consumeSignedPaymentCode(
            paymentCodeGateway,
            intent,
            paymentCodeSecret,
            holderSignature
        );
    }

    function _consumePaymentCode(
        address paymentCodeGateway,
        IMogatePaymentCodeGateway7702.PaymentIntent memory intent,
        bytes32 paymentCodeSecret
    ) internal returns (address recipient, bytes32 codeHash, uint256 gasReimbursed) {
        uint256 startGas = gasleft();

        if (paymentCodeGateway == address(0)) revert BadGateway();
        if (address(this) != intent.holder) revert NotDelegatedHolder();

        IMogatePaymentCodeGateway7702 paymentGateway =
            IMogatePaymentCodeGateway7702(paymentCodeGateway);

        (recipient, codeHash) = paymentGateway.consumePaymentIntent(
            intent,
            paymentCodeSecret,
            msg.sender
        );

        gasReimbursed = _transferGiftcardAndReimburse(
            paymentGateway,
            paymentCodeGateway,
            intent,
            recipient,
            codeHash,
            startGas
        );
    }

    function _consumeSignedPaymentCode(
        address paymentCodeGateway,
        IMogatePaymentCodeGateway7702.PaymentIntent memory intent,
        bytes32 paymentCodeSecret,
        bytes memory holderSignature
    ) internal returns (address recipient, bytes32 codeHash, uint256 gasReimbursed) {
        uint256 startGas = gasleft();

        if (paymentCodeGateway == address(0)) revert BadGateway();
        if (address(this) != intent.holder) revert NotDelegatedHolder();

        IMogatePaymentCodeGateway7702 paymentGateway =
            IMogatePaymentCodeGateway7702(paymentCodeGateway);

        (recipient, codeHash) = paymentGateway.consumeSignedPaymentIntent(
            intent,
            paymentCodeSecret,
            holderSignature,
            msg.sender
        );

        gasReimbursed = _transferGiftcardAndReimburse(
            paymentGateway,
            paymentCodeGateway,
            intent,
            recipient,
            codeHash,
            startGas
        );
    }

    function _transferGiftcardAndReimburse(
        IMogatePaymentCodeGateway7702 paymentGateway,
        address paymentCodeGateway,
        IMogatePaymentCodeGateway7702.PaymentIntent memory intent,
        address recipient,
        bytes32 codeHash,
        uint256 startGas
    ) internal returns (uint256 gasReimbursed) {
        IERC721Giftcard(intent.collection).transferFrom(intent.holder, recipient, intent.tokenId);

        uint256 gasUsed = startGas - gasleft();
        gasReimbursed = paymentGateway.reimburseGas(intent, codeHash, msg.sender, gasUsed);

        emit PaymentCodeTransferExecuted(
            paymentCodeGateway,
            codeHash,
            intent.collection,
            intent.tokenId,
            intent.holder,
            msg.sender,
            recipient,
            gasReimbursed
        );
    }
}
