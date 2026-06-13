// SPDX-License-Identifier: MIT
pragma solidity ^0.8.16;

import {IMogateCentralVault} from "./interfaces/IMogateCentralVault.sol";
import {IMogateGasSponsorVault} from "./interfaces/IMogateGasSponsorVault.sol";

interface IERC20Minimal {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @title Mogate Central Vault
/// @notice Product vault for tokenId-scoped funded giftcard balances.
contract MogateCentralVault is IMogateCentralVault, IMogateGasSponsorVault {
    address public owner;

    mapping(address => bool) public authorizedReimbursers;
    mapping(bytes32 => uint256) public nativeBalanceOf;
    mapping(bytes32 => uint256) public gasReserveOf;
    mapping(bytes32 => mapping(address => uint256)) public erc20BalanceOf;

    event OwnerChanged(address indexed oldOwner, address indexed newOwner);
    event ReimburserSet(address indexed reimburser, bool allowed);
    event Funded(address indexed collection, uint256 indexed tokenId, address indexed payer, uint256 amount);
    event Erc20Funded(
        address indexed collection,
        uint256 indexed tokenId,
        address indexed token,
        address payer,
        uint256 amount
    );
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
    error BadFundingData();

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

    /// @notice Funding hook used by MogateMintFundGateway after collection mint.
    /// @dev Empty fundingData means native-only funding. Non-empty data is `(address token, uint256 amount)`.
    function fundFromGateway(
        address collection,
        uint256 tokenId,
        address payer,
        bytes calldata fundingData
    ) external payable {
        if (msg.value > 0) {
            nativeBalanceOf[_key(collection, tokenId)] += msg.value;
            emit Funded(collection, tokenId, payer, msg.value);
        }

        if (fundingData.length > 0) {
            if (fundingData.length != 64) revert BadFundingData();
            (address token, uint256 amount) = abi.decode(fundingData, (address, uint256));
            _fundGiftcardErc20(collection, tokenId, token, payer, amount);
        }
    }

    function fundGiftcard(address collection, uint256 tokenId) external payable {
        nativeBalanceOf[_key(collection, tokenId)] += msg.value;
        emit Funded(collection, tokenId, msg.sender, msg.value);
    }

    function fundGiftcardErc20(
        address collection,
        uint256 tokenId,
        address token,
        uint256 amount
    ) external {
        _fundGiftcardErc20(collection, tokenId, token, msg.sender, amount);
    }

    function reserveGas(address collection, uint256 tokenId) external payable {
        gasReserveOf[_key(collection, tokenId)] += msg.value;
        emit GasReserved(collection, tokenId, msg.sender, msg.value);
    }

    function nativeBalance(address collection, uint256 tokenId) external view returns (uint256) {
        return nativeBalanceOf[_key(collection, tokenId)];
    }

    function erc20Balance(
        address collection,
        uint256 tokenId,
        address token
    ) external view returns (uint256) {
        return erc20BalanceOf[_key(collection, tokenId)][token];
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

    function _fundGiftcardErc20(
        address collection,
        uint256 tokenId,
        address token,
        address payer,
        uint256 amount
    ) internal {
        require(IERC20Minimal(token).transferFrom(payer, address(this), amount), "ERC20 funding failed");
        erc20BalanceOf[_key(collection, tokenId)][token] += amount;
        emit Erc20Funded(collection, tokenId, token, payer, amount);
    }

    function _key(address collection, uint256 tokenId) internal pure returns (bytes32) {
        return keccak256(abi.encode(collection, tokenId));
    }
}
