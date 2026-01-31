/**
 * Convert human-readable amount to base units (smallest denomination)
 * @param {string} amountStr - Amount as string (e.g., "1.5")
 * @param {number} decimals - Token decimals (e.g., 18 for ETH, 6 for USDC)
 * @returns {string} Amount in base units
 */
export function toBaseUnits(amountStr, decimals) {
  if (!amountStr || isNaN(Number(amountStr))) return '0';

  const [intPart, fracPart = ''] = amountStr.split('.');
  const fracPadded = (fracPart + '0'.repeat(decimals)).slice(0, decimals);
  const normalized = `${BigInt(intPart || '0')}${fracPadded}`;
  const result = normalized.replace(/^0+(?=\d)/, '');

  return result.length ? result : '0';
}

/**
 * Convert base units to human-readable amount
 * @param {string} baseUnits - Amount in base units
 * @param {number} decimals - Token decimals
 * @returns {string} Human-readable amount
 */
export function fromBaseUnits(baseUnits, decimals) {
  if (!baseUnits || baseUnits === '0') return '0';

  const str = baseUnits.toString().padStart(decimals + 1, '0');
  const intPart = str.slice(0, -decimals) || '0';
  const fracPart = str.slice(-decimals).replace(/0+$/, '');

  return fracPart ? `${intPart}.${fracPart}` : intPart;
}

/**
 * Parse token identifier in format "chain:token"
 * @param {string} tokenStr - Token string (e.g., "near:wrap.near", "base:usdc")
 * @returns {{ chain: string, token: string }}
 */
export function parseTokenId(tokenStr) {
  const parts = tokenStr.split(':');
  if (parts.length < 2) {
    throw new Error(`Invalid token format: ${tokenStr}. Expected format: chain:token (e.g., near:wrap.near)`);
  }
  return {
    chain: parts[0].toLowerCase(),
    token: parts.slice(1).join(':') // Handle tokens with colons in the name
  };
}

/**
 * Format amount with token symbol for display
 * @param {string} amount - Amount in base units
 * @param {number} decimals - Token decimals
 * @param {string} symbol - Token symbol
 * @returns {string} Formatted string
 */
export function formatAmount(amount, decimals, symbol) {
  const humanReadable = fromBaseUnits(amount, decimals);
  return `${humanReadable} ${symbol}`;
}

/**
 * Sleep for specified milliseconds
 * @param {number} ms - Milliseconds to sleep
 * @returns {Promise<void>}
 */
export function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Get deadline ISO string (default: 1 hour from now)
 * @param {number} hoursFromNow - Hours from now for deadline
 * @returns {string} ISO 8601 date string
 */
export function getDeadline(hoursFromNow = 1) {
  const deadline = new Date();
  deadline.setHours(deadline.getHours() + hoursFromNow);
  return deadline.toISOString();
}

/**
 * Chain configurations
 */
export const CHAINS = {
  near: {
    id: 'near',
    name: 'NEAR',
    nativeToken: 'NEAR',
    rpc: {
      mainnet: 'https://rpc.mainnet.near.org',
      testnet: 'https://rpc.testnet.near.org'
    },
    explorer: {
      mainnet: 'https://nearblocks.io/txns',
      testnet: 'https://testnet.nearblocks.io/txns'
    }
  },
  ethereum: {
    id: 'ethereum',
    name: 'Ethereum',
    nativeToken: 'ETH',
    chainId: 1,
    rpc: 'https://eth.llamarpc.com',
    explorer: 'https://etherscan.io/tx'
  },
  base: {
    id: 'base',
    name: 'Base',
    nativeToken: 'ETH',
    chainId: 8453,
    rpc: 'https://mainnet.base.org',
    explorer: 'https://basescan.org/tx'
  },
  arbitrum: {
    id: 'arbitrum',
    name: 'Arbitrum',
    nativeToken: 'ETH',
    chainId: 42161,
    rpc: 'https://arb1.arbitrum.io/rpc',
    explorer: 'https://arbiscan.io/tx'
  },
  polygon: {
    id: 'polygon',
    name: 'Polygon',
    nativeToken: 'MATIC',
    chainId: 137,
    rpc: 'https://polygon-rpc.com',
    explorer: 'https://polygonscan.com/tx'
  },
  solana: {
    id: 'solana',
    name: 'Solana',
    nativeToken: 'SOL',
    rpc: {
      mainnet: 'https://api.mainnet-beta.solana.com',
      devnet: 'https://api.devnet.solana.com'
    },
    explorer: 'https://solscan.io/tx'
  },
  bsc: {
    id: 'bsc',
    name: 'BNB Chain',
    nativeToken: 'BNB',
    chainId: 56,
    rpc: 'https://bsc-dataseed.binance.org',
    explorer: 'https://bscscan.com/tx'
  },
  avalanche: {
    id: 'avalanche',
    name: 'Avalanche',
    nativeToken: 'AVAX',
    chainId: 43114,
    rpc: 'https://api.avax.network/ext/bc/C/rpc',
    explorer: 'https://snowtrace.io/tx'
  }
};

/**
 * Get chain type (near, evm, solana)
 * @param {string} chainId - Chain identifier
 * @returns {string} Chain type
 */
export function getChainType(chainId) {
  const chain = chainId.toLowerCase();
  if (chain === 'near') return 'near';
  if (chain === 'solana') return 'solana';
  return 'evm';
}

/**
 * Get explorer URL for transaction
 * @param {string} chainId - Chain identifier
 * @param {string} txHash - Transaction hash
 * @param {string} network - Network (mainnet/testnet)
 * @returns {string} Explorer URL
 */
export function getExplorerUrl(chainId, txHash, network = 'mainnet') {
  const chain = CHAINS[chainId.toLowerCase()];
  if (!chain) return `Unknown chain: ${chainId}`;

  const explorer = typeof chain.explorer === 'object'
    ? chain.explorer[network]
    : chain.explorer;

  return `${explorer}/${txHash}`;
}

/**
 * Validate address format based on chain type
 * @param {string} address - Address to validate
 * @param {string} chainType - Chain type (near, evm, solana)
 * @returns {boolean} Is valid
 */
export function isValidAddress(address, chainType) {
  if (!address) return false;

  switch (chainType) {
    case 'near':
      // NEAR accounts: alphanumeric with dots, 2-64 chars, or 64 hex chars
      return /^[a-z0-9._-]{2,64}$/.test(address) || /^[0-9a-f]{64}$/.test(address);
    case 'evm':
      // EVM addresses: 0x followed by 40 hex chars
      return /^0x[a-fA-F0-9]{40}$/.test(address);
    case 'solana':
      // Solana addresses: base58, typically 32-44 chars
      return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address);
    default:
      return false;
  }
}
