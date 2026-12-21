import rawDonorsData from './donors.data.json';
import {
  DONOR_TIER_META,
  getDonorInitial,
  groupDonorsByTier,
  partitionDonorsByPeriod,
  type DonorEntry,
  type DonorPeriod,
  type DonorsSnapshot,
  type DonorSource,
  type DonorTier,
  type DonorTierMeta,
  type GroupedDonorTier,
} from './donorsCore';

export {
  DONOR_TIER_META,
  getDonorInitial,
  groupDonorsByTier,
  partitionDonorsByPeriod,
  type DonorEntry,
  type DonorPeriod,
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

const PARTITIONED_DONORS = partitionDonorsByPeriod(DONORS_LIST);

export const CURRENT_DONORS_LIST: readonly DonorEntry[] = PARTITIONED_DONORS.current;
export const CURRENT_DONORS_BY_TIER: readonly GroupedDonorTier[] = groupDonorsByTier(
  CURRENT_DONORS_LIST
);

export const JYX2_DONORS_LIST: readonly DonorEntry[] = PARTITIONED_DONORS.jyx2;
export const JYX2_DONORS_BY_TIER: readonly GroupedDonorTier[] = groupDonorsByTier(JYX2_DONORS_LIST);
