/**
 * Solana Chain Client
 * Handles SOL and SPL token transfers
 */

import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  SystemProgram,
  sendAndConfirmTransaction,
  LAMPORTS_PER_SOL
} from '@solana/web3.js';
import {
  getAssociatedTokenAddress,
  createTransferInstruction,
  createAssociatedTokenAccountInstruction,
  getAccount,
  TOKEN_PROGRAM_ID
} from '@solana/spl-token';
import { CHAINS } from '../utils.js';
import bs58 from 'bs58';

let connection = null;
let keypair = null;

/**
 * Decode base58 private key to Keypair
 * @param {string} privateKeyStr - Base58 encoded private key
 * @returns {Keypair} Solana keypair
 */
function decodePrivateKey(privateKeyStr) {
  // Try base58 decode first
  try {
    const decoded = bs58.decode(privateKeyStr);
    return Keypair.fromSecretKey(decoded);
  } catch {
    // Try JSON array format
    try {
      const parsed = JSON.parse(privateKeyStr);
      return Keypair.fromSecretKey(Uint8Array.from(parsed));
    } catch {
      throw new Error('Invalid Solana private key format. Use base58 or JSON array format.');
    }
  }
}

/**
 * Initialize Solana connection
 * @param {string} network - Network (mainnet or devnet)
 * @returns {Promise<{connection: Connection, keypair: Keypair}>}
 */
export async function initSolana(network = 'mainnet') {
  if (connection && keypair) {
    return { connection, keypair };
  }

  const privateKey = process.env.SOLANA_PRIVATE_KEY;

  if (!privateKey) {
    throw new Error('SOLANA_PRIVATE_KEY must be set in .env');
  }

  keypair = decodePrivateKey(privateKey);

  const rpcUrl = network === 'mainnet'
    ? CHAINS.solana.rpc.mainnet
    : CHAINS.solana.rpc.devnet;

  connection = new Connection(rpcUrl, 'confirmed');

  return { connection, keypair };
}

/**
 * Get Solana wallet address
 * @returns {string} Public key as string
 */
export function getSolanaAddress() {
  const privateKey = process.env.SOLANA_PRIVATE_KEY;
  if (!privateKey) {
    throw new Error('SOLANA_PRIVATE_KEY must be set in .env');
  }
  const kp = decodePrivateKey(privateKey);
  return kp.publicKey.toBase58();
}

/**
 * Get SOL balance
 * @param {string} address - Address to check (optional)
 * @returns {Promise<string>} Balance in lamports
 */
export async function getSolBalance(address) {
  const { connection, keypair } = await initSolana(process.env.NETWORK || 'mainnet');
  const pubkey = address ? new PublicKey(address) : keypair.publicKey;

  const balance = await connection.getBalance(pubkey);
  return balance.toString();
}

/**
 * Get SPL token balance
 * @param {string} mintAddress - Token mint address
 * @param {string} walletAddress - Wallet address (optional)
 * @returns {Promise<string>} Balance in base units
 */
export async function getTokenBalance(mintAddress, walletAddress) {
  const { connection, keypair } = await initSolana(process.env.NETWORK || 'mainnet');
  const owner = walletAddress ? new PublicKey(walletAddress) : keypair.publicKey;
  const mint = new PublicKey(mintAddress);

  try {
    const ata = await getAssociatedTokenAddress(mint, owner);
    const account = await getAccount(connection, ata);
    return account.amount.toString();
  } catch (error) {
    // Account doesn't exist or has no balance
    return '0';
  }
}

/**
 * Check if associated token account exists
 * @param {PublicKey} mint - Token mint public key
 * @param {PublicKey} owner - Owner public key
 * @returns {Promise<boolean>}
 */
async function ataExists(mint, owner) {
  const { connection } = await initSolana(process.env.NETWORK || 'mainnet');
  const ata = await getAssociatedTokenAddress(mint, owner);

  try {
    await getAccount(connection, ata);
    return true;
  } catch {
    return false;
  }
}

/**
 * Transfer SPL tokens
 * @param {string} mintAddress - Token mint address
 * @param {string} depositAddress - Destination address
 * @param {string} amount - Amount in base units
 * @returns {Promise<Object>} Transaction result
 */
export async function transferToken(mintAddress, depositAddress, amount) {
  const { connection, keypair } = await initSolana(process.env.NETWORK || 'mainnet');

  const mint = new PublicKey(mintAddress);
  const destination = new PublicKey(depositAddress);

  // Get source ATA
  const sourceAta = await getAssociatedTokenAddress(mint, keypair.publicKey);

  // Get or create destination ATA
  const destAta = await getAssociatedTokenAddress(mint, destination);

  const transaction = new Transaction();

  // Create destination ATA if it doesn't exist
  const destExists = await ataExists(mint, destination);
  if (!destExists) {
    transaction.add(
      createAssociatedTokenAccountInstruction(
        keypair.publicKey, // payer
        destAta,           // ata
        destination,       // owner
        mint               // mint
      )
    );
  }

  // Add transfer instruction
  transaction.add(
    createTransferInstruction(
      sourceAta,          // source
      destAta,            // destination
      keypair.publicKey,  // owner
      BigInt(amount)      // amount
    )
  );

  const signature = await sendAndConfirmTransaction(connection, transaction, [keypair]);

  return {
    txHash: signature,
    success: true
  };
}

/**
 * Transfer native SOL
 * @param {string} depositAddress - Destination address
 * @param {string} amount - Amount in lamports
 * @returns {Promise<Object>} Transaction result
 */
export async function transferSol(depositAddress, amount) {
  const { connection, keypair } = await initSolana(process.env.NETWORK || 'mainnet');

  const destination = new PublicKey(depositAddress);

  const transaction = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: keypair.publicKey,
      toPubkey: destination,
      lamports: BigInt(amount)
    })
  );

  const signature = await sendAndConfirmTransaction(connection, transaction, [keypair]);

  return {
    txHash: signature,
    success: true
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
  // Native SOL transfer
  if (token.contractAddress === 'native' ||
      token.symbol?.toUpperCase() === 'SOL' && !token.contractAddress) {
    return transferSol(depositAddress, amount);
  }

  // SPL token transfer
  return transferToken(token.contractAddress, depositAddress, amount);
}
