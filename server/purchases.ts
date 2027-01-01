import { type Letter, letterOf } from '../shared/flags.ts';
import type { Settled } from '../shared/api.ts';
import type { Captains } from './captains.ts';
import type { Store } from './db.ts';
import type { PiPayment, PiPayments } from './pi.ts';

/** A payment that is not one we should approve. The words are safe to show. */
export class Refused extends Error {}

const seconds = () => Math.floor(Date.now() / 1000);

interface Parts {
  store: Store;
  captains: Captains;
  payments: PiPayments;
  /** what one flag costs, in Pi */
  price: number;
}

/**
 * Selling a flag. Nothing the phone says is believed: each step asks Pi what the payment really is.
 * Every step can be repeated safely, because phones lose their connection at the worst moments.
 */
export class Purchases {
  private readonly p: Parts;
  private readonly settling = new Map<string, Promise<Settled>>();

  constructor(parts: Parts) {
    this.p = parts;
  }

  get price() {
    return this.p.price;
  }

  private check(payment: PiPayment, price: number): Letter {
    const letter = letterOf(payment.item);
    if (payment.direction !== 'user_to_app' || !letter) throw new Refused('This payment is not for anything Navo sells.');
    if (payment.amount !== price) throw new Refused(`A flag costs ${price} Pi. Nothing was paid.`);
    return letter;
  }

  /** The buyer has asked to pay. Write it down first, then tell Pi to go ahead. */
  async approve(captainId: number, paymentId: string): Promise<void> {
    const { store, payments, price } = this.p;
    const payment = await payments.get(paymentId);
    const captain = await store.captain(captainId);
    if (!captain || captain.pi_uid !== payment.uid) throw new Refused('This payment belongs to someone else.');
    if (payment.cancelled) throw new Refused('This payment was cancelled. Nothing was paid.');
    const letter = this.check(payment, price);
    await store.startPurchase({ paymentId, captainId, letter, amount: payment.amount, network: payment.network });
    if (!payment.approved) await payments.approve(paymentId);
  }

  /**
   * Finishes a payment if it can be finished, whoever asks and however often. The flag is handed
   * over only after Pi has accepted our `complete` call.
   */
  settle(paymentId: string, txid?: string): Promise<Settled> {
    const busy = this.settling.get(paymentId);
    if (busy) return busy;
    const work = this.finish(paymentId, txid).finally(() => this.settling.delete(paymentId));
    this.settling.set(paymentId, work);
    return work;
  }

  private async finish(paymentId: string, txid?: string): Promise<Settled> {
    const { store, captains, payments, price } = this.p;
    const known = await store.purchase(paymentId);
    if (known?.status === 'paid') return 'paid';

    let payment = await payments.get(paymentId);
    if (payment.cancelled) {
      await store.cancelPurchase(paymentId);
      return 'cancelled';
    }
    // The captain we wrote down comes first: Pi gives a person a new uid if they ever revoke the app.
    const captainId = known?.captain_id ?? (await store.captainByUid(payment.uid))?.id;
    if (!captainId) return 'waiting';
    const letter = this.check(payment, known ? Number(known.amount) : price);

    if (!payment.completed) {
      const proof = payment.txid ?? txid;
      if (!proof) return 'waiting';
      payment = await payments.complete(paymentId, proof);
      if (!payment.completed) return 'waiting';
    }
    // Someone whose wallet Pi would not tell us has just shown it by paying from it. This comes before
    // the purchase is closed, so that if we stop here the next try does it again.
    if (payment.verified && payment.from && !(await store.walletsOf(captainId)).length) {
      await captains.claim(captainId, payment.from, 'payment');
    }
    await store.deliverFlag({
      paymentId, captainId, letter, amount: payment.amount, network: payment.network, txid: payment.txid ?? txid ?? null,
    });
    await captains.reloadShips(captainId);
    return 'paid';
  }

  /** Payments whose phone went quiet half way. Without this, someone could pay and get nothing. */
  async finishOpen() {
    for (const id of await this.p.store.openPurchases(seconds() - 3 * 86_400)) {
      await this.settle(id).catch((e) => console.error('an open payment could not be settled yet:', e instanceof Error ? e.message : e));
    }
  }
}
