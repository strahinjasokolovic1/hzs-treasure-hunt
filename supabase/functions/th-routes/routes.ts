// Nasumican redosled checkpointa za svaki tim.
//
// js-combinatorics: sve permutacije checkpointa 1..5 (5! = 120 ruta).
// random-js: uzima N ruta bez ponavljanja (sample), sa kriptografskim izvorom slucajnosti
// (browserCrypto = crypto.getRandomValues), pa je raspored potpuno nasumican i nijedna ruta se ne ponavlja.
import { Permutation } from 'js-combinatorics';
import { browserCrypto, sample } from 'random-js';

export const CHECKPOINTS = [1, 2, 3, 4, 5] as const;

export type Route = number[];

const ALL_ROUTES: Route[] = [...new Permutation([...CHECKPOINTS])];

const key = (route: Route) => route.join('');

/** `count` razlicitih ruta koje se ne poklapaju ni sa jednom iz `used`. */
export function pickRoutes(count: number, used: Route[]): Route[] {
  const taken = new Set(used.map(key));
  const free = ALL_ROUTES.filter((r) => !taken.has(key(r)));
  if (count > free.length) {
    throw new Error('too_many_teams');
  }
  return sample(browserCrypto, free, count);
}
