const HORIZON = 'https://api.mainnet.minepi.com';
const ECOSYSTEM = 'GAZMNERCV4DTWOWARA6QXPPP4U7PZCISSLM4VDMZHRGPDWYCYKSBJ46V';
const byId = (id) => document.getElementById(id);
const say = (msg) => { byId('out').textContent += msg + '\n'; };
const why = (e) => (e && (e.message || e.code)) || JSON.stringify(e) || String(e);
const short = (a) => a.slice(0, 6) + '...' + a.slice(-4);
const addressesIn = (v) => [...new Set(JSON.stringify(v ?? null).match(/G[A-Z2-7]{55}/g) || [])];

async function checkPhone() {
  say('A. What this phone allows');
  try {
    const res = await fetch(HORIZON + '/ledgers?limit=1&order=desc');
    say('   Read the public ledger directly: ' + (res.ok ? 'YES' : 'no (HTTP ' + res.status + ')'));
  } catch (e) { say('   Read the public ledger directly: no (' + why(e) + ')'); }
  try {
    const before = localStorage.getItem('claim-test');
    localStorage.setItem('claim-test', new Date().toISOString());
    say('   Saved from last visit: ' + (before || 'nothing (close Pi Browser, reopen and run again)'));
  } catch (e) { say('   Saving on this phone: no (' + why(e) + ')'); }
  try {
    say('   Pi Browser features: ' + (await window.Pi.nativeFeaturesList()).join(', '));
  } catch (e) { say('   Pi Browser features: unknown (' + why(e) + ')'); }
}

async function signIn() {
  try {
    const auth = await window.Pi.authenticate(['username', 'wallet_address'], () => {});
    say('   Permission for wallet address: accepted');
    return auth;
  } catch (e) {
    say('   Permission for wallet address: FAILED (' + why(e) + ')');
    return window.Pi.authenticate(['username'], () => {});
  }
}

async function findAddresses(auth) {
  const wallet = window.Pi.Wallet || {};
  const call = (name) => async () => {
    if (typeof wallet[name] !== 'function') throw new Error('not available');
    return wallet[name]();
  };
  const lookups = [
    ['sign-in result', async () => auth.user],
    ['Pi account (/v2/me)', async () => {
      const res = await fetch('https://api.minepi.com/v2/me', { headers: { Authorization: 'Bearer ' + auth.accessToken } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }],
    ['getUserMigratedWalletAddresses', call('getUserMigratedWalletAddresses')],
    ['getUserWalletAddresses', call('getUserWalletAddresses')],
  ];
  const all = new Set();
  for (const [name, get] of lookups) {
    try {
      const found = addressesIn(await get());
      found.forEach((a) => all.add(a));
      say('   ' + name + ': ' + (found.length ? 'YES ' + found.map(short).join(', ') : 'no address'));
    } catch (e) { say('   ' + name + ': no (' + why(e) + ')'); }
  }
  return [...all];
}

async function findShips(address) {
  const res = await fetch(HORIZON + '/claimable_balances?claimant=' + address + '&limit=200');
  if (!res.ok) throw new Error('ledger HTTP ' + res.status);
  const stakes = (await res.json())._embedded.records
    .filter((r) => r.claimants.some((c) => c.destination === ECOSYSTEM));
  say('   ' + short(address) + ' has ' + stakes.length + ' stake(s)');
  stakes.forEach((s) => {
    const mine = s.claimants.find((c) => c.destination === address);
    const until = mine && mine.predicate.not && mine.predicate.not.abs_before;
    say('      ' + Number(s.amount) + ' Pi, home on ' + (until || 'unknown').slice(0, 10));
  });
}

byId('go').onclick = async () => {
  byId('go').disabled = true;
  byId('out').textContent = '';
  try {
    if (!window.Pi) throw new Error('open this page in Pi Browser');
    await window.Pi.init({ version: '2.0' });
    await checkPhone();
    say('\nB. Sign-in');
    const auth = await signIn();
    say('   Signed in: YES (' + auth.user.username + ')');
    say('\nC. Where can we get the wallet address?');
    const addresses = await findAddresses(auth);
    if (!addresses.length) {
      say('\nRESULT: no wallet address. Use the payment fallback for claiming.');
      return;
    }
    say('\nD. Ships (Mainnet stakes)');
    for (const address of addresses) await findShips(address);
    say('\nRESULT: claiming a ship WORKS.');
  } catch (e) { say('\nSTOPPED: ' + why(e)); }
  finally { byId('go').disabled = false; }
};
byId('copy').onclick = () => navigator.clipboard.writeText(byId('out').textContent)
  .catch(() => say('Copy blocked. Take a screenshot.'));
