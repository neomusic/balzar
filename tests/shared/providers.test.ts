import { expect, test } from 'bun:test';
import { hostOf, normalizeBaseUrl, sshHostsFor } from '../../web/shared/providers';

test('hostOf understands https and scp-like urls', () => {
  expect(hostOf('https://gitlab.example.com/group/app.git')).toBe('gitlab.example.com');
  expect(hostOf('git@ssh.dev.azure.com:v3/org/project/repo')).toBe('ssh.dev.azure.com');
  expect(hostOf('not a url')).toBeNull();
});

test('normalizeBaseUrl adds a scheme and drops trailing slashes', () => {
  expect(normalizeBaseUrl('git.example.com/')).toBe('https://git.example.com');
  expect(normalizeBaseUrl('http://10.0.0.5:8080//')).toBe('http://10.0.0.5:8080');
});

test('Azure DevOps remotes match their SSH hosts', () => {
  expect(sshHostsFor('azure-devops', 'https://dev.azure.com/contoso')).toContain('ssh.dev.azure.com');
});
