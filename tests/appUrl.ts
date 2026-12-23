/**
 * Start URL for logic specs. On software WebGL (Linux VM / CI) they run with `?fast=1`: no shadows,
 * IBL or post passes, same game logic. On macOS (real GPU) the full render path stays on.
 * Override with PW_FAST=1 / PW_FAST=0. Visual specs (screenshots, materials) keep using '/'.
 */
export const FAST_RENDER = process.env.PW_FAST ? process.env.PW_FAST === '1' : process.platform !== 'darwin';
export const APP_URL = FAST_RENDER ? '/?fast=1' : '/';
