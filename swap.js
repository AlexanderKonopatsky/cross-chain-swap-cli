#!/usr/bin/env node

/**
 * 1Click Swap CLI
 * Cross-chain swap tool using 1click.chaindefuser.com API
 */

import 'dotenv/config';
import { program } from 'commander';
import {
  getTokens,
  findToken,
  getQuote,
  submitDepositTx,
  pollStatus,
  STATUS_DESCRIPTIONS,
  getExecutionStatus
} from './lib/oneClickApi.js';
import {
  parseTokenId,
  toBaseUnits,
  fromBaseUnits,
  getDeadline,
  getChainType,
  getExplorerUrl,
  CHAINS,
  isValidAddress
} from './lib/utils.js';
import * as nearClient from './lib/chains/near.js';
import * as evmClient from './lib/chains/evm.js';
import * as solanaClient from './lib/chains/solana.js';

// Version from package.json
program
  .name('swap-cli')
  .description('Cross-chain swap CLI using 1Click API')
  .version('1.0.0');

/**
 * List supported tokens
 */
program
  .command('tokens')
  .description('List supported tokens')
  .option('-c, --chain <chain>', 'Filter by chain (e.g., near, base, ethereum)')
  .option('-s, --search <term>', 'Search by symbol or name')
  .action(async (options) => {
    try {
      console.log('Fetching supported tokens...\n');
      const tokens = await getTokens();

      let filtered = tokens;

      // Filter by chain
      if (options.chain) {
        const chainLower = options.chain.toLowerCase();
        filtered = filtered.filter(t =>
          t.blockchain?.toLowerCase() === chainLower ||
          t.chain?.toLowerCase() === chainLower
        );
      }

      // Filter by search term
      if (options.search) {
        const searchLower = options.search.toLowerCase();
        filtered = filtered.filter(t =>
          t.symbol?.toLowerCase().includes(searchLower) ||
          t.name?.toLowerCase().includes(searchLower)
        );
      }

      // Group by chain
      const byChain = {};
      for (const token of filtered) {
        const chain = token.blockchain || token.chain || 'unknown';
        if (!byChain[chain]) byChain[chain] = [];
        byChain[chain].push(token);
      }

      // Display
      for (const [chain, chainTokens] of Object.entries(byChain).sort()) {
        console.log(`\n=== ${chain.toUpperCase()} ===`);
        for (const t of chainTokens.slice(0, 20)) { // Limit to 20 per chain
          const address = t.contractAddress || t.address || 'native';
          console.log(`  ${t.symbol.padEnd(10)} ${t.name?.substring(0, 20).padEnd(22) || ''} ${address}`);
        }
        if (chainTokens.length > 20) {
          console.log(`  ... and ${chainTokens.length - 20} more`);
        }
      }

      console.log(`\nTotal: ${filtered.length} tokens`);
    } catch (error) {
      console.error(`Error: ${error.message}`);
      process.exit(1);
    }
  });

/**
 * Get quote for a swap
 */
