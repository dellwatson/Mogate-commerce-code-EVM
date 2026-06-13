// SPDX-License-Identifier: MIT
pragma solidity ^0.8.16;

import {IMogateCentralVault} from "./interfaces/IMogateCentralVault.sol";

/// @title Mogate Mint + Fund Gateway
/// @notice Checkout gateway for minting giftcards and optionally funding the new token ID.
/// @dev Collection-specific mint calldata is supplied by SDK to avoid coupling this repo to CoFHE types.
contract MogateMintFundGateway {
    address public owner;

    mapping(address => bool) public allowedCollections;
    mapping(address => bool) public allowedVaults;

    event OwnerChanged(address indexed oldOwner, address indexed newOwner);
    event CollectionAllowed(address indexed collection, bool allowed);
    event VaultAllowed(address indexed vault, bool allowed);
    event CheckoutMinted(
        bytes32 indexed orderId,
        address indexed collection,
        uint256 indexed tokenId,
        address payer
    );
    event CheckoutFunded(
        bytes32 indexed orderId,
        address indexed vault,
        address indexed collection,
        uint256 tokenId,
        uint256 nativeValue
    );

    error NotOwner();
    error CollectionNotAllowed();
    error VaultNotAllowed();
    error MintFailed(bytes result);
    error BadMintReturn();
    error UnexpectedNativeValue();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(address initialOwner) {
        owner = initialOwner == address(0) ? msg.sender : initialOwner;
        emit OwnerChanged(address(0), owner);
    }

    function setOwner(address newOwner) external onlyOwner {
        emit OwnerChanged(owner, newOwner);
        owner = newOwner;
    }

    function setCollectionAllowed(address collection, bool allowed) external onlyOwner {
        allowedCollections[collection] = allowed;
        emit CollectionAllowed(collection, allowed);
    }

    function setVaultAllowed(address vault, bool allowed) external onlyOwner {
        allowedVaults[vault] = allowed;
        emit VaultAllowed(vault, allowed);
    }

    /// @notice Mint a giftcard and optionally fund its tokenId in a central vault.
    /// @param orderId App/order identifier. Store hash/string offchain if needed.
    /// @param collection Giftcard NFT collection to call.
    /// @param mintCalldata ABI-encoded collection mint call. Must return `uint256 tokenId`.
    /// @param vault Optional funded-giftcard vault. Use address(0) for Voucher Giftcard.
    /// @param fundingData ABI/data interpreted by the selected vault.
    function mintCheckout(
        bytes32 orderId,
        address collection,
        bytes calldata mintCalldata,
        address vault,
        bytes calldata fundingData
    ) external payable returns (uint256 tokenId) {
        if (!allowedCollections[collection]) revert CollectionNotAllowed();

        (bool ok, bytes memory result) = collection.call(mintCalldata);
        if (!ok) revert MintFailed(result);
        if (result.length < 32) revert BadMintReturn();

        tokenId = abi.decode(result, (uint256));

        emit CheckoutMinted(orderId, collection, tokenId, msg.sender);

        if (vault != address(0)) {
            if (!allowedVaults[vault]) revert VaultNotAllowed();
            IMogateCentralVault(vault).fundFromGateway{value: msg.value}(
                collection,
                tokenId,
                msg.sender,
                fundingData
            );

            emit CheckoutFunded(orderId, vault, collection, tokenId, msg.value);
        } else if (msg.value != 0) {
            revert UnexpectedNativeValue();
        }
    }
}
