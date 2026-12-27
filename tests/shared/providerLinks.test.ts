import { expect, test } from 'bun:test';
import type { Account, ProviderKind } from '../../web/shared/model';
import { providerLinks, repositoryName } from '../../web/shared/providerLinks';

const account = (provider: ProviderKind, baseUrl: string) => ({ provider, baseUrl }) as Account;
const accounts = [
  account('custom', 'https://plain.example.com'),
  account('github-enterprise', 'https://ghe.example.com'),
  account('gitlab-self-managed', 'https://example.org/gitlab/'),
  account('bitbucket-server', 'https://bb.example.com:8443'),
  account('azure-devops-server', 'https://devops.example.com/tfs/Main'),
  account('gitea-self-hosted', 'http://git.local:3000'),
];
const SHA = 'c0ffee';

test('finds the repository page, whatever the remote looks like', () => {
  const pages: [string, string][] = [
    ['https://github.com/ada/engine.git', 'https://github.com/ada/engine'],
    ['https://ada:secret@github.com/ada/engine', 'https://github.com/ada/engine'],
    ['git@github.com:ada/engine.git', 'https://github.com/ada/engine'],
    ['github.com:ada/engine.git', 'https://github.com/ada/engine'],
    ['ssh://git@ssh.github.com:443/ada/engine.git/', 'https://github.com/ada/engine'],
    ['git@ghe.example.com:ada/engine.git', 'https://ghe.example.com/ada/engine'],
    ['git@gitlab.com:group/sub/deep/engine.git', 'https://gitlab.com/group/sub/deep/engine'],
    ['https://example.org/gitlab/group/engine.git', 'https://example.org/gitlab/group/engine'],
    ['git@example.org:group/engine.git', 'https://example.org/gitlab/group/engine'],
    ['git@bitbucket.org:team/engine.git', 'https://bitbucket.org/team/engine'],
    ['https://bb.example.com:8443/scm/eng/engine.git', 'https://bb.example.com:8443/projects/eng/repos/engine'],
    ['ssh://git@bb.example.com:7999/~ada/engine.git', 'https://bb.example.com:8443/users/ada/repos/engine'],
    ['https://org@dev.azure.com/org/My%20Project/_git/engine', 'https://dev.azure.com/org/My%20Project/_git/engine'],
    ['git@ssh.dev.azure.com:v3/org/My%20Project/engine', 'https://dev.azure.com/org/My%20Project/_git/engine'],
    ['https://org.visualstudio.com/Project/_git/engine', 'https://org.visualstudio.com/Project/_git/engine'],
    ['org@vs-ssh.visualstudio.com:v3/org/Project/engine', 'https://dev.azure.com/org/Project/_git/engine'],
    ['https://devops.example.com/tfs/Main/Project/_git/engine', 'https://devops.example.com/tfs/Main/Project/_git/engine'],
    ['http://git.local:3000/ada/engine.git', 'http://git.local:3000/ada/engine'],
  ];
  for (const [remote, page] of pages) expect([remote, providerLinks(remote, accounts)?.repository]).toEqual([remote, page]);
});

test('names the repository the way an API wants it', () => {
  const name = (remote: string) => repositoryName(providerLinks(remote, accounts)!);
  expect(name('git@github.com:ada/engine.git')).toBe('ada/engine');
  expect(name('https://example.org/gitlab/group/sub/engine.git')).toBe('group/sub/engine');
  expect(name('http://git.local:3000/ada/engine.git')).toBe('ada/engine');
});

test('says nothing about servers it does not know, or that are not on the web', () => {
  const remotes = [
    'https://plain.example.com/ada/engine.git',
    'git@unknown.example.com:ada/engine.git',
    'https://notgithub.com/a/b',
    '/srv/git/engine.git',
    'file:///srv/git/engine.git',
    'C:\\git\\engine',
    'C:/git/engine',
    '../engine',
    '',
  ];
  for (const remote of remotes) expect([remote, providerLinks(remote, accounts)]).toEqual([remote, null]);
});

test('links to commits, branches, files and the page for a new request', () => {
  const pages = (remote: string) => {
    const links = providerLinks(remote, accounts)!;
    return [links.commit(SHA), links.branch('feat/a#1'), links.file(SHA, 'src/50% è.ts'), links.newRequest('feat/a#1')].map((url) =>
      url.slice(links.repository.length),
    );
  };
  expect(pages('git@github.com:a/b')).toEqual([
    '/commit/c0ffee',
    '/tree/feat/a%231',
    '/blob/c0ffee/src/50%25%20%C3%A8.ts',
    '/compare/feat/a%231?expand=1',
  ]);
  expect(pages('git@gitlab.com:a/b')).toEqual([
    '/-/commit/c0ffee',
    '/-/tree/feat/a%231',
    '/-/blob/c0ffee/src/50%25%20%C3%A8.ts',
    '/-/merge_requests/new?merge_request%5Bsource_branch%5D=feat%2Fa%231',
  ]);
  expect(pages('git@bitbucket.org:a/b')).toEqual([
    '/commits/c0ffee',
    '/branch/feat/a%231',
    '/src/c0ffee/src/50%25%20%C3%A8.ts',
    '/pull-requests/new?source=feat%2Fa%231',
  ]);
  expect(pages('ssh://git@bb.example.com:7999/a/b')).toEqual([
    '/commits/c0ffee',
    '/browse?at=refs%2Fheads%2Ffeat%2Fa%231',
    '/browse/src/50%25%20%C3%A8.ts?at=c0ffee',
    '/pull-requests?create&sourceBranch=refs%2Fheads%2Ffeat%2Fa%231',
  ]);
  expect(pages('git@ssh.dev.azure.com:v3/o/p/r')).toEqual([
    '/commit/c0ffee',
    '?version=GBfeat%2Fa%231',
    '?path=%2Fsrc%2F50%25%20%C3%A8.ts&version=GCc0ffee',
    '/pullrequestcreate?sourceRef=feat%2Fa%231',
  ]);
  expect(pages('http://git.local:3000/a/b')).toEqual([
    '/commit/c0ffee',
    '/src/branch/feat/a%231',
    '/src/commit/c0ffee/src/50%25%20%C3%A8.ts',
    '/compare/feat/a%231',
  ]);
});
