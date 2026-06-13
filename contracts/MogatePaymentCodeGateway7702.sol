// SPDX-License-Identifier: MIT
pragma solidity ^0.8.16;

import {IERC721Giftcard} from "./interfaces/IERC721Giftcard.sol";
import {IMogateGasSponsorVault} from "./interfaces/IMogateGasSponsorVault.sol";
import {IMogatePaymentCodeGateway7702} from "./interfaces/IMogatePaymentCodeGateway7702.sol";
import {ECDSA} from "./lib/ECDSA.sol";

/// @title Mogate Payment Code Gateway 7702
/// @notice Verifies holder-generated giftcard payment intents for EIP-7702 execution.
/// @dev This contract consumes the code. The 7702 account transfers the NFT directly.
contract MogatePaymentCodeGateway7702 is IMogatePaymentCodeGateway7702 {
    uint8 public constant VISIBILITY_PUBLIC = 0;
    uint8 public constant VISIBILITY_PRIVATE_FHE = 1;

    uint8 public constant SPONSOR_RECIPIENT_PAYS = 0;
    uint8 public constant SPONSOR_RESERVED_FIXED = 1;
    uint8 public constant SPONSOR_RESERVED_MEASURED = 2;

    bytes32 public constant PAYMENT_INTENT_TYPEHASH = keccak256(
        "PaymentIntent(address collection,uint256 tokenId,address holder,address recipient,uint256 nonce,uint256 expiry,uint256 chainId,bytes32 rulesHash,uint8 visibilityPaymentCode,uint8 sponsorMode,uint256 gasReimbursementLimit,bytes32 paymentCodeCommitment)"
    );

    bytes32 public immutable DOMAIN_SEPARATOR;

    address public owner;
    bool public enforceAllowedCollections;
    IMogateGasSponsorVault public gasSponsorVault;

    mapping(address => bool) public allowedCollections;
    mapping(address => mapping(uint256 => bool)) public nonceUsed;
    mapping(bytes32 => bool) public codeGenerated;
    mapping(bytes32 => bool) public codeConsumed;
    mapping(bytes32 => bool) public gasReimbursed;

    event OwnerChanged(address indexed oldOwner, address indexed newOwner);
    event CollectionAllowed(address indexed collection, bool allowed);
    event AllowedCollectionsEnforced(bool enforced);
    event GasSponsorVaultSet(address indexed vault);
    event PaymentIntentGenerated(
        bytes32 indexed codeHash,
        address indexed collection,
        uint256 indexed tokenId,
        address holder,
        address recipient,
        bool unlockedRecipient,
        uint8 visibilityPaymentCode,
        uint8 sponsorMode,
        bytes32 rulesHash
    );
    event PaymentIntentSignatureAccepted(
        bytes32 indexed codeHash,
        address indexed collection,
        uint256 indexed tokenId,
        address holder
    );
    event PaymentIntentConsumed(
        bytes32 indexed codeHash,
        address indexed collection,
        uint256 indexed tokenId,
        address holder,
        address executor,
        address recipient,
        bool unlockedRecipient,
        uint8 visibilityPaymentCode,
        uint8 sponsorMode,
        bytes32 rulesHash
    );
    event GasReimbursed(
        bytes32 indexed codeHash,
        address indexed collection,
        uint256 indexed tokenId,
        address recipient,
        uint256 amount,
        uint8 sponsorMode
    );

    error NotOwner();
    error CollectionNotAllowed();
    error BadHolderAccount();
    error LockedRecipientMismatch();
    error WrongChain();
    error Expired();
    error NonceUsed();
    error CodeNotGenerated();
    error CodeAlreadyGenerated();
    error CodeAlreadyConsumed();
    error NotCurrentHolder();
    error BadPaymentCodeSecret();
    error BadVisibilityMode();
    error BadSponsorMode();
    error GasSponsorUnavailable();
    error GasAlreadyReimbursed();
    error CodeNotConsumed();
    error BadHolderSignature();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(address initialOwner, address initialGasSponsorVault) {
        owner = initialOwner == address(0) ? msg.sender : initialOwner;
        gasSponsorVault = IMogateGasSponsorVault(initialGasSponsorVault);

        DOMAIN_SEPARATOR = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256(bytes("Mogate Payment Code Gateway 7702")),
                keccak256(bytes("1")),
                block.chainid,
                address(this)
            )
        );

        emit OwnerChanged(address(0), owner);
        emit GasSponsorVaultSet(initialGasSponsorVault);
    }

    function setOwner(address newOwner) external onlyOwner {
        emit OwnerChanged(owner, newOwner);
        owner = newOwner;
    }

    function setCollectionAllowed(address collection, bool allowed) external onlyOwner {
        allowedCollections[collection] = allowed;
        emit CollectionAllowed(collection, allowed);
    }

    function setAllowedCollectionsEnforced(bool enforced) external onlyOwner {
        enforceAllowedCollections = enforced;
        emit AllowedCollectionsEnforced(enforced);
    }

    function setGasSponsorVault(address vault) external onlyOwner {
        gasSponsorVault = IMogateGasSponsorVault(vault);
        emit GasSponsorVaultSet(vault);
    }

    /// @notice Holder activates a PaymentCode from a PaymentIntent.
    /// @dev This generation transaction is the scoped approval. It stores only a commitment.
    function generatePaymentCode(
        PaymentIntent calldata intent
    ) external returns (bytes32 codeHash) {
        _validateStaticFields(intent);

        if (msg.sender != intent.holder) revert BadHolderAccount();
        _validateCollection(intent.collection);

        codeHash = hashPaymentIntent(intent);
        if (codeGenerated[codeHash]) revert CodeAlreadyGenerated();

        if (IERC721Giftcard(intent.collection).ownerOf(intent.tokenId) != intent.holder) {
            revert NotCurrentHolder();
        }

        codeGenerated[codeHash] = true;

        emit PaymentIntentGenerated(
            codeHash,
            intent.collection,
            intent.tokenId,
            intent.holder,
            intent.recipient,
            intent.recipient == address(0),
            intent.visibilityPaymentCode,
            intent.sponsorMode,
            intent.rulesHash
        );
    }

    /// @notice Consumes a generated payment intent.
    /// @dev Must be called by the holder's EIP-7702 account. It does not move the NFT.
    function consumePaymentIntent(
        PaymentIntent calldata intent,
        bytes32 paymentCodeSecret,
        address executor
    ) external returns (address recipient, bytes32 codeHash) {
        _validateStaticFields(intent);

        if (msg.sender != intent.holder) revert BadHolderAccount();

        codeHash = hashPaymentIntent(intent);
        if (!codeGenerated[codeHash]) revert CodeNotGenerated();
        recipient = _consumeValidatedPaymentIntent(
            intent,
            paymentCodeSecret,
            executor,
            codeHash
        );
    }

    /// @notice Consumes a holder-signed payment intent without a prior generation tx.
    /// @dev Still must be called by the holder's EIP-7702 account. Signature is inside the code.
    function consumeSignedPaymentIntent(
        PaymentIntent calldata intent,
        bytes32 paymentCodeSecret,
        bytes calldata holderSignature,
        address executor
    ) external returns (address recipient, bytes32 codeHash) {
        _validateStaticFields(intent);
        _validateCollection(intent.collection);

        if (msg.sender != intent.holder) revert BadHolderAccount();

        codeHash = hashPaymentIntent(intent);
        if (ECDSA.recover(codeHash, holderSignature) != intent.holder) {
            revert BadHolderSignature();
        }

        emit PaymentIntentSignatureAccepted(
            codeHash,
            intent.collection,
            intent.tokenId,
            intent.holder
        );

        recipient = _consumeValidatedPaymentIntent(
            intent,
            paymentCodeSecret,
            executor,
            codeHash
        );
    }

    /// @notice Reimburses the executor from a tokenId-scoped gas reserve, if configured.
    /// @dev Called by the holder's 7702 account after successful NFT transfer.
    function reimburseGas(
        PaymentIntent calldata intent,
        bytes32 codeHash,
        address executor,
        uint256 gasUsed
    ) external returns (uint256 reimbursed) {
        if (msg.sender != intent.holder) revert BadHolderAccount();
        if (!codeConsumed[codeHash]) revert CodeNotConsumed();
        if (gasReimbursed[codeHash]) revert GasAlreadyReimbursed();

        uint8 mode = intent.sponsorMode;
        if (mode == SPONSOR_RECIPIENT_PAYS) return 0;

        IMogateGasSponsorVault vault = gasSponsorVault;
        if (address(vault) == address(0)) revert GasSponsorUnavailable();

        if (mode == SPONSOR_RESERVED_FIXED) {
            reimbursed = intent.gasReimbursementLimit;
        } else if (mode == SPONSOR_RESERVED_MEASURED) {
            uint256 measured = gasUsed * tx.gasprice;
            reimbursed = measured > intent.gasReimbursementLimit
                ? intent.gasReimbursementLimit
                : measured;
        } else {
            revert BadSponsorMode();
        }

        gasReimbursed[codeHash] = true;
        if (reimbursed > 0) {
            vault.reimburseGas(intent.collection, intent.tokenId, executor, reimbursed, codeHash);
        }

        emit GasReimbursed(
            codeHash,
            intent.collection,
            intent.tokenId,
            executor,
            reimbursed,
            mode
        );
    }

    function hashPaymentIntent(PaymentIntent calldata intent) public view returns (bytes32) {
        bytes32 structHash = keccak256(
            abi.encode(
                PAYMENT_INTENT_TYPEHASH,
                intent.collection,
                intent.tokenId,
                intent.holder,
                intent.recipient,
                intent.nonce,
                intent.expiry,
                intent.chainId,
                intent.rulesHash,
                intent.visibilityPaymentCode,
                intent.sponsorMode,
                intent.gasReimbursementLimit,
                intent.paymentCodeCommitment
            )
        );

        return keccak256(abi.encodePacked("\x19\x01", DOMAIN_SEPARATOR, structHash));
    }

    function _validateStaticFields(PaymentIntent calldata intent) internal view {
        if (intent.chainId != block.chainid) revert WrongChain();
        if (intent.expiry != 0 && block.timestamp > intent.expiry) revert Expired();

        if (
            intent.visibilityPaymentCode != VISIBILITY_PUBLIC
                && intent.visibilityPaymentCode != VISIBILITY_PRIVATE_FHE
        ) {
            revert BadVisibilityMode();
        }

        if (
            intent.sponsorMode != SPONSOR_RECIPIENT_PAYS
                && intent.sponsorMode != SPONSOR_RESERVED_FIXED
                && intent.sponsorMode != SPONSOR_RESERVED_MEASURED
        ) {
            revert BadSponsorMode();
        }
    }

    function _validateCollection(address collection) internal view {
        if (enforceAllowedCollections && !allowedCollections[collection]) {
            revert CollectionNotAllowed();
        }
    }

    function _consumeValidatedPaymentIntent(
        PaymentIntent calldata intent,
        bytes32 paymentCodeSecret,
        address executor,
        bytes32 codeHash
    ) internal returns (address recipient) {
        if (codeConsumed[codeHash]) revert CodeAlreadyConsumed();
        if (nonceUsed[intent.holder][intent.nonce]) revert NonceUsed();

        if (IERC721Giftcard(intent.collection).ownerOf(intent.tokenId) != intent.holder) {
            revert NotCurrentHolder();
        }

        if (!_matchesPaymentCodeCommitment(intent, paymentCodeSecret)) {
            revert BadPaymentCodeSecret();
        }

        recipient = intent.recipient == address(0) ? executor : intent.recipient;
        if (recipient == address(0)) recipient = executor;
        if (recipient == address(0)) revert LockedRecipientMismatch();

        nonceUsed[intent.holder][intent.nonce] = true;
        codeConsumed[codeHash] = true;

        emit PaymentIntentConsumed(
            codeHash,
            intent.collection,
            intent.tokenId,
            intent.holder,
            executor,
            recipient,
            intent.recipient == address(0),
            intent.visibilityPaymentCode,
            intent.sponsorMode,
            intent.rulesHash
        );
    }

    function _matchesPaymentCodeCommitment(
        PaymentIntent calldata intent,
        bytes32 paymentCodeSecret
    ) internal pure returns (bool) {
        if (intent.visibilityPaymentCode == VISIBILITY_PUBLIC) {
            return keccak256(abi.encodePacked(paymentCodeSecret)) == intent.paymentCodeCommitment;
        }

        // Full CoFHE verification belongs in the private/FHE gateway variant.
        return false;
    }
}
