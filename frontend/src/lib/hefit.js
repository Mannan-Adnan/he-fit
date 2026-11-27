// Domain helpers shared by several pages.
import * as C from './crypto';
import { api } from './api';
import { iso } from './util';

/** Ask the untrusted server for this week's homomorphic aggregate. */
export const fetchSummary = (weekStart) => api('GET', `/api/summary?week_start=${iso(weekStart)}`);

/** Decrypt E(total), E(distance), E(kcal) with the private key held in this tab. */
export function decryptSummary(keys, s) {
  const pk = keys.privateKey;
  const total = Number(C.decryptHex(pk, s.enc_total));
  return {
    total,
    avg: total / s.days_in_week,
    km: Number(C.decryptHex(pk, s.enc_distance_mm)) / 1e6,
    kcal: Number(C.decryptHex(pk, s.enc_kcal_x100)) / 100,
  };
}
