import {
  ComputeBudgetProgram,
  Connection,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
} from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TokenAccountNotFoundError,
  createAssociatedTokenAccountInstruction,
  createTransferCheckedInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
  getMint,
} from '@solana/spl-token';
import { SPL_COMPUTE_BUDGET_CONSTANTS } from '@reown/appkit-utils/solana';
import type { Provider } from '@reown/appkit-utils/solana';

const NATIVE_COMPUTE = {
  UNIT_PRICE_MICRO_LAMPORTS: 20_000_000,
  UNIT_LIMIT: 500,
} as const;

async function getMintOwnerProgramId(connection: Connection, mint: PublicKey) {
  const info = await connection.getAccountInfo(mint);
  if (!info) throw new Error('Mint account not found');
  if (info.owner.equals(TOKEN_PROGRAM_ID)) return TOKEN_PROGRAM_ID;
  if (info.owner.equals(TOKEN_2022_PROGRAM_ID)) return TOKEN_2022_PROGRAM_ID;
  throw new Error('Unknown mint owner program');
}

export async function sendSolToTreasury(
  provider: Provider,
  connection: Connection,
  recipientBase58: string,
  solAmount: number
): Promise<string> {
  if (!provider.publicKey) throw new Error('No public key found');
  const toPubkey = new PublicKey(recipientBase58);
  const lamports = Math.floor(solAmount * LAMPORTS_PER_SOL);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  const tx = new Transaction({ feePayer: provider.publicKey, blockhash, lastValidBlockHeight }).add(
    ComputeBudgetProgram.setComputeUnitPrice({
      microLamports: NATIVE_COMPUTE.UNIT_PRICE_MICRO_LAMPORTS,
    }),
    ComputeBudgetProgram.setComputeUnitLimit({ units: NATIVE_COMPUTE.UNIT_LIMIT }),
    SystemProgram.transfer({
      fromPubkey: provider.publicKey,
      toPubkey,
      lamports,
    })
  );
  return provider.sendTransaction(tx, connection);
}

export async function sendSplToTreasury(
  provider: Provider,
  connection: Connection,
  recipientBase58: string,
  tokenMintBase58: string,
  tokenAmount: number
): Promise<string> {
  if (!provider.publicKey) throw new Error('No public key found');
  if (tokenAmount <= 0) throw new Error('Amount must be greater than 0');

  const fromPubkey = provider.publicKey;
  const toPubkey = new PublicKey(recipientBase58);
  const mintPubkey = new PublicKey(tokenMintBase58);
  const programId = await getMintOwnerProgramId(connection, mintPubkey);
  const mintInfo = await getMint(connection, mintPubkey, undefined, programId);
  const decimals = mintInfo.decimals;
  if (decimals < 0) throw new Error('Invalid token decimals');

  const rawAmount = Math.floor(tokenAmount * 10 ** decimals);
  const fromTokenAccount = getAssociatedTokenAddressSync(mintPubkey, fromPubkey, false, programId);
  const toTokenAccount = getAssociatedTokenAddressSync(mintPubkey, toPubkey, false, programId);

  try {
    const fromAccount = await getAccount(connection, fromTokenAccount, undefined, programId);
    if (fromAccount.amount < BigInt(rawAmount)) {
      throw new Error('Insufficient token balance');
    }
  } catch (error) {
    if (error instanceof TokenAccountNotFoundError) {
      throw new Error('Sender does not have a token account for this mint');
    }
    throw error;
  }

  let shouldCreateAta = false;
  try {
    await getAccount(connection, toTokenAccount, undefined, programId);
  } catch (error) {
    if (error instanceof TokenAccountNotFoundError) {
      shouldCreateAta = true;
    } else {
      throw error;
    }
  }

  const computeUnitLimit = shouldCreateAta
    ? SPL_COMPUTE_BUDGET_CONSTANTS.UNIT_LIMIT_WITH_ATA_CREATION
    : SPL_COMPUTE_BUDGET_CONSTANTS.UNIT_LIMIT_TRANSFER_ONLY;

  const instructions = [
    ComputeBudgetProgram.setComputeUnitPrice({
      microLamports: SPL_COMPUTE_BUDGET_CONSTANTS.UNIT_PRICE_MICRO_LAMPORTS,
    }),
    ComputeBudgetProgram.setComputeUnitLimit({ units: computeUnitLimit }),
  ];

  if (shouldCreateAta) {
    instructions.push(
      createAssociatedTokenAccountInstruction(
        fromPubkey,
        toTokenAccount,
        toPubkey,
        mintPubkey,
        programId
      )
    );
  }

  instructions.push(
    createTransferCheckedInstruction(
      fromTokenAccount,
      mintPubkey,
      toTokenAccount,
      fromPubkey,
      rawAmount,
      decimals,
      [],
      programId
    )
  );

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  const tx = new Transaction({
    feePayer: fromPubkey,
    blockhash,
    lastValidBlockHeight,
  }).add(...instructions);

  return provider.sendTransaction(tx, connection);
}
