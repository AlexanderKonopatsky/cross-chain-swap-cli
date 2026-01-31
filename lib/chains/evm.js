/**
 * EVM Chain Client
 * Handles ERC20 and native token transfers on EVM chains
 */

import { ethers } from 'ethers';
import { CHAINS } from '../utils.js';

// ERC20 ABI for transfer and balance
const ERC20_ABI = [
  'function transfer(address to, uint256 amount) returns (bool)',
  'function balanceOf(address account) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)'
];

// Cache for providers and wallets
const providerCache = new Map();
const walletCache = new Map();

/**
 * Get RPC URL for a chain
 * @param {string} chainId - Chain identifier
 * @returns {string} RPC URL
 */
function getRpcUrl(chainId) {
  const chain = CHAINS[chainId.toLowerCase()];
  if (!chain) {
    throw new Error(`Unknown chain: ${chainId}`);
  }
  return chain.rpc;
}

/**
 * Get provider for a chain
 * @param {string} chainId - Chain identifier
 * @returns {ethers.JsonRpcProvider} Provider instance
 */
export function getProvider(chainId) {
  const chainLower = chainId.toLowerCase();

  if (!providerCache.has(chainLower)) {
    const rpcUrl = getRpcUrl(chainLower);
    const provider = new ethers.JsonRpcProvider(rpcUrl);
    providerCache.set(chainLower, provider);
  }

  return providerCache.get(chainLower);
}

/**
 * Get wallet for a chain
 * @param {string} chainId - Chain identifier
 * @returns {ethers.Wallet} Wallet instance
 */
export function getWallet(chainId) {
  const privateKey = process.env.EVM_PRIVATE_KEY;

  if (!privateKey) {
    throw new Error('EVM_PRIVATE_KEY must be set in .env');
  }

  const chainLower = chainId.toLowerCase();

  if (!walletCache.has(chainLower)) {
    const provider = getProvider(chainLower);
    const wallet = new ethers.Wallet(privateKey, provider);
    walletCache.set(chainLower, wallet);
  }

  return walletCache.get(chainLower);
}

/**
 * Get EVM wallet address
 * @returns {string} Wallet address
 */
export function getEvmAddress() {
  const privateKey = process.env.EVM_PRIVATE_KEY;
  if (!privateKey) {
    throw new Error('EVM_PRIVATE_KEY must be set in .env');
  }
  const wallet = new ethers.Wallet(privateKey);
  return wallet.address;
}

/**
 * Get native token balance (ETH, MATIC, etc.)
 * @param {string} chainId - Chain identifier
 * @param {string} address - Address to check (optional, uses wallet address)
 * @returns {Promise<string>} Balance in wei
 */
export async function getNativeBalance(chainId, address) {
  const provider = getProvider(chainId);
  const targetAddress = address || getEvmAddress();

  const balance = await provider.getBalance(targetAddress);
  return balance.toString();
}

/**
 * Get ERC20 token balance
 * @param {string} chainId - Chain identifier
 * @param {string} tokenAddress - Token contract address
 * @param {string} walletAddress - Wallet address (optional)
 * @returns {Promise<string>} Balance in base units
 */
export async function getTokenBalance(chainId, tokenAddress, walletAddress) {
  const provider = getProvider(chainId);
  const address = walletAddress || getEvmAddress();

  const contract = new ethers.Contract(tokenAddress, ERC20_ABI, provider);
  const balance = await contract.balanceOf(address);

  return balance.toString();
}

/**
 * Transfer ERC20 tokens to deposit address
 * @param {string} chainId - Chain identifier
 * @param {string} tokenAddress - Token contract address
 * @param {string} depositAddress - Destination address
 * @param {string} amount - Amount in base units
 * @returns {Promise<Object>} Transaction result
 */
export async function transferToken(chainId, tokenAddress, depositAddress, amount) {
  const wallet = getWallet(chainId);
  const contract = new ethers.Contract(tokenAddress, ERC20_ABI, wallet);

  const tx = await contract.transfer(depositAddress, amount);
  const receipt = await tx.wait();

  return {
    txHash: receipt.hash,
    success: receipt.status === 1,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString()
  };
}

/**
 * Transfer native tokens (ETH, MATIC, etc.)
 * @param {string} chainId - Chain identifier
 * @param {string} depositAddress - Destination address
 * @param {string} amount - Amount in wei
 * @returns {Promise<Object>} Transaction result
 */
export async function transferNative(chainId, depositAddress, amount) {
  const wallet = getWallet(chainId);

  const tx = await wallet.sendTransaction({
    to: depositAddress,
    value: amount
  });

  const receipt = await tx.wait();

  return {
    txHash: receipt.hash,
    success: receipt.status === 1,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString()
  };
}

/**
 * Execute transfer based on token type
 * @param {string} chainId - Chain identifier
 * @param {Object} token - Token object from 1Click API
 * @param {string} depositAddress - Deposit address
 * @param {string} amount - Amount in base units
 * @returns {Promise<Object>} Transaction result
 */
export async function executeTransfer(chainId, token, depositAddress, amount) {
  const chain = CHAINS[chainId.toLowerCase()];

  // Native token transfer (ETH, MATIC, BNB, AVAX)
  const isNative = token.contractAddress === 'native' ||
                   token.contractAddress === '0x0000000000000000000000000000000000000000' ||
                   token.symbol?.toUpperCase() === chain?.nativeToken;

  if (isNative) {
    return transferNative(chainId, depositAddress, amount);
  }

  // ERC20 token transfer
  return transferToken(chainId, token.contractAddress, depositAddress, amount);
}

/**
 * Estimate gas for a transfer
 * @param {string} chainId - Chain identifier
 * @param {string} tokenAddress - Token address (or 'native')
 * @param {string} depositAddress - Destination address
 * @param {string} amount - Amount in base units
 * @returns {Promise<string>} Estimated gas
 */
export async function estimateGas(chainId, tokenAddress, depositAddress, amount) {
  const wallet = getWallet(chainId);

  if (tokenAddress === 'native') {
    const estimate = await wallet.estimateGas({
      to: depositAddress,
      value: amount
    });
    return estimate.toString();
  }

  const contract = new ethers.Contract(tokenAddress, ERC20_ABI, wallet);
  const estimate = await contract.transfer.estimateGas(depositAddress, amount);
  return estimate.toString();
}

/**
 * Get current gas price
 * @param {string} chainId - Chain identifier
 * @returns {Promise<Object>} Gas price info
 */
export async function getGasPrice(chainId) {
  const provider = getProvider(chainId);
  const feeData = await provider.getFeeData();

  return {
    gasPrice: feeData.gasPrice?.toString(),
    maxFeePerGas: feeData.maxFeePerGas?.toString(),
    maxPriorityFeePerGas: feeData.maxPriorityFeePerGas?.toString()
  };
}