program
  .command('quote')
  .description('Get swap quote (preview)')
  .requiredOption('-f, --from <token>', 'Source token (e.g., near:wrap.near)')
  .requiredOption('-t, --to <token>', 'Destination token (e.g., base:usdc)')
  .requiredOption('-a, --amount <amount>', 'Amount to swap')
  .option('-r, --recipient <address>', 'Recipient address (defaults to your address)')
  .option('-s, --slippage <bps>', 'Slippage tolerance in basis points', '100')
  .option('--referral <id>', 'Referral identifier')
  .action(async (options) => {
    try {
      // Parse tokens
      const fromParsed = parseTokenId(options.from);
      const toParsed = parseTokenId(options.to);

      console.log(`\nFetching quote...`);
      console.log(`From: ${fromParsed.chain}:${fromParsed.token}`);
      console.log(`To: ${toParsed.chain}:${toParsed.token}`);
      console.log(`Amount: ${options.amount}\n`);

      // Fetch tokens
      const tokens = await getTokens();
      const fromToken = findToken(tokens, fromParsed.chain, fromParsed.token);
      const toToken = findToken(tokens, toParsed.chain, toParsed.token);

      if (!fromToken) {
        throw new Error(`Source token not found: ${options.from}`);
      }
      if (!toToken) {
        throw new Error(`Destination token not found: ${options.to}`);
      }

      // Get addresses
      const fromChainType = getChainType(fromParsed.chain);
      const toChainType = getChainType(toParsed.chain);

      const refundAddress = getAddress(fromChainType);
      const recipient = options.recipient || getAddress(toChainType);

      // Convert amount to base units
      const amountInBaseUnits = toBaseUnits(options.amount, fromToken.decimals);

      // Get quote (dry run)
      const quoteResponse = await getQuote({
        dry: true,
        originAsset: fromToken.defuseAssetId || fromToken.assetId,
        destinationAsset: toToken.defuseAssetId || toToken.assetId,
        amount: amountInBaseUnits,
        recipient,
        refundTo: refundAddress,
        slippageTolerance: parseInt(options.slippage),
        deadline: getDeadline(1),
        referral: options.referral
      });

      // Extract quote data from nested response
      const quote = quoteResponse.quote || quoteResponse;

      // Display quote
      console.log('=== QUOTE ===');
      if (options.referral) {
        console.log(`Referral: ${options.referral}`);
      }
      console.log(`Input:  ${options.amount} ${fromToken.symbol} (${fromParsed.chain})`);

      if (quote.amountOut) {
        const amountOut = fromBaseUnits(quote.amountOut, toToken.decimals);
        console.log(`Output: ${amountOut} ${toToken.symbol} (${toParsed.chain})`);
      }

      if (quote.minAmountOut) {
        const minOut = fromBaseUnits(quote.minAmountOut, toToken.decimals);
        console.log(`Min:    ${minOut} ${toToken.symbol} (with ${options.slippage / 100}% slippage)`);
      }

      if (quote.feeUsd) {
        console.log(`Fee:    $${quote.feeUsd}`);
      }

      console.log(`\nRecipient: ${recipient}`);
      console.log(`Refund to: ${refundAddress}`);

    } catch (error) {
      console.error(`Error: ${error.message}`);
      process.exit(1);
    }
  });

/**
 * Execute swap
 */
