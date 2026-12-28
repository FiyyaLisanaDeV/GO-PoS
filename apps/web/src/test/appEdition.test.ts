import { describe, expect, it } from 'vitest';
import {
  ALL_EDITIONS,
  EDITIONS_REGISTRY,
  applyEditionThemeToDocument,
  resolveEdition,
} from '../config/appEdition';

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

describe('config/editions.json & appEdition registry', () => {
  it('defines all required editions with valid hex themes and unique Android IDs & OAuth schemes', () => {
    expect(EDITIONS_REGISTRY.defaultEdition).toBe('all');
    expect(ALL_EDITIONS.map((e) => e.id).sort()).toEqual(['all', 'fnb', 'kelontong', 'retail', 'umkm']);

    const playIds = new Set<string>();
    const expIds = new Set<string>();
    const oauthSchemes = new Set<string>();

    for (const ed of ALL_EDITIONS) {
      expect(ed.appName.trim().length).toBeGreaterThan(2);
      expect(ed.shortBadge.trim().length).toBeGreaterThan(1);
      expect(ed.tagline.trim().length).toBeGreaterThan(5);
      expect(ed.logoPath.startsWith('/')).toBe(true);

      // Theme hex validation
      expect(ed.theme.primary).toMatch(HEX_COLOR_RE);
      expect(ed.theme.dark).toMatch(HEX_COLOR_RE);
      expect(ed.theme.drawer).toMatch(HEX_COLOR_RE);
      expect(ed.theme.accent).toMatch(HEX_COLOR_RE);
      expect(ed.theme.mint).toMatch(HEX_COLOR_RE);

      // Unique Android identifiers & OAuth schemes (anti-collision when installed side-by-side)
      expect(playIds.has(ed.android.playStorePackageId)).toBe(false);
      playIds.add(ed.android.playStorePackageId);

      expect(expIds.has(ed.android.expPackageId)).toBe(false);
      expIds.add(ed.android.expPackageId);

      expect(oauthSchemes.has(ed.android.oauthScheme)).toBe(false);
      oauthSchemes.add(ed.android.oauthScheme);

      expect(ed.distribution.playStoreUrl).toContain(ed.android.playStorePackageId);
    }
  });

  it('defaults empty VITE_APP_EDITION to all and throws on unknown edition typos', () => {
    expect(resolveEdition(undefined).id).toBe('all');
    expect(resolveEdition('').id).toBe('all');
    expect(resolveEdition('FNB').id).toBe('fnb');
    expect(resolveEdition('kelontong').defaults.lockedBusinessMode).toBe('KELONTONG');
    expect(resolveEdition('fnb').defaults.lockedBusinessMode).toBe('CAFE_FNB');
    expect(resolveEdition('retail').defaults.lockedBusinessMode).toBe('RETAIL');
    expect(resolveEdition('umkm').defaults.lockedBusinessMode).toBe('PPOB_BRILINK');
    expect(resolveEdition('umkm').features.umkmAgent).toBe(true);
    expect(resolveEdition('all').defaults.lockedBusinessMode).toBeNull();
    expect(() => resolveEdition('invalid_edition_typo')).toThrow(/tidak dikenal/i);
  });

  it('applies edition CSS variables and document title dynamically without hardcoded CSS', () => {
    const fnb = resolveEdition('fnb');
    applyEditionThemeToDocument(fnb);
    expect(document.documentElement.dataset.edition).toBe('fnb');
    expect(document.documentElement.style.getPropertyValue('--color-brand-primary')).toBe(
      fnb.theme.primary,
    );
    expect(document.title).toBe('GO PoS F&B');
  });
});
