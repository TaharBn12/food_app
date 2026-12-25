/** Talks to the HadafBet player page that shows this game in an iframe. */
export type Grid = number[][];

export interface WinLine {
  line: number;
  symbol: number;
  count: number;
  payout: number;
}

export interface SpinResult {
  grid: Grid;
  coin: number;
  lines: number;
  winningLines: WinLine[];
  payout: number;
  stake: number;
  demo: boolean;
  balance: number | null;
}

export interface BridgeState {
  balance: number; // hundredths of a dinar
  coin: number; // dinar per line
  lines: number;
  demo: boolean;
  initialized: boolean;
}

const state: BridgeState = {
  balance: 0,
  coin: 10,
  lines: 1,
  demo: false,
  initialized: false,
};

const listeners = new Set<(state: BridgeState) => void>();
const pending = new Map<
  number,
  { resolve: (result: SpinResult) => void; reject: (error: Error) => void }
>();
let sequence = 0;

function post(message: Record<string, unknown>) {
  if (window.parent === window) return;
  window.parent.postMessage(
    { source: 'hadafbet-slots', ...message },
    window.location.origin !== 'null' ? window.location.origin : '*',
  );
}

export const getBridgeState = () => state;

export function subscribe(listener: (state: BridgeState) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notify() {
  for (const listener of listeners) listener(state);
}

export function requestSpin(coin: number, lines: number): Promise<SpinResult> {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('TIMEOUT'));
    }, 20_000);
    pending.set(id, {
      resolve: (result) => {
        clearTimeout(timer);
        resolve(result);
      },
      reject: (error) => {
        clearTimeout(timer);
        reject(error);
      },
    });
    post({ type: 'spin', id, coin, lines });
  });
}

window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window.parent) return;
  const data = event.data;
  if (!data || data.source !== 'hadafbet-parent') return;

  if (data.type === 'init') {
    state.balance = Number(data.balance) || 0;
    state.coin = Number(data.coin) || 10;
    state.lines = Number(data.lines) || 1;
    state.demo = Boolean(data.demo);
    state.initialized = true;
    notify();
  } else if (data.type === 'result') {
    const entry = pending.get(data.id);
    if (!entry) return;
    pending.delete(data.id);
    if (data.error) entry.reject(new Error(String(data.error)));
    else entry.resolve(data.result as SpinResult);
  }
});

function sendReady() {
  post({ type: 'ready' });
}

if (document.readyState === 'complete') sendReady();
else window.addEventListener('load', sendReady);
