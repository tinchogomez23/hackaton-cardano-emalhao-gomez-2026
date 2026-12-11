import { useCallback, useEffect, useState } from "react";
import { BrowserWallet } from "@meshsdk/core";

export type InstalledWallet = {
  id: string;
  name: string;
  icon: string;
};

export type WalletState = {
  installed: InstalledWallet[];
  wallet: BrowserWallet | null;
  walletName: string | null;
  address: string | null;
  connecting: boolean;
  error: string | null;
  connect: (walletId: string) => Promise<void>;
  disconnect: () => void;
};

export function useWallet(): WalletState {
  const [installed, setInstalled] = useState<InstalledWallet[]>([]);
  const [wallet, setWallet] = useState<BrowserWallet | null>(null);
  const [walletName, setWalletName] = useState<string | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const seen = new Set<string>();
    const found: InstalledWallet[] = [];
    for (const w of BrowserWallet.getInstalledWallets()) {
      const key = w.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      found.push({ id: w.id, name: w.name, icon: w.icon });
    }
    setInstalled(found);
  }, []);

  const connect = useCallback(async (walletId: string) => {
    setConnecting(true);
    setError(null);
    try {
      const enabled = await BrowserWallet.enable(walletId);
      const changeAddr = await enabled.getChangeAddress();
      setWallet(enabled);
      setWalletName(walletId);
      setAddress(changeAddr);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to connect CIP-30 wallet",
      );
    } finally {
      setConnecting(false);
    }
  }, []);

  const disconnect = useCallback(() => {
    setWallet(null);
    setWalletName(null);
    setAddress(null);
    setError(null);
  }, []);

  return {
    installed,
    wallet,
    walletName,
    address,
    connecting,
    error,
    connect,
    disconnect,
  };
}
