import { native, type Env, type ProcessOutput } from './native';

export interface RunOptions {
  cwd?: string;
  env?: Env;
  input?: string;
  timeoutMs?: number;
}

export type RunResult = ProcessOutput;

export function run(command: string, args: readonly string[], options: RunOptions = {}): Promise<RunResult> {
  return native.run(command, args, { cwd: options.cwd, env: options.env, stdin: options.input, timeoutMs: options.timeoutMs });
}
