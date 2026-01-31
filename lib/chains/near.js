/**
 * NEAR Chain Client
 * Handles NEAR token transfers to deposit addresses
 */

import { connect, keyStores, KeyPair, utils, transactions } from 'near-api-js';
import { CHAINS, toBaseUnits } from '../utils.js';

let nearConnection = null;
let nearAccount = null;

/**
 * Initialize NEAR connection
 * @param {string} network - Network (mainnet or testnet)
 * @returns {Promise<Object>} NEAR account object
 */
export async function initNear(network = 'mainnet') {
  if (nearAccount) return nearAccount;

  const accountId = process.env.NEAR_ACCOUNT_ID;
  const privateKey = process.env.NEAR_PRIVATE_KEY;

  if (!accountId || !privateKey) {
    throw new Error('NEAR_ACCOUNT_ID and NEAR_PRIVATE_KEY must be set in .env');
  }

  const keyStore = new keyStores.InMemoryKeyStore();
  const keyPair = KeyPair.fromString(privateKey);
  await keyStore.setKey(network, accountId, keyPair);

  const config = {
    networkId: network,
    keyStore,
    nodeUrl: CHAINS.near.rpc[network],
    walletUrl: `https://wallet.${network === 'mainnet' ? '' : 'testnet.'}near.org`,
    helperUrl: `https://helper.${network === 'mainnet' ? 'mainnet' : 'testnet'}.near.org`
  };

  nearConnection = await connect(config);
  nearAccount = await nearConnection.account(accountId);

  return nearAccount;
}

/**
 * Get NEAR account ID
 * @returns {string} Account ID
 */
export function getNearAccountId() {
  return process.env.NEAR_ACCOUNT_ID;
}

/**
 * Get balance of a fungible token
 * @param {string} tokenContract - Token contract address
 * @param {string} accountId - Account to check
 * @returns {Promise<string>} Balance in base units
 */
export async function getFtBalance(tokenContract, accountId) {
  const account = await initNear(process.env.NETWORK || 'mainnet');

  try {
    const balance = await account.viewFunction({
      contractId: tokenContract,
      methodName: 'ft_balance_of',
      args: { account_id: accountId || account.accountId }
    });
    return balance;
  } catch (error) {
    console.error(`Error getting balance: ${error.message}`);
    return '0';
  }
}

/**
 * Get NEAR native balance
 * @param {string} accountId - Account to check (optional, uses connected account)
 * @returns {Promise<string>} Balance in yoctoNEAR
 */
export async function getNearBalance(accountId) {
  const account = await initNear(process.env.NETWORK || 'mainnet');
  const targetId = accountId || account.accountId;

  try {
    const state = await account.connection.provider.query({
      request_type: 'view_account',
      finality: 'final',
      account_id: targetId
    });
    return state.amount;
  } catch (error) {
    console.error(`Error getting NEAR balance: ${error.message}`);
    return '0';
  }
}

/**
 * Check if storage is registered for a token
 * @param {string} tokenContract - Token contract address
 * @param {string} accountId - Account to check
 * @returns {Promise<boolean>} Is registered
 */
export async function isStorageRegistered(tokenContract, accountId) {
  const account = await initNear(process.env.NETWORK || 'mainnet');

  try {
    const balance = await account.viewFunction({
      contractId: tokenContract,
      methodName: 'storage_balance_of',
      args: { account_id: accountId }
    });
    return balance !== null && balance.total !== '0';
  } catch {
    return false;
  }
}

/**
 * Transfer fungible tokens to deposit address
 * @param {string} tokenContract - Token contract address
 * @param {string} depositAddress - Destination deposit address
 * @param {string} amount - Amount in base units
 * @param {string} memo - Optional memo
 * @returns {Promise<Object>} Transaction result
 */
export async function transferFt(tokenContract, depositAddress, amount, memo = '') {
  const account = await initNear(process.env.NETWORK || 'mainnet');

  const actions = [];

  // Check if deposit address needs storage registration
  const isRegistered = await isStorageRegistered(tokenContract, depositAddress);

  if (!isRegistered) {
    // Add storage deposit action using transactions.functionCall
    actions.push(
      transactions.functionCall(
        'storage_deposit',
        { account_id: depositAddress, registration_only: true },
        BigInt('30000000000000'), // 30 TGas
        BigInt(utils.format.parseNearAmount('0.00125')) // Storage deposit amount
      )
    );
  }

  // Build ft_transfer args
  const ftTransferArgs = {
    receiver_id: depositAddress,
    amount: String(amount)
  };
  if (memo) {
    ftTransferArgs.memo = memo;
  }

  // Add ft_transfer action
  actions.push(
    transactions.functionCall(
      'ft_transfer',
      ftTransferArgs,
      BigInt('100000000000000'), // 100 TGas
      BigInt('1') // 1 yoctoNEAR required for ft_transfer
    )
  );

  const result = await account.signAndSendTransaction({
    receiverId: tokenContract,
    actions
  });

  return {
    txHash: result.transaction.hash,
    success: result.status?.SuccessValue !== undefined || result.status?.SuccessReceiptId !== undefined
  };
}

/**
 * Transfer native NEAR to deposit address
 * @param {string} depositAddress - Destination address
 * @param {string} amount - Amount in yoctoNEAR
 * @returns {Promise<Object>} Transaction result
 */
export async function transferNear(depositAddress, amount) {
  const account = await initNear(process.env.NETWORK || 'mainnet');

  const result = await account.sendMoney(depositAddress, BigInt(amount));

  return {
    txHash: result.transaction.hash,
    success: result.status?.SuccessValue !== undefined || result.status?.SuccessReceiptId !== undefined
  };
}

/**
 * Execute transfer based on token type
 * @param {Object} token - Token object from 1Click API
 * @param {string} depositAddress - Deposit address
 * @param {string} amount - Amount in base units
 * @returns {Promise<Object>} Transaction result
 */
export async function executeTransfer(token, depositAddress, amount) {
  // Native NEAR transfer
  if (token.contractAddress === 'native' ||
      token.symbol?.toUpperCase() === 'NEAR' && !token.contractAddress) {
    return transferNear(depositAddress, amount);
  }

  // Fungible token transfer
  return transferFt(token.contractAddress, depositAddress, amount);
}
