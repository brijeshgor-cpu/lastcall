// LastCall Plus: a one-time £1.99 unlock with a free 7-day trial, in the iOS app only.
// The website keeps every feature. Apple's model for a free trial of a one-time purchase is a
// free in-app purchase that starts the trial (App Review Guideline 3.1.1), so the trial follows the
// Apple Account across reinstalls and devices. Purchases are checked on the phone with StoreKit 2.
import { isNative } from './native.js';

export const PLUS_ID = 'io.github.brijeshgorcpu.lastcall.plus';
export const TRIAL_ID = 'io.github.brijeshgorcpu.lastcall.trial7';
export const TRIAL_DAYS = 7;
const DAY = 86_400_000;
const KEY = 'lc.plus';
const NP = () => window.Capacitor?.Plugins?.NativePurchases;

let state = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } })();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ } };
const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
const changed = () => listeners.forEach((fn) => fn());

/** In the app this is the paid/trial state; on the website everything is included. */
export const gated = () => isNative();
export function owned() { return !!state.owned; }
export function trialEnds() { return state.trialStart ? state.trialStart + TRIAL_DAYS * DAY : 0; }
export function trialUsed() { return !!state.trialStart; }
export function inTrial(now = Date.now()) { return !state.owned && now < trialEnds(); }
export function hasPlus(now = Date.now()) { return !gated() || owned() || inTrial(now); }
export function trialDaysLeft(now = Date.now()) { return Math.max(0, Math.ceil((trialEnds() - now) / DAY)); }

/** Reads purchases from StoreKit (including on another device, after Restore). */
export async function refresh() {
  const np = NP(); if (!np) return;
  try {
    const { purchases = [] } = await np.getPurchases({ productType: 'inapp' });
    const valid = purchases.filter((p) => !p.revocationDate);
    const trial = valid.filter((p) => p.productIdentifier === TRIAL_ID).map((p) => Date.parse(p.originalPurchaseDate || p.purchaseDate)).filter(Number.isFinite);
    const next = { owned: valid.some((p) => p.productIdentifier === PLUS_ID), trialStart: trial.length ? Math.min(...trial) : state.trialStart || 0 };
    if (next.owned !== state.owned || next.trialStart !== state.trialStart) { state = next; save(); changed(); }
  } catch { /* offline: keep the saved state */ }
}

let productsCache = null;
export async function products() {
  const np = NP(); if (!np) return {};
  if (productsCache) return productsCache;
  const { products: list = [] } = await np.getProducts({ productIdentifiers: [PLUS_ID, TRIAL_ID], productType: 'inapp' });
  productsCache = Object.fromEntries(list.map((p) => [p.identifier, p]));
  return productsCache;
}

export async function buy(id) {
  const np = NP(); if (!np) throw new Error('Purchases are only available in the iPhone app.');
  const t = await np.purchaseProduct({ productIdentifier: id, productType: 'inapp', quantity: 1 });
  if (id === TRIAL_ID && !state.trialStart) { state.trialStart = Date.parse(t?.purchaseDate) || Date.now(); save(); }
  if (id === PLUS_ID) { state.owned = true; save(); }
  changed();
  refresh();
}

export async function restore() {
  const np = NP(); if (!np) return;
  await np.restorePurchases();
  await refresh();
  changed();
}

export function init() {
  if (!gated()) return;
  refresh();
  NP()?.addListener?.('transactionUpdated', () => refresh());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}
