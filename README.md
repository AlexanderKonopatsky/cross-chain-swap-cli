# 1Click Swap CLI

A command-line interface for executing cross-chain cryptocurrency swaps using the [1Click API](https://docs.near-intents.org/near-intents/integration/distribution-channels/1click-api).

## Features

- **Cross-chain swaps** between NEAR, EVM chains (Ethereum, Base, Arbitrum, etc.), and Solana
- **Token discovery** - Browse and search supported tokens
- **Quote preview** - Get swap quotes before executing
- **Status monitoring** - Track swap execution in real-time
- **Multiple wallet support** - Configure wallets for NEAR, EVM, and Solana networks
- **Referral support** - Optionally include referral identifiers

## Supported Chains

- **NEAR Protocol**
- **EVM Chains**: Ethereum, Base, Arbitrum, Optimism, Polygon, BSC, and more
- **Solana**

## Installation

```bash
# Clone the repository
git clone <repository-url>
cd swap-cli

# Install dependencies
npm install
```

## Configuration

Create a `.env` file in the project root with your wallet credentials:

```env
# 1Click API JWT Token (optional, for authenticated requests)
ONECLICK_JWT=your_jwt_token_here

# NEAR Configuration
NEAR_ACCOUNT_ID=your-account.near
NEAR_PRIVATE_KEY=ed25519:your_private_key_here
NEAR_NETWORK=mainnet

# EVM Configuration (Ethereum, Base, Arbitrum, etc.)
EVM_PRIVATE_KEY=0x_your_private_key_here
EVM_RPC_URL=https://your-rpc-url

# Solana Configuration
SOLANA_PRIVATE_KEY=base58_encoded_private_key
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com

# Network (optional, defaults to mainnet)
NETWORK=mainnet
```

### Getting Started

1. **Configure at least one wallet** for the source chain you want to swap from
2. **Get a JWT token** (optional) from the 1Click platform for authenticated requests
3. **Set your network** (mainnet or testnet)

## Usage

### View Available Commands

```bash
node swap.js --help
```

### 1. List Supported Tokens

View all tokens supported by the 1Click API:

```bash
node swap.js tokens
```

**Filter by chain:**
```bash
node swap.js tokens -c near
node swap.js tokens -c base
```

**Search tokens:**
```bash
node swap.js tokens -s usdc
```

### 2. Get Swap Quote

Preview a swap before executing:

```bash
node swap.js quote \
  -f near:wrap.near \
  -t base:usdc \
  -a 1.5
```

**With custom recipient and slippage:**
```bash
node swap.js quote \
  -f near:wrap.near \
  -t base:usdc \
  -a 1.5 \
  -r 0x1234567890123456789012345678901234567890 \
  -s 50
```

**With referral:**
```bash
node swap.js quote \
  -f near:wrap.near \
  -t base:usdc \
  -a 1.5 \
  --referral my-referral-code
```

**Options:**
- `-f, --from <token>` - Source token (format: `chain:token`)
- `-t, --to <token>` - Destination token (format: `chain:token`)
- `-a, --amount <amount>` - Amount to swap
- `-r, --recipient <address>` - (Optional) Recipient address
- `-s, --slippage <bps>` - (Optional) Slippage tolerance in basis points (default: 100 = 1%)
- `--referral <id>` - (Optional) Referral identifier

### 3. Execute Swap

Execute a cross-chain swap:

```bash
node swap.js swap \
  -f near:wrap.near \
  -t base:usdc \
  -a 1.5 \
  -r 0x1234567890123456789012345678901234567890
```

**With custom slippage and referral:**
```bash
node swap.js swap \
  -f near:wrap.near \
  -t base:usdc \
  -a 1.5 \
  -r 0x1234567890123456789012345678901234567890 \
  -s 50 \
  --referral my-referral-code \
  -y
```

**Options:**
- `-f, --from <token>` - Source token (format: `chain:token`)
- `-t, --to <token>` - Destination token (format: `chain:token`)
- `-a, --amount <amount>` - Amount to swap
- `-r, --recipient <address>` - Recipient address on destination chain
- `-s, --slippage <bps>` - (Optional) Slippage tolerance in basis points (default: 100 = 1%)
- `--referral <id>` - (Optional) Referral identifier
- `-y, --yes` - Skip confirmation prompt

**How it works:**
1. Gets a quote from 1Click API (includes deposit address)
2. Sends tokens to the deposit address
3. Monitors swap status until completion
4. Displays destination transaction details

### 4. Check Swap Status

Check the status of an existing swap:

```bash
node swap.js status -d <deposit-address>
```

**Watch status in real-time:**
```bash
node swap.js status -d <deposit-address> -w
```

**Options:**
- `-d, --deposit-address <address>` - Deposit address from the swap
- `-w, --watch` - Watch for status changes (polls every 3 seconds)

### 5. View Configured Wallets

Display your configured wallet addresses:

```bash
node swap.js wallets
```

## Token Format

Tokens are specified in the format: `chain:identifier`

**Examples:**
- NEAR: `near:wrap.near`
- Base USDC: `base:usdc` or `base:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`
- Ethereum USDC: `ethereum:usdc`
- Solana SOL: `solana:native`

## Common Use Cases

### NEAR to Base USDC
```bash
# Get quote
node swap.js quote -f near:wrap.near -t base:usdc -a 10

# Execute swap
node swap.js swap \
  -f near:wrap.near \
  -t base:usdc \
  -a 10 \
  -r 0xYourBaseWallet
```

### Ethereum to Solana
```bash
node swap.js swap \
  -f ethereum:usdc \
  -t solana:native \
  -a 100 \
  -r YourSolanaWallet1234567890
```

### With Referral Code
```bash
node swap.js swap \
  -f near:wrap.near \
  -t base:usdc \
  -a 5 \
  -r 0xYourWallet \
  --referral partner-xyz
```

## Swap Status Descriptions

- `CREATED` - Swap request created
- `WAITING_FOR_DEPOSIT` - Waiting for tokens to arrive at deposit address
- `DEPOSITED` - Tokens received, processing swap
- `QUOTE_SIGNED` - Swap quote signed
- `INTENTS_SENT` - Swap intents sent to solvers
- `EXECUTING` - Swap being executed
- `SUCCESS` - Swap completed successfully
- `REFUNDED` - Swap failed and funds were refunded
- `FAILED` - Swap failed

## Project Structure

```
swap-cli/
├── swap.js                 # Main CLI entry point
├── lib/
│   ├── oneClickApi.js      # 1Click API client
│   ├── utils.js            # Utility functions
│   └── chains/
│       ├── near.js         # NEAR blockchain client
│       ├── evm.js          # EVM chains client
│       └── solana.js       # Solana blockchain client
├── package.json
└── .env                    # Configuration (create this)
```

## Slippage Tolerance

Slippage is specified in **basis points** (1/100th of a percent):
- `100` = 1% (default)
- `50` = 0.5%
- `300` = 3%

The minimum amount out is calculated based on your slippage tolerance. If the actual swap results in less than the minimum, the swap will be refunded.

## Security Notes

- **Never commit your `.env` file** - it contains private keys
- **Keep your private keys secure** - they control your funds
- **Test with small amounts first** before large swaps
- **Verify recipient addresses** carefully
- **Understand cross-chain risks** - swaps involve multiple blockchains

## Error Handling

The CLI provides detailed error messages:
- Invalid token identifiers
- Insufficient balance
- Network connectivity issues
- API errors
- Transaction failures

If a swap fails, funds are typically refunded to your refund address.

## Dependencies

- `commander` - CLI framework
- `dotenv` - Environment configuration
- `near-api-js` - NEAR Protocol SDK
- `ethers` - Ethereum and EVM chains SDK
- `@solana/web3.js` - Solana SDK
- `@solana/spl-token` - Solana token program

## API Documentation

For more information about the 1Click API:
- [1Click API Documentation](https://docs.near-intents.org/near-intents/integration/distribution-channels/1click-api)

## Referral Program

The `--referral` flag allows you to specify a referral identifier. When provided:
- The referral ID is included in the swap request
- Referral fees (if configured) are automatically handled by the 1Click API
- No additional code changes needed - the API manages commission distribution

## License

MIT

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## Support

For issues and questions:
- Check the [1Click API Documentation](https://docs.near-intents.org/near-intents/integration/distribution-channels/1click-api)
- Review common errors in the Error Handling section
- Verify your wallet configuration in `.env`
