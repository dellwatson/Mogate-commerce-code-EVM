// SPDX-License-Identifier: MIT
pragma solidity ^0.8.16;

interface IERC721Giftcard {
    function ownerOf(uint256 tokenId) external view returns (address);
    function transferFrom(address from, address to, uint256 tokenId) external;
}