program
  .command('swap')
  .description('Execute a cross-chain swap')
  .requiredOption('-f, --from <token>', 'Source token (e.g., near:wrap.near)')
  .requiredOption('-t, --to <token>', 'Destination token (e.g., base:usdc)')
  .requiredOption('-a, --amount <amount>', 'Amount to swap')
  .requiredOption('-r, --recipient <address>', 'Recipient address on destination chain')
  .option('-s, --slippage <bps>', 'Slippage tolerance in basis points', '100')
  .option('--referral <id>', 'Referral identifier')
  .option('-y, --yes', 'Skip confirmation prompt')
  .action(async (options) => {
    try {
      // Parse tokens
      const fromParsed = parseTokenId(options.from);
      const toParsed = parseTokenId(options.to);

      console.log(`\n=== SWAP ===`);
      console.log(`From: ${fromParsed.chain}:${fromParsed.token}`);
      console.log(`To: ${toParsed.chain}:${toParsed.token}`);
      console.log(`Amount: ${options.amount}`);
      console.log(`Recipient: ${options.recipient}\n`);

      // Validate recipient address
      const toChainType = getChainType(toParsed.chain);
      if (!isValidAddress(options.recipient, toChainType)) {
        throw new Error(`Invalid recipient address for ${toParsed.chain}: ${options.recipient}`);
      }

      // Fetch tokens
      console.log('Fetching tokens...');
      const tokens = await getTokens();
      const fromToken = findToken(tokens, fromParsed.chain, fromParsed.token);
      const toToken = findToken(tokens, toParsed.chain, toParsed.token);

      if (!fromToken) {
        throw new Error(`Source token not found: ${options.from}`);
      }
      if (!toToken) {
        throw new Error(`Destination token not found: ${options.to}`);
      }

      // Get addresses
      const fromChainType = getChainType(fromParsed.chain);
      const refundAddress = getAddress(fromChainType);

      // Convert amount to base units
      const amountInBaseUnits = toBaseUnits(options.amount, fromToken.decimals);

      // Get quote (not dry - this creates the deposit address)
      console.log('Getting quote...');
      if (options.referral) {
        console.log(`Referral: ${options.referral}`);
      }
      const quoteResponse = await getQuote({
        dry: false,
        originAsset: fromToken.defuseAssetId || fromToken.assetId,
        destinationAsset: toToken.defuseAssetId || toToken.assetId,
        amount: amountInBaseUnits,
        recipient: options.recipient,
        refundTo: refundAddress,
        slippageTolerance: parseInt(options.slippage),
        deadline: getDeadline(1),
        referral: options.referral
      });

      // Extract quote data from nested response
      const quote = quoteResponse.quote || quoteResponse;

      if (!quote.depositAddress) {
        throw new Error('No deposit address received from quote');
      }

      // Display quote
      console.log('\n=== QUOTE DETAILS ===');
      console.log(`Input:  ${options.amount} ${fromToken.symbol}`);

      if (quote.amountOut) {
        const amountOut = fromBaseUnits(quote.amountOut, toToken.decimals);
        console.log(`Output: ~${amountOut} ${toToken.symbol}`);
      }

      if (quote.minAmountOut) {
        const minOut = fromBaseUnits(quote.minAmountOut, toToken.decimals);
        console.log(`Min:    ${minOut} ${toToken.symbol}`);
      }

      console.log(`Deposit: ${quote.depositAddress}`);
      console.log(`Refund:  ${refundAddress}`);

      // Confirmation
      if (!options.yes) {
        console.log('\nProceeding with swap...');
        // In a real CLI, you'd prompt here. For now, we continue.
      }

      // Execute transfer
      console.log('\n=== EXECUTING TRANSFER ===');
      console.log(`Sending ${options.amount} ${fromToken.symbol} to deposit address...`);

      let txResult;
      switch (fromChainType) {
        case 'near':
          txResult = await nearClient.executeTransfer(fromToken, quote.depositAddress, amountInBaseUnits);
          break;
        case 'evm':
          txResult = await evmClient.executeTransfer(fromParsed.chain, fromToken, quote.depositAddress, amountInBaseUnits);
          break;
        case 'solana':
          txResult = await solanaClient.executeTransfer(fromToken, quote.depositAddress, amountInBaseUnits);
          break;
        default:
          throw new Error(`Unsupported chain type: ${fromChainType}`);
      }

      if (!txResult.success) {
        throw new Error('Transfer transaction failed');
      }

      console.log(`Transaction sent: ${txResult.txHash}`);
      console.log(`Explorer: ${getExplorerUrl(fromParsed.chain, txResult.txHash)}`);

      // Submit deposit tx to accelerate processing
      console.log('\nNotifying 1Click of deposit...');
      try {
        await submitDepositTx(txResult.txHash, quote.depositAddress);
        console.log('Deposit notification sent');
      } catch (e) {
        console.log(`Warning: Could not notify (${e.message})`);
      }

      // Poll for status
      console.log('\n=== MONITORING STATUS ===');
      const finalStatus = await pollStatus(
        quote.depositAddress,
        (status) => {
          const desc = STATUS_DESCRIPTIONS[status.status] || status.status;
          console.log(`Status: ${desc}`);
        },
        3000,  // 3 second intervals
        200    // Max 10 minutes
      );

      // Display final result
      console.log('\n=== RESULT ===');
      if (finalStatus.status === 'SUCCESS') {
        console.log('Swap completed successfully!');

        if (finalStatus.swapDetails?.destinationChainTxHashes?.length > 0) {
          console.log('\nDestination transactions:');
          for (const tx of finalStatus.swapDetails.destinationChainTxHashes) {
            console.log(`  ${tx.explorerUrl || tx.hash}`);
          }
        }
      } else if (finalStatus.status === 'REFUNDED') {
        console.log('Swap was refunded');
        console.log(`Funds returned to: ${refundAddress}`);
      } else {
        console.log(`Swap ended with status: ${finalStatus.status}`);
      }

    } catch (error) {
      console.error(`\nError: ${error.message}`);
      process.exit(1);
    }
  });

