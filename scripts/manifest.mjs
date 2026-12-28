import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');

/** The updater looks itself up as `{os}-{arch}-{bundle}`. */
export const installersFor = (version) => ({
  'darwin-aarch64-app': 'Balzar_aarch64.app.tar.gz',
  'windows-x86_64-nsis': `Balzar_${version}_x64-setup.exe`,
  'windows-x86_64-msi': `Balzar_${version}_x64_en-US.msi`,
  'linux-x86_64-appimage': `Balzar_${version}_amd64.AppImage`,
  'linux-x86_64-deb': `Balzar_${version}_amd64.deb`,
  'linux-x86_64-rpm': `Balzar-${version}-1.x86_64.rpm`,
});

export const commonVersion = (tag, sources) => {
  const version = tag.replace(/^v/, '');
  for (const [file, found] of Object.entries(sources)) {
    if (found !== version) throw new Error(`${file} says ${found}, the tag says ${version}`);
  }
  return version;
};

const signedVersion = (signature) => /\tversion:([^\t\n]+)/.exec(Buffer.from(signature, 'base64').toString())?.[1];

/** `files` maps asset names to contents, which only matter for signatures. */
export const buildManifest = ({ repo, tag, version, files, date }) => {
  const platforms = {};
  for (const [platform, name] of Object.entries(installersFor(version))) {
    for (const required of [name, `${name}.sig`]) {
      if (!files.has(required)) throw new Error(`The release has no ${required}`);
    }
    const signature = files.get(`${name}.sig`).trim();
    const signed = signedVersion(signature);
    if (signed !== version) throw new Error(`${name}.sig was made for version ${signed}, not ${version}`);
    // The draft's own asset addresses stop working once it is published.
    platforms[platform] = { url: `https://github.com/${repo}/releases/download/${tag}/${name}`, signature };
  }
  return { version, pub_date: date, platforms };
};

const readVersions = async () => {
  const read = (file) => readFile(join(root, file), 'utf8');
  return {
    'package.json': JSON.parse(await read('package.json')).version,
    'tauri.conf.json': JSON.parse(await read('tauri.conf.json')).version,
    'Cargo.toml': /^version = "(.+)"$/m.exec(await read('Cargo.toml'))?.[1],
  };
};

const publish = async ({ GITHUB_REPOSITORY: repo, GITHUB_REF_NAME: tag, GITHUB_TOKEN: token }) => {
  const request = async (url, options = {}) => {
    const response = await fetch(url, {
      ...options,
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, ...options.headers },
    });
    if (!response.ok) throw new Error(`${options.method ?? 'GET'} ${url}: ${response.status} ${await response.text()}`);
    return response;
  };

  const version = commonVersion(tag, await readVersions());
  // Looking a release up by tag leaves drafts out; listing them does not.
  const releases = await (await request(`https://api.github.com/repos/${repo}/releases?per_page=100`)).json();
  const matching = releases.filter((release) => release.tag_name === tag);
  if (matching.length !== 1) throw new Error(`Expected one release for ${tag}, found ${matching.length}`);
  const [release] = matching;

  const files = new Map(
    await Promise.all(
      release.assets.map(async ({ name, url }) => [
        name,
        name.endsWith('.sig') ? await (await request(url, { headers: { Accept: 'application/octet-stream' } })).text() : '',
      ]),
    ),
  );
  const manifest = buildManifest({ repo, tag, version, files, date: new Date().toISOString() });

  const previous = release.assets.find((asset) => asset.name === 'latest.json');
  if (previous) await request(previous.url, { method: 'DELETE' });
  await request(`${release.upload_url.replace(/\{.*$/, '')}?name=latest.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(manifest, null, 2),
  });
  console.log(`latest.json covers ${Object.keys(manifest.platforms).join(', ')}`);
};

if (import.meta.main) await publish(process.env);
