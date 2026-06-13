// SPDX-License-Identifier: MIT
pragma solidity ^0.8.16;

import {IMogateGasSponsorVault} from "../interfaces/IMogateGasSponsorVault.sol";

/// @title Mogate ERC721 Basic
/// @notice Normal ERC721-compatible collection with optional direct sponsor-gas reserve.
/// @dev This is the basic collection; sponsor mode is configured at mint/execution time.
contract ERC721Basic is IMogateGasSponsorVault {
    string public name = "Mogate ERC721 Basic";
    string public symbol = "M721";

    uint256 public nextTokenId = 1;
    address public owner;

    mapping(address => bool) public authorizedReimbursers;
    mapping(uint256 => address) private _owners;
    mapping(address => uint256) private _balances;
    mapping(uint256 => address) private _tokenApprovals;
    mapping(address => mapping(address => bool)) private _operatorApprovals;
    mapping(uint256 => string) private _tokenUris;
    mapping(uint256 => uint256) public gasReserveOfToken;

    event Transfer(address indexed from, address indexed to, uint256 indexed tokenId);
    event Approval(address indexed owner, address indexed approved, uint256 indexed tokenId);
    event ApprovalForAll(address indexed owner, address indexed operator, bool approved);
    event ReimburserSet(address indexed reimburser, bool allowed);
    event GasReserved(uint256 indexed tokenId, address indexed payer, uint256 amount);
    event GasReimbursed(
        uint256 indexed tokenId,
        address indexed recipient,
        uint256 amount,
        bytes32 codeHash
    );

    error NotOwner();
    error NotTokenOwner();
    error NotAuthorized();
    error InvalidRecipient();
    error MissingToken();
    error WrongCollection();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor() {
        owner = msg.sender;
    }

    receive() external payable {}

    function setAuthorizedReimburser(address reimburser, bool allowed) external onlyOwner {
        authorizedReimbursers[reimburser] = allowed;
        emit ReimburserSet(reimburser, allowed);
    }

    function mint(address to, string calldata uri) external returns (uint256 tokenId) {
        tokenId = _mint(to, uri);
    }

    function mintWithGasReserve(
        address to,
        string calldata uri
    ) external payable returns (uint256 tokenId) {
        tokenId = _mint(to, uri);
        gasReserveOfToken[tokenId] += msg.value;
        emit GasReserved(tokenId, msg.sender, msg.value);
    }

    function reserveGas(uint256 tokenId) external payable {
        ownerOf(tokenId);
        gasReserveOfToken[tokenId] += msg.value;
        emit GasReserved(tokenId, msg.sender, msg.value);
    }

    function gasReserve(address collection, uint256 tokenId) external view returns (uint256) {
        if (collection != address(this)) revert WrongCollection();
        return gasReserveOfToken[tokenId];
    }

    function reimburseGas(
        address collection,
        uint256 tokenId,
        address recipient,
        uint256 amount,
        bytes32 codeHash
    ) external {
        if (collection != address(this)) revert WrongCollection();
        if (!authorizedReimbursers[msg.sender]) revert NotAuthorized();
        if (recipient == address(0)) revert InvalidRecipient();

        uint256 reserve = gasReserveOfToken[tokenId];
        uint256 reimbursed = amount > reserve ? reserve : amount;

        if (reimbursed > 0) {
            gasReserveOfToken[tokenId] = reserve - reimbursed;
            (bool ok,) = payable(recipient).call{value: reimbursed}("");
            require(ok, "Gas reimbursement failed");
        }

        emit GasReimbursed(tokenId, recipient, reimbursed, codeHash);
    }

    function ownerOf(uint256 tokenId) public view returns (address tokenOwner) {
        tokenOwner = _owners[tokenId];
        if (tokenOwner == address(0)) revert MissingToken();
    }

    function balanceOf(address account) external view returns (uint256) {
        if (account == address(0)) revert InvalidRecipient();
        return _balances[account];
    }

    function tokenURI(uint256 tokenId) external view returns (string memory) {
        ownerOf(tokenId);
        return _tokenUris[tokenId];
    }

    function approve(address spender, uint256 tokenId) external {
        address tokenOwner = ownerOf(tokenId);
        if (msg.sender != tokenOwner && !_operatorApprovals[tokenOwner][msg.sender]) {
            revert NotAuthorized();
        }

        _tokenApprovals[tokenId] = spender;
        emit Approval(tokenOwner, spender, tokenId);
    }

    function getApproved(uint256 tokenId) external view returns (address) {
        ownerOf(tokenId);
        return _tokenApprovals[tokenId];
    }

    function setApprovalForAll(address operator, bool approved) external {
        _operatorApprovals[msg.sender][operator] = approved;
        emit ApprovalForAll(msg.sender, operator, approved);
    }

    function isApprovedForAll(address tokenOwner, address operator) external view returns (bool) {
        return _operatorApprovals[tokenOwner][operator];
    }

    function transferFrom(address from, address to, uint256 tokenId) public {
        if (to == address(0)) revert InvalidRecipient();

        address tokenOwner = ownerOf(tokenId);
        if (tokenOwner != from) revert NotTokenOwner();
        if (
            msg.sender != tokenOwner && _tokenApprovals[tokenId] != msg.sender
                && !_operatorApprovals[tokenOwner][msg.sender]
        ) {
            revert NotAuthorized();
        }

        delete _tokenApprovals[tokenId];
        _balances[from] -= 1;
        _balances[to] += 1;
        _owners[tokenId] = to;

        emit Transfer(from, to, tokenId);
    }

    function safeTransferFrom(address from, address to, uint256 tokenId) external {
        transferFrom(from, to, tokenId);
    }

    function safeTransferFrom(
        address from,
        address to,
        uint256 tokenId,
        bytes calldata
    ) external {
        transferFrom(from, to, tokenId);
    }

    function _mint(address to, string calldata uri) internal returns (uint256 tokenId) {
        if (to == address(0)) revert InvalidRecipient();

        tokenId = nextTokenId++;
        _owners[tokenId] = to;
        _balances[to] += 1;
        _tokenUris[tokenId] = uri;

        emit Transfer(address(0), to, tokenId);
    }
}
