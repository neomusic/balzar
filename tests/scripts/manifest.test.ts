import { expect, test } from 'bun:test';
import { buildManifest, commonVersion, installersFor } from '../../scripts/manifest.mjs';

const sign = (version: string) =>
  Buffer.from(`untrusted comment: signature\nAAAA\ntrusted comment: timestamp:1\tfile:x\tversion:${version}\nBBBB`).toString('base64');

const release = (signedVersion = '1.2.0') =>
  new Map(Object.values(installersFor('1.2.0')).flatMap((name) => [[name, ''] as const, [`${name}.sig`, sign(signedVersion)] as const]));

const build = (files: Map<string, string>) =>
  buildManifest({ repo: 'neomusic/balzar', tag: 'v1.2.0', version: '1.2.0', files, date: '2026-12-28T00:00:00.000Z' });

test('lists every installer under its final address', () => {
  const manifest = build(release());
  expect(manifest.version).toBe('1.2.0');
  expect(Object.keys(manifest.platforms).sort()).toEqual([
    'darwin-aarch64-app',
    'linux-x86_64-appimage',
    'linux-x86_64-deb',
    'linux-x86_64-rpm',
    'windows-x86_64-msi',
    'windows-x86_64-nsis',
  ]);
  expect(manifest.platforms['windows-x86_64-nsis']).toEqual({
    url: 'https://github.com/neomusic/balzar/releases/download/v1.2.0/Balzar_1.2.0_x64-setup.exe',
    signature: sign('1.2.0'),
  });
});

test('refuses an incomplete release', () => {
  const unsigned = release();
  unsigned.delete('Balzar_1.2.0_amd64.deb.sig');
  expect(() => build(unsigned)).toThrow('Balzar_1.2.0_amd64.deb.sig');
  const missing = release();
  missing.delete('Balzar_aarch64.app.tar.gz');
  expect(() => build(missing)).toThrow('Balzar_aarch64.app.tar.gz');
});

test('refuses a signature made for another version', () => {
  expect(() => build(release('1.1.0'))).toThrow('1.1.0');
});

test('the tag and every manifest must name one version', () => {
  const sources = { 'package.json': '1.2.0', 'tauri.conf.json': '1.2.0', 'Cargo.toml': '1.2.0' };
  expect(commonVersion('v1.2.0', sources)).toBe('1.2.0');
  expect(() => commonVersion('v1.2.0', { ...sources, 'Cargo.toml': '1.1.0' })).toThrow('Cargo.toml');
});
