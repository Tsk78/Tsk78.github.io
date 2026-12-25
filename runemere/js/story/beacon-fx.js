// The beacon's flame (§2.6): a 12 m column of rising amber glyphs on top of
// Beacon Keep, drawn over the frame in RM.fxScene with the life module's
// glyph sprites. Loaded by rm.js only when the beacon is lit.
//
//   const fx = await createBeaconFx(RM);
//   fx.ignite({ reducedMotion, restore });   // restore: already lit on an earlier visit, no ramp
//   fx.position                              // Vector3 at the brazier
//
// Photosensitivity (§6.5): the ignition is a 1.6 s ramp with no flash, and
// each glyph changes at most four times a second. Reduced motion: a fifth of
// the glyphs, standing still.

const FLAME = ['^', '*', "'", '`', ':', '(', ')', '@', '^', '"', 'ᚲ', 'ᛊ', 'ᚠ'];

export async function createBeaconFx(RM) {
  const { THREE } = RM;
  const { GlyphSprites, PAL, G } = await import('../life/glyphs.js');
  const slot = RM.landmarks?.get?.('F');
  const brazier = slot?.anchors?.light?.find((l) => l.id === 'beacon')?.pos?.clone()
    || (slot ? slot.position.clone().add(new THREE.Vector3(0, 29, 0)) : RM.coords.toWorld(428, 124, 62));
  brazier.y += 0.6;

  const N = RM.mobile ? 70 : 160;
  const S = new GlyphSprites({ max: N + 8, name: 'beacon-flame', minPx: 3 });
  S.mesh.frustumCulled = false;
  RM.fxScene.add(S.mesh);
  const cGold = PAL.gold.clone(), cAmber = PAL.amber.clone(), cEmber = PAL.ember.clone(), cHi = PAL.amberBloom.clone().lerp(PAL.white, 0.35);
  const col = new THREE.Color();
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const P = Array.from({ length: N }, () => ({ u: rnd(), a: rnd() * 6.283, r: 0.5 + rnd() * 0.5, sp: 0.16 + rnd() * 0.12, g: Math.floor(rnd() * FLAME.length), next: rnd() * 0.25, sz: 0.7 + rnd() * 0.5 }));
  const glyphOf = (ch) => G[ch] ?? G['*'] ?? 10;

  let lit = 0, target = 0, still = false, active = false, time = 0;
  const update = (dt) => {
    if (!active) return;
    time += dt;
    lit += Math.sign(target - lit) * Math.min(Math.abs(target - lit), dt / 1.6);
    S.begin();
    const H = 12 * (0.25 + 0.75 * lit);           // the column climbs out of the brazier
    const n = still ? Math.ceil(N * 0.2) : N;
    for (let i = 0; i < n; i++) {
      const p = P[i];
      if (!still) {
        p.u += dt * p.sp * (1 + 0.4 * lit);
        if (p.u > 1) { p.u -= 1; p.a = rnd() * 6.283; }
        p.next -= dt;
        if (p.next < 0) { p.g = Math.floor(rnd() * FLAME.length); p.next = 0.25 + rnd() * 0.35; }
      }
      const u = p.u, taper = Math.pow(1 - u, 0.8);
      const ang = p.a + (still ? 0 : time * (0.9 + u));
      const r = 1.7 * taper * p.r;
      const x = brazier.x + Math.cos(ang) * r, z = brazier.z + Math.sin(ang) * r, y = brazier.y + u * H;
      // white-gold core at the base, amber in the middle, ember at the tip
      if (u < 0.3) col.copy(cHi).lerp(cGold, u / 0.3); else if (u < 0.7) col.copy(cGold).lerp(cAmber, (u - 0.3) / 0.4); else col.copy(cAmber).lerp(cEmber, (u - 0.7) / 0.3);
      const alpha = lit * Math.min(1, u * 8) * (1 - Math.max(0, u - 0.75) / 0.25);
      S.push(x, y, z, p.sz * (1 - 0.45 * u), col, 2.4 * (1 - 0.5 * u), alpha, glyphOf(FLAME[p.g]));
    }
    // the brazier's own glow: three steady glyphs
    for (let k = 0; k < 3; k++) S.push(brazier.x, brazier.y + 0.4 + k * 0.5, brazier.z, 1.6 - k * 0.3, cHi, 3 * lit, lit * 0.8, glyphOf(k ? '*' : '@'));
    S.end();
  };
  const off = RM.addUpdate((dt) => update(dt));

  return {
    position: brazier,
    get lit() { return lit; },
    ignite({ reducedMotion = false, restore = false } = {}) {
      still = !!reducedMotion; active = true; target = 1;
      if (restore || reducedMotion) lit = 1;
    },
    douse() { target = 0; lit = 0; active = false; S.begin(); S.end(); },
    dispose() { off?.(); S.dispose(); },
  };
}
