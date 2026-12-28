import editionsRegistry from '../../../../config/editions.json';

export type AppEditionId = 'fnb' | 'kelontong' | 'retail' | 'umkm' | 'all';
export type EditionBusinessMode = 'KELONTONG' | 'RETAIL' | 'CAFE_FNB' | 'PPOB_BRILINK';
export type EditionUiMode = 'SIMPLE' | 'FULL';
export type EditionTaxType = 'NONE' | 'PPN' | 'PB1';

export interface EditionThemeConfig {
  primary: string;
  dark: string;
  drawer: string;
  accent: string;
  mint: string;
}

export interface EditionAndroidConfig {
  playStorePackageId: string;
  sideloadPackageId: string;
  expPackageId: string;
  oauthScheme: string;
}

export interface EditionDefaultsConfig {
  businessMode: EditionBusinessMode;
  lockedBusinessMode: EditionBusinessMode | null;
  uiMode: EditionUiMode;
  taxType: EditionTaxType;
  taxRatePct: number;
  serviceChargePct: number;
}

export interface EditionFeaturesConfig {
  fnb: boolean;
  wholesale: boolean;
  shipping: boolean;
  advancedAudit: boolean;
  taxAssistant: boolean;
  kasbonHighlight: boolean;
  umkmAgent?: boolean;
}

export interface EditionDistributionConfig {
  playStoreUrl: string;
  expManifestUrl: string;
  expReleasesUrl: string;
}

export interface EditionDefinition {
  id: AppEditionId;
  appName: string;
  shortBadge: string;
  tagline: string;
  description: string;
  logoPath: string;
  android: EditionAndroidConfig;
  theme: EditionThemeConfig;
  defaults: EditionDefaultsConfig;
  features: EditionFeaturesConfig;
  distribution: EditionDistributionConfig;
}

export interface EditionsRegistrySchema {
  schemaVersion: number;
  defaultEdition: AppEditionId;
  editions: Record<AppEditionId, EditionDefinition>;
}

export const EDITIONS_REGISTRY = editionsRegistry as unknown as EditionsRegistrySchema;
export const ALL_EDITIONS: EditionDefinition[] = Object.values(EDITIONS_REGISTRY.editions);

/**
 * Resolves an edition ID strictly from config/editions.json.
 * Empty/undefined falls back to registry defaultEdition ("all");
 * any unknown value throws immediately so typos fail the build.
 */
export function resolveEdition(rawEdition?: string | null): EditionDefinition {
  const normalized = (rawEdition ?? '').trim().toLowerCase();
  const key = (normalized || EDITIONS_REGISTRY.defaultEdition) as AppEditionId;
  const found = EDITIONS_REGISTRY.editions[key];
  if (!found) {
    const valid = Object.keys(EDITIONS_REGISTRY.editions).join(', ');
    throw new Error(
      `VITE_APP_EDITION="${rawEdition}" tidak dikenal di config/editions.json. Nilai valid: ${valid}`,
    );
  }
  return found;
}

const viteEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
export const EDITION_META: EditionDefinition = resolveEdition(viteEnv.VITE_APP_EDITION);
export const APP_EDITION: AppEditionId = EDITION_META.id;

export function applyEditionThemeToDocument(edition: EditionDefinition = EDITION_META): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.edition = edition.id;
  root.style.setProperty('--color-brand-primary', edition.theme.primary);
  root.style.setProperty('--color-brand-dark', edition.theme.dark);
  root.style.setProperty('--color-brand-drawer', edition.theme.drawer);
  root.style.setProperty('--color-brand-emerald', edition.theme.accent);
  root.style.setProperty('--color-brand-mint', edition.theme.mint);
  document.title = edition.appName;
}
