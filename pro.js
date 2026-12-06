import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';

// Running inside the Expo Go app (for quick testing)? Purchases can't work there.
const IN_EXPO_GO = Constants.executionEnvironment === 'storeClient';

// "Did I? Pro" through RevenueCat.
// Keys go in .env (see README.md). The entitlement in RevenueCat must be called "pro".
export const ENTITLEMENT = 'pro';
export const FREE_BUTTON_LIMIT = 3;

const IOS_KEY = process.env.EXPO_PUBLIC_RC_IOS_KEY;
const ANDROID_KEY = process.env.EXPO_PUBLIC_RC_ANDROID_KEY;
const apiKey = Platform.OS === 'ios' ? IOS_KEY : Platform.OS === 'android' ? ANDROID_KEY : null;

let Purchases = null;
if (apiKey && !IN_EXPO_GO) {
  try {
    Purchases = require('react-native-purchases').default;
  } catch (e) {
    Purchases = null;
  }
}

export const proReady = !!Purchases;
let configured = false;

function configure() {
  if (!Purchases || configured) return;
  try {
    Purchases.configure({ apiKey });
    configured = true;
  } catch (e) {}
}

const hasPro = (info) => !!(info && info.entitlements && info.entitlements.active && info.entitlements.active[ENTITLEMENT]);

// While RevenueCat isn't available (no key, or testing in Expo Go), Pro is unlocked
// only in development so you can test everything. Real builds always check purchases.
const DEV_UNLOCK = typeof __DEV__ !== 'undefined' && __DEV__;

export function usePro() {
  const [isPro, setIsPro] = useState(proReady ? false : DEV_UNLOCK);

  useEffect(() => {
    if (!Purchases) return undefined;
    configure();
    const listener = (info) => setIsPro(hasPro(info));
    Purchases.getCustomerInfo().then(listener).catch(() => {});
    Purchases.addCustomerInfoUpdateListener(listener);
    return () => {
      try { Purchases.removeCustomerInfoUpdateListener(listener); } catch (e) {}
    };
  }, []);

  return isPro;
}

// Returns [{ id, title, price, note, pkg }] for the paywall
export async function getPlans() {
  if (!Purchases) return [];
  configure();
  const offerings = await Purchases.getOfferings();
  const current = offerings && offerings.current;
  if (!current) return [];
  const order = { MONTHLY: 0, ANNUAL: 1, LIFETIME: 2 };
  return current.availablePackages
    .slice()
    .sort((a, b) => (order[a.packageType] ?? 9) - (order[b.packageType] ?? 9))
    .map((pkg) => {
      const lifetime = pkg.packageType === 'LIFETIME';
      const annual = pkg.packageType === 'ANNUAL';
      return {
        id: pkg.identifier,
        title: lifetime ? 'Lifetime' : annual ? 'Yearly' : 'Monthly',
        price: pkg.product.priceString,
        note: lifetime ? 'Pay once, yours forever' : annual ? 'per year, renews automatically' : 'per month, renews automatically',
        lifetime,
        pkg,
      };
    });
}

// true = bought, false = cancelled by the user; throws on real errors
export async function buy(plan) {
  try {
    const { customerInfo } = await Purchases.purchasePackage(plan.pkg);
    return hasPro(customerInfo);
  } catch (e) {
    if (e && e.userCancelled) return false;
    throw e;
  }
}

// true = Pro found and restored
export async function restore() {
  if (!Purchases) return false;
  configure();
  const info = await Purchases.restorePurchases();
  return hasPro(info);
}
