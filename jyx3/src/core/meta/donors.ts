import rawDonorsData from './donors.data.json';
import {
  DONOR_TIER_META,
  groupDonorsByTier,
  type DonorEntry,
  type DonorsSnapshot,
  type DonorSource,
  type DonorTier,
  type DonorTierMeta,
  type GroupedDonorTier,
} from './donorsCore';

export {
  DONOR_TIER_META,
  groupDonorsByTier,
  type DonorEntry,
  type DonorsSnapshot,
  type DonorSource,
  type DonorTier,
  type DonorTierMeta,
  type GroupedDonorTier,
};

/**
 * Bundled donor wall snapshot, automatically updated by GitHub Actions
 * (`sync-donors.yml` -> `jyx3/scripts/sync-donors.ts`) from Afdian & GitHub Sponsors.
 */
export const DONORS_SNAPSHOT: DonorsSnapshot = rawDonorsData as DonorsSnapshot;

export const DONORS_LIST: readonly DonorEntry[] = DONORS_SNAPSHOT.donors;

export const DONORS_BY_TIER: readonly GroupedDonorTier[] = groupDonorsByTier(DONORS_LIST);
