/**
 * 1Click API Client
 * API Documentation: https://docs.near-intents.org/near-intents/integration/distribution-channels/1click-api
 */

const API_BASE = 'https://1click.chaindefuser.com';

/**
 * Get authorization header if JWT token is available
 * @returns {Object} Headers object
 */
function getHeaders() {
  const headers = {
    'Content-Type': 'application/json'
  };

  const token = process.env.ONECLICK_JWT;
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  return headers;
}

/**
 * Make API request with error handling
 * @param {string} endpoint - API endpoint
 * @param {Object} options - Fetch options
 * @returns {Promise<any>} Response data
 */
async function apiRequest(endpoint, options = {}) {
  const url = `${API_BASE}${endpoint}`;

  const response = await fetch(url, {
    ...options,
    headers: {
      ...getHeaders(),
      ...options.headers
    }
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`API Error (${response.status}): ${errorText}`);
  }

  return response.json();
}

/**
 * Fetch all supported tokens
 * @returns {Promise<Array>} List of supported tokens
 */
export async function getTokens() {
  return apiRequest('/v0/tokens');
}

/**
 * Find token by chain and symbol/contract
 * @param {Array} tokens - List of all tokens
 * @param {string} chain - Chain identifier (e.g., "near", "base")
 * @param {string} tokenId - Token symbol or contract address
 * @returns {Object|null} Token object or null
 */
export function findToken(tokens, chain, tokenId) {
  const chainLower = chain.toLowerCase();
  const tokenLower = tokenId.toLowerCase();

  return tokens.find(t => {
    const matchesChain = t.blockchain?.toLowerCase() === chainLower ||
                         t.chain?.toLowerCase() === chainLower;

    if (!matchesChain) return false;

    // Match by symbol, contract address, or asset ID
    return t.symbol?.toLowerCase() === tokenLower ||
           t.contractAddress?.toLowerCase() === tokenLower ||
           t.address?.toLowerCase() === tokenLower ||
           t.assetId?.toLowerCase() === tokenLower ||
           t.defuseAssetId?.toLowerCase().includes(tokenLower);
  });
}

/**
 * Request a swap quote
 * @param {Object} params - Quote parameters
 * @param {boolean} params.dry - If true, returns preview without creating transaction
 * @param {string} params.originAsset - Source token asset ID
 * @param {string} params.destinationAsset - Destination token asset ID
 * @param {string} params.amount - Amount in base units
 * @param {string} params.recipient - Recipient address on destination chain
 * @param {string} params.refundTo - Refund address on origin chain
 * @param {number} params.slippageTolerance - Slippage in basis points (100 = 1%)
 * @param {string} params.deadline - ISO 8601 deadline string
 * @param {string} params.referral - Referral identifier
 * @returns {Promise<Object>} Quote response
 */
export async function getQuote({
  dry = false,
  originAsset,
  destinationAsset,
  amount,
  recipient,
  refundTo,
  slippageTolerance = 100,
  deadline,
  referral
}) {
  const body = {
    dry,
    swapType: 'EXACT_INPUT',
    slippageTolerance,
    originAsset,
    depositType: 'ORIGIN_CHAIN',
    destinationAsset,
    amount: String(amount),
    refundTo,
    refundType: 'ORIGIN_CHAIN',
    recipient,
    recipientType: 'DESTINATION_CHAIN',
    deadline,
    quoteWaitingTimeMs: 5000
  };

  // Add referral if provided
  if (referral) {
    body.referral = referral;
  }

  return apiRequest('/v0/quote', {
    method: 'POST',
    body: JSON.stringify(body)
  });
}

/**
 * Submit deposit transaction hash to accelerate processing
 * @param {string} txHash - Transaction hash
 * @param {string} depositAddress - Deposit address from quote
 * @returns {Promise<Object>} Submission response
 */
export async function submitDepositTx(txHash, depositAddress) {
  return apiRequest('/v0/deposit/submit', {
    method: 'POST',
    body: JSON.stringify({
      txHash,
      depositAddress
    })
  });
}

/**
 * Get execution status for a swap
 * @param {string} depositAddress - Deposit address from quote
 * @returns {Promise<Object>} Status response
 */
export async function getExecutionStatus(depositAddress) {
  return apiRequest(`/v0/status?depositAddress=${encodeURIComponent(depositAddress)}`);
}

/**
 * Poll for swap completion
 * @param {string} depositAddress - Deposit address from quote
 * @param {Function} onStatusChange - Callback for status changes
 * @param {number} intervalMs - Polling interval in milliseconds
 * @param {number} maxAttempts - Maximum polling attempts (0 = unlimited)
 * @returns {Promise<Object>} Final status
 */
export async function pollStatus(depositAddress, onStatusChange, intervalMs = 3000, maxAttempts = 0) {
  let lastStatus = null;
  let attempts = 0;

  while (true) {
    attempts++;

    if (maxAttempts > 0 && attempts > maxAttempts) {
      throw new Error(`Polling timeout after ${maxAttempts} attempts`);
    }

    try {
      const status = await getExecutionStatus(depositAddress);

      if (status.status !== lastStatus) {
        lastStatus = status.status;
        if (onStatusChange) {
          onStatusChange(status);
        }
      }

      // Terminal states
      if (['SUCCESS', 'FAILED', 'REFUNDED'].includes(status.status)) {
        return status;
      }
    } catch (error) {
      console.error(`Polling error: ${error.message}`);
    }

    await new Promise(resolve => setTimeout(resolve, intervalMs));
  }
}

/**
 * Status descriptions for display
 */
export const STATUS_DESCRIPTIONS = {
  PENDING_DEPOSIT: 'Waiting for deposit transaction...',
  KNOWN_DEPOSIT_TX: 'Deposit transaction detected, waiting for confirmation...',
  INCOMPLETE_DEPOSIT: 'Deposit incomplete, may need additional funds',
  PROCESSING: 'Processing swap...',
  SUCCESS: 'Swap completed successfully!',
  FAILED: 'Swap failed',
  REFUNDED: 'Swap refunded to origin address'
};
