// SPDX-License-Identifier: MIT
pragma solidity ^0.8.16;

import {IMogateGasSponsorVault} from "./interfaces/IMogateGasSponsorVault.sol";

/// @title Mogate Gas Sponsor Vault
/// @notice TokenId-scoped native gas reserve for var-A / var-A+7702 reimbursement.
contract MogateGasSponsorVault is IMogateGasSponsorVault {
    address public owner;

    mapping(address => bool) public authorizedReimbursers;
    mapping(bytes32 => uint256) public gasReserveOf;

    event OwnerChanged(address indexed oldOwner, address indexed newOwner);
    event ReimburserSet(address indexed reimburser, bool allowed);
    event GasReserved(
        address indexed collection,
        uint256 indexed tokenId,
        address indexed payer,
        uint256 amount
    );
    event GasReimbursed(
        address indexed collection,
        uint256 indexed tokenId,
        address indexed recipient,
        uint256 amount,
        bytes32 codeHash
    );

    error NotOwner();
    error NotAuthorizedReimburser();
    error InvalidRecipient();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(address initialOwner) {
        owner = initialOwner == address(0) ? msg.sender : initialOwner;
        emit OwnerChanged(address(0), owner);
    }

    receive() external payable {}

    function setOwner(address newOwner) external onlyOwner {
        emit OwnerChanged(owner, newOwner);
        owner = newOwner;
    }

    function setAuthorizedReimburser(address reimburser, bool allowed) external onlyOwner {
        authorizedReimbursers[reimburser] = allowed;
        emit ReimburserSet(reimburser, allowed);
    }

    function reserveGas(address collection, uint256 tokenId) external payable {
        gasReserveOf[_key(collection, tokenId)] += msg.value;
        emit GasReserved(collection, tokenId, msg.sender, msg.value);
    }

    function gasReserve(address collection, uint256 tokenId) external view returns (uint256) {
        return gasReserveOf[_key(collection, tokenId)];
    }

    function reimburseGas(
        address collection,
        uint256 tokenId,
        address recipient,
        uint256 amount,
        bytes32 codeHash
    ) external {
        if (!authorizedReimbursers[msg.sender]) revert NotAuthorizedReimburser();
        if (recipient == address(0)) revert InvalidRecipient();

        bytes32 key = _key(collection, tokenId);
        uint256 reserve = gasReserveOf[key];
        uint256 reimbursed = amount > reserve ? reserve : amount;

        if (reimbursed > 0) {
            gasReserveOf[key] = reserve - reimbursed;
            (bool ok,) = payable(recipient).call{value: reimbursed}("");
            require(ok, "Gas reimbursement failed");
        }

        emit GasReimbursed(collection, tokenId, recipient, reimbursed, codeHash);
    }

    function _key(address collection, uint256 tokenId) internal pure returns (bytes32) {
        return keccak256(abi.encode(collection, tokenId));
    }
}
