// SPDX-License-Identifier: MIT
pragma solidity ^0.8.16;

import {IMogateGasSponsorVault} from "../interfaces/IMogateGasSponsorVault.sol";
import {ECDSA} from "../lib/ECDSA.sol";

/// @title Mogate ERC721 Basic
/// @notice Normal ERC721-compatible collection with optional direct sponsor-gas reserve.
/// @dev This is the basic collection; sponsor mode is configured at mint/execution time.
contract ERC721Basic is IMogateGasSponsorVault {
    string public name = "Mogate ERC721 Basic";
    string public symbol = "M721";

    uint256 public nextTokenId = 1;
    address public owner;

    bytes32 private constant EIP712_DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 private constant SPONSORED_TRANSFER_TYPEHASH = keccak256(
        "SponsoredTransfer(address collection,uint256 tokenId,address from,address to,address executor,address gasSponsor,uint256 maxGasReimbursement,uint256 nonce,uint256 deadline,uint256 chainId)"
    );
    bytes32 private constant VERSION_HASH = keccak256(bytes("1"));

    mapping(address => bool) public authorizedReimbursers;
    mapping(address => uint256) public sponsoredTransferNonce;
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
    event SponsoredTransferExecuted(
        uint256 indexed tokenId,
        address indexed from,
        address indexed to,
        address executor,
        address gasSponsor,
        uint256 gasReimbursement,
        bytes32 authorizationHash
    );

    error NotOwner();
    error NotTokenOwner();
    error NotAuthorized();
    error InvalidExecutor();
    error InvalidGasSponsor();
    error InvalidRecipient();
    error InvalidSignature();
    error SponsoredTransferExpired();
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

        _transfer(from, to, tokenId);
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

    function sponsoredTransfer(
        address from,
        address to,
        uint256 tokenId,
        address executor,
        address gasSponsor,
        uint256 maxGasReimbursement,
        uint256 deadline,
        bytes calldata signature
    ) external returns (uint256 reimbursed) {
        if (to == address(0)) revert InvalidRecipient();
        if (executor != address(0) && executor != msg.sender) revert InvalidExecutor();
        if (deadline != 0 && block.timestamp > deadline) revert SponsoredTransferExpired();

        uint256 nonce = sponsoredTransferNonce[from];
        bytes32 authorizationHash = sponsoredTransferHash(
            from,
            to,
            tokenId,
            executor,
            gasSponsor,
            maxGasReimbursement,
            nonce,
            deadline
        );

        if (ECDSA.recover(authorizationHash, signature) != from) revert InvalidSignature();
        sponsoredTransferNonce[from] = nonce + 1;

        if (ownerOf(tokenId) != from) revert NotTokenOwner();
        _transfer(from, to, tokenId);

        if (maxGasReimbursement > 0) {
            reimbursed = _reimburseSponsor(tokenId, msg.sender, gasSponsor, maxGasReimbursement, authorizationHash);
        }

        emit SponsoredTransferExecuted(
            tokenId,
            from,
            to,
            msg.sender,
            gasSponsor,
            reimbursed,
            authorizationHash
        );
    }

    function sponsoredTransferHash(
        address from,
        address to,
        uint256 tokenId,
        address executor,
        address gasSponsor,
        uint256 maxGasReimbursement,
        uint256 nonce,
        uint256 deadline
    ) public view returns (bytes32) {
        bytes32 structHash = keccak256(
            abi.encode(
                SPONSORED_TRANSFER_TYPEHASH,
                address(this),
                tokenId,
                from,
                to,
                executor,
                gasSponsor,
                maxGasReimbursement,
                nonce,
                deadline,
                block.chainid
            )
        );

        return keccak256(abi.encodePacked("\x19\x01", _domainSeparator(), structHash));
    }

    function _mint(address to, string calldata uri) internal returns (uint256 tokenId) {
        if (to == address(0)) revert InvalidRecipient();

        tokenId = nextTokenId++;
        _owners[tokenId] = to;
        _balances[to] += 1;
        _tokenUris[tokenId] = uri;

        emit Transfer(address(0), to, tokenId);
    }

    function _transfer(address from, address to, uint256 tokenId) internal {
        delete _tokenApprovals[tokenId];
        _balances[from] -= 1;
        _balances[to] += 1;
        _owners[tokenId] = to;

        emit Transfer(from, to, tokenId);
    }

    function _reimburseSponsor(
        uint256 tokenId,
        address recipient,
        address gasSponsor,
        uint256 amount,
        bytes32 authorizationHash
    ) internal returns (uint256 reimbursed) {
        if (gasSponsor == address(this)) {
            uint256 reserve = gasReserveOfToken[tokenId];
            reimbursed = amount > reserve ? reserve : amount;

            if (reimbursed > 0) {
                gasReserveOfToken[tokenId] = reserve - reimbursed;
                (bool ok,) = payable(recipient).call{value: reimbursed}("");
                require(ok, "Gas reimbursement failed");
            }

            emit GasReimbursed(tokenId, recipient, reimbursed, authorizationHash);
            return reimbursed;
        }

        if (gasSponsor == address(0)) revert InvalidGasSponsor();

        uint256 beforeBalance = recipient.balance;
        IMogateGasSponsorVault(gasSponsor).reimburseGas(
            address(this),
            tokenId,
            recipient,
            amount,
            authorizationHash
        );
        return recipient.balance - beforeBalance;
    }

    function _domainSeparator() internal view returns (bytes32) {
        return keccak256(
            abi.encode(
                EIP712_DOMAIN_TYPEHASH,
                keccak256(bytes(name)),
                VERSION_HASH,
                block.chainid,
                address(this)
            )
        );
    }
}
