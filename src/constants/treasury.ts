/** Solana treasury — SPL/native transfers and backend `recipient_address` when paying on Solana. */
export const RECIPIENT_SOLANA_ADDRESS =
  'B26df1Jt3cGSNxzxQwLCFAcd1HFR5My5kFhp7TiUGZum' as const;

/** EVM `to` / ERC20.transfer recipient (wagmi/viem only). */
export const EVM_TRANSFER_RECIPIENT =
  '0xDD463C81cb2fA0e95b55c5d7696d8a9755cb1Af2' as const;

/** Mainnet SPL mints for stablecoins used in checkout. */
export const SOLANA_SPL_MINTS = {
  USDC: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  USDT: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
} as const;
