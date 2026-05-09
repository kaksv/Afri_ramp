import { useState, useEffect, useCallback } from 'react';
import { useAccount, useChainId, useWaitForTransactionReceipt, useWriteContract } from 'wagmi';
import { formatUnits, erc20Abi } from 'viem';
import { motion } from 'framer-motion';
import { Phone, Smartphone, ArrowRight, ChevronDown, Loader2, CheckCircle2 } from 'lucide-react';
import { Connection, PublicKey } from '@solana/web3.js';
import { getAccount, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { useAppKitNetwork, useAppKitAccount, useAppKitProvider } from '@reown/appkit/react';
import type { Provider } from '@reown/appkit-utils/solana';
import { RECIPIENT_SOLANA_ADDRESS, EVM_TRANSFER_RECIPIENT, SOLANA_SPL_MINTS } from '../constants/treasury';
import { sendSplToTreasury } from '../utils/solanaTreasuryTransfer';
const POLL_INTERVAL = 5000; // 5 seconds

  const TOKEN_ADDRESSES = {
    USDC: {
      1: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', //Eth mainnet
      56: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', //BNB Smart Chain
      8453: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', //Base mainnet
      42220: '0xcebA9300f2b948710d2653dD7B07f33A8B32118C', //Celo mainnet
      //testnetworks
      84532: '0x036CbD53842c5426634e7929541eC2318f3dCF7e', //Base testnet
      11155111: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238', //Eth testnet
      44787: '0x2F25deB3848C207fc8E0c34035B3Ba7fC157602B', //Celo testnet
      // Add other chain IDs as needed
    },
    USDT: {
      1: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
      56: '0x55d398326f99059ff775485246999027b3197955',
      8453: '0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb',
      42220: '0x88eeC49252c8cbc039DCdB394c0c2BA2f1637EA0',
      84532: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
      11155111: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238',
      44787: '0x2F25deB3848C207fc8E0c34035B3Ba7fC157602B',
    }
  };



export default function BuyAirtime() {
  type AirtimeOrder = {
    id: number;
    status?: string;
    provider_response?: {
      responses?: Array<{ status?: string; requestId?: string }>;
      errorMessage?: string;
    };
    error_message?: string;
    provider_reference?: string;
  };

  const { address } = useAccount();
  const chainId = useChainId();
  const { caipNetwork } = useAppKitNetwork();
  const isSolana = caipNetwork?.chainNamespace === 'solana';
  const { address: solanaAddress } = useAppKitAccount({ namespace: 'solana' });
  const { walletProvider: solanaWalletProvider } = useAppKitProvider<Provider>('solana');

  const [solanaUsdcRaw, setSolanaUsdcRaw] = useState<bigint>(0n);
  const [solanaUsdtRaw, setSolanaUsdtRaw] = useState<bigint>(0n);

  // console.log(chainId);
  
  
  // Form State
  const [amount, setAmount] = useState('');
  const [payoutMethod, setPayoutMethod] = useState('mtn');
  const [payoutExpanded, setPayoutExpanded] = useState(false);
  const [fiatCurrency, setFiatCurrency] = useState('UGX');
  const [fiatExpanded, setFiatExpanded] = useState(false);
  const [selectedToken, setSelectedToken] = useState<keyof typeof TOKEN_ADDRESSES>('USDC');
  const [tokenExpanded, setTokenExpanded] = useState(false);
  const [mobileNumber, setMobileNumber] = useState('');
  const [email, setEmail] = useState('');
  const [txHash, setTxHash] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [, ] = useState('created');
  const [currentTxId, setCurrentTxId] = useState<number | null>(null);
  const [currentTx, setCurrentTx] = useState<AirtimeOrder | null>(null);

  //  Rates use states
  const [exchangeRate, setExchangeRate] = useState<string | null>(null);
  const [, setError] = useState<string | null>(null);
  // const [selectedPair, setSelectedPair] = useState("UGX") //This works interchangably with fiatCurrency but we are to use it to get prices


  const { writeContract, isSuccess: isWriteSuccess, data: writeData } = useWriteContract();
  const { isSuccess: isReceiptSuccess } = useWaitForTransactionReceipt({
    hash: writeData,
    chainId,
    confirmations: 1,
    query: {
      enabled: Boolean(writeData && chainId && !isSolana),
    },
  });

  type BuyAirtimePayload = {
    tx_hash: string;
    amount: number;
    token: keyof typeof TOKEN_ADDRESSES;
    fiat_amount: number;
    fiat_currency: string;
    payout_method: string;
    mobile_number: string;
    sender_address: string | undefined;
    recipient_address: string;
    chain_id: number | string;
    sender_email: string;
  };

  const submitBuyAirtimeOrder = useCallback(async (payload: BuyAirtimePayload) => {
    const MAX_RETRIES = 12;
    const RETRY_DELAY_MS = 5000;
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    const shouldRetryForReceipt = (errorData: unknown) => {
      if (!errorData || typeof errorData !== 'object') return false;
      const maybeDetails = (errorData as { details?: { reason?: string } }).details;
      const reason = maybeDetails?.reason || '';
      return typeof reason === 'string' && reason.includes('Transaction receipt not yet available');
    };

    try {
      let responseData: AirtimeOrder | null = null;
      let lastErrorData: unknown = null;
      let submitted = false;

      for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
        const response = await fetch('https://afriramp-backend2.onrender.com/api/buyairtime', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        if (response.ok) {
          responseData = await response.json();
          submitted = true;
          break;
        }

        const errorData = await response.json().catch(() => ({
          error: 'Request failed',
          message: `HTTP error! status: ${response.status}`,
        }));
        lastErrorData = errorData;
        console.error('buyairtime backend error:', {
          status: response.status,
          attempt: attempt + 1,
          errorData,
        });

        if (response.status === 400 && shouldRetryForReceipt(errorData) && attempt < MAX_RETRIES) {
          await wait(RETRY_DELAY_MS);
          continue;
        }

        throw new Error(
          (errorData as { order?: { error_message?: string } })?.order?.error_message ||
          (errorData as { error?: string; message?: string })?.message ||
          (errorData as { error?: string; message?: string })?.error ||
          `HTTP error! status: ${response.status}`
        );
      }

      if (!submitted) {
        throw new Error(
          (lastErrorData as { order?: { error_message?: string } })?.order?.error_message ||
          (lastErrorData as { error?: string; message?: string })?.message ||
          (lastErrorData as { error?: string; message?: string })?.error ||
          'Timed out waiting for onchain receipt confirmation'
        );
      }

      if (responseData?.id) {
        setCurrentTx(responseData);
        setCurrentTxId(responseData.id);
      }
      setIsSuccess(true);
    } catch (error) {
      console.error('Full error details:', {
        error,
        request: {
          url: 'https://afriramp-backend2.onrender.com/api/buyairtime',
          method: 'POST',
          body: JSON.stringify({ ...payload }),
        },
      });
      setErrorMessage('Failed to save transaction. Please check console for details.');
    } finally {
      setIsSubmitting(false);
    }
  }, []);

  useEffect(() => {
    if (!isSolana || !solanaAddress || !caipNetwork?.rpcUrls?.default?.http?.[0]) {
      setSolanaUsdcRaw(0n);
      setSolanaUsdtRaw(0n);
      return;
    }

    let cancelled = false;
    const rpc = caipNetwork.rpcUrls.default.http[0];
    const connection = new Connection(rpc);
    const owner = new PublicKey(solanaAddress);

    (async () => {
      try {
        const usdcMint = new PublicKey(SOLANA_SPL_MINTS.USDC);
        const usdcAta = getAssociatedTokenAddressSync(usdcMint, owner);
        try {
          const acc = await getAccount(connection, usdcAta);
          if (!cancelled) setSolanaUsdcRaw(acc.amount);
        } catch {
          if (!cancelled) setSolanaUsdcRaw(0n);
        }

        const usdtMint = new PublicKey(SOLANA_SPL_MINTS.USDT);
        const usdtAta = getAssociatedTokenAddressSync(usdtMint, owner);
        try {
          const acc = await getAccount(connection, usdtAta);
          if (!cancelled) setSolanaUsdtRaw(acc.amount);
        } catch {
          if (!cancelled) setSolanaUsdtRaw(0n);
        }
      } catch (e) {
        console.error('Solana balance fetch failed:', e);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isSolana, solanaAddress, caipNetwork]);


  // useEffect to handle exchangeRate
  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    fetch("https://open.er-api.com/v6/latest/USD")
    .then((response) => {
      if(!response.ok) {
        throw new Error("Failed to fetch exchange Rate");
      }
      return response.json();
    })
    .then((data) => {
      if (data && data.rates && data.rates.UGX) {
        // setExchangeRate(data.rates.UGX.toFixed(2));
        // setExchangeRate(data.rates[selectedPair].toFixed(2));
        setExchangeRate(data.rates[fiatCurrency].toFixed(2));
      }else {
        setError(`Rate for {fiatCurrency} not found `);
        setExchangeRate(null)
      }
    })
    .catch((err) => setError(err.message))
    .finally(() => { /* console.log("Exchange rate fetched"); */ });
  }, [fiatCurrency]);

  
  const getAirtimeUiStatus = (order: AirtimeOrder | null): 'queued' | 'sent' | 'failed' | null => {
    if (!order) return null;

    const providerStatus = order.provider_response?.responses?.[0]?.status?.toLowerCase() || '';
    if (
      order.status === 'fulfillment_failed' ||
      providerStatus.includes('failed') ||
      providerStatus.includes('error')
    ) {
      return 'failed';
    }
    if (
      providerStatus.includes('success') ||
      providerStatus.includes('sent') ||
      providerStatus.includes('completed')
    ) {
      return 'sent';
    }
    if (
      order.status === 'submitted_to_provider' ||
      order.status === 'provider_response_received' ||
      order.status === 'pending_fulfillment' ||
      order.status === 'created'
    ) {
      return 'queued';
    }
    return 'queued';
  };

  const getAirtimeStatusText = (order: AirtimeOrder | null) => {
    const uiStatus = getAirtimeUiStatus(order);
    if (uiStatus === 'sent') return 'Airtime sent successfully.';
    if (uiStatus === 'failed') {
      return order?.error_message || order?.provider_response?.errorMessage || 'Airtime delivery failed.';
    }
    if (uiStatus === 'queued') return 'Airtime request accepted and queued with provider.';
    return '';
  };

  // Poll order status after backend creates the order.
  useEffect(() => {
    if (currentTxId) {
      const intervalId = setInterval(async() => {
        try {
          const response = await fetch(`https://afriramp-backend2.onrender.com/api/buyairtime/${currentTxId}`);
          if(!response.ok) {
            throw new Error('Failed to fetch transaction status');
          } 
          const txData = await response.json();
          setCurrentTx(txData);
        }catch (error) {
          console.error('Error polling transaction status:', error);
        }
      }, POLL_INTERVAL)
      
      return () => clearInterval(intervalId);
    }

    return undefined;
  }, [currentTxId]);

  useEffect(() => {
    if (getAirtimeUiStatus(currentTx) !== 'queued' && currentTxId) {
      setCurrentTxId(null);
    }
  }, [currentTx, currentTxId]);

  // Handle transaction + backend submission lifecycle (EVM: after receipt)
  useEffect(() => {
    if (isWriteSuccess && writeData) {
      setTxHash(writeData);
    }

    if (isReceiptSuccess && writeData && !isSolana) {
      void submitBuyAirtimeOrder({
        tx_hash: writeData,
        amount: parseFloat(amount),
        token: selectedToken,
        fiat_amount: getFinalReceiveAmount(),
        fiat_currency: fiatCurrency,
        payout_method: payoutMethod,
        mobile_number: getBackendMobileNumber(),
        sender_address: address,
        recipient_address: EVM_TRANSFER_RECIPIENT,
        chain_id: chainId,
        sender_email: email.trim(),
      });
    }
  }, [isWriteSuccess, isReceiptSuccess, writeData, isSolana, submitBuyAirtimeOrder, amount, selectedToken, fiatCurrency, payoutMethod, mobileNumber, email, address, chainId]);

  // After a successful transaction submission, reset page after 10s
  useEffect(() => {
    if (isSuccess && txHash && getAirtimeUiStatus(currentTx) !== 'queued') {
      const timeout = setTimeout(() => {
        resetPage();
      }, 15000);
      return () => clearTimeout(timeout);
    }
    return undefined;
  }, [isSuccess, txHash, currentTx]);
  
  // Token options
  const tokens = [
    { symbol: 'USDC', name: 'USD Coin', icon: '$', price: 1.00 },
    { symbol: 'USDT', name: 'Tether', icon: '₮', price: 1.00 }
  ];
  
  // Get token balance (mock data - would be fetched from blockchain)
  const getTokenBalance = (symbol: string) => {
    // Mock balances
    const balances = {
      USDC: '1000000000', // 1000 USDC (6 decimals)
      USDT: '1000000000'  // 1000 USDT (6 decimals)
    };
    return formatUnits(BigInt(balances[symbol as keyof typeof balances]), 6);
  };
  
  // Available balance for selected token
  const availableBalance = isSolana
    ? parseFloat(
        formatUnits(selectedToken === 'USDC' ? solanaUsdcRaw : solanaUsdtRaw, 6)
      )
    : parseFloat(getTokenBalance(selectedToken));
  
  // Fiat currencies
  const fiatCurrencies = [
    { code: 'UGX', symbol: 'USh', name: 'Ugandan Shilling' },
    { code: 'KSH', symbol: 'KSh', name: 'Kenyan Shilling' },
    
  ];
  
  // Exchange rates (1 USD = X local currency)
  // const exchangeRates = {
  //   KSH: 143.50, // 1 USD = 143.50 KSH
  //   UGX: 3850.75, // 1 USD = 3850.75 UGX
  // };
  
  // Get payment methods based on currency
  const getPaymentMethods = () => {
    if (fiatCurrency === 'UGX') {
      return [
        { id: 'mtn', name: 'MTN', icon: <Smartphone size={18} /> },
        { id: 'airtel', name: 'Airtel', icon: <Phone size={18} /> },
      ];
    } else
    if (fiatCurrency === 'KSH') {
      return [
        { id: 'mpesa', name: 'M-PESA', icon: <Phone size={18} /> },
      ];
    } 
    return [];
  };
  
  // Get current fiat currency symbol
  const getCurrencySymbol = () => {
    const currency = fiatCurrencies.find(c => c.code === fiatCurrency);
    return currency ? currency.symbol : 'USh';
  };
  
  
  
  // Calculate fiat amount based on token amount
  // const calculateFiatAmount = () => {
  //   if (!amount || isNaN(parseFloat(amount))) return '0.00';
  //   const token = tokens.find(t => t.symbol === selectedToken);
  //   if (!token) return '0.00';
    
  //   // Convert token amount to local currency
  //   const usdAmount = parseFloat(amount) * token.price;
  //   const localAmount = usdAmount * exchangeRates[fiatCurrency as keyof typeof exchangeRates];
  //   return localAmount.toFixed(2);
  // };

    // Returns the final fiat amount user receives after both 2% deductions
const getFinalReceiveAmount = () => {
  if (!amount || isNaN(parseFloat(amount)) || !exchangeRate) return 0;

  const numAmount = parseFloat(amount);
  const numRate = parseFloat(exchangeRate);
  
  // Apply first 2% (volatility buffer) → * 0.98
  // Apply second 2% (profit margin) → * 0.98 again
  const finalAmount = numRate * numAmount * 0.98 * 0.98;

  return finalAmount;
};
  
  // Validate mobile number format
  const validateMobileNumber = (number: string) => {
    if (fiatCurrency === 'KSH') {
      // Kenya: +254 or 07xx/01xx format, 9-12 digits
      return /^(?:\+254|0)[17]\d{8}$/.test(number);
    } else if (fiatCurrency === 'UGX') {
      // Uganda: +256 or 07xx format, 9-12 digits
      return /^(?:\+256|0)[7]\d{8}$/.test(number);
    }
    return false;
  };
  
  // Format mobile number display
  const formatMobileNumber = (number: string) => {
    if (!number) return '';
    // Remove any non-digit characters
    const cleaned = number.replace(/\D/g, '');
    if (fiatCurrency === 'KSH') {
      // Format as 07XX XXX XXX or +254 7XX XXX XXX
      if (cleaned.startsWith('254')) {
        return `+${cleaned.slice(0, 3)} ${cleaned.slice(3, 6)} ${cleaned.slice(6, 9)} ${cleaned.slice(9)}`;
      }
      return `${cleaned.slice(0, 4)} ${cleaned.slice(4, 7)} ${cleaned.slice(7)}`;
    } else if (fiatCurrency === 'UGX') {
      // Format as 07XX XXX XXX or +256 7XX XXX XXX
      if (cleaned.startsWith('256')) {
        return `+${cleaned.slice(0, 3)} ${cleaned.slice(3, 6)} ${cleaned.slice(6, 9)} ${cleaned.slice(9)}`;
      }
      return `${cleaned.slice(0, 4)} ${cleaned.slice(4, 7)} ${cleaned.slice(7)}`;
    }
    return number;
  };
  
  // Handle mobile number input
  const handleMobileNumberChange = (value: string) => {
    // Remove any non-digit characters
    const cleaned = value.replace(/\D/g, '');
    setMobileNumber(cleaned);
  };

  // Convert local number to E.164 for backend/provider.
  const getBackendMobileNumber = () => {
    const cleaned = mobileNumber.replace(/\D/g, '');
    if (!cleaned) return '';

    if (fiatCurrency === 'UGX') {
      if (cleaned.startsWith('256')) return `+${cleaned}`;
      if (cleaned.startsWith('0')) return `+256${cleaned.slice(1)}`;
      return `+256${cleaned}`;
    }

    if (fiatCurrency === 'KSH') {
      if (cleaned.startsWith('254')) return `+${cleaned}`;
      if (cleaned.startsWith('0')) return `+254${cleaned.slice(1)}`;
      return `+254${cleaned}`;
    }

    return cleaned;
  };
  
  // Handle currency change
  const handleCurrencyChange = (currency: string) => {
    setFiatCurrency(currency);
    // Reset payment method to first available option for new currency
    const methods = currency === 'UGX' ?  ['mtn', 'airtel'] : ['mpesa'];
    setPayoutMethod(methods[0]);
    // Reset mobile number
    setMobileNumber('');
  };

  const getNetworkName = (chainId: number) => {
    switch(chainId) {
      case 1: return 'Ethereum Mainnet';
      case 56: return 'BNB Smart Chain';
      case 11155111: return 'Sepolia Testnet';
      case 8453: return 'Base Mainnet';
      case 84532: return 'Base Sepolia';
      case 42220: return 'Celo Mainnet';
      case 44787: return 'Celo Alfajores';
      case 1135: return 'Lisk';
      default: return `Network (${chainId})`;
    }
  };
  
  // Handle sell action
  const handleSell = async () => {
    const evmReady = Boolean(address && chainId);
    if (isSolana ? !solanaAddress : !evmReady) return;
    if (!amount || Number.isNaN(parseFloat(amount)) || parseFloat(amount) <= 0) {
      setErrorMessage('Please enter a valid amount before continuing.');
      return;
    }
    if (!validateMobileNumber(mobileNumber)) {
      setErrorMessage('Please enter a valid mobile number before continuing.');
      return;
    }
    const normalizedEmail = email.trim();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setErrorMessage('Please enter a valid email before continuing.');
      return;
    }

    setIsSubmitting(true);

    try {
      if (isSolana) {
        if (!solanaWalletProvider) {
          throw new Error('Connect a Solana wallet');
        }
        const rpc = caipNetwork?.rpcUrls?.default?.http?.[0];
        if (!rpc) throw new Error('No Solana RPC configured for this network');
        const connection = new Connection(rpc);
        const mint =
          selectedToken === 'USDC' ? SOLANA_SPL_MINTS.USDC : SOLANA_SPL_MINTS.USDT;
        const sig = await sendSplToTreasury(
          solanaWalletProvider,
          connection,
          RECIPIENT_SOLANA_ADDRESS,
          mint,
          parseFloat(amount)
        );
        setTxHash(sig);
        await submitBuyAirtimeOrder({
          tx_hash: sig,
          amount: parseFloat(amount),
          token: selectedToken,
          fiat_amount: getFinalReceiveAmount(),
          fiat_currency: fiatCurrency,
          payout_method: payoutMethod,
          mobile_number: getBackendMobileNumber(),
          sender_address: solanaAddress,
          recipient_address: RECIPIENT_SOLANA_ADDRESS,
          chain_id: caipNetwork?.caipNetworkId ?? caipNetwork?.id ?? 'solana',
          sender_email: email.trim(),
        });
        return;
      }

      const tokenAddress = TOKEN_ADDRESSES[selectedToken]?.[chainId as keyof typeof TOKEN_ADDRESSES['USDC']] as `0x${string}`;
      const decimals = 6; // USDC and USDT both use 6 decimal places
      const amountInWei = BigInt(parseFloat(amount) * 10 ** decimals);

      writeContract({
        address: tokenAddress,
        abi: erc20Abi,
        functionName: 'transfer',
        args: [EVM_TRANSFER_RECIPIENT, amountInWei],
      });

      // EVM: backend runs in useEffect after receipt
    } catch (error) {
      console.error('Transaction Error:', error);
      setIsSubmitting(false);
    }
  };

    // Add a resetPage function
  const resetPage = () => {
    setAmount('');
    setPayoutMethod('mtn');
    setPayoutExpanded(false);
    setFiatCurrency('UGX');
    setFiatExpanded(false);
    setSelectedToken('USDC');
    setTokenExpanded(false);
    setMobileNumber('');
    setEmail('');
    setTxHash(null);
    setIsSubmitting(false);
    setIsSuccess(false);
    setErrorMessage('');
    setCurrentTxId(null);
    setCurrentTx(null);
    // Reset any other state as needed
  };
  
  return (
    <div className="space-y-6">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="card"
      >
        <h2 className="text-xl font-semibold mb-6">Buy Airtime</h2>
        
        <div className="mb-6">
          <div className="flex justify-between mb-1">
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
              You Pay
            </label>
            {/* <span className="text-sm text-slate-500 dark:text-slate-400">
              Available: {availableBalance.toFixed(2)} {selectedToken}
            </span> */}
          </div>
          
          <div className="flex mb-4">
            <div className="relative flex-grow">
              <input
                type="text"
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
                className="input pl-12 pr-20"
                placeholder="0.00"
              />
              <div className="absolute left-3 top-1/2 transform -translate-y-1/2 text-slate-500">
                {tokens.find(t => t.symbol === selectedToken)?.icon}
              </div>
              
              <div className="absolute right-2 top-1/2 transform -translate-y-1/2">
                <button
                  onClick={() => setTokenExpanded(!tokenExpanded)}
                  className="px-3 py-1 rounded-lg border border-slate-300 dark:border-dark-500 bg-white dark:bg-dark-600 text-slate-900 dark:text-white flex items-center"
                >
                  <span>{selectedToken}</span>
                  <ChevronDown size={16} className={`ml-2 transition-transform ${tokenExpanded ? 'rotate-180' : ''}`} />
                </button>
                
                {tokenExpanded && (
                  <motion.div
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="absolute right-0 mt-1 w-48 bg-white dark:bg-dark-700 rounded-lg shadow-lg border border-slate-200 dark:border-dark-600 z-20"
                  >
                    <div className="py-1">
                      {tokens.map(token => (
                        <button
                          key={token.symbol}
                          onClick={() => {
                            setSelectedToken(token.symbol as keyof typeof TOKEN_ADDRESSES);
                            setTokenExpanded(false);
                          }}
                          className="w-full text-left px-4 py-2 hover:bg-slate-100 dark:hover:bg-dark-600 transition-colors flex items-center"
                        >
                          <span className="w-8">{token.icon}</span>
                          <span>{token.symbol}</span>
                          <span className="ml-2 text-sm text-slate-500 dark:text-slate-400">{token.name}</span>
                        </button>
                      ))}
                    </div>
                  </motion.div>
                )}
              </div>
            </div>
          </div>
          
          {/* <div className="flex justify-between mt-2 gap-2 mb-4">
            {[25, 50, 75, 100].map((percentage) => (
              <button
                key={percentage}
                type="button"
                onClick={() => usePercentage(percentage)}
                className="flex-1 text-sm py-1 px-2 rounded-md bg-slate-100 dark:bg-dark-600 hover:bg-slate-200 dark:hover:bg-dark-500 transition-colors"
              >
                {percentage}%
              </button>
            ))}
          </div> */}
          
          <div className="flex justify-between">
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
              You Receive (Estimated)
            </label>
          </div>
          
          <div className="mt-1 p-4 rounded-lg bg-slate-50 dark:bg-dark-600 flex items-center justify-between">
            <div className="flex items-center">
              <div className="w-8 h-8 rounded-full bg-success-100 dark:bg-success-900/20 text-success-600 dark:text-success-400 flex items-center justify-center mr-3">
                <span className="text-lg">{getCurrencySymbol()}</span>
              </div>
              <div>
                {/* <p className="font-medium"> */}
                  {/* {(((Number(exchangeRate)) - Number(exchangeRate) * (2/100)) * Number(amount)).toLocaleString(undefined, { maximumFractionDigits: 2 })}{" "} */}
                  {/* {calculateFiatAmount()} */}
                   {/* {fiatCurrency} */}
                {/* </p> */}
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  1 {selectedToken} ≈ 
                  {((Number(exchangeRate)) - Number(exchangeRate) * (2/100)).toLocaleString(undefined, { maximumFractionDigits: 2 })}{" "}
                  {/* // The 2% is a defacto fee for the exchange */} 
                  {/* Sometimes used to cover transactional fees on mobile money */}
                  
                  {fiatCurrency}
                </p>
              </div>
            </div>
            
            <div className="relative">
              <button
                onClick={() => setFiatExpanded(!fiatExpanded)}
                className="px-3 py-1 rounded-lg border border-slate-300 dark:border-dark-500 bg-white dark:bg-dark-600 text-slate-900 dark:text-white flex items-center"
              >
                <span>{fiatCurrency}</span>
                <ChevronDown size={16} className={`ml-2 transition-transform ${fiatExpanded ? 'rotate-180' : ''}`} />
              </button>
              
              {fiatExpanded && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="absolute right-0 mt-1 w-48 bg-white dark:bg-dark-700 rounded-lg shadow-lg border border-slate-200 dark:border-dark-600 z-20"
                >
                  <div className="py-1">
                    {fiatCurrencies.map(currency => (
                      <button
                        key={currency.code}
                        onClick={() => {
                          handleCurrencyChange(currency.code);
                          setFiatExpanded(false);
                        }}
                        className="w-full text-left px-4 py-2 hover:bg-slate-100 dark:hover:bg-dark-600 transition-colors flex items-center"
                      >
                        <span className="w-12">{currency.symbol}</span>
                        <span>{currency.code}</span>
                        <span className="ml-2 text-sm text-slate-500 dark:text-slate-400">{currency.name}</span>
                      </button>
                    ))}
                  </div>
                </motion.div>
              )}
            </div>
          </div>

         <div className="mb-6 p-4 rounded-lg bg-slate-50 dark:bg-dark-600">
          <div className="flex justify-between mb-2">
            <span>Amount</span>
            <span>
              {(((Number(exchangeRate))  * (98/100)) * Number(amount)).toLocaleString(undefined, { maximumFractionDigits: 2 })}{" "}
              {/* {calculateFiatAmount()}  */}
              {fiatCurrency}
              </span>
          </div>
          <div className="flex justify-between mb-2">
            <span>Service Fee (2%)</span>
            <span>
              -
              {((((Number(exchangeRate))  * (98/100)) * Number(amount)) * 0.02).toLocaleString(undefined, { maximumFractionDigits: 2 })}{" "}
              {/* {(parseFloat(calculateFiatAmount()) * 0.01).toFixed(2)}  */}
              {fiatCurrency}
              </span>
          </div>
          <div className="flex justify-between font-semibold">
            <span>You Receive</span>
            <span>
              {/* {((((Number(exchangeRate))  * (98/100)) * Number(amount)) * 0.98).toLocaleString(undefined, { maximumFractionDigits: 2 })}{" "} */}
              {getFinalReceiveAmount().toLocaleString(undefined, { maximumFractionDigits: 2 })}
              {fiatCurrency}</span>
          </div> 
         </div>
        
            <div className="mb-2 text-xs text-yellow-700 dark:text-yellow-300 bg-yellow-50 dark:bg-yellow-900/30 rounded px-3 py-2">
                <strong>Note:</strong> For convenience, we always round down the airtime amount to the nearest hundred. For example, if your estimated airtime is 1,786 UGX, you will receive 1,700 UGX.
            </div>
        </div>
        
        <div className="mb-6">
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
            Number Receiving
          </label>
          
          <div className="relative">
            <button
              onClick={() => setPayoutExpanded(!payoutExpanded)}
              className="w-full input flex items-center justify-between"
            >
              <div className="flex items-center">
                {getPaymentMethods().find(m => m.id === payoutMethod)?.icon}
                <span className="ml-2">{getPaymentMethods().find(m => m.id === payoutMethod)?.name}</span>
              </div>
              <ChevronDown size={16} className={`transition-transform ${payoutExpanded ? 'rotate-180' : ''}`} />
            </button>
            
            {payoutExpanded && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="absolute left-0 right-0 mt-1 bg-white dark:bg-dark-700 rounded-lg shadow-lg border border-slate-200 dark:border-dark-600 z-20"
              >
                <div className="py-1">
                  {getPaymentMethods().map(method => (
                    <button
                      key={method.id}
                      onClick={() => {
                        setPayoutMethod(method.id);
                        setPayoutExpanded(false);
                      }}
                      className="w-full text-left px-4 py-3 hover:bg-slate-100 dark:hover:bg-dark-600 transition-colors flex items-center"
                    >
                      {method.icon}
                      <span className="ml-2">{method.name}</span>
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </div>
        </div>
        
        <div className="mb-6">
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
            Mobile Number
          </label>
          <div className="relative">
            <input
              type="tel"
              value={formatMobileNumber(mobileNumber)}
              onChange={(e) => handleMobileNumberChange(e.target.value)}
              className="input pl-12 ml-2"
              placeholder={fiatCurrency === 'KSH' ? ' 0712 345 678' : ' 0775 123 456'}
            />
            <div className="absolute left-3 top-1/2 transform -translate-y-1/2 text-slate-500">
              {fiatCurrency === 'UGX' ? '+256' : '+254'}
            </div>
          </div>
          {mobileNumber && !validateMobileNumber(mobileNumber) && (
            <p className="mt-1 text-sm text-error-600 dark:text-error-400">
              Please enter a valid {fiatCurrency === 'KSH' ? 'Safaricom' : 'Ugandan'} mobile number
            </p>
          )}
        </div>
        
        <div className="mb-6">
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
            Email
          </label>
          <div className="relative">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input"
              placeholder="you@example.com"
              required
            />
          </div>
          {email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && (
            <p className="mt-1 text-sm text-error-600 dark:text-error-400">
              Please enter a valid email address
            </p>
          )}
        </div>


        
        <button 
          onClick={handleSell}
          className="btn btn-primary w-full flex items-center justify-center"
          disabled={!amount || parseFloat(amount) <= 0 || parseFloat(amount) > availableBalance || !validateMobileNumber(mobileNumber) || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)}
        >
          Continue
          <ArrowRight size={18} className="ml-2" />
        </button>

        {errorMessage && (
          <div className="mt-3 text-sm text-error-600 dark:text-error-400">
            {errorMessage}
          </div>
        )}

        {currentTx && (
          <div className="mt-3 rounded-lg border border-slate-200 dark:border-dark-600 p-4 text-sm">
            <div className="flex items-center justify-between mb-1">
              <span className="font-medium text-slate-700 dark:text-slate-200">Airtime Status</span>
              <span className={`px-2 py-1 rounded text-xs font-semibold ${
                getAirtimeUiStatus(currentTx) === 'sent'
                  ? 'bg-success-100 text-success-700 dark:bg-success-900/20 dark:text-success-300'
                  : getAirtimeUiStatus(currentTx) === 'failed'
                    ? 'bg-error-100 text-error-700 dark:bg-error-900/20 dark:text-error-300'
                    : 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/20 dark:text-yellow-300'
              }`}>
                {getAirtimeUiStatus(currentTx) === 'sent'
                  ? 'sent'
                  : getAirtimeUiStatus(currentTx) === 'failed'
                    ? 'failed'
                    : 'queued'}
              </span>
            </div>
            <p className="text-slate-600 dark:text-slate-400">{getAirtimeStatusText(currentTx)}</p>
            {currentTx.provider_reference && (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-500">
                Provider ref: {currentTx.provider_reference}
              </p>
            )}
          </div>
        )}

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1}}
            className={'card p-6 text-center mt-3'}
            >
              {isSubmitting ? (
                <div>
                  <Loader2 className='animate-spin h-12 w-12 mx-auto mb-4 text-primary-500' />
                  <p className='text-lg font-semibold mb-2'>Processing Transaction</p>
                  <p className='text-slate-500 dark:text-slate-400'>
                    Please confirm the transaction in your wallet.
                  </p>
                </div>
              ) : txHash && writeData ? (
                <div>
                  <CheckCircle2 className='h-12 w-12 mx-auto mb-4 text-success-500' />
                  <p className='text-lg font-semibold mb-2'>Transaction Succesful!</p>
                  <p className='text-slate-500 dark:text-slate-400 mb-4'>
                    {amount} {selectedToken} has been sent on {getNetworkName(chainId)}
                  </p>
                    <a href={`https://basescan.org/tx/${txHash}`}
                      target="_blank"
                      rel='noopener noreferrer'
                      className='text-primary-600 dark:text-primary-400 hover:underline'
                      >
                        View on Etherscan
                      </a>
                </div>
              ) : ''
              }

                            {isSubmitting && (
                              <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
                                <div className="bg-white dark:bg-dark-700 p-6 rounded-xl text-center">
                                  <Loader2 className="animate-spin h-8 w-8 mx-auto mb-4 text-primary-500" />
                                  <p className="text-lg font-semibold">Confirm in Wallet</p>
                                  <p className="text-sm text-slate-500 mt-2">
                                    Please check your mobile wallet app to approve the transaction. 
                                    <br/>
                                        <div className="block md:hidden mb-2 text-xs text-yellow-700 dark:text-yellow-300 bg-yellow-50 dark:bg-yellow-900/30 rounded px-3 py-2">
                                          <strong>Note:</strong> Ensure that Notifications are activated in your mobile Wallet.
                                        </div>
                                  </p>
                                </div>
                              </div>
                            )}

            </motion.div>
        
        {parseFloat(amount) > availableBalance && (
          <div className="mt-2 text-sm text-error-600 dark:text-error-400">
            Insufficient balance. Maximum amount: {availableBalance.toFixed(2)} {selectedToken}
          </div>
        )}
      </motion.div>
      
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, delay: 0.1 }}
        className="card"
      >
        {/* Mobile Money */}
        <h3 className="font-semibold mb-3">Mobile Money Guide</h3>
        <ul className="space-y-3">
          {fiatCurrency === 'KSH' ? (
            <>
              <li className="flex items-start">
                <div className="w-8 h-8 rounded-full bg-success-100 dark:bg-success-900/20 text-success-600 dark:text-success-400 flex items-center justify-center mr-3 flex-shrink-0">
                  <span className="text-lg">1</span>
                </div>
                <div>
                  <p className="font-medium">Enter M-PESA Number</p>
                  <p className="text-sm text-slate-500 dark:text-slate-400">Use your registered Safaricom M-PESA number</p>
                </div>
              </li>
              <li className="flex items-start">
                <div className="w-8 h-8 rounded-full bg-success-100 dark:bg-success-900/20 text-success-600 dark:text-success-400 flex items-center justify-center mr-3 flex-shrink-0">
                  <span className="text-lg">2</span>
                </div>
                <div>
                  <p className="font-medium">Watch for STK Push</p>
                  <p className="text-sm text-slate-500 dark:text-slate-400">You'll receive an M-PESA prompt on your phone</p>
                </div>
              </li>
              <li className="flex items-start">
                <div className="w-8 h-8 rounded-full bg-success-100 dark:bg-success-900/20 text-success-600 dark:text-success-400 flex items-center justify-center mr-3 flex-shrink-0">
                  <span className="text-lg">3</span>
                </div>
                <div>
                  <p className="font-medium">Enter PIN</p>
                  <p className="text-sm text-slate-500 dark:text-slate-400">Enter your M-PESA PIN to complete the payment</p>
                </div>
              </li>
            </>
          ) : (
            <>
              <li className="flex items-start">
                <div className="w-8 h-8 rounded-full bg-success-100 dark:bg-success-900/20 text-success-600 dark:text-success-400 flex items-center justify-center mr-3 flex-shrink-0">
                  <span className="text-lg">1</span>
                </div>
                <div>
                  <p className="font-medium">Enter Mobile Money Number</p>
                  <p className="text-sm text-slate-500 dark:text-slate-400">Use your registered {payoutMethod === 'mtn' ? 'MTN' : 'Airtel'} number</p>
                </div>
              </li>
              <li className="flex items-start">
                <div className="w-8 h-8 rounded-full bg-success-100 dark:bg-success-900/20 text-success-600 dark:text-success-400 flex items-center justify-center mr-3 flex-shrink-0">
                  <span className="text-lg">2</span>
                </div>
                <div>
                  <p className="font-medium">Check Your Phone</p>
                  <p className="text-sm text-slate-500 dark:text-slate-400">You'll receive a USSD prompt to authorize payment</p>
                </div>
              </li>
              <li className="flex items-start">
                <div className="w-8 h-8 rounded-full bg-success-100 dark:bg-success-900/20 text-success-600 dark:text-success-400 flex items-center justify-center mr-3 flex-shrink-0">
                  <span className="text-lg">3</span>
                </div>
                <div>
                  <p className="font-medium">Confirm Payment</p>
                  <p className="text-sm text-slate-500 dark:text-slate-400">Enter your {payoutMethod === 'mtn' ? 'MTN MoMo' : 'Airtel Money'} PIN</p>
                </div>
              </li>
            </>
          )}
        </ul>
      </motion.div>
    </div>
  );
}