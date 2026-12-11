import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EffectTier } from '../../src/client/platform/effects/capabilities.ts';
import { detectEffectTier, resetEffectTierCache } from '../../src/client/platform/effects/capabilities.ts';
import { domEffect } from '../../src/client/platform/effects/dom.ts';
import { clearCelebrations, enqueueCelebration } from '../../src/client/platform/effects/overlay.ts';

const view = (message: string) => ({
  message,
  detail: 'Fioles — Niveau 1',
  reason: 'perfect' as const,
  reducedMotion: true,
});

beforeEach(() => {
  resetEffectTierCache();
  clearCelebrations();
  vi.useFakeTimers();
});

afterEach(() => {
  clearCelebrations();
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('paliers de rendu', () => {
  it('retombe sur le DOM dans un environnement sans Canvas ni WebGL', () => {
    expect(detectEffectTier('')).toBe('dom');
  });

  it('force un palier avec ?effects= sans mettre le résultat en cache', () => {
    expect(detectEffectTier('?effects=canvas')).toBe('canvas');
    expect(detectEffectTier('?effects=shader')).toBe('shader');
    expect(detectEffectTier('?effects=inconnu')).toBe('dom');
  });

  it('choisit le palier le plus haut que le canvas accepte', () => {
    const fake = (tiers: EffectTier[]) => {
      const contexts = new Set(tiers);
      const canvas = document.createElement('canvas');
      vi.spyOn(canvas, 'getContext').mockImplementation((id: string) => {
        if (id === 'webgl' && contexts.has('shader')) return {} as RenderingContext;
        if (id === '2d' && contexts.has('canvas')) return {} as RenderingContext;
        return null;
      });
      return canvas;
    };
    expect(detectEffectTier('', () => fake(['canvas']))).toBe('canvas');
  });
});

describe('effet DOM', () => {
  it('monte un halo et le retire au démontage', () => {
    const host = document.createElement('div');
    const mounted = domEffect.mount(host, { reason: 'perfect', reducedMotion: false });
    expect(host.querySelector('.fx-halo')).not.toBeNull();
    mounted.dispose();
    expect(host.querySelector('.fx-halo')).toBeNull();
  });
});

describe('célébration', () => {
  it('ne montre qu’une célébration à la fois et enchaîne la file', () => {
    void enqueueCelebration(view('première'));
    void enqueueCelebration(view('seconde'));
    expect(document.querySelectorAll('.celebration')).toHaveLength(1);
    expect(document.querySelector('.celebration-message')?.textContent).toBe('première');

    vi.advanceTimersByTime(3000);
    expect(document.querySelector('.celebration')?.classList.contains('off')).toBe(true);
    vi.advanceTimersByTime(300);
    expect(document.querySelector('.celebration-message')?.textContent).toBe('seconde');
  });

  it('se ferme au toucher avec un fondu', () => {
    void enqueueCelebration(view('toucher'));
    const overlay = document.querySelector('.celebration');
    overlay?.dispatchEvent(new Event('click'));
    expect(overlay?.classList.contains('off')).toBe(true);
    vi.advanceTimersByTime(300);
    expect(document.querySelectorAll('.celebration')).toHaveLength(0);
  });

  it('bloque les touches de jeu pendant l’animation, sauf Échap', () => {
    const gameKey = vi.fn();
    document.addEventListener('keydown', gameKey);
    void enqueueCelebration(view('clavier'));

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    expect(gameKey).not.toHaveBeenCalled();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(gameKey).not.toHaveBeenCalled();
    document.removeEventListener('keydown', gameKey);
  });
});
