/**
 * `?fast=1`: lightweight render mode for logic tests on software WebGL (SwiftShader / llvmpipe).
 * Turns off the expensive GPU work only: shadow maps, the sky IBL bake, the post-processing
 * composer (MSAA target, bloom, grade) and caps the pixel ratio at 1. Game and HUD logic run
 * exactly as in the normal build; without the flag nothing changes.
 */
export function isFastRenderMode(search: string = typeof window !== 'undefined' ? window.location.search : ''): boolean {
  return new URLSearchParams(search).get('fast') === '1';
}