/**
 * Check status of existing swap
 */
program
  .command('status')
  .description('Check status of a swap')
  .requiredOption('-d, --deposit-address <address>', 'Deposit address from swap')
  .option('-w, --watch', 'Watch for status changes')
  .action(async (options) => {
    try {
      if (options.watch) {
        console.log(`Watching status for ${options.depositAddress}...\n`);

        await pollStatus(
          options.depositAddress,
          (status) => {
            const desc = STATUS_DESCRIPTIONS[status.status] || status.status;
            const time = new Date().toLocaleTimeString();
            console.log(`[${time}] ${desc}`);

            if (status.swapDetails?.destinationChainTxHashes?.length > 0) {
              console.log('  Destination TX:', status.swapDetails.destinationChainTxHashes[0]?.hash);
            }
          }
        );
      } else {
        const status = await getExecutionStatus(options.depositAddress);

        console.log('\n=== SWAP STATUS ===');
        console.log(`Status: ${status.status}`);
        console.log(`Description: ${STATUS_DESCRIPTIONS[status.status] || 'Unknown'}`);

        if (status.swapDetails) {
          if (status.swapDetails.originChainTxHashes?.length > 0) {
            console.log('\nOrigin transactions:');
            for (const tx of status.swapDetails.originChainTxHashes) {
              console.log(`  ${tx.explorerUrl || tx.hash}`);
            }
          }

          if (status.swapDetails.destinationChainTxHashes?.length > 0) {
            console.log('\nDestination transactions:');
            for (const tx of status.swapDetails.destinationChainTxHashes) {
              console.log(`  ${tx.explorerUrl || tx.hash}`);
            }
          }
        }
      }
    } catch (error) {
      console.error(`Error: ${error.message}`);
      process.exit(1);
    }
  });

/**
 * Show wallet addresses
 */
program
  .command('wallets')
  .description('Show configured wallet addresses')
  .action(async () => {
    console.log('\n=== CONFIGURED WALLETS ===\n');

    // NEAR
    if (process.env.NEAR_ACCOUNT_ID) {
      console.log(`NEAR:     ${process.env.NEAR_ACCOUNT_ID}`);
    } else {
      console.log('NEAR:     Not configured');
    }

    // EVM
    try {
      const evmAddress = evmClient.getEvmAddress();
      console.log(`EVM:      ${evmAddress}`);
    } catch {
      console.log('EVM:      Not configured');
    }

    // Solana
    try {
      const solAddress = solanaClient.getSolanaAddress();
      console.log(`Solana:   ${solAddress}`);
    } catch {
      console.log('Solana:   Not configured');
    }

    console.log('\nJWT Token:', process.env.ONECLICK_JWT ? 'Configured' : 'Not configured');
    console.log('Network:', process.env.NETWORK || 'mainnet');
  });

/**
 * Get wallet address for chain type
 * @param {string} chainType - Chain type (near, evm, solana)
 * @returns {string} Wallet address
 */
function getAddress(chainType) {
  switch (chainType) {
    case 'near':
      return nearClient.getNearAccountId();
    case 'evm':
      return evmClient.getEvmAddress();
    case 'solana':
      return solanaClient.getSolanaAddress();
    default:
      throw new Error(`Unknown chain type: ${chainType}`);
  }
}

// Parse and execute
program.parse();
